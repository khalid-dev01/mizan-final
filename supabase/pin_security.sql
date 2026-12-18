-- ============================================================================
-- MIZAN — PIN security
-- ----------------------------------------------------------------------------
-- Idempotent migration:
--   1. Stores failed PIN attempts in Postgres so rate limiting works across
--      serverless instances (max 5 failures per key in a 15-minute window).
--   2. Exposes RPCs used only by the service role from /api/pin/verify and
--      /api/pin/setup.
--
-- The PIN hash column stays public.profiles.pin_hash:
--   scrypt:<salt_hex>:<derived_key_hex>
-- Legacy 64-char SHA-256 hashes are upgraded on the next successful verify.
-- ============================================================================

create table if not exists public.pin_attempts (
  attempt_key       text primary key,
  failed_count      integer not null default 0,
  window_started_at timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table public.pin_attempts is
  'Failed PIN verification counters keyed by user id + hashed client IP. Service role only.';

alter table public.pin_attempts enable row level security;

revoke all on table public.pin_attempts from public;
revoke all on table public.pin_attempts from anon;
revoke all on table public.pin_attempts from authenticated;

-- Returns whether another attempt is allowed and how long the caller must wait.
create or replace function public.pin_rate_limit_status(p_key text)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_failed integer;
  v_start timestamptz;
begin
  if p_key is null or length(p_key) = 0 then
    return query select false, 900;
    return;
  end if;

  select pa.failed_count, pa.window_started_at
    into v_failed, v_start
    from public.pin_attempts pa
   where pa.attempt_key = p_key;

  if not found then
    return query select true, 0;
    return;
  end if;

  if v_start <= now() - interval '15 minutes' then
    return query select true, 0;
    return;
  end if;

  return query
    select (v_failed < 5),
           greatest(0, ceil(extract(epoch from (v_start + interval '15 minutes' - now()))))::integer;
end $$;

-- Atomically increments the failure counter, resetting the window when 15
-- minutes have passed since it started.
create or replace function public.register_pin_failure(p_key text)
returns table (failed_count integer, retry_after_seconds integer)
language plpgsql
security definer set search_path = public, pg_temp
as $$
declare
  v_failed integer;
  v_start timestamptz;
begin
  insert into public.pin_attempts as pa
    (attempt_key, failed_count, window_started_at, updated_at)
  values
    (p_key, 1, now(), now())
  on conflict (attempt_key) do update
    set failed_count = case
          when pa.window_started_at <= now() - interval '15 minutes' then 1
          else pa.failed_count + 1
        end,
        window_started_at = case
          when pa.window_started_at <= now() - interval '15 minutes' then now()
          else pa.window_started_at
        end,
        updated_at = now()
  returning pa.failed_count, pa.window_started_at into v_failed, v_start;

  return query
    select v_failed,
           greatest(0, ceil(extract(epoch from (v_start + interval '15 minutes' - now()))))::integer;
end $$;

-- Called after a successful verification.
create or replace function public.reset_pin_failures(p_key text)
returns void
language sql
security definer set search_path = public, pg_temp
as $$
  delete from public.pin_attempts where attempt_key = p_key;
$$;

revoke all on function public.pin_rate_limit_status(text) from public;
revoke all on function public.pin_rate_limit_status(text) from anon;
revoke all on function public.pin_rate_limit_status(text) from authenticated;
grant execute on function public.pin_rate_limit_status(text) to service_role;

revoke all on function public.register_pin_failure(text) from public;
revoke all on function public.register_pin_failure(text) from anon;
revoke all on function public.register_pin_failure(text) from authenticated;
grant execute on function public.register_pin_failure(text) to service_role;

revoke all on function public.reset_pin_failures(text) from public;
revoke all on function public.reset_pin_failures(text) from anon;
revoke all on function public.reset_pin_failures(text) from authenticated;
grant execute on function public.reset_pin_failures(text) to service_role;

notify pgrst, 'reload schema';
