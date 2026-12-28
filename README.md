# HAWAMDIYA MEDIA OS V2

منظومة الإدارة الإعلامية لأمانتي الحوامدية وأبو النمرس — حزب حماة الوطن، ومنصة بودكاست «صوت الأمانات».
Media management system for the Hawamdiya and Abu Nomros secretariats, and the podcast "Voice of the Secretariats".

> **الحالة: Preview تجريبي.** كل البيانات داخل التطبيق صناعية. لا يوجد اتصال بقاعدة الإنتاج، ولا تُنشر النسخة المستقرة (Stable) قبل اعتماد المالك. التفاصيل: [docs/PROGRESS.md](docs/PROGRESS.md).

## التشغيل المحلي للمطوّر (اختياري — العمل الأساسي سحابي)
```bash
cd app
npm ci
npm run dev            # وضع التطوير (بيانات صناعية)
npm run build:preview  # بناء Preview
npm run build:live     # بناء النسخة المشتركة (يحتاج live.config.json)
npm run lint && npm run typecheck && npm run test:unit && npm run test:rls
npx playwright test    # E2E (سطح المكتب + الهاتف)
```

## الخريطة
| المسار | المحتوى |
|---|---|
| `app/` | التطبيق (React + TypeScript + Vite + Tailwind) |
| `app/src/core` | منطق الأعمال النقي: الأدوار، الموافقات، المهام، البودكاست، التقويم، المالية… (مختبر) |
| `app/src/data` | المخزن، البيانات الصناعية، الإجراءات (كل إجراء يعيد فحص الصلاحية) |
| `supabase/migrations` | إصلاحات قاعدة البيانات (**غير مطبّقة على الإنتاج**) |
| `supabase/rollback` | سكربتات الرجوع |
| `docs/` | التوثيق والاستكمال |
| `site/` | الصفحة المؤقتة لجذر GitHub Pages |
| `reference/v1` | الإصدار القديم للمرجع فقط |
| `assets/brand` | الشعار والغلاف الرسميان |

## ابدأ من هنا
1. [docs/HANDOFF.md](docs/HANDOFF.md) — نقطة الاستكمال الدقيقة.
2. [docs/PROGRESS.md](docs/PROGRESS.md) · [docs/BLOCKERS.md](docs/BLOCKERS.md) · [docs/ROADMAP.md](docs/ROADMAP.md)
3. [AGENTS.md](AGENTS.md) / [CLAUDE.md](CLAUDE.md) — قواعد العمل للوكلاء.

## قواعد لا تُكسر
لا أسرار في المستودع · لا مستندات داخلية أو PDF في المستودع العام · لا تعديل على قاعدة الإنتاج دون اعتماد المالك · لا دمج في `main` دون اعتماد · لا تجاوز لحماية الفروع · لا قسم شكاوى في V2 (جدول `complaints` وبياناته محفوظة).
