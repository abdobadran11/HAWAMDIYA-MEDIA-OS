# النشر (DEPLOYMENT)

| البيئة | المسار | الحالة |
|---|---|---|
| الموقع القديم/الصفحة الحالية | جذر GitHub Pages (`site/`) | يبقى كما هو |
| **Preview** | https://abdobadran11.github.io/HAWAMDIYA-MEDIA-OS/preview/ | منشور (2026-12-17). يُنشر بـ `.github/workflows/pages.yml` («Deploy Preview (Pages)»): يدويًا من Actions (Run workflow، المُدخل `ref` افتراضيًا `develop`)، وتلقائيًا بعد نجاح CI على `develop` **بعد دمج PR #9 في main**. يتبع النشر job اختبار دخان (HTTP + Playwright: تنقل، دخول تجريبي، دخول خاطئ) على الرابط المنشور |
| **المشتركة** | `/amanati/` (مخطط) | غير منشورة: تنتظر قيم `app/live.config.json`. البناء: `npm run build:live`، ويتخطى نفسه ما دام الملف فارغًا |
| **Stable** | — | **غير منشورة** حتى اعتماد المالك |

## ملاحظات
- النشر يمر عبر GitHub Actions فقط؛ لا نشر يدوي. `main` محمي ولا يُدمج فيه بلا اعتماد المالك.
- يُبنى Preview دائمًا من `develop` (أو من commit اختبره CI)، ولا يُبنى Stable أبدًا من هذا الـ workflow.
- Preview يعرض شريطًا واضحًا «نسخة تجريبية — بيانات صناعية» ولا يتصل بأي قاعدة بيانات.
- لإطلاق Stable لاحقًا: (1) اعتماد المالك للـ migrations وتطبيقها، (2) تنفيذ طبقة بيانات Stable، (3) إعادة اختبارات RLS على مشروع مؤقت، (4) PR من `develop` إلى `main` بموافقة المالك.
