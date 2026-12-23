-- ============================================================================
-- MIZAN — account deletion: let trusted service-role deletes through
-- ----------------------------------------------------------------------------
-- Idempotent. Run in the Supabase SQL Editor AFTER schema.sql and the other
-- migrations. Does NOT execute destructive deletes by itself.
--
-- The expense/settlement immutability triggers block every DELETE unless the
-- session sets mizan.group_purge = 'on'. That flag is transaction-local and
-- cannot be set from the Next.js service-role client between statements, so
-- account deletion (which runs as service_role) failed.
--
-- Bypass is restricted to auth.role() = 'service_role' only. auth.uid() is null
-- for both `anon` and `service_role`, so checking auth.uid() alone would be
-- unsafe. auth.role() is the standard Supabase helper; this repo did not use it
-- before, but it wraps request.jwt.claim.role.
--
-- Original trigger functions had no SECURITY DEFINER / SET search_path, so
-- those attributes are intentionally left unchanged.
-- ============================================================================

create or replace function public.expenses_block_delete()
returns trigger
language plpgsql
as $$
begin
  if current_setting('mizan.group_purge', true) = 'on' then
    return old;
  end if;
  if auth.role() = 'service_role' then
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
  if auth.role() = 'service_role' then
    return old;
  end if;
  raise exception 'settlements are immutable; record a new settlement instead';
end $$;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;

notify pgrst, 'reload schema';
