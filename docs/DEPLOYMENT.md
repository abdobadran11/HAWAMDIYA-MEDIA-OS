# النشر (DEPLOYMENT)

| البيئة | المسار | الحالة |
|---|---|---|
| الموقع القديم/الصفحة الحالية | جذر GitHub Pages (`site/`) | يبقى كما هو |
| **Preview** | https://abdobadran11.github.io/HAWAMDIYA-MEDIA-OS/preview/ | منشور (2026-12-17). يُنشر بـ `.github/workflows/pages.yml` («Deploy Preview (Pages)»): يدويًا من Actions (Run workflow، المُدخل `ref` افتراضيًا `develop`)، وتلقائيًا بعد نجاح CI على `develop` **بعد دمج PR #9 في main**. يتبع النشر job اختبار دخان (HTTP + Playwright: تنقل، دخول تجريبي، دخول خاطئ) على الرابط المنشور |
| **المشتركة** | https://abdobadran11.github.io/HAWAMDIYA-MEDIA-OS/amanati/ | نسخة تجريبية مشتركة على مشروع Supabase `hcpgepqaiqjwpnuzthqa`. تُبنى بـ `npm run build:live` من `develop` |
| **Stable** | — | **غير منشورة** حتى اعتماد المالك |

## ملاحظات
- `/amanati/` يُعاد بناؤها مرتين يوميًا لتحديث صفحات محركات البحث، ولا تقبل مشروع الإنتاج ولا مفتاحًا سريًا.
- النشر يمر عبر GitHub Actions فقط؛ لا نشر يدوي. `main` محمي ولا يُدمج فيه بلا اعتماد المالك.
- يُبنى Preview دائمًا من `develop` (أو من commit اختبره CI)، ولا يُبنى Stable أبدًا من هذا الـ workflow.
- Preview يعرض شريطًا واضحًا «نسخة تجريبية — بيانات صناعية» ولا يتصل بأي قاعدة بيانات.
- لإطلاق Stable لاحقًا: (1) اعتماد المالك للـ migrations وتطبيقها، (2) تنفيذ طبقة بيانات Stable، (3) إعادة اختبارات RLS على مشروع مؤقت، (4) PR من `develop` إلى `main` بموافقة المالك.

## إعدادات Supabase للنسخة المشتركة (من لوحة المشروع، مرة واحدة)
1. Authentication ← URL Configuration: ضع رابط `/amanati/` في Site URL وفي Redirect URLs.
2. Authentication ← Sign In / Providers ← Email: أوقف Confirm email، أو اضبط SMTP خاصًا. خدمة البريد الافتراضية لا ترسل إلا لأعضاء حساب Supabase، فيفشل تسجيل أي عضو آخر. الاعتماد الإداري يبقى مطلوبًا في الحالتين.
3. اجعل الحد الأدنى لكلمة المرور 10 أحرف.
4. بعد تسجيل المالك: `select public.bootstrap_first_admin('<uuid>')`.

استعادة كلمة المرور بالبريد تحتاج SMTP خاصًا.
