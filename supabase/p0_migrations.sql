-- ============================================================================
-- MIZAN · P0 migration
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- Safe to run more than once: every statement is idempotent.
--
-- 1. get_workspace(): one request for the whole workspace.
-- 2. Delete triggers honour `mizan.group_purge`, so delete_group() still works.
-- 3. Indexes for expense shares and pending settlements addressed to a member.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Missing indexes
-- ---------------------------------------------------------------------------

-- "Which bills include me?" and the realtime/notification fan-out read shares
-- by user, but the primary key starts with expense_id.
create index if not exists expense_shares_user_idx
  on public.expense_shares (user_id);

-- Pending settlements addressed to one member (the "confirm receipt" list).
-- The existing index leads with group_id, so it cannot serve this lookup.
create index if not exists settlements_pending_to_idx
  on public.settlements (to_user, created_at desc)
  where status = 'pending';

-- ---------------------------------------------------------------------------
-- 2. Purge-safe immutability triggers
--
-- group_admin_policies.sql sets `mizan.group_purge = 'on'` inside
-- delete_group(). schema.sql used to redefine these two functions without the
-- escape, so whichever file ran last decided whether delete_group() worked.
-- This is now the single definition and it honours the flag.
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- 3. One workspace request
--
-- Returns profile, spaces, bills, settlements, wallet, budgets, notifications,
-- audit trail and the people directory as one JSON document. SECURITY INVOKER
-- keeps every row filtered by the caller's RLS policies.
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
      ) g
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.expense_date desc, e.created_at desc)
      from (
        select
          ex.id, ex.group_id, ex.title, ex.description, ex.category, ex.amount,
          ex.currency, ex.paid_by, ex.participants, ex.rounding_delta,
          ex.receipt_path, ex.receipt_name, ex.deduct_personal, ex.expense_date,
          ex.created_at, ex.created_by, ex.edited_at, ex.edit_count,
          (
            select coalesce(
              jsonb_agg(jsonb_build_object('user_id', s.user_id, 'amount', s.amount)),
              '[]'::jsonb
            )
            from public.expense_shares s
            where s.expense_id = ex.id
          ) as expense_shares
        from public.expenses ex
        order by ex.expense_date desc, ex.created_at desc
        limit v_expenses
      ) e
    ), '[]'::jsonb),
    'settlements', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.created_at desc)
      from (
        select * from public.settlements
        order by created_at desc
        limit 200
      ) s
    ), '[]'::jsonb),
    'personal', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.txn_date desc)
      from (
        select * from public.personal_transactions
        order by txn_date desc
        limit 200
      ) t
    ), '[]'::jsonb),
    'budgets', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.category)
      from (
        select category, monthly_limit from public.budgets
      ) b
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) order by n.created_at desc)
      from (
        select * from public.notifications
        order by created_at desc
        limit 60
      ) n
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
      from (
        select * from public.audit_logs
        order by created_at desc
        limit v_audit
      ) a
    ), '[]'::jsonb),
    'directory', coalesce((
      select jsonb_agg(to_jsonb(d) order by d.username)
      from public.search_profiles('') d
    ), '[]'::jsonb),
    'has_more', jsonb_build_object(
      'expenses', (select count(*) > v_expenses from public.expenses),
      'audit', (select count(*) > v_audit from public.audit_logs)
    )
  );
end $$;

revoke all on function public.get_workspace(integer, integer) from public;
grant execute on function public.get_workspace(integer, integer) to authenticated;

comment on function public.get_workspace(integer, integer) is
  'Loads the whole signed-in workspace in one JSON payload for the app shell.';
