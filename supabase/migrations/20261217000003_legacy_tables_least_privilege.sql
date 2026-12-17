-- 0003 — Replace the broad "any active user can do anything" policies on the legacy tables with per-permission policies.
-- Legacy tables and their data are PRESERVED, including public.complaints (no UI in V2; closed to the API until the owner decides).
-- Depends on 0001/0002. NOT applied to production.

-- drop every existing policy on the legacy tables (they were: FOR ALL to authenticated using is_active_user())
do $$
declare t text; p record;
begin
  foreach t in array array['secretariats', 'episodes', 'complaints', 'expenses', 'events', 'gear_items', 'guest_sheets'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- additive columns needed by the least-privilege model
alter table public.secretariats add column if not exists public_listed boolean not null default false;
alter table public.episodes add column if not exists is_public boolean not null default false;
alter table public.episodes add column if not exists release_url text;
alter table public.expenses add column if not exists requested_by uuid references public.users(id) default auth.uid();
alter table public.expenses add column if not exists status text not null default 'draft';
alter table public.expenses drop constraint if exists expenses_status_check;
alter table public.expenses add constraint expenses_status_check check (status in ('draft', 'pending', 'approved', 'rejected', 'paid'));
alter table public.expenses drop constraint if exists expenses_amount_positive;
alter table public.expenses add constraint expenses_amount_positive check (amount > 0 and amount < 10000000) not valid;

-- ───────── secretariats ─────────
create policy secretariats_read on public.secretariats for select to authenticated using (public.has_permission('kb.read_internal'));
create policy secretariats_write on public.secretariats for insert to authenticated with check (public.has_permission('kb.manage'));
create policy secretariats_update on public.secretariats for update to authenticated using (public.has_permission('kb.manage')) with check (public.has_permission('kb.manage'));
grant select, insert, update on public.secretariats to authenticated;

-- ───────── episodes ─────────
create policy episodes_read on public.episodes for select to authenticated using (public.has_permission('podcast.view'));
create policy episodes_insert on public.episodes for insert to authenticated with check (public.has_permission('podcast.manage'));
create policy episodes_update on public.episodes for update to authenticated using (public.has_permission('podcast.manage')) with check (public.has_permission('podcast.manage'));
grant select on public.episodes to authenticated;
-- column-level grants: clients can never write is_public / release_url / approved_by.
-- Publication happens only through public.publish_episode() (0004) once the approval chain is complete.
grant insert (title, status, shoot_date, drive_folder_url, secretariat_id, publish_date) on public.episodes to authenticated;
grant update (title, status, shoot_date, drive_folder_url, secretariat_id, publish_date) on public.episodes to authenticated;

-- ───────── expenses (financial data) ─────────
create policy expenses_read on public.expenses for select to authenticated
  using (public.has_permission('finance.view') or (requested_by = auth.uid() and public.has_permission('finance.view_own')));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (requested_by = auth.uid() and status = 'draft' and (public.has_permission('finance.request') or public.has_permission('finance.manage')));
create policy expenses_update on public.expenses for update to authenticated
  using (public.has_permission('finance.manage') or (requested_by = auth.uid() and status in ('draft', 'rejected') and public.has_permission('finance.request')))
  with check (public.has_permission('finance.manage') or (requested_by = auth.uid() and status in ('draft', 'pending') and public.has_permission('finance.request')));
grant select, insert, update on public.expenses to authenticated;
-- no DELETE for anybody through the API: financial records are corrected, not erased

-- ───────── events ─────────
create policy events_read on public.events for select to authenticated using (public.has_permission('calendar.view'));
create policy events_insert on public.events for insert to authenticated with check (public.has_permission('calendar.manage'));
create policy events_update on public.events for update to authenticated using (public.has_permission('calendar.manage')) with check (public.has_permission('calendar.manage'));
create policy events_delete on public.events for delete to authenticated using (public.has_permission('calendar.manage'));
grant select, insert, update, delete on public.events to authenticated;

-- ───────── gear ─────────
create policy gear_read on public.gear_items for select to authenticated using (public.has_permission('gear.view'));
create policy gear_insert on public.gear_items for insert to authenticated with check (public.has_permission('gear.manage'));
create policy gear_update on public.gear_items for update to authenticated using (public.has_permission('gear.manage')) with check (public.has_permission('gear.manage'));
grant select, insert, update on public.gear_items to authenticated;

-- ───────── guest sheets (personal data of guests) ─────────
create policy guests_read on public.guest_sheets for select to authenticated using (public.has_permission('podcast.manage'));
create policy guests_insert on public.guest_sheets for insert to authenticated with check (public.has_permission('podcast.manage'));
create policy guests_update on public.guest_sheets for update to authenticated using (public.has_permission('podcast.manage')) with check (public.has_permission('podcast.manage'));
grant select, insert, update on public.guest_sheets to authenticated;

-- ───────── complaints: data kept, API access closed (RLS forced, no policy, no grant) ─────────
comment on table public.complaints is 'Preserved from V1. V2 has no complaints UI. No API access until the owner decides the intended behaviour.';

-- ───────── public views: whitelisted columns of explicitly approved rows only ─────────
create or replace view public.public_secretariat_directory with (security_barrier = true) as
  select id, name, category from public.secretariats where public_listed;
create or replace view public.public_episodes with (security_barrier = true) as
  select id, title, release_url from public.episodes where is_public and approved_by is not null and release_url is not null;
grant select on public.public_secretariat_directory, public.public_episodes to anon, authenticated;
