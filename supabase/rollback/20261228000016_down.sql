-- Rolls back 0016. Accounts are kept; reviewers no longer see the mobile number of an applicant without an e-mail.
drop function if exists public.request_unit(text);
create or replace function public.applicant_email(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select a.email::text from auth.users a where a.id = target and public.has_permission('accounts.review') and public.shares_unit(target)
$$;
