-- ============================================================================
-- MIZAN — keep pin_hash on the server
-- ----------------------------------------------------------------------------
-- Idempotent migration:
--   my_profile() used to return pin_hash, and get_workspace() embeds
--   my_profile() in its JSON payload — so the caller's own PIN hash reached
--   the browser. This version omits pin_hash entirely. PIN checks stay inside
--   /api/pin/verify and /api/pin/setup (service role).
-- ============================================================================

drop function if exists public.my_profile();

create function public.my_profile()
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  avatar_tone text,
  base_currency public.currency_code,
  pin_enabled boolean,
  onboarded boolean,
  created_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.avatar_tone,
         p.base_currency, p.pin_enabled, p.onboarded, p.created_at
  from public.profiles p
  where p.id = auth.uid();
$$;

revoke all on function public.my_profile() from public;
revoke all on function public.my_profile() from anon;
revoke all on function public.my_profile() from authenticated;
grant execute on function public.my_profile() to authenticated;

notify pgrst, 'reload schema';
