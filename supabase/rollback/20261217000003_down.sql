-- Rollback of 0003: restores the V1 policies exactly as reviewed (any ACTIVE user can do anything on the content tables).
-- NOTE: this REOPENS the weaknesses recorded in docs/SUPABASE_REVIEW.md. Use only to return to the pre-V2 state.
drop view if exists public.public_secretariat_directory;
drop view if exists public.public_episodes;
do $$
declare t text; p record;
begin
  foreach t in array array['secretariats', 'episodes', 'complaints', 'expenses', 'events', 'gear_items', 'guest_sheets'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop execute format('drop policy %I on public.%I', p.policyname, t); end loop;
    execute format('alter table public.%I no force row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_active_user()) with check (public.is_active_user())', t || '_all', t);
  end loop;
end $$;
alter table public.expenses drop constraint if exists expenses_status_check;
alter table public.expenses drop constraint if exists expenses_amount_positive;
-- additive columns (public_listed, is_public, release_url, requested_by, status) are kept: they hold no secrets and dropping them loses data.
