-- 0016: members may register with a mobile number or a Google account.
/* The reviewer recognises an applicant by e-mail or, without one, by mobile number. */
create or replace function public.applicant_email(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(a.email::text, ''), a.phone::text) from auth.users a where a.id = target and public.has_permission('accounts.review') and public.shares_unit(target)
$$;

/* A Google account arrives without a unit. The applicant names it once, while waiting for review; it grants nothing. */
create or replace function public.request_unit(p_unit text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_unit is null or p_unit not in ('hawamdiya', 'abu_nomros') then raise exception 'unknown unit' using errcode = '22023'; end if;
  update public.users set requested_unit = p_unit where id = auth.uid() and status = 'pending' and requested_unit is null;
  if not found then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.log_audit('unit_request', 'account', auth.uid()::text, p_unit);
end $$;
revoke all on function public.request_unit(text) from public, anon;
grant execute on function public.request_unit(text) to authenticated;
