-- ============================================================================
-- MIZAN — security & scalability hardening
-- ----------------------------------------------------------------------------
-- Idempotent migration. Safe to run more than once.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Abuse caps
-- ---------------------------------------------------------------------------

-- Limit each user to at most 15 spaces/groups.
create or replace function public.groups_limit_per_user()
returns trigger
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.groups where created_by = new.created_by) >= 15 then
    raise exception 'MZN_SPACE_LIMIT: a user may own at most 15 spaces' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists groups_limit_per_user on public.groups;
create trigger groups_limit_per_user before insert on public.groups
  for each row execute function public.groups_limit_per_user();

-- Limit a group to at most 60 new expenses per day.
create or replace function public.expenses_rate_limit()
returns trigger
language plpgsql
security definer set search_path = public, pg_temp
as $$
begin
  if (select count(*) from public.expenses
        where group_id = new.group_id
          and created_at >= current_date::timestamptz) >= 60 then
    raise exception 'MZN_EXPENSE_DAILY_LIMIT: a space may log at most 60 bills per day' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists expenses_rate_limit on public.expenses;
create trigger expenses_rate_limit before insert on public.expenses
  for each row execute function public.expenses_rate_limit();

-- ---------------------------------------------------------------------------
-- 2. Missing hot indexes
-- ---------------------------------------------------------------------------
create index if not exists idx_group_members_user_id on public.group_members (user_id);
create index if not exists idx_settlements_from_user on public.settlements (from_user);
create index if not exists idx_audit_logs_actor_id on public.audit_logs (actor_id);

-- ---------------------------------------------------------------------------
-- 3. Groups can only be deleted via delete_group()
-- ---------------------------------------------------------------------------
drop policy if exists groups_delete on public.groups;
revoke delete on public.groups from authenticated;

-- ---------------------------------------------------------------------------
-- 4. Receipts: only file owner or group admin may overwrite/delete
-- ---------------------------------------------------------------------------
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
-- 5. group_alerts schedule columns + 10-alert cap (idempotent)
-- ---------------------------------------------------------------------------
alter table public.group_alerts add column if not exists schedule_type text;
alter table public.group_alerts add column if not exists due_date date;
alter table public.group_alerts add column if not exists day_of_week smallint;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'group_alerts' and column_name = 'recurrence'
  ) then
    execute 'update public.group_alerts set schedule_type = recurrence::text where schedule_type is null';
  end if;
end $$;

update public.group_alerts set schedule_type = 'monthly' where schedule_type is null;
update public.group_alerts set due_date = target_date
  where schedule_type = 'once' and due_date is null;
update public.group_alerts
  set day_of_week = extract(dow from target_date)::smallint
  where schedule_type = 'weekly' and day_of_week is null;

alter table public.group_alerts alter column schedule_type set default 'monthly';

alter table public.group_alerts drop constraint if exists group_alerts_schedule_type_check;
alter table public.group_alerts add constraint group_alerts_schedule_type_check
  check (schedule_type in ('once', 'weekly', 'monthly'));

alter table public.group_alerts drop constraint if exists group_alerts_day_of_week_check;
alter table public.group_alerts add constraint group_alerts_day_of_week_check
  check (day_of_week between 0 and 6);

alter table public.group_alerts drop constraint if exists group_alerts_once_due_date_check;
alter table public.group_alerts add constraint group_alerts_once_due_date_check
  check (schedule_type <> 'once' or due_date is not null);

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

notify pgrst, 'reload schema';