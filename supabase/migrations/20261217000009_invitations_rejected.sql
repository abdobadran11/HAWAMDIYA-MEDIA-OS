-- 0009 — Invitations and the REJECTED account state.
-- NOT applied to production. Depends on 0001–0008. Rollback: supabase/rollback/20261217000009_down.sql.
--
-- Principles
--  * An invitation NEVER creates an account and never elevates anyone by itself. The invitee signs up normally
--    (profile = pending, no roles: handle_new_user in 0001), confirms their e-mail, then accepts.
--  * Only non-leadership roles can be offered by invitation, only roles whose permissions the inviter also holds, and
--    only by someone with accounts.manage + roles.grant. Leadership roles stay behind roles.grant_leadership (admin_set_roles).
--  * Auto-activation is limited to the base roles (trainee, member). Any other offered role leaves the invitation in
--    `awaiting_review`: leadership (roles.grant_leadership) must confirm it; the inviter and the invitee can never confirm.
--  * All writes go through SECURITY DEFINER functions (empty search_path); clients get SELECT only, on their own invitation.
--  * Organisational titles (users.org_title) remain display-only and clients cannot update them (0001 column grants).

-- ───────── users: add 'rejected' + reason ─────────
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.users'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%status%'
  loop execute format('alter table public.users drop constraint %I', c.conname); end loop;
end $$;
alter table public.users add constraint users_status_check check (status in ('pending', 'active', 'suspended', 'banned', 'rejected'));
alter table public.users add column if not exists status_reason text check (status_reason is null or length(status_reason) <= 300);

-- ───────── helpers (not executable by clients) ─────────
create or replace function public.my_email() returns text
language sql stable security definer set search_path = '' as $$ select lower(u.email) from auth.users u where u.id = auth.uid() $$;

create or replace function public.user_has_permission(u uuid, p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles ur join public.users x on x.id = ur.user_id join public.role_permissions rp on rp.role_key = ur.role_key
                 where ur.user_id = u and x.status = 'active' and rp.permission = p)
$$;

-- may the CURRENT caller hand out these roles? (non-leadership only, roles.grant, never a permission the caller lacks)
create or replace function public.can_offer_roles(p_roles text[]) returns void
language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  if cardinality(coalesce(p_roles, '{}')) > 5 then raise exception 'too many roles' using errcode = '22023'; end if;
  foreach r in array coalesce(p_roles, '{}') loop
    if not exists (select 1 from public.roles where role_key = r) then raise exception 'unknown role %', r using errcode = '22023'; end if;
    if (select is_leadership from public.roles where role_key = r) then raise exception 'leadership roles cannot be granted by invitation' using errcode = '42501'; end if;
    if not public.has_permission('roles.grant') then raise exception 'not authorized to grant roles' using errcode = '42501'; end if;
    if exists (select 1 from public.role_permissions rp where rp.role_key = r and not public.has_permission(rp.permission)) then
      raise exception 'role % carries permissions you do not hold', r using errcode = '42501';
    end if;
  end loop;
end $$;

-- ───────── invitations ─────────
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  role_keys text[] not null default '{}' check (cardinality(role_keys) <= 5),
  org_title text check (org_title is null or length(org_title) <= 80),
  invited_by uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'awaiting_review', 'accepted', 'declined', 'revoked', 'expired')),
  accepted_by uuid references public.users(id),
  resolved_by uuid references public.users(id),
  resolved_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create unique index if not exists invitations_open_email on public.invitations (email) where status in ('pending', 'awaiting_review');
alter table public.invitations enable row level security;
alter table public.invitations force row level security;
drop policy if exists invitations_read on public.invitations;
create policy invitations_read on public.invitations for select to authenticated
  using (public.has_permission('accounts.review') or public.has_permission('accounts.manage') or email = public.my_email());

create or replace function public.invite_user(p_email text, p_roles text[], p_org_title text default null, p_days int default 7) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); e text := lower(btrim(coalesce(p_email, ''))); rid uuid; roles_clean text[];
begin
  if me is null or not public.has_permission('accounts.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  if e !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(e) > 254 then raise exception 'invalid e-mail' using errcode = '22023'; end if;
  if p_days is null or p_days not between 1 and 30 then raise exception 'invitation lifetime must be 1-30 days' using errcode = '22023'; end if;
  if e = public.my_email() then raise exception 'you cannot invite yourself' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct x), '{}') into roles_clean from unnest(coalesce(p_roles, '{}')) x;
  perform public.can_offer_roles(roles_clean);
  if exists (select 1 from auth.users a join public.users u on u.id = a.id where lower(a.email) = e and u.status in ('active', 'suspended', 'banned')) then
    raise exception 'an account with this e-mail already exists' using errcode = '23505';
  end if;
  update public.invitations set status = 'expired', resolved_at = now() where email = e and status = 'pending' and expires_at <= now();
  begin
    insert into public.invitations (email, role_keys, org_title, invited_by, expires_at)
      values (e, roles_clean, nullif(left(btrim(coalesce(p_org_title, '')), 80), ''), me, now() + make_interval(days => p_days)) returning id into rid;
  exception when unique_violation then raise exception 'an open invitation already exists for this e-mail' using errcode = '23505';
  end;
  perform public.log_audit('invite_create', 'invitation', rid::text, e || ' [' || array_to_string(roles_clean, ',') || ']');
  return rid;
end $$;

create or replace function public.revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null or not public.has_permission('accounts.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.invitations set status = 'revoked', resolved_by = me, resolved_at = now() where id = p_id and status in ('pending', 'awaiting_review');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'invitation is not open' using errcode = '22023'; end if;
  perform public.log_audit('invite_revoke', 'invitation', p_id::text, '');
end $$;

create or replace function public.decline_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'not authorized' using errcode = '42501'; end if;
  update public.invitations set status = 'declined', resolved_by = me, resolved_at = now() where id = p_id and status = 'pending' and email = public.my_email();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'invitation not available' using errcode = '22023'; end if;
  perform public.log_audit('invite_decline', 'invitation', p_id::text, '');
end $$;

-- the invitee accepts. Returns 'active' | 'awaiting_review' | 'expired'.
create or replace function public.accept_invitation(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); inv public.invitations; ust text; confirmed boolean; base_only boolean;
begin
  if me is null then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into inv from public.invitations where id = p_id and status = 'pending' and email = public.my_email() for update;
  if not found then raise exception 'invitation not available' using errcode = '22023'; end if;     -- same answer for unknown / foreign / used
  if inv.expires_at <= now() then
    update public.invitations set status = 'expired', resolved_at = now() where id = p_id;
    return 'expired';
  end if;
  select (email_confirmed_at is not null) into confirmed from auth.users where id = me;
  if not coalesce(confirmed, false) then raise exception 'confirm your e-mail first' using errcode = '42501'; end if;
  select status into ust from public.users where id = me for update;
  if ust is null or ust not in ('pending', 'rejected') then raise exception 'invitation not available' using errcode = '22023'; end if;
  base_only := inv.role_keys <@ array['trainee', 'member']::text[];
  -- auto-activation only while the inviter STILL holds the authority and every permission the offered roles carry now
  if ust = 'pending' and base_only and public.user_has_permission(inv.invited_by, 'accounts.manage') and public.user_has_permission(inv.invited_by, 'roles.grant')
     and not exists (select 1 from public.role_permissions rp where rp.role_key = any(inv.role_keys) and not public.user_has_permission(inv.invited_by, rp.permission))
     and not exists (select 1 from public.roles r2 where r2.role_key = any(inv.role_keys) and r2.is_leadership) then
    update public.users set status = 'active', status_reason = null, org_title = coalesce(inv.org_title, org_title) where id = me;
    insert into public.user_roles (user_id, role_key, granted_by) select me, x, inv.invited_by from unnest(inv.role_keys) x on conflict do nothing;
    insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after) values (inv.invited_by, me, '{}', inv.role_keys, ust, 'active');
    update public.invitations set status = 'accepted', accepted_by = me, resolved_at = now() where id = p_id;
    perform public.log_audit('invite_accept', 'invitation', p_id::text, 'active');
    return 'active';
  end if;
  update public.invitations set status = 'awaiting_review', accepted_by = me where id = p_id;
  perform public.log_audit('invite_accept', 'invitation', p_id::text, 'awaiting_review');
  return 'awaiting_review';
end $$;

-- leadership (roles.grant_leadership) signs off an invitation that offers more than the base roles.
-- The inviter and the invitee can never confirm; the roles are re-checked against the INVITER's authority as it is now.
create or replace function public.confirm_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); inv public.invitations; ust text; r text;
begin
  if me is null or not public.has_permission('roles.grant_leadership') then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into inv from public.invitations where id = p_id and status = 'awaiting_review' for update;
  if not found then raise exception 'invitation not available' using errcode = '22023'; end if;
  if me = inv.invited_by or me = inv.accepted_by then raise exception 'the inviter and the invitee cannot confirm their own invitation' using errcode = '42501'; end if;
  if not (public.user_has_permission(inv.invited_by, 'accounts.manage') and public.user_has_permission(inv.invited_by, 'roles.grant')) then
    raise exception 'the inviter no longer has the authority to offer roles' using errcode = '42501';
  end if;
  foreach r in array inv.role_keys loop
    if not exists (select 1 from public.roles where role_key = r) or (select is_leadership from public.roles where role_key = r) then
      raise exception 'role % cannot be granted by invitation', r using errcode = '42501';
    end if;
    if exists (select 1 from public.role_permissions rp where rp.role_key = r and not public.user_has_permission(inv.invited_by, rp.permission)) then
      raise exception 'role % carries permissions the inviter does not hold', r using errcode = '42501';
    end if;
  end loop;
  select status into ust from public.users where id = inv.accepted_by for update;
  if ust is null or ust not in ('pending', 'rejected') then raise exception 'account is not awaiting activation' using errcode = '22023'; end if;
  update public.users set status = 'active', status_reason = null, org_title = coalesce(inv.org_title, org_title) where id = inv.accepted_by;
  insert into public.user_roles (user_id, role_key, granted_by) select inv.accepted_by, x, inv.invited_by from unnest(inv.role_keys) x on conflict do nothing;
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after) values (me, inv.accepted_by, '{}', inv.role_keys, ust, 'active');
  update public.invitations set status = 'accepted', resolved_by = me, resolved_at = now() where id = p_id;
  perform public.log_audit('invite_confirm', 'invitation', p_id::text, array_to_string(inv.role_keys, ','));
end $$;

-- ───────── rejected accounts ─────────
create or replace function public.reject_account(target uuid, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); ust text; r text := btrim(coalesce(reason, ''));
begin
  if me is null or not public.has_permission('accounts.review') then raise exception 'not authorized' using errcode = '42501'; end if;
  if target = me then raise exception 'cannot change own status' using errcode = '42501'; end if;
  if length(r) not between 3 and 300 then raise exception 'a reason of 3-300 characters is required' using errcode = '22023'; end if;
  select status into ust from public.users where id = target for update;
  if not found then raise exception 'unknown account' using errcode = '02000'; end if;
  if ust <> 'pending' then raise exception 'only pending accounts can be rejected' using errcode = '22023'; end if;
  update public.users set status = 'rejected', status_reason = r where id = target;
  update public.invitations set status = 'revoked', resolved_by = me, resolved_at = now() where accepted_by = target and status = 'awaiting_review';
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after) values (me, target, '{}', '{}', ust, 'rejected');
  perform public.log_audit('account_reject', 'account', target::text, left(r, 200));
end $$;

create or replace function public.reopen_account(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null or not public.has_permission('accounts.manage') then raise exception 'not authorized' using errcode = '42501'; end if;
  if target = me then raise exception 'cannot change own status' using errcode = '42501'; end if;
  update public.users set status = 'pending', status_reason = null where id = target and status = 'rejected';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'account is not rejected' using errcode = '22023'; end if;
  insert into public.role_changes (changed_by, target, roles_before, roles_after, status_before, status_after) values (me, target, '{}', '{}', 'rejected', 'pending');
  perform public.log_audit('account_reopen', 'account', target::text, '');
end $$;

-- ───────── privileges ─────────
revoke all on public.invitations from public, anon, authenticated;
grant select on public.invitations to authenticated;
revoke all on function public.my_email(), public.user_has_permission(uuid, text), public.can_offer_roles(text[]),
  public.invite_user(text, text[], text, int), public.revoke_invitation(uuid), public.decline_invitation(uuid), public.accept_invitation(uuid),
  public.confirm_invitation(uuid), public.reject_account(uuid, text), public.reopen_account(uuid) from public, anon, authenticated;
grant execute on function public.my_email(), public.invite_user(text, text[], text, int), public.revoke_invitation(uuid), public.decline_invitation(uuid),
  public.accept_invitation(uuid), public.confirm_invitation(uuid), public.reject_account(uuid, text), public.reopen_account(uuid) to authenticated;
-- user_has_permission and can_offer_roles stay internal: only other definer functions call them.
