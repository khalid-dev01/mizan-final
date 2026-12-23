-- ============================================================================
-- MIZAN — custom split by shares / guests and exact amounts
-- ----------------------------------------------------------------------------
-- Idempotent migration. Run AFTER:
--   supabase/schema.sql
--   supabase/private_expenses.sql
--   supabase/mizan_plus_manual.sql
--
-- What it does:
--   1. Adds optional, backwards-compatible split metadata:
--        • expenses.share_mode  ('equal' | 'shares' | 'exact', default 'equal')
--        • expenses.share_note  (optional short guest / share label)
--        • expenses.share_input (jsonb weights or exact amounts keyed by user)
--        • expense_shares.share_count (integer >= 1, default 1)
--      Existing rows stay 100% valid (equal split, share_count = 1).
--   2. expense_shares.amount stays the single source of truth for balances,
--      debts and settlements_before_write(). No settlement logic is touched.
--   3. Rebuilds expenses_before_write(), expenses_after_insert() and
--      expenses_after_update() so they validate and allocate custom splits in
--      minor units. Sum of expense_shares always equals the expense total.
--   4. Rebuilds get_workspace() with the new columns while keeping every
--      can_view_expense() / can_view_settlement() private filter intact.
--   5. Privacy: share_note and share_input live on public.expenses and
--      share_count on public.expense_shares, both protected by the existing
--      RLS helpers, so uninvolved non-admin members cannot see them.
--
-- This file does NOT change settlements_before_write() or the audit_action enum.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Optional columns (backwards compatible)
-- ---------------------------------------------------------------------------
alter table public.expenses
  add column if not exists share_mode text not null default 'equal';
alter table public.expenses
  add column if not exists share_note text;
alter table public.expenses
  add column if not exists share_input jsonb;

alter table public.expenses drop constraint if exists expenses_share_mode_check;
alter table public.expenses add constraint expenses_share_mode_check
  check (share_mode in ('equal', 'shares', 'exact'));

alter table public.expenses drop constraint if exists expenses_share_note_len_check;
alter table public.expenses add constraint expenses_share_note_len_check
  check (share_note is null or char_length(share_note) <= 120);

alter table public.expense_shares
  add column if not exists share_count integer not null default 1;

alter table public.expense_shares drop constraint if exists expense_shares_share_count_check;
alter table public.expense_shares add constraint expense_shares_share_count_check
  check (share_count >= 1);

comment on column public.expenses.share_mode is
  'Split mode: equal (default), shares (weighted) or exact (fixed amounts). expense_shares.amount stays the ledger source of truth.';
comment on column public.expenses.share_note is
  'Optional guest / share label, e.g. "Guest: Ali". Protected by expenses RLS (hidden on private expenses from uninvolved members).';
comment on column public.expenses.share_input is
  'Input weights (shares mode) or exact amounts (exact mode) keyed by user uuid. Protected by expenses RLS.';
comment on column public.expense_shares.share_count is
  'Number of shares for this member row (1 for equal/exact splits).';

-- ---------------------------------------------------------------------------
-- 2. Server-side allocation helper, deterministic to the minor unit
-- ---------------------------------------------------------------------------
create or replace function public.mizan_custom_split(
  p_amount numeric,
  p_currency public.currency_code,
  p_mode text,
  p_participants uuid[],
  p_input jsonb
)
returns table (user_id uuid, amount numeric, share_count integer)
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_factor numeric := case when p_currency = 'RWF' then 1 else 100 end;
  v_total_minor bigint;
  v_ids uuid[] := coalesce(p_participants, array[]::uuid[]);
  v_count integer;
  v_weights numeric[] := array[]::numeric[];
  v_ids_out uuid[] := array[]::uuid[];
  v_bases bigint[] := array[]::bigint[];
  v_rems numeric[] := array[]::numeric[];
  v_sum_weights numeric := 0;
  v_rem bigint;
  v_best integer;
  v_i integer;
  v_key text;
  v_raw jsonb;
  v_num numeric;
  v_minor bigint;
  v_sum_minor bigint := 0;
  v_amounts bigint[] := array[]::bigint[];
  v_keys integer := 0;
begin
  if p_mode is null or p_mode = 'equal' then
    return;
  end if;

  if p_mode not in ('shares', 'exact') then
    raise exception 'MZN_INVALID_SHARES: unknown split mode %', p_mode using errcode = 'P0001';
  end if;

  v_count := coalesce(array_length(v_ids, 1), 0);
  if v_count = 0 then
    raise exception 'MZN_INVALID_SHARES: at least one participant is required' using errcode = 'P0001';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'MZN_INVALID_SHARES: amount must be positive' using errcode = 'P0001';
  end if;

  if p_input is not null and jsonb_typeof(p_input) <> 'object' then
    raise exception 'MZN_INVALID_SHARES: split input must be a JSON object' using errcode = 'P0001';
  end if;

  -- Reject keys that do not belong to a participant.
  if p_input is not null then
    for v_key in select jsonb_object_keys(p_input) loop
      if not exists (select 1 from unnest(v_ids) u where u::text = v_key) then
        raise exception 'MZN_INVALID_SHARES: split input contains a non-participant' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  v_total_minor := round(p_amount * v_factor)::bigint;

  if p_mode = 'shares' then
    for v_i in 1..v_count loop
      v_ids_out := array_append(v_ids_out, v_ids[v_i]);
      v_raw := coalesce(p_input, '{}'::jsonb) -> (v_ids[v_i]::text);
      if v_raw is null or jsonb_typeof(v_raw) = 'null' then
        v_num := 1;
      elsif jsonb_typeof(v_raw) = 'number' then
        v_num := (v_raw #>> '{}')::numeric;
      else
        raise exception 'MZN_INVALID_SHARES: each share count must be a positive whole number' using errcode = 'P0001';
      end if;

      if v_num is null or v_num < 1 or v_num <> trunc(v_num) or v_num > 1000 then
        raise exception 'MZN_INVALID_SHARES: each share count must be a whole number from 1 to 1000' using errcode = 'P0001';
      end if;

      v_weights := array_append(v_weights, v_num);
      v_sum_weights := v_sum_weights + v_num;
    end loop;

    if v_sum_weights <= 0 then
      raise exception 'MZN_INVALID_SHARES: total shares must be greater than zero' using errcode = 'P0001';
    end if;

    for v_i in 1..v_count loop
      v_bases := array_append(
        v_bases,
        floor(v_total_minor::numeric * v_weights[v_i] / v_sum_weights)::bigint
      );
      v_rems := array_append(
        v_rems,
        mod(v_total_minor::numeric * v_weights[v_i], v_sum_weights)
      );
    end loop;

    v_rem := v_total_minor - (select coalesce(sum(x), 0) from unnest(v_bases) x);
    -- Largest-remainder pass: equal remainders keep the earlier participant.
    while v_rem > 0 loop
      v_best := null;
      for v_i in 1..v_count loop
        if v_rems[v_i] >= 0 and (v_best is null or v_rems[v_i] > v_rems[v_best]) then
          v_best := v_i;
        end if;
      end loop;
      exit when v_best is null;
      v_bases[v_best] := v_bases[v_best] + 1;
      v_rems[v_best] := -1;
      v_rem := v_rem - 1;
    end loop;

    for v_i in 1..v_count loop
      user_id := v_ids_out[v_i];
      amount := round(v_bases[v_i]::numeric / v_factor, 2);
      share_count := v_weights[v_i]::integer;
      return next;
    end loop;
    return;
  end if;

  -- exact mode
  if p_input is null then
    raise exception 'MZN_INVALID_SHARES: exact amounts are required' using errcode = 'P0001';
  end if;

  for v_i in 1..v_count loop
    v_ids_out := array_append(v_ids_out, v_ids[v_i]);
    v_raw := p_input -> (v_ids[v_i]::text);
    if v_raw is null or jsonb_typeof(v_raw) <> 'number' then
      raise exception 'MZN_INVALID_SHARES: every participant needs an exact amount' using errcode = 'P0001';
    end if;
    v_num := (v_raw #>> '{}')::numeric;
    if v_num is null or v_num < 0 then
      raise exception 'MZN_INVALID_SHARES: exact amounts cannot be negative' using errcode = 'P0001';
    end if;
    if abs(v_num * v_factor - round(v_num * v_factor)) > 0.000001 then
      raise exception 'MZN_INVALID_SHARES: exact amounts have too many decimal places' using errcode = 'P0001';
    end if;
    v_minor := round(v_num * v_factor)::bigint;
    v_amounts := array_append(v_amounts, v_minor);
    v_sum_minor := v_sum_minor + v_minor;
  end loop;

  if v_sum_minor <> v_total_minor then
    raise exception 'MZN_INVALID_SHARES: exact amounts must add up to the expense total' using errcode = 'P0001';
  end if;

  for v_i in 1..v_count loop
    user_id := v_ids_out[v_i];
    amount := round(v_amounts[v_i]::numeric / v_factor, 2);
    share_count := 1;
    return next;
  end loop;
end $$;

revoke all on function public.mizan_custom_split(numeric, public.currency_code, text, uuid[], jsonb) from public;
revoke all on function public.mizan_custom_split(numeric, public.currency_code, text, uuid[], jsonb) from anon;
revoke all on function public.mizan_custom_split(numeric, public.currency_code, text, uuid[], jsonb) from authenticated;
grant execute on function public.mizan_custom_split(numeric, public.currency_code, text, uuid[], jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 3. expenses_before_write(): validate custom modes, keep equal rule intact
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

  new.share_mode := coalesce(new.share_mode, 'equal');
  new.share_note := nullif(left(trim(coalesce(new.share_note, '')), 120), '');
  new.amount := round(new.amount, 2);

  if new.share_mode = 'equal' then
    new.share_input := null;
    heads := greatest(cardinality(new.participants), 1);
    new.rounding_delta := round(public.mizan_share(new.amount, heads) * heads - new.amount, 2);

    -- Ceiling rounding cannot produce a non-negative payer share when the receipt
    -- is smaller than the rounding itself (e.g. 0.01 split three ways).
    if new.paid_by = any(new.participants)
       and new.amount < public.mizan_share(new.amount, heads) * (heads - 1) then
      raise exception 'the amount is too small to split between % people', heads;
    end if;
  else
    new.rounding_delta := 0;
    -- Validates weights or exact sums; raises MZN_INVALID_SHARES when invalid.
    perform 1
    from public.mizan_custom_split(
      new.amount, new.currency, new.share_mode, new.participants, new.share_input
    )
    limit 1;
  end if;

  return new;
end $$;

drop trigger if exists expenses_before_write on public.expenses;
create trigger expenses_before_write before insert or update on public.expenses
  for each row execute function public.expenses_before_write();

-- ---------------------------------------------------------------------------
-- 4. After-insert / after-update triggers (private notifications preserved)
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
  if new.share_mode = 'equal' then
    insert into public.expense_shares (expense_id, user_id, amount, share_count)
    select new.id,
           p.uid,
           case when p.uid = new.paid_by then payer_share else per_head end,
           1
    from unnest(new.participants) as p(uid)
    on conflict (expense_id, user_id) do update
      set amount = excluded.amount, share_count = excluded.share_count;
  else
    insert into public.expense_shares (expense_id, user_id, amount, share_count)
    select new.id, s.user_id, s.amount, s.share_count
    from public.mizan_custom_split(
      new.amount, new.currency, new.share_mode, new.participants, new.share_input
    ) s
    on conflict (expense_id, user_id) do update
      set amount = excluded.amount, share_count = excluded.share_count;
  end if;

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
      'is_private', new.is_private,
      'share_mode', new.share_mode,
      'share_note', new.share_note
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

  if new.share_mode = 'equal' then
    insert into public.expense_shares (expense_id, user_id, amount, share_count)
    select new.id,
           p.uid,
           case when p.uid = new.paid_by then payer_share else per_head end,
           1
    from unnest(new.participants) as p(uid);
  else
    insert into public.expense_shares (expense_id, user_id, amount, share_count)
    select new.id, s.user_id, s.amount, s.share_count
    from public.mizan_custom_split(
      new.amount, new.currency, new.share_mode, new.participants, new.share_input
    ) s;
  end if;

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
      'is_private', old.is_private,
      'share_mode', old.share_mode,
      'share_note', old.share_note
    ),
    jsonb_build_object(
      'title', new.title,
      'amount', new.amount,
      'currency', new.currency,
      'participants', new.participants,
      'paid_by', new.paid_by,
      'is_private', new.is_private,
      'share_mode', new.share_mode,
      'share_note', new.share_note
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
-- 5. get_workspace(): same private filters, plus the new split columns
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
          ex.share_mode, ex.share_note, ex.share_input,
          (
            select coalesce(
              jsonb_agg(jsonb_build_object(
                'user_id', s.user_id,
                'amount', s.amount,
                'share_count', s.share_count
              )),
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

revoke all on function public.get_workspace(integer, integer) from public;
revoke all on function public.get_workspace(integer, integer) from anon;
grant execute on function public.get_workspace(integer, integer) to authenticated;

notify pgrst, 'reload schema';
