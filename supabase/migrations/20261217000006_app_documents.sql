-- 0006 — Application documents: the data layer for modules whose state machines live in app/src/core.
-- NOT applied to production. Depends on 0001–0005.
--
-- Design: one guarded table `app_docs(collection, id, data jsonb)` instead of ~15 near-identical tables.
--  * WHO may read/write each collection is enforced HERE (RLS + registry), never by the browser.
--  * The domain state machines (task transitions, podcast stages, …) are enforced by the TypeScript engines
--    in app/src/core (unit-tested); the database guarantees authorisation, ownership, size limits, immutability
--    of identity columns and the approval gates for publishing and paying. See docs/DATABASE-SCHEMA.md.

create table if not exists public.app_doc_collections (
  collection text primary key,
  read_perm text,          -- null = row rule only
  write_perm text,         -- null = row rule only
  note text not null default ''
);
insert into public.app_doc_collections (collection, read_perm, write_perm, note) values
  ('plans',          'plans.view',        'plans.write',      ''),
  ('tasks',          null,                null,               'row rule: view_all, or participant; writes by creators/assigners or assignees'),
  ('content',        'content.read_drafts','content.write',   'publishing requires a completed approval'),
  ('kb',             null,                'kb.manage',        'row rule: internal readers see approved/published; editors see all'),
  ('podcast',        'podcast.view',      'podcast.manage',   'episodes pipeline'),
  ('guests',         'podcast.view',      'podcast.manage',   'guest sheets (personal data)'),
  ('calendar',       'calendar.view',     'calendar.manage',  ''),
  ('messages',       null,                null,               'row rule: sender or recipient; acknowledgements via doc_ack_message()'),
  ('templates',      'messages.view',     'messages.issue',   ''),
  ('notifications',  null,                null,               'row rule: owner only'),
  ('budget',         'finance.view',      'finance.manage',   ''),
  ('expenses',       null,                null,               'row rule: finance.view or own requests; paying requires approval'),
  ('gear',           'gear.view',         'gear.manage',      'reservations/custody changes also by gear.reserve'),
  ('archive',        'archive.view',      'archive.write',    ''),
  ('training',       'training.view',     'training.manage',  ''),
  ('skill_requests', null,                null,               'row rule: own, or team.manage'),
  ('evaluations',    'team.manage',       'team.manage',      'no personal-trait inference; criteria only')
on conflict (collection) do nothing;

create table if not exists public.app_docs (
  collection text not null references public.app_doc_collections(collection),
  id text not null check (id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 262144),
  owner_id uuid not null,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);
create index if not exists app_docs_owner on public.app_docs (owner_id);

-- ───────── authorisation ─────────
create or replace function public.doc_can_read(coll text, d jsonb, owner uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.app_doc_collections;
begin
  if me is null or not public.is_active_user() then return false; end if;
  select * into c from public.app_doc_collections where collection = coll;
  if not found then return false; end if;
  case coll
    when 'tasks' then
      return public.has_permission('tasks.view_all')
        or (public.has_permission('tasks.view_own') and (owner = me or d ->> 'createdBy' = me::text or d ->> 'responsibleId' = me::text or coalesce(d -> 'assigneeIds', '[]'::jsonb) ? me::text));
    when 'kb' then
      return public.has_permission('kb.read_internal')
        and (public.has_permission('kb.manage') or public.has_permission('kb.review') or d ->> 'status' in ('approved', 'published'));
    when 'messages' then
      return d ->> 'from' = me::text or coalesce(d -> 'to', '[]'::jsonb) ? me::text;
    when 'notifications' then
      return d ->> 'userId' = me::text;
    when 'expenses' then
      return public.has_permission('finance.view') or (public.has_permission('finance.view_own') and d ->> 'requestedBy' = me::text);
    when 'skill_requests' then
      return public.has_permission('team.manage') or d ->> 'userId' = me::text;
    else
      return c.read_perm is not null and public.has_permission(c.read_perm);
  end case;
end $$;

create or replace function public.doc_can_write(coll text, d jsonb, owner uuid, is_new boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); c public.app_doc_collections;
begin
  if me is null or not public.is_active_user() then return false; end if;
  select * into c from public.app_doc_collections where collection = coll;
  if not found then return false; end if;
  case coll
    when 'tasks' then
      return public.has_permission('tasks.create') or public.has_permission('tasks.assign') or public.has_permission('tasks.review')
        or (not is_new and public.has_permission('tasks.view_own')
            and (d ->> 'responsibleId' = me::text or coalesce(d -> 'assigneeIds', '[]'::jsonb) ? me::text or d ->> 'createdBy' = me::text));
    when 'messages' then
      return public.has_permission('messages.write') and d ->> 'from' = me::text and (owner = me)
        and (d ->> 'status' <> 'issued' or public.has_permission('messages.issue'));
    when 'notifications' then
      return d ->> 'userId' = me::text or (is_new and length(coalesce(d ->> 'title', '')) between 1 and 300);
    when 'expenses' then
      return public.has_permission('finance.manage')
        or (public.has_permission('finance.request') and d ->> 'requestedBy' = me::text and owner = me and d ->> 'status' in ('draft', 'pending'));
    when 'gear' then
      return public.has_permission('gear.manage') or (not is_new and public.has_permission('gear.reserve'));
    when 'skill_requests' then
      return d ->> 'userId' = me::text or public.has_permission('team.manage');
    else
      return c.write_perm is not null and public.has_permission(c.write_perm);
  end case;
end $$;

-- ───────── guards ─────────
create or replace function public.app_docs_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare aid uuid;
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.version := 1; new.created_at := now(); new.updated_at := now();
  else
    -- identity columns can never change; the owner is stamped once
    if new.collection <> old.collection or new.id <> old.id or new.owner_id <> old.owner_id then
      raise exception 'identity columns are immutable' using errcode = '42501';
    end if;
    new.created_at := old.created_at; new.version := old.version + 1; new.updated_at := now();
  end if;
  -- publishing / scheduling content requires a completed approval
  if new.collection = 'content' and new.data ->> 'status' in ('published', 'scheduled') then
    begin aid := (new.data ->> 'approvalId')::uuid; exception when others then aid := null; end;
    if aid is null or not public.approval_is_approved(aid) then
      raise exception 'publishing requires a completed approval' using errcode = '42501';
    end if;
  end if;
  -- paying / approving an expense requires a completed approval and finance.manage
  if new.collection = 'expenses' and new.data ->> 'status' in ('approved', 'paid') then
    begin aid := (new.data ->> 'approvalId')::uuid; exception when others then aid := null; end;
    if aid is null or not public.approval_is_approved(aid) then
      raise exception 'expense requires a completed approval' using errcode = '42501';
    end if;
    if auth.uid() is not null and not public.has_permission('finance.manage') then
      raise exception 'only finance managers may approve or pay' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists app_docs_guard_t on public.app_docs;
create trigger app_docs_guard_t before insert or update on public.app_docs for each row execute function public.app_docs_guard();

-- recipients acknowledge a message without being able to edit it
create or replace function public.doc_ack_message(p_id text, p_attendance text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); d public.app_docs; deliveries jsonb;
begin
  if me is null or not public.is_active_user() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_attendance is not null and p_attendance not in ('confirmed', 'declined') then raise exception 'invalid attendance' using errcode = '22023'; end if;
  select * into d from public.app_docs where collection = 'messages' and id = p_id;
  if not found or not (coalesce(d.data -> 'to', '[]'::jsonb) ? me::text) then raise exception 'not authorized' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(case when x ->> 'userId' = me::text
      then x || jsonb_build_object('ackAt', to_jsonb(now()::text)) || case when p_attendance is null then '{}'::jsonb else jsonb_build_object('attendance', p_attendance) end
      else x end), '[]'::jsonb)
    into deliveries from jsonb_array_elements(coalesce(d.data -> 'deliveries', '[]'::jsonb)) x;
  update public.app_docs set data = jsonb_set(data, '{deliveries}', deliveries) where collection = 'messages' and id = p_id;
  perform public.log_audit('message_ack', 'message', p_id, coalesce(p_attendance, 'ack'));
end $$;

-- ───────── RLS ─────────
alter table public.app_doc_collections enable row level security;
alter table public.app_docs enable row level security;
alter table public.app_docs force row level security;
drop policy if exists collections_read on public.app_doc_collections;
create policy collections_read on public.app_doc_collections for select to authenticated using (public.is_active_user());
drop policy if exists docs_select on public.app_docs;
create policy docs_select on public.app_docs for select to authenticated using (public.doc_can_read(collection, data, owner_id));
drop policy if exists docs_insert on public.app_docs;
create policy docs_insert on public.app_docs for insert to authenticated with check (owner_id = auth.uid() and public.doc_can_write(collection, data, owner_id, true));
drop policy if exists docs_update on public.app_docs;
create policy docs_update on public.app_docs for update to authenticated
  using (public.doc_can_read(collection, data, owner_id) and public.doc_can_write(collection, data, owner_id, false))
  with check (public.doc_can_write(collection, data, owner_id, false));
drop policy if exists docs_delete on public.app_docs;
create policy docs_delete on public.app_docs for delete to authenticated
  using (collection in ('notifications', 'skill_requests', 'templates', 'archive', 'gear', 'plans', 'content', 'kb', 'calendar', 'tasks')
         and public.doc_can_read(collection, data, owner_id) and public.doc_can_write(collection, data, owner_id, false)
         and (collection <> 'content' or data ->> 'status' not in ('published', 'scheduled')));

-- ───────── grants (least privilege) ─────────
revoke all on public.app_docs, public.app_doc_collections from public, anon, authenticated;
grant select on public.app_doc_collections to authenticated;
grant select, insert, update, delete on public.app_docs to authenticated;
revoke all on function public.doc_can_read(text, jsonb, uuid), public.doc_can_write(text, jsonb, uuid, boolean), public.app_docs_guard(), public.doc_ack_message(text, text) from public, anon;
grant execute on function public.doc_can_read(text, jsonb, uuid), public.doc_can_write(text, jsonb, uuid, boolean), public.doc_ack_message(text, text) to authenticated;

drop trigger if exists app_docs_no_truncate on public.app_docs;
create trigger app_docs_no_truncate before truncate on public.app_docs for each statement execute function public.forbid_mutation();

-- ───────── public views (whitelisted columns only; anon may read) ─────────
create or replace view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images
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
