-- 0017: backups kept on the server, and invitation links that open the account with its role.
-- NOT applied to production. Depends on 0001-0016. Rollback: supabase/rollback/20261229000017_down.sql

-- ───────── backups ─────────
/* A copy holds the work documents of the units its author may write. Messages, notifications and skill requests are personal and stay out;
   accounts, roles, approvals and the audit log are never copied or restored. Clients can read the list, never the stored documents directly. */
create table if not exists public.backups (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null,
  kind text not null check (kind in ('manual', 'daily', 'before_restore')),
  note text not null default '' check (length(note) <= 200),
  units text[] not null check (cardinality(units) > 0),
  counts jsonb not null,
  docs jsonb not null
);
alter table public.backups enable row level security;
alter table public.backups force row level security;

create or replace function public.can_use_backup(u text[]) returns boolean
language sql stable security definer set search_path = '' as $$ select not exists (select 1 from unnest(u) x where not public.can_write_unit(x)) $$;
create or replace function public.my_backup_units() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x order by x), '{}') from unnest(array['abu_nomros', 'hawamdiya', 'shared']) x where public.can_write_unit(x)
$$;
drop policy if exists backups_read on public.backups;
create policy backups_read on public.backups for select to authenticated using (public.has_permission('backup.view') and public.can_use_backup(units));

create or replace function public.take_backup(p_kind text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u text[] := public.my_backup_units(); d jsonb; c jsonb; rid uuid;
begin
  if cardinality(u) = 0 then raise exception 'not authorized' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('collection', a.collection, 'id', a.id, 'owner', a.owner_id, 'unit', a.unit, 'data', a.data) order by a.collection, a.id), '[]'::jsonb) into d
    from public.app_docs a where a.unit = any (u) and a.collection not in ('messages', 'notifications', 'skill_requests');
  select coalesce(jsonb_object_agg(s.k, s.n), '{}'::jsonb) into c from (select x ->> 'collection' k, count(*) n from jsonb_array_elements(d) x group by 1) s;
  insert into public.backups (created_by, kind, note, units, counts, docs) values (auth.uid(), p_kind, left(btrim(coalesce(p_note, '')), 200), u, c, d) returning id into rid;
  delete from public.backups b where b.units = u and b.kind = p_kind
    and b.id not in (select k.id from public.backups k where k.units = u and k.kind = p_kind order by k.created_at desc limit 10);
  return rid;
end $$;

create or replace function public.create_backup(p_note text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if not public.has_permission('backup.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  rid := public.take_backup('manual', p_note);
  perform public.log_audit('backup_create', 'backup', rid::text, '');
  return rid;
end $$;

/* Called when someone who manages backups opens the app: one copy a day without anyone having to remember. */
create or replace function public.daily_backup() returns uuid
language plpgsql security definer set search_path = '' as $$
declare u text[] := public.my_backup_units();
begin
  if not public.has_permission('backup.manage') or cardinality(u) = 0 then return null; end if;
  perform pg_advisory_xact_lock(hashtext('daily_backup' || array_to_string(u, ',')));
  if exists (select 1 from public.backups where units = u and kind <> 'before_restore' and created_at > now() - interval '24 hours') then return null; end if;
  if not exists (select 1 from public.app_docs where unit = any (u) and collection not in ('messages', 'notifications', 'skill_requests')) then return null; end if;
  return public.take_backup('daily', '');
end $$;

create or replace function public.backup_file(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.backups;
begin
  if not public.has_permission('backup.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into b from public.backups where id = p_id and public.can_use_backup(units);
  if not found then raise exception 'backup not found' using errcode = '02000'; end if;
  perform public.log_audit('backup_download', 'backup', p_id::text, '');
  return jsonb_build_object('createdAt', b.created_at, 'units', to_jsonb(b.units), 'docs', b.docs);
end $$;

create or replace function public.backup_changes(p_id uuid) returns table (collection text, missing bigint, changed bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission('backup.view') then raise exception 'not authorized' using errcode = '42501'; end if;
  if not exists (select 1 from public.backups b where b.id = p_id and public.can_use_backup(b.units)) then raise exception 'backup not found' using errcode = '02000'; end if;
  return query
    select x.collection, count(*) filter (where d.id is null), count(*) filter (where d.id is not null and d.data is distinct from x.data and x.collection not in ('budget', 'expenses'))
    from public.backups b cross join lateral jsonb_to_recordset(b.docs) as x(collection text, id text, data jsonb)
      left join public.app_docs d on d.collection = x.collection and d.id = x.id
    where b.id = p_id group by x.collection order by x.collection;
end $$;

/* Brings back what is missing and, when asked, the older text of what changed. It deletes nothing, takes a safety copy first, and is not a way around
   approval: whatever needed one returns as a draft, a published item changes only to text that was itself published, and money records never go back. */
create or replace function public.restore_backup(p_id uuid, p_reason text, p_changed boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); u text[] := public.my_backup_units(); b public.backups; r record; nd jsonb; safety uuid;
  claims text := current_setting('request.jwt.claims', true); sub text := current_setting('request.jwt.claim.sub', true);
  live text[] := array['published', 'scheduled']; n_ok int := 0; n_draft int := 0; n_skip int := 0; again boolean;
begin
  if me is null or not public.has_permission('backup.restore') then raise exception 'not authorized' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'a reason of 3-300 characters is required' using errcode = '22023'; end if;
  select * into b from public.backups where id = p_id and public.can_use_backup(units);
  if not found then raise exception 'backup not found' using errcode = '02000'; end if;
  safety := public.take_backup('before_restore', p_reason);
  -- the workflow guards judge a person's single step; here the rules below decide, and the content rules of every guard still apply
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  for r in
    select x.collection, x.id, x.owner, x.data, d.id is null as missing, d.data as cur, d.unit as cur_unit
    from jsonb_to_recordset(b.docs) as x(collection text, id text, owner uuid, unit text, data jsonb)
      left join public.app_docs d on d.collection = x.collection and d.id = x.id
    where x.unit = any (u) and (d.id is null or (p_changed and d.data is distinct from x.data and x.collection not in ('budget', 'expenses')))
  loop
    nd := r.data; again := false;
    if not r.missing then
      if not (r.cur_unit = any (u)) then n_skip := n_skip + 1; continue; end if;
      if r.cur ? 'unit' then nd := nd || jsonb_build_object('unit', r.cur -> 'unit'); end if;
    end if;
    if r.collection = 'content' then
      if r.cur ->> 'status' = any (live) and not (r.data ->> 'status' = any (live)) then n_skip := n_skip + 1; continue; end if;
      if not coalesce(r.cur ->> 'status' = any (live), false) then
        again := r.data ->> 'status' <> 'draft'; nd := (nd - array['approvalId', 'scheduledAt', 'publishedAt', 'pinned', 'breaking']) || '{"status":"draft"}';
      end if;
    elsif r.collection = 'banners' then
      if r.cur ->> 'status' = 'approved' and r.data ->> 'status' <> 'approved' then n_skip := n_skip + 1; continue; end if;
      if r.cur ->> 'status' is distinct from 'approved' then again := r.data ->> 'status' <> 'draft'; nd := (nd - array['approvedBy', 'submittedBy']) || '{"status":"draft"}'; end if;
    elsif r.collection in ('plans', 'kb') then
      again := r.data ->> 'status' <> 'draft'; nd := (nd - 'approvalId') || '{"status":"draft"}';
    elsif r.collection = 'calendar' and r.data ->> 'requiresApproval' = 'true' then
      again := true; nd := (nd - 'approvalId') || '{"status":"planned"}';
    elsif r.collection = 'podcast' then
      nd := nd - array['approvalIds', 'releaseUrl'] || jsonb_build_object('approvalIds', coalesce(r.cur -> 'approvalIds', '{}'::jsonb));
      if r.cur ? 'stages' then nd := nd || jsonb_build_object('stages', r.cur -> 'stages'); end if;
      if r.cur ? 'releaseUrl' then nd := nd || jsonb_build_object('releaseUrl', r.cur -> 'releaseUrl'); end if;
    end if;
    begin
      if r.missing then insert into public.app_docs (collection, id, data, owner_id) values (r.collection, r.id, nd, r.owner);
      else update public.app_docs set data = nd where collection = r.collection and id = r.id; end if;
      n_ok := n_ok + 1; if again then n_draft := n_draft + 1; end if;
    exception when others then n_skip := n_skip + 1;
    end;
  end loop;
  perform set_config('request.jwt.claims', coalesce(claims, ''), true); perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform public.log_audit('backup_restore', 'backup', p_id::text, n_ok || ' restored, ' || n_skip || ' skipped: ' || btrim(p_reason));
  return jsonb_build_object('restored', n_ok, 'drafts', n_draft, 'skipped', n_skip, 'safety', safety);
end $$;

-- ───────── invitation links ─────────
/* direct: the inviter approved the role in advance, so accepting opens the account. Never for a role that manages accounts. */
alter table public.invitations add column if not exists direct boolean not null default false;

create or replace function public.invite_member(p_email text, p_roles text[], p_unit text, p_days int default 7) returns uuid
language plpgsql security definer set search_path = '' as $$
declare rid uuid;
begin
  if coalesce(array_length(p_roles, 1), 0) = 0 then raise exception 'choose at least one role' using errcode = '22023'; end if;
  rid := public.invite_user_to_unit(p_email, p_roles, p_unit, null, p_days);
  update public.invitations i set direct = true where i.id = rid
    and not exists (select 1 from public.role_permissions rp where rp.role_key = any (i.role_keys) and rp.permission in ('accounts.manage', 'roles.grant', 'roles.grant_leadership'));
  return rid;
end $$;

do $$
declare src text; e record;
begin
  for e in select * from (values
    ($q$base_only := inv.role_keys <@ array['trainee', 'member']::text[];$q$, $q$base_only := inv.direct or inv.role_keys <@ array['trainee', 'member']::text[];$q$),
    -- the invitation already says which unit; the applicant is not asked again and the unit's own reviewers see them
    ($q$update public.invitations set status = 'awaiting_review', accepted_by = me where id = p_id;$q$,
     $q$update public.invitations set status = 'awaiting_review', accepted_by = me where id = p_id;
  update public.users set requested_unit = inv.unit where id = me and requested_unit is null;$q$)
  ) as t(was, now) loop
    src := pg_get_functiondef('public.accept_invitation(uuid)'::regprocedure);
    if strpos(src, e.was) = 0 then raise exception '0017: accept_invitation is not the version this migration expects'; end if;
    execute replace(src, e.was, e.now);
  end loop;
end $$;

/* Approving the applicant also closes the invitation they came with. One for another unit is withdrawn, so it cannot add a second unit. */
create or replace function public.approve_account(target uuid, p_unit text, p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(array_length(p_roles, 1), 0) = 0 then raise exception 'choose at least one role' using errcode = '22023'; end if;
  if (select status from public.users where id = target) is distinct from 'pending' then raise exception 'the account is not awaiting review' using errcode = '22023'; end if;
  perform public.admin_set_units(target, array[p_unit]);
  perform public.admin_set_roles(target, p_roles);
  perform public.admin_set_status(target, 'active');
  update public.invitations set status = case when unit = p_unit then 'accepted' else 'revoked' end, resolved_by = auth.uid(), resolved_at = now()
    where accepted_by = target and status = 'awaiting_review' and public.in_unit(unit);
end $$;

-- ───────── grants ─────────
revoke all on public.backups from public, anon, authenticated;
grant select (id, created_at, created_by, kind, note, units, counts) on public.backups to authenticated;
revoke all on function public.can_use_backup(text[]), public.my_backup_units(), public.take_backup(text, text), public.create_backup(text), public.daily_backup(), public.backup_file(uuid),
  public.backup_changes(uuid), public.restore_backup(uuid, text, boolean), public.invite_member(text, text[], text, int) from public, anon, authenticated;
grant execute on function public.can_use_backup(text[]), public.create_backup(text), public.daily_backup(), public.backup_file(uuid),
  public.backup_changes(uuid), public.restore_backup(uuid, text, boolean), public.invite_member(text, text[], text, int) to authenticated;
