-- ============================================================================
-- MIZAN — group scheduled alerts (countdown push notifications)
-- ----------------------------------------------------------------------------
-- Pure notifications: admins schedule a target date and the daily cron pushes a
-- countdown to every subscribed member. No tasks / chores are stored here.
-- ============================================================================

do $$ begin
  create type public.alert_recurrence as enum ('once', 'weekly', 'monthly');
exception when duplicate_object then null; end $$;

create table if not exists public.group_alerts (
  id                uuid primary key default gen_random_uuid(),
  group_id          uuid not null references public.groups (id) on delete cascade,
  created_by        uuid not null references public.profiles (id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 120),
  target_date       date not null,
  notify_days_before integer not null default 3 check (notify_days_before between 0 and 10),
  recurrence        public.alert_recurrence not null default 'once',
  is_active         boolean not null default true,
  last_sent_date    date,
  created_at        timestamptz not null default now()
);

create index if not exists group_alerts_group_idx on public.group_alerts (group_id);
create index if not exists group_alerts_active_idx on public.group_alerts (is_active, target_date);

alter table public.group_alerts enable row level security;

-- Only group admins can view / create / toggle / delete alerts.
drop policy if exists group_alerts_admin_read on public.group_alerts;
create policy group_alerts_admin_read on public.group_alerts
  for select to authenticated
  using (public.is_group_admin(group_id));

drop policy if exists group_alerts_admin_insert on public.group_alerts;
create policy group_alerts_admin_insert on public.group_alerts
  for insert to authenticated
  with check (public.is_group_admin(group_id) and created_by = auth.uid());

drop policy if exists group_alerts_admin_update on public.group_alerts;
create policy group_alerts_admin_update on public.group_alerts
  for update to authenticated
  using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

drop policy if exists group_alerts_admin_delete on public.group_alerts;
create policy group_alerts_admin_delete on public.group_alerts
  for delete to authenticated
  using (public.is_group_admin(group_id));