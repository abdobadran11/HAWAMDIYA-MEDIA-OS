-- Rolls back 0006. DESTRUCTIVE: drops app_docs and every document in it. Export first.
drop view if exists public.public_content, public.public_calendar;
drop table if exists public.app_docs;
drop table if exists public.app_doc_collections;
drop function if exists public.doc_ack_message(text, text);
drop function if exists public.app_docs_guard();
drop function if exists public.doc_can_write(text, jsonb, uuid, boolean);
drop function if exists public.doc_can_read(text, jsonb, uuid);
