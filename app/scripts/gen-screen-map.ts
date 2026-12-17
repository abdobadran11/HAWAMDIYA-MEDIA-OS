/**
 * Generates docs/SCREEN-MAP.md from src/App.tsx (routes, guards) and the page sources (core modules each screen depends on).
 * Single source of truth: the code. CI fails if the committed file differs. Run: npm run docs:screens
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = (p: string) => join(root, 'src', p);

/** component identifier → source file (relative to src), from `import X from`, `import { A, B } from` and `lazy(() => import(...))`. */
function importMap(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of text.matchAll(/^import\s+(\w+)\s+from\s+'@\/([^']+)'/gm)) m.set(x[1]!, x[2]!);
  for (const x of text.matchAll(/^import\s+\{([^}]+)\}\s+from\s+'@\/([^']+)'/gm)) for (const n of x[1]!.split(',')) m.set(n.trim().split(/\s+as\s+/).pop()!, x[2]!);
  for (const x of text.matchAll(/const\s+(\w+)\s*=\s*lazy\(\(\)\s*=>\s*import\('@\/([^']+)'\)\)/g)) m.set(x[1]!, x[2]!);
  return m;
}
const fileFor = (mod: string) => ['.tsx', '.ts', '/index.tsx'].map((e) => src(mod + e)).find(existsSync);
/** A screen's own file plus the files of its folder of the same name (e.g. pages/app/Design.tsx + pages/app/design/*). */
function screenFiles(mod: string): string[] {
  const f = fileFor(mod); if (!f) return [];
  const out = [f];
  const dir = f.replace(/\.tsx?$/, '').replace(/([^/]+)$/, (n) => n.toLowerCase());
  if (existsSync(dir) && statSync(dir).isDirectory()) for (const n of readdirSync(dir)) if (/\.tsx?$/.test(n)) out.push(join(dir, n));
  return out;
}
const coreOf = (files: string[]) => [...new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/from\s+'@\/core\/(\w+)'/g)].map((x) => x[1]!)))].sort();

export function screenMapDoc(): string {
  const app = readFileSync(src('App.tsx'), 'utf8'), imports = importMap(app);
  type Row = { path: string; comp: string; perm: string; area: 'عام' | 'التطبيق' };
  const rows: Row[] = []; let area: Row['area'] = 'عام';
  for (const line of app.split('\n')) {
    if (/<Route element=\{<PublicLayout/.test(line)) area = 'عام';
    if (/<Route path="app"/.test(line)) area = 'التطبيق';
    if (/<Route path="home"/.test(line)) area = 'عام';
    const index = /<Route index element=\{(?:<G[^>]*>)?<(\w+)/.exec(line);
    const m = /<Route path="([^"]+)" element=\{(?:<G(?: perm=(?:"([^"]+)"|\{(\[[^\]]+\])\}))?>)?<(\w+)/.exec(line);
    const prefix = area === 'التطبيق' ? '/app/' : '/';
    if (index) rows.push({ path: area === 'التطبيق' ? '/app' : '/', comp: index[1]!, perm: area === 'التطبيق' ? 'حساب نشط' : '—', area });
    else if (m && m[1] !== 'app' && m[1] !== 'home' && m[1] !== '*') rows.push({ path: prefix + m[1], comp: m[4]!, perm: m[2] ?? (m[3] ? m[3].replace(/['"[\]]/g, '').split(',').map((s) => s.trim()).join(' أو ') : area === 'التطبيق' ? 'حساب نشط' : '—'), area });
  }
  const table = (a: Row['area']) => rows.filter((r) => r.area === a).map((r) => {
    const mod = imports.get(r.comp); const files = mod ? screenFiles(mod) : [];
    const core = coreOf(files);
    return `| \`${r.path}\` | ${r.comp} | \`${mod ? `src/${mod}` : '—'}\` | ${r.perm === '—' || r.perm === 'حساب نشط' ? r.perm : r.perm.split(' أو ').map((p) => `\`${p}\``).join(' أو ')} | ${core.length ? core.map((c) => `\`${c}\``).join('، ') : '—'} |`;
  }).join('\n');
  return `# خريطة الشاشات والاعتماديات (SCREEN-MAP)

> مولَّد تلقائيًا من \`app/src/App.tsx\` ومصادر الصفحات (\`npm run docs:screens\`). لا تعدّله يدويًا؛ يفشل CI إن اختلف عن الكود.

## الشاشات العامة
| المسار | الشاشة | الملف | الصلاحية | وحدات المنطق (core) التي تعتمد عليها |
|---|---|---|---|---|
${table('عام')}

## شاشات التطبيق (تتطلب تسجيل دخول)
| المسار | الشاشة | الملف | الصلاحية | وحدات المنطق (core) التي تعتمد عليها |
|---|---|---|---|---|
${table('التطبيق')}

## اتجاه الاعتماديات بين الطبقات (يفرضه اختبار \`tests/architecture.test.ts\`)
\`\`\`
core  ←  data  ←  app (context, layouts)  ←  ui  ←  pages
\`\`\`
- \`core\`: قواعد العمل النقية؛ لا تستورد من data/app/ui/pages (يُستثنى استيراد نوع \`DB\` فقط).
- \`data\`: المخزن والإجراءات والمحددات؛ لا تستورد من app/ui/pages.
- \`ui\` و\`app\`: لا تستوردان \`pages\`.
- **الهوية البصرية** (\`core/design.ts\`, \`ui/ThemeScope.tsx\`, \`ui/designApply.ts\`, \`pages/app/design/*\`) منفصلة: \`core/design.ts\` لا يستورد سوى أنواع المعرّفات والتواريخ، وأي وحدة منطق أخرى لا تستورد منه، وشاشات التصميم لا تصل إلى طبقة البيانات إلا عبر سياق التطبيق.

## البيانات المحلية لكل شاشة
تُقرأ الشاشات من \`useApp().db\` (لقطة Preview الصناعية) وتكتب عبر \`act.*\` فقط؛ كل إجراء يستدعي \`require(permission)\` أولًا. الشاشات العامة تقرأ من \`data/selectors.ts\` (قوائم بيضاء) لا من \`db\` مباشرة.
`;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const out = resolve(root, '..', 'docs', 'SCREEN-MAP.md');
  writeFileSync(out, screenMapDoc());
  console.log('wrote', out);
}
