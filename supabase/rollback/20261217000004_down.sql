-- Rollback of 0004. Removes approvals / leadership decisions / archive metadata objects.
-- WARNING: drops the data stored in those tables (approvals, decisions, archive metadata). Export first if they hold real data.
drop trigger if exists expenses_approval_guard on public.expenses;
drop function if exists public.expenses_require_approval();
drop function if exists public.publish_episode(bigint, text);
do $$ begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists archive_objects_read on storage.objects';
    execute 'drop policy if exists archive_objects_write on storage.objects';
    -- the 'media-archive' bucket is intentionally NOT deleted (it may hold files); remove it manually if empty.
  end if;
end $$;
drop table if exists public.archive_items;
drop table if exists public.decision_followups;
drop table if exists public.leadership_decisions;
drop table if exists public.approval_comments;
drop table if exists public.approval_decisions;
drop table if exists public.approval_requests;
drop table if exists public.approval_policies;
drop function if exists public.can_see_approval(uuid);
drop function if exists public.void_approval_on_change(uuid, text);
drop function if exists public.resubmit_approval(uuid);
drop function if exists public.decide_approval(uuid, text, text);
drop function if exists public.request_approval(text, text, text, text);
drop function if exists public.approval_is_approved(uuid);
drop function if exists public.approval_status(uuid);
drop function if exists public.approval_stage_state(uuid, int);
