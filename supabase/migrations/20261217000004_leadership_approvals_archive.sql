-- 0004 — Approvals, leadership decisions (immutable), archive metadata, financial/approval linkage.
-- NOT applied to production. Depends on 0001–0003.

-- ───────── approvals ─────────
create table if not exists public.approval_policies (
  kind text primary key check (kind in ('plan','event','meeting','episode','expense','gear_purchase','publish','report','task')),
  stages jsonb not null check (jsonb_typeof(stages) = 'array' and jsonb_array_length(stages) > 0)
);
create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null references public.approval_policies(kind),
  title text not null check (length(title) between 1 and 300),
  subject_type text not null,
  subject_id text not null,
  requested_by uuid not null references public.users(id),
  version int not null default 1,
  stages jsonb not null,                    -- snapshot of the policy at request time
  withdrawn boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists approval_one_open_per_subject on public.approval_requests (kind, subject_type, subject_id) where not withdrawn;
create table if not exists public.approval_decisions (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.approval_requests(id) on delete restrict,
  version int not null,
  stage int not null,
  decided_by uuid not null references public.users(id),
  decision text not null check (decision in ('approve','reject','request_changes')),
  comment text not null default '' check (length(comment) <= 2000),
  decided_at timestamptz not null default now()
);
create table if not exists public.approval_comments (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.approval_requests(id) on delete cascade,
  author uuid not null references public.users(id),
  body text not null check (length(body) between 1 and 2000),
  at timestamptz not null default now()
);

-- decisions are immutable for everyone
drop trigger if exists decisions_immutable on public.approval_decisions;
create trigger decisions_immutable before update or delete on public.approval_decisions for each row execute function public.forbid_mutation();
drop trigger if exists decisions_no_truncate on public.approval_decisions;
create trigger decisions_no_truncate before truncate on public.approval_decisions for each statement execute function public.forbid_mutation();

-- status derived from the decisions of the CURRENT version only (mirrors app/src/core/approvals.ts)
create or replace function public.approval_stage_state(req uuid, i int) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r public.approval_requests; st jsonb; n_app int; need int; j int;
begin
  select * into r from public.approval_requests where id = req;
  if not found then return 'waiting'; end if;
  st := r.stages -> i;
  if exists (select 1 from public.approval_decisions d where d.request_id = req and d.version = r.version and d.stage = i and d.decision = 'reject') then return 'rejected'; end if;
  if exists (select 1 from public.approval_decisions d where d.request_id = req and d.version = r.version and d.stage = i and d.decision = 'request_changes') then return 'changes_requested'; end if;
  select count(*) into n_app from public.approval_decisions d where d.request_id = req and d.version = r.version and d.stage = i and d.decision = 'approve';
  need := case when st ->> 'quorum' = 'all' then jsonb_array_length(st -> 'roles') else 1 end;
  if n_app >= need then return 'approved'; end if;
  for j in 0 .. i - 1 loop
    if public.approval_stage_state(req, j) <> 'approved' then return 'blocked'; end if;
  end loop;
  return 'waiting';
end $$;

create or replace function public.approval_status(req uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r public.approval_requests; i int; s text; all_ok boolean := true;
begin
  select * into r from public.approval_requests where id = req;
  if not found then return null; end if;
  if r.withdrawn then return 'withdrawn'; end if;
  for i in 0 .. jsonb_array_length(r.stages) - 1 loop
    s := public.approval_stage_state(req, i);
    if s = 'rejected' then return 'rejected'; end if;
    if s = 'changes_requested' then return 'changes_requested'; end if;
    if s <> 'approved' then all_ok := false; end if;
  end loop;
  return case when all_ok then 'approved' else 'pending' end;
end $$;

create or replace function public.approval_is_approved(req uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(public.approval_status(req) = 'approved', false) $$;

create or replace function public.request_approval(p_kind text, p_title text, p_subject_type text, p_subject_id text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); pol jsonb; rid uuid;
begin
  if me is null or not public.has_permission('approvals.request') then raise exception 'not authorized' using errcode = '42501'; end if;
  select stages into pol from public.approval_policies where kind = p_kind;
  if pol is null then raise exception 'unknown approval kind' using errcode = '22023'; end if;
  insert into public.approval_requests (kind, title, subject_type, subject_id, requested_by, stages) values (p_kind, p_title, p_subject_type, p_subject_id, me, pol) returning id into rid;
  perform public.log_audit('approval_request', 'approval', rid::text, p_kind);
  return rid;
end $$;

create or replace function public.decide_approval(p_request uuid, p_decision text, p_comment text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.approval_requests; i int := null; s text; roles_json jsonb; ok boolean := false; k int;
begin
  if me is null or not public.is_active_user() then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into r from public.approval_requests where id = p_request for update;
  if not found then raise exception 'unknown request' using errcode = '02000'; end if;
  if public.approval_status(p_request) <> 'pending' then raise exception 'request is not pending' using errcode = '42501'; end if;
  if r.requested_by = me then raise exception 'cannot decide your own request' using errcode = '42501'; end if;
  if p_decision not in ('approve','reject','request_changes') then raise exception 'invalid decision' using errcode = '22023'; end if;
  if p_decision <> 'approve' and length(trim(coalesce(p_comment, ''))) = 0 then raise exception 'comment required' using errcode = '22023'; end if;
  for k in 0 .. jsonb_array_length(r.stages) - 1 loop
    if public.approval_stage_state(p_request, k) <> 'approved' then i := k; exit; end if;
  end loop;
  if i is null then raise exception 'no active stage' using errcode = '42501'; end if;
  roles_json := r.stages -> i -> 'roles';
  select exists (select 1 from public.user_roles ur where ur.user_id = me and roles_json ? ur.role_key) into ok;
  if not ok then raise exception 'not an approver of this stage' using errcode = '42501'; end if;
  if exists (select 1 from public.approval_decisions d where d.request_id = p_request and d.version = r.version and d.stage = i and d.decided_by = me) then
    raise exception 'already acted on this stage' using errcode = '42501';
  end if;
  insert into public.approval_decisions (request_id, version, stage, decided_by, decision, comment) values (p_request, r.version, i, me, p_decision, coalesce(trim(p_comment), ''));
  perform public.log_audit('approval_' || p_decision, 'approval', p_request::text, '');
end $$;

create or replace function public.resubmit_approval(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.approval_requests;
begin
  select * into r from public.approval_requests where id = p_request for update;
  if not found or (r.requested_by <> me and not public.has_permission('approvals.request')) then raise exception 'not authorized' using errcode = '42501'; end if;
  if public.approval_status(p_request) <> 'changes_requested' then raise exception 'only after changes were requested' using errcode = '42501'; end if;
  update public.approval_requests set version = version + 1 where id = p_request;
  perform public.log_audit('approval_resubmit', 'approval', p_request::text, '');
end $$;

-- a material change to an approved subject voids the approval (new version → needs fresh decisions)
create or replace function public.void_approval_on_change(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.approval_requests;
begin
  select * into r from public.approval_requests where id = p_request for update;
  if not found or (r.requested_by <> auth.uid() and not public.has_permission('approvals.request')) then raise exception 'not authorized' using errcode = '42501'; end if;
  if public.approval_status(p_request) = 'approved' then
    update public.approval_requests set version = version + 1 where id = p_request;
    perform public.log_audit('approval_voided', 'approval', p_request::text, left(coalesce(p_reason, ''), 200));
  end if;
end $$;

alter table public.approval_policies enable row level security;
alter table public.approval_requests enable row level security;
alter table public.approval_decisions enable row level security;
alter table public.approval_comments enable row level security;
alter table public.approval_policies force row level security;
alter table public.approval_requests force row level security;
alter table public.approval_decisions force row level security;
alter table public.approval_comments force row level security;

create policy policies_read on public.approval_policies for select to authenticated using (public.is_active_user());
create or replace function public.can_see_approval(req uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.approval_requests r where r.id = req and (
    r.requested_by = auth.uid() or public.has_permission('approvals.view_all')
    or exists (select 1 from jsonb_array_elements(r.stages) st, public.user_roles ur where ur.user_id = auth.uid() and (st -> 'roles') ? ur.role_key)))
$$;
create policy requests_read on public.approval_requests for select to authenticated using (public.can_see_approval(id));
create policy decisions_read on public.approval_decisions for select to authenticated using (public.can_see_approval(request_id));
create policy comments_read on public.approval_comments for select to authenticated using (public.can_see_approval(request_id));
create policy comments_insert on public.approval_comments for insert to authenticated with check (author = auth.uid() and public.can_see_approval(request_id));
grant select on public.approval_policies, public.approval_requests, public.approval_decisions, public.approval_comments to authenticated;
grant insert (request_id, body, author) on public.approval_comments to authenticated;
grant execute on function public.request_approval(text, text, text, text), public.decide_approval(uuid, text, text), public.resubmit_approval(uuid),
  public.void_approval_on_change(uuid, text), public.approval_status(uuid), public.approval_is_approved(uuid), public.can_see_approval(uuid) to authenticated;

-- ───────── leadership decisions & directives: immutable ─────────
create table if not exists public.leadership_decisions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('decision','directive')),
  title text not null check (length(title) between 1 and 300),
  body text not null check (length(body) between 1 and 8000),
  issued_by uuid not null references public.users(id) default auth.uid(),
  issued_at timestamptz not null default now(),
  supersedes uuid references public.leadership_decisions(id)
);
create table if not exists public.decision_followups (
  decision_id uuid primary key references public.leadership_decisions(id),
  status text not null default 'open' check (status in ('open','in_progress','implemented')),
  updated_by uuid references public.users(id),
  updated_at timestamptz not null default now()
);
drop trigger if exists leadership_immutable on public.leadership_decisions;
create trigger leadership_immutable before update or delete on public.leadership_decisions for each row execute function public.forbid_mutation();
drop trigger if exists leadership_no_truncate on public.leadership_decisions;
create trigger leadership_no_truncate before truncate on public.leadership_decisions for each statement execute function public.forbid_mutation();
alter table public.leadership_decisions enable row level security;
alter table public.decision_followups enable row level security;
alter table public.leadership_decisions force row level security;
alter table public.decision_followups force row level security;
create policy decisions_select on public.leadership_decisions for select to authenticated using (public.has_permission('decisions.view'));
create policy decisions_issue on public.leadership_decisions for insert to authenticated with check (public.has_permission('decisions.issue') and issued_by = auth.uid());
create policy followups_select on public.decision_followups for select to authenticated using (public.has_permission('decisions.view'));
create policy followups_insert on public.decision_followups for insert to authenticated with check (public.has_permission('decisions.issue') or public.has_permission('tasks.review'));
create policy followups_update on public.decision_followups for update to authenticated using (public.has_permission('decisions.issue') or public.has_permission('tasks.review')) with check (public.has_permission('decisions.issue') or public.has_permission('tasks.review'));
grant select, insert (kind, title, body, issued_by, supersedes) on public.leadership_decisions to authenticated;
grant select, insert (decision_id, status, updated_by), update (status, updated_by, updated_at) on public.decision_followups to authenticated;

-- ───────── archive metadata (files themselves live in Supabase Storage, never in GitHub) ─────────
create table if not exists public.archive_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 180 and name !~ '[\\/]' and name not like '%..%' and name !~* '\.(exe|bat|cmd|sh|js|mjs|html?|svg|php|jar|msi|dll|scr|ps1|vbs)$'),
  kind text not null,
  folder text not null,
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  mime text not null check (mime in ('image/jpeg','image/png','image/webp','video/mp4','audio/mpeg','audio/mp4','application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 50 * 1024 * 1024),
  storage_path text,
  added_by uuid not null references public.users(id) default auth.uid(),
  added_at timestamptz not null default now(),
  trashed boolean not null default false,
  trashed_at timestamptz
);
alter table public.archive_items enable row level security;
alter table public.archive_items force row level security;
create policy archive_read on public.archive_items for select to authenticated using (public.has_permission('archive.view') and (not trashed or public.has_permission('archive.delete')));
create policy archive_insert on public.archive_items for insert to authenticated with check (public.has_permission('archive.write') and added_by = auth.uid() and not trashed);
create policy archive_update on public.archive_items for update to authenticated using (public.has_permission('archive.delete')) with check (public.has_permission('archive.delete'));
grant select on public.archive_items to authenticated;
grant insert (name, kind, folder, tags, mime, size_bytes, storage_path, added_by) on public.archive_items to authenticated;
grant update (trashed, trashed_at) on public.archive_items to authenticated;
-- no DELETE: the recycle bin is a flag; permanent deletion is an owner-side operation

-- Storage bucket policies are Supabase-specific; applied only where the storage schema exists.
do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media-archive', 'media-archive', false, 52428800,
      array['image/jpeg','image/png','image/webp','video/mp4','audio/mpeg','audio/mp4','application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists archive_objects_read on storage.objects';
    execute 'drop policy if exists archive_objects_write on storage.objects';
    execute $p$create policy archive_objects_read on storage.objects for select to authenticated using (bucket_id = 'media-archive' and public.has_permission('archive.view'))$p$;
    execute $p$create policy archive_objects_write on storage.objects for insert to authenticated with check (bucket_id = 'media-archive' and public.has_permission('archive.write'))$p$;
  end if;
end $$;

-- ───────── linkage: money and publication need a COMPLETE approval ─────────
create or replace function public.expenses_require_approval() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('approved', 'paid') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    if not exists (select 1 from public.approval_requests r where r.kind = 'expense' and r.subject_type = 'expense' and r.subject_id = new.id::text and public.approval_is_approved(r.id)) then
      raise exception 'expense % needs a completed approval before status %', new.id, new.status using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists expenses_approval_guard on public.expenses;
create trigger expenses_approval_guard before insert or update on public.expenses for each row execute function public.expenses_require_approval();

create or replace function public.publish_episode(p_episode bigint, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.has_permission('content.publish') then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_url !~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be|facebook\.com|fb\.watch|drive\.google\.com)/' then raise exception 'unsupported link' using errcode = '22023'; end if;
  if not exists (select 1 from public.approval_requests r where r.kind = 'publish' and r.subject_type = 'episode' and r.subject_id = p_episode::text and public.approval_is_approved(r.id)) then
    raise exception 'publication needs a completed approval' using errcode = '42501';
  end if;
  update public.episodes set is_public = true, release_url = p_url, approved_by = me where id = p_episode;
  perform public.log_audit('episode_publish', 'episode', p_episode::text, '');
end $$;
grant execute on function public.publish_episode(bigint, text) to authenticated;
