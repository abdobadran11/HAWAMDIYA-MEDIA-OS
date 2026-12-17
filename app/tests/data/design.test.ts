import { afterEach, describe, expect, it } from 'vitest';
import { setup } from '../helpers';
import { ROLE_KEYS, ROLE_PERMISSIONS, can } from '@/core/roles';
import { DEFAULT_IDENTITY, DEFAULT_THEME_ID, DEFAULT_TOKENS, resolveActive, type DesignTokens, type Identity } from '@/core/design';
import { publicIdentity } from '@/data/selectors';
import type { DB } from '@/data/db';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const tokens = (over: (t: DesignTokens) => void = () => {}): DesignTokens => { const t = clone(DEFAULT_TOKENS); t.dark.accent = '#F2C94C'; over(t); return t; };
const input = (name = 'هوية اختبار', over?: (t: DesignTokens) => void, identity: Identity = DEFAULT_IDENTITY) => ({ name, tokens: tokens(over), identity });
/** Everything except the design collections: activation must never touch any of it. */
const otherData = (db: DB) => { const { designThemes: _a, designState: _b, audit: _c, ...rest } = db; void _a; void _b; void _c; return JSON.stringify(rest); };

describe('permissions', () => {
  it('the media head and designer draft; only the media head approves; the deputy only views; members see nothing', () => {
    expect(ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes('design.manage')).sort()).toEqual(['designer', 'media_head']);
    expect(ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes('design.approve'))).toEqual(['media_head']);
    expect(ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes('design.view')).sort()).toEqual(['deputy_media_head', 'designer', 'media_head']);
  });
  it('no leadership role (and no other role) can approve a visual identity', () => {
    for (const r of ['secretary_general', 'secretary_branch', 'specialized_secretary', 'deputy_media_head', 'member'] as const) expect(ROLE_PERMISSIONS[r]).not.toContain('design.approve');
  });
  it('a suspended account holds none', () => { expect(can({ id: 'x', status: 'suspended', roles: ['media_head'] }, 'design.view')).toBe(false); });
  it('a member cannot do anything; a deputy cannot draft; a designer cannot approve or activate', () => {
    const m = setup('u_cw'); expect(() => m.act.design.save(input())).toThrow(); expect(() => m.act.design.activate('dsn_demo_green')).toThrow();
    const d = setup('u_dp'); expect(() => d.act.design.save(input())).toThrow();
    const s = setup('u_ds');
    expect(() => s.act.design.decide('dsn_demo_royal', true)).toThrow(); expect(() => s.act.design.activate('dsn_demo_green')).toThrow();
    expect(() => s.act.design.restore(DEFAULT_THEME_ID)).toThrow(); expect(() => s.act.design.retire('dsn_demo_green')).toThrow();
    expect(s.store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
  });
});

describe('seed', () => {
  it('ships the default (active, built-in), one approved sample and one in review', () => {
    const { store } = setup('u_mh');
    expect(store.db.designState).toEqual({ activeId: DEFAULT_THEME_ID, history: [] });
    expect(store.db.designThemes.map((t) => [t.id, t.status])).toEqual([[DEFAULT_THEME_ID, 'approved'], ['dsn_demo_green', 'approved'], ['dsn_demo_royal', 'in_review']]);
    expect(store.db.designThemes[0]!.builtin).toBe(true);
  });
});

describe('drafting', () => {
  it('a designer saves a draft; it stays a draft; unknown fields and bad colours never get stored', () => {
    const { act, store } = setup('u_ds');
    const t = act.design.save(input());
    expect(t).toMatchObject({ status: 'draft', rev: 1, createdBy: 'u_ds' });
    expect(store.db.designThemes.find((x) => x.id === t.id)).toBeTruthy();
    const n = store.db.designThemes.length;
    expect(() => act.design.save(input('س', (x) => { x.dark.paper = 'url(x)'; }))).toThrow();
    expect(() => act.design.save(input('س', (x) => { (x as unknown as Record<string, unknown>).evil = 1; }))).toThrow();
    expect(() => act.design.save(input('<b>x</b>'))).toThrow();
    expect(() => act.design.save({ ...input(), identity: { ...DEFAULT_IDENTITY, orgName: '<script>1</script>' } })).toThrow();
    expect(() => act.design.save({ ...input(), identity: { ...DEFAULT_IDENTITY, logo: 'https://evil.example/x.png' as never } })).toThrow();
    expect(store.db.designThemes).toHaveLength(n);
  });
  it('a draft is edited in place; anything else is not (changes to an approved one go through a new revision)', () => {
    const { act, store } = setup('u_ds');
    const t = act.design.save(input());
    const e = act.design.save({ ...input('اسم جديد'), id: t.id });
    expect(e.id).toBe(t.id); expect(store.db.designThemes.filter((x) => x.id === t.id)).toHaveLength(1); expect(e.name).toBe('اسم جديد');
    expect(() => act.design.save({ ...input(), id: 'dsn_demo_green' })).toThrow(/المسودة/);
    expect(() => act.design.save({ ...input(), id: DEFAULT_THEME_ID })).toThrow();
    expect(() => act.design.save({ ...input(), id: 'dsn_demo_royal' })).toThrow();
  });
  it('contrast failures can be saved as a rough draft but not submitted', () => {
    const { act } = setup('u_ds');
    const t = act.design.save(input('ضعيفة التباين', (x) => { x.dark.ink = '#0A0F35'; }));
    expect(() => act.design.submit(t.id)).toThrow(/4\.5/);
    expect(act.design.save({ ...input('أُصلحت'), id: t.id }).status).toBe('draft');
    act.design.submit(t.id);
  });
});

describe('approval: never by the author, never of an unreadable theme', () => {
  it('submit → approve by someone else → activate; each step is audited', () => {
    const s = setup('u_ds');
    const t = s.act.design.save(input()); s.act.design.submit(t.id);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)).toMatchObject({ status: 'in_review', submittedBy: 'u_ds' });
    s.login('u_mh');
    s.act.design.decide(t.id, true);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)).toMatchObject({ status: 'approved', approvedBy: 'u_mh' });
    s.act.design.activate(t.id);
    expect(s.store.db.designState.activeId).toBe(t.id);
    const actions = s.store.db.audit.filter((a) => a.entity === 'design').map((a) => a.action);
    expect(actions).toEqual(['design_save', 'design_submit', 'design_approve', 'design_activate']);
  });
  it('the media head cannot approve a theme they drafted or submitted themselves', () => {
    const { act } = setup('u_mh');
    const t = act.design.save(input()); act.design.submit(t.id);
    expect(() => act.design.decide(t.id, true)).toThrow(/بنفسك/);
  });
  it('returning needs a reason and sends it back to draft with approval cleared', () => {
    const { act, store } = setup('u_mh');
    expect(() => act.design.decide('dsn_demo_royal', false)).toThrow(/سبب/);
    act.design.decide('dsn_demo_royal', false, 'الألوان غير مناسبة');
    expect(store.db.designThemes.find((x) => x.id === 'dsn_demo_royal')).toMatchObject({ status: 'draft', approvedBy: undefined });
  });
  it('only an in-review theme can be decided', () => {
    const { act } = setup('u_mh');
    expect(() => act.design.decide('dsn_demo_green', true)).toThrow(); expect(() => act.design.decide(DEFAULT_THEME_ID, true)).toThrow();
  });
  it('a tampered in-review theme with unreadable text is not approvable', () => {
    const { act, store } = setup('u_mh');
    const r = store.db.designThemes.find((x) => x.id === 'dsn_demo_royal')!; r.tokens.dark.ink = '#0A1030';
    expect(() => act.design.decide('dsn_demo_royal', true)).toThrow(/4\.5/);
  });
});

describe('activation and restore', () => {
  it('activating changes only the design state: tasks, content, accounts, site and legal are byte-identical', () => {
    const { act, store } = setup('u_mh');
    const before = otherData(store.db);
    act.design.activate('dsn_demo_green');
    expect(otherData(store.db)).toBe(before);
    expect(store.db.designState.activeId).toBe('dsn_demo_green');
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens.brand.gold).toBe('#C9A227');
  });
  it('only approved themes activate; the live one cannot be re-activated', () => {
    const { act } = setup('u_mh');
    expect(() => act.design.activate('dsn_demo_royal')).toThrow(/معتمدة/);
    expect(() => act.design.activate('nope')).toThrow();
    act.design.activate('dsn_demo_green');
    expect(() => act.design.activate('dsn_demo_green')).toThrow(/بالفعل/);
  });
  it('restore goes back to a revision that was live (or the default), and refuses one that never was', () => {
    const { act, store } = setup('u_mh');
    act.design.decide('dsn_demo_royal', true);
    act.design.activate('dsn_demo_green');
    expect(() => act.design.restore('dsn_demo_royal')).toThrow(/سابقًا/);
    act.design.activate('dsn_demo_royal');
    act.design.restore('dsn_demo_green');
    expect(store.db.designState.activeId).toBe('dsn_demo_green');
    act.design.restore(DEFAULT_THEME_ID);
    expect(store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
    expect(store.db.designState.history.map((h) => h.kind)).toEqual(['activate', 'activate', 'restore', 'reset']);
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens).toEqual(DEFAULT_TOKENS);
  });
  it('a new revision of an approved theme never alters the approved one, which stays restorable', () => {
    const { act, store } = setup('u_mh');
    act.design.activate('dsn_demo_green');
    const approvedBefore = JSON.stringify(store.db.designThemes.find((x) => x.id === 'dsn_demo_green'));
    const f = act.design.fork('dsn_demo_green');
    expect(f).toMatchObject({ status: 'draft', rev: 2, parentId: 'dsn_demo_green' });
    act.design.save({ id: f.id, name: f.name, tokens: tokens((x) => { x.brand.gold = '#E0B23C'; }), identity: f.identity, notes: '' });
    expect(JSON.stringify(store.db.designThemes.find((x) => x.id === 'dsn_demo_green'))).toBe(approvedBefore);
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens.brand.gold).toBe('#C9A227'); // the live look did not change
  });
  it('the whole lineage keeps counting revisions', () => {
    const { act } = setup('u_mh');
    const a = act.design.fork('dsn_demo_green'); const b = act.design.fork('dsn_demo_green');
    expect([a.rev, b.rev]).toEqual([2, 3]);
  });
});

describe('retire', () => {
  it('the default and the live theme cannot be retired; a retired one cannot return', () => {
    const { act } = setup('u_mh');
    expect(() => act.design.retire(DEFAULT_THEME_ID)).toThrow(/الأصلية/);
    act.design.activate('dsn_demo_green');
    expect(() => act.design.retire('dsn_demo_green')).toThrow(/مفعّلة/);
    act.design.restore(DEFAULT_THEME_ID);
    act.design.retire('dsn_demo_green');
    expect(() => act.design.activate('dsn_demo_green')).toThrow(); expect(() => act.design.restore('dsn_demo_green')).toThrow();
    expect(() => act.design.fork('dsn_demo_green')).toThrow();
  });
});

describe('public identity', () => {
  it('follows the active approved theme and exposes only whitelisted fields', () => {
    const { act, store } = setup('u_mh');
    expect(Object.keys(publicIdentity(store.db)).sort()).toEqual(['logoAlt', 'logoPath', 'orgName', 'tagline', 'unitName']);
    expect(publicIdentity(store.db).tagline).toBe(DEFAULT_IDENTITY.tagline);
    act.design.activate('dsn_demo_green');
    expect(publicIdentity(store.db).tagline).toBe('نموذج تجريبي لتغيير الهوية');
  });
  it('a draft or in-review identity is never shown, even if someone points the state at it', () => {
    const { store } = setup('u_mh');
    store.db.designState.activeId = 'dsn_demo_royal';
    expect(publicIdentity(store.db).tagline).toBe(DEFAULT_IDENTITY.tagline);
    store.db.designState.activeId = 'ghost';
    expect(publicIdentity(store.db).orgName).toBe(DEFAULT_IDENTITY.orgName);
  });
});

afterEach(() => { localStorage.clear(); });
