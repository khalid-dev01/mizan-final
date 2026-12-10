-- ============================================================================
-- MIZAN — fix group alerts
-- ----------------------------------------------------------------------------
-- Run this once in the Supabase SQL editor, after supabase/group_alerts.sql.
-- It does four things:
--   1. Drops any UNIQUE rule that limits a space to one alert.
--   2. Adds a day-of-month reminder field (1–28).
--   3. Caps each space at 10 alerts.
--   4. Lets every space member read, add, toggle and delete alerts.
--
-- Safe to run more than once.
-- ============================================================================

begin;

-- 1. Drop unique constraints / indexes on group_alerts that include group_id,
--    so a space can keep more than one alert.
do $$
declare
  found record;
begin
  for found in
    select conname
    from pg_constraint
    where conrelid = 'public.group_alerts'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) ilike '%group_id%'
  loop
    execute format('alter table public.group_alerts drop constraint %I', found.conname);
  end loop;

  for found in
    select indexname
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'group_alerts'
      and indexdef ilike 'create unique%'
      and indexdef ilike '%group_id%'
  loop
    execute format('drop index if exists public.%I', found.indexname);
  end loop;
end $$;

-- Old generic names, in case a previous script used them.
alter table public.group_alerts drop constraint if exists group_alerts_group_id_key;

-- 2. Day-of-month reminders (1–28, so every month has the day).
alter table public.group_alerts add column if not exists day_of_month smallint;

update public.group_alerts
  set day_of_month = least(28, greatest(1, extract(day from target_date)::int))
  where day_of_month is null;

alter table public.group_alerts drop constraint if exists group_alerts_day_of_month_check;
alter table public.group_alerts add constraint group_alerts_day_of_month_check
  check (day_of_month between 1 and 28);

-- Master switch lives on the space.
alter table public.groups add column if not exists alerts_enabled boolean not null default true;

comment on column public.groups.alerts_enabled is
  'Master switch for the space alerts. When false the daily cron sends no alerts.';

-- 3. Hard stop at 10 alerts per space, even if the app is bypassed.
create or replace function public.group_alerts_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.group_alerts where group_id = new.group_id) >= 10 then
    raise exception 'MZN_ALERT_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists group_alerts_limit on public.group_alerts;
create trigger group_alerts_limit
  before insert on public.group_alerts
  for each row execute function public.group_alerts_limit();

-- 4. Every member of the space can manage its alerts.
drop policy if exists group_alerts_admin_read   on public.group_alerts;
drop policy if exists group_alerts_admin_insert on public.group_alerts;
drop policy if exists group_alerts_admin_update on public.group_alerts;
drop policy if exists group_alerts_admin_delete on public.group_alerts;

drop policy if exists group_alerts_member_read   on public.group_alerts;
drop policy if exists group_alerts_member_insert on public.group_alerts;
drop policy if exists group_alerts_member_update on public.group_alerts;
drop policy if exists group_alerts_member_delete on public.group_alerts;

create policy group_alerts_member_read on public.group_alerts
  for select to authenticated
  using (public.is_group_member(group_id));

create policy group_alerts_member_insert on public.group_alerts
  for insert to authenticated
  with check (public.is_group_member(group_id) and created_by = auth.uid());

create policy group_alerts_member_update on public.group_alerts
  for update to authenticated
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));

create policy group_alerts_member_delete on public.group_alerts
  for delete to authenticated
  using (public.is_group_member(group_id));

-- Space admins still control the master switch (groups_update policy).

commit;

notify pgrst, 'reload schema';

-- If the SQL editor wraps this file in one transaction, run the last two lines
-- on their own:  commit;  notify pgrst, 'reload schema';
