-- 0008 — Public-site configuration and banners for Stable (sections, counters, banner workflow).
-- NOT applied to production. Depends on 0006 and 0007. Mirrors app/src/core/site.ts and actions.site.*.
--
--  * collection `site` (single document id 'config'): section order/visibility, counter visibility, autoplay. Written by site.manage.
--  * collection `banners`: one document per banner. Workflow draft -> in_review -> approved, enforced HERE:
--      - a banner is created as a draft; only the submitter field of the caller can be set when submitting;
--      - approval needs content.approve, can never be done by the person who submitted it, and stamps approvedBy = caller;
--      - any change to the banner's content forces it back to draft (an approved banner cannot be silently edited);
--      - an approver who lacks site.manage can only move in_review -> approved/draft, never touch content, order or `active`.
--  * the public reads only the whitelisted views public_site_banners / public_site_config (no authors, approvers or revisions).
--  * counters that need a collector are NOT stored or exposed: only visibility flags live here.

insert into public.app_doc_collections (collection, read_perm, write_perm, note) values
  ('site',    null, 'site.manage', 'row rule: site.manage or content.approve read; single document id=config'),
  ('banners', null, null,          'row rule: site.manage edits; content.approve may only approve/return; see app_docs_site_guard')
on conflict (collection) do nothing;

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
    when 'site', 'banners' then
      return public.has_permission('site.manage') or public.has_permission('content.approve');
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
    when 'site' then
      return public.has_permission('site.manage');
    when 'banners' then
      return public.has_permission('site.manage') or public.has_permission('content.approve');  -- transitions are policed by app_docs_site_guard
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

create or replace function public.app_docs_site_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  nd jsonb := new.data; od jsonb;
  old_s text; new_s text; changed boolean;
  strip text[] := array['status', 'approvedBy', 'submittedBy', 'active', 'revisions'];
  sec jsonb;
begin
  if new.collection not in ('site', 'banners') then return new; end if;

  if new.collection = 'site' then
    if new.id <> 'config' then raise exception 'the site document id must be config' using errcode = '22023'; end if;
    if jsonb_typeof(nd -> 'sections') <> 'array' or jsonb_array_length(nd -> 'sections') > 12
       or jsonb_typeof(nd -> 'counters') <> 'array' or jsonb_array_length(nd -> 'counters') > 12
       or jsonb_typeof(nd -> 'autoplay') <> 'boolean' then
      raise exception 'invalid site configuration' using errcode = '22023';
    end if;
    for sec in select * from jsonb_array_elements(nd -> 'sections') loop
      if sec ->> 'id' not in ('hero', 'banners', 'quick', 'news', 'podcast', 'events', 'gallery', 'videos', 'counters', 'links') or jsonb_typeof(sec -> 'visible') <> 'boolean' then
        raise exception 'invalid site section' using errcode = '22023';
      end if;
    end loop;
    return new;
  end if;

  -- banners: content rules (apply to everyone, service role included)
  new_s := nd ->> 'status';
  if new_s not in ('draft', 'in_review', 'approved') then raise exception 'invalid banner status' using errcode = '22023'; end if;
  if nd ->> 'kind' not in ('image', 'video', 'text', 'ticker') then raise exception 'invalid banner kind' using errcode = '22023'; end if;
  if length(btrim(coalesce(nd ->> 'title', ''))) not between 1 and 120 or length(coalesce(nd ->> 'text', '')) > 280 then raise exception 'invalid banner text length' using errcode = '22023'; end if;
  if (coalesce(nd ->> 'title', '') || ' ' || coalesce(nd ->> 'text', '')) ~* '(<[a-z!/]|javascript:|data:text/html)' then raise exception 'banner text may not contain markup or script links' using errcode = '22023'; end if;
  if nd ->> 'durationMs' !~ '^[0-9]{1,6}$' or (nd ->> 'durationMs')::int not between 2000 and 30000 then raise exception 'banner duration must be 2-30 seconds' using errcode = '22023'; end if;
  if coalesce(nd ->> 'showOn', 'all') not in ('all', 'mobile', 'desktop') or coalesce(nd ->> 'transition', 'fade') not in ('fade', 'slide') then raise exception 'invalid banner display options' using errcode = '22023'; end if;
  -- images: bundled brand/icon assets or this project's public Storage bucket only (no arbitrary third-party hosts: they would leak visitor IPs)
  if nullif(nd ->> 'image', '') is not null
     and nd ->> 'image' !~ '^(brand|icons)/(?!.*\.\.)[A-Za-z0-9._/-]{1,120}\.(jpg|jpeg|png|webp|svg)$'
     and nd ->> 'image' !~ '^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/[A-Za-z0-9._/-]{1,200}\.(jpg|jpeg|png|webp)$' then
    raise exception 'banner image path is not allowed' using errcode = '22023';
  end if;
  if nullif(nd -> 'media' ->> 'embedUrl', '') is not null
     and nd -> 'media' ->> 'embedUrl' !~ '^https://(www\.youtube-nocookie\.com/embed/|www\.facebook\.com/plugins/|drive\.google\.com/file/)[A-Za-z0-9._~:/?#@!$&()*+,;=%-]{1,255}$' then
    raise exception 'banner embed must use an official embed host' using errcode = '22023';
  end if;
  if nullif(nd -> 'media' ->> 'url', '') is not null and nd -> 'media' ->> 'url' !~ '^https://[A-Za-z0-9._~:/?#@!$&()*+,;=%-]{1,255}$' then
    raise exception 'banner source link must be https without markup' using errcode = '22023';
  end if;
  if nd ? 'link' and nd -> 'link' <> 'null'::jsonb
     and (coalesce(nd -> 'link' ->> 'type', '') not in ('news', 'event', 'episode') or coalesce(nd -> 'link' ->> 'id', '') !~ '^[A-Za-z0-9_.:-]{1,80}$') then
    raise exception 'invalid banner link' using errcode = '22023';
  end if;
  if (nullif(nd ->> 'startAt', '') is not null and nd ->> 'startAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.+Zz-]{5,40}$')
     or (nullif(nd ->> 'endAt', '') is not null and nd ->> 'endAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.+Zz-]{5,40}$') then
    raise exception 'invalid banner schedule format' using errcode = '22023';
  end if;
  if nd ->> 'kind' = 'video' and nullif(nd -> 'media' ->> 'embedUrl', '') is null then raise exception 'a video banner needs an official embed' using errcode = '22023'; end if;
  if nullif(nd ->> 'startAt', '') is not null and nullif(nd ->> 'endAt', '') is not null and (nd ->> 'endAt')::timestamptz <= (nd ->> 'startAt')::timestamptz then
    raise exception 'banner end must be after its start' using errcode = '22023';
  end if;

  if me is null then return new; end if;   -- service role / migrations

  if tg_op = 'INSERT' then
    if new_s <> 'draft' or nullif(nd ->> 'approvedBy', '') is not null then raise exception 'a new banner must be a draft' using errcode = '42501'; end if;
    if not public.has_permission('site.manage') then raise exception 'site.manage is required' using errcode = '42501'; end if;
    return new;
  end if;

  od := old.data; old_s := od ->> 'status';
  changed := (nd - strip) is distinct from (od - strip);

  if new_s <> 'approved' and nullif(nd ->> 'approvedBy', '') is not null then raise exception 'approvedBy only on approved banners' using errcode = '42501'; end if;

  if new_s = old_s then
    if not public.has_permission('site.manage') then raise exception 'site.manage is required' using errcode = '42501'; end if;
    if new_s <> 'draft' and (changed or (nd ->> 'approvedBy') is distinct from (od ->> 'approvedBy') or (nd ->> 'submittedBy') is distinct from (od ->> 'submittedBy')) then
      raise exception 'editing a banner returns it to draft first' using errcode = '42501';
    end if;
    return new;
  end if;

  if changed and new_s <> 'draft' then raise exception 'editing a banner returns it to draft' using errcode = '42501'; end if;

  if old_s = 'draft' and new_s = 'in_review' then
    if not public.has_permission('site.manage') then raise exception 'site.manage is required' using errcode = '42501'; end if;
    if (nd ->> 'submittedBy') is distinct from me::text then raise exception 'submittedBy must be the caller' using errcode = '42501'; end if;
  elsif old_s = 'in_review' and new_s = 'approved' then
    if not public.has_permission('content.approve') then raise exception 'content.approve is required' using errcode = '42501'; end if;
    if (od ->> 'submittedBy') = me::text then raise exception 'you cannot approve a banner you submitted' using errcode = '42501'; end if;
    if (nd ->> 'approvedBy') is distinct from me::text or (nd ->> 'submittedBy') is distinct from (od ->> 'submittedBy') then raise exception 'approvedBy must be the caller' using errcode = '42501'; end if;
  elsif old_s = 'in_review' and new_s = 'draft' then
    if changed then
      if not public.has_permission('site.manage') then raise exception 'site.manage is required' using errcode = '42501'; end if;
    else
      if not public.has_permission('content.approve') or (od ->> 'submittedBy') = me::text then raise exception 'only an independent approver may return a banner' using errcode = '42501'; end if;
    end if;
  elsif old_s = 'approved' and new_s = 'draft' then
    if changed then
      if not public.has_permission('site.manage') then raise exception 'site.manage is required to edit a banner' using errcode = '42501'; end if;
    elsif not (public.has_permission('site.manage') or public.has_permission('content.approve')) then
      raise exception 'not authorised' using errcode = '42501';
    end if;
  else
    raise exception 'banner transition % -> % is not allowed', old_s, new_s using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists app_docs_site_t on public.app_docs;
-- fires between app_docs_guard_t and app_docs_state_t (alphabetical order)
create trigger app_docs_site_t before insert or update on public.app_docs for each row execute function public.app_docs_site_guard();

-- deleting banners: site.manage only (the generic delete policy does not list this collection)
drop policy if exists docs_delete_banners on public.app_docs;
create policy docs_delete_banners on public.app_docs for delete to authenticated
  using (collection = 'banners' and public.has_permission('site.manage'));

revoke all on function public.app_docs_site_guard() from public, anon, authenticated;

-- ───────── public views: whitelisted columns only ─────────
create or replace view public.public_site_banners with (security_invoker = false) as
  select d.id, d.data ->> 'kind' as kind, d.data ->> 'title' as title, d.data ->> 'text' as text, d.data ->> 'image' as image,
         d.data -> 'media' ->> 'embedUrl' as embed_url, d.data -> 'media' ->> 'url' as source_url,
         d.data -> 'link' ->> 'type' as link_type, d.data -> 'link' ->> 'id' as link_id,
         (d.data ->> 'durationMs')::int as duration_ms, coalesce(d.data ->> 'transition', 'fade') as transition, coalesce(d.data ->> 'showOn', 'all') as show_on,
         d.created_at as created_at
  from public.app_docs d
  where d.collection = 'banners' and d.data ->> 'status' = 'approved' and coalesce(d.data ->> 'active', 'true') = 'true'
    and (nullif(d.data ->> 'startAt', '') is null or (d.data ->> 'startAt')::timestamptz <= now())
    and (nullif(d.data ->> 'endAt', '') is null or (d.data ->> 'endAt')::timestamptz > now());
create or replace view public.public_site_config with (security_invoker = false) as
  select (select coalesce(jsonb_agg(s ->> 'id' order by ord), '[]'::jsonb) from jsonb_array_elements(d.data -> 'sections') with ordinality as t(s, ord) where s ->> 'visible' = 'true') as sections,
         (select coalesce(jsonb_agg(c ->> 'key'), '[]'::jsonb) from jsonb_array_elements(d.data -> 'counters') c where c ->> 'visible' = 'true') as counters,
         (d.data ->> 'autoplay')::boolean as autoplay
  from public.app_docs d where d.collection = 'site' and d.id = 'config';
revoke all on public.public_site_banners, public.public_site_config from public;
grant select on public.public_site_banners, public.public_site_config to anon, authenticated;
