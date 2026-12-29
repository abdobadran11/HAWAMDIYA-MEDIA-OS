# موقع أمانتي الحوامدية وأبو النمرس: دليل التشغيل

نسخة كاملة ومستقلة: الموقع، ولوحات التحكم، وقاعدة البيانات. تعمل على حساباتكم أنتم، وتبدأ فارغة.

**تحتاج:** حسابًا مجانيًا على [GitHub](https://github.com/signup)، وحسابًا مجانيًا على [Supabase](https://supabase.com/dashboard)، وجهاز كمبيوتر. الوقت: حوالي ساعة.

> كلمات المرور والمفتاح السري (`sb_secret` أو `service_role`) لا تُكتب في أي ملف هنا ولا تُرسل لأحد. مستودع GitHub عام، وكل ما فيه يراه الجميع.

## 1. قاعدة البيانات
1. في Supabase اضغط **New project**. اكتب اسمًا وكلمة مرور قوية، واختر أقرب منطقة، وانتظر حتى يجهز.
2. افتح **SQL Editor**، والصق محتوى الملف `database/1-install.sql` كاملًا، واضغط **Run**. إذا ظهر تحذير فوافق عليه. النتيجة الصحيحة: `Success`.
3. من **Project Settings ← API Keys** انسخ **Publishable key**، ومن **Data API** انسخ **Project URL**.
4. افتح الملف `app/live.config.json` بأي محرر نصوص، وضع القيمتين بين علامتي التنصيص:
```json
"supabaseUrl": "https://xxxx.supabase.co",
"publishableKey": "sb_publishable_xxxx",
```

## 2. نشر الموقع
1. ثبّت [GitHub Desktop](https://desktop.github.com) وسجّل الدخول.
2. **File ← Add local repository**، واختر هذا المجلد. سيعرض عليك **create a repository**: وافق، ثم **Create repository**.
3. اضغط **Publish repository**، وأزل علامة **Keep this code private**. النشر المجاني يحتاج مستودعًا عامًا.
4. في صفحة المستودع على GitHub: **Settings ← Pages ← Source** واختر **GitHub Actions**.
5. افتح **Actions ← نشر الموقع ← Run workflow**. بعد دقائق يظهر الرابط داخل خطوة **deploy**، وشكله: `https://اسم-الحساب.github.io/اسم-المستودع/`.

المحاولة الأولى قبل الخطوة 4 تفشل، وهذا طبيعي.

## 3. إعدادات الدخول
في Supabase:
1. **Authentication ← URL Configuration**: ضع رابط الموقع في **Site URL**، وأضفه في **Redirect URLs**.
2. اختر طريقة دخول واحدة على الأقل من **Authentication ← Sign In / Providers**. لا يظهر في الموقع إلا ما فعّلته:

| الطريقة | الإعداد | ملاحظة |
|---|---|---|
| Google (الأسهل) | من [Google Cloud](https://console.cloud.google.com/auth/clients) أنشئ client من نوع **Web application**، وضع في **Authorized redirect URIs** الرابط `https://xxxx.supabase.co/auth/v1/callback`، وفي صفحة **Branding** ضع رابط الموقع، ورابط الخصوصية (رابط الموقع وبعده `privacy/`)، والنطاق `اسم-الحساب.github.io`، ثم اضغط **Publish app** من صفحة **Audience**. ثم انقل Client ID وSecret إلى Supabase | مجاني |
| رقم الموبايل | فعّل **Phone** وأوقف **Enable phone confirmations** | بلا رسائل ولا تكلفة. الرقم غير مؤكد: اتصل بصاحبه قبل الاعتماد |
| البريد | اضبط **Authentication ← SMTP** ببريد خاص بكم | بدون SMTP لا تصل رسالة التأكيد إلا لأعضاء حساب Supabase |

**اختياري:** صفحة Google تعرض عنوانًا آخره `supabase.co`. لعرض عنوان موقعكم بدلًا منه، أضف رابط الموقع (بالشرطة الأخيرة) إلى **Authorized redirect URIs** بجانب الرابط الأول، ثم ضع Client ID في `googleClientId` داخل `app/live.config.json`. الـSecret لا يوضع هناك.

## 4. أول مدير
1. سجّل حسابك من الموقع قبل إرسال الرابط لأي شخص.
2. في **SQL Editor** شغّل الملف `database/2-first-admin.sql`. يظهر اسمك وحالته `active`.
3. ادخل إلى الموقع. أنت الآن مدير الأمانتين ومالك الموقع: لا يستطيع أي مدير آخر إيقاف حسابك. لنقل الملكية: **الأعضاء والصلاحيات** ← بطاقة المدير الآخر ← **نقل ملكية الموقع إليه**.

## 5. بدء العمل
1. أرسل الرابط للأعضاء. كل عضو يسجل ويختار أمانته.
2. من **الأعضاء والصلاحيات** اعتمد كل عضو وحدد دوره. لمسؤول الأمانة اختر **أمين الإعلام**.
3. من **لوحة الأمانة** يكتب كل مسؤول بيانات صفحته ويضيف الأخبار والصور.

طريقة الاستخدام اليومية: `docs/USER-GUIDE-AR.md`.

**مدير ثانٍ:** اعتمد حسابًا آخر بدور **أمين الإعلام**، ثم **تعديل الصلاحيات** وعلّم على الأمانتين. وجود مديرين يحميكم إذا ضاع حساب أحدهما.

## المشاكل الشائعة
| المشكلة | الحل |
|---|---|
| **نشر الموقع** فشل عند Build | القيمتان في `app/live.config.json` ناقصتان أو خطأ |
| **نشر الموقع** فشل عند configure-pages | لم تختر **GitHub Actions** في Settings ← Pages |
| الموقع يفتح والتسجيل يرفض البريد | فعّل Google أو اضبط SMTP |
| الرجوع من Google يفتح عنوانًا خاطئًا | راجع **Site URL** و**Redirect URLs** |
| الموقع توقف عن عرض البيانات | الخطة المجانية توقف المشروع عند قلة الاستخدام. افتح Supabase واضغط **Restore** |
| لا يستطيع أحد اعتماد الأعضاء | نفّذ الخطوة 4 |

## المحافظة على البيانات
- الخطة المجانية في Supabase لا تشمل نسخًا احتياطية تلقائية. صدّر الجداول من **Table Editor** مرة كل أسبوع واحفظها خارج GitHub.
- راجع حدود المساحة من صفحة **Usage** في Supabase. الفيديوهات الكبيرة ارفعها على YouTube أو Drive وأضف رابطها.

## للمطوّر
React وTypeScript في `app/`، وPostgreSQL بسياسات RLS في `supabase/migrations/`.

```bash
cd app
npm ci
npm run typecheck && npm test
npm run build:preview
```

- `build:preview` نسخة تجريبية ببيانات صناعية ودون قاعدة بيانات. `build:live` يبني الموقع الحقيقي من `live.config.json`.
- كل تعديل يصل إلى فرع `main` يُختبر ثم يُنشر تلقائيًا.
- أي تغيير في القاعدة: ملف جديد في `supabase/migrations/` مع ملف رجوع واختبار في `app/tests/db/`، ثم نفّذه في SQL Editor. لا تعد تشغيل `1-install.sql`.
- الأدوار والصلاحيات: `docs/PERMISSIONS-MATRIX.md`. تراخيص المكتبات: `docs/THIRD-PARTY-NOTICES.md`.
