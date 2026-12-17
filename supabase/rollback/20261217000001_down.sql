-- Rollback of 0001 (run AFTER the 0004 and 0003 rollbacks). Removes RBAC/audit tables and restores the V1 users policies and helpers.
-- WARNING: drops role assignments, role-change history and the audit log. Export them first if they hold real data.
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'users' loop execute format('drop policy %I on public.users', p.policyname); end loop;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();
drop function if exists public.bootstrap_first_admin(uuid);
drop function if exists public.admin_set_roles(uuid, text[]);
drop function if exists public.admin_set_status(uuid, text);
drop function if exists public.log_audit(text, text, text, text);
drop table if exists public.audit_log;
drop table if exists public.role_changes;
drop table if exists public.user_roles;
drop table if exists public.role_permissions;
drop table if exists public.roles;
drop function if exists public.has_permission(text);
drop function if exists public.has_role(text);
drop function if exists public.forbid_mutation();

-- restore V1 helpers (original definitions as reviewed)
create or replace function public.is_active_user() returns boolean language sql security definer stable as $$ select exists (select 1 from public.users where id = auth.uid() and status = 'active') $$;
create or replace function public.is_admin() returns boolean language sql security definer stable as $$ select exists (select 1 from public.users where id = auth.uid() and role = 'admin' and status = 'active') $$;

alter table public.users no force row level security;
create policy users_insert_own on public.users for insert to authenticated with check (auth.uid() = id);
create policy users_select on public.users for select to authenticated using (id = auth.uid() or public.is_admin());
create policy users_update_admin on public.users for update to authenticated using (public.is_admin());
alter table public.users drop constraint if exists users_status_check;
alter table public.users add constraint users_status_check check (status in ('pending', 'active', 'banned'));
-- Re-granting the original table privileges is deliberately NOT done: V1 had no DML grants for anon/authenticated.
