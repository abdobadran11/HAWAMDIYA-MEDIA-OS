# AGENTS.md — قواعد للوكلاء (Codex / Claude / أي جلسة جديدة)

اقرأ بالترتيب: `docs/HANDOFF.md` ← `docs/PROGRESS.md` ← `docs/BLOCKERS.md`. ثم اعمل من GitHub وحده؛ لا تعتمد على ذاكرة جلسة سابقة.

## قواعد صارمة
- **الفروع**: `feature/*` أو `fix/*` ← PR إلى `develop`. `main` و`develop` محميان ويتطلبان نجاح الفحص `check`. لا admin bypass، لا force-push، لا دمج في `main` دون اعتماد المالك، لا حذف فرع يحوي عملًا غير مدموج.
- **الخصوصية**: المستودع **عام**. لا أسرار، لا بيانات حقيقية، لا مستندات PDF/Word/Excel، لا محتوى داخلي من المستندات المرجعية، لا تقارير ثغرات تفصيلية عن الإنتاج.
- **قاعدة البيانات**: لا تطبّق migrations على Supabase الفعلية ولا تغيّر بيانات الإنتاج دون اعتماد المالك. جدول `complaints` وبياناته لا يُحذفان، ولا توجد واجهة شكاوى في V2.
- **الأسرار**: توكن Supabase يُستخدم عبر Network Secret بطلبات HTTPS إلى `api.supabase.com` فقط، ولا يُطبع ولا يُخزَّن. افترض أنه ليس للقراءة فقط. مفتاح `service_role` لا يدخل الواجهة أبدًا.
- **الصدق**: لا تعرض «تم الإرسال/التزامن/الدفع» لشيء لم يتم فعليًا. لا تدّعِ اكتمال وظيفة لم تُنفَّذ وتُختبر. لا تُضعف اختبارًا ليصبح CI أخضر.
- **لا خدمات مدفوعة.**

## ما يجب فعله قبل كل push
```bash
cd app && npm run lint && npm run typecheck && npm run test:unit && npm run test:rls && npm run build:preview
npm run db:gen && npm run docs:permissions   # الملفات المولَّدة يجب ألا تتغير
bash ../scripts/scan-secrets.sh
```
ثم حدّث `docs/HANDOFF.md` و`docs/PROGRESS.md` عند أي تغيير جوهري.

## مصدر الحقيقة الواحد
- الحالة الحالية وخطوات النشر: أول قسم في `docs/HANDOFF.md`. المتطلبات: `docs/REQUIREMENTS-MATRIX.md`.
- `app/live.config.json` يقبل المفتاح العام (publishable) فقط، ولا يوضع فيه أي مفتاح سري.
- الأدوار والصلاحيات وسلاسل الاعتماد: `app/src/core/roles.ts` و`app/src/core/approvals.ts` ← تُولَّد منها SQL (`npm run db:gen`) ووثيقة `docs/PERMISSIONS-MATRIX.md`. لا تعدّل الملفات المولَّدة يدويًا.
- المصفوفة **مقترحة** إلى أن يعتمدها المالك.
