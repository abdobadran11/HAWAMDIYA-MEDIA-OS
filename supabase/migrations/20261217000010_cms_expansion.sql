-- 0010 — CMS expansion: field validation, pinned/breaking authority, self-approval, and public view columns.
-- NOT applied to production. Depends on 0006–0009. Rollback: supabase/rollback/20261217000010_down.sql.
--
--  * New content fields (category, tags, cover, pinned, breaking, relatedEventIds) are validated in the database,
--    mirroring app/src/core/content.ts validateContent(): a direct API call cannot store HTML, third-party image hosts,
--    non-official links or oversized values.
--  * pinned / breaking change only with content.publish, only on approved/scheduled/published items, breaking only for
--    news-like types, at most 3 pinned public items, and never on withdrawn or returned content.
--  * Material edits (title, summary, body, media, cover, type) of approved/scheduled/published content must go back to
--    review in the same write (the TypeScript engine does this); the state guard (re-declared from 0007) allows that return.
--  * Nobody approves content they created (owner_id is stamped by the database and immutable) and the approver cannot alter
--    the reviewed text while approving it.
--  * public_content exposes the new public columns only (whitelist).

-- state guard: copy of 0007 with the content changes marked above
create or replace function public.app_docs_state_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  old_s text; new_s text; ok boolean;
  d jsonb := new.data;
  is_assignee boolean; is_reviewer boolean; aid uuid;
begin
  if me is null then return new; end if;                      -- service role / migrations
  if new.collection not in ('tasks', 'content', 'expenses') then return new; end if;
  new_s := d ->> 'status';
  old_s := case when tg_op = 'UPDATE' then old.data ->> 'status' else null end;

  if tg_op = 'INSERT' then
    ok := case new.collection
      when 'tasks' then new_s = 'assigned'
      when 'content' then new_s = 'draft'
      when 'expenses' then new_s in ('draft', 'pending')
    end;
    if not coalesce(ok, false) then raise exception 'new % must start in its initial state', new.collection using errcode = '42501'; end if;
    return new;
  end if;

  if new_s is not distinct from old_s then return new; end if;   -- not a state change

  if new.collection = 'tasks' then
    ok := case old_s
      when 'assigned' then new_s in ('acknowledged', 'cancelled')
      when 'acknowledged' then new_s in ('in_progress', 'cancelled')
      when 'in_progress' then new_s in ('submitted', 'cancelled')
      when 'submitted' then new_s in ('done', 'changes_requested')
      when 'changes_requested' then new_s in ('in_progress', 'cancelled')
      when 'done' then new_s = 'changes_requested'
      else false end;
    if not coalesce(ok, false) then raise exception 'task transition % -> % is not allowed', old_s, new_s using errcode = '42501'; end if;
    is_assignee := (d ->> 'responsibleId') = me::text or coalesce(d -> 'assigneeIds', '[]'::jsonb) ? me::text;
    is_reviewer := not is_assignee and ((d ->> 'createdBy') = me::text or public.has_permission('tasks.review'));
    if new_s in ('acknowledged', 'in_progress', 'submitted') and not is_assignee then raise exception 'only the assignee may do this' using errcode = '42501'; end if;
    if new_s in ('done', 'changes_requested') and not is_reviewer then raise exception 'review belongs to the creator or an authorised reviewer, never the assignee' using errcode = '42501'; end if;
    if new_s = 'cancelled' and not ((d ->> 'createdBy') = me::text or public.has_permission('tasks.assign')) then raise exception 'not authorised to cancel' using errcode = '42501'; end if;
    if new_s in ('acknowledged', 'in_progress') and nullif(d ->> 'requiresApprovalId', '') is not null then
      begin aid := (d ->> 'requiresApprovalId')::uuid; exception when others then aid := null; end;
      if aid is null or not public.approval_is_approved(aid) then raise exception 'work cannot start before the required approval is complete' using errcode = '42501'; end if;
    end if;

  elsif new.collection = 'content' then
    ok := case old_s
      when 'draft' then new_s = 'in_review'
      when 'in_review' then new_s in ('approved', 'draft')
      when 'approved' then new_s in ('scheduled', 'published', 'draft', 'in_review')
      when 'scheduled' then new_s in ('published', 'unpublished', 'approved', 'in_review')
      when 'published' then new_s in ('unpublished', 'in_review')
      when 'unpublished' then new_s in ('draft', 'approved', 'in_review')
      else false end;
    if not coalesce(ok, false) then raise exception 'content transition % -> % is not allowed', old_s, new_s using errcode = '42501'; end if;
    if new_s = 'approved' and not public.has_permission('content.approve') then raise exception 'content.approve required' using errcode = '42501'; end if;
    if new_s = 'approved' and old.owner_id = me then raise exception 'you cannot approve content you created' using errcode = '42501'; end if;
    if new_s = 'approved' and old_s = 'in_review' and (d - 'status' - 'approvalId' - 'updatedAt' - 'revisions' - 'publishedAt' - 'scheduledAt') is distinct from (old.data - 'status' - 'approvalId' - 'updatedAt' - 'revisions' - 'publishedAt' - 'scheduledAt') then
      raise exception 'the approver cannot change the content while approving it' using errcode = '42501';
    end if;
    if new_s in ('scheduled', 'published') and not public.has_permission('content.publish') then raise exception 'content.publish required' using errcode = '42501'; end if;
    if new_s = 'unpublished' and not public.has_permission('content.unpublish') then raise exception 'content.unpublish required' using errcode = '42501'; end if;
    if new_s = 'in_review' and not public.has_permission('content.write') then raise exception 'content.write required' using errcode = '42501'; end if;

  elsif new.collection = 'expenses' then
    ok := case old_s
      when 'draft' then new_s = 'pending'
      when 'pending' then new_s in ('approved', 'rejected', 'draft')
      when 'approved' then new_s = 'paid'
      when 'rejected' then new_s = 'draft'
      else false end;
    if not coalesce(ok, false) then raise exception 'expense transition % -> % is not allowed', old_s, new_s using errcode = '42501'; end if;
    if new_s in ('approved', 'rejected', 'paid') and not public.has_permission('finance.manage') then raise exception 'finance.manage required' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

create or replace function public.app_docs_content_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); d jsonb := new.data; t text; m jsonb; n int;
  new_s text := d ->> 'status'; old_s text := case when tg_op = 'UPDATE' then old.data ->> 'status' else null end;
  new_p boolean := coalesce(d ->> 'pinned', 'false') = 'true'; old_p boolean := tg_op = 'UPDATE' and coalesce(old.data ->> 'pinned', 'false') = 'true';
  new_b boolean := coalesce(d ->> 'breaking', 'false') = 'true'; old_b boolean := tg_op = 'UPDATE' and coalesce(old.data ->> 'breaking', 'false') = 'true';
  txt text;
begin
  if me is null or new.collection <> 'content' then return new; end if;
  t := d ->> 'type';
  if jsonb_typeof(d -> 'title') is distinct from 'string' or length(btrim(d ->> 'title')) not between 3 and 160 then raise exception 'title must be 3-160 characters' using errcode = '22023'; end if;
  if t is null or t not in ('news','article','photo','video','announcement','event','album','press_release','initiative','reel','document') then raise exception 'unknown content type' using errcode = '22023'; end if;
  if coalesce(d ->> 'category', 'general') not in ('general','events','initiatives','podcast','services','national','training') then raise exception 'unknown category' using errcode = '22023'; end if;
  if length(coalesce(d ->> 'summary', '')) > 400 or length(coalesce(d ->> 'body', '')) > 20000 then raise exception 'summary or body too long' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(d -> 'tags', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(d -> 'tags', '[]'::jsonb)) > 8 then raise exception 'tags must be an array of at most 8' using errcode = '22023'; end if;
  for txt in select jsonb_array_elements(coalesce(d -> 'tags', '[]'::jsonb))::text loop
    if txt !~ '^"[^"\\]{2,30}"$' then raise exception 'each tag must be 2-30 characters' using errcode = '22023'; end if;
  end loop;
  if (select count(distinct x) <> count(x) from jsonb_array_elements_text(coalesce(d -> 'tags', '[]'::jsonb)) x) then raise exception 'duplicate tag' using errcode = '22023'; end if;
  if (coalesce(d ->> 'title', '') || ' ' || coalesce(d ->> 'summary', '') || ' ' || coalesce(d ->> 'body', '') || ' ' || coalesce(d ->> 'tags', '')) ~* '<[a-z!/]|javascript:|data:text/html' then
    raise exception 'markup and script links are not allowed in text' using errcode = '22023';
  end if;
  if nullif(d ->> 'cover', '') is not null
     and d ->> 'cover' !~ '^(brand|icons)/[A-Za-z0-9._/-]{1,120}\.(jpg|jpeg|png|webp|svg)$' and d ->> 'cover' !~ '^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/[A-Za-z0-9._/-]{1,200}\.(jpg|jpeg|png|webp)$'
     or d ->> 'cover' ~ '\.\.' then
    raise exception 'cover image source is not allowed' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(d -> 'media', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(d -> 'media', '[]'::jsonb)) > 10 then raise exception 'media must be an array of at most 10 links' using errcode = '22023'; end if;
  for m in select jsonb_array_elements(coalesce(d -> 'media', '[]'::jsonb)) loop
    if jsonb_typeof(m) <> 'object' or length(coalesce(m ->> 'url', '')) > 2048 or coalesce(m ->> 'url', '') ~ '[^A-Za-z0-9._~:/?#@!$&()*+,;=%-]' then
      raise exception 'media link must be an https link on an allowed host' using errcode = '22023';
    end if;
    if coalesce(m ->> 'kind', '') not in ('facebook_video','facebook_reel','facebook_post','facebook_page','youtube_video','youtube_short','google_drive_file','google_drive_folder','google_doc','google_sheet','google_slides','external_link') then
      raise exception 'unknown media link kind' using errcode = '22023';
    end if;
    -- Platform links must be on the platform's own host. An external link may be any public https host: a named site (no IP, no port, no credentials, no home-network or reserved suffix), and it is never embedded.
    if not (
         coalesce(m ->> 'url', '') ~ '^https://(www\.|m\.|web\.)?(facebook\.com|fb\.com|youtube\.com|drive\.google\.com|docs\.google\.com)/.'
         or coalesce(m ->> 'url', '') ~ '^https://(fb\.watch|youtu\.be)/.'
         or (m ->> 'kind' = 'external_link'
             and coalesce(m ->> 'url', '') ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(/|$)'
             and coalesce(m ->> 'url', '') !~ '^https://[^/?#]*\.(local|localhost|internal|lan|home|corp|test|invalid|example|intranet|private)(/|$|\?)')
       ) then
      raise exception 'media link must be an https link on an allowed host' using errcode = '22023';
    end if;
    if m ->> 'kind' = 'external_link' and (nullif(m ->> 'embedUrl', '') is not null or coalesce(m ->> 'externalType', 'other') not in ('image','video','document','other')) then
      raise exception 'an external link is never embedded' using errcode = '22023';
    end if;
    if nullif(m ->> 'embedUrl', '') is not null
       and (length(m ->> 'embedUrl') > 2048 or m ->> 'embedUrl' ~ '[^A-Za-z0-9._~:/?#@!$&()*+,;=%-]'
            or m ->> 'embedUrl' !~ '^https://(www\.youtube-nocookie\.com/embed/|www\.facebook\.com/plugins/|drive\.google\.com/(file/d/|embeddedfolderview\?id=)|docs\.google\.com/(document|spreadsheets|presentation)/d/).') then
      raise exception 'embed must use an official embed host' using errcode = '22023';
    end if;
  end loop;
  if t in ('video', 'reel') and not exists (select 1 from jsonb_array_elements(coalesce(d -> 'media', '[]'::jsonb)) x where (x ->> 'kind' ~ 'video|reel|short|google_drive_file' or (x ->> 'kind' = 'external_link' and x ->> 'externalType' = 'video'))) and new_s <> 'draft' then
    raise exception 'video content needs a video link' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(d -> 'relatedEventIds', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(d -> 'relatedEventIds', '[]'::jsonb)) > 10 then raise exception 'too many related events' using errcode = '22023'; end if;

  -- emphasis flags
  if (new_p is distinct from old_p or new_b is distinct from old_b) and not public.has_permission('content.publish') then raise exception 'content.publish required to pin or mark breaking' using errcode = '42501'; end if;
  if (new_p or new_b) and new_s not in ('approved', 'scheduled', 'published') then raise exception 'only approved or published content can be pinned or breaking' using errcode = '42501'; end if;
  if new_b and t not in ('news', 'announcement', 'press_release') then raise exception 'breaking is for news-like content only' using errcode = '22023'; end if;
  if new_p and not old_p then
    select count(*) into n from public.app_docs x where x.collection = 'content' and x.data ->> 'pinned' = 'true' and x.data ->> 'status' in ('published', 'scheduled') and not (x.collection = new.collection and x.id = new.id);
    if n >= 3 then raise exception 'at most 3 pinned items' using errcode = '22023'; end if;
  end if;

  -- a material edit of live content must return it to review in the same write
  if tg_op = 'UPDATE' and old_s = new_s and old_s in ('approved', 'scheduled', 'published')
     and (jsonb_build_array(d -> 'title', d -> 'summary', d -> 'body', d -> 'media', d -> 'cover', d -> 'type'))
         is distinct from (jsonb_build_array(old.data -> 'title', old.data -> 'summary', old.data -> 'body', old.data -> 'media', old.data -> 'cover', old.data -> 'type')) then
    raise exception 'material changes to approved content must return it to review' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists app_docs_content_guard_t on public.app_docs;
create trigger app_docs_content_guard_t before insert or update on public.app_docs for each row execute function public.app_docs_content_guard();
revoke all on function public.app_docs_content_guard() from public, anon, authenticated;

-- public view: whitelisted columns only
create or replace view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images,
         coalesce(d.data ->> 'category', 'general') as category, coalesce(d.data -> 'tags', '[]'::jsonb) as tags, d.data ->> 'cover' as cover,
         coalesce(d.data ->> 'pinned', 'false') = 'true' as pinned, coalesce(d.data ->> 'breaking', 'false') = 'true' as breaking
  from public.app_docs d
  where d.collection = 'content'
    and (d.data ->> 'status' = 'published' or (d.data ->> 'status' = 'scheduled' and (d.data ->> 'scheduledAt')::timestamptz <= now()));
revoke all on public.public_content from public;
grant select on public.public_content to anon, authenticated;
