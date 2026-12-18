/** Generates docs/PERMISSIONS-MATRIX.md from src/core/roles.ts (single source of truth). Run: npm run docs:permissions */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PERMISSIONS, PERMISSION_LABELS, ROLE_KEYS, ROLE_LABELS, ROLE_PERMISSIONS, LEADERSHIP_ROLES } from '../src/core/roles';
import { DEFAULT_POLICIES, KIND_LABELS } from '../src/core/approvals';

export function permissionsDoc(): string {
  const head = `| الصلاحية | ${ROLE_KEYS.map((r) => ROLE_LABELS[r]).join(' | ')} |\n|---|${ROLE_KEYS.map(() => ':-:').join('|')}|`;
  const rows = PERMISSIONS.map((p) => `| \`${p}\` — ${PERMISSION_LABELS[p]} | ${ROLE_KEYS.map((r) => (ROLE_PERMISSIONS[r].includes(p) ? '●' : '')).join(' | ')} |`).join('\n');
  const pol = Object.entries(DEFAULT_POLICIES).map(([k, st]) => `| ${KIND_LABELS[k as keyof typeof KIND_LABELS]} | ${st.map((s, i) => `${i + 1}) ${s.roles.map((r) => ROLE_LABELS[r]).join(' أو ')}`).join(' ← ')} |`).join('\n');
  return `# مصفوفة الصلاحيات (PERMISSIONS-MATRIX)

> **حالة: مقترحة (DRAFT) — لم يعتمدها المالك بعد، باستثناء صلاحيات الهوية البصرية (\`design.*\`) التي اعتمدها المالك بقرار مستقل (قرار الدفعة 12: أمين الإعلام ونائبه والمصمم وعرض الأمين العام وأمين الحوامدية، مع اعتماد مؤسسي إضافي \`design.approve_official\` للأمين العام وحده في Preview، ولا يمنحه إنشاءً ولا تعديلًا ولا تفعيلًا؛ اعتماده في Stable للقرار التنظيمي النهائي). هذا القرار ليس اعتمادًا لبقية المصفوفة.** هذا الملف مولَّد تلقائيًا من \`app/src/core/roles.ts\` (npm run docs:permissions) وتتطابق معه قاعدة البيانات عبر اختبار آلي. لا تُمنح أي صلاحية تلقائيًا من نصوص المستندات المرجعية؛ المصفوفة قرار يعتمده المالك ثم تُختبر.

## فصل الطبقات
1. **المسمى التنظيمي** (نص للعرض، مثل «أمين الإعلام»): لا يمنح أي صلاحية.
2. **الدور التقني** (RBAC): مجموعة صلاحيات. يمكن للحساب أكثر من دور.
3. **الصلاحية الدقيقة**: وحدة الفحص في الواجهة والخادم وقاعدة البيانات (RLS).

الأدوار القيادية: ${LEADERSHIP_ROLES.map((r) => ROLE_LABELS[r]).join('، ')}.

## قواعد مانعة للتصعيد (مختبرة)
- لا يغيّر أي مستخدم دوره أو حالته بنفسه.
- منح الأدوار القيادية يتطلب \`roles.grant_leadership\` (غير ممنوحة لأمين الإعلام).
- لا يمنح أحد دورًا يحمل صلاحية لا يملكها.
- أمين الإعلام لا يصدر القرارات ولا يوقف الحسابات القيادية ولا يعطّل الرقابة.
- الحسابات الجديدة: \`pending\` بلا أي دور.

## سلاسل الاعتماد الافتراضية (افتراضات تحتاج اعتماد المالك)
| نوع الطلب | المراحل |
|---|---|
${pol}

## المصفوفة
${head}
${rows}
`;
}
const out = fileURLToPath(new URL('../../docs/PERMISSIONS-MATRIX.md', import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) { writeFileSync(out, permissionsDoc()); console.log('wrote', out); }
