-- MIZAN — P1 migration
-- Run this in the Supabase SQL editor. Every statement is idempotent.
--
-- It does one thing: a sender may withdraw their own pending settlement.
-- The row stays in place (settlements are never deleted) and moves to
-- 'declined', so both the ledger and the audit trail stay complete.
--
-- Run the ALTER TYPE statement on its own if the editor wraps the script in a
-- transaction: Postgres cannot add an enum value inside a transaction with
-- other statements on older versions.

-- 1. Audit vocabulary: a cancellation is its own action.
alter type public.audit_action add value if not exists 'settlement.cancelled';

-- 2. Let the sender update a pending request, and only to 'declined'.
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
    if auth.uid() is null then
      raise exception 'only the parties can update a settlement';
    end if;

    if new.status = 'confirmed' then
      if auth.uid() <> old.to_user then
        raise exception 'only the recipient can confirm';
      end if;
    else
      -- The recipient declines a receipt; the sender withdraws a request.
      if auth.uid() <> old.to_user and auth.uid() <> old.from_user then
        raise exception 'only the parties can cancel a settlement';
      end if;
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
  elsif auth.uid() = new.from_user then
    insert into public.audit_logs
      (group_id, entity, entity_id, action, actor_id, actor_name, summary, after_state)
    values (
      new.group_id, 'settlement', new.id, 'settlement.cancelled', auth.uid(),
      coalesce(actor, 'Member'),
      format('Settlement of %s %s cancelled', new.amount, new.currency),
      jsonb_build_object('amount', new.amount, 'currency', new.currency)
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

-- 3. Row-level security: either party may update while the row is pending.
drop policy if exists settlements_confirm on public.settlements;
create policy settlements_confirm on public.settlements
  for update to authenticated
  using (
    public.is_group_member(group_id)
    and status = 'pending'
    and (to_user = auth.uid() or from_user = auth.uid())
  )
  with check (
    public.is_group_member(group_id)
    and (to_user = auth.uid() or from_user = auth.uid())
  );

notify pgrst, 'reload schema';
