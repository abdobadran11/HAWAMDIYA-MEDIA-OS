import type { FileFp, ProjectFp } from './fingerprint.ts';
import { type Background, emptyBackground } from './similarity.ts';

/**
 * Multi-level fingerprint analysis. The project-wide score (similarity.ts) is a RATIO and so it dilutes as the reference grows or the
 * suspect is large. These levels are size-independent evidence: they count WHAT matched, not what fraction of everything matched.
 *
 *  - file:        each reference file is compared with the single best-matching suspect file (never with the union of the whole suspect,
 *                 which in a large host matches almost anything by chance)
 *  - module:      files grouped by their top folder, with the share of each module that matched
 *  - kind:        components / services / business rules / other, by folder convention (overridable)
 *  - layout:      shape of the folder tree (depth, extension, size bucket) — a weak, informational signal; names are not used
 *  - partial:     a small part copied into something else: at least PARTIAL_MIN_FILES files matched at >= FILE_MATCH, carrying at
 *                 least PARTIAL_MIN_SHINGLES distinct syntax patterns. The constants were fixed BEFORE measuring and are not tuned.
 * A match is a lead for human review, never proof of copying or of who copied.
 */
export const MIN_FILE_SHINGLES = 20;
export const FILE_MATCH = 0.6;
export const PARTIAL_MIN_FILES = 2;
export const PARTIAL_MIN_SHINGLES = 60;

export type Kind = 'component' | 'service' | 'rule' | 'other';
export const KIND_LABELS: Record<Kind, string> = { component: 'مكوّنات وواجهات', service: 'خدمات وبيانات', rule: 'قواعد عمل', other: 'أخرى' };
export type Classifier = (path: string) => Kind;
export const defaultClassifier: Classifier = (p) =>
  /(^|\/)(ui|components?|pages?|views?|layouts?)(\/|$)/i.test(p) ? 'component'
  : /(^|\/)(data|services?|api|gateway|store)(\/|$)/i.test(p) ? 'service'
  : /(^|\/)(core|domain|rules?|logic)(\/|$)/i.test(p) ? 'rule' : 'other';
export const moduleOf = (path: string): string => { const parts = path.split('/'); return parts.length === 1 ? '(root)' : parts[0]; };

export interface FileMatch { path: string; matchedIn: string; containment: number; shingles: number }
export interface Group { name: string; files: number; matched: number; coverage: number }
export interface LevelReport {
  reference: string; suspect: string; eligibleFiles: number; matches: FileMatch[]; matchedShingles: number;
  modules: Group[]; kinds: Record<Kind, Group>; layout: number; partial: boolean; notes: string[];
}
const round = (n: number) => Math.round(n * 1000) / 1000;
const pick = (f: FileFp, bg: Background) => f.shingles.filter((s) => !bg.shingles.has(s));

const layoutTokens = (p: ProjectFp): string[] => [...p.files.map((f) => f.path), ...p.assets.map((a) => a.path)].map((path) => {
  const bytes = p.files.find((f) => f.path === path)?.bytes ?? p.assets.find((a) => a.path === path)?.bytes ?? 0;
  return `${path.split('/').length}|${(path.match(/\.[a-z0-9]+$/i)?.[0] ?? '').toLowerCase()}|${Math.floor(Math.log2(bytes + 1))}`;
});
function layoutSimilarity(ref: ProjectFp, sus: ProjectFp): number {
  const a = layoutTokens(ref); if (a.length === 0) return 0;
  const pool = new Map<string, number>(); layoutTokens(sus).forEach((t) => pool.set(t, (pool.get(t) ?? 0) + 1));
  let hit = 0; for (const t of a) { const n = pool.get(t) ?? 0; if (n > 0) { hit++; pool.set(t, n - 1); } }
  return hit / a.length;
}

export function levels(ref: ProjectFp, sus: ProjectFp, bg: Background = emptyBackground(), classify: Classifier = defaultClassifier): LevelReport {
  const index = new Map<number, number[]>();                        // shingle -> suspect file indexes
  sus.files.forEach((f, i) => { for (const s of new Set(f.shingles)) { const l = index.get(s); if (l) l.push(i); else index.set(s, [i]); } });
  const eligible = ref.files.filter((f) => !bg.exact.has(f.exact) && pick(f, bg).length >= MIN_FILE_SHINGLES);
  const matches: FileMatch[] = [];
  for (const f of eligible) {
    const own = new Set(pick(f, bg)); const count = new Map<number, number>();
    for (const s of own) for (const i of index.get(s) ?? []) count.set(i, (count.get(i) ?? 0) + 1);
    let best = -1, n = 0; for (const [i, c] of count) if (c > n) { n = c; best = i; }
    const containment = n / own.size;
    if (best >= 0 && containment >= FILE_MATCH) matches.push({ path: f.path, matchedIn: sus.files[best].path, containment: round(containment), shingles: own.size });
  }
  const hit = new Set(matches.map((m) => m.path));
  const group = (name: string, files: FileFp[]): Group => { const m = files.filter((f) => hit.has(f.path)).length; return { name, files: files.length, matched: m, coverage: files.length ? round(m / files.length) : 0 }; };
  const byModule = new Map<string, FileFp[]>(); eligible.forEach((f) => byModule.set(moduleOf(f.path), [...(byModule.get(moduleOf(f.path)) ?? []), f]));
  const kinds = Object.fromEntries((['component', 'service', 'rule', 'other'] as Kind[]).map((k) => [k, group(k, eligible.filter((f) => classify(f.path) === k))])) as Record<Kind, Group>;
  const matchedShingles = matches.reduce((a, m) => a + m.shingles, 0);
  const partial = matches.length >= PARTIAL_MIN_FILES && matchedShingles >= PARTIAL_MIN_SHINGLES;
  return {
    reference: ref.projectId, suspect: sus.projectId, eligibleFiles: eligible.length, matches: matches.sort((a, b) => b.shingles - a.shingles), matchedShingles,
    modules: [...byModule].map(([n, fs]) => group(n, fs)).sort((a, b) => b.matched - a.matched || (a.name < b.name ? -1 : 1)), kinds, layout: round(layoutSimilarity(ref, sus)), partial,
    notes: [
      `ملف صغير (أقل من ${MIN_FILE_SHINGLES} نمطًا نحويًا مميزًا) لا يدخل المقارنة: نسخ جزء أصغر من ذلك لا يُكتشف.`,
      'كل ملف يُقارَن بأفضل ملف مشتبه به واحد لا بمجموع المشروع، فلا يتضخم التطابق بحجم المضيف؛ والملف المقسوم على عدة ملفات قد لا يُكتشف هنا (تلتقطه طبقة المكوّنات).',
      'تشابه شكل المجلدات إشارة ضعيفة معلوماتية ولا يدخل في أي حكم.',
      'التطابق دليل للمراجعة البشرية وليس إثباتًا للنسخ ولا لهوية من نسخ.',
    ],
  };
}

export function renderLevels(r: LevelReport): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return [
    `# المستويات — ${r.reference} ↔ ${r.suspect}`, '',
    `**نسخ جزئي محتمل:** ${r.partial ? 'نعم' : 'لا'} — ${r.matches.length} ملفًا من ${r.eligibleFiles} مؤهلًا (${r.matchedShingles} نمطًا نحويًا)`, '',
    '| النوع | ملفات مؤهلة | متطابقة | تغطية |', '|---|---|---|---|',
    ...(Object.keys(r.kinds) as Kind[]).map((k) => `| ${KIND_LABELS[k]} | ${r.kinds[k].files} | ${r.kinds[k].matched} | ${pct(r.kinds[k].coverage)} |`), '',
    '| الوحدة (المجلد) | مؤهلة | متطابقة | تغطية |', '|---|---|---|---|', ...r.modules.map((m) => `| ${m.name} | ${m.files} | ${m.matched} | ${pct(m.coverage)} |`), '',
    `شكل المجلدات (إشارة ضعيفة): ${pct(r.layout)}`, '', '## الملفات المتطابقة', ...r.matches.slice(0, 15).map((m) => `- ${m.path} ↔ ${m.matchedIn} (${pct(m.containment)})`), '',
    '## حدود', ...r.notes.map((n) => `- ${n}`), '',
  ].join('\n');
}
