-- Rolls back 0013. Documents, approvals and memberships are kept (data.unit stays in the documents; unit_members is renamed).
-- DANGER: without 0013 there is NO border between the two secretariats. The script therefore refuses to run once Abu Al-Numrus has data or people,
-- unless the owner states it explicitly in the same session:  select set_config('app.accept_no_isolation', 'yes', false);
do $$ begin
  if coalesce(current_setting('app.accept_no_isolation', true), '') <> 'yes'
     and (exists (select 1 from public.app_docs where unit = 'abu_nomros') or exists (select 1 from public.approval_requests where unit = 'abu_nomros')
          or exists (select 1 from public.archive_items where unit = 'abu_nomros') or exists (select 1 from public.leadership_decisions where unit = 'abu_nomros')
          or exists (select 1 from public.unit_members m where m.unit_id = 'abu_nomros' and not exists (select 1 from public.unit_members h where h.user_id = m.user_id and h.unit_id = 'hawamdiya'))) then
    raise exception 'rollback refused: Abu Al-Numrus has data or people and would become visible to Hawamdiya';
  end if;
end $$;
do $$ declare p record; begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'
           and policyname in ('docs_unit_read','docs_unit_insert','docs_unit_update','docs_unit_delete','requests_unit','decisions_unit','comments_unit','archive_unit','leadership_unit','followups_unit','invitations_unit',
             'users_unit','user_roles_unit','role_changes_unit','audit_unit','episodes_unit','events_unit','expenses_unit','gear_items_unit','guest_sheets_unit','complaints_unit')
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;
-- dropping the guard functions also drops the triggers that use them
drop function if exists public.app_docs_unit_guard() cascade;
drop function if exists public.stamp_unit() cascade;
drop function if exists public.unit_immutable() cascade;
drop function if exists public.decision_unit_guard() cascade;
drop function if exists public.request_update_unit_guard() cascade;
drop function if exists public.account_unit_guard() cascade;
drop function if exists public.invitation_membership() cascade;
drop function if exists public.invitation_unit_guard() cascade;
drop function if exists public.design_state_unit_guard() cascade;
drop function if exists public.invite_user_to_unit(text, text[], text, text, int);
drop function if exists public.approve_account(uuid, text, text[]);
drop function if exists public.admin_set_units(uuid, text[]);
drop function if exists public.applicant_email(uuid);
drop view if exists public.public_content;
drop view if exists public.public_calendar;
create or replace view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images,
         coalesce(d.data ->> 'category', 'general') as category, coalesce(d.data -> 'tags', '[]'::jsonb) as tags, d.data ->> 'cover' as cover,
         coalesce(d.data ->> 'pinned', 'false') = 'true' as pinned, coalesce(d.data ->> 'breaking', 'false') = 'true' as breaking
  from public.app_docs d
  where d.collection = 'content'
    and (d.data ->> 'status' = 'published' or (d.data ->> 'status' = 'scheduled' and (d.data ->> 'scheduledAt')::timestamptz <= now()));
create or replace view public.public_calendar with (security_invoker = false) as
  select d.id, d.data ->> 'kind' as kind, d.data ->> 'title' as title, d.data ->> 'startAt' as start_at, d.data ->> 'endAt' as end_at, d.data ->> 'place' as place
  from public.app_docs d
  where d.collection = 'calendar' and d.data ->> 'isPublic' = 'true' and d.data ->> 'status' <> 'cancelled'
    and (d.data ->> 'requiresApproval' <> 'true' or exists (select 1 from jsonb_array_elements_text(jsonb_build_array(d.data ->> 'approvalId')) a where a ~ '^[0-9a-f-]{36}$' and public.approval_is_approved(a::uuid)));
revoke all on public.public_content, public.public_calendar from public;
grant select on public.public_content, public.public_calendar to anon, authenticated;
alter table public.app_docs drop column if exists unit;
alter table public.approval_requests alter column unit set default 'hawamdiya';
alter table public.archive_items alter column unit set default 'hawamdiya';
alter table public.leadership_decisions alter column unit set default 'hawamdiya';
alter table public.invitations alter column unit set default 'hawamdiya';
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
drop policy if exists org_units_read on public.org_units;
drop policy if exists unit_members_read on public.unit_members;
drop function if exists public.can_administer(uuid);
drop function if exists public.shares_unit(uuid);
drop function if exists public.default_unit();
drop function if exists public.can_read_unit(text);
drop function if exists public.can_write_unit(text);
drop function if exists public.is_central();
drop function if exists public.in_unit(text);
alter table public.unit_members rename to unit_members_rolled_back;
revoke all on public.unit_members_rolled_back from anon, authenticated;
