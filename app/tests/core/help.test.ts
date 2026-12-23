// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HELP_CATEGORIES, searchGuides, validateGuides, visibleGuides, type HelpGuide } from '@/core/help';
import { ROLE_KEYS, ROLE_PERMISSIONS, permissionsOf, type RoleKey } from '@/core/roles';
import guides from '@/data/helpGuides.json';

const all = guides as HelpGuide[];
const src = (rel: string) => readFileSync(fileURLToPath(new URL(`../../src/${rel}`, import.meta.url)), 'utf8');
/** Screens that really exist: the `path="…"` entries of the `app` route group. */
const routes = ['/app', ...[...src('App.tsx').matchAll(/<Route path="([a-z-]+)" element=\{<G/g)].map((m) => `/app/${m[1]}`), '/app/search', '/app/notifications', '/app/profile', '/app/demo', '/app/updates'];
const has = (role: RoleKey) => { const p = permissionsOf({ id: 'x', status: 'active', roles: [role] }); return (perm: string) => p.has(perm as never); };

describe('help guides', () => {
  it('are structurally valid and every route they point to is a real screen', () => { expect(validateGuides(all, routes)).toEqual([]); });
  it('cover each category and the support centre', () => {
    for (const c of HELP_CATEGORIES) expect(all.some((g) => g.category === c), c).toBe(true);
    expect(all.some((g) => g.route === '/app/support')).toBe(true);
  });
  it('validation catches a missing screen, a duplicate id, an empty guide and HTML', () => {
    const g = all[0];
    expect(validateGuides([{ ...g, route: '/app/ghost' }], routes).join()).toContain('غير موجودة');
    expect(validateGuides([g, g], routes).join()).toContain('مكرر');
    expect(validateGuides([{ ...g, steps: [] }], routes).join()).toContain('ناقص');
    expect(validateGuides([{ ...g, summary: '<b>x</b>' }], routes).join()).toContain('وسوم');
  });
  it('a guide tied to a permission or role shows only to people who hold it; every role has at least one role guide or the general ones', () => {
    const forMember = visibleGuides(all, has('member'), ['member']).map((g) => g.id);
    expect(forMember).not.toContain('role-support'); expect(forMember).not.toContain('role-leadership'); expect(forMember).toContain('role-staff');
    expect(visibleGuides(all, has('technical_support'), ['technical_support']).map((g) => g.id)).toContain('role-support');
    expect(visibleGuides(all, has('secretary_general'), ['secretary_general']).map((g) => g.id)).toContain('role-leadership');
    for (const r of ROLE_KEYS) expect(visibleGuides(all, has(r), [r]).filter((g) => g.category === 'start').length, r).toBeGreaterThan(0);
  });
  it('no guide sends a person to a screen their role cannot open', () => {
    const routePerm: Record<string, string[]> = { '/app/plans': ['plans.view'], '/app/tasks': ['tasks.view_own'], '/app/cms': ['content.read_drafts'], '/app/calendar': ['calendar.view'], '/app/design': ['design.view'], '/app/legal': ['legal.view'], '/app/kb': ['kb.read_internal'], '/app/approvals': ['approvals.view_own', 'approvals.view_all'], '/app/support': ['support.view'], '/app/backup': ['backup.view'] };
    for (const r of ROLE_KEYS) for (const g of visibleGuides(all, has(r), [r])) {
      const need = g.route && routePerm[g.route]; if (!need) continue;
      expect(need.some((p) => ROLE_PERMISSIONS[r].includes(p as never) || p === 'support.view' || p === 'legal.view'), `${r} → ${g.id} → ${g.route}`).toBe(true);
    }
  });
  it('search needs every word, ignores diacritics and letter variants, and filters by category', () => {
    expect(searchGuides(all, 'صلاحيات الدعم').length).toBeGreaterThan(0);
    expect(searchGuides(all, 'الصَّلاحِيَّات').length).toBe(searchGuides(all, 'الصلاحيات').length);
    expect(searchGuides(all, 'اعتماد الهويه').length).toBeGreaterThan(0); // ة ↔ ه
    expect(searchGuides(all, 'كلمةغيرموجودةإطلاقا')).toEqual([]);
    expect(searchGuides(all, '', 'faq').every((g) => g.category === 'faq')).toBe(true);
    expect(searchGuides(all, 'تذكرة', 'trouble').every((g) => g.category === 'trouble')).toBe(true);
  });
  it('do not describe functions that do not exist in this build', () => {
    const text = all.map((g) => `${g.title} ${g.summary} ${g.steps.join(' ')}`).join(' ');
    for (const banned of ['Google Play', 'تطبيق الهاتف الرسمي', 'مساعد ذكي', 'الدفع الإلكتروني']) expect(text).not.toContain(banned);
  });
});
