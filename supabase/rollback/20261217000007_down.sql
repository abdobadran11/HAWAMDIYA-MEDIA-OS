-- Rolls back 0007 (removes the state guards; 0006 authorisation rules remain).
drop trigger if exists app_docs_state_t on public.app_docs;
drop function if exists public.app_docs_state_guard();
