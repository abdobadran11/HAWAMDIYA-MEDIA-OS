# الأمان (SECURITY)

> لا يحتوي هذا الملف العام تفاصيل ثغرات الإنتاج. التفاصيل الفنية للمراجعة في `SUPABASE_REVIEW.md` بمستوى عام فقط؛ أي تفصيل إضافي يُرسل للمالك خارج المستودع.

## المبادئ المطبّقة
| المبدأ | التطبيق | الدليل |
|---|---|---|
| Least privilege | سحب صلاحيات `anon/authenticated` الافتراضية ثم منح لكل جدول/عمود | `rls.test.ts` |
| لا تصعيد صلاحيات | لا تعديل ذاتي لـ role/status؛ `admin_set_roles` يمنع منح ما لا يملكه المانح ومنح القيادة لغير المخوّل | `rls.test.ts`، `actions.test.ts` |
| حساب جديد بلا صلاحيات | trigger ينشئ ملفًا `pending` بلا أدوار ويتجاهل بيانات التسجيل الوصفية | `rls.test.ts` |
| Bootstrap آمن | `bootstrap_first_admin` لـ service_role فقط ولمرة واحدة | `rls.test.ts` |
| دوال SECURITY DEFINER | `search_path=''`، وتنفيذها مسحوب من anon | `rls.test.ts` |
| لا TRUNCATE | ملغاة عن كل الأدوار | `rls.test.ts` |
| سجل تدقيق إلحاقي | triggers تمنع UPDATE/DELETE حتى على المالك | `rls.test.ts`، `actions.test.ts` |
| قرارات غير قابلة للتعديل | جداول القرارات إلحاقية؛ التعديل الجوهري يسقط الاعتماد | الاختبارات نفسها |
| حماية المالية | رؤية المصروفات بصلاحية، والصرف مشروط باعتماد مكتمل | `rls.test.ts`، E2E `rbac.spec.ts` |
| البحث/التقارير | الترشيح بالصلاحية **قبل** المطابقة؛ لا تسرّب أسماء | `search-reports.test.ts` |
| XSS | لا `dangerouslySetInnerHTML`؛ تضمين الوسائط عبر مضيفين مسموحين فقط (`links.ts`) | `workflows.test.ts` (media links) |
| رفع الملفات | قوائم أنواع وأحجام وأسماء آمنة (JS + قيود SQL + سياسات Storage) | `workflows.test.ts`، `rls.test.ts` |
| الأسرار | `scripts/scan-secrets.sh` في CI؛ لا مفتاح خدمة في الواجهة؛ مفتاح Supabase المنشور (publishable) وحده عام | CI |
| Service Worker | `runtimeCaching: []`، قشرة التطبيق فقط؛ لا بيانات داخلية | `vite.config.ts` |
| التبعيات | `npm audit --omit=dev --audit-level=high` في CI (آخر نتيجة: 0 ثغرات) | CI |
| طبقة المستندات | `app_docs`: قواعد صفوف لكل مجموعة، ختم المالك من الخادم، بوابات النشر والصرف، لا TRUNCATE، أعمدة بيضاء للعروض العامة | `docs.test.ts` |
| نشر Pages | job بناء بصلاحيات قراءة فقط، وjob نشر منفصل، ولا يُبنى إلا commit على develop نجح CI عليه | `pages.yml` |
| الاستضافة العامة | المستودع عام: يمنع CI رفع PDF/Office/ZIP خارج `assets/brand` و`reference` | `scan-secrets.sh` |

## حدود معروفة (صدق)
- **2FA** في Preview رمز تجريبي ثابت للقيادات؛ لا يُعدّ حماية. التفعيل الحقيقي عبر Supabase MFA مؤجل لـ Stable.
- **حماية Preview**: بيانات صناعية في `localStorage` للمتصفح؛ لا يُعتمد عليها كأمان (لا بيانات حقيقية فيها).
- **التحقق على الخادم**: الإجراءات في الواجهة تعيد فحص الصلاحيات، لكن الإنفاذ الحقيقي في Stable يتم بـ RLS (مختبر على PGlite لا على Supabase الفعلي). قبل الإنتاج: تشغيل نفس الاختبارات على مشروع Supabase مؤقت.
- لم يُجرَ اختبار اختراق خارجي ولا فحص SAST غير ESLint.
- التضمين: قد تحجبه فيسبوك/يوتيوب لبعض الروابط؛ يُعرض زر «فتح المصدر الأصلي».

## الإبلاغ
المشكلات الأمنية لا تُفتح كـ Issue عام؛ تُرسل للمالك مباشرة.
