# Handoff (Claude Code <-> Codex)

Update this file at the end of every working session.

## Rules
- Cloud only: GitHub (code, Actions, Pages) + Supabase Cloud. No local servers, no SSH to the owner's machine.
- Branches: `main` (stable), `develop` (integration), `feature/*`, `fix/*`, `release/*`. Never merge untested changes into `main`.
- No secrets in code, docs, chat or logs. Publishable key is not an admin key; the service role key never goes in the frontend.
- No changes to the existing Supabase database during Phase 0. Do not drop the `complaints` table or its data.
- Do not touch other repositories of the owner (V1 reference: `hawamdiya-media`).
- No paid services without owner approval.

## Phase 0 findings (2026-12-16)
- Repo created **private**. GitHub Pages on a private repo may need a paid plan: decision pending with owner.
- Supabase project `cjpdmewpzzjtogxyibro` reachable. Tables `users, secretariats, episodes, complaints, expenses, events` exist; anonymous access is denied by RLS.
- Columns, policies and roles are NOT yet reviewed: needs `SUPABASE_ACCESS_TOKEN` as a GitHub Actions secret (read-only review).
- Auth: email enabled, sign-up open, email confirmation required.

## Next
1. Owner adds Actions secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`.
2. Read-only schema/RLS review workflow.
3. Receive V1 code, logo and cover images from owner.
4. Decide Pages hosting (public repo vs paid plan vs alternative).
