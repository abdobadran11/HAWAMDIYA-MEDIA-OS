-- Rolls back 0017. DELETES the stored backups: download them first. Accounts opened through an invitation are kept.
drop function if exists public.restore_backup(uuid, text, boolean), public.backup_changes(uuid), public.backup_file(uuid), public.daily_backup(), public.create_backup(text), public.take_backup(text, text), public.my_backup_units();
drop table if exists public.backups;
drop function if exists public.can_use_backup(text[]), public.invite_member(text, text[], text, int);
do $$
declare src text := pg_get_functiondef('public.accept_invitation(uuid)'::regprocedure);
begin
  src := replace(src, 'base_only := inv.direct or inv.role_keys', 'base_only := inv.role_keys');
  src := replace(src, E'\n  update public.users set requested_unit = inv.unit where id = me and requested_unit is null;', '');
  execute src;
end $$;
create or replace function public.approve_account(target uuid, p_unit text, p_roles text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(array_length(p_roles, 1), 0) = 0 then raise exception 'choose at least one role' using errcode = '22023'; end if;
  if (select status from public.users where id = target) is distinct from 'pending' then raise exception 'the account is not awaiting review' using errcode = '22023'; end if;
  perform public.admin_set_units(target, array[p_unit]);
  perform public.admin_set_roles(target, p_roles);
  perform public.admin_set_status(target, 'active');
end $$;
alter table public.invitations drop column if exists direct;
