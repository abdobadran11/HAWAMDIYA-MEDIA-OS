-- Rolls back 0012. Non-destructive: the identity revisions, the live-identity state and the activation history are kept in renamed tables;
-- every entry point and guard is removed, and the 0012 role grants are withdrawn (design.view for the two secretaries, manage/approve for the deputy, design.approve_official for the Secretary General).
-- After this, the application falls back to the built-in original identity (the client does not need the tables).
drop view if exists public.public_design;
drop function if exists public.design_save(text, text, jsonb, jsonb, text);
drop function if exists public.design_fork(text);
drop function if exists public.design_submit(text);
drop function if exists public.design_decide(text, boolean, text);
drop function if exists public.design_approve_official(text, text);
drop function if exists public.design_activate(text);
drop function if exists public.design_restore(text, text);
drop function if exists public.design_retire(text);
drop function if exists public.design_entry(uuid, text);
drop function if exists public.design_actor(text);
-- dropping the guard functions also drops the triggers that use them
drop function if exists public.design_themes_guard() cascade;
drop function if exists public.design_state_guard() cascade;
drop function if exists public.design_history_guard() cascade;
drop function if exists public.design_truncate_guard() cascade;
drop function if exists public.design_revision_ok(jsonb, jsonb);
drop function if exists public.design_official_fields(jsonb, jsonb);
drop function if exists public.design_contrast_error(jsonb);
drop function if exists public.design_shape_error(jsonb, jsonb);
drop function if exists public.design_canonical(jsonb);
drop function if exists public.design_on_color(text);
drop function if exists public.design_contrast(text, text);
drop function if exists public.design_lum(text);
drop function if exists public.design_lin(integer);
drop function if exists public.design_is_hex(jsonb);
drop function if exists public.design_keys_are(jsonb, text[]);
drop policy if exists design_themes_select on public.design_themes;
drop policy if exists design_state_select on public.design_state;
drop policy if exists design_history_select on public.design_history;
alter table if exists public.design_history rename to design_history_rolled_back;
alter table if exists public.design_state rename to design_state_rolled_back;
alter table if exists public.design_themes rename to design_themes_rolled_back;
alter index if exists public.design_history_pkey rename to design_history_rolled_back_pkey;
alter index if exists public.design_state_pkey rename to design_state_rolled_back_pkey;
alter index if exists public.design_themes_pkey rename to design_themes_rolled_back_pkey;
alter index if exists public.design_themes_one_builtin rename to design_themes_rolled_back_one_builtin;
delete from public.role_permissions where (role_key, permission) in (
  ('secretary_general', 'design.view'), ('secretary_branch', 'design.view'), ('deputy_media_head', 'design.manage'), ('deputy_media_head', 'design.approve'), ('secretary_general', 'design.approve_official'));
