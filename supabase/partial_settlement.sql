-- ============================================================================
-- MIZAN — partial settlements (server-side guard)
-- ----------------------------------------------------------------------------
-- Run after supabase/p1_migrations.sql. Idempotent.
--
-- Extends public.settlements_before_write() so the database rejects a pending
-- settlement that is greater than the payable balance between the two members:
--
--   payable = bill debt (from_user -> to_user)
--             − confirmed settlements between the pair
--             − pending outgoing settlements from_user -> to_user
--
-- Confirmed partial payments still reduce the debt through the existing
-- balance engine; pending requests only reserve part of it. The trigger also
-- keeps p1_migrations' sender-cancel behaviour and logs the exact amount in
-- audit_logs / notifications.
-- ============================================================================

create or replace function public.settlements_before_write()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  group_currency public.currency_code;
  actor text;
  bill_debt numeric(14, 2) := 0;
  confirmed_net numeric(14, 2) := 0;
  pending_out numeric(14, 2) := 0;
  payable numeric(14, 2) := 0;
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

    -- Net bill debt from the payer to the recipient (positive = payer owes).
    select coalesce(sum(case when e.paid_by = new.to_user then s.amount else -s.amount end), 0)
      into bill_debt
    from public.expense_shares s
    join public.expenses e on e.id = s.expense_id
    where e.group_id = new.group_id
      and s.user_id <> e.paid_by
      and (
        (e.paid_by = new.to_user and s.user_id = new.from_user)
        or (e.paid_by = new.from_user and s.user_id = new.to_user)
      );

    -- Confirmed settlements between this pair (either direction).
    select coalesce(sum(case
             when from_user = new.from_user and to_user = new.to_user then amount
             else -amount
           end), 0)
      into confirmed_net
    from public.settlements
    where group_id = new.group_id
      and status = 'confirmed'
      and (
        (from_user = new.from_user and to_user = new.to_user)
        or (from_user = new.to_user and to_user = new.from_user)
      );

    -- Pending outgoing requests between the same pair reserve part of the debt.
    select coalesce(sum(amount), 0)
      into pending_out
    from public.settlements
    where group_id = new.group_id
      and status = 'pending'
      and from_user = new.from_user
      and to_user = new.to_user;

    payable := greatest(0, round(bill_debt - confirmed_net - pending_out, 2));

    if round(new.amount, 2) > round(payable, 2) + 0.004 then
      raise exception 'MZN_SETTLEMENT_OVERPAY: amount % % exceeds the payable balance %',
        new.amount, new.currency, payable;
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

notify pgrst, 'reload schema';
