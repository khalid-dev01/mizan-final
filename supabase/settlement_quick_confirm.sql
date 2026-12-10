-- ============================================================================
-- MIZAN — service-role settlement confirmation (push notification action)
-- ----------------------------------------------------------------------------
-- Allows the server (service role) to confirm a settlement on behalf of its
-- recipient when the recipient taps "Confirm" on a push notification. The
-- settlements_before_write trigger requires auth.uid() = to_user, so the RPC
-- sets the request JWT claim to the recipient before updating.
-- ============================================================================

create or replace function public.confirm_settlement_service(
  p_settlement uuid,
  p_recipient uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_settlement is null or p_recipient is null then
    raise exception 'settlement and recipient are required';
  end if;

  -- Make auth.uid() resolve to the recipient so the settlements trigger and
  -- audit/notification helpers behave exactly as if the recipient confirmed.
  perform set_config('request.jwt.claim.sub', p_recipient::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  update public.settlements
     set status = 'confirmed'
   where id = p_settlement
     and to_user = p_recipient
     and status = 'pending';

  if not found then
    -- Already confirmed/declined or not owned by this recipient: not an error
    -- for the background action, but surface nothing to change.
    null;
  end if;
end $$;

-- service_role needs EXECUTE; other client roles must not call this.
revoke all on function public.confirm_settlement_service(uuid, uuid) from public;
revoke all on function public.confirm_settlement_service(uuid, uuid) from anon;
revoke all on function public.confirm_settlement_service(uuid, uuid) from authenticated;
grant execute on function public.confirm_settlement_service(uuid, uuid) to service_role;