-- Rolls back 0008: removes the site/banner guard, views and policy, restores the 0006 authorisation functions.
-- DESTRUCTIVE for banners and site configuration documents (deleted). Export first.
drop view if exists public.public_site_banners, public.public_site_config;
drop policy if exists docs_delete_banners on public.app_docs;
drop trigger if exists app_docs_site_t on public.app_docs;
drop function if exists public.app_docs_site_guard();
delete from public.app_docs where collection in ('site', 'banners');
delete from public.app_doc_collections where collection in ('site', 'banners');
-- original 0006 functions (without the site/banners cases)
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
