# مخطط قاعدة البيانات (DATABASE-SCHEMA)

> **المرجع الحالي للإنتاج**: `SUPABASE_REVIEW.md` (مراجعة للقراءة فقط). **المقترح V2**: `supabase/migrations/` — **غير مطبّق**. خطوات الاعتماد والرجوع: `MIGRATIONS.md`.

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

## ما لم يُمثَّل في قاعدة البيانات بعد (يعمل في Preview داخل المتصفح فقط)
المهام، الخطط، المحتوى (CMS)، الدليل المعرفي، الحلقات (المراحل الـ23)، التقويم، المراسلات، الإشعارات، الميزانية، المعدات التفصيلية، التدريب. تُضاف في migrations لاحقة مع سياساتها واختباراتها قبل ربط Stable (انظر `ROADMAP.md`).
