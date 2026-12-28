-- 0015: visitors may run only what the public site needs. Functions created after 0001 had kept PostgreSQL's default EXECUTE for everyone,
-- and two of them (resubmit_approval, void_approval_on_change) let a caller without an account past their check, because null <> null is not true.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace loop
    execute format('revoke execute on function %s from public, anon', f);
  end loop;
end $$;
grant execute on function public.record_analytics(text, text) to anon, authenticated;
-- public_calendar and public_podcast call it on behalf of the visitor; it answers true or false for an approval id
grant execute on function public.approval_is_approved(uuid) to anon, authenticated;
