# V1 data model (inferred from `reference/v1/index.html`)

Derived from the V1 client code only. The live Supabase schema, RLS policies and
roles are **not yet verified** (see HANDOFF.md). Treat this as expectations to
check against the real database, not as truth.

## Tables and columns the V1 client touches
| Table | Columns used | Operations |
|---|---|---|
| `users` | `id` (= auth user id), `name`, `title`, `role`, `status`, `created_at` | select own row; insert own row on sign-up; admin selects all, updates `status` and `role` |
| `secretariats` | `id`, `name`, `category`, `head_name` | select (also anonymous public page), insert |
| `episodes` | `id`, `title`, `status`, `shoot_date`, `drive_folder_url` | select (also public), insert |
| `complaints` | `id`, `citizen_name`, `platform`, `details`, `status` | public insert (default status `جديدة`), select, count |
| `expenses` | `id`, `category`, `amount`, `funding_source` | select, insert |
| `events` | not used by V1 | exists in the live DB |

## Roles and statuses
- Roles: `admin`, `producer`, `moderator`, `editor`, `crew`, `trainee`.
- Sign-up creates `role = moderator`, `status = pending`; statuses seen: `pending`, `banned`, active (value to confirm).
- Admin tab is shown when `role === 'admin'`.

## Concerns to check against the live RLS (V1 behaviour)
1. **Sign-up inserts the `users` row from the browser with a chosen `role`/`status`.** If RLS lets a user set these themselves, anyone can self-promote. V2 should create the profile in a trigger on `auth.users` and forbid client writes to `role`/`status`.
2. **Role/status changes are plain client updates.** Policies must restrict them to admins.
3. **Anonymous complaint insert** is attempted by the public form; with RLS denying anon access it fails (V1 shows a fallback message). Decide the intended public behaviour for V2.
4. Admin check is client-side only; every sensitive read/write must be enforced by RLS.
5. `expenses.amount` is sent as a string from the form input; use a numeric type and validate.
