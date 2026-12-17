-- Rolls back 0010: removes the content field guard, restores the 0007 state guard and the 0006 public_content view.
-- Non-destructive for data (the new JSON fields stay in documents but are no longer validated or exposed).
drop trigger if exists app_docs_content_guard_t on public.app_docs;
drop function if exists public.app_docs_content_guard();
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
      when 'approved' then new_s in ('scheduled', 'published', 'draft')
      when 'scheduled' then new_s in ('published', 'unpublished')
      when 'published' then new_s = 'unpublished'
      when 'unpublished' then new_s in ('draft', 'in_review')
      else false end;
    if not coalesce(ok, false) then raise exception 'content transition % -> % is not allowed', old_s, new_s using errcode = '42501'; end if;
    if new_s = 'approved' and not public.has_permission('content.approve') then raise exception 'content.approve required' using errcode = '42501'; end if;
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
drop view if exists public.public_content;
create view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images
  from public.app_docs d
  where d.collection = 'content'
    and (d.data ->> 'status' = 'published' or (d.data ->> 'status' = 'scheduled' and (d.data ->> 'scheduledAt')::timestamptz <= now()));
revoke all on public.public_content from public;
grant select on public.public_content to anon, authenticated;
