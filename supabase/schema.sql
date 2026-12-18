-- ============================================================================
-- MIZAN — complete Supabase schema
-- ----------------------------------------------------------------------------
-- Apply top-to-bottom in the Supabase SQL Editor (Dashboard → SQL → New query)
-- on a fresh project. The file is re-runnable: enums, tables, indexes, triggers,
-- policies and the storage bucket are created idempotently.
--
-- What the client in lib/supabase/api.ts expects, and what is enforced here:
--   • auth.users → public.profiles via trigger, plus starter budgets.
--   • Every share rounds UP to one decimal (0.1). The payer's own share absorbs
--     the difference, so sum(shares) == expense total whenever the payer is a
--     participant. Mirrored by public.mizan_share() and lib/finance.ts.
--   • Expenses and settlements can be edited, never deleted. Every write writes
--     an audit row, server-side, as the definer.
--   • Notifications and membership audit entries are authored by triggers only.
--     public.notify_group_members() is REVOKED from every client role, so it is
--     not reachable through PostgREST RPC.
--   • A space has one immutable base currency; bills and settlements always
--     inherit it.
--   • Receipts live in the private `receipts` bucket under
--     <group_id>/<expense_id>/<file>. Group members can read/upload, admins can
--     delete, and nobody can read another space's objects.
--   • RLS is the only access path: owner-only wallet, member-only groups.
--
-- Fresh project? Run this file once, then set in .env.local:
--   NEXT_PUBLIC_SUPABASE_URL=...
--   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
-- The app then switches from the seeded demo workspace to this database.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Schema prerequisites
-- ---------------------------------------------------------------------------
-- gen_random_uuid() is built into PostgreSQL 13+ (Supabase runs 15/17); no
-- extension is required by this schema.
create schema if not exists public;

-- ---------------------------------------------------------------------------
-- 1. Enums (guarded so the file can be re-run)
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.currency_code as enum ('EGP', 'USD', 'EUR', 'GBP', 'SAR', 'AED', 'RWF', 'SDG');
exception when duplicate_object then null; end $$;

-- Stage 1: activate RWF (Rwandan Franc) and SDG (Sudanese Pound) on projects
-- created before they existed. ADD VALUE IF NOT EXISTS is idempotent.
alter type public.currency_code add value if not exists 'RWF';
alter type public.currency_code add value if not exists 'SDG';

do $$ begin
  create type public.member_role as enum ('admin', 'member');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.member_status as enum ('active', 'paused');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.receipt_policy as enum ('mandatory', 'optional');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.expense_category as enum (
    'food', 'groceries', 'transport', 'rent', 'utilities', 'study',
    'entertainment', 'health', 'shopping', 'coffee', 'travel',
    'subscriptions', 'income', 'settlement', 'other'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.settlement_status as enum ('pending', 'confirmed', 'declined');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.audit_entity as enum ('expense', 'settlement', 'member', 'settings');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.audit_action as enum (
    'expense.created', 'expense.edited',
    'settlement.requested', 'settlement.confirmed', 'settlement.declined', 'settlement.cancelled',
    'member.paused', 'member.resumed', 'member.added', 'member.removed',
    'settings.updated'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.txn_type as enum ('income', 'expense');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.personal_source as enum ('manual', 'group-sync', 'settlement');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  -- Lowercase handle, unique. Stored as text so the schema needs no extensions.
  username      text not null unique
                check (username = lower(username) and username ~ '^[a-z0-9._]{3,20}$'),
  display_name  text not null check (char_length(display_name) between 2 and 60),
  avatar_url    text,
  avatar_tone   text not null default 'jade',
  base_currency public.currency_code not null default 'EGP',
  -- scrypt:<salt_hex>:<derived_key_hex>. Legacy SHA-256 hashes are upgraded
  -- silently on the next successful verification. Never store the PIN itself.
  pin_hash      text,
  pin_enabled   boolean not null default false,
  onboarded     boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on column public.profiles.pin_hash is
  'scrypt:<salt_hex>:<derived_key_hex> of the 4-digit app PIN. Legacy SHA-256 hashes migrate on verify.';
comment on column public.profiles.pin_enabled is
  'App lock preference. The PIN is verified by the server against pin_hash.';

create table if not exists public.groups (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 2 and 80),
  description    text not null default '',
  emoji          text not null default '🏠',
  currency       public.currency_code not null,
  receipt_policy public.receipt_policy not null default 'optional',
  public_balances boolean not null default false,
  alerts_enabled boolean not null default true,
  invite_code    text not null unique
    default ('MZN-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6))),
  created_by     uuid not null references public.profiles (id),
  created_at     timestamptz not null default now()
);

comment on column public.groups.currency is
  'Fixed at creation. A trigger rejects updates so historical shares stay comparable.';
comment on column public.groups.invite_code is
  'Case-insensitive join code, e.g. MZN-4F7K1A. Entered through join_group_by_code().';
comment on column public.groups.public_balances is
  'Admin switch: when false only the admin sees the full pairwise ledger. Off by default.';
comment on column public.groups.alerts_enabled is
  'Master switch for space alerts. When false the cron sends no alert for this space.';

-- Existing projects: add the columns without dropping the table.
alter table public.groups add column if not exists public_balances boolean not null default false;
alter table public.groups add column if not exists alerts_enabled boolean not null default true;

create table if not exists public.group_members (
  group_id  uuid not null references public.groups (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      public.member_role not null default 'member',
  status    public.member_status not null default 'active',
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_group_members_user_id on public.group_members (user_id);

comment on column public.group_members.status is
  'Paused members keep read access to history but are excluded from new bills.';

-- Space alerts: a monthly reminder (title + day of month) pushed to members.
-- No unique rule on group_id: each space keeps up to 10 alerts.
create table if not exists public.group_alerts (
  id                 uuid primary key default gen_random_uuid(),
  group_id           uuid not null references public.groups (id) on delete cascade,
  created_by         uuid not null references public.profiles (id) on delete cascade,
  title              text not null check (char_length(title) between 1 and 120),
  target_date        date not null,
  day_of_month       smallint check (day_of_month between 1 and 28),
  notify_days_before integer not null default 3 check (notify_days_before between 0 and 10),
  recurrence         text not null default 'monthly' check (recurrence in ('once','weekly','monthly')),
  schedule_type      text not null default 'monthly' check (schedule_type in ('once','weekly','monthly')),
  due_date          date,
  day_of_week       smallint check (day_of_week between 0 and 6),
  is_active          boolean not null default true,
  last_sent_date     date,
  created_at         timestamptz not null default now(),
  constraint group_alerts_once_due_date_check check (schedule_type <> 'once' or due_date is not null)
);

create index if not exists group_alerts_group_idx on public.group_alerts (group_id);
create index if not exists group_alerts_active_idx on public.group_alerts (is_active, target_date);

-- Existing projects: schedule columns and alerts_enabled, without dropping data.
alter table public.group_alerts add column if not exists day_of_month smallint;
alter table public.group_alerts add column if not exists schedule_type text;
alter table public.group_alerts add column if not exists due_date date;
alter table public.group_alerts add column if not exists day_of_week smallint;
update public.group_alerts set schedule_type = recurrence::text where schedule_type is null and recurrence is not null;
update public.group_alerts set schedule_type = 'monthly' where schedule_type is null;
update public.group_alerts set due_date = target_date where schedule_type = 'once' and due_date is null;
update public.group_alerts set day_of_week = extract(dow from target_date)::smallint where schedule_type = 'weekly' and day_of_week is null;
alter table public.group_alerts alter column schedule_type set default 'monthly';
alter table public.groups add column if not exists alerts_enabled boolean not null default true;

-- 10-alert cap trigger.
create or replace function public.group_alerts_limit()
returns trigger
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.group_alerts where group_id = new.group_id) >= 10 then
    raise exception 'MZN_ALERT_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists group_alerts_limit on public.group_alerts;
create trigger group_alerts_limit
  before insert on public.group_alerts
  for each row execute function public.group_alerts_limit();

create table if not exists public.expenses (
  id              uuid primary key default gen_random_uuid(),
  group_id        uuid not null references public.groups (id) on delete restrict,
  title           text not null check (char_length(title) between 2 and 120),
  description     text not null default '',
  category        public.expense_category not null default 'other',
  amount          numeric(14, 2) not null check (amount > 0),
  currency        public.currency_code not null,
  paid_by         uuid not null references public.profiles (id),
  participants    uuid[] not null check (cardinality(participants) > 0),
  rounding_delta  numeric(10, 2) not null default 0 check (rounding_delta >= 0),
  receipt_path    text,
  receipt_name    text,
  deduct_personal boolean not null default false,
  expense_date    date not null default current_date,
  created_by      uuid not null references public.profiles (id),
  created_at      timestamptz not null default now(),
  edited_at       timestamptz,
  edit_count      integer not null default 0
);

create index if not exists expenses_group_date_idx on public.expenses (group_id, expense_date desc);
create index if not exists expenses_paid_by_idx on public.expenses (paid_by);
create index if not exists expenses_created_by_idx on public.expenses (created_by);

-- Abuse caps.
create or replace function public.expenses_rate_limit()
returns trigger
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.expenses
        where group_id = new.group_id
          and created_at >= current_date::timestamptz) >= 60 then
    raise exception 'MZN_EXPENSE_DAILY_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists expenses_rate_limit on public.expenses;
create trigger expenses_rate_limit before insert on public.expenses
  for each row execute function public.expenses_rate_limit();

comment on column public.expenses.currency is
  'Always the space base currency; forced by expenses_before_write().';
comment on column public.expenses.rounding_delta is
  'Extra amount collected above the receipt total by ceiling-to-0.1 rounding.';
comment on column public.expenses.deduct_personal is
  'When true the payer mirrors this bill into their private wallet.';

-- Shares are written only by triggers; clients get SELECT.
create table if not exists public.expense_shares (
  expense_id uuid not null references public.expenses (id) on delete restrict,
  user_id    uuid not null references public.profiles (id),
  amount     numeric(14, 2) not null check (amount >= 0),
  primary key (expense_id, user_id)
);

-- The primary key leads with expense_id; "bills that include me" needs user_id.
create index if not exists expense_shares_user_idx on public.expense_shares (user_id);

create table if not exists public.settlements (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete restrict,
  from_user    uuid not null references public.profiles (id),
  to_user      uuid not null references public.profiles (id),
  amount       numeric(14, 2) not null check (amount > 0),
  currency     public.currency_code not null,
  status       public.settlement_status not null default 'pending',
  note         text not null default '',
  created_at   timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references public.profiles (id),
  constraint no_self_settlement check (from_user <> to_user)
);

create index if not exists settlements_group_idx on public.settlements (group_id, created_at desc);
create index if not exists settlements_pending_idx
  on public.settlements (group_id, to_user) where status = 'pending';
-- Pending receipts addressed to one member, across spaces.
create index if not exists settlements_pending_to_idx
  on public.settlements (to_user, created_at desc) where status = 'pending';

-- Hot lookup by sender.
create index if not exists idx_settlements_from_user on public.settlements (from_user);

create table if not exists public.personal_transactions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  type             public.txn_type not null,
  amount           numeric(14, 2) not null check (amount > 0),
  currency         public.currency_code not null,
  base_amount      numeric(14, 2) not null check (base_amount >= 0),
  base_currency    public.currency_code not null,
  category         public.expense_category not null default 'other',
  note             text not null default '',
  txn_date         date not null default current_date,
  source           public.personal_source not null default 'manual',
  group_id         uuid references public.groups (id) on delete set null,
  group_expense_id uuid references public.expenses (id) on delete set null,
  created_at       timestamptz not null default now()
);

create index if not exists personal_user_date_idx
  on public.personal_transactions (user_id, txn_date desc);
create unique index if not exists personal_group_expense_uidx
  on public.personal_transactions (user_id, group_expense_id)
  where group_expense_id is not null;

comment on column public.personal_transactions.base_amount is
  'Amount converted into base_currency when logged. Rewritten by revaluePersonalLedger() after a base-currency switch.';

create table if not exists public.budgets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category      public.expense_category not null,
  monthly_limit numeric(14, 2) not null check (monthly_limit > 0),
  created_at    timestamptz not null default now(),
  unique (user_id, category)
);

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  group_id   uuid references public.groups (id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null default '',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_idx
  on public.notifications (user_id, created_at desc);

create table if not exists public.audit_logs (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null references public.groups (id) on delete restrict,
  entity       public.audit_entity not null,
  entity_id    uuid not null,
  action       public.audit_action not null,
  actor_id     uuid references public.profiles (id),
  actor_name   text not null default '',
  summary      text not null default '',
  before_state jsonb,
  after_state  jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists audit_group_idx on public.audit_logs (group_id, created_at desc);
create index if not exists idx_audit_logs_actor_id on public.audit_logs (actor_id);

-- ---------------------------------------------------------------------------
-- 3. Shared helpers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Membership checks are SECURITY DEFINER so RLS policies can use them without
-- granting every caller a direct SELECT on group_members.
create or replace function public.is_group_member(gid uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  );
$$;

create or replace function public.is_group_admin(gid uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and role = 'admin'
  );
$$;

-- Reads the group id out of a storage object path (<group_id>/...) without ever
-- raising on a malformed prefix; returns null instead.
create or replace function public.path_group_id(object_name text)
returns uuid
language sql immutable
as $$
  select case
    when object_name ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(/|$)'
      then split_part(object_name, '/', 1)::uuid
    else null
  end;
$$;

/**
 * Server-authored notifications. Inserts as the definer, for every active member
 * of the space except the actor (and only for p_recipient when given).
 */
create or replace function public.notify_group_members(
  p_group uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_recipient uuid default null
)
returns void
language sql security definer set search_path = public, pg_temp
as $$
  insert into public.notifications (user_id, group_id, kind, title, body)
  select m.user_id, p_group, p_kind, p_title, p_body
  from public.group_members m
  where m.group_id = p_group
    and m.status = 'active'
    and (p_recipient is null or m.user_id = p_recipient)
    and m.user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
$$;

comment on function public.notify_group_members(uuid, text, text, text, uuid) is
  'Internal helper for triggers. Not an RPC: EXECUTE is revoked from every client role below.';

-- Clients must never be able to call this through PostgREST /rpc/. Triggers call
-- it as the function owner, so the revoke does not affect server-side writes.
revoke all on function public.notify_group_members(uuid, text, text, text, uuid) from public;
revoke all on function public.notify_group_members(uuid, text, text, text, uuid) from anon;
revoke all on function public.notify_group_members(uuid, text, text, text, uuid) from authenticated;

/**
 * The rounding rule: one decimal, always up.
 * `ceil(x * 10 - epsilon) / 10` cancels float noise such as 867.0000000000001
 * without pre-rounding to cents (250.0025 must ceiling to 250.1, not 250.0).
 * This is the SQL twin of ceilToTenth() in lib/finance.ts.
 */
create or replace function public.mizan_share(total numeric, heads integer)
returns numeric
language sql immutable
as $$
  select round(ceil((total / greatest(heads, 1)) * 10 - 1e-9) / 10, 2);
$$;

comment on function public.mizan_share(numeric, integer) is
  'Ceiling-to-0.1 per-person share used by every split. Payer absorbs the delta.';

-- ---------------------------------------------------------------------------
-- 4. Auth → profile provisioning
-- ---------------------------------------------------------------------------
-- New auth user → profile row + starter budgets. The username comes from the
-- sign-up metadata (or the email local part), is lowercased, sanitised and
-- de-duplicated with a numeric suffix.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  candidate text;
  suffix integer := 0;
begin
  candidate := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, ''), '@', 1)),
    '[^a-z0-9._]', '', 'g'
  ));

  if candidate is null or char_length(candidate) < 3 then
    candidate := 'member';
  end if;

  candidate := left(candidate, 16);

  while exists (select 1 from public.profiles where username = candidate) loop
    suffix := suffix + 1;
    candidate := left(candidate, 16) || suffix::text;
  end loop;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    candidate,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      initcap(replace(candidate, '.', ' '))
    )
  )
  on conflict (id) do nothing;

  insert into public.budgets (user_id, category, monthly_limit)
  values
    (new.id, 'food', 2500),
    (new.id, 'groceries', 1800),
    (new.id, 'transport', 800),
    (new.id, 'entertainment', 700),
    (new.id, 'study', 1200),
    (new.id, 'shopping', 2000)
  on conflict (user_id, category) do nothing;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 5. Expenses: fixed currency, receipt policy, shares, audit, no deletes
-- ---------------------------------------------------------------------------
create or replace function public.expenses_before_write()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  policy public.receipt_policy;
  group_currency public.currency_code;
  heads integer;
begin
  select g.currency, g.receipt_policy
    into group_currency, policy
  from public.groups g
  where g.id = new.group_id;

  if group_currency is null then
    raise exception 'the space % does not exist', new.group_id;
  end if;

  -- A space has exactly one base currency; bills inherit it and cannot move.
  new.currency := group_currency;

  if tg_op = 'UPDATE' then
    if new.group_id <> old.group_id then
      raise exception 'a bill cannot move between spaces';
    end if;
    -- Immutable identity, even for the creator.
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.edited_at := now();
    new.edit_count := coalesce(old.edit_count, 0) + 1;
  end if;

  if not exists (
    select 1 from public.group_members
    where group_id = new.group_id and user_id = new.paid_by
  ) then
    raise exception 'the payer must be a member of the space';
  end if;

  if cardinality(new.participants) <> (
    select count(distinct p.uid) from unnest(new.participants) as p(uid)
  ) then
    raise exception 'each participant can only appear once';
  end if;

  if exists (
    select 1
    from unnest(new.participants) as p(uid)
    where not exists (
      select 1 from public.group_members m
      where m.group_id = new.group_id and m.user_id = p.uid
    )
  ) then
    raise exception 'every participant must be a member of the space';
  end if;

  -- Paused members are excluded from new bills (history stays untouched).
  if tg_op = 'INSERT' then
    if exists (
      select 1
      from unnest(new.participants) as p(uid)
      join public.group_members m
        on m.group_id = new.group_id and m.user_id = p.uid
      where m.status <> 'active'
    ) or exists (
      select 1 from public.group_members
      where group_id = new.group_id and user_id = new.paid_by and status <> 'active'
    ) then
      raise exception 'paused members cannot be added to a new bill';
    end if;
  end if;

  if policy = 'mandatory' and new.receipt_path is null then
    raise exception 'this space requires a receipt for every bill';
  end if;

  heads := greatest(cardinality(new.participants), 1);
  new.amount := round(new.amount, 2);
  new.rounding_delta := round(public.mizan_share(new.amount, heads) * heads - new.amount, 2);

  -- Ceiling rounding cannot produce a non-negative payer share when the receipt
  -- is smaller than the rounding itself (e.g. 0.01 split three ways).
  if new.paid_by = any(new.participants)
     and new.amount < public.mizan_share(new.amount, heads) * (heads - 1) then
    raise exception 'the amount is too small to split between % people', heads;
  end if;

  return new;
end $$;

drop trigger if exists expenses_before_write on public.expenses;
create trigger expenses_before_write before insert or update on public.expenses
  for each row execute function public.expenses_before_write();

/**
 * Writes the share rows and the "created" audit entry as the definer, so clients
 * never write shares, audit rows or notifications themselves.
 */
create or replace function public.expenses_after_insert()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  heads integer := greatest(cardinality(new.participants), 1);
  per_head numeric := public.mizan_share(new.amount, heads);
  payer_share numeric := round(new.amount - per_head * (heads - 1), 2);
  actor text;
  space text;
begin
  insert into public.expense_shares (expense_id, user_id, amount)
  select new.id,
         p.uid,
         case when p.uid = new.paid_by then payer_share else per_head end
  from unnest(new.participants) as p(uid)
  on conflict (expense_id, user_id) do update set amount = excluded.amount;

  select display_name into actor from public.profiles where id = new.created_by;
  select name into space from public.groups where id = new.group_id;

  insert into public.audit_logs
    (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
  values (
    new.group_id, 'expense', new.id, 'expense.created', new.created_by,
    coalesce(actor, 'Member'),
    format('%s logged', new.title),
    jsonb_build_object(
      'title', new.title,
      'amount', new.amount,
      'currency', new.currency,
      'participants', new.participants,
      'rounding_delta', new.rounding_delta
    )
  );

  perform public.notify_group_members(
    new.group_id,
    'expense.created',
    format('New bill in %s', coalesce(space, 'your space')),
    format('%s logged %s · %s %s', coalesce(actor, 'Member'), new.title, new.currency, new.amount),
    null
  );

  return new;
end $$;

create or replace function public.expenses_after_update()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  heads integer := greatest(cardinality(new.participants), 1);
  per_head numeric := public.mizan_share(new.amount, heads);
  payer_share numeric := round(new.amount - per_head * (heads - 1), 2);
  actor_id uuid := coalesce(auth.uid(), new.created_by);
  actor text;
  space text;
begin
  delete from public.expense_shares where expense_id = new.id;

  insert into public.expense_shares (expense_id, user_id, amount)
  select new.id,
         p.uid,
         case when p.uid = new.paid_by then payer_share else per_head end
  from unnest(new.participants) as p(uid);

  select display_name into actor from public.profiles where id = actor_id;
  select name into space from public.groups where id = new.group_id;

  insert into public.audit_logs
    (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state, after_state)
  values (
    new.group_id, 'expense', new.id, 'expense.edited', actor_id,
    coalesce(actor, 'Member'),
    format('%s edited', new.title),
    jsonb_build_object(
      'title', old.title,
      'amount', old.amount,
      'currency', old.currency,
      'participants', old.participants,
      'paid_by', old.paid_by
    ),
    jsonb_build_object(
      'title', new.title,
      'amount', new.amount,
      'currency', new.currency,
      'participants', new.participants,
      'paid_by', new.paid_by
    )
  );

  perform public.notify_group_members(
    new.group_id,
    'expense.edited',
    format('%s was edited', new.title),
    format(
      '%s updated a bill in %s. The previous version is kept in the audit trail.',
      coalesce(actor, 'Member'),
      coalesce(space, 'your space')
    ),
    null
  );

  return new;
end $$;

drop trigger if exists expenses_after_insert on public.expenses;
create trigger expenses_after_insert after insert on public.expenses
  for each row execute function public.expenses_after_insert();

drop trigger if exists expenses_after_update on public.expenses;
create trigger expenses_after_update after update on public.expenses
  for each row execute function public.expenses_after_update();

-- No hard deletes. Ever, except the deliberate purge inside delete_group().
create or replace function public.expenses_block_delete()
returns trigger
language plpgsql
as $$
begin
  if current_setting('mizan.group_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'bills are immutable — edit the entry instead so the audit trail keeps the previous version';
end $$;

drop trigger if exists expenses_block_delete on public.expenses;
create trigger expenses_block_delete before delete on public.expenses
  for each row execute function public.expenses_block_delete();

-- ---------------------------------------------------------------------------
-- 6. Groups: fixed currency, settings audit
-- ---------------------------------------------------------------------------
create or replace function public.groups_guard()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  actor text;
begin
  if new.currency <> old.currency then
    raise exception 'the base currency of a space is immutable';
  end if;

  new.created_by := old.created_by;
  new.created_at := old.created_at;

  if new.receipt_policy <> old.receipt_policy then
    select display_name into actor from public.profiles where id = auth.uid();

    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state, after_state)
    values (
      new.id, 'settings', new.id, 'settings.updated', auth.uid(), coalesce(actor, 'Admin'),
      format('Receipt requirement set to %s', new.receipt_policy),
      jsonb_build_object('receipt_policy', old.receipt_policy),
      jsonb_build_object('receipt_policy', new.receipt_policy)
    );
  end if;

  return new;
end $$;

drop trigger if exists groups_guard on public.groups;
create trigger groups_guard before update on public.groups
  for each row execute function public.groups_guard();

-- Abuse cap: max 15 spaces per user.
create or replace function public.groups_limit_per_user()
returns trigger
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.groups where created_by = new.created_by) >= 15 then
    raise exception 'MZN_SPACE_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists groups_limit_per_user on public.groups;
create trigger groups_limit_per_user before insert on public.groups
  for each row execute function public.groups_limit_per_user();

-- ---------------------------------------------------------------------------
-- 7. Settlements: fixed currency, two-step confirmation, audit
-- ---------------------------------------------------------------------------
create or replace function public.settlements_before_write()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  group_currency public.currency_code;
  actor text;
begin
  select currency into group_currency from public.groups where id = new.group_id;
  if group_currency is null then
    raise exception 'the space % does not exist', new.group_id;
  end if;
  new.currency := group_currency;

  if tg_op = 'INSERT' then
    if auth.uid() is null or new.from_user <> auth.uid() then
      raise exception 'only the payer can record a settlement';
    end if;

    if new.status <> 'pending' then
      raise exception 'a settlement starts as pending and is confirmed by its recipient';
    end if;

    if not exists (
      select 1 from public.group_members
      where group_id = new.group_id and user_id = new.from_user and status = 'active'
    ) then
      raise exception 'a paused member cannot record a settlement';
    end if;

    if not exists (
      select 1 from public.group_members
      where group_id = new.group_id and user_id = new.to_user
    ) then
      raise exception 'the recipient must be a member of the space';
    end if;
  else
    if old.status <> 'pending' then
      raise exception 'this settlement is already settled';
    end if;
    if new.amount <> old.amount or new.from_user <> old.from_user or new.to_user <> old.to_user then
      raise exception 'a settlement amount or its parties cannot change';
    end if;
    if auth.uid() is null or auth.uid() <> old.to_user then
      raise exception 'only the recipient can confirm or decline';
    end if;
    if new.status not in ('confirmed', 'declined') then
      raise exception 'invalid settlement update';
    end if;

    if new.status = 'confirmed' then
      new.confirmed_at := now();
      new.confirmed_by := auth.uid();
    else
      new.confirmed_at := null;
      new.confirmed_by := null;
    end if;
  end if;

  select display_name into actor from public.profiles where id = auth.uid();

  if tg_op = 'INSERT' then
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.requested', auth.uid(),
      coalesce(actor, 'Member'),
      format('Settlement of %s %s marked paid', new.amount, new.currency),
      jsonb_build_object('amount', new.amount, 'currency', new.currency, 'note', new.note)
    );

    perform public.notify_group_members(
      new.group_id,
      'settlement.requested',
      format('%s marked a settlement as paid', coalesce(actor, 'Member')),
      format('%s %s · confirm receipt to clear it.', new.currency, new.amount),
      new.to_user
    );
  elsif new.status = 'confirmed' then
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.confirmed', auth.uid(),
      coalesce(actor, 'Member'),
      format('Receipt of %s %s confirmed', new.amount, new.currency),
      jsonb_build_object('amount', new.amount, 'currency', new.currency)
    );

    perform public.notify_group_members(
      new.group_id,
      'settlement.confirmed',
      'Settlement confirmed',
      format('%s %s received — the ledger is clear.', new.currency, new.amount),
      new.from_user
    );
  else
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.declined', auth.uid(),
      coalesce(actor, 'Member'),
      format('Receipt of %s %s declined', new.amount, new.currency),
      jsonb_build_object('amount', new.amount, 'currency', new.currency)
    );
  end if;

  return new;
end $$;

drop trigger if exists settlements_before_write on public.settlements;
create trigger settlements_before_write before insert or update on public.settlements
  for each row execute function public.settlements_before_write();

create or replace function public.settlements_block_delete()
returns trigger
language plpgsql
as $$
begin
  if current_setting('mizan.group_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'settlements are immutable; record a new settlement instead';
end $$;

drop trigger if exists settlements_block_delete on public.settlements;
create trigger settlements_block_delete before delete on public.settlements
  for each row execute function public.settlements_block_delete();

-- ---------------------------------------------------------------------------
-- 8. Membership events: audit + notifications, last-admin protection
-- ---------------------------------------------------------------------------
create or replace function public.group_members_events()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  gid uuid := coalesce(new.group_id, old.group_id);
  target_id uuid := coalesce(new.user_id, old.user_id);
  gname text;
  actor text;
  target text;
begin
  -- Cascaded deletes (group removed by a service role) have no space left to
  -- write audit rows into.
  if not exists (select 1 from public.groups where id = gid) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  select name into gname from public.groups where id = gid;
  select display_name into actor from public.profiles where id = auth.uid();
  select display_name into target from public.profiles where id = target_id;

  if tg_op = 'INSERT' then
    -- Self-joins are audited by join_group_by_code(); invitations are audited here.
    if auth.uid() is distinct from target_id then
      insert into public.audit_logs
        (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
      values (
        gid, 'member', target_id, 'member.added', auth.uid(), coalesce(actor, 'Admin'),
        format('%s invited to %s', coalesce(target, 'Member'), coalesce(gname, 'the space')),
        jsonb_build_object('role', new.role)
      );
    end if;

    perform public.notify_group_members(
      gid,
      'member.added',
      format('%s joined %s', coalesce(target, 'A member'), coalesce(gname, 'your space')),
      'They can now see the shared bills in this space.',
      null
    );

    return new;

  elsif tg_op = 'UPDATE' then
    if old.role = 'admin' and new.role <> 'admin' and not exists (
      select 1 from public.group_members
      where group_id = gid and role = 'admin' and user_id <> old.user_id
    ) then
      raise exception 'a space needs at least one admin';
    end if;

    if new.role is distinct from old.role then
      insert into public.audit_logs
        (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state, after_state)
      values (
        gid, 'settings', target_id, 'settings.updated', auth.uid(), coalesce(actor, 'Admin'),
        format('%s is now %s', coalesce(target, 'Member'), new.role),
        jsonb_build_object('role', old.role),
        jsonb_build_object('role', new.role)
      );
    end if;

    if new.status is distinct from old.status then
      insert into public.audit_logs
        (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state, after_state)
      values (
        gid, 'member', target_id,
        case when new.status = 'paused' then 'member.paused'::public.audit_action
             else 'member.resumed'::public.audit_action end,
        auth.uid(), coalesce(actor, 'Admin'),
        case when new.status = 'paused'
             then format('%s marked away — excluded from new bills', coalesce(target, 'Member'))
             else format('%s is active again', coalesce(target, 'Member')) end,
        jsonb_build_object('status', old.status),
        jsonb_build_object('status', new.status)
      );

      perform public.notify_group_members(
        gid,
        'member.paused',
        case when new.status = 'paused'
             then format('%s is away', coalesce(target, 'A member'))
             else format('%s is back', coalesce(target, 'A member')) end,
        case when new.status = 'paused'
             then 'They are excluded from new household bills until they return.'
             else 'They will be included in new household bills again.' end,
        null
      );
    end if;

    return new;

  else
    if old.role = 'admin' and not exists (
      select 1 from public.group_members
      where group_id = gid and role = 'admin' and user_id <> old.user_id
    ) then
      raise exception 'a space needs at least one admin';
    end if;

    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state)
    values (
      gid, 'member', target_id, 'member.removed', auth.uid(), coalesce(actor, 'Admin'),
      format('%s removed from %s', coalesce(target, 'Member'), coalesce(gname, 'the space')),
      jsonb_build_object('role', old.role, 'status', old.status)
    );

    return old;
  end if;
end $$;

drop trigger if exists group_members_events on public.group_members;
create trigger group_members_events after insert or update or delete on public.group_members
  for each row execute function public.group_members_events();

-- ---------------------------------------------------------------------------
-- 9. RPCs used by lib/supabase/api.ts
-- ---------------------------------------------------------------------------
create or replace function public.create_space(
  p_name text,
  p_currency public.currency_code,
  p_receipt_policy public.receipt_policy default 'optional',
  p_emoji text default '🏠',
  p_description text default ''
)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  gid uuid;
  actor text;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  if p_name is null or char_length(trim(p_name)) < 2 then
    raise exception 'give the space a name of at least 2 characters';
  end if;

  insert into public.groups (name, currency, receipt_policy, emoji, description, created_by)
  values (trim(p_name), p_currency, coalesce(p_receipt_policy, 'optional'),
          coalesce(nullif(p_emoji, ''), '🏠'), coalesce(p_description, ''), auth.uid())
  returning id into gid;

  insert into public.group_members (group_id, user_id, role, status)
  values (gid, auth.uid(), 'admin', 'active')
  on conflict (group_id, user_id) do update
    set role = 'admin', status = 'active';

  select display_name into actor from public.profiles where id = auth.uid();

  insert into public.audit_logs
    (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
  values (
    gid, 'settings', gid, 'settings.updated', auth.uid(), coalesce(actor, 'Admin'),
    format('Space created with %s base currency', p_currency),
    jsonb_build_object('currency', p_currency, 'receipt_policy', p_receipt_policy)
  );

  return gid;
end $$;

create or replace function public.join_group_by_code(p_code text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  gid uuid;
  actor text;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  select id into gid from public.groups where invite_code = upper(trim(p_code));

  if gid is null then
    raise exception 'invalid invite code' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  ) then
    raise exception 'duplicate: already a member of this space' using errcode = '23505';
  end if;

  insert into public.group_members (group_id, user_id, role, status)
  values (gid, auth.uid(), 'member', 'active');

  select display_name into actor from public.profiles where id = auth.uid();

  insert into public.audit_logs
    (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
  values (
    gid, 'member', auth.uid(), 'member.added', auth.uid(), coalesce(actor, 'Member'),
    'Joined the space', jsonb_build_object('role', 'member')
  );

  return gid;
end $$;

-- Directory for the invite picker. Only these columns are ever exposed.
drop function if exists public.search_profiles(text);
create function public.search_profiles(p_query text)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  avatar_tone text,
  base_currency public.currency_code
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.avatar_tone, p.base_currency
  from public.profiles p
  where auth.uid() is not null
    and p.id <> auth.uid()
    and p.username ilike '%' || lower(trim(both '@' from coalesce(p_query, ''))) || '%'
  order by p.username
  limit 10;
$$;

-- The caller's own profile incl. private preferences. Column grants keep
-- pin_hash / pin_enabled out of every other user's reach.
drop function if exists public.my_profile();
create function public.my_profile()
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  avatar_tone text,
  base_currency public.currency_code,
  pin_enabled boolean,
  onboarded boolean,
  created_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.avatar_tone,
         p.base_currency, p.pin_enabled, p.onboarded, p.created_at
  from public.profiles p
  where p.id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- 10. Row-Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles              enable row level security;
alter table public.groups                enable row level security;
alter table public.group_members         enable row level security;
alter table public.expenses              enable row level security;
alter table public.expense_shares        enable row level security;
alter table public.settlements           enable row level security;
alter table public.personal_transactions enable row level security;
alter table public.budgets               enable row level security;
alter table public.notifications         enable row level security;
alter table public.audit_logs            enable row level security;
alter table public.group_alerts          enable row level security;

-- profiles: everyone signed in can read the public columns (column grants
-- below); only the owner writes their own row.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- groups: members read, admins update. Creation goes through create_space().
drop policy if exists groups_read on public.groups;
create policy groups_read on public.groups
  for select to authenticated using (public.is_group_member(id));

drop policy if exists groups_update on public.groups;
create policy groups_update on public.groups
  for update to authenticated
  using (public.is_group_admin(id)) with check (public.is_group_admin(id));

-- group_members: visible to the space; admins invite, pause, resume, remove.
drop policy if exists members_read on public.group_members;
create policy members_read on public.group_members
  for select to authenticated
  using (user_id = auth.uid() or public.is_group_member(group_id));

drop policy if exists members_admin_insert on public.group_members;
create policy members_admin_insert on public.group_members
  for insert to authenticated with check (public.is_group_admin(group_id));

drop policy if exists members_admin_update on public.group_members;
create policy members_admin_update on public.group_members
  for update to authenticated
  using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

drop policy if exists members_admin_delete on public.group_members;
create policy members_admin_delete on public.group_members
  for delete to authenticated using (public.is_group_admin(group_id));

-- group_alerts: every member of the space manages its alerts. The master
-- switch is the groups.alerts_enabled column, so the groups_update policy
-- keeps it admin-only.
drop policy if exists group_alerts_member_read on public.group_alerts;
create policy group_alerts_member_read on public.group_alerts
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists group_alerts_member_insert on public.group_alerts;
create policy group_alerts_member_insert on public.group_alerts
  for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());

drop policy if exists group_alerts_member_update on public.group_alerts;
create policy group_alerts_member_update on public.group_alerts
  for update to authenticated
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));

drop policy if exists group_alerts_member_delete on public.group_alerts;
create policy group_alerts_member_delete on public.group_alerts
  for delete to authenticated using (public.is_group_member(group_id));

-- expenses: members read and create; only the creator edits; nobody deletes.
drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses
  for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());

drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses
  for update to authenticated
  using (created_by = auth.uid() and public.is_group_member(group_id))
  with check (created_by = auth.uid() and public.is_group_member(group_id));

-- shares are written by triggers and only readable by group members.
drop policy if exists shares_read on public.expense_shares;
create policy shares_read on public.expense_shares
  for select to authenticated
  using (exists (
    select 1 from public.expenses e
    where e.id = expense_id and public.is_group_member(e.group_id)
  ));

-- settlements: members read, the payer records, only the recipient confirms.
drop policy if exists settlements_read on public.settlements;
create policy settlements_read on public.settlements
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists settlements_insert on public.settlements;
create policy settlements_insert on public.settlements
  for insert to authenticated
  with check (
    public.is_group_member(group_id)
    and from_user = auth.uid()
    and status = 'pending'
  );

drop policy if exists settlements_confirm on public.settlements;
create policy settlements_confirm on public.settlements
  for update to authenticated
  using (public.is_group_member(group_id) and to_user = auth.uid())
  with check (public.is_group_member(group_id) and to_user = auth.uid());

-- personal wallet: owner-only, no exceptions.
drop policy if exists personal_owner on public.personal_transactions;
create policy personal_owner on public.personal_transactions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists budgets_owner on public.budgets;
create policy budgets_owner on public.budgets
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- notifications: recipient reads and marks read; only triggers insert.
drop policy if exists notifications_owner_read on public.notifications;
create policy notifications_owner_read on public.notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists notifications_owner_update on public.notifications;
create policy notifications_owner_update on public.notifications
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- audit trail: readable by members, writable only by definer triggers.
drop policy if exists audit_read on public.audit_logs;
create policy audit_read on public.audit_logs
  for select to authenticated using (public.is_group_member(group_id));

-- ---------------------------------------------------------------------------
-- 11. Privileges
-- ---------------------------------------------------------------------------
-- Start from a closed door for every client role, then grant the narrow set the
-- app actually uses. RLS still filters rows on top of these grants.
grant usage on schema public to authenticated;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
revoke all on all functions in schema public from authenticated;
revoke all on all functions in schema public from public;

-- profiles: public columns readable, preferences writable by the owner only.
revoke all on public.profiles from authenticated;
grant select (id, username, display_name, avatar_url, avatar_tone, base_currency, created_at)
  on public.profiles to authenticated;
grant update (username, display_name, avatar_url, avatar_tone, base_currency,
              pin_hash, pin_enabled, onboarded)
  on public.profiles to authenticated;

-- groups: no client INSERT (create_space() owns that) and no DELETE.
revoke all on public.groups from authenticated;
revoke delete on public.groups from authenticated;
grant select on public.groups to authenticated;
grant update (name, description, emoji, receipt_policy, public_balances) on public.groups to authenticated;

-- group_members: admins invite / pause / promote / remove.
revoke all on public.group_members from authenticated;
grant select, insert, delete on public.group_members to authenticated;
grant update (status, role) on public.group_members to authenticated;

-- expenses: read, create, edit. Never delete (and the delete trigger blocks it).
revoke all on public.expenses from authenticated;
grant select, insert, update on public.expenses to authenticated;

-- shares: read-only for clients; the trigger writes them.
revoke all on public.expense_shares from authenticated;
grant select on public.expense_shares to authenticated;

-- settlements: record a pending payment, confirm/decline as recipient.
revoke all on public.settlements from authenticated;
grant select, insert on public.settlements to authenticated;
grant update (status) on public.settlements to authenticated;

-- wallet + budgets: full control for their owner.
revoke all on public.personal_transactions from authenticated;
grant select, insert, update, delete on public.personal_transactions to authenticated;

revoke all on public.budgets from authenticated;
grant select, insert, update, delete on public.budgets to authenticated;

-- notifications: read + mark read. Inserts come from triggers only.
revoke all on public.notifications from authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- audit: read-only for members.
revoke all on public.audit_logs from authenticated;
grant select on public.audit_logs to authenticated;

-- RPCs callable from the browser. notify_group_members() is deliberately absent.
grant execute on function
  public.is_group_member(uuid),
  public.is_group_admin(uuid),
  public.path_group_id(text),
  public.my_profile(),
  public.search_profiles(text),
  public.create_space(text, public.currency_code, public.receipt_policy, text, text),
  public.join_group_by_code(text)
to authenticated;

-- ---------------------------------------------------------------------------
-- 12. Balance view (zero-sum by construction)
-- ---------------------------------------------------------------------------
create or replace view public.group_balances
with (security_invoker = true) as
with paid as (
  select group_id, paid_by as user_id, sum(amount) as total
  from public.expenses
  group by group_id, paid_by
),
shares as (
  select e.group_id, s.user_id, sum(s.amount) as total
  from public.expense_shares s
  join public.expenses e on e.id = s.expense_id
  group by e.group_id, s.user_id
),
settled_out as (
  select group_id, from_user as user_id, sum(amount) as total
  from public.settlements
  where status = 'confirmed'
  group by group_id, from_user
),
settled_in as (
  select group_id, to_user as user_id, sum(amount) as total
  from public.settlements
  where status = 'confirmed'
  group by group_id, to_user
)
select
  m.group_id,
  m.user_id,
  round(
    coalesce(paid.total, 0)
    - coalesce(shares.total, 0)
    + coalesce(settled_out.total, 0)
    - coalesce(settled_in.total, 0)
  , 2) as net
from public.group_members m
left join paid        on paid.group_id        = m.group_id and paid.user_id        = m.user_id
left join shares      on shares.group_id      = m.group_id and shares.user_id      = m.user_id
left join settled_out on settled_out.group_id = m.group_id and settled_out.user_id = m.user_id
left join settled_in  on settled_in.group_id  = m.group_id and settled_in.user_id  = m.user_id;

grant select on public.group_balances to authenticated;

-- ---------------------------------------------------------------------------
-- 13. Private receipt storage
-- ---------------------------------------------------------------------------
-- Object path convention: <group_id>/<expense_id>/<filename>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'receipts', 'receipts', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists receipts_read on storage.objects;
create policy receipts_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and public.is_group_member(public.path_group_id(name))
  );

drop policy if exists receipts_insert on storage.objects;
create policy receipts_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and public.is_group_member(public.path_group_id(name))
  );

-- Needed because the client uploads with { upsert: true }.
drop policy if exists receipts_update on storage.objects;
create policy receipts_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'receipts'
    and (owner = auth.uid() or public.is_group_admin(public.path_group_id(name)))
  )
  with check (
    bucket_id = 'receipts'
    and (owner = auth.uid() or public.is_group_admin(public.path_group_id(name)))
  );

drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'receipts'
    and (owner = auth.uid() or public.is_group_admin(public.path_group_id(name)))
  );

-- ---------------------------------------------------------------------------
-- 14. Realtime (matches subscribeToWorkspace in lib/supabase/api.ts)
-- ---------------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.expenses;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.settlements;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.group_members;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.audit_logs;
exception when duplicate_object then null; end $$;

do $$ begin
  alter publication supabase_realtime add table public.personal_transactions;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 15. Backfill for auth users that already existed before this schema
-- ---------------------------------------------------------------------------
-- Safe on a fresh project (the loop simply finds nothing). Mirrors
-- handle_new_user() so the app never sees a signed-in user without a profile.
do $$
declare
  u record;
  candidate text;
  suffix integer;
begin
  for u in
    select au.id, au.email, au.raw_user_meta_data
    from auth.users au
    left join public.profiles p on p.id = au.id
    where p.id is null
  loop
    candidate := lower(regexp_replace(
      coalesce(u.raw_user_meta_data ->> 'username', split_part(coalesce(u.email, ''), '@', 1)),
      '[^a-z0-9._]', '', 'g'
    ));

    if candidate is null or char_length(candidate) < 3 then
      candidate := 'member';
    end if;

    candidate := left(candidate, 16);
    suffix := 0;

    while exists (select 1 from public.profiles where username = candidate) loop
      suffix := suffix + 1;
      candidate := left(candidate, 16) || suffix::text;
    end loop;

    insert into public.profiles (id, username, display_name)
    values (
      u.id,
      candidate,
      coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), initcap(replace(candidate, '.', ' ')))
    )
    on conflict (id) do nothing;

    insert into public.budgets (user_id, category, monthly_limit)
    values
      (u.id, 'food', 2500),
      (u.id, 'groceries', 1800),
      (u.id, 'transport', 800),
      (u.id, 'entertainment', 700),
      (u.id, 'study', 1200),
      (u.id, 'shopping', 2000)
    on conflict (user_id, category) do nothing;
  end loop;
end $$;

-- ============================================================================
-- Verification (run these manually after applying)
-- ----------------------------------------------------------------------------
--   -- rounding rule: 247.70 each, payer absorbs 0.15
--   select public.mizan_share(742.85, 3);          -- 247.70
--   select public.mizan_share(33.30, 4);           -- 8.40
--
--   -- every space must net to zero
--   select group_id, sum(net) from public.group_balances group by group_id;
--
--   -- the helper must not be callable as an RPC by a client role
--   set role authenticated;
--   select public.notify_group_members(gen_random_uuid(), 'x', 'x', 'x');  -- error 42501
--   reset role;
--
--   -- deletes must fail
--   delete from public.expenses where false;       -- trigger stays armed
--
--   -- bucket must exist and be private
--   select id, public from storage.buckets where id = 'receipts';          -- receipts | false
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 12. Service-role settlement confirmation (push notification action)
-- ---------------------------------------------------------------------------
drop function if exists public.confirm_settlement_service(uuid, uuid);
create function public.confirm_settlement_service(
  p_settlement uuid,
  p_recipient uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_claimed uuid;
begin
  if p_settlement is null or p_recipient is null then
    raise exception 'settlement and recipient are required';
  end if;

  perform set_config('request.jwt.claim.sub', p_recipient::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Atomic claim: only the first caller to move the row out of pending gets
  -- its id back. Replays affect 0 rows and return null.
  update public.settlements
     set status = 'confirmed'
   where id = p_settlement
     and to_user = p_recipient
     and status = 'pending'
  returning id into v_claimed;

  return v_claimed;
end $$;

revoke all on function public.confirm_settlement_service(uuid, uuid) from public;
revoke all on function public.confirm_settlement_service(uuid, uuid) from anon;
revoke all on function public.confirm_settlement_service(uuid, uuid) from authenticated;
grant execute on function public.confirm_settlement_service(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 13. PIN security: DB-backed rate limiting (service role only)
-- ---------------------------------------------------------------------------
create table if not exists public.pin_attempts (
  attempt_key       text primary key,
  failed_count      integer not null default 0,
  window_started_at timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.pin_attempts enable row level security;
revoke all on public.pin_attempts from public;
revoke all on public.pin_attempts from anon;
revoke all on public.pin_attempts from authenticated;

create or replace function public.pin_rate_limit_status(p_key text)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_failed integer;
  v_start timestamptz;
begin
  if p_key is null or length(p_key) = 0 then
    return query select false, 900;
    return;
  end if;

  select pa.failed_count, pa.window_started_at
    into v_failed, v_start
    from public.pin_attempts pa
   where pa.attempt_key = p_key;

  if not found then
    return query select true, 0;
    return;
  end if;

  if v_start <= now() - interval '15 minutes' then
    return query select true, 0;
    return;
  end if;

  return query
    select (v_failed < 5),
           greatest(0, ceil(extract(epoch from (v_start + interval '15 minutes' - now()))))::integer;
end $$;

create or replace function public.register_pin_failure(p_key text)
returns table (failed_count integer, retry_after_seconds integer)
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_failed integer;
  v_start timestamptz;
begin
  insert into public.pin_attempts as pa
    (attempt_key, failed_count, window_started_at, updated_at)
  values
    (p_key, 1, now(), now())
  on conflict (attempt_key) do update
    set failed_count = case
          when pa.window_started_at <= now() - interval '15 minutes' then 1
          else pa.failed_count + 1
        end,
        window_started_at = case
          when pa.window_started_at <= now() - interval '15 minutes' then now()
          else pa.window_started_at
        end,
        updated_at = now()
  returning pa.failed_count, pa.window_started_at into v_failed, v_start;

  return query
    select v_failed,
           greatest(0, ceil(extract(epoch from (v_start + interval '15 minutes' - now()))))::integer;
end $$;

create or replace function public.reset_pin_failures(p_key text)
returns void
language sql
security definer set search_path = public, pg_temp
as $$
  delete from public.pin_attempts where attempt_key = p_key;
$$;

revoke all on function public.pin_rate_limit_status(text) from public;
revoke all on function public.pin_rate_limit_status(text) from anon;
revoke all on function public.pin_rate_limit_status(text) from authenticated;
grant execute on function public.pin_rate_limit_status(text) to service_role;

revoke all on function public.register_pin_failure(text) from public;
revoke all on function public.register_pin_failure(text) from anon;
revoke all on function public.register_pin_failure(text) from authenticated;
grant execute on function public.register_pin_failure(text) to service_role;

revoke all on function public.reset_pin_failures(text) from public;
revoke all on function public.reset_pin_failures(text) from anon;
revoke all on function public.reset_pin_failures(text) from authenticated;
grant execute on function public.reset_pin_failures(text) to service_role;
