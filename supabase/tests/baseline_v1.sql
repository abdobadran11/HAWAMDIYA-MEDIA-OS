-- Test-only baseline: a faithful RECONSTRUCTION of the V1 database as reviewed read-only (see docs/SUPABASE_REVIEW.md).
-- It is NOT a dump of production and contains no real data. It lets CI run the V2 migrations against the same starting shape.

-- Supabase platform stubs
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, phone text, raw_user_meta_data jsonb not null default '{}'::jsonb, email_confirmed_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- V1 tables
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  name text, title text, phone text, is_2fa_enabled boolean default false,
  role text not null default 'moderator' check (role in ('admin','producer','crew','editor','moderator','trainee')),
  status text not null default 'pending' check (status in ('pending','active','banned')),
  created_at timestamptz default now()
);
create table public.secretariats (id bigint generated always as identity primary key, name text not null, category text, head_name text, phone text, media_status text);
create table public.episodes (id bigint generated always as identity primary key, title text not null, status text, shoot_date date, drive_folder_url text, secretariat_id bigint references public.secretariats(id), publish_date date, approved_by uuid references public.users(id));
create table public.complaints (id bigint generated always as identity primary key, citizen_name text, platform text, details text, status text default 'جديدة', assigned_secretariat_id bigint references public.secretariats(id) on delete set null, resolved_at timestamptz, created_at timestamptz default now());
create table public.expenses (id bigint generated always as identity primary key, category text, amount numeric, funding_source text, expense_date date default current_date, receipt_url text);
create table public.events (id bigint generated always as identity primary key, name text, event_date date, location text, checklist_before jsonb default '[]', checklist_during jsonb default '[]', checklist_after jsonb default '[]');
create table public.gear_items (id bigint generated always as identity primary key, name text, category text, condition text, assigned_to uuid references public.users(id));
create table public.guest_sheets (id bigint generated always as identity primary key, episode_id bigint unique references public.episodes(id) on delete cascade, display_name text, official_title text, top_3_points text[], consent_signed boolean default false, signed_at timestamptz);

-- V1 helper functions (SECURITY DEFINER, no search_path, executable by anon: the reviewed weakness)
create function public.is_active_user() returns boolean language sql security definer stable as $$ select exists (select 1 from public.users where id = auth.uid() and status = 'active') $$;
create function public.is_admin() returns boolean language sql security definer stable as $$ select exists (select 1 from public.users where id = auth.uid() and role = 'admin' and status = 'active') $$;

-- V1 policies (reviewed): any active user can do anything on content tables; users insert-own without column limits
alter table public.users enable row level security;
create policy users_insert_own on public.users for insert to authenticated with check (auth.uid() = id);
create policy users_select on public.users for select to authenticated using (id = auth.uid() or public.is_admin());
create policy users_update_admin on public.users for update to authenticated using (public.is_admin());
do $$ declare t text; begin
  foreach t in array array['secretariats','episodes','complaints','expenses','events','gear_items','guest_sheets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_active_user()) with check (public.is_active_user())', t || '_all', t);
  end loop;
end $$;

-- grants as found: only REFERENCES/TRIGGER/TRUNCATE (no DML grants), TRUNCATE included
grant references, trigger, truncate on all tables in schema public to anon, authenticated;
