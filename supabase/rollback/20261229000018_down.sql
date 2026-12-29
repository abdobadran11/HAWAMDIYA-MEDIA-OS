-- Rolls back 0018. The owner becomes an ordinary manager: any other central manager can then suspend the account.
drop trigger if exists a_owner_guard on public.users;
drop trigger if exists a_owner_guard on public.user_roles;
drop trigger if exists a_owner_guard on public.unit_members;
drop function if exists public.transfer_ownership(uuid), public.set_site_owner(uuid);
create or replace function public.bootstrap_first_admin(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_roles ur join public.users u on u.id = ur.user_id where ur.role_key = 'media_head' and u.status = 'active') then
    raise exception 'an active media head already exists' using errcode = '42501';
  end if;
  if not exists (select 1 from public.users where id = target) then raise exception 'unknown account' using errcode = '02000'; end if;
  update public.users set status = 'active' where id = target;
  insert into public.user_roles (user_id, role_key, granted_by) values (target, 'media_head', null) on conflict do nothing;
  insert into public.unit_members (user_id, unit_id) values (target, 'hawamdiya'), (target, 'abu_nomros') on conflict do nothing;
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after) values (target, target, '{}', '{media_head}', 'pending', 'active');
  insert into public.audit_log (actor, action, entity, entity_id, detail) values (null, 'bootstrap_first_admin', 'account', target::text, 'first administrator');
end $$;
drop function if exists public.place_ownership(uuid), public.owner_guard();
drop index if exists public.users_one_owner;
alter table public.users drop column if exists is_owner;
