-- 0013 — Two secretariats (units): Hawamdiya and Abu Al-Numrus. Separate data and people, joint work, central management.
-- NOT applied to production. Depends on 0001–0012. Rollback: supabase/rollback/20261227000013_down.sql
--
-- Model
--  * A person belongs to a unit through public.unit_members. Belonging to BOTH units is the explicit, audited grant that makes
--    someone "central". No role or permission crosses the border by itself.
--  * Every document carries its unit in data.unit ('hawamdiya' | 'abu_nomros' | 'shared'); app_docs.unit is generated from it.
--    'shared' (joint events and projects, site settings) is readable by both units and writable only by central people.
--  * The border is enforced by RESTRICTIVE policies: they are ANDed with the existing permission policies, which stay as they were.
--    SECURITY DEFINER functions bypass RLS, so triggers enforce the same border on the tables those functions write.

create table if not exists public.org_units (
  id text primary key check (id in ('hawamdiya', 'abu_nomros')),
  label text not null
);
insert into public.org_units (id, label) values ('hawamdiya', 'أمانة مدينة الحوامدية'), ('abu_nomros', 'أمانة أبو النمرس') on conflict (id) do nothing;

create table if not exists public.unit_members (
  user_id uuid not null references public.users(id) on delete cascade,
  unit_id text not null references public.org_units(id),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (user_id, unit_id)
);
alter table public.users add column if not exists requested_unit text references public.org_units(id);   -- what the applicant asked for; grants nothing

alter table public.invitations add column if not exists unit text not null default 'hawamdiya' references public.org_units(id);

-- Everyone who already has an account worked for the only unit that existed.
insert into public.unit_members (user_id, unit_id) select id, 'hawamdiya' from public.users where status in ('active', 'suspended') on conflict do nothing;

-- ───────── helpers ─────────
create or replace function public.in_unit(u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.unit_members m join public.users x on x.id = m.user_id
                 where m.user_id = auth.uid() and x.status = 'active' and m.unit_id = u)
$$;
create or replace function public.is_central() returns boolean
language sql stable security definer set search_path = '' as $$ select public.in_unit('hawamdiya') and public.in_unit('abu_nomros') $$;
create or replace function public.can_read_unit(u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when u = 'shared' then public.in_unit('hawamdiya') or public.in_unit('abu_nomros') else public.in_unit(u) end
$$;
create or replace function public.can_write_unit(u text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when u = 'shared' then public.is_central() else public.in_unit(u) end
$$;
/* May the caller see and administer this account? Same unit; or an applicant (no unit yet) who asked for, or was invited to, a unit of the caller. */
create or replace function public.shares_unit(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select target = auth.uid() or public.is_central()
    or exists (select 1 from public.unit_members m where m.user_id = target and public.in_unit(m.unit_id))
    or (not exists (select 1 from public.unit_members m where m.user_id = target)
        and (exists (select 1 from public.users x where x.id = target and x.requested_unit is not null and public.in_unit(x.requested_unit))
             or exists (select 1 from public.invitations i where i.accepted_by = target and i.status = 'awaiting_review' and public.in_unit(i.unit))))
$$;
/* Administering is stricter than seeing: every unit of the target must be a unit of the caller, so one unit cannot suspend a central person. */
create or replace function public.can_administer(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.shares_unit(target) and not exists (select 1 from public.unit_members m where m.user_id = target and not public.in_unit(m.unit_id))
$$;
/* The unit of a new row when the row does not say: the transaction's app.unit (set by invite_user_to_unit), else the caller's only unit.
   A central person must say which one. Whatever this returns is still checked against the caller's units afterwards. */
create or replace function public.default_unit() returns text
language plpgsql stable security definer set search_path = '' as $$
declare n int; u text;
begin
  if auth.uid() is null then return 'hawamdiya'; end if;            -- owner/service scripts and rows that predate units
  u := nullif(current_setting('app.unit', true), '');
  if u is not null then return u; end if;
  select count(*), min(unit_id) into n, u from public.unit_members where user_id = auth.uid();
  if n = 1 then return u; end if;
  if n = 0 then raise exception 'this account belongs to no unit' using errcode = '42501'; end if;
  raise exception 'state the unit (hawamdiya, abu_nomros or shared)' using errcode = '22023';
end $$;

-- ───────── documents ─────────
alter table public.app_docs add column if not exists unit text not null
  generated always as (case when collection in ('site', 'banners') then 'shared' else coalesce(data ->> 'unit', 'hawamdiya') end) stored
  check (unit in ('hawamdiya', 'abu_nomros', 'shared'));
create index if not exists app_docs_unit on public.app_docs (unit, collection);

create or replace function public.app_docs_unit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r text; old_u text; new_u text;
begin
  if new.collection in ('site', 'banners') then new.data := new.data || '{"unit":"shared"}'::jsonb; return new; end if;
  if new.collection = 'notifications' then
    -- a notification is personal: it follows its receiver and is never listed by unit
    if tg_op = 'INSERT' and auth.uid() is not null and coalesce(new.data ->> 'userId', '') ~ '^[0-9a-f-]{36}$' and not public.shares_unit((new.data ->> 'userId')::uuid) then
      raise exception 'the receiver is outside your unit' using errcode = '42501';
    end if;
    new.data := new.data || '{"unit":"shared"}'::jsonb; return new;
  end if;
  if tg_op = 'INSERT' then
    if new.data ->> 'unit' is null then new.data := new.data || jsonb_build_object('unit', public.default_unit()); end if;
  else
    old_u := coalesce(old.data ->> 'unit', 'hawamdiya');
    if new.data ->> 'unit' is null then new.data := new.data || jsonb_build_object('unit', old_u); end if;
    new_u := new.data ->> 'unit';
    if new_u <> old_u and auth.uid() is not null and not public.is_central() then raise exception 'only central management may move an item between units' using errcode = '42501'; end if;
  end if;
  if new.collection = 'messages' and tg_op = 'INSERT' and auth.uid() is not null then
    for r in select jsonb_array_elements_text(coalesce(new.data -> 'to', '[]'::jsonb)) loop
      if r !~ '^[0-9a-f-]{36}$' or not public.shares_unit(r::uuid) then raise exception 'a receiver is outside your unit' using errcode = '42501'; end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists app_docs_a_unit_t on public.app_docs;      -- fires first (alphabetical), so the other guards see the stamped unit
create trigger app_docs_a_unit_t before insert or update on public.app_docs for each row execute function public.app_docs_unit_guard();

-- Personal rows (messages, notifications) are already limited to their sender and receivers.
drop policy if exists docs_unit_read on public.app_docs;
create policy docs_unit_read on public.app_docs as restrictive for select to authenticated using (collection in ('messages', 'notifications') or public.can_read_unit(unit));
drop policy if exists docs_unit_insert on public.app_docs;
create policy docs_unit_insert on public.app_docs as restrictive for insert to authenticated with check (collection = 'notifications' or public.can_write_unit(unit));
drop policy if exists docs_unit_update on public.app_docs;
create policy docs_unit_update on public.app_docs as restrictive for update to authenticated
  using (collection in ('messages', 'notifications') or public.can_write_unit(unit)) with check (collection in ('messages', 'notifications') or public.can_write_unit(unit));
drop policy if exists docs_unit_delete on public.app_docs;
create policy docs_unit_delete on public.app_docs as restrictive for delete to authenticated using (collection = 'notifications' or public.can_write_unit(unit));

-- ───────── approvals, decisions, archive, invitations ─────────
alter table public.approval_requests add column if not exists unit text not null default 'hawamdiya' check (unit in ('hawamdiya', 'abu_nomros', 'shared'));
alter table public.archive_items add column if not exists unit text not null default 'hawamdiya' check (unit in ('hawamdiya', 'abu_nomros', 'shared'));
alter table public.leadership_decisions add column if not exists unit text not null default 'hawamdiya' check (unit in ('hawamdiya', 'abu_nomros', 'shared'));
alter table public.approval_requests alter column unit drop default;
alter table public.archive_items alter column unit drop default;
alter table public.leadership_decisions alter column unit drop default;
alter table public.invitations alter column unit drop default;

/* request_approval() and invite_user() keep their signatures: the unit is taken from the document the request is about, else from the caller.
   A central person inviting someone states the unit first with set_invite_unit(). */
create or replace function public.stamp_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.unit is null and tg_table_name = 'approval_requests' then
    select d.unit into new.unit from public.app_docs d where d.id = to_jsonb(new) ->> 'subject_id'
      and d.collection = case to_jsonb(new) ->> 'subject_type' when 'episode' then 'podcast' when 'expense' then 'expenses' when 'event' then 'calendar' when 'meeting' then 'calendar' when 'plan' then 'plans' when 'task' then 'tasks' else to_jsonb(new) ->> 'subject_type' end;
  end if;
  if new.unit is null then new.unit := public.default_unit(); end if;
  if auth.uid() is not null and not public.can_read_unit(new.unit) then raise exception 'outside your unit' using errcode = '42501'; end if;
  if auth.uid() is not null and tg_table_name <> 'approval_requests' and not public.can_write_unit(new.unit) then raise exception 'outside your unit' using errcode = '42501'; end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['approval_requests', 'archive_items', 'leadership_decisions', 'invitations'] loop
    execute format('drop trigger if exists a_stamp_unit on public.%I', t);
    execute format('create trigger a_stamp_unit before insert on public.%I for each row execute function public.stamp_unit()', t);
  end loop;
end $$;

create or replace function public.unit_immutable() returns trigger language plpgsql set search_path = '' as $$
begin if new.unit is distinct from old.unit then raise exception 'the unit of a record cannot change' using errcode = '42501'; end if; return new; end $$;
do $$ declare t text; begin
  foreach t in array array['approval_requests', 'archive_items', 'invitations'] loop
    execute format('drop trigger if exists a_unit_immutable on public.%I', t);
    execute format('create trigger a_unit_immutable before update on public.%I for each row execute function public.unit_immutable()', t);
  end loop;
end $$;

/* Every decision, whichever function records it, must come from inside the unit of the request. */
create or replace function public.decision_unit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.can_read_unit((select r.unit from public.approval_requests r where r.id = new.request_id)) then
    raise exception 'outside your unit' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists a_decision_unit on public.approval_decisions;
create trigger a_decision_unit before insert on public.approval_decisions for each row execute function public.decision_unit_guard();
create or replace function public.request_update_unit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.can_read_unit(old.unit) then raise exception 'outside your unit' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists a_request_unit on public.approval_requests;
create trigger a_request_unit before update on public.approval_requests for each row execute function public.request_update_unit_guard();

create policy requests_unit on public.approval_requests as restrictive for select to authenticated using (public.can_read_unit(unit));
create policy decisions_unit on public.approval_decisions as restrictive for select to authenticated using (exists (select 1 from public.approval_requests r where r.id = request_id));
create policy comments_unit on public.approval_comments as restrictive for all to authenticated
  using (exists (select 1 from public.approval_requests r where r.id = request_id)) with check (exists (select 1 from public.approval_requests r where r.id = request_id));
create policy archive_unit on public.archive_items as restrictive for all to authenticated using (public.can_read_unit(unit)) with check (public.can_write_unit(unit));
create policy leadership_unit on public.leadership_decisions as restrictive for all to authenticated using (public.can_read_unit(unit)) with check (public.can_write_unit(unit));
create policy followups_unit on public.decision_followups as restrictive for all to authenticated
  using (exists (select 1 from public.leadership_decisions l where l.id = decision_id)) with check (exists (select 1 from public.leadership_decisions l where l.id = decision_id));
create policy invitations_unit on public.invitations as restrictive for select to authenticated using (public.in_unit(unit) or email = public.my_email());

-- ───────── people ─────────
create policy users_unit on public.users as restrictive for select to authenticated using (public.shares_unit(id));
create policy user_roles_unit on public.user_roles as restrictive for select to authenticated using (public.shares_unit(user_id));
create policy role_changes_unit on public.role_changes as restrictive for select to authenticated using (public.shares_unit(target));
create policy audit_unit on public.audit_log as restrictive for select to authenticated using (case when actor is null then public.is_central() else public.shares_unit(actor) end);

/* admin_set_status, admin_set_roles, reject_account and reopen_account are SECURITY DEFINER: the border is enforced on the tables they write. */
create or replace function public.account_unit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if tg_table_name = 'users' then t := new.id; else t := coalesce((to_jsonb(new) ->> 'user_id')::uuid, (to_jsonb(old) ->> 'user_id')::uuid); end if;
  if auth.uid() is not null and t <> auth.uid() and not public.can_administer(t) then raise exception 'the account is outside your unit' using errcode = '42501'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists a_users_unit on public.users;
create trigger a_users_unit before update on public.users for each row execute function public.account_unit_guard();
drop trigger if exists a_user_roles_unit on public.user_roles;
create trigger a_user_roles_unit before insert or update or delete on public.user_roles for each row execute function public.account_unit_guard();

create or replace function public.admin_set_units(target uuid, new_units text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); before_units text[]; clean text[]; u text;
begin
  if me is null or not public.has_permission('accounts.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  if target = me then raise exception 'cannot change own units' using errcode = '42501'; end if;
  perform 1 from public.users where id = target for update;
  if not found or not public.shares_unit(target) then raise exception 'unknown account' using errcode = '02000'; end if;
  select coalesce(array_agg(distinct x), '{}') into clean from unnest(coalesce(new_units, '{}')) x;
  if exists (select 1 from unnest(clean) x where x not in (select id from public.org_units)) then raise exception 'unknown unit' using errcode = '22023'; end if;
  select coalesce(array_agg(unit_id order by unit_id), '{}') into before_units from public.unit_members where user_id = target;
  -- only a unit of the caller can be given or taken; giving both therefore needs a central person
  for u in (select unnest(clean) except select unnest(before_units)) union (select unnest(before_units) except select unnest(clean)) loop
    if not public.in_unit(u) then raise exception 'you do not belong to unit %', u using errcode = '42501'; end if;
  end loop;
  delete from public.unit_members where user_id = target and not (unit_id = any (clean));
  insert into public.unit_members (user_id, unit_id, granted_by) select target, x, me from unnest(clean) x on conflict do nothing;
  perform public.log_audit('units_change', 'account', target::text, array_to_string(before_units, ',') || ' -> ' || array_to_string(clean, ','));
end $$;

/* Approve an applicant in one step: unit, roles and activation succeed or fail together. */
create or replace function public.approve_account(target uuid, p_unit text, p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(array_length(p_roles, 1), 0) = 0 then raise exception 'choose at least one role' using errcode = '22023'; end if;
  if (select status from public.users where id = target) is distinct from 'pending' then raise exception 'the account is not awaiting review' using errcode = '22023'; end if;
  perform public.admin_set_units(target, array[p_unit]);
  perform public.admin_set_roles(target, p_roles);
  perform public.admin_set_status(target, 'active');
end $$;

/* The applicant may name the unit they want. Anything else in the metadata is still ignored. */
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ru text := new.raw_user_meta_data ->> 'requested_unit';
begin
  insert into public.users (id, name, role, status, requested_unit)
  values (new.id,
          left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(coalesce(new.email, ''), '@', 1), 'مستخدم'), 80),
          'moderator', 'pending', case when ru in ('hawamdiya', 'abu_nomros') then ru end)
  on conflict (id) do nothing;
  return new;
end $$;

/* The e-mail lives in auth.users, which clients cannot read. A reviewer needs it to recognise an applicant. */
create or replace function public.applicant_email(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select a.email::text from auth.users a where a.id = target and public.has_permission('accounts.review') and public.shares_unit(target)
$$;

-- invitations: an accepted invitation puts the person in its unit
create or replace function public.invitation_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'accepted' and old.status <> 'accepted' and new.accepted_by is not null then
    insert into public.unit_members (user_id, unit_id, granted_by) values (new.accepted_by, new.unit, new.invited_by) on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists z_invitation_membership on public.invitations;
create trigger z_invitation_membership after update on public.invitations for each row execute function public.invitation_membership();
/* confirm/revoke are SECURITY DEFINER too: the person acting must belong to the invitation's unit (or be the invitee). */
create or replace function public.invitation_unit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.in_unit(old.unit) and old.email is distinct from public.my_email() then raise exception 'outside your unit' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists a_invitation_unit on public.invitations;
create trigger a_invitation_unit before update on public.invitations for each row execute function public.invitation_unit_guard();
create or replace function public.invite_user_to_unit(p_email text, p_roles text[], p_unit text, p_org_title text default null, p_days int default 7) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if p_unit not in ('hawamdiya', 'abu_nomros') or not public.in_unit(p_unit) then raise exception 'outside your unit' using errcode = '42501'; end if;
  perform set_config('app.unit', p_unit, true);
  rid := public.invite_user(p_email, p_roles, p_org_title, p_days);
  perform set_config('app.unit', '', true);
  return rid;
end $$;

-- The first administrator is central: the only person who can then staff both units.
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

-- ───────── V1 tables hold Hawamdiya data only ─────────
do $$ declare t text; begin
  foreach t in array array['episodes', 'events', 'expenses', 'gear_items', 'guest_sheets', 'complaints'] loop
    execute format('create policy %I on public.%I as restrictive for all to authenticated using (public.in_unit(''hawamdiya'')) with check (public.in_unit(''hawamdiya''))', t || '_unit', t);
  end loop;
end $$;

-- The live identity is shared by both units: only central people switch it.
create or replace function public.design_state_unit_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin if auth.uid() is not null and not public.is_central() then raise exception 'the live identity is changed by central management only' using errcode = '42501'; end if; return new; end $$;
drop trigger if exists a_design_state_unit on public.design_state;
create trigger a_design_state_unit before insert or update on public.design_state for each row execute function public.design_state_unit_guard();

-- ───────── public views: the site shows which unit an item belongs to ─────────
create or replace view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images,
         coalesce(d.data ->> 'category', 'general') as category, coalesce(d.data -> 'tags', '[]'::jsonb) as tags, d.data ->> 'cover' as cover,
         coalesce(d.data ->> 'pinned', 'false') = 'true' as pinned, coalesce(d.data ->> 'breaking', 'false') = 'true' as breaking, d.unit
  from public.app_docs d
  where d.collection = 'content'
    and (d.data ->> 'status' = 'published' or (d.data ->> 'status' = 'scheduled' and (d.data ->> 'scheduledAt')::timestamptz <= now()));
create or replace view public.public_calendar with (security_invoker = false) as
  select d.id, d.data ->> 'kind' as kind, d.data ->> 'title' as title, d.data ->> 'startAt' as start_at, d.data ->> 'endAt' as end_at, d.data ->> 'place' as place, d.unit
  from public.app_docs d
  where d.collection = 'calendar' and d.data ->> 'isPublic' = 'true' and d.data ->> 'status' <> 'cancelled'
    and (d.data ->> 'requiresApproval' <> 'true' or exists (select 1 from jsonb_array_elements_text(jsonb_build_array(d.data ->> 'approvalId')) a where a ~ '^[0-9a-f-]{36}$' and public.approval_is_approved(a::uuid)));

-- ───────── RLS and grants for the new tables ─────────
alter table public.org_units enable row level security;
alter table public.unit_members enable row level security;
create policy org_units_read on public.org_units for select to anon, authenticated using (true);
create policy unit_members_read on public.unit_members for select to authenticated using (user_id = auth.uid() or ((public.has_permission('accounts.review') or public.has_permission('team.view')) and public.shares_unit(user_id)));
revoke all on public.org_units, public.unit_members from public, anon, authenticated;
grant select on public.org_units to anon, authenticated;
grant select on public.unit_members to authenticated;
grant insert (unit) on public.archive_items, public.leadership_decisions to authenticated;
revoke all on function public.in_unit(text), public.is_central(), public.can_read_unit(text), public.can_write_unit(text), public.shares_unit(uuid), public.can_administer(uuid), public.default_unit(),
  public.app_docs_unit_guard(), public.stamp_unit(), public.unit_immutable(), public.decision_unit_guard(), public.request_update_unit_guard(), public.account_unit_guard(), public.invitation_membership(),
  public.invitation_unit_guard(), public.design_state_unit_guard(), public.admin_set_units(uuid, text[]), public.approve_account(uuid, text, text[]), public.applicant_email(uuid), public.invite_user_to_unit(text, text[], text, text, int)
  from public, anon, authenticated;
grant execute on function public.in_unit(text), public.is_central(), public.can_read_unit(text), public.can_write_unit(text), public.shares_unit(uuid),
  public.admin_set_units(uuid, text[]), public.approve_account(uuid, text, text[]), public.applicant_email(uuid), public.invite_user_to_unit(text, text[], text, text, int) to authenticated;
