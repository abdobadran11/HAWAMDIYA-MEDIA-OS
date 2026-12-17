# Supabase read-only review (2026-12-17)

Method: read-only metadata queries via the Supabase Management API, run from the private Claude Code Web session. No schema or data was changed. No row contents, emails or tokens were read or stored here; only structure and aggregate counts.

## Verified structure (schema `public`)
Eight tables, all with RLS enabled (not forced): `users`, `secretariats`, `episodes`, `complaints`, `expenses`, `events`, `gear_items`, `guest_sheets`.
- Beyond V1 usage: `secretariats.phone/media_status`; `episodes.secretariat_id/publish_date/approved_by`; `complaints.assigned_secretariat_id/resolved_at`; `expenses.expense_date/receipt_url`; `users.phone/is_2fa_enabled`; `events` (name, event_date, location, 3 jsonb checklists); `gear_items` (name, category, condition, assigned_to); `guest_sheets` (episode_id unique, display_name, official_title, top_3_points, consent_signed, signed_at).
- `users`: `id uuid` FK -> `auth.users` (cascade), `role` CHECK in (admin, producer, crew, editor, moderator, trainee), `status` CHECK in (pending, active, banned), defaults `moderator` / `pending`.
- Non-user tables use `bigint generated always as identity`; `expenses.amount` is `numeric`.
- FKs: `episodes.secretariat_id`, `complaints.assigned_secretariat_id` (SET NULL), `guest_sheets.episode_id` (CASCADE, unique).
- Helper functions `is_active_user()` and `is_admin()` are `SECURITY DEFINER`.
- No triggers. All tables were empty at review time; `auth.users` had 1 account and no matching `users` profile row.

## Policies
- Content tables: one `FOR ALL` policy for role `authenticated` gated by `is_active_user()` (any active user, any role, can read/write/delete).
- `users`: insert own row (`auth.uid() = id`, no column restriction), select own-or-admin, update admin-only. No delete policy.

## Findings to address in V2 (as migrations, after owner approval)
1. **Table privileges:** `anon` and `authenticated` currently have no SELECT/INSERT/UPDATE/DELETE on any table (only REFERENCES/TRIGGER/TRUNCATE), so the API denies everything regardless of RLS. Needed grants must be added deliberately per table and role.
2. **Self-assigned role/status:** the `users` insert policy does not restrict `role`/`status`. Once grants exist, a new user could insert themselves as active admin. Replace with an `auth.users` trigger that creates the profile as `moderator`/`pending`, and drop client insert.
3. **No role separation:** every active user, including `trainee`, can edit/delete everything including `expenses`. V2 needs per-role policies.
4. **Profile bootstrap:** no trigger exists, so a new sign-up has no profile row until the client inserts one; the first admin must be created deliberately.
5. **Public complaints:** no policy allows anonymous submission. Decide the intended behaviour (e.g. insert-only for `anon` with column limits and rate limiting).
6. Helper functions are executable by `anon`; revoke and set `search_path`.
7. `TRUNCATE` is granted to `anon`/`authenticated` at table level (not reachable via the REST API, but remove it).
