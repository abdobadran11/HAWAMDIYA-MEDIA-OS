/**
 * Help centre — pure rules over the guide data (`data/helpGuides.json`).
 * A guide may be written only for a function that exists: every `route` must be a real application screen (checked by a test against the router),
 * and a guide tied to a permission is listed only to people who hold it, so nobody is sent to a page they cannot open.
 */
export const HELP_CATEGORIES = ['start', 'role', 'feature', 'faq', 'trouble'] as const;
export type HelpCategory = (typeof HELP_CATEGORIES)[number];
export const HELP_CATEGORY_LABELS: Record<HelpCategory, string> = {
  start: 'البدء', role: 'دليل كل دور', feature: 'شرح الوظائف', faq: 'أسئلة شائعة', trouble: 'حل المشكلات الشائعة',
};
export interface HelpGuide {
  id: string; category: HelpCategory; title: string; summary: string; steps: string[];
  /** application screen this guide explains, e.g. `/app/plans` */
  route?: string;
  /** shown only to holders of at least one of these permissions */
  perms?: string[];
  /** shown only to holders of at least one of these roles (role guides) */
  roles?: string[];
}

export function visibleGuides(all: HelpGuide[], has: (perm: string) => boolean, roles: readonly string[]): HelpGuide[] {
  return all.filter((g) => (!g.perms || g.perms.some(has)) && (!g.roles || g.roles.some((r) => roles.includes(r))));
}
const norm = (s: string) => s.normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
/** Every typed word must appear somewhere in the guide (diacritics and common letter variants ignored). */
export function searchGuides(list: HelpGuide[], q: string, category: HelpCategory | 'all' = 'all'): HelpGuide[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return list.filter((g) => {
    if (category !== 'all' && g.category !== category) return false;
    const hay = norm(`${g.title} ${g.summary} ${g.steps.join(' ')}`);
    return words.every((w) => hay.includes(w));
  });
}
export function validateGuides(list: HelpGuide[], knownRoutes: readonly string[]): string[] {
  const out: string[] = [], ids = new Set<string>();
  for (const g of list) {
    if (ids.has(g.id)) out.push(`معرّف مكرر ${g.id}`); ids.add(g.id);
    if (!(HELP_CATEGORIES as readonly string[]).includes(g.category)) out.push(`${g.id}: تصنيف غير صالح`);
    if (!g.title.trim() || !g.summary.trim() || !g.steps.length) out.push(`${g.id}: ناقص`);
    if (g.route && !knownRoutes.includes(g.route)) out.push(`${g.id}: الشاشة ${g.route} غير موجودة`);
    if (/<[a-z!/][^>]*>|javascript:/i.test(`${g.title} ${g.summary} ${g.steps.join(' ')}`)) out.push(`${g.id}: وسوم غير مسموحة`);
  }
  return out;
}
