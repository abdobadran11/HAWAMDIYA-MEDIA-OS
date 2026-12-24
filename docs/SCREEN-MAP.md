# خريطة الشاشات والاعتماديات (SCREEN-MAP)

> مولَّد تلقائيًا من `app/src/App.tsx` ومصادر الصفحات (`npm run docs:screens`). لا تعدّله يدويًا؛ يفشل CI إن اختلف عن الكود.

## الشاشات العامة
| المسار | الشاشة | الملف | الصلاحية | وحدات المنطق (core) التي تعتمد عليها |
|---|---|---|---|---|
| `/` | Home | `src/pages/public/pages` | — | `content`، `site` |
| `/about` | About | `src/pages/public/pages` | — | `content`، `site` |
| `/news` | News | `src/pages/public/pages` | — | `content`، `site` |
| `/news/:id` | ContentDetail | `src/pages/public/pages` | — | `content`، `site` |
| `/events` | Events | `src/pages/public/pages` | — | `content`، `site` |
| `/events/:id` | ContentDetail | `src/pages/public/pages` | — | `content`، `site` |
| `/gallery` | Gallery | `src/pages/public/pages` | — | `content`، `site` |
| `/videos` | Videos | `src/pages/public/pages` | — | `content`، `site` |
| `/documents` | Documents | `src/pages/public/pages` | — | `content`، `site` |
| `/podcast` | PodcastPublic | `src/pages/public/pages` | — | `content`، `site` |
| `/podcast/:id` | PodcastEpisodePublic | `src/pages/public/pages` | — | `content`، `site` |
| `/org` | OrgPublic | `src/pages/public/pages` | — | `content`، `site` |
| `/directory` | DirectoryPublic | `src/pages/public/pages` | — | `content`، `site` |
| `/calendar` | CalendarPublic | `src/pages/public/pages` | — | `content`، `site` |
| `/stats` | StatsPublic | `src/pages/public/pages` | — | `content`، `site` |
| `/login` | Login | `src/pages/Auth` | — | `invitations`، `roles` |
| `/invite/:id` | AcceptInvite | `src/pages/Auth` | — | `invitations`، `roles` |

## شاشات التطبيق (تتطلب تسجيل دخول)
| المسار | الشاشة | الملف | الصلاحية | وحدات المنطق (core) التي تعتمد عليها |
|---|---|---|---|---|
| `/app` | Dashboard | `src/pages/app/Dashboard` | حساب نشط | `approvals`، `calendar`، `finance`، `gear`، `podcast`، `roles`، `tasks` |
| `/app/search` | SearchPage | `src/pages/app/Search` | حساب نشط | — |
| `/app/notifications` | Notifications | `src/pages/app/Notifications` | حساب نشط | `types` |
| `/app/profile` | Profile | `src/pages/app/Profile` | حساب نشط | `roles` |
| `/app/demo` | Demo | `src/pages/app/Demo` | حساب نشط | `roles` |
| `/app/updates` | Updates | `src/pages/app/Updates` | حساب نشط | `releases`، `updates` |
| `/app/legal` | Legal | `src/pages/app/Legal` | `legal.view` | `legal` |
| `/app/support` | Support | `src/pages/app/Support` | `support.view` | `roles`، `support`، `types` |
| `/app/backup` | Backup | `src/pages/app/Backup` | `backup.view` | `backup` |
| `/app/help` | Help | `src/pages/app/Help` | `support.view` | `help` |
| `/app/status` | Status | `src/pages/app/Status` | `support.view` | `backup`، `status` |
| `/app/design` | Design | `src/pages/app/Design` | `design.view` | `design` |
| `/app/developer` | Developer | `src/pages/app/Developer` | `developer.view` | `vaultDemo` |
| `/app/site` | Site | `src/pages/app/Site` | `site.manage` أو `content.approve` | `analytics`، `site` |
| `/app/approvals` | Approvals | `src/pages/app/Approvals` | `approvals.view_own` أو `approvals.view_all` | `approvals`، `roles`، `types` |
| `/app/decisions` | Decisions | `src/pages/app/Decisions` | `decisions.view` | — |
| `/app/plans` | Plans | `src/pages/app/Plans` | `plans.view` | `approvals`، `finance`، `types` |
| `/app/tasks` | Tasks | `src/pages/app/Tasks` | `tasks.view_own` | `tasks`، `types` |
| `/app/podcast` | Podcast | `src/pages/app/Podcast` | `podcast.view` | `approvals`، `finance`، `podcast`، `types` |
| `/app/calendar` | CalendarPage | `src/pages/app/Calendar` | `calendar.view` | `approvals`، `calendar`، `checklists`، `report`، `types` |
| `/app/messages` | Messages | `src/pages/app/Messages` | `messages.view` | `types` |
| `/app/cms` | Cms | `src/pages/app/Cms` | `content.read_drafts` | `approvals`، `content`، `links`، `types` |
| `/app/finance` | Finance | `src/pages/app/Finance` | `finance.view` أو `finance.view_own` | `approvals`، `finance`، `report` |
| `/app/gear` | Gear | `src/pages/app/Gear` | `gear.view` | `gear`، `types` |
| `/app/archive` | ArchivePage | `src/pages/app/Archive` | `archive.view` | `arabic`، `archive` |
| `/app/kb` | Kb | `src/pages/app/Kb` | `kb.read_internal` | `arabic`، `types` |
| `/app/team` | Team | `src/pages/app/Team` | `team.view` أو `training.view` | `roles`، `tasks` |
| `/app/reports` | Reports | `src/pages/app/Reports` | `reports.view` | `report` |
| `/app/admin` | Admin | `src/pages/app/Admin` | `accounts.review` أو `audit.view` | `invitations`، `roles` |

## اتجاه الاعتماديات بين الطبقات (يفرضه اختبار `tests/architecture.test.ts`)
```
core  ←  data  ←  app (context, layouts)  ←  ui  ←  pages
```
- `core`: قواعد العمل النقية؛ لا تستورد من data/app/ui/pages (يُستثنى استيراد نوع `DB` فقط).
- `data`: المخزن والإجراءات والمحددات؛ لا تستورد من app/ui/pages.
- `ui` و`app`: لا تستوردان `pages`.
- **الهوية البصرية** (`core/design.ts`, `ui/ThemeScope.tsx`, `ui/designApply.ts`, `pages/app/design/*`) منفصلة: `core/design.ts` لا يستورد سوى أنواع المعرّفات والتواريخ، وأي وحدة منطق أخرى لا تستورد منه، وشاشات التصميم لا تصل إلى طبقة البيانات إلا عبر سياق التطبيق.

## البيانات المحلية لكل شاشة
تُقرأ الشاشات من `useApp().db` (لقطة Preview الصناعية) وتكتب عبر `act.*` فقط؛ كل إجراء يستدعي `require(permission)` أولًا. الشاشات العامة تقرأ من `data/selectors.ts` (قوائم بيضاء) لا من `db` مباشرة.
