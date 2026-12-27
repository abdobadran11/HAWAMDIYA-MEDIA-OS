import { type FileFp, type ProjectFp, MIN_UNIT_SIZE } from './fingerprint.ts';

/** Structures that also occur in unrelated, public or third-party code. They never count as evidence of copying. */
export interface Background { shingles: Set<number>; structs: Set<string>; exact: Set<string> }
export const emptyBackground = (): Background => ({ shingles: new Set(), structs: new Set(), exact: new Set() });
export function addToBackground(bg: Background, p: ProjectFp): Background {
  for (const f of p.files) { f.shingles.forEach((s) => bg.shingles.add(s)); f.units.forEach((u) => bg.structs.add(u.struct)); bg.exact.add(f.exact); }
  for (const a of p.assets) bg.exact.add(a.exact);
  return bg;
}

export type Verdict = 'none' | 'weak' | 'probable' | 'strong';
export interface Evidence { path: string; matchedIn?: string; kind: 'exact' | 'normalized' | 'structure' | 'component' | 'asset'; detail: string }
export interface Report {
  reference: string; suspect: string;
  exact: number; normalized: number; structure: number; components: number; assets: number;
  haystack: boolean; /** suspect size ÷ reference size (distinct structural patterns) */ sizeRatio: number; /** share of the structure score that counts (1 → 0 across the taper) */ structureWeight: number; score: number; verdict: Verdict; confidence: string; evidence: Evidence[]; notes: string[];
}

export const THRESHOLDS = { weak: 0.15, probable: 0.3, strong: 0.6 } as const;
/**
 * Haystack guard. Structural containment ("how much of the reference's syntax patterns appear in the suspect") grows with the suspect's size:
 * a very large unrelated code base contains almost any common pattern by chance. When the suspect has more than this many times the
 * reference's distinct patterns, structure alone is not evidence; exact, normalized and component matches still count.
 * Cost (documented): a heavily disguised copy hidden inside a much larger host is not flagged by structure alone.
 * Origin: introduced after a held-out check showed a ~12x larger unrelated bundle scoring "probable"; the value 10 is a round number, not fitted.
 */
export const HAYSTACK_RATIO = 10;
/**
 * Taper (batch 17, T37). The guard above was a hard cliff: at 10.3x an unrelated bundle scored 0 on structure, at 9.5x the same bundle
 * scored 0.345 ("probable"), and our own code growing by 3% moved it across. Structure now counts fully up to half the ratio and fades
 * linearly to zero at HAYSTACK_RATIO, so a small change in size can only move the score a little. Both numbers are round fractions of the
 * existing 10, not fitted to any package; exact, normalized and component matches are never weighted down.
 * Cost (documented): a heavily disguised copy hidden in a host between 5x and 10x larger is flagged less by structure alone.
 * It does not remove the dependence on the reference's size, it makes it gradual instead of abrupt.
 */
export const HAYSTACK_TAPER_START = HAYSTACK_RATIO / 2;
export function haystackWeight(ratio: number): number {
  if (!(ratio > HAYSTACK_TAPER_START)) return 1;
  if (ratio >= HAYSTACK_RATIO) return 0;
  return (HAYSTACK_RATIO - ratio) / (HAYSTACK_RATIO - HAYSTACK_TAPER_START);
}
const frac = (hit: number, total: number) => (total === 0 ? 0 : hit / total);
const round = (n: number) => Math.round(n * 1000) / 1000;

/** How much of REFERENCE is found in SUSPECT (containment, not symmetric similarity: a copy inside a bigger project still shows). */
export function compare(ref: ProjectFp, sus: ProjectFp, bg: Background = emptyBackground()): Report {
  if (ref.schema !== sus.schema) throw new Error(`fingerprints of different schemas cannot be compared (${ref.schema} and ${sus.schema}): fingerprint both again`);
  const susExact = new Set(sus.files.map((f) => f.exact)); const susNorm = new Set(sus.files.map((f) => f.normalized));
  const susShingles = new Set(sus.files.flatMap((f) => f.shingles));
  const susStructs = new Map<string, FileFp>(); sus.files.forEach((f) => f.units.forEach((u) => susStructs.set(u.struct, f)));
  const where = new Map<string, string>(); sus.files.forEach((f) => where.set(f.exact, f.path));
  const evidence: Evidence[] = [];

  const codeFiles = ref.files.filter((f) => !bg.exact.has(f.exact) && f.nodes > 0);
  const totalBytes = codeFiles.reduce((a, f) => a + f.bytes, 0);
  const exactBytes = codeFiles.filter((f) => susExact.has(f.exact)).reduce((a, f) => a + f.bytes, 0);
  const normBytes = codeFiles.filter((f) => susNorm.has(f.normalized)).reduce((a, f) => a + f.bytes, 0);
  codeFiles.filter((f) => susExact.has(f.exact)).slice(0, 5).forEach((f) => evidence.push({ path: f.path, matchedIn: where.get(f.exact), kind: 'exact', detail: 'ملف مطابق بايتًا ببايت' }));

  // structure: winnowed syntax k-grams, minus anything seen in unrelated code
  const refShingles = new Set(ref.files.flatMap((f) => f.shingles).filter((s) => !bg.shingles.has(s)));
  let sharedShingles = 0; refShingles.forEach((s) => { if (susShingles.has(s)) sharedShingles++; });
  const structure = frac(sharedShingles, refShingles.size);
  for (const f of codeFiles) {
    const own = f.shingles.filter((s) => !bg.shingles.has(s));
    if (own.length < 8) continue;
    const c = frac(own.filter((s) => susShingles.has(s)).length, own.length);
    if (c >= 0.5) evidence.push({ path: f.path, kind: 'structure', detail: `${Math.round(c * 100)}% من البنية النحوية للملف موجودة في النسخة المشتبه بها` });
  }

  // components: structural hash of each top-level unit, weighted by size
  const units = ref.files.flatMap((f) => f.units.filter((u) => u.size >= MIN_UNIT_SIZE && !bg.structs.has(u.struct)).map((u) => ({ ...u, file: f.path })));
  const weight = units.reduce((a, u) => a + u.size, 0);
  const hitUnits = units.filter((u) => susStructs.has(u.struct));
  const components = frac(hitUnits.reduce((a, u) => a + u.size, 0), weight);
  hitUnits.sort((a, b) => b.size - a.size).slice(0, 8).forEach((u) => evidence.push({ path: u.file, matchedIn: susStructs.get(u.struct)?.path, kind: 'component', detail: `مكوّن/دالة بحجم ${u.size} عقدة مطابقة بنيويًا` }));

  const refAssets = ref.assets.filter((a) => !bg.exact.has(a.exact));
  const susAssetExact = new Set(sus.assets.map((a) => a.exact)); const susAssetNorm = new Set(sus.assets.flatMap((a) => (a.normalized ? [a.normalized] : [])));
  const assetHits = refAssets.filter((a) => susAssetExact.has(a.exact) || (a.normalized && susAssetNorm.has(a.normalized)));
  assetHits.slice(0, 5).forEach((a) => evidence.push({ path: a.path, kind: 'asset', detail: 'أصل مطابق (بايتات أو بعد تطبيع SVG/CSS)' }));

  const exact = frac(exactBytes, totalBytes); const normalized = frac(normBytes, totalBytes); const assets = frac(assetHits.length, refAssets.length);
  const refAll = new Set(ref.files.flatMap((f) => f.shingles)).size;
  const sizeRatio = susShingles.size / Math.max(refAll, 1);
  const haystack = sizeRatio > HAYSTACK_RATIO;
  const structureWeight = haystackWeight(sizeRatio);
  const score = Math.max(exact, normalized, structure * structureWeight, components);
  const verdict: Verdict = score >= THRESHOLDS.strong ? 'strong' : score >= THRESHOLDS.probable ? 'probable' : score >= THRESHOLDS.weak ? 'weak' : 'none';
  const notes = [
    ...(!haystack && structureWeight < 1 && structure >= THRESHOLDS.weak ? [`النسخة المشتبه بها أكبر من المرجع بنحو ${sizeRatio.toFixed(1)} ضعفًا؛ يُخفَّض وزن تشابه البنية تدريجيًا (الوزن ${structureWeight.toFixed(2)}) لأن الكود الكبير يحتوي أنماطًا شائعة بالصدفة.`] : []),
    ...(haystack && structure >= THRESHOLDS.weak ? [`النسخة المشتبه بها أكبر من المرجع بأكثر من ${HAYSTACK_RATIO} أضعاف؛ تشابه البنية وحده لا يُعدّ دليلًا لأن أي كود ضخم يحتوي أنماطًا شائعة بالصدفة (يُحتسب فقط التطابق الدقيق/المُطبَّع/المكوّنات).`] : []),
    'التشابه ليس إثباتًا للنسخ ولا لهوية من نسخ؛ كل تطابق يحتاج مراجعة بشرية قبل أي إجراء.',
    'تُستبعد البنى الموجودة في الكود العام/غير المرتبط (الخلفية) من الأدلة؛ تشابه المكتبات العامة ليس دليلًا.',
    'الأصول المعاد ترميزها (تغيير حجم/ضغط صورة) لا تُكتشف بالتجزئة الدقيقة؛ هذا حد معروف.',
  ];
  return {
    reference: ref.projectId, suspect: sus.projectId, exact: round(exact), normalized: round(normalized), structure: round(structure), components: round(components), assets: round(assets), haystack, sizeRatio: round(sizeRatio), structureWeight: round(structureWeight),
    score: round(score), verdict, confidence: verdict === 'none' ? 'لا دليل' : verdict === 'weak' ? 'ضعيفة — تشابه جزئي قد يكون عرَضيًا' : verdict === 'probable' ? 'متوسطة — مراجعة بشرية لازمة' : 'عالية — مراجعة بشرية قبل أي إجراء', evidence, notes,
  };
}

export function renderReport(r: Report): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return [
    `# تقرير مقارنة — ${r.reference} ↔ ${r.suspect}`, '',
    `**الحكم:** ${r.verdict} (${r.confidence}) — الدرجة ${pct(r.score)}`, '',
    '| الطبقة | نسبة المرجع الموجودة في المشتبه به |', '|---|---|',
    `| مطابقة دقيقة (بايتات) | ${pct(r.exact)} |`, `| مطابقة بعد التطبيع (بلا تعليقات/تنسيق) | ${pct(r.normalized)} |`,
    `| البنية النحوية (AST، أسماء مُمحاة) | ${pct(r.structure)} |`, `| المكوّنات/الدوال | ${pct(r.components)} |`, `| الأصول | ${pct(r.assets)} |`, '',
    '## الأدلة (أمثلة)', ...r.evidence.map((e) => `- [${e.kind}] ${e.path}${e.matchedIn ? ` ↔ ${e.matchedIn}` : ''}: ${e.detail}`), '',
    '## حدود', ...r.notes.map((n) => `- ${n}`), '',
  ].join('\n');
}
