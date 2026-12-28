// Generates docs/THIRD-PARTY-NOTICES.md from the production dependency closure in package-lock.json + each package's LICENSE file.
// Run: node scripts/gen-third-party.mjs   (writes ../docs/THIRD-PARTY-NOTICES.md)
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const root = resolve(new URL('..', import.meta.url).pathname);
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const closure = new Set();
const walk = (name, from) => {
  const key = [`${from}/node_modules/${name}`, `node_modules/${name}`].find((c) => lock.packages[c]);
  if (!key || closure.has(key)) return;
  closure.add(key);
  const p = lock.packages[key];
  for (const d of Object.keys({ ...p.dependencies, ...p.optionalDependencies })) walk(d, key);
};
// workbox-window ships inside the app bundle (service-worker registration), although vite-plugin-pwa is a build-time dependency.
for (const d of [...Object.keys(pkg.dependencies), 'workbox-window']) walk(d, '');
const rows = [...closure].map((k) => {
  const dir = join(root, k); const j = existsSync(join(dir, 'package.json')) ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) : {};
  let copyright = '';
  const lf = existsSync(dir) ? readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f)) : undefined;
  if (lf) copyright = (readFileSync(join(dir, lf), 'utf8').split('\n').find((l) => /copyright/i.test(l)) ?? '').trim().slice(0, 140);
  const lic = typeof j.license === 'object' ? j.license?.type : j.license ?? lock.packages[k].license ?? 'UNKNOWN';
  return { name: k.replace(/^.*node_modules\//, ''), version: j.version ?? lock.packages[k].version, license: lic, copyright };
}).sort((a, b) => a.name.localeCompare(b.name));
const PERMISSIVE = /^(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD)$/;
const flagged = rows.filter((r) => !PERMISSIVE.test(r.license));
const md = `# إشعارات الجهات الخارجية (Third-Party Notices)

> مولَّد آليًا بـ\`app/scripts/gen-third-party.mjs\` من \`package-lock.json\`. لا تُحذف إشعارات حقوق النشر أدناه. لا يُعدّ هذا الملف رأيًا قانونيًا.

## مكتبات الإنتاج (تدخل في حزمة المتصفح)
| المكتبة | الإصدار | الترخيص | حقوق النشر (من ملف الترخيص) |
|---|---|---|---|
${rows.map((r) => `| ${r.name} | ${r.version} | ${r.license} | ${r.copyright.replace(/\|/g, '/')} |`).join('\n')}

الإجمالي: ${rows.length} حزمة. غير المتساهلة/تحتاج انتباهًا: ${flagged.length ? flagged.map((r) => `${r.name} (${r.license})`).join('، ') : 'لا يوجد'}.

## أصول وخطوط ليست مكتبات npm
| الأصل | المصدر | الترخيص/الوضع | ملاحظة |
|---|---|---|---|
| خط Cairo | Google Fonts (يُحمَّل وقت التشغيل من fonts.googleapis.com) | SIL Open Font License 1.1 | يلزم الاحتفاظ بإشعار الترخيص. التحميل من طرف ثالث يكشف عنوان IP للزائر لـGoogle؛ يُوصى بالاستضافة الذاتية (انظر docs/LICENSING-OPTIONS.md) |
| أيقونات lucide-react | npm | ISC (+ MIT لأجزاء Feather) | داخل الحزمة |
| شعار الحزب وغلافه (assets/brand) | الجهة المستفيدة | **ملك الجهة المستفيدة**، ليست مفتوحة الترخيص | لا تُنسب للمطوّر ولا تُرخَّص مع الكود |
| فيديو المقدمة القديم (\`intro.mp4\`) | من النسخة V1 | حقوقه **غير مؤكدة** | أُزيل من التطبيق في الدفعة 21 وحلّت محله افتتاحيات Three.js من إنتاجنا؛ يبقى في \`reference/v1\` فقط |
| GSAP | npm | "Standard no-charge license" (ليس OSI) | الاستخدام مجاني بما فيه التجاري، مع قيود (كبناء أدوات منافسة لـGSAP). يلزم مراجعتها قبل أي ترخيص نهائي للكود |

## أدوات البناء والاختبار (لا تُوزَّع داخل الحزمة)
React plugin وVite وTypeScript وTailwind وVitest وPlaywright وaxe-core وPGlite وغيرها: تراخيصها متساهلة في الغالب، وتُراجع عبر \`npm ls\`/SBOM. لا تُنشر ضمن المخرجات سوى ما يُجمَّع في الحزمة.
`;
writeFileSync(resolve(root, '..', 'docs', 'THIRD-PARTY-NOTICES.md'), md);
console.log(`written: ${rows.length} packages, flagged: ${flagged.length}`);
