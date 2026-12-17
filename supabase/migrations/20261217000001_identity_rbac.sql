-- 0001 — Identity, RBAC, safe profile creation, audit log.
-- NOT applied to production. Review docs/MIGRATIONS.md for approval + rollback (supabase/rollback/).
-- Fixes: self-assigned role/status, missing profile trigger, no role separation, helper-function privileges,
-- broad TRUNCATE/ALL grants, no secure first-admin path, no immutable audit log.

-- ───────── users: add 'suspended', keep legacy columns ─────────
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.users'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%'
  loop execute format('alter table public.users drop constraint %I', c.conname); end loop;
end $$;
alter table public.users add constraint users_status_check check (status in ('pending', 'active', 'suspended', 'banned'));
alter table public.users add column if not exists org_title text;
alter table public.users add column if not exists skills text[] not null default '{}';

-- ───────── RBAC tables (technical roles are separate from organisational titles) ─────────
create table if not exists public.roles (
  role_key text primary key,
  label text not null,
  is_leadership boolean not null default false
);
create table if not exists public.role_permissions (
  role_key text not null references public.roles(role_key) on delete cascade,
  permission text not null,
  primary key (role_key, permission)
);
create table if not exists public.user_roles (
  user_id uuid not null references public.users(id) on delete cascade,
  role_key text not null references public.roles(role_key),
  granted_by uuid references public.users(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, role_key)
);
create table if not exists public.role_changes (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  changed_by uuid not null,
  target uuid not null,
  roles_before text[] not null default '{}',
  roles_after text[] not null default '{}',
  status_before text,
  status_after text
);
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text,
  detail text
);

-- audit_log and role_changes are append-only for EVERYONE, including the table owner.
create or replace function public.forbid_mutation() returns trigger language plpgsql set search_path = '' as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;
drop trigger if exists audit_no_update on public.audit_log;
create trigger audit_no_update before update or delete on public.audit_log for each row execute function public.forbid_mutation();
drop trigger if exists audit_no_truncate on public.audit_log;
create trigger audit_no_truncate before truncate on public.audit_log for each statement execute function public.forbid_mutation();
drop trigger if exists rolechg_no_update on public.role_changes;
create trigger rolechg_no_update before update or delete on public.role_changes for each row execute function public.forbid_mutation();
drop trigger if exists rolechg_no_truncate on public.role_changes;
create trigger rolechg_no_truncate before truncate on public.role_changes for each statement execute function public.forbid_mutation();

-- ───────── permission helpers (SECURITY DEFINER, empty search_path, fully-qualified names) ─────────
create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.status = 'active')
$$;
create or replace function public.has_role(r text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles ur join public.users u on u.id = ur.user_id
                 where ur.user_id = auth.uid() and ur.role_key = r and u.status = 'active')
$$;
create or replace function public.has_permission(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles ur
                 join public.users u on u.id = ur.user_id
                 join public.role_permissions rp on rp.role_key = ur.role_key
                 where ur.user_id = auth.uid() and u.status = 'active' and rp.permission = p)
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select public.has_permission('accounts.manage') $$;

create or replace function public.log_audit(p_action text, p_entity text, p_entity_id text, p_detail text) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, action, entity, entity_id, detail) values (auth.uid(), p_action, p_entity, p_entity_id, left(p_detail, 500))
$$;

-- ───────── profile created by a trigger: least privilege, pending, no roles ─────────
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, name, role, status)
  values (new.id,
          left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(coalesce(new.email, ''), '@', 1), 'مستخدم'), 80),
          'moderator', 'pending')           -- client-supplied metadata can never choose role/status
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- accounts that signed up before the trigger existed get a pending, role-less profile
insert into public.users (id, name, role, status)
select a.id, left(coalesce(split_part(coalesce(a.email, ''), '@', 1), 'مستخدم'), 80), 'moderator', 'pending'
from auth.users a where not exists (select 1 from public.users u where u.id = a.id);

-- ───────── controlled administration (the only way to change status/roles) ─────────
create or replace function public.admin_set_status(target uuid, new_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); old_status text;
begin
  if me is null or not public.has_permission('accounts.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  if new_status not in ('pending', 'active', 'suspended', 'banned') then raise exception 'invalid status' using errcode = '22023'; end if;
  if target = me then raise exception 'cannot change own status' using errcode = '42501'; end if;
  select status into old_status from public.users where id = target for update;
  if not found then raise exception 'unknown account' using errcode = '02000'; end if;
  if exists (select 1 from public.user_roles ur join public.roles r on r.role_key = ur.role_key where ur.user_id = target and r.is_leadership)
     and not public.has_permission('roles.grant_leadership') then
    raise exception 'leadership accounts need leadership authority' using errcode = '42501';
  end if;
  update public.users set status = new_status where id = target;
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after)
    select me, target, coalesce(array_agg(role_key), '{}'), coalesce(array_agg(role_key), '{}'), old_status, new_status from public.user_roles where user_id = target;
  perform public.log_audit('status_change', 'account', target::text, old_status || ' -> ' || new_status);
end $$;

create or replace function public.admin_set_roles(target uuid, new_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); before_roles text[]; changed text[]; r text; st text;
begin
  if me is null or not public.has_permission('roles.grant') and not public.has_permission('roles.grant_leadership') then raise exception 'not authorized' using errcode = '42501'; end if;
  if target = me then raise exception 'cannot change own roles' using errcode = '42501'; end if;
  select status into st from public.users where id = target for update;
  if not found then raise exception 'unknown account' using errcode = '02000'; end if;
  select coalesce(array_agg(role_key), '{}') into before_roles from public.user_roles where user_id = target;
  foreach r in array coalesce(new_roles, '{}') loop
    if not exists (select 1 from public.roles where role_key = r) then raise exception 'unknown role %', r using errcode = '22023'; end if;
  end loop;
  -- every added or removed role must be one the caller is allowed to hand out
  select coalesce(array_agg(x), '{}') into changed from (
        (select unnest(coalesce(new_roles, '{}')) except select unnest(before_roles))
        union all
        (select unnest(before_roles) except select unnest(coalesce(new_roles, '{}')))) s(x);
  foreach r in array changed loop
    if (select is_leadership from public.roles where role_key = r) then
      if not public.has_permission('roles.grant_leadership') then raise exception 'leadership roles need leadership authority' using errcode = '42501'; end if;
    else
      if not public.has_permission('roles.grant') then raise exception 'not authorized to grant roles' using errcode = '42501'; end if;
      -- never hand out a role carrying a permission the caller does not hold
      if exists (select 1 from public.role_permissions rp where rp.role_key = r
                 and not public.has_permission(rp.permission)) then
        raise exception 'role % carries permissions you do not hold', r using errcode = '42501';
      end if;
    end if;
  end loop;
  delete from public.user_roles where user_id = target and not (role_key = any (coalesce(new_roles, '{}')));
  insert into public.user_roles (user_id, role_key, granted_by)
    select target, x, me from unnest(coalesce(new_roles, '{}')) x on conflict do nothing;
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after)
    values (me, target, before_roles, coalesce(new_roles, '{}'), st, st);
  perform public.log_audit('roles_change', 'account', target::text, array_to_string(before_roles, ',') || ' -> ' || array_to_string(coalesce(new_roles, '{}'), ','));
end $$;

-- First administrator: callable ONLY by the database owner / service role (never by anon or authenticated),
-- and only while no active media head exists. Intended to be run once, by the owner, in the SQL editor.
create or replace function public.bootstrap_first_admin(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_roles ur join public.users u on u.id = ur.user_id where ur.role_key = 'media_head' and u.status = 'active') then
    raise exception 'an active media head already exists' using errcode = '42501';
  end if;
  if not exists (select 1 from public.users where id = target) then raise exception 'unknown account' using errcode = '02000'; end if;
  update public.users set status = 'active' where id = target;
  insert into public.user_roles (user_id, role_key, granted_by) values (target, 'media_head', null) on conflict do nothing;
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after) values (target, target, '{}', '{media_head}', 'pending', 'active');
  insert into public.audit_log (actor, action, entity, entity_id, detail) values (null, 'bootstrap_first_admin', 'account', target::text, 'first administrator');
end $$;

-- ───────── privileges: start from nothing, grant deliberately ─────────
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant execute on function public.is_active_user(), public.has_role(text), public.has_permission(text), public.is_admin() to authenticated;
grant execute on function public.admin_set_status(uuid, text), public.admin_set_roles(uuid, text[]) to authenticated;
grant execute on function public.bootstrap_first_admin(uuid) to service_role;

-- users: a person may read their own row and update only harmless profile columns. role/status/org_title are not updatable by clients.
alter table public.users enable row level security;
alter table public.users force row level security;
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'users' loop execute format('drop policy %I on public.users', p.policyname); end loop;
end $$;
create policy users_select on public.users for select to authenticated
  using (id = auth.uid() or public.has_permission('accounts.review') or public.has_permission('team.view'));
create policy users_update_own on public.users for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
grant select on public.users to authenticated;
grant update (name, phone, skills) on public.users to authenticated;

alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.role_changes enable row level security;
alter table public.audit_log enable row level security;
create policy roles_read on public.roles for select to authenticated using (public.is_active_user());
create policy role_perm_read on public.role_permissions for select to authenticated using (public.is_active_user());
create policy user_roles_read on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_permission('accounts.review') or public.has_permission('team.view'));
create policy role_changes_read on public.role_changes for select to authenticated using (public.has_permission('accounts.manage') or public.has_permission('audit.view'));
create policy audit_read on public.audit_log for select to authenticated using (public.has_permission('audit.view'));
grant select on public.roles, public.role_permissions, public.user_roles, public.role_changes, public.audit_log to authenticated;
-- no INSERT/UPDATE/DELETE/TRUNCATE on any of these for clients: changes go through the functions above.
