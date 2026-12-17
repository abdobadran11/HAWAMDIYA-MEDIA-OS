-- Rolls back 0009. DESTRUCTIVE for invitations (table dropped) and the stored rejection reasons. Export first.
-- Rejected accounts return to 'pending' (reviewers must decide again).
drop function if exists public.reopen_account(uuid);
drop function if exists public.reject_account(uuid, text);
drop function if exists public.confirm_invitation(uuid);
drop function if exists public.accept_invitation(uuid);
drop function if exists public.decline_invitation(uuid);
drop function if exists public.revoke_invitation(uuid);
drop function if exists public.invite_user(text, text[], text, int);
drop table if exists public.invitations;
drop function if exists public.can_offer_roles(text[]);
drop function if exists public.user_has_permission(uuid, text);
drop function if exists public.my_email();
update public.users set status = 'pending' where status = 'rejected';
alter table public.users drop constraint if exists users_status_check;
alter table public.users add constraint users_status_check check (status in ('pending', 'active', 'suspended', 'banned'));
alter table public.users drop column if exists status_reason;
