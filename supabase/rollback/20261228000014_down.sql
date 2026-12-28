-- Rolls back 0014. Documents and uploaded files are kept. Content that uses uploaded files cannot be edited until 0014 is applied again.
drop function if exists public.app_docs_product_guard() cascade;
do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists site_media_read on storage.objects';
    execute 'drop policy if exists site_media_write on storage.objects';
    execute 'drop policy if exists site_media_delete on storage.objects';
  end if;
end $$;
drop view if exists public.public_units, public.public_podcast, public.public_site_config, public.public_content;
create view public.public_content with (security_invoker = false) as
  select d.id, d.data ->> 'type' as type, d.data ->> 'title' as title, d.data ->> 'summary' as summary, d.data ->> 'body' as body,
         coalesce(d.data ->> 'publishedAt', d.data ->> 'scheduledAt') as published_at, d.data -> 'media' as media, d.data -> 'images' as images,
         coalesce(d.data ->> 'category', 'general') as category, coalesce(d.data -> 'tags', '[]'::jsonb) as tags, d.data ->> 'cover' as cover,
         coalesce(d.data ->> 'pinned', 'false') = 'true' as pinned, coalesce(d.data ->> 'breaking', 'false') = 'true' as breaking, d.unit
  from public.app_docs d
  where d.collection = 'content'
    and (d.data ->> 'status' = 'published' or (d.data ->> 'status' = 'scheduled' and (d.data ->> 'scheduledAt')::timestamptz <= now()));
create view public.public_site_config with (security_invoker = false) as
  select (select coalesce(jsonb_agg(s ->> 'id' order by ord), '[]'::jsonb) from jsonb_array_elements(d.data -> 'sections') with ordinality as t(s, ord) where s ->> 'visible' = 'true') as sections,
         (select coalesce(jsonb_agg(c ->> 'key'), '[]'::jsonb) from jsonb_array_elements(d.data -> 'counters') c where c ->> 'visible' = 'true') as counters,
         (d.data ->> 'autoplay')::boolean as autoplay
  from public.app_docs d where d.collection = 'site' and d.id = 'config';
revoke all on public.public_content, public.public_site_config from public;
grant select on public.public_content, public.public_site_config to anon, authenticated;
do $$ declare src text; begin
  src := pg_get_functiondef('public.app_docs_content_guard()'::regprocedure);
  src := replace(src, $q$ and not public.is_site_image(d ->> 'cover')$q$, '');
  src := replace(src, $q$ and not jsonb_path_exists(d, '$.files[*] ? (@.kind == "video")')$q$, '');
  src := replace(src, $q$, d -> 'images', d -> 'files'$q$, '');
  src := replace(src, $q$, old.data -> 'images', old.data -> 'files'$q$, '');
  execute src;
  execute replace(pg_get_functiondef('public.app_docs_site_guard()'::regprocedure), $q$'hero', 'units',$q$, $q$'hero',$q$);
end $$;
drop function if exists public.system_overview(), public.can_upload_media(text), public.media_in_use(text), public.is_site_image(text), public.is_media_path(text, text);
delete from public.app_doc_collections c where c.collection = 'unit_pages' and not exists (select 1 from public.app_docs d where d.collection = 'unit_pages');
