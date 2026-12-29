-- 0018: one account owns the site. Nobody else can suspend it or change its roles or units, whatever their role; only the owner can hand the ownership over.
alter table public.users add column if not exists is_owner boolean not null default false;
create unique index if not exists users_one_owner on public.users (is_owner) where is_owner;

/* On the tables themselves, so it holds for every function that writes them. No signed-in user = the database's own administrator (SQL editor). */
create or replace function public.owner_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t uuid := coalesce(to_jsonb(old) ->> 'user_id', to_jsonb(new) ->> 'user_id')::uuid;
begin
  if auth.uid() is not null and current_setting('app.owner_transfer', true) is distinct from 'on' then
    if tg_table_name = 'users' then
      if tg_op = 'UPDATE' and new.is_owner is distinct from old.is_owner then raise exception 'only the owner may hand over the site' using errcode = '42501'; end if;
      if old.is_owner and (tg_op = 'DELETE' or new.status is distinct from old.status) then raise exception 'the owner account is protected' using errcode = '42501'; end if;
    elsif exists (select 1 from public.users where id = t and is_owner) then raise exception 'the owner account is protected' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists a_owner_guard on public.users;
create trigger a_owner_guard before update or delete on public.users for each row execute function public.owner_guard();
drop trigger if exists a_owner_guard on public.user_roles;
create trigger a_owner_guard before insert or update or delete on public.user_roles for each row execute function public.owner_guard();
drop trigger if exists a_owner_guard on public.unit_members;
create trigger a_owner_guard before insert or update or delete on public.unit_members for each row execute function public.owner_guard();

/* The new owner must already be a full manager of both units, so the site never ends up owned by someone who cannot run it. */
create or replace function public.place_ownership(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.users where is_owner or id = target order by id for update;
  if not exists (select 1 from public.users u join public.user_roles r on r.user_id = u.id and r.role_key = 'media_head' where u.id = target and u.status = 'active')
     or (select count(*) from public.unit_members where user_id = target and unit_id in ('hawamdiya', 'abu_nomros')) <> 2 then
    raise exception 'the new owner must be an active manager of both units' using errcode = '22023';
  end if;
  perform set_config('app.owner_transfer', 'on', true);
  update public.users set is_owner = false where is_owner and id <> target;
  update public.users set is_owner = true where id = target;
  perform set_config('app.owner_transfer', '', true);
end $$;

create or replace function public.transfer_ownership(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.users where id = auth.uid() and is_owner and status = 'active') then raise exception 'only the owner may hand over the site' using errcode = '42501'; end if;
  if target = auth.uid() then raise exception 'you already own the site' using errcode = '22023'; end if;
  perform public.place_ownership(target);
  perform public.log_audit('ownership_transfer', 'account', target::text, '');
end $$;

/* For the SQL editor: names the owner once, or recovers the site when the owner's account is lost. */
create or replace function public.set_site_owner(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.place_ownership(target);
  insert into public.audit_log (actor, action, entity, entity_id, detail) values (null, 'set_site_owner', 'account', target::text, 'from the database');
end $$;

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
  if not exists (select 1 from public.users where is_owner) then perform public.place_ownership(target); end if;
end $$;

revoke all on function public.owner_guard(), public.place_ownership(uuid), public.transfer_ownership(uuid), public.set_site_owner(uuid), public.bootstrap_first_admin(uuid) from public, anon, authenticated;
grant execute on function public.transfer_ownership(uuid) to authenticated;
grant execute on function public.set_site_owner(uuid), public.bootstrap_first_admin(uuid) to service_role;
