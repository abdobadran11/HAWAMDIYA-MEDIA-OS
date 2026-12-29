# Handoff

Update "Current state" at the end of every working session. History is in `CHANGELOG.md`, `TEST-REPORT.md` and Git.

## Current state (2026-12-29, batch 32)
- Product: one public site for two secretariats, a dashboard for each (`/app/unit`), a developer dashboard (`/app/control`), four switchable Three.js intros. The shared build starts empty.
- Preview (synthetic data): `/preview/`. Shared trial (real database): `/amanati/`. Both are built from `develop` by `pages.yml` on `main` after CI passes; the shared one with `npm run build:live`.
- Shared database: Supabase project `hcpgepqaiqjwpnuzthqa`, migrations 0001-0018 applied. Production `cjpdmewpzzjtogxyibro` is untouched and stays read-only.
- Working on the hosted project: e-mail sign-up, the first administrator, Google sign-in with a real account. Phone sign-in is off because Supabase asks for a paid SMS provider.
- Waiting: a second administrator, because nobody may approve what they wrote; SMTP (`BLOCKERS.md` B11).
- Backups: the server keeps them (table `backups`, migration 0017), one a day when a manager opens the app. Uploaded files are not in them.
- Not tested on the hosted project: a second person's registration, approval or invitation, file uploads, a restore.
- Google answers the site directly when `googleClientId` is in `app/live.config.json`; without it, through the server. The `/amanati/` address must stay in the Google client's redirect URIs.
- The repository moved from the owner's account to the organization `humatalwatan` on 2026-12-29. Live address: `https://humatalwatan.github.io/HAWAMDIYA-MEDIA-OS/`. The old Pages address is dead; do not use it.
- Site owner: one account (`users.is_owner`, migration 0018) that nobody else can suspend or change. Handing the whole project over: `OWNERSHIP-TRANSFER-AR.md`.
- Independent copy for another team: `bash scripts/handover.sh OUTPUT_DIR` (sources in `handover/`). To test it: `SCHEMA_FILE=OUTPUT_DIR/amanati-site/database/1-install.sql bash scripts/local-supabase/up.sh`.
- Next code work: `ROADMAP.md`.

## Commands
- In `app/`: `npm run lint`, `typecheck`, `test:unit`, `test:rls`, `build:preview`, then `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e -- --trace off`.
- Real stack: `dockerd &`, `bash scripts/local-supabase/up.sh`, then `npm run test:real` or `npm run test:e2e:team`. Each needs a fresh stack.
- Generated files: `npm run db:gen`, `docs:permissions`, `docs:screens`. CI fails if they differ.
- Preview accounts are synthetic (`u_mh@demo.invalid` and others, listed on the sign-in page).

## Rules
- Branches: `feature/*`, `fix/*` or `refactor/*` -> PR into `develop` -> `main` by PR with the owner's approval. `check` is required on both. No admin bypass.
- The repository is public: no secrets, exports, backups or internal documents. No paid services without the owner's approval.
- Production Supabase: read-only. Do not drop `complaints`. Do not touch the owner's other repositories (V1: `hawamdiya-media`).
- Stable is not published without the owner's explicit approval.

## Rules worth remembering
- **Actions** live in `app/src/data/actions/`, one file per area; `kit.ts` holds what they share. Every action calls `st.require(permission)`.
- **Local data**: any change to the shape of `DB` raises `DB_VERSION` and adds a tested step to `STEPS` in `localMigrate.ts`. Never reset silently.
- **Units**: a person's reach is their rows in `unit_members`; both rows = central. A central person must put `unit` in the document. `shared` is written by central people only. Never widen a RESTRICTIVE policy to fix a failing flow.
- **Approvals** go through database functions (`data/approvalSync.ts`); ids come from the database, so the store reloads after a write.
- **Leadership**: the first administrator and the first secretary-general are granted from the SQL editor only.
- **`NOT_SHARED`** in `app/src/app/layouts.tsx` lists screens still local-only. Connect one, then remove it from the list.
- **Design**: `core/design.ts` imports types only. A new identity field is official unless `ORDINARY_IDENTITY_FIELDS` says otherwise. Contributors cannot approve.
- **Legal**: no role holds `legal.approve`; a test guards that.
- **Backup**: restore touches work data only, needs a reason, makes a safety copy first, deletes nothing, and never brings anything back approved or published. A new `app_docs` collection with an approval needs its own rule in `restore_backup()`.
- **Invitations**: bound to an e-mail address. A role that manages accounts never activates from a link alone.
- **Support**: a requester sees only their own tickets and never internal notes. `ok` on the status page comes only from a real probe.
- **Copy detection**: thresholds in `scripts/ip/levels.ts` are frozen; changing them needs a new held-out set.
- **Releases**: every batch heading in `CHANGELOG.md` needs an entry in `app/src/data/releaseNotes.json`; a test checks it. Never show a release as signed without a signature.
- **3D effects**: reduced motion always wins.
- **IP protection**: no phoning home, device fingerprints or hidden identifiers. `IP_WM_SECRET` and private keys stay outside the repository.
