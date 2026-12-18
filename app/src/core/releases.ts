/** Release notes and database-migration status shown in the Update Center. Pure data rules: no imports, nothing here touches a database or a network. */
export type ReleaseArea = 'identity' | 'security' | 'data' | 'content' | 'accounts' | 'delivery' | 'ip';
export const AREA_LABELS: Record<ReleaseArea, string> = {
  identity: 'الهوية والتصميم', security: 'الأمان والصلاحيات', data: 'البيانات وقاعدة البيانات', content: 'المحتوى والموقع', accounts: 'الحسابات والدعوات', delivery: 'النشر والتحديث', ip: 'حماية الملكية الفكرية',
};
export const AREAS = Object.keys(AREA_LABELS) as ReleaseArea[];

export interface ReleaseNote {
  /** unique, e.g. "13" */ batch: string;
  /** yyyy-mm-dd */ date: string;
  title: string;
  areas: ReleaseArea[];
  highlights: string[];
  /** ids of migrations (e.g. "0012") this batch added or changed */ migrations: string[];
  /** decisions still waiting for the owner */ ownerDecisions: string[];
  pr?: number;
}

export interface MigrationRecord {
  id: string; title: string;
  /** a rollback script exists in supabase/rollback */ rollback: boolean;
  /** where it was tested: never claims more than that */ testedOn: 'pglite';
  /** this project never applies migrations to the production database from the app or from a session */ production: 'not_applied';
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^\d{4}$/;
const BAD = /<[a-z!/][^>]*>|javascript:/i;

/** Problems that make the notes unfit to show (empty list = fine). Newest first, unique batches, no dangling migration, no markup. */
export function validateReleases(notes: ReleaseNote[], migrations: MigrationRecord[]): string[] {
  const errs: string[] = [];
  const known = new Set(migrations.map((m) => m.id));
  if (known.size !== migrations.length) errs.push('معرّفات migrations مكررة');
  const seen = new Set<string>();
  notes.forEach((n, i) => {
    const w = `الدفعة ${n.batch}`;
    if (seen.has(n.batch)) errs.push(`${w}: مكررة`); seen.add(n.batch);
    if (!DATE.test(n.date) || Number.isNaN(Date.parse(n.date))) errs.push(`${w}: تاريخ غير صالح`);
    if (i > 0 && notes[i - 1]!.date < n.date) errs.push(`${w}: الترتيب يجب أن يكون من الأحدث إلى الأقدم`);
    if (!n.title.trim() || n.highlights.length === 0 || n.highlights.some((h) => !h.trim())) errs.push(`${w}: عنوان وبنود مطلوبة`);
    if (n.areas.length === 0 || n.areas.some((a) => !AREAS.includes(a))) errs.push(`${w}: مجال غير معروف`);
    for (const m of n.migrations) if (!known.has(m)) errs.push(`${w}: migration ${m} غير موجودة في السجل`);
    if ([n.title, ...n.highlights, ...n.ownerDecisions].some((t) => BAD.test(t))) errs.push(`${w}: وسوم غير مسموحة`);
    if (n.pr !== undefined && (!Number.isInteger(n.pr) || n.pr < 1)) errs.push(`${w}: رقم PR غير صالح`);
  });
  for (const m of migrations) if (!ID.test(m.id) || !m.title.trim()) errs.push(`migration ${m.id}: بيانات غير صالحة`);
  return errs;
}

/** Filter by area and by a plain-text query over title, highlights and owner decisions. */
export function filterReleases(notes: ReleaseNote[], area: ReleaseArea | 'all', query: string): ReleaseNote[] {
  const q = query.trim().toLowerCase();
  return notes.filter((n) => (area === 'all' || n.areas.includes(area)) && (!q || [n.title, ...n.highlights, ...n.ownerDecisions].some((t) => t.toLowerCase().includes(q))));
}

/** Decisions still open across all shown batches, de-duplicated and in order. */
export const openDecisions = (notes: ReleaseNote[]): string[] => [...new Set(notes.flatMap((n) => n.ownerDecisions))];
