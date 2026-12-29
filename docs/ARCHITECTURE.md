# البنية الهندسية (ARCHITECTURE)

## الطبقات (Modular Architecture)
```
app/src
├─ core/    منطق أعمال نقي بلا واجهة ولا تخزين (قابل للاختبار): roles, approvals, tasks, podcast, calendar,
│           finance, gear, archive, content, report, links, arabic, types
├─ data/    Store (حالة + سجل تدقيق + إشعارات + حفظ محلي)، seed (بيانات صناعية)، actions (كل العمليات)،
│           selectors (قوائم بيضاء للموقع العام)، search، reports
├─ app/     سياق React، التخطيطات، الحراسة (Guard)، الإعدادات
├─ ui/      مكونات مشتركة (kit)، تضمين الوسائط، الرسوم البيانية، التنسيق
└─ pages/   public/ (الموقع العام) · app/ (الوحدات الداخلية) · Auth
```
- **الواجهة** لا تحتوي منطق أعمال: تستدعي `act.*` وتعرض النتيجة. **كل إجراء** في `data/actions/` يعيد فحص الصلاحية (`st.require(perm)`)، فلا تعتمد الأمان على إخفاء الأزرار.
- **الموقع العام** يقرأ فقط من `selectors.ts` التي تعيد أشكالًا مبيّضة (بلا مؤلفين أو اعتمادات أو تكاليف أو بيانات شخصية).
- **الموافقات** إلحاقية: لا تعديل ولا حذف لقرار؛ التعديل الجوهري يرفع `version` فتسقط القرارات القديمة.

## بيئة التشغيل
- `vite build --mode preview` ← `__APP_MODE__ = 'preview'`: بيانات صناعية في `localStorage` (مفتاح `hmos.preview.db.v3`) والجلسة في `sessionStorage`.
- `vite build` ← `'stable'`: لا بيانات عامة، الدخول معطّل بشرح، لا اتصال بأي خادم. **طبقة الوصول إلى Supabase (مستودع بيانات فوق `supabase-js`) لم تُنفَّذ بعد** — انظر `ROADMAP.md`.
- التوجيه: `HashRouter` (يعمل على GitHub Pages تحت مسار فرعي دون إعادة توجيه خادم).

## PWA
`vite-plugin-pwa` (Workbox `generateSW`): precache لقشرة التطبيق والأصول الثابتة فقط، `runtimeCaching: []`، فلا تُخزَّن استجابات API أو جلسات أو بيانات داخلية في Service Worker. التحديث بإشعار يختاره المستخدم (`registerType: 'prompt'`).

## الأداء
تقسيم الشيفرة عبر `React.lazy` للوحدات الثقيلة (التقويم، الرسوم، النماذج الطويلة). الحزمة الرئيسية ≈ 716KB (226KB gzip).

## الهوية
ألوان: كحلي `#070B2E`، ذهبي `#D4AF37`، أحمر `#C8102E`؛ خط Cairo؛ RTL؛ وضع داكن/فاتح عبر متغيرات CSS (`data-theme`)؛ `prefers-reduced-motion` يوقف حركة GSAP والفيديو الافتتاحي؛ لا تشويه للشعار.
