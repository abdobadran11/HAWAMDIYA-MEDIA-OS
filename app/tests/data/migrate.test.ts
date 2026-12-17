import { beforeEach, describe, expect, it } from 'vitest';
import { Store } from '@/data/store';
import { makeActions } from '@/data/actions';
import { buildSeed } from '@/data/seed';
import { DB_VERSION } from '@/data/db';
import { BACKUP_KEY, migrateSnapshot, storageKey } from '@/data/migrate';

const NOW = new Date('2026-12-17T10:00:00Z');
/** A snapshot as a v5 build would have stored it: edited by the user, and without the `site` collection. */
function v5Snapshot() {
  const db = buildSeed(NOW) as unknown as Record<string, unknown> & { tasks: { id: string }[]; content: { id: string }[] };
  const { site: _site, ...rest } = db;
  void _site;
  return { ...rest, version: 5, tasks: [...db.tasks, { ...db.tasks[0], id: 'tk_user_made', title: 'مهمة أنشأها المستخدم' }], content: [...db.content, { ...db.content[0], id: 'ct_user_draft', title: 'مسودة المستخدم', status: 'draft' }] };
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('local data migration (no reset on version bump)', () => {
  it('upgrades a v5 snapshot: keeps tasks and drafts, adds the new site collection', () => {
    localStorage.setItem('hmos.preview.db.v5', JSON.stringify(v5Snapshot()));
    localStorage.setItem('hmos.theme', 'light');
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION);
    expect(st.db.tasks.some((t) => t.id === 'tk_user_made')).toBe(true);
    expect(st.db.content.some((c) => c.id === 'ct_user_draft' && c.status === 'draft')).toBe(true);
    expect(st.db.site.sections.length).toBeGreaterThan(0);
    expect(localStorage.getItem('hmos.theme')).toBe('light'); // preferences are untouched
    expect(localStorage.getItem(BACKUP_KEY)).toContain('tk_user_made'); // original kept as a backup
  });

  it('keeps the signed-in session across the upgrade', () => {
    localStorage.setItem('hmos.preview.db.v5', JSON.stringify(v5Snapshot()));
    sessionStorage.setItem('hmos.preview.session', 'u_mh');
    const st = new Store({ persist: true, now: NOW });
    expect(st.me?.id).toBe('u_mh');
  });

  it('keeps banners and home settings the user changed, and writes the new key then prunes the old one', () => {
    const st1 = new Store({ persist: true, now: NOW });
    const act = makeActions(st1);
    act.demo.switchTo('u_mh');
    act.site.setSection('news', false);
    const b = act.site.saveBanner({ kind: 'text', title: 'بنر المستخدم', text: 'x' });
    // simulate an older build having written this under v5 (as it was before the bump)
    const snap = { ...JSON.parse(localStorage.getItem(storageKey())!), version: 5 };
    localStorage.clear();
    localStorage.setItem('hmos.preview.db.v5', JSON.stringify(snap));
    const st2 = new Store({ persist: true, now: NOW });
    expect(st2.db.site.sections.find((s) => s.id === 'news')?.visible).toBe(false);
    expect(st2.db.site.banners.some((x) => x.id === b.id)).toBe(true);
    makeActions(st2).demo.switchTo('u_mh'); // first write after load
    expect(localStorage.getItem(storageKey())).not.toBeNull();
    expect(localStorage.getItem('hmos.preview.db.v5')).toBeNull();
  });

  it('fills collections added later without overwriting existing ones', () => {
    const seed = buildSeed(NOW);
    const snap = { ...seed, tasks: [], version: DB_VERSION } as unknown as Record<string, unknown>;
    delete snap.training;
    const res = migrateSnapshot(snap, seed)!;
    expect(res.filled).toContain('training');
    expect(res.db.tasks).toEqual([]); // user's (empty) list is not replaced by the seed
  });

  it('refuses data from a newer build instead of destroying it, and ignores corrupt data', () => {
    const seed = buildSeed(NOW);
    expect(migrateSnapshot({ ...seed, version: DB_VERSION + 1 }, seed)).toBeNull();
    expect(migrateSnapshot('garbage', seed)).toBeNull();
    localStorage.setItem(`hmos.preview.db.v${DB_VERSION + 1}`, JSON.stringify({ ...seed, version: DB_VERSION + 1 }));
    localStorage.setItem(storageKey(), '{not json');
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION); // fell back to a fresh seed
    expect(localStorage.getItem(`hmos.preview.db.v${DB_VERSION + 1}`)).not.toBeNull(); // the newer data is still there
  });

  it('reset stays an explicit action', () => {
    const st = new Store({ persist: true, now: NOW });
    const act = makeActions(st);
    act.demo.switchTo('u_mh');
    st.commit((d) => ({ ...d, tasks: [] }));
    expect(new Store({ persist: true, now: NOW }).db.tasks).toHaveLength(0); // survives a reload
    act.demo.reset();
    expect(st.db.tasks.length).toBeGreaterThan(0);
  });
});
