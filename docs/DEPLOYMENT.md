# النشر (DEPLOYMENT)

| البيئة | المسار | الحالة |
|---|---|---|
| الموقع القديم/الصفحة الحالية | جذر GitHub Pages (`site/`) | يبقى كما هو |
| **Preview** | `<pages-url>/preview/` | يُنشر تلقائيًا من `develop` و`main` عبر `.github/workflows/pages.yml` (بناء `--mode preview`، ثم اختبار دخان للرابط) |
| **Stable** | — | **غير منشورة** حتى اعتماد المالك |

## ملاحظات
- النشر يمر عبر GitHub Actions فقط؛ لا نشر يدوي. `main` محمي ولا يُدمج فيه بلا اعتماد المالك.
- لو فشل نشر Pages من `develop` بسبب قواعد بيئة `github-pages` (انظر BLOCKERS T1)، يضيف المالك `develop` إلى الفروع المسموحة من Settings ← Environments ← github-pages.
- Preview يعرض شريطًا واضحًا «نسخة تجريبية — بيانات صناعية» ولا يتصل بأي قاعدة بيانات.
- لإطلاق Stable لاحقًا: (1) اعتماد المالك للـ migrations وتطبيقها، (2) تنفيذ طبقة بيانات Stable، (3) إعادة اختبارات RLS على مشروع مؤقت، (4) PR من `develop` إلى `main` بموافقة المالك.
