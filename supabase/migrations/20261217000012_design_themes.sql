-- 0012 — Visual identity (Design System / Brand Studio) with approval and activation enforced INSIDE the database.
-- NOT applied to production. Depends on 0001 (users, has_permission, log_audit) and 0002 (role seed). Rollback: supabase/rollback/20261217000012_down.sql.
--
-- Owner decision implemented here (permissions for visual identity only; not approval of the rest of the RBAC matrix):
--   design.view     media_head, deputy_media_head, designer, secretary_general, secretary_branch   (read only for the last two)
--   design.manage   media_head, deputy_media_head, designer                                       (prepare, edit drafts, submit for review)
--   design.approve  media_head, deputy_media_head                                                 (approve, activate, restore, retire)
--   design.approve_official  secretary_general ONLY (Preview decision; Stable is subject to the final organisational decision). An additional institutional
--                            approval is required before any change to the OFFICIAL identity (organisation/secretariat name and affiliation, official
--                            affiliation text, seals/marks/logo, the two brand colours) can go live. It grants no right to create, edit, approve the
--                            design or activate. Holding design.approve is not enough, and the two approvals must come from two different people.
--   Internal approval does not replace any official approval required from the body that owns the identity.
--
-- Rules that hold for EVERY caller, including the service role and the table owner, because they are table triggers and not UI checks:
--   * a revision is a draft until submitted; only an in-review revision can be approved; an approved revision is immutable (content never changes)
--   * nobody who created, edited, forked or submitted a revision can approve it, whatever roles they hold
--   * the person who gives the institutional approval is independent of the contributors and of the design approver
--   * the live identity must be approved, must pass the contrast gate and, when it changes the official identity, must carry the institutional approval
--   * restoring the original identity is always possible; restoring anything else follows the same rules as activation (restore is not a bypass)
--   * revision log and activation history are append-only
-- Limit (stated, not hidden): when there is no signed-in user (table owner / service role) the triggers verify independence and shape but cannot
-- know who the person really is, so the service-role key must stay on the server and every use of it is an audited, privileged act.
-- Clients have no direct DML at all: they read (design.view) and call the security-definer functions below.

-- ───────── role grants (idempotent: also correct on a database that already has the 0002 seed) ─────────
insert into public.role_permissions (role_key, permission) values
  ('secretary_general', 'design.view'), ('secretary_branch', 'design.view'),
  ('deputy_media_head', 'design.view'), ('deputy_media_head', 'design.manage'), ('deputy_media_head', 'design.approve'),
  ('secretary_general', 'design.approve_official')
on conflict do nothing;

-- ───────── tables ─────────
create table if not exists public.design_themes (
  id text primary key check (id ~ '^[a-z0-9_]{3,64}$'),
  name text not null check (char_length(name) between 1 and 80 and name !~ '[<>]'),
  rev integer not null check (rev >= 1),
  parent_id text references public.design_themes(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'retired')),
  builtin boolean not null default false,
  tokens jsonb not null,
  identity jsonb not null,
  notes text not null default '' check (char_length(notes) <= 500 and notes !~* '<[a-z!/][^>]*>|javascript:'),
  official_fields text[] not null default '{}',
  created_by uuid not null,
  submitted_by uuid,
  contributors uuid[] not null default '{}',
  approved_by uuid,
  approved_at timestamptz,
  official_approved_by uuid,
  official_approved_at timestamptz,
  revisions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((approved_by is null) = (approved_at is null)),
  check ((official_approved_by is null) = (official_approved_at is null))
);
create unique index if not exists design_themes_one_builtin on public.design_themes ((true)) where builtin;

create table if not exists public.design_state (
  id boolean primary key default true check (id),
  active_id text not null references public.design_themes(id) on delete restrict
);
create table if not exists public.design_history (
  id bigint generated always as identity primary key,
  theme_id text not null references public.design_themes(id) on delete restrict,
  at timestamptz not null default now(),
  by uuid not null,
  kind text not null check (kind in ('activate', 'restore', 'reset')),
  reason text not null default '' check (char_length(reason) <= 300 and reason !~* '<[a-z!/][^>]*>|javascript:' and (kind = 'activate' or btrim(reason) <> ''))
);

-- ───────── pure helpers (validation mirrors app/src/core/design.ts; a parity test keeps them aligned) ─────────
create or replace function public.design_keys_are(j jsonb, expected text[]) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'object'
    then coalesce((select array_agg(k order by k) from jsonb_object_keys(j) k), '{}'::text[]) = (select array_agg(e order by e) from unnest(expected) e)
    else false end
$$;
create or replace function public.design_is_hex(j jsonb) returns boolean
language sql immutable set search_path = '' as $$ select jsonb_typeof(j) = 'string' and (j #>> '{}') ~ '^#[0-9a-fA-F]{6}$' $$;

create or replace function public.design_lin(c integer) returns double precision
language sql immutable set search_path = '' as $$
  select case when c / 255.0 <= 0.03928 then (c / 255.0) / 12.92 else power(((c / 255.0) + 0.055) / 1.055, 2.4) end::double precision
$$;
create or replace function public.design_lum(hex text) returns double precision
language sql immutable set search_path = '' as $$
  select 0.2126 * public.design_lin(('x' || substr(hex, 2, 2))::bit(8)::integer)
       + 0.7152 * public.design_lin(('x' || substr(hex, 4, 2))::bit(8)::integer)
       + 0.0722 * public.design_lin(('x' || substr(hex, 6, 2))::bit(8)::integer)
$$;
create or replace function public.design_contrast(a text, b text) returns double precision
language sql immutable set search_path = '' as $$
  select (greatest(public.design_lum(a), public.design_lum(b)) + 0.05) / (least(public.design_lum(a), public.design_lum(b)) + 0.05)
$$;
create or replace function public.design_on_color(bg text) returns text
language sql immutable set search_path = '' as $$
  select case when public.design_contrast(bg, '#070B2E') >= public.design_contrast(bg, '#FFFFFF') then '#070B2E' else '#FFFFFF' end
$$;

create or replace function public.design_canonical(t jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare m text; k text; r jsonb := t;
begin
  if jsonb_typeof(t) <> 'object' then return t; end if;
  foreach m in array array['dark', 'light'] loop
    if jsonb_typeof(t -> m) = 'object' then
      foreach k in array array['ink', 'paper', 'surface', 'line', 'muted', 'accent'] loop
        if jsonb_typeof(t -> m -> k) = 'string' then r := jsonb_set(r, array[m, k], to_jsonb(upper(t -> m ->> k))); end if;
      end loop;
    end if;
  end loop;
  if jsonb_typeof(t -> 'brand') = 'object' then
    foreach k in array array['gold', 'red'] loop
      if jsonb_typeof(t -> 'brand' -> k) = 'string' then r := jsonb_set(r, array['brand', k], to_jsonb(upper(t -> 'brand' ->> k))); end if;
    end loop;
  end if;
  return r;
end $$;

-- structural validation: exact key sets, #RRGGBB colours, enum fonts/radii, bounded identity text without markup or CSS/JS syntax
create or replace function public.design_shape_error(t jsonb, i jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  m text; k text; lim integer;
  ckeys text[] := array['ink', 'paper', 'surface', 'line', 'muted', 'accent'];
  ikeys text[] := array['orgName', 'unitName', 'tagline', 'logo', 'loginHeadline', 'loginSubtitle'];
begin
  if not public.design_keys_are(t, array['dark', 'light', 'brand', 'font', 'radius']) then return 'tokens: unknown or missing keys'; end if;
  foreach m in array array['dark', 'light'] loop
    if not public.design_keys_are(t -> m, ckeys) then return m || ': unknown or missing colour keys'; end if;
    foreach k in array ckeys loop
      if not public.design_is_hex(t -> m -> k) then return m || '.' || k || ': invalid colour (#RRGGBB required)'; end if;
    end loop;
  end loop;
  if not public.design_keys_are(t -> 'brand', array['gold', 'red']) then return 'brand: unknown or missing keys'; end if;
  if not public.design_is_hex(t -> 'brand' -> 'gold') then return 'brand.gold: invalid colour'; end if;
  if not public.design_is_hex(t -> 'brand' -> 'red') then return 'brand.red: invalid colour'; end if;
  if jsonb_typeof(t -> 'font') is distinct from 'string' or (t ->> 'font') not in ('cairo', 'system', 'serif') then return 'font not allowed'; end if;
  if jsonb_typeof(t -> 'radius') is distinct from 'string' or (t ->> 'radius') not in ('sm', 'md', 'lg') then return 'radius not allowed'; end if;
  if not public.design_keys_are(i, ikeys) then return 'identity: unknown or missing keys'; end if;
  foreach k in array ikeys loop
    if jsonb_typeof(i -> k) is distinct from 'string' then return 'identity.' || k || ': text required'; end if;
    lim := case k when 'orgName' then 60 when 'unitName' then 60 when 'tagline' then 120 when 'logo' then 20 when 'loginHeadline' then 60 else 200 end;
    if char_length(i ->> k) > lim then return 'identity.' || k || ': too long'; end if;
    if k <> 'logo' and (i ->> k) ~* '<[a-z!/][^>]*>|javascript:|data:|[{};]|url\s*\(|@import|expression\s*\(' then return 'identity.' || k || ': markup or code is not allowed'; end if;
  end loop;
  if btrim(i ->> 'orgName') = '' then return 'identity.orgName: required'; end if;
  if btrim(i ->> 'loginHeadline') = '' then return 'identity.loginHeadline: required'; end if;
  if (i ->> 'logo') not in ('logo', 'cover') then return 'identity.logo: not in the allowed list'; end if;
  return null;
end $$;

-- every text-carrying pair must reach 4.5:1 (rounded to two decimals, like the client)
create or replace function public.design_contrast_error(t jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  m text; p text[]; r numeric;
  pairs text[][] := array[['ink', 'paper'], ['ink', 'surface'], ['muted', 'paper'], ['muted', 'surface'], ['accent', 'paper'], ['accent', 'surface']];
  n integer;
begin
  foreach m in array array['dark', 'light'] loop
    for n in 1 .. array_length(pairs, 1) loop
      r := round(public.design_contrast(t -> m ->> pairs[n][1], t -> m ->> pairs[n][2])::numeric, 2);
      if r < 4.5 then return format('contrast %s %s on %s is %s:1 (minimum 4.5:1)', m, pairs[n][1], pairs[n][2], r); end if;
    end loop;
  end loop;
  foreach m in array array['gold', 'red'] loop
    r := round(public.design_contrast(public.design_on_color(t -> 'brand' ->> m), t -> 'brand' ->> m)::numeric, 2);
    if r < 4.5 then return format('contrast of text on brand.%s is %s:1 (minimum 4.5:1)', m, r); end if;
  end loop;
  return null;
end $$;

-- the official fields are always measured against the built-in original, never against a parent revision
create or replace function public.design_official_fields(t jsonb, i jsonb) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select array_remove(array[
      case when (i ->> 'orgName') is distinct from (b.identity ->> 'orgName') then 'identity.orgName' end,
      case when (i ->> 'tagline') is distinct from (b.identity ->> 'tagline') then 'identity.tagline' end,
      case when (i ->> 'logo') is distinct from (b.identity ->> 'logo') then 'identity.logo' end,
      case when upper(t -> 'brand' ->> 'gold') is distinct from upper(b.tokens -> 'brand' ->> 'gold') then 'brand.gold' end,
      case when upper(t -> 'brand' ->> 'red') is distinct from upper(b.tokens -> 'brand' ->> 'red') then 'brand.red' end
    ], null)
    from public.design_themes b where b.builtin
  ), '{}'::text[])
$$;

-- ───────── the original identity ─────────
insert into public.design_themes (id, name, rev, status, builtin, tokens, identity, notes, created_by, contributors, approved_by, approved_at, revisions)
select 'dsn_default', 'الهوية الأصلية', 1, 'approved', true,
  '{"dark":{"ink":"#F5F0E1","paper":"#070B2E","surface":"#111B5A","line":"#D4AF37","muted":"#A8AFD2","accent":"#E6CB6E"},
    "light":{"ink":"#0D1236","paper":"#F7F5EE","surface":"#FFFFFF","line":"#B8962C","muted":"#586082","accent":"#7A5C00"},
    "brand":{"gold":"#D4AF37","red":"#C8102E"},"font":"cairo","radius":"md"}'::jsonb,
  '{"orgName":"أمانة الحوامدية","unitName":"الإعلام الرقمي","tagline":"حزب حماة الوطن — أمانة مدينة الحوامدية","logo":"logo","loginHeadline":"تسجيل الدخول","loginSubtitle":""}'::jsonb,
  'الشكل الذي أُطلق به التطبيق. لا يُعدَّل ولا يُسحب.',
  '00000000-0000-0000-0000-000000000000', array['00000000-0000-0000-0000-000000000000']::uuid[],
  '00000000-0000-0000-0000-000000000000', now(),
  '[{"at":"2026-12-17T00:00:00Z","by":"00000000-0000-0000-0000-000000000000","note":"الهوية الأصلية"}]'::jsonb
where not exists (select 1 from public.design_themes where id = 'dsn_default');
insert into public.design_state (active_id) select 'dsn_default' where not exists (select 1 from public.design_state);

-- ───────── guards (table triggers: they apply to every role, including the table owner and the service role) ─────────
create or replace function public.design_revision_ok(rev_new jsonb, rev_old jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(rev_new) = 'array' and jsonb_array_length(rev_new) > jsonb_array_length(rev_old)
    and coalesce((select jsonb_agg(e order by n) from jsonb_array_elements(rev_new) with ordinality as x(e, n) where n <= jsonb_array_length(rev_old)), '[]'::jsonb) = rev_old
    and public.design_keys_are(rev_new -> -1, array['at', 'by', 'note'])
$$;

create or replace function public.design_themes_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare err text; same boolean; combined uuid[];
begin
  if tg_op = 'DELETE' then raise exception 'design revisions are never deleted; retire them' using errcode = '42501'; end if;

  if tg_op = 'INSERT' then
    err := public.design_shape_error(new.tokens, new.identity);
    if err is not null then raise exception 'invalid design: %', err using errcode = '22023'; end if;
    if new.builtin then
      if exists (select 1 from public.design_themes where builtin) then raise exception 'the original identity already exists' using errcode = '42501'; end if;
      if new.id <> 'dsn_default' or new.status <> 'approved' then raise exception 'the original identity is fixed' using errcode = '42501'; end if;
      new.official_fields := '{}';
      return new;
    end if;
    if new.status <> 'draft' or new.submitted_by is not null or new.approved_by is not null or new.official_approved_by is not null then
      raise exception 'a new design starts as a draft without any approval' using errcode = '42501';
    end if;
    if jsonb_typeof(new.revisions) <> 'array' or jsonb_array_length(new.revisions) < 1 then raise exception 'revision log required' using errcode = '22023'; end if;
    new.contributors := (select array_agg(distinct x) from unnest(new.contributors || new.created_by) x);
    new.official_fields := public.design_official_fields(new.tokens, new.identity);
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE
  if old.builtin then raise exception 'the original identity is immutable' using errcode = '42501'; end if;
  if new.id is distinct from old.id or new.rev is distinct from old.rev or new.parent_id is distinct from old.parent_id
     or new.builtin is distinct from old.builtin or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
    raise exception 'id, revision number, parent and creator are fixed' using errcode = '42501';
  end if;
  if not public.design_revision_ok(new.revisions, old.revisions) then raise exception 'the revision log is append-only and every change must add an entry' using errcode = '42501'; end if;
  if not (old.contributors <@ new.contributors) or not (new.created_by = any (new.contributors)) or (new.submitted_by is not null and not (new.submitted_by = any (new.contributors))) then
    raise exception 'contributors can only grow and must include creator and submitter' using errcode = '42501';
  end if;
  same := new.name = old.name and new.tokens = old.tokens and new.identity = old.identity and new.notes = old.notes;
  new.official_fields := public.design_official_fields(new.tokens, new.identity);
  new.updated_at := now();

  if new.status in ('draft', 'in_review') and (new.approved_by is not null or new.approved_at is not null or new.official_approved_by is not null or new.official_approved_at is not null) then
    raise exception 'approvals can only be recorded on an approved revision' using errcode = '42501';
  end if;
  if not (old.status = 'draft' and new.status = 'in_review') and new.submitted_by is distinct from old.submitted_by then
    raise exception 'the submitter is fixed once recorded' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status = 'draft' then
    err := public.design_shape_error(new.tokens, new.identity);
    if err is not null then raise exception 'invalid design: %', err using errcode = '22023'; end if;
  elsif old.status = 'draft' and new.status = 'in_review' then
    if not same then raise exception 'content cannot change while submitting' using errcode = '42501'; end if;
    if new.submitted_by is null then raise exception 'submitter required' using errcode = '22023'; end if;
    err := public.design_contrast_error(new.tokens);
    if err is not null then raise exception 'cannot submit: %', err using errcode = '22023'; end if;
  elsif old.status = 'in_review' and new.status = 'draft' then
    if not same then raise exception 'content cannot change while returning' using errcode = '42501'; end if;
  elsif old.status = 'in_review' and new.status = 'approved' then
    if not same then raise exception 'content cannot change while approving' using errcode = '42501'; end if;
    if new.approved_by is null or new.approved_at is null then raise exception 'approver and time required' using errcode = '22023'; end if;
    if new.approved_by = any (new.contributors) then raise exception 'nobody who prepared, edited or submitted a design may approve it' using errcode = '42501'; end if;
    if auth.uid() is not null and (new.approved_by is distinct from auth.uid() or not public.has_permission('design.approve')) then
      raise exception 'the approver recorded must be the signed-in user holding design.approve' using errcode = '42501';
    end if;
    err := public.design_contrast_error(new.tokens);
    if err is not null then raise exception 'cannot approve: %', err using errcode = '22023'; end if;
    if new.official_approved_by is not null then raise exception 'the institutional approval comes after the design approval' using errcode = '42501'; end if;
  elsif old.status = 'approved' and new.status = 'approved' then
    if not same or new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at then
      raise exception 'an approved revision is immutable' using errcode = '42501';
    end if;
    if old.official_approved_by is not null or new.official_approved_by is null or new.official_approved_at is null then
      raise exception 'only the first institutional approval can be recorded' using errcode = '42501';
    end if;
    if cardinality(new.official_fields) = 0 then raise exception 'this revision does not change the official identity' using errcode = '22023'; end if;
    if new.official_approved_by = any (new.contributors) or new.official_approved_by = new.approved_by then
      raise exception 'the institutional approval must come from someone who took no part and did not approve the design' using errcode = '42501';
    end if;
    if auth.uid() is not null and (new.official_approved_by is distinct from auth.uid() or not public.has_permission('design.approve_official')) then
      raise exception 'the institutional approver recorded must be the signed-in user holding design.approve_official' using errcode = '42501';
    end if;
  elsif old.status = 'approved' and new.status = 'retired' then
    if not same or new.approved_by is distinct from old.approved_by or new.official_approved_by is distinct from old.official_approved_by then
      raise exception 'retiring changes nothing but the status' using errcode = '42501';
    end if;
    if exists (select 1 from public.design_state where active_id = old.id) then raise exception 'a live identity cannot be retired' using errcode = '42501'; end if;
  else
    raise exception 'transition % → % is not allowed', old.status, new.status using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.design_state_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t public.design_themes%rowtype; err text;
begin
  if tg_op = 'DELETE' then raise exception 'the design state cannot be deleted' using errcode = '42501'; end if;
  select * into t from public.design_themes where id = new.active_id;
  if not found or t.status <> 'approved' then raise exception 'only an approved identity can be live' using errcode = '42501'; end if;
  if not t.builtin then
    if cardinality(public.design_official_fields(t.tokens, t.identity)) > 0
       and (t.official_approved_by is null or t.official_approved_by = any (t.contributors) or t.official_approved_by = t.approved_by) then
      raise exception 'this identity changes the official identity and needs the additional institutional approval before activation' using errcode = '42501';
    end if;
    err := public.design_contrast_error(t.tokens);
    if err is not null then raise exception 'cannot go live: %', err using errcode = '22023'; end if;
  end if;
  return new;
end $$;

create or replace function public.design_history_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin raise exception 'the activation history is append-only' using errcode = '42501'; end $$;
create or replace function public.design_truncate_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin raise exception 'design tables cannot be truncated' using errcode = '42501'; end $$;

drop trigger if exists design_themes_guard_t on public.design_themes;
create trigger design_themes_guard_t before insert or update or delete on public.design_themes for each row execute function public.design_themes_guard();
drop trigger if exists design_state_guard_t on public.design_state;
create trigger design_state_guard_t before insert or update or delete on public.design_state for each row execute function public.design_state_guard();
drop trigger if exists design_history_guard_t on public.design_history;
create trigger design_history_guard_t before update or delete on public.design_history for each row execute function public.design_history_guard();
drop trigger if exists design_themes_trunc_t on public.design_themes;
create trigger design_themes_trunc_t before truncate on public.design_themes for each statement execute function public.design_truncate_guard();
drop trigger if exists design_state_trunc_t on public.design_state;
create trigger design_state_trunc_t before truncate on public.design_state for each statement execute function public.design_truncate_guard();
drop trigger if exists design_history_trunc_t on public.design_history;
create trigger design_history_trunc_t before truncate on public.design_history for each statement execute function public.design_truncate_guard();

-- ───────── RLS: read with design.view; no direct writes for any client role ─────────
alter table public.design_themes enable row level security;
alter table public.design_state enable row level security;
alter table public.design_history enable row level security;
revoke all on public.design_themes, public.design_state, public.design_history from public, anon, authenticated;
grant select on public.design_themes, public.design_state, public.design_history to authenticated;
drop policy if exists design_themes_select on public.design_themes;
create policy design_themes_select on public.design_themes for select to authenticated using (public.is_active_user() and public.has_permission('design.view'));
drop policy if exists design_state_select on public.design_state;
create policy design_state_select on public.design_state for select to authenticated using (public.is_active_user() and public.has_permission('design.view'));
drop policy if exists design_history_select on public.design_history;
create policy design_history_select on public.design_history for select to authenticated using (public.is_active_user() and public.has_permission('design.view'));

-- ───────── functions the clients call ─────────
create or replace function public.design_actor(perm text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.has_permission(perm) then raise exception '% required', perm using errcode = '42501'; end if;
  return auth.uid();
end $$;
revoke all on function public.design_actor(text) from public, anon, authenticated;

create or replace function public.design_entry(me uuid, note text) returns jsonb
language sql stable set search_path = '' as $$ select jsonb_build_object('at', now(), 'by', me, 'note', note) $$;
revoke all on function public.design_entry(uuid, text) from public, anon, authenticated;

-- create a draft (p_id null) or edit an existing DRAFT; returns the id
create or replace function public.design_save(p_id text, p_name text, p_tokens jsonb, p_identity jsonb, p_notes text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.design_actor('design.manage');
  cur public.design_themes%rowtype; nid text; nm text := btrim(coalesce(p_name, '')); nt text := btrim(coalesce(p_notes, ''));
  tk jsonb := public.design_canonical(p_tokens);
begin
  if nm = '' or char_length(nm) > 80 or nm ~ '[<>]' then raise exception 'name required (up to 80 characters, no markup)' using errcode = '22023'; end if;
  if p_id is not null then
    select * into cur from public.design_themes where id = p_id for update;
    if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
    if cur.status <> 'draft' then raise exception 'only a draft is edited; create a new revision from an approved one' using errcode = '55000'; end if;
    update public.design_themes set name = nm, tokens = tk, identity = p_identity, notes = nt,
      contributors = (select array_agg(distinct x) from unnest(cur.contributors || me) x),
      revisions = cur.revisions || jsonb_build_array(public.design_entry(me, 'تعديل المسودة'))
      where id = p_id;
    nid := p_id;
  else
    nid := 'dsn_' || replace(gen_random_uuid()::text, '-', '');
    insert into public.design_themes (id, name, rev, status, tokens, identity, notes, created_by, contributors, revisions)
      values (nid, nm, 1, 'draft', tk, p_identity, nt, me, array[me], jsonb_build_array(public.design_entry(me, 'إنشاء مسودة')));
  end if;
  perform public.log_audit('design_save', 'design', nid, nm);
  return nid;
end $$;

-- a new draft that starts from an existing revision (the original is never touched)
create or replace function public.design_fork(p_id text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.manage'); p public.design_themes%rowtype; nid text; mx integer;
begin
  select * into p from public.design_themes where id = p_id;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if p.status = 'retired' then raise exception 'cannot build on a retired design' using errcode = '55000'; end if;
  select max(rev) into mx from public.design_themes where name = p.name;
  nid := 'dsn_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.design_themes (id, name, rev, parent_id, status, tokens, identity, notes, created_by, contributors, revisions)
    values (nid, p.name, mx + 1, p.id, 'draft', p.tokens, p.identity, p.notes, me, array[me],
            jsonb_build_array(public.design_entry(me, format('مراجعة جديدة مبنية على المراجعة %s', p.rev))));
  perform public.log_audit('design_fork', 'design', nid, p.name);
  return nid;
end $$;

create or replace function public.design_submit(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.manage'); t public.design_themes%rowtype;
begin
  select * into t from public.design_themes where id = p_id for update;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if t.status <> 'draft' then raise exception 'only a draft is submitted' using errcode = '55000'; end if;
  update public.design_themes set status = 'in_review', submitted_by = me,
    contributors = (select array_agg(distinct x) from unnest(t.contributors || me) x),
    revisions = t.revisions || jsonb_build_array(public.design_entry(me, 'رُفعت للاعتماد'))
    where id = p_id;
  perform public.log_audit('design_submit', 'design', p_id, t.name);
end $$;

create or replace function public.design_decide(p_id text, p_approve boolean, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.approve'); t public.design_themes%rowtype; nt text := btrim(coalesce(p_note, ''));
begin
  select * into t from public.design_themes where id = p_id for update;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if t.status <> 'in_review' then raise exception 'the design is not in review' using errcode = '55000'; end if;
  if p_approve and (me = any (t.contributors) or me = t.created_by) then
    raise exception 'nobody who prepared, edited or submitted a design may approve it' using errcode = '42501';
  end if;
  if not p_approve and nt = '' then raise exception 'a reason is required to return a design' using errcode = '22023'; end if;
  update public.design_themes set
    status = case when p_approve then 'approved' else 'draft' end,
    approved_by = case when p_approve then me end, approved_at = case when p_approve then now() end,
    revisions = t.revisions || jsonb_build_array(public.design_entry(me, case when p_approve then 'اعتماد' else 'إرجاع: ' || left(nt, 300) end))
    where id = p_id;
  perform public.log_audit(case when p_approve then 'design_approve' else 'design_return' end, 'design', p_id, t.name);
end $$;

-- the additional institutional approval for a change of the OFFICIAL identity; a different permission, held by no role by default
create or replace function public.design_approve_official(p_id text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.approve_official'); t public.design_themes%rowtype; nt text := btrim(coalesce(p_note, ''));
begin
  select * into t from public.design_themes where id = p_id for update;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if t.status <> 'approved' then raise exception 'the institutional approval comes after the design approval' using errcode = '55000'; end if;
  if cardinality(t.official_fields) = 0 then raise exception 'this revision does not change the official identity' using errcode = '22023'; end if;
  if t.official_approved_by is not null then raise exception 'the institutional approval was already given' using errcode = '55000'; end if;
  if me = any (t.contributors) or me = t.approved_by then
    raise exception 'the institutional approval must come from someone who took no part and did not approve the design' using errcode = '42501';
  end if;
  update public.design_themes set official_approved_by = me, official_approved_at = now(),
    revisions = t.revisions || jsonb_build_array(public.design_entry(me, 'اعتماد مؤسسي (' || array_to_string(t.official_fields, ', ') || ')' || case when nt <> '' then ': ' || left(nt, 300) else '' end))
    where id = p_id;
  perform public.log_audit('design_approve_official', 'design', p_id, t.name || ' — ' || array_to_string(t.official_fields, ', '));
end $$;

create or replace function public.design_activate(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.approve'); t public.design_themes%rowtype;
begin
  select * into t from public.design_themes where id = p_id;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if (select active_id from public.design_state) = p_id then raise exception 'this identity is already live' using errcode = '55000'; end if;
  update public.design_state set active_id = p_id;            -- the state guard enforces approved + institutional approval + contrast
  insert into public.design_history (theme_id, by, kind) values (p_id, me, 'activate');
  perform public.log_audit('design_activate', 'design', p_id, t.name);
end $$;

-- go back to the original or to a revision that was live before; same gates as activation, so it cannot be used to skip an approval
create or replace function public.design_restore(p_id text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.approve'); t public.design_themes%rowtype; why text := btrim(coalesce(p_reason, ''));
begin
  if why = '' then raise exception 'a restore reason is required' using errcode = '22023'; end if;
  if char_length(why) > 300 or why ~* '<[a-z!/][^>]*>|javascript:' then raise exception 'the restore reason is too long or contains markup' using errcode = '22023'; end if;
  select * into t from public.design_themes where id = p_id;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if t.status <> 'approved' then raise exception 'only an approved identity can be restored' using errcode = '55000'; end if;
  if not t.builtin and not exists (select 1 from public.design_history where theme_id = p_id) then raise exception 'this identity was never live' using errcode = '55000'; end if;
  if (select active_id from public.design_state) = p_id then raise exception 'this identity is already live' using errcode = '55000'; end if;
  update public.design_state set active_id = p_id;
  insert into public.design_history (theme_id, by, kind, reason) values (p_id, me, case when t.builtin then 'reset' else 'restore' end, why);
  perform public.log_audit('design_restore', 'design', p_id, t.name || ' — ' || why);
end $$;

create or replace function public.design_retire(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.design_actor('design.approve'); t public.design_themes%rowtype;
begin
  select * into t from public.design_themes where id = p_id for update;
  if not found then raise exception 'design not found' using errcode = 'P0002'; end if;
  if t.builtin then raise exception 'the original identity is never retired' using errcode = '42501'; end if;
  update public.design_themes set status = 'retired', revisions = t.revisions || jsonb_build_array(public.design_entry(me, 'سحب')) where id = p_id;
  perform public.log_audit('design_retire', 'design', p_id, t.name);
end $$;

revoke all on function public.design_save(text, text, jsonb, jsonb, text), public.design_fork(text), public.design_submit(text),
  public.design_decide(text, boolean, text), public.design_approve_official(text, text), public.design_activate(text),
  public.design_restore(text, text), public.design_retire(text) from public, anon;
grant execute on function public.design_save(text, text, jsonb, jsonb, text), public.design_fork(text), public.design_submit(text),
  public.design_decide(text, boolean, text), public.design_approve_official(text, text), public.design_activate(text),
  public.design_restore(text, text), public.design_retire(text) to authenticated;

-- ───────── what the public login/landing may know: the valid live identity, else the original ─────────
create or replace view public.public_design with (security_invoker = false) as
  with live as (
    select t.* from public.design_state s join public.design_themes t on t.id = s.active_id
    where t.status = 'approved' and (cardinality(t.official_fields) = 0 or t.official_approved_by is not null)
  ), pick as (
    select * from live union all select * from public.design_themes where builtin and not exists (select 1 from live)
  )
  select tokens, identity ->> 'orgName' as org_name, identity ->> 'unitName' as unit_name, identity ->> 'tagline' as tagline,
         identity ->> 'logo' as logo, identity ->> 'loginHeadline' as login_headline, identity ->> 'loginSubtitle' as login_subtitle
  from pick limit 1;
revoke all on public.public_design from public;
grant select on public.public_design to anon, authenticated;
