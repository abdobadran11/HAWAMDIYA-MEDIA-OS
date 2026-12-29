# مخطط قاعدة البيانات (DATABASE-SCHEMA)

> **المرجع الحالي للإنتاج**: `SUPABASE_REVIEW.md` (مراجعة للقراءة فقط). **المقترح V2**: `supabase/migrations/` — مطبّق على مشروع النسخة المشتركة `hcpgepqaiqjwpnuzthqa`، **وغير مطبّق على الإنتاج**. خطوات الاعتماد والرجوع: `MIGRATIONS.md`.

## الجداول الحالية (V1) — محفوظة كلها
`users, secretariats, episodes, complaints, expenses, events, gear_items, guest_sheets`. لا حذف لأي جدول أو بيانات. `complaints`: RLS مفعّل ومفروض، بلا سياسات ولا صلاحيات (لا وصول عبر API) حتى يقرر المالك.

## إضافات V2 (migrations)
| Migration | المحتوى |
|---|---|
| `…0001_identity_rbac` | حالة `suspended`، جداول `roles / role_permissions / user_roles / role_changes / audit_log`، دوال `is_active_user / has_role / has_permission / is_admin`، trigger إنشاء الملف الشخصي (`pending` بلا أدوار)، `admin_set_status / admin_set_roles` (منع التصعيد)، `bootstrap_first_admin` (service_role فقط ولمرة واحدة)، سحب كل الصلاحيات الافتراضية ثم منح دقيق |
| `…0002_rbac_seed` | مولَّد من `roles.ts`: الأدوار (18) والصلاحيات |
| `…0003_legacy_tables_least_privilege` | استبدال سياسات «أي مستخدم نشط يفعل كل شيء» بسياسات لكل صلاحية؛ حماية المالية والضيوف؛ أعمدة نشر الحلقات مقفلة؛ عروض عامة بأعمدة بيضاء (`public_secretariat_directory`, `public_episodes`) |
| `…0004_leadership_approvals_archive` | `approval_policies/requests/decisions/comments` (القرارات إلحاقية)، `leadership_decisions` (غير قابلة للتعديل)، `decision_followups`، `archive_items` (قيود نوع/حجم/اسم)، سياسات Storage، ربط المصروف والنشر باعتماد مكتمل |
| `…0005_approval_policies_seed` | مولَّد من `approvals.ts` (افتراضات تنتظر اعتماد المالك) |
| `…0006_app_documents` | طبقة البيانات: جدول `app_docs(collection,id,data jsonb)` + سجل `app_doc_collections` للمجموعات (الخطط، المهام، المحتوى، الدليل، البودكاست، الضيوف، التقويم، المراسلات، القوالب، الإشعارات، الميزانية، المصروفات، المعدات، الأرشيف، التدريب، طلبات المهارات، التقييمات). الصلاحيات في `doc_can_read/doc_can_write` (قواعد صفوف: المهام للمشاركين، المصروفات لصاحبها، المراسلات للمرسل والمستلم، الإشعارات لصاحبها، المسودات لمن يراجع). المالك يُختم من الخادم، الهوية غير قابلة للتعديل، حد حجم 256KB، النشر والصرف مشروطان باعتماد مكتمل، إقرار المراسلات عبر `doc_ack_message`، عروض عامة `public_content` و`public_calendar` بأعمدة بيضاء. لا TRUNCATE |
| `…0007_state_guards` | trigger `app_docs_state_guard` على `app_docs` يفرض في قاعدة البيانات انتقالات الحالة للمهام والمحتوى والمصروفات: حالة بدء إلزامية عند الإنشاء، لا قفز بين المراحل، المنفِّذ فقط يبدأ/يسلّم، المراجعة للمنشئ أو من يملك `tasks.review` وليست للمنفَّذ له، لا بدء قبل اعتماد مكتمل، الاعتماد/النشر/الإلغاء بصلاحياتها (`content.approve/publish/unpublish`، `finance.manage`). مراحل البودكاست وبقية المجموعات لا تزال بمحرك TypeScript فقط (غير مفروضة في القاعدة). مختبَر على PGlite بـ12 اختبارًا (`tests/db/state.test.ts`) وسكربت رجوع |
| `…0008`–`0013` | انظر `MIGRATIONS.md` |
| `…0014_unit_pages` | صفحات الأمانات، مخزن `site-media`، العروض العامة، `system_overview()` |
| `…0015_function_grants` | الزائر ينفّذ دالتين فقط: `record_analytics` و`approval_is_approved` |
| `…0016_login_methods` | `request_unit()` لاختيار الأمانة مرة واحدة، ورقم الموبايل للمراجع |
| `…0017_backups_and_invite_links` | جدول `backups` (بلا قراءة مباشرة للمحتوى)، `create_backup` و`daily_backup` و`backup_file` و`backup_changes` و`restore_backup`، و`invite_member()` |
| `…0018_site_owner` | `users.is_owner` لحساب واحد، ومنع تعديله على `users` و`user_roles` و`unit_members`، و`transfer_ownership()` للمالك، و`set_site_owner()` من SQL Editor |

## حدود طبقة `app_docs`
- قاعدة البيانات تضمن **من** يقرأ ويكتب ما، وبوابات النشر والصرف. أما **آلات الحالة** (انتقالات المهام، مراحل الحلقة، …) فتنفّذها محركات TypeScript المختبرة (`app/src/core`)؛ فمستخدم يملك صلاحية الكتابة على مجموعة يستطيع نظريًا كتابة حالة غير منطقية عبر API مباشر. تشديد ذلك بـ triggers لكل مجموعة مؤجل (انظر `ROADMAP.md`).
- الحسابات والأدوار والاعتمادات والقرارات وسجل التدقيق **ليست** في `app_docs`: لها جداولها المخصصة (0001، 0004).
- جانب العميل: `app/src/data/gateway.ts` (diff + كتابة عبر Supabase) و`app/src/data/stable.ts` (Supabase Auth + MFA للقيادات). **معطّلان افتراضيًا** (`VITE_STABLE_BACKEND=enabled` لتفعيلهما) حتى يعتمد المالك.
