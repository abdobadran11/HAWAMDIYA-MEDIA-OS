import { beforeEach, describe, expect, it } from 'vitest';
import { Store } from '@/data/store';
import { makeActions } from '@/data/actions';
import { buildSeed } from '@/data/seed';
import { DB_VERSION } from '@/data/db';
import { BACKUP_KEY, CORRUPT_KEY, MIN_SUPPORTED, STEPS, loadAndMigrate, migrateSnapshot, restoreFromBackup, storageKey, validateShape } from '@/data/localMigrate';

const NOW = new Date('2026-12-17T10:00:00Z');
const seed = () => buildSeed(NOW);
type Mut = Record<string, unknown> & { tasks: { id: string }[]; content: { id: string }[] };
/** A snapshot as the v5 build stored it: edited by the user and without the `site` collection. */
function v5Snapshot() {
  const db = seed() as unknown as Mut;
  const { site: _site, ...rest } = db; void _site;
  return { ...rest, version: 5, tasks: [...db.tasks, { ...db.tasks[0], id: 'tk_user_made', title: 'مهمة أنشأها المستخدم' }], content: [...db.content, { ...db.content[0], id: 'ct_user_draft', title: 'مسودة المستخدم', status: 'draft' }] };
}
const putV5 = (s = v5Snapshot()) => localStorage.setItem('hmos.preview.db.v5', JSON.stringify(s));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('the migration registry', () => {
  it('has an explicit step for every supported version below the current one (a bump without a step fails CI)', () => {
    for (let v = MIN_SUPPORTED; v < DB_VERSION; v++) expect(STEPS[v], `no step for v${v}→v${v + 1}`).toBeTypeOf('function');
  });
  it('local snapshot migrations are independent of supabase/migrations (different module, different version space)', () => {
    expect(storageKey()).toMatch(/^hmos\.preview\.db\.v\d+$/);
  });
});

describe('opening the app with a v5 snapshot (not just a PWA file upgrade)', () => {
  it('migrates on open and keeps tasks, drafts, session and preferences', () => {
    putV5();
    localStorage.setItem('hmos.theme', 'light');
    sessionStorage.setItem('hmos.preview.session', 'u_mh');
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION);
    expect(st.db.tasks.some((t) => t.id === 'tk_user_made')).toBe(true);
    expect(st.db.content.some((c) => c.id === 'ct_user_draft' && c.status === 'draft')).toBe(true);
    expect(st.db.site.sections.length).toBeGreaterThan(0);
    expect(st.me?.id).toBe('u_mh');
    expect(localStorage.getItem('hmos.theme')).toBe('light');
    expect(st.localData.status).toBe('migrated');
    expect(localStorage.getItem(BACKUP_KEY)).toContain('tk_user_made');
    expect(localStorage.getItem('hmos.preview.db.v5')).not.toBeNull(); // nothing is deleted before a verified write
  });
  it('keeps user-made banners and home settings, and prunes v5 only after the first verified write', () => {
    const st1 = new Store({ persist: true, now: NOW });
    const act = makeActions(st1); act.demo.switchTo('u_mh');
    act.site.setSection('news', false);
    const b = act.site.saveBanner({ kind: 'text', title: 'بنر المستخدم', text: 'x' });
    const snap = { ...JSON.parse(localStorage.getItem(storageKey())!), version: 5 };
    localStorage.clear(); putV5(snap);
    const st2 = new Store({ persist: true, now: NOW });
    expect(st2.db.site.sections.find((s) => s.id === 'news')?.visible).toBe(false);
    expect(st2.db.site.banners.some((x) => x.id === b.id)).toBe(true);
    expect(localStorage.getItem('hmos.preview.db.v5')).not.toBeNull();
    makeActions(st2).demo.switchTo('u_mh'); // first write after load
    expect(localStorage.getItem(storageKey())).not.toBeNull();
    expect(localStorage.getItem('hmos.preview.db.v5')).toBeNull();
    expect(st2.localData.status).toBe('migrated');
  });
});

describe('v6 → v7 (invitations)', () => {
  it('a v6 snapshot keeps its data and gains the invitations collection; v5 chains through both steps', () => {
    const base = seed() as unknown as Mut;
    const { invitations: _i, ...v6 } = base; void _i;
    const snap6 = { ...v6, version: 6, tasks: [...base.tasks, { ...base.tasks[0], id: 'tk_v6', title: 'مهمة v6' }] };
    localStorage.setItem('hmos.preview.db.v6', JSON.stringify(snap6));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION);
    expect(st.db.tasks.some((t) => t.id === 'tk_v6')).toBe(true);
    expect(Array.isArray(st.db.invitations)).toBe(true);
    // v5 → v7 in one open
    localStorage.clear();
    const { invitations: _j, ...v5base } = base; void _j;
    const { site: _s, ...v5 } = v5base as Record<string, unknown>; void _s;
    localStorage.setItem('hmos.preview.db.v5', JSON.stringify({ ...v5, version: 5 }));
    const st2 = new Store({ persist: true, now: NOW });
    expect(st2.db.version).toBe(DB_VERSION);
    expect(st2.db.site.sections.length).toBeGreaterThan(0);
    expect(Array.isArray(st2.db.invitations)).toBe(true);
    expect(st2.localData.status).toBe('migrated');
  });
});

describe('refusals leave the data untouched', () => {
  it('a missing step is refused, never auto-bumped (multi-version chains need every step)', () => {
    const s = seed();
    const old = { ...(s as unknown as Record<string, unknown>), version: 5 };
    const stepA = (d: Record<string, unknown> & { version: number }) => ({ ...d, version: 6 });
    // chain 5→6→7→8 works when every step exists
    const ok = migrateSnapshot(old, { ...s, version: 8 } as never, { target: 8, steps: { 5: stepA, 6: (d) => ({ ...d, version: 7 }), 7: (d) => ({ ...d, version: 8 }) } });
    expect(ok.ok).toBe(true);
    // …and is refused when one is missing
    const bad = migrateSnapshot(old, { ...s, version: 8 } as never, { target: 8, steps: { 5: stepA, 7: (d) => ({ ...d, version: 8 }) } });
    expect(bad).toMatchObject({ ok: false, reason: 'missing_step' });
  });
  it('a step that does not produce the next version is refused as invalid', () => {
    const s = seed();
    const out = migrateSnapshot({ ...(s as unknown as Record<string, unknown>), version: 5 }, s, { steps: { 5: (d) => ({ ...d, version: 99 }) } });
    expect(out).toMatchObject({ ok: false, reason: 'invalid' });
  });
  it('a throwing step is refused with its message', () => {
    const s = seed();
    const out = migrateSnapshot({ ...(s as unknown as Record<string, unknown>), version: 5 }, s, { steps: { 5: () => { throw new Error('boom'); } } });
    expect(out).toMatchObject({ ok: false, reason: 'invalid' });
  });
  it('newer, too-old, corrupt and structurally invalid snapshots are refused with a reason', () => {
    const s = seed();
    expect(migrateSnapshot({ ...s, version: DB_VERSION + 1 }, s)).toMatchObject({ reason: 'newer' });
    expect(migrateSnapshot({ ...s, version: MIN_SUPPORTED - 1 }, s)).toMatchObject({ reason: 'unsupported' });
    expect(migrateSnapshot('garbage', s)).toMatchObject({ reason: 'corrupt' });
    expect(migrateSnapshot({ version: 'x' }, s)).toMatchObject({ reason: 'corrupt' });
    expect(migrateSnapshot({ ...s, accounts: [] }, s)).toMatchObject({ reason: 'invalid' });
    expect(migrateSnapshot({ ...s, tasks: 'nope' }, s)).toMatchObject({ reason: 'invalid' });
    expect(validateShape({ ...s }, s)).toBeNull();
  });
  it('opening with only a newer snapshot: refused, shown, and the newer data is still there', () => {
    const newer = JSON.stringify({ ...seed(), version: DB_VERSION + 1 });
    localStorage.setItem(`hmos.preview.db.v${DB_VERSION + 1}`, newer);
    const st = new Store({ persist: true, now: NOW });
    expect(st.localData).toMatchObject({ status: 'refused', reason: 'newer' });
    expect(localStorage.getItem(`hmos.preview.db.v${DB_VERSION + 1}`)).toBe(newer);
    makeActions(st).demo.switchTo('u_mh');
    expect(localStorage.getItem(`hmos.preview.db.v${DB_VERSION + 1}`)).toBe(newer); // still untouched after writes
  });
  it('an unsupported old snapshot is never pruned by a later write', () => {
    localStorage.setItem('hmos.preview.db.v3', JSON.stringify({ ...seed(), version: 3 }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.localData).toMatchObject({ status: 'refused', reason: 'unsupported' });
    makeActions(st).demo.switchTo('u_mh');
    expect(localStorage.getItem('hmos.preview.db.v3')).not.toBeNull();
  });
  it('a corrupt current snapshot is quarantined and the older valid one is used', () => {
    putV5();
    localStorage.setItem(storageKey(), '{not json');
    const r = loadAndMigrate(localStorage, seed);
    expect(r.state.status).toBe('migrated');
    expect(r.db?.tasks.some((t) => t.id === 'tk_user_made')).toBe(true);
    expect(localStorage.getItem(CORRUPT_KEY)).toBe('{not json');
  });
});

/** A storage whose behaviour can be broken to simulate quota errors and interrupted/partial writes. */
class FlakyStorage implements Storage {
  m = new Map<string, string>();
  failSet: ((k: string) => boolean) | null = null;
  corruptRead: ((k: string) => boolean) | null = null;
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { const v = this.m.get(k) ?? null; return v !== null && this.corruptRead?.(k) ? v.slice(0, Math.floor(v.length / 2)) : v; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { if (this.failSet?.(k)) throw new DOMException('quota', 'QuotaExceededError'); this.m.set(k, v); }
}

describe('failed or interrupted writes keep the previous copies', () => {
  const open = (ls: FlakyStorage) => {
    Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
    return new Store({ persist: true, now: NOW });
  };
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
  const restore = () => Object.defineProperty(globalThis, 'localStorage', real);

  it('quota error: old snapshot is kept, a clear status is shown, and a later successful write recovers', () => {
    const ls = new FlakyStorage(); ls.setItem('hmos.preview.db.v5', JSON.stringify(v5Snapshot()));
    try {
      const st = open(ls);
      ls.failSet = (k) => k === storageKey();
      makeActions(st).demo.switchTo('u_mh');
      expect(st.localData.status).toBe('write_failed');
      expect(st.localData.message).toMatch(/لم يُحذف/);
      expect(ls.getItem('hmos.preview.db.v5')).not.toBeNull();
      ls.failSet = null;
      makeActions(st).demo.switchTo('u_mh');
      expect(st.localData.status).toBe('ok');
      expect(ls.getItem('hmos.preview.db.v5')).toBeNull(); // pruned only now
    } finally { restore(); }
  });
  it('interrupted write (read-back is truncated): not accepted as success and nothing is pruned', () => {
    const ls = new FlakyStorage(); ls.setItem('hmos.preview.db.v5', JSON.stringify(v5Snapshot()));
    try {
      const st = open(ls);
      ls.corruptRead = (k) => k === storageKey();
      makeActions(st).demo.switchTo('u_mh');
      expect(st.localData.status).toBe('write_failed');
      expect(ls.getItem('hmos.preview.db.v5')).not.toBeNull();
    } finally { restore(); }
  });
  it('the backup copy failing to save does not lose the source snapshot', () => {
    const ls = new FlakyStorage(); ls.setItem('hmos.preview.db.v5', JSON.stringify(v5Snapshot()));
    ls.failSet = (k) => k === BACKUP_KEY;
    const r = loadAndMigrate(ls, seed);
    expect(r.state.status).toBe('migrated');
    expect(ls.getItem('hmos.preview.db.v5')).not.toBeNull();
  });
});

describe('restore', () => {
  it('restores the pre-migration backup on request', () => {
    putV5();
    const st = new Store({ persist: true, now: NOW });
    st.commit((d) => ({ ...d, tasks: [] }));
    expect(st.db.tasks).toHaveLength(0);
    const r = st.restoreBackup();
    expect(r.ok).toBe(true);
    expect(st.db.tasks.some((t) => t.id === 'tk_user_made')).toBe(true);
  });
  it('failed restore (no backup / corrupt backup) reports clearly and changes nothing', () => {
    const st = new Store({ persist: true, now: NOW });
    st.commit((d) => ({ ...d, tasks: [] }));
    expect(st.restoreBackup()).toMatchObject({ ok: false });
    expect(st.db.tasks).toHaveLength(0);
    localStorage.setItem(BACKUP_KEY, '{broken');
    expect(restoreFromBackup(localStorage, seed())).toMatchObject({ ok: false });
    expect(st.restoreBackup().ok).toBe(false);
    expect(st.db.tasks).toHaveLength(0);
  });
  it('reset stays an explicit action and survives a reload when not invoked', () => {
    const st = new Store({ persist: true, now: NOW });
    makeActions(st).demo.switchTo('u_mh');
    st.commit((d) => ({ ...d, tasks: [] }));
    expect(new Store({ persist: true, now: NOW }).db.tasks).toHaveLength(0);
    makeActions(st).demo.reset();
    expect(st.db.tasks.length).toBeGreaterThan(0);
  });
});

describe('v7 → v8 (richer content metadata)', () => {
  it('existing content keeps every field and gets neutral defaults; a v5 snapshot chains through all steps', () => {
    const base = seed() as unknown as Mut;
    const old = (base.content as Record<string, unknown>[]).map((c) => { const { category: _a, tags: _b, pinned: _c, breaking: _d, relatedEventIds: _e, ...rest } = c; void _a; void _b; void _c; void _d; void _e; return rest; });
    old[0] = { ...old[0], id: 'ct_old', title: 'خبر قديم' };
    localStorage.setItem('hmos.preview.db.v7', JSON.stringify({ ...base, version: 7, content: old }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION);
    const c = st.db.content.find((x) => x.id === 'ct_old')!;
    expect(c.title).toBe('خبر قديم'); expect(c.category).toBe('general'); expect(c.tags).toEqual([]); expect(c.pinned).toBe(false); expect(c.breaking).toBe(false); expect(c.relatedEventIds).toEqual([]);
    expect(st.db.content).toHaveLength(old.length);
    expect(st.localData.status).toBe('migrated');
  });
});

describe('v8 → v9 (legal documents and consent log)', () => {
  it('adds the unapproved legal drafts and an empty consent log; tasks, drafts, banners and the user’s own work are untouched', () => {
    const base = seed() as unknown as Mut & { site: { banners: unknown[] } };
    const { legalDocs: _l, consents: _c, ...rest } = base as Record<string, unknown>; void _l; void _c;
    const banner = { id: 'bn_user', kind: 'text', title: 'بنر المستخدم', text: '', durationMs: 6000, transition: 'fade', showOn: 'all', active: true, status: 'draft', revisions: [] };
    localStorage.setItem('hmos.preview.db.v8', JSON.stringify({ ...rest, version: 8, site: { ...base.site, banners: [banner] }, tasks: [...base.tasks, { ...base.tasks[0], id: 'tk_v8_user', title: 'مهمة المستخدم' }] }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION);
    expect(st.db.legalDocs.filter((d) => !d.demo).every((d) => d.status === 'draft')).toBe(true);
    expect(st.db.legalDocs.some((d) => d.demo && d.status === 'approved')).toBe(true);
    expect(st.db.consents).toEqual([]);
    expect(st.db.tasks.some((t) => t.id === 'tk_v8_user')).toBe(true);
    expect(st.db.site.banners.map((b) => b.id)).toContain('bn_user');
    expect(st.localData.status).toBe('migrated');
  });
  it('an existing consent log or legal collection in a snapshot is never replaced by the seed', () => {
    const base = seed() as unknown as Record<string, unknown>;
    const mine = [{ id: 'cs1', userId: 'u_cw', docId: 'legal_demo', version: 1, kind: 'accepted', at: '2026-12-01T00:00:00Z' }];
    localStorage.setItem('hmos.preview.db.v8', JSON.stringify({ ...base, version: 8, consents: mine }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.consents).toEqual(mine);
  });
});

describe('v9 → v10 (design themes)', () => {
  it('adds the built-in default (still the active one) and the samples; the user’s own work and settings are untouched', () => {
    const base = seed() as unknown as Mut & { site: { banners: unknown[] } };
    const { designThemes: _t, designState: _s, ...rest } = base as Record<string, unknown>; void _t; void _s;
    const banner = { id: 'bn_v9', kind: 'text', title: 'بنر قبل الترقية', text: '', durationMs: 6000, transition: 'fade', showOn: 'all', active: true, status: 'draft', revisions: [] };
    localStorage.setItem('hmos.preview.db.v9', JSON.stringify({ ...rest, version: 9, site: { ...base.site, banners: [banner] }, tasks: [...base.tasks, { ...base.tasks[0], id: 'tk_v9_user', title: 'مهمة قبل الترقية' }], consents: [{ id: 'cs9', userId: 'u_cw', docId: 'legal_demo', version: 1, kind: 'accepted', at: '2026-12-01T00:00:00Z' }] }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION);
    expect(st.db.designState.activeId).toBe('dsn_default');
    expect(st.db.designThemes.map((t) => t.id)).toEqual(expect.arrayContaining(['dsn_default', 'dsn_demo_green', 'dsn_demo_royal']));
    expect(st.db.tasks.some((t) => t.id === 'tk_v9_user')).toBe(true);
    expect(st.db.site.banners.map((b) => b.id)).toContain('bn_v9');
    expect(st.db.consents.map((c) => c.id)).toEqual(['cs9']);
    expect(st.localData.status).toBe('migrated');
  });
  it('an active theme and design history that already exist in a snapshot are never replaced by the seed', () => {
    const base = seed() as unknown as Record<string, unknown>;
    const state = { activeId: 'dsn_demo_green', history: [{ themeId: 'dsn_demo_green', at: '2026-12-02T00:00:00Z', by: 'u_mh', kind: 'activate' }] };
    localStorage.setItem('hmos.preview.db.v9', JSON.stringify({ ...base, version: 9, designState: state }));
    expect(new Store({ persist: true, now: NOW }).db.designState).toEqual(state);
  });
  it('the app keeps its published look across the update: an upgraded snapshot resolves to the default tokens', async () => {
    const { resolveActive, DEFAULT_TOKENS } = await import('@/core/design');
    const base = seed() as unknown as Record<string, unknown>; delete base.designThemes; delete base.designState;
    localStorage.setItem('hmos.preview.db.v9', JSON.stringify({ ...base, version: 9 }));
    const st = new Store({ persist: true, now: NOW });
    expect(resolveActive(st.db.designThemes, st.db.designState).tokens).toEqual(DEFAULT_TOKENS);
  });
});
