-- ============================================================================
-- MIZAN — Group settings, admin roles (RBAC) and safe group deletion
-- ----------------------------------------------------------------------------
-- Run this whole file once in the Supabase SQL Editor.
-- It is idempotent, so it is safe to run again.
--
-- What it adds on top of schema.sql:
--   1. `group_members.role` is guaranteed to exist (enum 'admin' | 'member').
--   2. The group creator is always an admin.
--   3. A BEFORE trigger keeps at least one admin in every space.
--   4. RPCs used by the app (admin-only, SECURITY DEFINER):
--        • update_group_settings(group, name, emoji, description)
--        • set_group_member_role(group, user, role)
--        • delete_group(group)   -- blocked unless every net balance is zero
--   5. RLS: only admins update or delete a group.
--
-- Error markers the client matches on:
--   MZN_FORBIDDEN            not a group admin
--   MZN_LAST_ADMIN           would remove the last admin
--   MZN_UNSETTLED_BALANCES   a member still has a non-zero net balance
--   MZN_PENDING_SETTLEMENTS  a settlement is still waiting for confirmation
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Role column and enum
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.member_role as enum ('admin', 'member');
exception when duplicate_object then null; end $$;

alter table public.group_members
  add column if not exists role public.member_role not null default 'member';

-- ---------------------------------------------------------------------------
-- 2. The creator is an admin
-- ---------------------------------------------------------------------------
-- Existing creator memberships that were demoted go back to admin.
update public.group_members m
set role = 'admin'
from public.groups g
where m.group_id = g.id
  and m.user_id = g.created_by
  and m.role <> 'admin';

-- Any space that lost every admin (e.g. the creator was removed) gets its
-- creator back as admin. ON CONFLICT makes this harmless when the row exists.
insert into public.group_members (group_id, user_id, role, status)
select g.id, g.created_by, 'admin', 'active'
from public.groups g
where not exists (
  select 1 from public.group_members m
  where m.group_id = g.id and m.role = 'admin'
)
on conflict (group_id, user_id) do update
  set role = 'admin', status = 'active';

-- ---------------------------------------------------------------------------
-- 3. Admin helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_group_admin(gid uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and role = 'admin'
  );
$$;

/**
 * Every space must keep at least one admin. This guard runs BEFORE the write,
 * so a request never reaches the audit trigger or the table.
 * A cascaded delete from `groups` is allowed: the parent row is already gone.
 */
create or replace function public.group_members_keep_admin()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  gid uuid := coalesce(new.group_id, old.group_id);
  losing_admin boolean := false;
begin
  if not exists (select 1 from public.groups where id = gid) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    losing_admin := old.role = 'admin';
  elsif tg_op = 'UPDATE' then
    losing_admin := old.role = 'admin' and new.role <> 'admin';
  end if;

  if losing_admin and not exists (
    select 1 from public.group_members
    where group_id = gid and role = 'admin' and user_id <> old.user_id
  ) then
    raise exception 'MZN_LAST_ADMIN: a space needs at least one admin'
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists group_members_keep_admin on public.group_members;
create trigger group_members_keep_admin
  before update or delete on public.group_members
  for each row execute function public.group_members_keep_admin();

-- ---------------------------------------------------------------------------
-- 4. Admin-only RPCs
-- ---------------------------------------------------------------------------

/** Edit the group name, icon/emoji and description. Admins only. */
create or replace function public.update_group_settings(
  p_group uuid,
  p_name text default null,
  p_emoji text default null,
  p_description text default null
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  clean_name text := nullif(trim(coalesce(p_name, '')), '');
  clean_emoji text := nullif(trim(coalesce(p_emoji, '')), '');
  actor text;
  before_row jsonb;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  if not public.is_group_admin(p_group) then
    raise exception 'MZN_FORBIDDEN: only a group admin can change these settings'
      using errcode = '42501';
  end if;

  if clean_name is not null and (char_length(clean_name) < 2 or char_length(clean_name) > 80) then
    raise exception 'the space name must be 2 to 80 characters';
  end if;

  if clean_emoji is not null and char_length(clean_emoji) > 16 then
    raise exception 'the space icon is too long';
  end if;

  if p_description is not null and char_length(p_description) > 240 then
    raise exception 'the description must be at most 240 characters';
  end if;

  select jsonb_build_object('name', name, 'emoji', emoji, 'description', description)
    into before_row
  from public.groups
  where id = p_group;

  if before_row is null then
    raise exception 'that space does not exist' using errcode = 'P0002';
  end if;

  update public.groups
  set name        = coalesce(clean_name, name),
      emoji       = coalesce(clean_emoji, emoji),
      description = coalesce(p_description, description)
  where id = p_group;

  select display_name into actor from public.profiles where id = auth.uid();

  insert into public.audit_logs
    (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state, after_state)
  values (
    p_group, 'settings', p_group, 'settings.updated', auth.uid(), coalesce(actor, 'Admin'),
    'Space name and icon updated',
    before_row,
    jsonb_build_object(
      'name', coalesce(clean_name, before_row ->> 'name'),
      'emoji', coalesce(clean_emoji, before_row ->> 'emoji'),
      'description', coalesce(p_description, before_row ->> 'description')
    )
  );
end $$;

/** Promote a member to admin, or demote an admin back to member. Admins only. */
create or replace function public.set_group_member_role(
  p_group uuid,
  p_user uuid,
  p_role public.member_role
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  current_role public.member_role;
  actor text;
  target text;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  if not public.is_group_admin(p_group) then
    raise exception 'MZN_FORBIDDEN: only a group admin can change roles'
      using errcode = '42501';
  end if;

  select role into current_role
  from public.group_members
  where group_id = p_group and user_id = p_user;

  if current_role is null then
    raise exception 'that person is not a member of this space' using errcode = 'P0002';
  end if;

  if current_role = p_role then
    return;
  end if;

  if p_role <> 'admin' and not exists (
    select 1 from public.group_members
    where group_id = p_group and role = 'admin' and user_id <> p_user
  ) then
    raise exception 'MZN_LAST_ADMIN: a space needs at least one admin'
      using errcode = 'P0001';
  end if;

  update public.group_members
  set role = p_role
  where group_id = p_group and user_id = p_user;

  select display_name into actor from public.profiles where id = auth.uid();
  select display_name into target from public.profiles where id = p_user;

  insert into public.audit_logs
    (group_id, entity, entity_id, action, actor_id, actor_name, summary, before_state, after_state)
  values (
    p_group, 'settings', p_user, 'settings.updated', auth.uid(), coalesce(actor, 'Admin'),
    format('%s is now %s', coalesce(target, 'Member'), p_role),
    jsonb_build_object('role', current_role),
    jsonb_build_object('role', p_role)
  );
end $$;

/**
 * Delete a shared space. Admins only, and only when every member's net balance
 * is exactly zero (no open debts or credits) and no settlement is pending.
 * Ledger rows are purged here because the tables keep `on delete restrict` FKs
 * and the bills/settlements delete triggers would otherwise stop the cascade.
 */
create or replace function public.delete_group(p_group uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  gname text;
begin
  if auth.uid() is null then
    raise exception 'authentication required';
  end if;

  if not public.is_group_admin(p_group) then
    raise exception 'MZN_FORBIDDEN: only a group admin can delete this space'
      using errcode = '42501';
  end if;

  select name into gname from public.groups where id = p_group;
  if gname is null then
    raise exception 'that space does not exist' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.group_balances
    where group_id = p_group and abs(net) > 0.005
  ) then
    raise exception 'MZN_UNSETTLED_BALANCES: every member balance must be zero before this space can be deleted'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.settlements
    where group_id = p_group and status = 'pending'
  ) then
    raise exception 'MZN_PENDING_SETTLEMENTS: settle or cancel pending settlements first'
      using errcode = 'P0001';
  end if;

  -- Let the immutability triggers through for this deliberate purge only.
  perform set_config('mizan.group_purge', 'on', true);

  delete from public.expense_shares s
  using public.expenses e
  where s.expense_id = e.id and e.group_id = p_group;

  delete from public.audit_logs where group_id = p_group;
  delete from public.settlements where group_id = p_group;
  delete from public.expenses where group_id = p_group;

  -- Cascades group_members and notifications.
  delete from public.groups where id = p_group;

  perform set_config('mizan.group_purge', 'off', true);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Delete triggers honour the purge flag
-- ---------------------------------------------------------------------------
create or replace function public.expenses_block_delete()
returns trigger
language plpgsql
as $$
begin
  if current_setting('mizan.group_purge', true) = 'on' then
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
  raise exception 'settlements are immutable; record a new settlement instead';
end $$;

-- ---------------------------------------------------------------------------
-- 6. RLS — admins only for settings edits and deletion
-- ---------------------------------------------------------------------------
drop policy if exists groups_update on public.groups;
create policy groups_update on public.groups
  for update to authenticated
  using (public.is_group_admin(id))
  with check (public.is_group_admin(id));

drop policy if exists groups_delete on public.groups;
create policy groups_delete on public.groups
  for delete to authenticated
  using (public.is_group_admin(id));

grant delete on public.groups to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Privileges for the new RPCs
-- ---------------------------------------------------------------------------
revoke all on function public.update_group_settings(uuid, text, text, text) from public;
revoke all on function public.update_group_settings(uuid, text, text, text) from anon;
revoke all on function public.set_group_member_role(uuid, uuid, public.member_role) from public;
revoke all on function public.set_group_member_role(uuid, uuid, public.member_role) from anon;
revoke all on function public.delete_group(uuid) from public;
revoke all on function public.delete_group(uuid) from anon;

grant execute on function
  public.is_group_admin(uuid),
  public.update_group_settings(uuid, text, text, text),
  public.set_group_member_role(uuid, uuid, public.member_role),
  public.delete_group(uuid)
to authenticated;

commit;
