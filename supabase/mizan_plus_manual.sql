-- ============================================================================
-- MIZAN — Mizan Plus: plan fields, manual activation & anti-tampering
-- ----------------------------------------------------------------------------
-- Idempotent migration. Run AFTER:
--   supabase/schema.sql
--   supabase/group_admin_policies.sql
--   supabase/security_hardening.sql
--   supabase/pin_hash_protection.sql
--   supabase/group_alerts.sql / fix_alerts.sql
--   supabase/p0_migrations.sql
--   supabase/p1_migrations.sql
--   supabase/partial_settlement.sql
--   supabase/private_expenses.sql
--   supabase/operational_cleanup.sql
--
-- No payment gateway is added here. Activation is manual (MTN MoMo / local
-- transfer / WhatsApp confirmation) and is granted only by a trusted server
-- role (service_role) or the SQL Editor through grant_plus_plan().
--
-- What it does:
--   1. Adds profiles.plan ('free' | 'plus') and profiles.plan_expires_at.
--   2. Blocks client updates of plan / plan_expires_at (trigger + column
--      grants). service_role and SQL Editor sessions (auth.uid() is null)
--      remain allowed.
--   3. Creates upgrade_requests with RLS: own pending INSERT + own SELECT,
--      no client UPDATE or DELETE.
--   4. Adds grant_plus_plan() (SECURITY DEFINER, revoked from client roles).
--   5. Rebuilds my_profile() with plan, plan_expires_at and is_plus.
--      pin_enabled stays; pin_hash stays strictly absent.
--   6. Rebuilds create_space() with the Free plan limit: max 1 owned space.
--      Existing spaces are never hidden or locked when Plus expires.
--   7. Leaves settlements_before_write(), audit_action and every private
--      expense filter untouched (get_workspace() is not redefined here).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Plan columns
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists plan text not null default 'free'
    check (plan in ('free', 'plus'));
alter table public.profiles
  add column if not exists plan_expires_at timestamptz;

comment on column public.profiles.plan is
  'Subscription tier: free or plus. Updated only by grant_plus_plan() or trusted server/SQL sessions.';
comment on column public.profiles.plan_expires_at is
  'NULL on free; on plus a future timestamp is active and a past timestamp means expired (downgrade to free limits without losing spaces).';

-- ---------------------------------------------------------------------------
-- 2. Anti-tampering: clients cannot change plan or plan_expires_at
-- ---------------------------------------------------------------------------
create or replace function public.profiles_protect_plan()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), '');
begin
  -- Parse request.jwt.claims defensively: a missing or malformed claim must
  -- never break a normal profile update.
  if v_role = '' then
    begin
      v_role := coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
        ''
      );
    exception when others then
      v_role := '';
    end;
  end if;

  -- Trusted sessions: service_role requests and direct SQL Editor / owner
  -- sessions (where auth.uid() is null). Authenticated users carry auth.uid().
  -- Only the two plan columns are protected; safe profile columns still update.
  if auth.uid() is not null and v_role not in ('service_role', 'supabase_admin') then
    if new.plan is distinct from old.plan
       or new.plan_expires_at is distinct from old.plan_expires_at then
      raise exception 'MZN_PLAN_PROTECTED: plan and plan_expires_at cannot be changed by clients'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists profiles_protect_plan on public.profiles;
create trigger profiles_protect_plan
  before update on public.profiles
  for each row execute function public.profiles_protect_plan();

-- Column privilege guard: even if a table-level UPDATE grant is ever added,
-- clients never get column-level UPDATE on the plan fields. The safe profile
-- columns granted by schema.sql stay writable by their owner.
revoke update (plan, plan_expires_at) on public.profiles from authenticated;
revoke update (plan, plan_expires_at) on public.profiles from anon;
revoke all on public.profiles from anon;
grant update (username, display_name, avatar_url, avatar_tone, base_currency,
              pin_enabled, onboarded)
  on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Manual upgrade requests
-- ---------------------------------------------------------------------------
create table if not exists public.upgrade_requests (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  method         text not null check (method in ('mtn_momo', 'local_transfer', 'whatsapp')),
  reference_code text null,
  note           text null,
  status         text not null default 'pending'
                   check (status in ('pending', 'approved', 'rejected')),
  created_at     timestamptz not null default now()
);

create index if not exists upgrade_requests_user_idx
  on public.upgrade_requests (user_id, created_at desc);

comment on table public.upgrade_requests is
  'Manual Mizan Plus activation requests. Clients insert their own pending row and read their own rows only.';

alter table public.upgrade_requests enable row level security;

drop policy if exists upgrade_requests_select_own on public.upgrade_requests;
create policy upgrade_requests_select_own on public.upgrade_requests
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists upgrade_requests_insert_own_pending on public.upgrade_requests;
create policy upgrade_requests_insert_own_pending on public.upgrade_requests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

-- No UPDATE and no DELETE policies: a client can never approve itself or
-- erase its history. Privileges match the policies.
revoke all on public.upgrade_requests from anon;
revoke all on public.upgrade_requests from authenticated;
grant select, insert on public.upgrade_requests to authenticated;
grant all on public.upgrade_requests to service_role;

-- ---------------------------------------------------------------------------
-- 4. Trusted activation RPC (service_role / SQL Editor only)
-- ---------------------------------------------------------------------------
drop function if exists public.grant_plus_plan(uuid, integer);

create function public.grant_plus_plan(
  target_user_id uuid,
  duration_days integer default 30
)
returns table (plan text, plan_expires_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_days integer := least(greatest(coalesce(duration_days, 30), 1), 3650);
  v_expires timestamptz;
begin
  if target_user_id is null then
    raise exception 'target_user_id is required';
  end if;

  update public.profiles p
     set plan = 'plus',
         plan_expires_at = greatest(coalesce(p.plan_expires_at, now()), now())
           + make_interval(days => v_days)
   where p.id = target_user_id
  returning p.plan_expires_at into v_expires;

  if not found then
    raise exception 'profile % not found', target_user_id;
  end if;

  update public.upgrade_requests r
     set status = 'approved'
   where r.user_id = target_user_id
     and r.status = 'pending';

  return query select 'plus'::text, v_expires;
end $$;

comment on function public.grant_plus_plan(uuid, integer) is
  'Manual Mizan Plus activation. Extends from max(current expiry, now) and approves pending requests. service_role / SQL Editor only.';

revoke all on function public.grant_plus_plan(uuid, integer) from public;
revoke all on function public.grant_plus_plan(uuid, integer) from anon;
revoke all on function public.grant_plus_plan(uuid, integer) from authenticated;
grant execute on function public.grant_plus_plan(uuid, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 5. my_profile(): add plan status, keep pin_enabled, never return pin_hash
-- ---------------------------------------------------------------------------
-- Return columns change, so the old definition is dropped and recreated.
-- get_workspace() embeds to_jsonb(x) from my_profile(), so it picks up the new
-- keys automatically and keeps every private-expense filter untouched.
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
  created_at timestamptz,
  plan text,
  plan_expires_at timestamptz,
  is_plus boolean
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.avatar_tone,
         p.base_currency, p.pin_enabled, p.onboarded, p.created_at,
         p.plan,
         p.plan_expires_at,
         coalesce(
           p.plan = 'plus'
           and (p.plan_expires_at is null or p.plan_expires_at > now()),
           false
         ) as is_plus
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.my_profile() from public;
revoke all on function public.my_profile() from anon;
revoke all on function public.my_profile() from authenticated;
grant execute on function public.my_profile() to authenticated;
grant execute on function public.my_profile() to service_role;

-- ---------------------------------------------------------------------------
-- 6. Server-side Free tier limit on create_space()
-- ---------------------------------------------------------------------------
-- Mirrors schema.sql create_space() with one guard: a Free account (or an
-- expired Plus account) may own at most 1 created space. Joining someone
-- else's space is never blocked (join_group_by_code is not changed). Existing
-- spaces stay readable and editable after expiry or for legacy accounts that
-- already own more than one space; only creating another one is blocked.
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
  v_plan text;
  v_expires timestamptz;
  v_owned integer;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  if p_name is null or char_length(trim(p_name)) < 2 then
    raise exception 'give the space a name of at least 2 characters';
  end if;

  -- Serialize concurrent create_space calls per user, then lock the caller's
  -- profile row, so two parallel requests cannot both pass the Free limit.
  perform pg_advisory_xact_lock(hashtext('mizan:create_space:' || auth.uid()::text));

  select p.plan, p.plan_expires_at
    into v_plan, v_expires
  from public.profiles p
  where p.id = auth.uid()
  for update;

  if not (
    coalesce(v_plan, 'free') = 'plus'
    and (v_expires is null or v_expires > now())
  ) then
    select count(*)
      into v_owned
    from public.groups g
    where g.created_by = auth.uid();

    if v_owned >= 1 then
      raise exception 'MZN_PLAN_LIMIT: Free plan includes 1 shared space. Upgrade to Mizan Plus to create more. / الخطة المجانية تشمل مساحة مشتركة واحدة. رقِّ إلى ميزان بلس لإنشاء المزيد.'
        using errcode = 'P0001';
    end if;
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

-- Space creation must go strictly through create_space(). schema.sql already
-- has no INSERT policy/grant for groups; these lines harden any project whose
-- grants drifted. create_space() is SECURITY DEFINER and unaffected.
drop policy if exists groups_insert on public.groups;
revoke insert on public.groups from authenticated;
revoke insert on public.groups from anon;
revoke insert on public.groups from public;

revoke all on function public.create_space(text, public.currency_code, public.receipt_policy, text, text) from public;
revoke all on function public.create_space(text, public.currency_code, public.receipt_policy, text, text) from anon;
grant execute on function public.create_space(text, public.currency_code, public.receipt_policy, text, text) to authenticated;

notify pgrst, 'reload schema';
