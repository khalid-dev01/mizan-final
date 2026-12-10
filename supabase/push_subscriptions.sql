-- ============================================================================
-- MIZAN — Stage 4: Web Push subscriptions
-- ----------------------------------------------------------------------------
-- Run this once in Supabase → SQL Editor → New query.
-- It is re-runnable: the table, index and policies are created idempotently.
--
-- Access model:
--   • A signed-in user can read, insert, update and delete only their own rows.
--   • /api/push/send reads every member's rows with the service role key, after
--     it verifies the caller's token and group membership.
-- ============================================================================

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  locale     text not null default 'en' check (locale in ('en', 'ar')),
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.push_subscriptions is
  'One row per browser/device that enabled mobile push. Endpoint is unique per device.';

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_owner_read on public.push_subscriptions;
create policy push_owner_read on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

drop policy if exists push_owner_insert on public.push_subscriptions;
create policy push_owner_insert on public.push_subscriptions
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists push_owner_update on public.push_subscriptions;
create policy push_owner_update on public.push_subscriptions
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists push_owner_delete on public.push_subscriptions;
create policy push_owner_delete on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
revoke all on public.push_subscriptions from authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Keep updated_at honest without touching the app code.
create or replace function public.push_subscriptions_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists push_subscriptions_touch on public.push_subscriptions;
create trigger push_subscriptions_touch before update on public.push_subscriptions
  for each row execute function public.push_subscriptions_touch();
