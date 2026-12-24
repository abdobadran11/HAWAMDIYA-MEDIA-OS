# مصفوفة التتبع (REQUIREMENTS-TRACEABILITY)

الأعمدة: المتطلب ← المستند والصفحة (انظر `DOCUMENTS-STUDY.md` للرموز؛ كل المحتوى المرجعي في **الصفحة 2** من كل ملف) ← الوظيفة البرمجية ← الاختبار ← الحالة.
الحالة: ✅ منفَّذ ومختبر (Preview) · 🟡 جزئي · ⬜ غير منفَّذ. «مستوى المطابقة: موضوع» (انظر منهج الدراسة).

## أ) من المستندات
| المتطلب (موضوع) | المستند / ص | الوظيفة البرمجية | الاختبار | الحالة |
|---|---|---|---|---|
| مراحل إنتاج الحلقة وسير الأسبوع | CORE-01, SUB-01 / 2 | `core/podcast.ts` (23 مرحلة مرتبطة بمسؤول وموعد) + `pages/app/Podcast.tsx` | `tests/core/workflows.test.ts`، E2E `workflows.spec.ts` | ✅ |
| لا نشر دون اعتماد نهائي | CORE-02 / 2 | `approvals.ts` + `publish_episode` (SQL) + منع النشر قبل الاعتماد | `approvals.test.ts`، `rls.test.ts` | ✅ |
| أدوار فريق الإعلام وتسلسلها | CORE-02, SUB-02 / 2 | `core/roles.ts` | `rbac.test.ts`، `rls.test.ts` (parity) | 🟡 (5 موثّقة + باقي افتراض) |
| قائمة تغطية الفعالية (قبل/أثناء/بعد) | CORE-03, SUB-03 / 2 | `core/checklists.ts` (قالب بمواعيد مشتقة من الفعالية) + `calendar.applyChecklist/toggleChecklist` + تطبيق تلقائي عند إنشاء فعالية | `checklists.test.ts` | ✅ |
| الأفكار الإبداعية | CORE-04, SUB-04 / 2 | حقول اقتراح الحلقة/المحتوى فقط | — | 🟡 |
| خطة 6 أشهر | CORE-05, SUB-05 / 2 | `Plans.tsx` + أنواع الخطط (سنوية…تدريب) | `actions.test.ts` | 🟡 |
| سيناريوهات الحلقات | CORE-06, SUB-06 / 2 | مرحلة «السيناريو» في `podcast.ts` | `workflows.test.ts` | 🟡 (بلا نصوص) |
| دليل الهيكل التنظيمي | CORE-07, SUB-07 / 2 | وحدة الدليل `Kb.tsx` + `content.ts` + محرك بحث عربي `arabic.ts` | `search-reports.test.ts` | 🟡 |
| دعوة رسمية | CORE-08, SUB-08 / 2 | `Messages.tsx` قوالب (حالة «تم الإرسال» لا تُعرض إلا بتكامل فعلي) | `actions.test.ts` | ✅ |
| سيناريو التيزر | CORE-09, SUB-09 / 2 | — | — | ⬜ |
| استمارة ضيف وموافقة | COMP-10 / 2 | `guest_sheets` (V1) + مرحلة «ملف الضيف» + حماية RLS | `rls.test.ts` | 🟡 |
| كابشن وهاشتاجات | COMP-11 / 2 | مقال دليل (قالب + أوقات نشر + قاعدة الريلز) | — | 🟡 (محتوى فقط) |
| إدارة الأزمات والمودريشن | COMP-12 / 2 | مقال دليل «مصفوفة التعامل مع التعليقات» | — | 🟡 (محتوى فقط؛ لا واجهة شكاوى) |
| مؤشرات شهرية | COMP-13 / 2 | `core/report.ts` + `Reports.tsx` | `search-reports.test.ts` | 🟡 |
| هوية وضوابط المونتاج | COMP-14 / 2 | تصميم الواجهة (ملاحظة تعارض #1) | — | 🟡 |
| بروتوكول الأرشفة السحابية | COMP-15 / 2 | `core/archive.ts` (مجلدات/وسوم/إصدارات/سلة) | `workflows.test.ts`، `rls.test.ts` | ✅ |
| قالب التقرير الشهري | COMP-16 / 2 | تقرير شهري في `reports.ts` | `search-reports.test.ts` | ✅ |
| بنك محتوى الطوارئ | COMP-17 / 2 | مقال دليل | — | 🟡 (محتوى فقط) |
| قائمة المعدات | COMP-18 / 2 | `core/gear.ts` + `Gear.tsx` + قالب «فحص المعدات قبل التصوير» | `workflows.test.ts`, `checklists.test.ts` | ✅ |
| ضوابط تحريرية وقانونية | COMP-19 / 2 | تحقق الروابط والمراجعة قبل النشر في CMS | `workflows.test.ts` | 🟡 |
| تقويم تحريري | COMP-20 / 2 | `core/calendar.ts` + ICS + `OCCASIONS` وإضافتها للتقويم | `workflows.test.ts`, `checklists.test.ts`, E2E | ✅ (الدينية يدوية لتغير تواريخها) |
| العلاقات الإعلامية المحلية | COMP-21 / 2 | مقال دليل (هيكل السجل بلا بيانات اتصال) | — | 🟡 |
| آراء الجمهور | COMP-22 / 2 | مقال دليل (أسئلة الاستبيان) | — | 🟡 (لا نموذج جمع) |
| ميزانية ومصروفات | COMP-23 / 2 | `core/finance.ts` + `Finance.tsx` + ربط الاعتماد | `workflows.test.ts`, `rls.test.ts` | ✅ |
| التأهيل والتدريب | COMP-24 / 2 | `Team.tsx` (برامج/مواد/متابعة) | `actions.test.ts` | 🟡 |
| أمن رقمي وصلاحيات | COMP-25 / 2 | RBAC + RLS + 2FA للقيادات (Preview: رمز ثابت) | `rbac.test.ts`, `rls.test.ts`, E2E | 🟡 (2FA حقيقي مؤجل) |
| بروتوكول التسليم | COMP-26 / 2 | قالب «تسليم العهدة» في التقويم + مقال دليل | `checklists.test.ts` | ✅ |

## ب) من تفويض المالك (أقسام التفويض)
| القسم | الوظيفة | الحالة |
|---|---|---|
| 3 الدليل المعرفي + دورة اعتماد | `Kb.tsx`, `content.ts` | 🟡 (بحث عربي ✅، دورة النشر ✅ في Preview) |
| 4 الهوية | `index.css`, `IntroVideo.tsx`, `layouts.tsx` | ✅ بصريًا؛ اختبار تباين/وصول آلي ⬜ |
| 5 الموقع العام (بلا شكاوى) | `pages/public/*`, `selectors.ts` | ✅ |
| 6 CMS وروابط | `content.ts`, `links.ts`, `Embed.tsx`, `Cms.tsx` | ✅ (Meta Graph: بنية/إعلان فقط) |
| 7–8 القيادات والأدوار | `roles.ts`, `Dashboard.tsx`, `Decisions.tsx` | ✅ |
| 9 الحسابات | `Auth.tsx`, `Admin.tsx`, SQL trigger/functions | 🟡 (2FA وتأكيد البريد وإدارة الجلسات: Stable فقط، غير مفعّلة) |
| 10 الخطط | `Plans.tsx` | ✅ أساسي |
| 11 الموافقات | `approvals.ts`, `Approvals.tsx` + SQL | ✅ |
| 12 المهام | `tasks.ts`, `Tasks.tsx` (Kanban/List/Calendar/Timeline/My) | ✅ |
| 13 البودكاست | `podcast.ts`, `Podcast.tsx` | ✅ |
| 14 التقويم/الاجتماعات | `calendar.ts`, `Calendar.tsx` | 🟡 (محاضر/حضور ✅؛ Google Calendar: رابط فقط) |
| 15 المراسلات | `Messages.tsx` | 🟡 (داخلية فقط؛ لا إرسال خارجي) |
| 16 الإشعارات | `Notifications.tsx` | 🟡 (Realtime/Web Push: بنية فقط) |
| 17 المالية / 18 المعدات / 19 الأرشيف | `finance/gear/archive` | ✅ في Preview؛ رفع حقيقي إلى Storage ⬜ |
| 20 الفريق والتدريب | `Team.tsx` | 🟡 |
| 21 التقارير | `report.ts`, `reports.ts` | 🟡 (CSV/طباعة؛ Excel/PDF من الخادم ⬜) |
| 22 البحث الشامل | `search.ts` | ✅ (يحترم الصلاحيات قبل المطابقة) |
| 23 إصلاحات Supabase | `supabase/migrations` (0001–0006) + `tests/db` | ✅ مختبرة على PGlite؛ **غير مطبّقة** |
| 26 PWA | `vite.config`, `pwa.ts` | 🟡 (يعمل؛ اختبار تثبيت فعلي ⬜) |
| 27 البيئتان | `pages.yml`, `__APP_MODE__` | 🟡 (Stable غير منشورة بقصد) |

## ج) من التكليف المكمّل («النضج المؤسسي والتقني»)
| البند | الوظيفة | الاختبار | الحالة |
|---|---|---|---|
| §2 اعتماد النشر التلقائي (PR #9) | `pages.yml` | تشغيل فعلي بعد الدمج | ✅ |
| §3 لوحات القيادات + بيانات غنية | `dashboards.tsx`, `seedExtra.ts`, `kpis.ts` | `seedExtra/kpis.test`, `dashboards.spec` | ✅ |
| §3 دعوات/أدوار إضافية/حساب مرفوض | `core/invitations.ts`, `Admin.tsx`, `Auth.tsx` (AcceptInvite), migration 0009 | `invitations.test.ts` (وحدة 36 + RLS 27), `invitations.spec.ts`, `a11y.spec.ts` | ✅ Preview · 0009 على PGlite فقط وغير مطبقة |
| §4 فيسبوك | `links.ts` (`facebook_page`), `FACEBOOK-REVIEW.md` | `workflows.test` | 🟡 (0 مواد قابلة للاستخراج؛ إضافة يدوية) |
| §5 مركز النشر (CMS) | `core/content.ts` (11 نوعًا، تصنيف، وسوم، غلاف، تثبيت/عاجل، معاينة، ربط فعاليات)، `Cms.tsx`، `ContentView.tsx`، migration 0010 | `cms.test.ts` (وحدة 20)، `db/cms.test.ts` (RLS 17)، `e2e/cms.spec.ts` | ✅ Preview · 0010 على PGlite فقط وغير مطبقة · لا رفع ملفات فعلي (Storage ⬜) · لا مزامنة Meta |
| §6 إدارة الصفحة الرئيسية | `Site.tsx`, `site.ts` | `site.test` ×2، `site.spec` | ✅ Preview · 🟡 Stable (0008 غير موصولة) |
| §7 البنرات | `Site.tsx`, `HomeParts.tsx` | `site.test`, `db/site.test`, a11y | ✅ Preview |
| §8 العدادات العامة | `site.ts`, `publicSite`, `analytics.ts`, 0011 | `data/site.test`, `core/analytics.test`, `db/analytics.test` | 🟡 (المحتوى حقيقي؛ الزيارات/المشاهدات/الأعضاء: 0011 جاهزة غير مطبقة وغير موصولة؛ الزوار الفريدون/المتصلون: لن تكون حقيقية) |
| الوثائق القانونية وسجل الموافقات | `legal.ts`, `Legal.tsx`, `LEGAL-CENTER.md` | `data/legal.test` (15)، `localMigrate` (+2)، `e2e/legal.spec` | 🟡 Preview مكتمل؛ Stable ⬜؛ المسودات بانتظار المالك |
| تجربة المستودع الخاص | `PRIVATE-REPO-TRIAL.md` | تنفيذ محلي (انظر الوثيقة) | 🟡 معلّقة على Billing وخطوات المالك |
| §9 تحليلات مجمّعة | — | — | ⬜ |
| §10 إصلاح تحديث PWA | `pwa.ts`, `UpdateBanner.tsx` | `pwa-upgrade.spec` (A→B فعلي) | ✅ |
| §11–12 مركز التحديثات/الإصدارات | `Updates.tsx`, `core/releases.ts`, `core/updates.ts`, `pwa.ts`, `data/releaseNotes.json` | `version.test`, `core/releases.test`، `core/updates.test` (14)، `e2e/releases.spec` (4)، `pwa-upgrade.spec` | ✅ للقدرات المطلوبة في Preview: سجل 22 دفعة، سجل أخطاء دائم، توقيع صريح «غير موقَّع»، migrations، حفظ الجلسة والبيانات والمسودة. 🟡 المتبقي: التوقيع الفعلي (مفتاح المالك) واعتماد/إعلان الإصدار من الواجهة (قرار تنظيمي) |
| §13–18 الحقوق/التراخيص/السياسات | `docs/IP-AND-RIGHTS.md` وما معها | — | 🟡 مسودات؛ وحدة الوثائق القانونية ⬜ |
| §19–23 دورة اعتماد الهوية الرسمية بالأمين العام وسبب الاستعادة (الدفعة 13) | `core/design.ts` (`ORDINARY_IDENTITY_FIELDS`), `act.design.restore(id, reason)`, `0012`, `security-keys.test` | `data/design.test` (47)، `db/design.test` (39)، `e2e/design.spec` (دورة كاملة)، `security-keys.test` (3) | 🟢 Preview وPGlite؛ 🟡 Stable: غير مطبقة؛ اختبار التزامن الحقيقي ينتظر Supabase معزولًا |
| §19–23 صلاحيات الهوية والاعتماد المؤسسي (قرار المالك، الدفعة 12) | `core/design.ts` (`contributorsOf`, `officialChanges`, `activationBlock`), `core/roles.ts`, `act.design.approveOfficial`, `0012` + rollback | `data/design.test` (42)، `db/design.test` (34 على PGlite)، `e2e/design.spec` | 🟢 في Preview وقاعدة معزولة (PGlite)؛ 🟡 Stable: 0012 غير مطبقة ولا عميل Supabase؛ صاحب `design.approve_official` غير محدد |
| §19–23 Design System/Brand Studio/Design Lab | `core/design.ts`, `ui/ThemeScope.tsx`, `pages/app/Design.tsx` + `design/*`, `DESIGN-SYSTEM.md`, `SCREEN-MAP.md` | `core/design.test` (42)، `data/design.test` (21)، `architecture.test` (9)، `localMigrate` (+3)، `e2e/design.spec` | 🟡 Preview ✅؛ Stable ⬜ (T29)؛ اعتماد `design.approve` بيد المالك (T30) |
| §24–26 المساعدة/الدعم/الحالة (14 ب) | `core/support.ts`, `core/help.ts`, `core/status.ts`, `data/seedSupport.ts`, `data/helpGuides.json`, `pages/app/{Support,Help,Status}.tsx`, الدور `technical_support` | `core/support.test` (16)، `data/support.test` (18)، `core/help.test` (7)، `core/status.test` (8)، `db/support-role.test` (5)، `e2e/support.spec` (6×2) | 🟡 Preview مكتمل ببيانات صناعية؛ التذاكر على الخادم ⬜ (T34)؛ سجل أعطال مركزي ⬜ |
| §27 النسخ الاحتياطي والاستعادة | `core/backup.ts`, `data/backupVault.ts`, `Backup.tsx`, `docs/BACKUP-RESTORE.md` | `core/backup.test.ts` (19)، `data/backup.test.ts` (39)، `e2e/backup.spec.ts` | 🟡 Preview محلي منفَّذ ومختبر؛ المركزي/Supabase/التشفير خطة فقط (T36) |
| §28 أمان قاعدة البيانات | 0007، 0008 | `db/state.test`, `db/site.test` | 🟡 (PGlite فقط؛ Supabase معزول ⬜) |
| ترحيل البيانات المحلية (مراجعة الدفعة 5) | `migrate.ts` | `migrate.test`, `pwa-upgrade.spec` | ✅ |

## حماية الملكية الفكرية والبصمة الرقمية (التكليف الثامن)
| البند | الملف | الاختبار | الحالة |
|---|---|---|---|
| بصمة الكود (§6) | `scripts/ip/fingerprint.ts`، `CODE-FINGERPRINTING.md` | `tests/ip/copy-detection.test.ts` | ✅ أداة؛ البصمة المرجعية الفعلية ⬜ (خاصة) |
| العلامات الجنائية (§7) | `scripts/ip/watermark.ts`، `FORENSIC-WATERMARKING.md` | `tests/ip/watermark.test.ts` | ✅ أداة؛ سجل التوزيع الفعلي ⬜ |
| بيان الإصدار والتوقيع (§8) + خطوة CI آمنة | `scripts/ip/manifest.ts`، `RELEASE-SIGNING.md`، `docs/proposed/pages-signed.yml` | `tests/ip/release-signing.test.ts` (18) | 🟡 أداة وتثبيت وفحص كامل جاهزة؛ لا توقيع فعلي (مفتاح المالك) |
| §14 الانتقال لمستودع خاص | `PRIVATE-REPO-MIGRATION.md`، `scripts/check-deploy-bundle.sh`، `scripts/scan-history.sh` | CI | 🟡 خطة+فحوص؛ تجربة معزولة ⬜ |
| مراجعة التبعيات | `DEPENDENCY-AUDIT.md` | `npm audit` | ✅ |
| انتظار حالة بدل زمن ثابت (الوصولية) | `e2e/a11y.spec.ts` | 24 اختبارًا × 3 تشغيلات | ✅ |
| أداة كشف النسخ (§9) | `scripts/ip/similarity.ts`، `COPY-DETECTION.md` | `copy-detection.test.ts` | ✅ |
| اختبار الصمود والإيجابيات الكاذبة (§10) | `tests/ip/variants.ts` | `copy-detection.test.ts` | ✅ نتائج مقاسة موثّقة |
| تدقيق الوصول (§11) | `ACCESS-AUDIT.md`، `vault.ts` | `tests/ip/vault.test.ts` | 🟡 للعمليات عبر الأداة؛ بوابة متعددة المستخدمين ⬜ |
| مخزن الأدلة وسجل التوزيع (§12) | `EVIDENCE-VAULT.md`، `vault.ts` | `vault.test.ts` (21) | ✅ أداة خاصة |
| اكتشاف النسخ العامة والمراقبة (§13) | `discover.ts`، `docs/proposed/ip-monitor.yml` | `discover.test.ts` (9) | 🟡 أداة؛ مراقبة دورية بعد الانتقال |
| مركز حماية الملكية الفكرية داخل مركز المطوّر | `Developer.tsx`، `DEVELOPER-CENTER.md` | `core/developer.test.ts`، `e2e/developer.spec.ts`، a11y | ✅ (حالة+محاكاة) |
| توسيع اختبارات الدقة | `accuracy.test.ts`، `COPY-DETECTION.md` | 16 اختبارًا | ✅ |
| إعادة استخدام المحرك | `IP-ENGINE-REUSE.md` | — | 🟡 جاهزية فقط |
| النشر الآمن وحماية المصدر (§14) | `SECURE-DEPLOYMENT.md` | — | ⬜ خطة تنتظر الاعتماد |
| نموذج التهديد | `SOURCE-PROTECTION-THREAT-MODEL.md` | — | ✅ مسودة |
