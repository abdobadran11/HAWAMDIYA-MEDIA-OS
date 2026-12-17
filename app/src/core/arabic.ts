/** Arabic text normalisation + lightweight ranked search (no network, no dependencies). */

const DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;

export function normalizeArabic(input: string): string {
  return input
    .normalize('NFKC')
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627') // آأإٱ -> ا
    .replace(/\u0649/g, '\u064A') // ى -> ي
    .replace(/\u0629/g, '\u0647') // ة -> ه
    .replace(/\u0624/g, '\u0648') // ؤ -> و
    .replace(/\u0626/g, '\u064A') // ئ -> ي
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)) // ٠-٩ -> 0-9
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase();
}

export function tokenize(input: string): string[] {
  return normalizeArabic(input)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Strip the definite article / common one-letter prefixes so "الأمانة" matches "أمانة". */
function stem(t: string): string {
  let s = t;
  if (s.length > 4 && s.startsWith('ال')) s = s.slice(2);
  else if (s.length > 3 && /^[وبلفك]/.test(s)) s = s.slice(1);
  return s;
}

export interface Searchable {
  id: string;
  title: string;
  body?: string;
  tags?: string[];
}

/** Score: title hit 5, tag hit 3, body hit 1; every query term must match somewhere (AND). */
export function scoreMatch(doc: Searchable, query: string): number {
  const terms = tokenize(query).map(stem).filter(Boolean);
  if (!terms.length) return 0;
  const title = tokenize(doc.title).map(stem);
  const tags = (doc.tags ?? []).flatMap(tokenize).map(stem);
  const body = tokenize(doc.body ?? '').map(stem);
  let total = 0;
  for (const q of terms) {
    let s = 0;
    if (title.some((t) => t.startsWith(q) || (q.length > 2 && t.includes(q)))) s += 5;
    if (tags.some((t) => t.startsWith(q))) s += 3;
    if (body.some((t) => t.startsWith(q) || (q.length > 2 && t.includes(q)))) s += 1;
    if (s === 0) return 0;
    total += s;
  }
  return total;
}

export function searchDocs<T extends Searchable>(docs: T[], query: string, limit = 50): T[] {
  return docs
    .map((d) => ({ d, s: scoreMatch(d, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.d);
}
