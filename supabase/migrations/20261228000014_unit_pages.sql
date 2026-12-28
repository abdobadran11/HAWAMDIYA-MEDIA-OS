-- 0014: unit pages, shared site settings (intro and sections), uploaded media, public episodes, system overview.
-- NOT applied to production. Depends on 0001-0013. Rollback: supabase/rollback/20261228000014_down.sql

insert into public.app_doc_collections (collection, read_perm, write_perm, note) values
  ('unit_pages', 'content.read_drafts', 'site.manage', 'one public page per unit; the document id is the unit id')
on conflict (collection) do nothing;

create or replace function public.is_media_path(p text, exts text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p ~ ('^media/(hawamdiya|abu_nomros|shared)/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(' || exts || ')$'), false)
$$;
create or replace function public.is_site_image(p text) returns boolean
language sql immutable set search_path = '' as $$
  select public.is_media_path(p, 'jpg|png|webp') or coalesce(p ~ '^(brand|icons)/[A-Za-z0-9._/-]{1,120}\.(jpg|jpeg|png|webp|svg)$' and p !~ '\.\.', false)
$$;

do $$
declare
  src text; e record;
begin
  for e in select * from (values
    ('app_docs_content_guard', $q$if nullif(d ->> 'cover', '') is not null$q$, $q$if nullif(d ->> 'cover', '') is not null and not public.is_site_image(d ->> 'cover')$q$),
    ('app_docs_content_guard', $q$if t in ('video', 'reel') and not exists ($q$, $q$if t in ('video', 'reel') and not jsonb_path_exists(d, '$.files[*] ? (@.kind == "video")') and not exists ($q$),
    ('app_docs_content_guard', $q$(d -> 'title', d -> 'summary', d -> 'body', d -> 'media', d -> 'cover', d -> 'type')$q$, $q$(d -> 'title', d -> 'summary', d -> 'body', d -> 'media', d -> 'cover', d -> 'type', d -> 'images', d -> 'files')$q$),
    ('app_docs_content_guard', $q$old.data -> 'cover', old.data -> 'type')$q$, $q$old.data -> 'cover', old.data -> 'type', old.data -> 'images', old.data -> 'files')$q$),
    ('app_docs_site_guard', $q$not in ('hero', 'banners',$q$, $q$not in ('hero', 'units', 'banners',$q$)
  ) as t(fn, was, now) loop
    src := pg_get_functiondef(format('public.%I()', e.fn)::regprocedure);
    if strpos(src, e.was) = 0 then raise exception '0014: % is not the version this migration expects', e.fn; end if;
    execute replace(src, e.was, e.now);
  end loop;
end $$;

create or replace function public.app_docs_product_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb := new.data; k text; x jsonb; txt text;
begin
  if new.collection = 'content' then
    if jsonb_typeof(coalesce(d -> 'images', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(d -> 'images', '[]'::jsonb)) > 30
       or jsonb_typeof(coalesce(d -> 'files', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(d -> 'files', '[]'::jsonb)) > 10 then
      raise exception 'too many attachments' using errcode = '22023';
    end if;
    for txt in select jsonb_array_elements_text(coalesce(d -> 'images', '[]'::jsonb)) loop
      if not public.is_site_image(txt) then raise exception 'image source is not allowed' using errcode = '22023'; end if;
    end loop;
    for x in select jsonb_array_elements(coalesce(d -> 'files', '[]'::jsonb)) loop
      if not coalesce((case x ->> 'kind'
             when 'video' then public.is_media_path(x ->> 'path', 'mp4|webm')
             when 'audio' then public.is_media_path(x ->> 'path', 'mp3|m4a')
             when 'document' then public.is_media_path(x ->> 'path', 'pdf') end), false)
         or length(coalesce(x ->> 'name', '')) not between 1 and 120 or x ->> 'name' ~ '[<>]' then
        raise exception 'attachment is not allowed' using errcode = '22023';
      end if;
    end loop;
  elsif new.collection = 'unit_pages' then
    if new.id not in ('hawamdiya', 'abu_nomros') or d ->> 'unit' is distinct from new.id then raise exception 'a unit page is stored under its own unit' using errcode = '22023'; end if;
    if exists (select 1 from jsonb_object_keys(d) f where f not in ('id', 'unit', 'about', 'secretary', 'phone', 'email', 'address', 'facebook', 'instagram', 'youtube', 'tiktok', 'logo', 'cover')) then
      raise exception 'unknown unit page field' using errcode = '22023';
    end if;
    for k, txt in select * from jsonb_each_text(d) loop
      if length(coalesce(txt, '')) > (case k when 'about' then 3000 when 'address' then 200 else 300 end) or txt ~* '<[a-z!/]|javascript:|data:text/html' then
        raise exception 'unit page text is not allowed (%)', k using errcode = '22023';
      end if;
    end loop;
    if coalesce(d ->> 'phone', '') !~ '^[0-9+ ()-]{0,25}$' then raise exception 'invalid phone' using errcode = '22023'; end if;
    if coalesce(d ->> 'email', '') !~ '^([^@\s]+@[^@\s]+\.[^@\s]+)?$' then raise exception 'invalid email' using errcode = '22023'; end if;
    foreach k in array array['facebook', 'instagram', 'youtube', 'tiktok'] loop
      if nullif(d ->> k, '') is not null and d ->> k !~ ('^https://(www\.|m\.|web\.)?' || k || '\.com/[A-Za-z0-9._~:/?#@!$&()*+,;=%-]+$') then raise exception 'use the official % link', k using errcode = '22023'; end if;
    end loop;
    foreach k in array array['logo', 'cover'] loop
      if nullif(d ->> k, '') is not null and not public.is_site_image(d ->> k) then raise exception 'image source is not allowed' using errcode = '22023'; end if;
    end loop;
  elsif new.collection = 'site' and d ? 'intro' then
    x := d -> 'intro';
    if jsonb_typeof(x) <> 'object' or coalesce(x ->> 'scene', '') !~ '^[a-z]{2,20}$'
       or length(btrim(coalesce(x ->> 'title', ''))) not between 1 and 80 or length(coalesce(x ->> 'subtitle', '')) > 120 or (x ->> 'title') || coalesce(x ->> 'subtitle', '') ~ '[<>]' then
      raise exception 'invalid intro settings' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists app_docs_product_t on public.app_docs;
create trigger app_docs_product_t before insert or update on public.app_docs for each row execute function public.app_docs_product_guard();
revoke all on function public.app_docs_product_guard() from public, anon, authenticated;

create or replace view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images,
         coalesce(d.data ->> 'category', 'general') as category, coalesce(d.data -> 'tags', '[]'::jsonb) as tags, d.data ->> 'cover' as cover,
         coalesce(d.data ->> 'pinned', 'false') = 'true' as pinned, coalesce(d.data ->> 'breaking', 'false') = 'true' as breaking, d.unit,
         coalesce(d.data -> 'files', '[]'::jsonb) as files
  from public.app_docs d
  where d.collection = 'content'
    and (d.data ->> 'status' = 'published' or (d.data ->> 'status' = 'scheduled' and (d.data ->> 'scheduledAt')::timestamptz <= now()));
create or replace view public.public_site_config with (security_invoker = false) as
  select (select coalesce(jsonb_agg(s ->> 'id' order by ord), '[]'::jsonb) from jsonb_array_elements(d.data -> 'sections') with ordinality as t(s, ord) where s ->> 'visible' = 'true') as sections,
         (select coalesce(jsonb_agg(c ->> 'key'), '[]'::jsonb) from jsonb_array_elements(d.data -> 'counters') c where c ->> 'visible' = 'true') as counters,
         (d.data ->> 'autoplay')::boolean as autoplay,
         jsonb_build_object('scene', d.data -> 'intro' ->> 'scene', 'title', d.data -> 'intro' ->> 'title', 'subtitle', d.data -> 'intro' ->> 'subtitle') as intro
  from public.app_docs d where d.collection = 'site' and d.id = 'config';
create or replace view public.public_units with (security_invoker = false) as
  select u.id, d.data ->> 'about' as about, d.data ->> 'secretary' as secretary, d.data ->> 'phone' as phone, d.data ->> 'email' as email, d.data ->> 'address' as address,
         d.data ->> 'facebook' as facebook, d.data ->> 'instagram' as instagram, d.data ->> 'youtube' as youtube, d.data ->> 'tiktok' as tiktok, d.data ->> 'logo' as logo, d.data ->> 'cover' as cover
  from public.org_units u left join public.app_docs d on d.collection = 'unit_pages' and d.id = u.id;
create or replace view public.public_podcast with (security_invoker = false) as
  select d.id, (d.data ->> 'number')::int as number, d.data ->> 'title' as title, d.data ->> 'topic' as topic, d.data ->> 'secretariat' as secretariat, d.data -> 'releaseUrl' as release_url,
         coalesce(d.data -> 'shorts', '[]'::jsonb) as shorts, d.unit
  from public.app_docs d
  where d.collection = 'podcast' and d.data -> 'stages' -> 17 ->> 'status' = 'done' and nullif(d.data -> 'releaseUrl' ->> 'url', '') is not null
    and exists (select 1 from jsonb_array_elements_text(jsonb_build_array(d.data -> 'approvalIds' ->> 'publish')) a where a ~ '^[0-9a-f-]{36}$' and public.approval_is_approved(a::uuid));
revoke all on public.public_units, public.public_podcast from public;
grant select on public.public_units, public.public_podcast to anon, authenticated;

create or replace function public.can_upload_media(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_media_path('media/' || p, 'jpg|png|webp|mp4|webm|mp3|m4a|pdf') and public.can_write_unit(split_part(p, '/', 1))
     and (public.has_permission('content.write') or public.has_permission('site.manage'))
$$;
create or replace function public.media_in_use(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_docs where collection in ('content', 'unit_pages', 'banners') and strpos(data::text, 'media/' || p) > 0)
$$;
do $$ begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('site-media', 'site-media', true, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'application/pdf'])
    on conflict (id) do nothing;
    execute 'drop policy if exists site_media_read on storage.objects';
    execute 'drop policy if exists site_media_write on storage.objects';
    execute 'drop policy if exists site_media_delete on storage.objects';
    execute $p$create policy site_media_read on storage.objects for select to authenticated using (bucket_id = 'site-media' and public.can_upload_media(name))$p$;
    execute $p$create policy site_media_write on storage.objects for insert to authenticated with check (bucket_id = 'site-media' and public.can_upload_media(name))$p$;
    execute $p$create policy site_media_delete on storage.objects for delete to authenticated using (bucket_id = 'site-media' and public.can_upload_media(name) and not public.media_in_use(name))$p$;
  end if;
end $$;

create or replace function public.system_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare units jsonb; files bigint := 0; bytes bigint := 0;
begin
  if not public.has_permission('developer.view') or not public.is_central() then raise exception 'not authorized' using errcode = '42501'; end if;
  select jsonb_object_agg(u.id, jsonb_build_object(
      'members', (select count(*) from public.unit_members m join public.users x on x.id = m.user_id where m.unit_id = u.id and x.status = 'active'),
      'pending', (select count(*) from public.users x where x.requested_unit = u.id and x.status = 'pending'),
      'drafts', (select count(*) from public.app_docs d where d.unit = u.id and d.collection = 'content' and d.data ->> 'status' = 'draft'),
      'review', (select count(*) from public.app_docs d where d.unit = u.id and d.collection = 'content' and d.data ->> 'status' in ('in_review', 'approved')),
      'published', (select count(*) from public.app_docs d where d.unit = u.id and d.collection = 'content' and d.data ->> 'status' = 'published'),
      'events', (select count(*) from public.app_docs d where d.unit = u.id and d.collection = 'calendar'),
      'lastActivity', (select max(d.updated_at) from public.app_docs d where d.unit = u.id and d.collection <> 'notifications')))
    into units from public.org_units u;
  if to_regclass('storage.objects') is not null then
    execute 'select count(*), coalesce(sum((metadata ->> ''size'')::bigint), 0) from storage.objects' into files, bytes;
  end if;
  return jsonb_build_object('units', units, 'databaseBytes', pg_database_size(current_database()), 'files', files, 'storageBytes', bytes);
end $$;

revoke all on function public.is_media_path(text, text), public.is_site_image(text), public.can_upload_media(text), public.media_in_use(text), public.system_overview() from public, anon, authenticated;
grant execute on function public.can_upload_media(text), public.media_in_use(text), public.system_overview() to authenticated;
