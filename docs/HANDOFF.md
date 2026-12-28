# Handoff (Claude Code <-> Codex)

Update this file at the end of every working session.

## Current state (2026-12-28, batch 24): read this first
- Product: one public site for two secretariats, a dashboard for each (`/app/unit`), a developer dashboard (`/app/control`), four switchable Three.js intros. The shared build starts empty.
- Preview (synthetic data): `/preview/`. Shared trial (real database): `/amanati/`, built from `develop` by `pages.yml` on `main` with `npm run build:live`.
- Shared database: Supabase project `hcpgepqaiqjwpnuzthqa`, migrations 0001-0016 applied, schema matched the tested local stack. Production `cjpdmewpzzjtogxyibro` is untouched and stays read-only.
- Waiting for the owner: the Auth settings in `DEPLOYMENT.md` (site URL, SMTP, Google, phone), then their own sign-up, then `select public.bootstrap_first_admin('<uuid>')`. Until then nobody else can register or be approved.
- Sign-in methods: e-mail, mobile number with a password (no SMS, so unverified), Google. The last two appear only when switched on at the server.
- Not tested on the hosted project: Google, sign-up, sign-in and uploads with a real account.
- Independent copy for another team: `bash scripts/handover.sh OUTPUT_DIR` (sources in `handover/`). To test it: `SCHEMA_FILE=OUTPUT_DIR/amanati-site/database/1-install.sql bash scripts/local-supabase/up.sh`.
- Checks: `cd app && npm run lint && npm run typecheck && npm run test:unit && npm run test:rls`; on a fresh stack each, `npm run test:real` and `npm run test:e2e:team`.
- Next code work: the screens in `NOT_SHARED` (`app/src/app/layouts.tsx`), invitations, real analytics.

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

## Update (2026-12-17)
- Owner decision: repo is **public** (free GitHub Pages). Do not commit anything internal: no backups, no data exports, no secrets.
- `reference/v1/` holds the V1 code and assets, read-only reference (source: `abdobadran11/hawamdiya-media`, which must not be modified).
  - V1 `intro.mp4` in that repo is broken (2 bytes); the real 2.5 MB video was recovered from git history (commit 4ec22f1).
  - V1 `logo.webp` is really a 148x148 JPEG, so it is saved as `logo.jpg`. Higher-resolution logo and cover were later supplied: see `assets/brand/`.
  - V1 uses tables `users, secretariats, episodes, expenses, complaints` and loads Supabase, Tailwind CDN and Cairo from CDNs.
- Pages: `main` deploys `site/` (stable). Preview/stable split is an open decision (Pages allows one site per repo).
- Supabase schema review: do NOT run it in public Actions logs/artifacts (public repo = world-readable). Run it from the Claude Code Web session with the token held as a private environment secret.

## Update (2026-12-17, session 2)
- Schema/RLS review **done** (read-only, via direct HTTPS to `api.supabase.com` using the Network Secret injected by the proxy; no token in env vars). Results: `docs/SUPABASE_REVIEW.md`. No DB changes made.
- Added `docs/V1_DATA_MODEL.md`: expected tables/columns/roles inferred from V1 code, plus RLS concerns to verify (self-assigned role/status on sign-up, client-side admin check).
- Logo/cover were supplied meanwhile (see Assets below). Pages preview/stable split still to be built.

## Owner decisions (2026-12-17)
- Repo stays **Public** (GitHub Pages + branch protection on the free plan). Re-evaluate hosting before storing anything sensitive. Never commit internal data, backups or secrets.
- `main` and `develop` are protected: PR + passing `check` required. Do not use admin bypass to skip tests.
- All work goes through `feature/*` / `fix/*` branches and PRs into `develop`; releases go `develop` -> `main` by PR.
- Two environments: **Preview** (synthetic data only) and **Stable** (not deployed without explicit owner approval). Preview/Stable split on Pages is still to be built.
- Supabase: read-only database review only; no schema/data changes, no dropped tables. Token lives in the Claude Code Web environment and in the protected GitHub environment `supabase-readonly`; never in untrusted workflows or logs.
- Do not block on missing logo/cover or missing Supabase access: build against an isolated synthetic dataset meanwhile and use V1 assets as placeholders.
- Full development runs in Claude Code Web (cloud), not on the owner's machine.
- Old repo `hawamdiya-media` is read-only reference.

## Assets received (2026-12-17)
- Logo (1254x1254) and cover (2056x765) added in `assets/brand/`. Still missing: transparent-background emblem (optional).
- `1000200258.mp4` from the owner is byte-identical (same SHA-256) to the V1 intro already in `reference/v1/intro.mp4` (720x1280, ~6 s).

## Update (2026-12-17, session 3)
- GitHub push restored; PR #5 (docs) targets `develop`, CI `check` passed.
- Next: build the Preview app skeleton against synthetic data (no live DB), then Preview/Stable Pages split; DB fixes (grants, profile trigger, per-role policies) go in as reviewed migrations only after owner approval.

## Update (2026-12-17, session 4 — V2 build)
- PR #6 (`feature/v2-foundation` -> `develop`): تطبيق V2 كاملًا في Preview + migrations مختبرة + CI + Pages workflow + وثائق الاستمرارية. `check` ناجح. الدمج في `develop` بعد نجاح `check` (بدون bypass). **لا دمج في `main`.**
- أين نبدأ: اقرأ `README.md` ثم `docs/PROGRESS.md` و`docs/BLOCKERS.md` و`docs/ROADMAP.md`. القواعد في `AGENTS.md`/`CLAUDE.md`.
- نقطة الاستكمال: (1) تحقق من نجاح نشر Preview بعد الدمج (`pages.yml`) وإن فشل فراجع BLOCKERS T1؛ (2) انتظر قرارات المالك B1–B7؛ (3) نفّذ طبقة بيانات Stable وmigrations الجداول الناقصة؛ (4) استكمل المحتوى والقوائم المذكورة في ROADMAP.
- لا تطبّق migrations على الإنتاج بدون موافقة صريحة. لا تنشر PDF ولا محتواها. لا واجهة شكاوى.
- أوامر: `cd app && npm ci && npm run lint && npm run typecheck && npm run test:unit && npm run test:rls && npm run build && npm run build:preview` ثم E2E بـ `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e -- --trace off`.
- حسابات Preview التجريبية: معرّفات مثل `u_mh@demo.invalid` (أمين الإعلام)، `u_sg` (الأمين العام)، `u_sb` (أمين الأمانة)؛ كلمة المرور `Demo#2026`؛ رمز 2FA التجريبي `123456` للقيادات. صناعية فقط ولا تُستخدم خارج Preview.
- PR #6 مدموج في `develop` (merge commit `048112a`). **نشر Pages فشل** (تشغيل بلا jobs): يلزم إجراء المالك الموصوف في `docs/BLOCKERS.md` T1، ثم Run workflow لـ «Deploy Pages». لا يوجد رابط Preview منشور حتى ذلك الحين؛ يمكن تجربة Preview محليًا: `cd app && npm ci && npm run build:preview && npx vite preview --mode preview`.

## Update (2026-12-17, session 4b — Pages fixed)
- السبب الحقيقي لفشل النشر: YAML غير صالح في `pages.yml` (PR #8 أصلحه + فحص YAML في CI + اختبار دخان على الرابط المنشور + إصلاح سباق إعادة التوجيه في الدخول/الخروج).
- Preview منشور ومختبر: https://abdobadran11.github.io/HAWAMDIYA-MEDIA-OS/preview/
- PR #9 (إلى main، بنية تحتية فقط، ينتظر مراجعة المالك): ينقل الـ workflow إلى main ليعمل النشر التلقائي بعد CI.

## Update (2026-12-17, session 5 — دفعتا 5 و6)
- مدموج في develop: PR #13 (0007 + مركز العرض)، #14 (روابط فيسبوك/منع التكرار)، #15 (إصلاح تحديثات PWA)، #16 (لوحات القيادات + بيانات غنية)، #17 (حقوق/تراخيص/SBOM/نسخ احتياطي: مسودات)، #18 (مركز الصفحة الرئيسية). PR #9 مدموج في main (بنية النشر فقط). النشر التلقائي بعد CI يعمل (workflow_run).
- الدفعة 6: ترحيل البيانات المحلية (`app/src/data/migrate.ts`)، migration 0008 مع رجوع واختبارات، اختبارات البنرات، تقوية E2E للترقية، تحديث الوثائق.
- الدفعة 7 منجزة في Preview: الدعوات والمرفوض (0009)، تحصين الدعوات واختبار ترقية PWA من إصدار منشور فعلي، توسيع CMS (0010). نقطة الاستكمال: تحليلات مجمّعة وعدّادات حقيقية ← مركز الإصدارات ← الوثائق القانونية ← Design System/Brand Studio ← الدعم والمساعدة ← ربط 0008 و0009 و0010 بالـ gateway.
- أي تغيير لشكل `DB` يجب أن يرفع `DB_VERSION` **ويضيف خطوة في `STEPS` داخل `localMigrate.ts` مع اختبار**؛ لا إعادة ضبط تلقائية.
- ملفات الوثائق في `docs/` لا في جذر المستودع. لا migrations على الإنتاج. Stable غير منشورة.
- الدفعة 8 (أ): أساس حماية الملكية الفكرية في `app/scripts/ip` و`app/tests/ip` والوثائق التسع (`docs/IP-PROTECTION.md` مدخل). تشغيل: `cd app && npm run ip -- <أمر>`؛ الأسرار (`IP_WM_SECRET`) والمفاتيح الخاصة خارج المستودع دائمًا. **ممنوع**: أي شيفرة اتصال بالمنزل أو بصمات أجهزة أو تغيير خصوصية المستودع قبل اعتماد المالك. نقطة الاستكمال: تحليلات مجمّعة وعدّادات حقيقية (0011) ← مركز المطوّر ← الوثائق القانونية ← Design System/Brand Studio/Design Lab ← الدعم ← ربط 0008–0010 بالـ gateway ← Clean Code.
- الدفعة 9 (أ): توقيع آمن (`sign-env`، تثبيت مفاتيح خارجي، فحص إصدار كامل)، فحوص CI (تاريخ Git، الحزمة العامة)، خطة المستودع الخاص، override لـglob، استقرار اختبار الوصولية (reduced-motion + انتظار حالة، لا `waitForTimeout`). **ينتظر المالك**: خطوات `RELEASE-SIGNING.md` 1–5، قرار قيد الخطة المجانية في `PRIVATE-REPO-MIGRATION.md §3`. نقطة الاستكمال: عدّادات حقيقية وتحليلات (0011) ← مركز المطوّر/الإصدارات ← وثائق قانونية ← Design System ← الدعم ← Evidence Vault/Access Audit (تصميم→خاص) ← ربط 0008–0010 بالـgateway.
- الدفعة 9 (ب): `scripts/ip/{vault,discover}.ts` + `tests/ip/{vault,discover,accuracy}.test.ts` + مركز المطوّر (`src/pages/app/Developer.tsx`, `src/core/vaultDemo.ts`, صلاحية `developer.view`). **قاعدة**: أي تغيير في خوارزمية تجزئة المخزن يجب أن يبقي اختبار التكافؤ `tests/core/developer.test.ts` ناجحًا. العتبات مجمّدة: لا تعدّلها إلا مع مجموعة محجوبة **جديدة** (انظر COPY-DETECTION). المراقبة الدورية للمستودع الخاص فقط.
- الدفعة 10 (أ): `supabase/migrations/…0011_analytics_counters.sql` (+ rollback + `tests/db/analytics.test.ts`)، `core/analytics.ts` و`data/analyticsClient.ts` (لا عميل مركّب)، `core/legal.ts` + `data/seedLegal.ts` + `pages/app/Legal.tsx` + `legal` في `actions.ts`، `DB_VERSION = 9` مع خطوة 8→9. **قاعدة**: لا يملك أي دور `legal.approve`؛ اختبار يحرس ذلك. المستودعان التجريبيان في حساب المالك (`hmos-trial-src` خاص، `hmos-trial-deploy` خاص حاليًا) وفيهما مشروع صناعي فقط.
- الدفعة 10 (ب): `scripts/ip/levels.ts` و`history.ts` (+ أوامر CLI) و`tests/ip/levels.test.ts`. ثوابت `levels.ts` مجمّدة (0.6/2/60/20): لا تُعدَّل إلا بمجموعة محجوبة جديدة. `ci.yml` لا يشغّل push لفروع الميزات: افتح PR لتبدأ الاختبارات. المستودعان التجريبيان: انظر `PRIVATE-REPO-TRIAL.md` و`FREE-DEPLOY-ALTERNATIVES.md`.
- الدفعة 14 (أ): مركز التحديثات الموسّع: `core/releases.ts` + `data/releaseNotes.json` (بيانات) + قسما «ما الجديد» و«حالة migrations» في `Updates.tsx`؛ لإضافة دفعة جديدة عدّل JSON (الترتيب من الأحدث، ويتحقق الاختبار من الملفات). التالي: الدعم والمساعدة وحالة النظام ← النسخ الاحتياطي والاستعادة ← ربط 0008–0012 بالـ gateway ← دليل العرض ← Clean Code.
- الدفعة 13: الأمين العام صاحب `design.approve_official` (Preview)؛ `ORDINARY_IDENTITY_FIELDS` تجعل أي حقل هوية جديد رسميًا افتراضيًا؛ `restore(id, reason)` بسبب إلزامي؛ 0012 عُدّلت في مكانها (غير مطبقة). T33 محسوم لـPreview.
- الدفعة 12: صلاحيات الهوية بقرار المالك (انظر `DESIGN-SYSTEM.md §3–4-ب`): `contributors` يمنع الاعتماد ممن شارك، `design.approve_official` (لا يملكها أي دور) للهوية الرسمية، `activationBlock` في `core/design.ts` يحكم التفعيل والاستعادة، migration `…0012_design_themes.sql` (+ rollback + `tests/db/design.test.ts`) تطبّق ذلك بمشغّلات. **للمالك**: تسمية صاحب `design.approve_official` وتأكيد قائمة الحقول الرسمية (T33). نقطة الاستكمال: مركز التحديثات الموسّع ← الدعم وحالة النظام ← النسخ الاحتياطي ← ربط 0008–0012 بالـ gateway ← دليل العرض ← Clean Code.
- الدفعة 11: الهوية البصرية. `app/src/core/design.ts` (نقي، لا يستورد إلا الأنواع)، `ui/ThemeScope.tsx`، `ui/designApply.ts`، `pages/app/Design.tsx` + `design/*`، `act.design.*`، مجموعتا `designThemes`/`designState` (DB_VERSION=10 + خطوة 9→10). القواعد: الهوية بيانات تُترجم إلى متغيّرات CSS فقط؛ المراجعة المعتمدة غير قابلة للتعديل؛ الاعتماد من غير المُعِدّ؛ التباين ≥ 4.5 شرط للرفع والاعتماد والتفعيل. أي لون جديد في الواجهة يُقرأ من متغيّر وله قيمة احتياطية تساوي الشكل الأصلي (اختبار يقارن `index.css` بالرموز). `npm run docs:screens` يولّد `SCREEN-MAP.md` ويفحصه CI. نقطة الاستكمال: مركز التحديثات الموسّع ← الدعم وحالة النظام ← النسخ الاحتياطي ← ربط 0008–0011 بالـ gateway (وmigration 0012 للهوية) ← دليل العرض ← Clean Code.

## Update (2026-12-19, batch 14b — support, help, system status)
- Done on `feature/support-help-status`: synthetic local ticket system (`core/support.ts`, `act.support.*`, `/app/support`), help centre (23 guides in `data/helpGuides.json`, only for functions that exist), system status page (measured / simulated / not connected), independent role `technical_support` (account `u_ts`). Local data schema v11 (`tickets`).
- Rules worth remembering: every ticket transition needs a reason; requesters see only their own tickets and never internal notes; tickets/replies containing secrets or national-id numbers are refused; reports are aggregates only; `ok` status is only ever produced by a real probe.
- Not done: server-side ticket tables (T34, 0013 deferred), backup & restore centre (next), full release history before batch 11, IP false-match investigation, 0008–0012 wiring, executive demo guide, leadership dashboards, Clean Code pass, final requirements matrix.
- Preview notifications/tickets are synthetic and are never sent to real people.

## Update (2026-12-23, batch 15 — backup & restore)
- Done on `feature/backup-restore`: `core/backup.ts` (envelope, SHA-256 checksum, verification, compat, restore preview), `core/sha256.ts`, `data/backupVault.ts` (own storage key `hmos.preview.backups`, 3 copies + 1 safety copy, read-back verified writes), `act.backup.*`, `/app/backup`, permissions `backup.view/verify/manage/restore`, local data v12 (`backups` log), measured "local backup" item on the status page, one help guide.
- Rules worth remembering: restore touches WORK keys only (never accounts/passwords/sessions/invitations/notifications/audit/backup log; governance keys — design, legal, consents — are archived in the file but never restored); media head only, reason mandatory, safety copy first (no safety copy → no restore), write failure rolls back; Preview accepts synthetic backups only; a crafted file cannot grant roles.
- Finding (T37): the IP detector's haystack guard is a hard cliff at 10x our size; our own growth moved `playwright-core/lib` from 10.3x to 9.5x and it became "probable". Algorithm/thresholds NOT changed; tests now use a padded host for the mechanism and an explicit KNOWN LIMIT test. Needs an independently evaluated fix (taper instead of cliff) in the IP review batch.
- Not done: central/server backups, encryption, Stable restore approval model (T36); updates-centre completion; IP false-match review; 0008–0012 wiring; demo guide; dashboards; Clean Code pass; final requirements matrix.

## Update (2026-12-24, batch 16 — updates centre completed)
- Done on `feature/updates-centre-complete`: `core/updates.ts` (history parsing/dedupe/summary/next step, `trustStatus`), `pwa.ts` records failed checks and register errors (kind `check_failed`), `Updates.tsx` has the trust card, error log with filter, and the full 22-batch release log (latest 8 by default). `releaseNotes.json` now holds batches 1–16.
- Rules worth remembering: a release is never shown as signed without a signature and never as "verified" by the browser (verification is in CI); the history read from the device is untrusted; one outage = one log line per 6 h; a later success does not erase an earlier failure; a test requires a release note for every batch heading in CHANGELOG.md.
- Not done: real signing (owner key), IP false-match review incl. T37, 0008–0012 wiring, demo guide, dashboards, Clean Code pass, final requirements matrix.

## Update (2026-12-24, batch 17 — T37 haystack taper)
- Done on `feature/ip-haystack-taper`: `haystackWeight` in `scripts/ip/similarity.ts` (structure weight 1 up to 5x, linear to 0 at 10x; exact/normalized/component never weighted down; thresholds untouched). Evaluated on 66 packages before/after: only `playwright-core` changed (0.345 probable → 0.039 none). Remaining limit documented in COPY-DETECTION.md and BLOCKERS T37.
- Not done: root fix (correct containment by chance-expected overlap vs size ratio) needs a new held-out set; migrations 0008–0012 wiring; demo guide; dashboards; Clean Code pass; final requirements matrix.

## Update (2026-12-24, batch 18 — 3D public interface)
- Done on `feature/site-3d`: `core/depth.ts` (pure tilt/parallax maths, `effectsEnabled`), `ui/depth.tsx` (`DepthStage`, `Coin3D`, `Tilt`, `Reveal`, `Effects3dToggle`), CSS under `/* 3D interface */` in `index.css`, home hero rebuilt as a depth stage, cards wrapped in `Tilt`, toggle in the public header.
- Rules: CSS transforms only (no WebGL/library); reduced motion always wins and disables the toggle; tilt only for a fine mouse; the cover image keeps its alt text (not aria-hidden); rim slices must stay strictly between the two faces; `.d3-content` position comes from the caller (a utility class would otherwise be overridden by the later unlayered CSS).
- Not done: 3D inside the internal app screens, measuring on a low-end device. Open: whether to extend it (owner decision).

## Update (2026-12-27, batch 19 — Drive links, unit isolation, real Supabase)
- Done on `feature/units-real-backend`: `core/links.ts` intake; migration 0010 amended (never applied anywhere); migration 0013 (two units) with rollback; `scripts/local-supabase/{up,down}.sh` runs a real throwaway stack; `npm run test:real` = two people, two sessions, over HTTP with supabase-js.
- Earlier notes said Docker/Postgres were unavailable in the cloud session. That was wrong: `dockerd &` starts it.
- Unit rules: a person's reach = rows in `unit_members`; both rows = central. A central person must put `unit` in the document. `shared` is written by central people only. Never widen a RESTRICTIVE policy to fix a failing flow.
- NEXT: (1) app: `unit` on documents and accounts, unit filter in the store, public page per unit; (2) wire `supabase-js` to login/sign-up/approval in the Stable-type build (`data/stable.ts`, `pages/Auth.tsx` still shows "not enabled"); approvals are NOT in `DOC_COLLECTIONS` and need mapping to `request_approval`/`decide_approval`; (3) SEO prerender. Hosting waits for the owner (T38).

## Update (2026-12-27, batch 20 — shared version client)
- Batch 19 merged (PR #40). This batch: `feature/team-backend-client`. Build: `VITE_STABLE_BACKEND=enabled VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… npx vite build --mode team --outDir dist-team`.
- Try it: `dockerd &`, `bash scripts/local-supabase/up.sh`, `cd app && npm run test:e2e:team` (fresh stack each run).
- Approvals are translated to RPCs in `data/approvalSync.ts`; ids are issued by the database, so the store reloads after an approval write.
- `NOT_SHARED` in `app/layouts.tsx` lists screens still local-only. Connect one, then remove it from the list.
- The first administrator: `select public.bootstrap_first_admin('<uuid>')` in the SQL editor. The first secretary-general can only be granted from the SQL editor as well: no screen may create leadership without leadership.
- NEXT: (1) hosted project: apply 0001–0013 to the NEW project only, never `cjpdmewpzzjtogxyibro`; (2) deploy path for the shared build, separate from `/preview/`; (3) Storage uploads; (4) public page per unit, SEO.
