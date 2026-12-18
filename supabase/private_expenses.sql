-- ============================================================================
-- MIZAN — private shared expenses & settlements
-- ----------------------------------------------------------------------------
-- Run AFTER:
--   supabase/schema.sql
--   supabase/group_admin_policies.sql
--   supabase/security_hardening.sql
--   supabase/group_alerts.sql / fix_alerts.sql
--   supabase/pin_hash_protection.sql
--   supabase/p0_migrations.sql
--   supabase/p1_migrations.sql
--   supabase/partial_settlement.sql
-- This file supersedes public.settlements_before_write() from
-- partial_settlement.sql. It is idempotent and safe to run more than once.
--
-- What it does:
--   1. Adds is_private boolean to expenses and settlements.
--   2. Adds visibility helpers and tightens RLS on expenses, expense_shares,
--      settlements, audit_logs and receipt storage.
--   3. Makes expense/settlement triggers write private audit rows and notify
--      only involved members and admins for private records.
--   4. Rebuilds settlements_before_write() with:
--        • overpay validation on INSERT only (confirming a pending row is never
--          blocked by its own pending amount)
--        • a per group/pair advisory transaction lock so concurrent inserts
--          cannot both spend the same payable balance
--        • simplified debt support (A pays B when A owes C and C owes B)
--        • visibility filtering for the acting user, and a generic overpay
--          error that never reveals a private debt amount
--   5. Rebuilds get_workspace() with explicit visibility filters (defence in
--      depth on top of RLS / SECURITY INVOKER).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Columns and indexes
-- ---------------------------------------------------------------------------
alter table public.expenses
  add column if not exists is_private boolean not null default false;
alter table public.settlements
  add column if not exists is_private boolean not null default false;

create index if not exists expenses_private_idx
  on public.expenses (group_id) where is_private;
create index if not exists settlements_private_idx
  on public.settlements (group_id) where is_private;

-- ---------------------------------------------------------------------------
-- 2. Visibility helpers (SECURITY DEFINER; always keyed to auth.uid())
-- ---------------------------------------------------------------------------
create or replace function public.can_view_expense(p_expense uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.expenses e
    where e.id = p_expense
      and public.is_group_member(e.group_id)
      and (
        not e.is_private
        or e.created_by = auth.uid()
        or e.paid_by = auth.uid()
        or auth.uid() = any(e.participants)
        or public.is_group_admin(e.group_id)
      )
  );
$$;

create or replace function public.can_view_settlement(p_settlement uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.settlements s
    where s.id = p_settlement
      and public.is_group_member(s.group_id)
      and (
        not s.is_private
        or s.from_user = auth.uid()
        or s.to_user = auth.uid()
        or public.is_group_admin(s.group_id)
      )
  );
$$;

-- Receipts live at <group_id>/<expense_id>/<file>. A receipt attached to a
-- private expense is visible only to the people who can see that expense.
create or replace function public.can_view_receipt(object_name text)
returns boolean
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  gid uuid := public.path_group_id(object_name);
  seg text := split_part(coalesce(object_name, ''), '/', 2);
  eid uuid;
  found_id uuid;
begin
  if gid is null or not public.is_group_member(gid) then
    return false;
  end if;

  if seg ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    eid := seg::uuid;
    if exists (
      select 1 from public.expenses e where e.id = eid and e.group_id = gid
    ) then
      return public.can_view_expense(eid);
    end if;
  end if;

  -- Legacy paths: resolve the object through the expense that stores this
  -- receipt_path, so a private expense's older receipt is not exposed either.
  select e.id into found_id
  from public.expenses e
  where e.group_id = gid
    and e.receipt_path = object_name
  limit 1;

  if found_id is not null then
    return public.can_view_expense(found_id);
  end if;

  -- A path with an expense id segment but no expense row is not readable.
  if seg ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  -- Older paths without an expense segment keep the member-only rule.
  return true;
end $$;

/**
 * Net balance per member built strictly from records visible to auth.uid() in
 * one space. Mirrors computeBalances() in lib/finance.ts and feeds the
 * simplified-debt check inside settlements_before_write().
 */
-- The old one-argument form is replaced by the parameterized version below.
drop function if exists public.settlement_visible_nets(uuid);

/**
 * Net balance per member built from records visible to auth.uid() in one
 * space. With p_public_only = true only public records are included (used to
 * validate a public settlement, which can never pay off a private debt). When
 * p_payer is given, that member's pending outgoing settlements are treated as
 * already reserved, so a direct and a simplified request cannot spend the same
 * debt twice.
 */
create or replace function public.settlement_visible_nets(
  p_group uuid,
  p_public_only boolean default false,
  p_payer uuid default null
)
returns table (user_id uuid, net numeric)
language sql stable security definer set search_path = public, pg_temp
as $$
  with viewer as (
    select
      coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) as uid,
      public.is_group_admin(p_group) as is_admin
  ),
  vis_expenses as (
    select e.id, e.paid_by, e.amount
    from public.expenses e, viewer v
    where e.group_id = p_group
      and (
        case
          when coalesce(p_public_only, false) then not e.is_private
          else (
            not e.is_private
            or v.is_admin
            or e.created_by = v.uid
            or e.paid_by = v.uid
            or v.uid = any(e.participants)
          )
        end
      )
  ),
  paid as (
    select paid_by as uid, sum(amount) as total
    from vis_expenses
    group by paid_by
  ),
  shares as (
    select s.user_id as uid, sum(s.amount) as total
    from public.expense_shares s
    join vis_expenses e on e.id = s.expense_id
    group by s.user_id
  ),
  vis_settlements as (
    select s.from_user, s.to_user, s.amount
    from public.settlements s, viewer v
    where s.group_id = p_group
      and s.status = 'confirmed'
      and (
        case
          when coalesce(p_public_only, false) then not s.is_private
          else (
            not s.is_private
            or v.is_admin
            or s.from_user = v.uid
            or s.to_user = v.uid
          )
        end
      )
  ),
  vis_pending as (
    select s.from_user, s.to_user, s.amount
    from public.settlements s, viewer v
    where p_payer is not null
      and s.group_id = p_group
      and s.status = 'pending'
      and s.from_user = p_payer
      and (
        case
          when coalesce(p_public_only, false) then not s.is_private
          else (
            not s.is_private
            or v.is_admin
            or s.from_user = v.uid
            or s.to_user = v.uid
          )
        end
      )
  ),
  settled_out as (
    select from_user as uid, sum(amount) as total
    from vis_settlements
    group by from_user
  ),
  settled_in as (
    select to_user as uid, sum(amount) as total
    from vis_settlements
    group by to_user
  ),
  pending_out as (
    select from_user as uid, sum(amount) as total
    from vis_pending
    group by from_user
  ),
  pending_in as (
    select to_user as uid, sum(amount) as total
    from vis_pending
    group by to_user
  )
  select
    m.user_id,
    round(
      coalesce(paid.total, 0)
      - coalesce(shares.total, 0)
      + coalesce(settled_out.total, 0)
      - coalesce(settled_in.total, 0)
      + coalesce(pending_out.total, 0)
      - coalesce(pending_in.total, 0)
    , 2) as net
  from public.group_members m
  left join paid on paid.uid = m.user_id
  left join shares on shares.uid = m.user_id
  left join settled_out on settled_out.uid = m.user_id
  left join settled_in on settled_in.uid = m.user_id
  left join pending_out on pending_out.uid = m.user_id
  left join pending_in on pending_in.uid = m.user_id
  where m.group_id = p_group;
$$;

/**
 * Server-authored notifications restricted to involved members and space
 * admins. Never broadcasts a private record to the whole group.
 */
create or replace function public.notify_private_members(
  p_group uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_recipient uuid default null,
  p_involved uuid[] default null
)
returns void
language sql security definer set search_path = public, pg_temp
as $$
  insert into public.notifications (user_id, group_id, kind, title, body)
  select m.user_id, p_group, p_kind, p_title, p_body
  from public.group_members m
  where m.group_id = p_group
    and m.status = 'active'
    and (
      m.role = 'admin'
      or m.user_id = any(coalesce(p_involved, array[]::uuid[]))
    )
    and (p_recipient is null or m.user_id = p_recipient)
    and m.user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
$$;

-- ---------------------------------------------------------------------------
-- 3. RLS policies
-- ---------------------------------------------------------------------------
drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses
  for select to authenticated
  using (public.can_view_expense(id));

drop policy if exists shares_read on public.expense_shares;
create policy shares_read on public.expense_shares
  for select to authenticated
  using (public.can_view_expense(expense_id));

drop policy if exists settlements_read on public.settlements;
create policy settlements_read on public.settlements
  for select to authenticated
  using (public.can_view_settlement(id));

drop policy if exists audit_read on public.audit_logs;
create policy audit_read on public.audit_logs
  for select to authenticated
  using (
    public.is_group_member(group_id)
    and case
      when entity = 'expense' then public.can_view_expense(entity_id)
      when entity = 'settlement' then public.can_view_settlement(entity_id)
      else true
    end
  );

-- ---------------------------------------------------------------------------
-- 4. Receipt storage: block private expense receipts from other members
-- ---------------------------------------------------------------------------
drop policy if exists receipts_read on storage.objects;
create policy receipts_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and public.can_view_receipt(name)
  );

-- ---------------------------------------------------------------------------
-- 5. Expense triggers: private audit + private notifications
-- ---------------------------------------------------------------------------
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
      'rounding_delta', new.rounding_delta,
      'is_private', new.is_private
    )
  );

  if new.is_private then
    perform public.notify_private_members(
      new.group_id,
      'expense.created',
      format('New bill in %s', coalesce(space, 'your space')),
      format('%s logged %s · %s %s', coalesce(actor, 'Member'), new.title, new.currency, new.amount),
      null,
      array(
        select distinct x
        from unnest(new.participants || array[new.paid_by, new.created_by]) as x
        where x is not null
      )
    );
  else
    perform public.notify_group_members(
      new.group_id,
      'expense.created',
      format('New bill in %s', coalesce(space, 'your space')),
      format('%s logged %s · %s %s', coalesce(actor, 'Member'), new.title, new.currency, new.amount),
      null
    );
  end if;

  return new;
end $$;

drop trigger if exists expenses_after_insert on public.expenses;
create trigger expenses_after_insert after insert on public.expenses
  for each row execute function public.expenses_after_insert();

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
      'paid_by', old.paid_by,
      'is_private', old.is_private
    ),
    jsonb_build_object(
      'title', new.title,
      'amount', new.amount,
      'currency', new.currency,
      'participants', new.participants,
      'paid_by', new.paid_by,
      'is_private', new.is_private
    )
  );

  if new.is_private then
    perform public.notify_private_members(
      new.group_id,
      'expense.edited',
      format('%s was edited', new.title),
      format(
        '%s updated a bill in %s. The previous version is kept in the audit trail.',
        coalesce(actor, 'Member'),
        coalesce(space, 'your space')
      ),
      null,
      array(
        select distinct x
        from unnest(
          new.participants || array[new.paid_by, new.created_by, old.paid_by] || old.participants
        ) as x
        where x is not null
      )
    );
  else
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
  end if;

  return new;
end $$;

drop trigger if exists expenses_after_update on public.expenses;
create trigger expenses_after_update after update on public.expenses
  for each row execute function public.expenses_after_update();

-- ---------------------------------------------------------------------------
-- 6. Settlements: privacy, simplified debt, concurrency lock, INSERT-only guard
-- ---------------------------------------------------------------------------
create or replace function public.settlements_before_write()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  group_currency public.currency_code;
  actor text;
  uid uuid := auth.uid();
  is_admin boolean;
  bill_debt numeric(14, 2) := 0;
  confirmed_net numeric(14, 2) := 0;
  direct_owed numeric(14, 2) := 0;
  simplified_owed numeric(14, 2) := 0;
  pending_out numeric(14, 2) := 0;
  pending_out_all numeric(14, 2) := 0;
  total_direct_owed numeric(14, 2) := 0;
  available_pair numeric(14, 2) := 0;
  available_global numeric(14, 2) := 0;
  owed numeric(25, 2) := 0;
  payable numeric(25, 2) := 0;
  debtors uuid[];
  damounts numeric[];
  creditors uuid[];
  camounts numeric[];
  i integer := 1;
  j integer := 1;
  guard integer := 0;
  pay numeric;
begin
  select currency into group_currency from public.groups where id = new.group_id;
  if group_currency is null then
    raise exception 'the space % does not exist', new.group_id;
  end if;
  new.currency := group_currency;
  is_admin := public.is_group_admin(new.group_id);

  if tg_op = 'INSERT' then
    new.is_private := coalesce(new.is_private, false);

    if uid is null or new.from_user <> uid then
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

    -- Serialize concurrent inserts in the whole space first (a direct A->C and
    -- a simplified A->B request touch different pairs but the same debt), then
    -- per pair as before, so two requests cannot pass the check together.
    perform pg_advisory_xact_lock(hashtext(new.group_id::text || ':settlement'));
    perform pg_advisory_xact_lock(
      hashtext(new.group_id::text || ':' || new.from_user::text),
      hashtext(new.to_user::text)
    );

    -- A public settlement may only settle public records; a private one sees
    -- the records visible to its creator (including their own private rows).
    -- Direct bill debt from the payer to the recipient.
    select coalesce(sum(case when e.paid_by = new.to_user then s.amount else -s.amount end), 0)
      into bill_debt
    from public.expense_shares s
    join public.expenses e on e.id = s.expense_id
    where e.group_id = new.group_id
      and s.user_id <> e.paid_by
      and (
        (new.is_private and (
          not e.is_private
          or is_admin
          or e.created_by = uid
          or e.paid_by = uid
          or uid = any(e.participants)
        ))
        or (not new.is_private and not e.is_private)
      )
      and (
        (e.paid_by = new.to_user and s.user_id = new.from_user)
        or (e.paid_by = new.from_user and s.user_id = new.to_user)
      );

    -- Confirmed settlements between this pair in the same visibility scope.
    select coalesce(sum(case
             when st.from_user = new.from_user and st.to_user = new.to_user then st.amount
             else -st.amount
           end), 0)
      into confirmed_net
    from public.settlements st
    where st.group_id = new.group_id
      and st.status = 'confirmed'
      and (
        (new.is_private and (
          not st.is_private
          or is_admin
          or st.from_user = uid
          or st.to_user = uid
        ))
        or (not new.is_private and not st.is_private)
      )
      and (
        (st.from_user = new.from_user and st.to_user = new.to_user)
        or (st.from_user = new.to_user and st.to_user = new.from_user)
      );

    direct_owed := greatest(0, round(bill_debt - confirmed_net, 2));

    -- Simplified transfer from payer to recipient: balances from the same
    -- visibility scope, with the payer's pending outgoing requests already
    -- reserved, then the same greedy matching as simplifyDebts() in
    -- lib/finance.ts.
    select
      coalesce(array_agg(user_id order by (-net) desc, user_id), array[]::uuid[]),
      coalesce(array_agg(-net order by (-net) desc, user_id), array[]::numeric[])
    into debtors, damounts
    from public.settlement_visible_nets(new.group_id, not new.is_private, new.from_user) n
    where n.net < -0.004;

    select
      coalesce(array_agg(user_id order by net desc, user_id), array[]::uuid[]),
      coalesce(array_agg(net order by net desc, user_id), array[]::numeric[])
    into creditors, camounts
    from public.settlement_visible_nets(new.group_id, not new.is_private, new.from_user) n
    where n.net > 0.004;

    while i <= coalesce(array_length(debtors, 1), 0)
      and j <= coalesce(array_length(creditors, 1), 0)
      and guard < 200
    loop
      guard := guard + 1;
      pay := least(damounts[i], camounts[j]);
      if pay > 0.004 and debtors[i] = new.from_user and creditors[j] = new.to_user then
        simplified_owed := simplified_owed + pay;
      end if;
      damounts[i] := damounts[i] - pay;
      camounts[j] := camounts[j] - pay;
      if damounts[i] <= 0.004 then i := i + 1; end if;
      if camounts[j] <= 0.004 then j := j + 1; end if;
    end loop;

    simplified_owed := round(simplified_owed, 2);

    -- Pending outgoing requests between the same pair reserve part of the
    -- pair's debt. All pending outgoing requests from the payer also reserve
    -- the payer's total direct debt, so an overlapping pair (direct A->C and
    -- simplified A->B) cannot spend the same debt twice.
    select coalesce(sum(st.amount), 0)
      into pending_out
    from public.settlements st
    where st.group_id = new.group_id
      and st.status = 'pending'
      and st.from_user = new.from_user
      and st.to_user = new.to_user
      and (
        (new.is_private and (
          not st.is_private
          or is_admin
          or st.from_user = uid
          or st.to_user = uid
        ))
        or (not new.is_private and not st.is_private)
      );

    select coalesce(sum(st.amount), 0)
      into pending_out_all
    from public.settlements st
    where st.group_id = new.group_id
      and st.status = 'pending'
      and st.from_user = new.from_user
      and (
        (new.is_private and (
          not st.is_private
          or is_admin
          or st.from_user = uid
          or st.to_user = uid
        ))
        or (not new.is_private and not st.is_private)
      );

    -- Gross direct debt of the payer across every counterparty in scope.
    select coalesce(sum(greatest(0, round(pair_bill - pair_confirmed, 2))), 0)
      into total_direct_owed
    from (
      select
        coalesce((
          select sum(case when e.paid_by = m.user_id then s.amount else -s.amount end)
          from public.expense_shares s
          join public.expenses e on e.id = s.expense_id
          where e.group_id = new.group_id
            and s.user_id <> e.paid_by
            and (
              (new.is_private and (
                not e.is_private
                or is_admin
                or e.created_by = uid
                or e.paid_by = uid
                or uid = any(e.participants)
              ))
              or (not new.is_private and not e.is_private)
            )
            and (
              (e.paid_by = m.user_id and s.user_id = new.from_user)
              or (e.paid_by = new.from_user and s.user_id = m.user_id)
            )
        ), 0) as pair_bill,
        coalesce((
          select sum(case when st.from_user = new.from_user then st.amount else -st.amount end)
          from public.settlements st
          where st.group_id = new.group_id
            and st.status = 'confirmed'
            and (
              (new.is_private and (
                not st.is_private
                or is_admin
                or st.from_user = uid
                or st.to_user = uid
              ))
              or (not new.is_private and not st.is_private)
            )
            and (
              (st.from_user = new.from_user and st.to_user = m.user_id)
              or (st.from_user = m.user_id and st.to_user = new.from_user)
            )
        ), 0) as pair_confirmed
      from public.group_members m
      where m.group_id = new.group_id
        and m.user_id <> new.from_user
    ) pairs;

    owed := greatest(direct_owed, simplified_owed);
    available_pair := greatest(0, round(owed - pending_out, 2));
    available_global := greatest(0, round(total_direct_owed - pending_out_all, 2));
    payable := least(available_pair, available_global);

    -- Generic message: never reveal the amount or existence of private debt.
    if round(new.amount, 2) > round(payable, 2) + 0.004 then
      raise exception 'MZN_SETTLEMENT_OVERPAY: amount exceeds the payable balance'
        using errcode = 'P0001';
    end if;
  else
    if old.status <> 'pending' then
      raise exception 'this settlement is already settled';
    end if;
    if new.amount <> old.amount or new.from_user <> old.from_user or new.to_user <> old.to_user then
      raise exception 'a settlement amount or its parties cannot change';
    end if;
    if new.group_id <> old.group_id then
      raise exception 'a settlement cannot move between spaces';
    end if;
    new.is_private := old.is_private;
    if uid is null then
      raise exception 'only the parties can update a settlement';
    end if;

    if new.status = 'confirmed' then
      if uid <> old.to_user then
        raise exception 'only the recipient can confirm';
      end if;
    else
      -- The recipient declines a receipt; the sender withdraws a request.
      if uid <> old.to_user and uid <> old.from_user then
        raise exception 'only the parties can cancel a settlement';
      end if;
    end if;

    if new.status not in ('confirmed', 'declined') then
      raise exception 'invalid settlement update';
    end if;

    if new.status = 'confirmed' then
      new.confirmed_at := now();
      new.confirmed_by := uid;
    else
      new.confirmed_at := null;
      new.confirmed_by := null;
    end if;
  end if;

  select display_name into actor from public.profiles where id = uid;

  if tg_op = 'INSERT' then
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.requested', uid,
      coalesce(actor, 'Member'),
      format('Settlement of %s %s marked paid', new.amount, new.currency),
      jsonb_build_object(
        'amount', new.amount,
        'currency', new.currency,
        'note', new.note,
        'is_private', new.is_private
      )
    );

    if new.is_private then
      perform public.notify_private_members(
        new.group_id,
        'settlement.requested',
        format('%s marked a settlement as paid', coalesce(actor, 'Member')),
        format('%s %s · confirm receipt to clear it.', new.currency, new.amount),
        new.to_user,
        array[new.from_user, new.to_user]
      );
    else
      perform public.notify_group_members(
        new.group_id,
        'settlement.requested',
        format('%s marked a settlement as paid', coalesce(actor, 'Member')),
        format('%s %s · confirm receipt to clear it.', new.currency, new.amount),
        new.to_user
      );
    end if;
  elsif new.status = 'confirmed' then
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.confirmed', uid,
      coalesce(actor, 'Member'),
      format('Receipt of %s %s confirmed', new.amount, new.currency),
      jsonb_build_object(
        'amount', new.amount,
        'currency', new.currency,
        'is_private', new.is_private
      )
    );

    if new.is_private then
      perform public.notify_private_members(
        new.group_id,
        'settlement.confirmed',
        'Settlement confirmed',
        format('%s %s received — the ledger is clear.', new.currency, new.amount),
        new.from_user,
        array[new.from_user, new.to_user]
      );
    else
      perform public.notify_group_members(
        new.group_id,
        'settlement.confirmed',
        'Settlement confirmed',
        format('%s %s received — the ledger is clear.', new.currency, new.amount),
        new.from_user
      );
    end if;
  elsif uid = new.from_user then
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.cancelled', uid,
      coalesce(actor, 'Member'),
      format('Settlement of %s %s cancelled', new.amount, new.currency),
      jsonb_build_object('amount', new.amount, 'currency', new.currency, 'is_private', new.is_private)
    );
  else
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.declined', uid,
      coalesce(actor, 'Member'),
      format('Receipt of %s %s declined', new.amount, new.currency),
      jsonb_build_object('amount', new.amount, 'currency', new.currency, 'is_private', new.is_private)
    );
  end if;

  return new;
end $$;

drop trigger if exists settlements_before_write on public.settlements;
create trigger settlements_before_write before insert or update on public.settlements
  for each row execute function public.settlements_before_write();

-- ---------------------------------------------------------------------------
-- 7. get_workspace(): explicit private filters for every returned collection
-- ---------------------------------------------------------------------------
create or replace function public.get_workspace(
  p_expense_limit integer default 60,
  p_audit_limit integer default 60
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_expenses integer := least(greatest(coalesce(p_expense_limit, 60), 1), 500);
  v_audit integer := least(greatest(coalesce(p_audit_limit, 60), 1), 500);
begin
  return jsonb_build_object(
    'profile', (
      select to_jsonb(x) from public.my_profile() x
    ),
    'groups', coalesce((
      select jsonb_agg(to_jsonb(g) order by g.created_at)
      from (
        select
          gr.id, gr.name, gr.description, gr.emoji, gr.currency,
          gr.receipt_policy, gr.public_balances, gr.invite_code, gr.created_at,
          (
            select coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'user_id', m.user_id,
                  'role', m.role,
                  'status', m.status,
                  'joined_at', m.joined_at,
                  'profiles', jsonb_build_object(
                    'username', p.username,
                    'display_name', p.display_name,
                    'avatar_url', p.avatar_url,
                    'avatar_tone', p.avatar_tone
                  )
                )
                order by m.joined_at
              ),
              '[]'::jsonb
            )
            from public.group_members m
            left join public.profiles p on p.id = m.user_id
            where m.group_id = gr.id
          ) as group_members
        from public.groups gr
        where public.is_group_member(gr.id)
      ) g
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.expense_date desc, e.created_at desc)
      from (
        select
          ex.id, ex.group_id, ex.title, ex.description, ex.category, ex.amount,
          ex.currency, ex.paid_by, ex.participants, ex.rounding_delta,
          ex.receipt_path, ex.receipt_name, ex.deduct_personal, ex.expense_date,
          ex.created_at, ex.created_by, ex.edited_at, ex.edit_count, ex.is_private,
          (
            select coalesce(
              jsonb_agg(jsonb_build_object('user_id', s.user_id, 'amount', s.amount)),
              '[]'::jsonb
            )
            from public.expense_shares s
            where s.expense_id = ex.id
              and public.can_view_expense(ex.id)
          ) as expense_shares
        from public.expenses ex
        where public.can_view_expense(ex.id)
        order by ex.expense_date desc, ex.created_at desc
        limit v_expenses
      ) e
    ), '[]'::jsonb),
    'settlements', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.created_at desc)
      from (
        select * from public.settlements s
        where public.can_view_settlement(s.id)
        order by s.created_at desc
        limit 200
      ) s
    ), '[]'::jsonb),
    'personal', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.txn_date desc)
      from (
        select * from public.personal_transactions
        where user_id = auth.uid()
        order by txn_date desc
        limit 200
      ) t
    ), '[]'::jsonb),
    'budgets', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.category)
      from (
        select category, monthly_limit from public.budgets
        where user_id = auth.uid()
      ) b
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at desc)
      from (
        select * from public.notifications
        where user_id = auth.uid()
        order by created_at desc
        limit 60
      ) n
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
      from (
        select * from public.audit_logs a
        where public.is_group_member(a.group_id)
          and case
            when a.entity = 'expense' then public.can_view_expense(a.entity_id)
            when a.entity = 'settlement' then public.can_view_settlement(a.entity_id)
            else true
          end
        order by a.created_at desc
        limit v_audit
      ) a
    ), '[]'::jsonb),
    'directory', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.username)
      from public.search_profiles('') d
    ), '[]'::jsonb),
    'has_more', jsonb_build_object(
      'expenses', (
        select count(*) > v_expenses from public.expenses ex
        where public.can_view_expense(ex.id)
      ),
      'audit', (
        select count(*) > v_audit from public.audit_logs a
        where public.is_group_member(a.group_id)
          and case
            when a.entity = 'expense' then public.can_view_expense(a.entity_id)
            when a.entity = 'settlement' then public.can_view_settlement(a.entity_id)
            else true
          end
      )
    )
  );
end $$;

-- ---------------------------------------------------------------------------
-- 8. Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.can_view_expense(uuid) from public;
revoke all on function public.can_view_expense(uuid) from anon;
grant execute on function public.can_view_expense(uuid) to authenticated;

revoke all on function public.can_view_settlement(uuid) from public;
revoke all on function public.can_view_settlement(uuid) from anon;
grant execute on function public.can_view_settlement(uuid) to authenticated;

revoke all on function public.can_view_receipt(text) from public;
revoke all on function public.can_view_receipt(text) from anon;
grant execute on function public.can_view_receipt(text) to authenticated;

revoke all on function public.settlement_visible_nets(uuid, boolean, uuid) from public;
revoke all on function public.settlement_visible_nets(uuid, boolean, uuid) from anon;
revoke all on function public.settlement_visible_nets(uuid, boolean, uuid) from authenticated;

revoke all on function public.notify_private_members(uuid, text, text, text, uuid, uuid[]) from public;
revoke all on function public.notify_private_members(uuid, text, text, text, uuid, uuid[]) from anon;
revoke all on function public.notify_private_members(uuid, text, text, text, uuid, uuid[]) from authenticated;

revoke all on function public.get_workspace(integer, integer) from public;
revoke all on function public.get_workspace(integer, integer) from anon;
grant execute on function public.get_workspace(integer, integer) to authenticated;

notify pgrst, 'reload schema';
