# النشر (DEPLOYMENT)

| البيئة | المسار | الحالة |
|---|---|---|
| الموقع القديم/الصفحة الحالية | جذر GitHub Pages (`site/`) | يبقى كما هو |
| **Preview** | https://abdobadran11.github.io/HAWAMDIYA-MEDIA-OS/preview/ | منشور (2026-12-17). يُنشر بـ `.github/workflows/pages.yml` («Deploy Preview (Pages)»): يدويًا من Actions (Run workflow، المُدخل `ref` افتراضيًا `develop`)، وتلقائيًا بعد نجاح CI على `develop` **بعد دمج PR #9 في main**. يتبع النشر job اختبار دخان (HTTP + Playwright: تنقل، دخول تجريبي، دخول خاطئ) على الرابط المنشور |
| **المشتركة** | https://abdobadran11.github.io/HAWAMDIYA-MEDIA-OS/amanati/ | نسخة تجريبية مشتركة على مشروع Supabase `hcpgepqaiqjwpnuzthqa`. تُبنى بـ `npm run build:live` من `develop` |
| **Stable** | — | **غير منشورة** حتى اعتماد المالك |

## نسخة مستقلة لفريق آخر
`bash scripts/handover.sh OUTPUT_DIR` يخرج `amanati-site.zip` ومعه دليل التشغيل. لا تتصل النسخة بهذا المشروع ولا تتحدث منه.

## ملاحظات
- `/amanati/` يُعاد بناؤها مرتين يوميًا لتحديث صفحات محركات البحث، ولا تقبل مشروع الإنتاج ولا مفتاحًا سريًا.
- النشر يمر عبر GitHub Actions فقط؛ لا نشر يدوي. `main` محمي ولا يُدمج فيه بلا اعتماد المالك.
- يُبنى Preview دائمًا من `develop` (أو من commit اختبره CI)، ولا يُبنى Stable أبدًا من هذا الـ workflow.
- Preview يعرض شريطًا واضحًا «نسخة تجريبية — بيانات صناعية» ولا يتصل بأي قاعدة بيانات.
- لإطلاق Stable لاحقًا: (1) اعتماد المالك للـ migrations وتطبيقها، (2) تنفيذ طبقة بيانات Stable، (3) إعادة اختبارات RLS على مشروع مؤقت، (4) PR من `develop` إلى `main` بموافقة المالك.

## إعدادات Supabase للنسخة المشتركة (من لوحة المشروع، مرة واحدة)
1. Authentication ← URL Configuration: ضع رابط `/amanati/` في Site URL وفي Redirect URLs.
2. Authentication ← SMTP: اضبط بريدًا خاصًا واترك Confirm email مفعّلًا. خدمة البريد الافتراضية لا ترسل إلا لأعضاء حساب Supabase، فيفشل تسجيل أي بريد آخر. إيقاف Confirm email بديل أضعف: لا يثبت أن البريد لصاحبه.
   - **Google**: أنشئ OAuth client من نوع Web في Google Cloud، وعنوان الرجوع `https://hcpgepqaiqjwpnuzthqa.supabase.co/auth/v1/callback`، ثم ضع Client ID وSecret في Providers ← Google. في صفحة Branding ضع رابط الموقع، ورابط الخصوصية (`…/privacy/`)، والنطاق المصرح به، وإلا بقي زر Publish app مقفلًا. وأضف رابط الموقع نفسه (`…/amanati/`) إلى Authorized redirect URIs لأن `googleClientId` مضبوط في `live.config.json`.
   - **الموبايل**: Providers ← Phone، مع إيقاف Enable phone confirmations. بهذا لا تُرسل رسائل نصية ولا تكلفة.
3. اجعل الحد الأدنى لكلمة المرور 10 أحرف.
4. بعد تسجيل المالك: `select public.bootstrap_first_admin('<uuid>')`.

استعادة كلمة المرور بالبريد تحتاج SMTP خاصًا.

## نقل المستودع إلى منظمة على GitHub
رابط Pages يتغير ولا يُحوَّل من القديم. البيانات والحسابات في Supabase لا تتأثر. الترتيب يمنع توقف الدخول:
1. **قبل النقل**، أضف العنوان الجديد `https://humatalwatan.github.io/HAWAMDIYA-MEDIA-OS/amanati/` دون حذف القديم:
   - Google Cloud ← Clients: العنوان كاملًا في Authorized redirect URIs، و`https://humatalwatan.github.io` في Authorized JavaScript origins.
   - Supabase ← Authentication ← URL Configuration: في Redirect URLs مع `**` في آخره.
2. انقل المستودع بالاسم نفسه: Settings ← General ← Transfer ownership.
3. ثبّت تطبيق Claude على المنظمة، وراجع في المستودع: Settings ← Pages (المصدر GitHub Actions)، وبيئة `github-pages` (تسمح بـ`main` و`develop`)، وحماية الفرعين.
4. شغّل Actions ← Deploy Preview (Pages). العنوان الجديد يُؤخذ من اسم المالك وحده.
5. اختبر الدخول بـGoogle، ثم غيّر Site URL في Supabase، وروابط الصفحة الرئيسية والخصوصية في Google Branding، والروابط في الوثائق و`live.config.json`.
6. يُعاد تسجيل الدخول وتثبيت التطبيق على الهواتف. روابط الدعوة القديمة لا تفتح.
