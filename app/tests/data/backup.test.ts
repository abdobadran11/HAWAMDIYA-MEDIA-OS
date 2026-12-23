import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setup } from '../helpers';
import { ROLE_KEYS, ROLE_PERMISSIONS, type Permission } from '@/core/roles';
import { BACKUP_FORMAT_VERSION, WORK_KEYS, buildEnvelope, checksumOf, type BackupEnvelope } from '@/core/backup';
import { Store } from '@/data/store';
import { makeActions } from '@/data/actions';
import { buildSeed } from '@/data/seed';
import { DB_VERSION, type DB } from '@/data/db';
import { VAULT_KEY, MAX_COPIES } from '@/data/backupVault';
import { NOW } from '../helpers';

const holders = (p: Permission) => ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes(p)).sort();
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const work = (d: DB) => JSON.stringify(Object.fromEntries(WORK_KEYS.map((k) => [k, (d as unknown as Record<string, unknown>)[k]])));
const identity = (d: DB) => JSON.stringify({ a: d.accounts, p: d.passwords, i: d.invitations, j: d.joinRequests, r: d.roleChanges, g: [d.designState, d.designThemes, d.legalDocs, d.consents] });
const reseal = (e: BackupEnvelope) => { e.counts = Object.fromEntries([...Object.entries(e.work), ...Object.entries(e.governance)].map(([k, v]) => [k, Array.isArray(v) ? v.length : 1])); e.checksum = checksumOf(e); return e; };
/** a file as another browser would hand it over */
const fileOf = (e: BackupEnvelope) => JSON.stringify(e);
const addTask = (s: ReturnType<typeof setup>, title: string) => { s.store.commit((d) => ({ ...d, tasks: [...d.tasks, { ...d.tasks[0]!, id: `tk_${title}`, title }] })); };

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('permissions', () => {
  it('view: media head, deputy, technical · verify/inspect (counts only): media head, deputy, technical · create/export/delete: media head and deputy · restore: media head ONLY', () => {
    expect(holders('backup.view')).toEqual(['deputy_media_head', 'media_head', 'technical_support']);
    expect(holders('backup.verify')).toEqual(['deputy_media_head', 'media_head', 'technical_support']);
    expect(holders('backup.manage')).toEqual(['deputy_media_head', 'media_head']);
    expect(holders('backup.restore')).toEqual(['media_head']);
  });
  it('the technical role can look and check integrity but cannot create or export a copy (it carries institutional content) or restore', () => {
    const mh = setup('u_mh'); const id = mh.act.backup.create('نسخة'); const ts = setup('u_ts');
    ts.store.vault.put(mh.store.vault.get(id)!);
    expect(() => ts.act.backup.overview()).not.toThrow(); expect(ts.act.backup.verify(id).ok).toBe(true);
    expect(() => ts.act.backup.create()).toThrow(/غير مصرح/); expect(() => ts.act.backup.export(id)).toThrow(/غير مصرح/);
    expect(() => ts.act.backup.restore({ localId: id }, 'سبب كافٍ')).toThrow(/غير مصرح/); expect(() => ts.act.backup.remove(id, 'سبب')).toThrow(/غير مصرح/);
  });
  it('nobody else holds any backup permission, and a signed-out caller is refused', () => {
    for (const who of ['u_cw', 'u_sg', 'u_sb', 'u_pm', 'u_ds', 'u_m1', 'u_tr']) { const s = setup(who); expect(() => s.act.backup.overview(), who).toThrow(/غير مصرح/); expect(() => s.act.backup.create(), who).toThrow(); expect(() => s.act.backup.restore({ text: '{}' }, 'سبب كافٍ'), who).toThrow(); }
    expect(() => setup().act.backup.overview()).toThrow();
  });
  it('the deputy creates and exports but cannot restore', () => {
    const s = setup('u_dp'); const id = s.act.backup.create(); expect(s.act.backup.export(id).text).toContain('hmos-backup');
    expect(() => s.act.backup.restore({ localId: id }, 'سبب كافٍ')).toThrow(/غير مصرح/);
  });
});

describe('creating, listing, verifying, exporting', () => {
  it('create: a verified copy in the vault, a log line with who/when and the checksum, an audit line, and no content in the log', () => {
    const { act, store } = setup('u_mh');
    const id = act.backup.create('قبل التجربة');
    const env = store.vault.get(id)!;
    expect(env).toMatchObject({ createdBy: 'u_mh', note: 'قبل التجربة', synthetic: true, dbVersion: DB_VERSION, formatVersion: BACKUP_FORMAT_VERSION });
    const last = store.db.backups.at(-1)!; expect(last).toMatchObject({ kind: 'create', ok: true, actorId: 'u_mh', backupId: id, checksum: env.checksum }); expect(last.at).toBeTruthy();
    expect(store.db.audit.some((a) => a.action === 'backup_create' && a.entityId === id)).toBe(true);
    expect(JSON.stringify(store.db.backups)).not.toContain(store.db.tasks[0]!.title);
    const o = act.backup.overview(); expect(o.copies).toHaveLength(1); expect(JSON.stringify(o.copies)).not.toContain('"work"'); expect(o.log[0]).toMatchObject({ kind: 'create' });
  });
  it('is refused at the limit of local copies without deleting any, and says why', () => {
    const { act, store } = setup('u_mh'); for (let i = 0; i < MAX_COPIES; i++) act.backup.create(`n${i}`);
    expect(() => act.backup.create('زائدة')).toThrow(/الحد/); expect(store.vault.list()).toHaveLength(MAX_COPIES);
    expect(store.db.backups.at(-1)).toMatchObject({ kind: 'create', ok: false });
  });
  it('verify: intact copy passes and is logged; a corrupted stored copy is caught (content changed, checksum edited, structure broken)', () => {
    const { act, store } = setup('u_mh'); const id = act.backup.create();
    expect(act.backup.verify(id)).toMatchObject({ ok: true, compat: 'same' }); expect(store.db.backups.at(-1)).toMatchObject({ kind: 'verify', ok: true });
    const env = store.vault.get(id)!;
    (env.work.tasks as { title: string }[])[0]!.title += 'x';
    expect(act.backup.verify(id)).toMatchObject({ ok: false }); expect(store.db.backups.at(-1)).toMatchObject({ kind: 'verify', ok: false });
    expect(() => act.backup.export(id)).toThrow(/تالفة/); expect(store.db.backups.at(-1)).toMatchObject({ kind: 'export', ok: false });
    (env.work as Record<string, unknown>).tasks = 'broken'; expect(act.backup.verify(id).ok).toBe(false);
    expect(() => act.backup.verify('nope')).toThrow(/غير موجودة/);
  });
  it('export gives a file that inspects clean, with a dated name and no secrets', () => {
    const { act, store } = setup('u_mh'); const id = act.backup.create(); const f = act.backup.export(id);
    expect(f.filename).toMatch(/^hmos-backup-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.json$/);
    expect(f.text).not.toContain('Demo@'); expect(f.text).not.toContain('"passwords"'); expect(f.text).not.toContain('"accounts"');
    expect(act.backup.inspect(f.text)).toMatchObject({ ok: true, compat: 'same' }); expect(store.db.backups.some((l) => l.kind === 'export' && l.ok)).toBe(true);
  });
  it('remove: needs a reason, deletes only that copy, and is logged', () => {
    const { act, store } = setup('u_mh'); const a = act.backup.create('أ'); const b = act.backup.create('ب');
    expect(() => act.backup.remove(a, ' ')).toThrow(/سبب/); act.backup.remove(a, 'لم تعد مطلوبة');
    expect(store.vault.list().map((c) => c.id)).toEqual([b]); expect(store.db.backups.at(-1)).toMatchObject({ kind: 'delete', ok: true, reason: 'لم تعد مطلوبة' });
    expect(() => act.backup.remove(a, 'مرة ثانية')).toThrow(/غير موجودة/);
  });
});

describe('a full local store is handled without losing anything', () => {
  it('a failed write leaves the vault and the data exactly as they were, logs the failure and keeps older copies', () => {
    const s = setup('u_mh'); const keep = s.act.backup.create('قديمة');
    const full = new Store({ persist: true, now: NOW }); const act = makeActions(full); act.demo.switchTo('u_mh');
    const id0 = act.backup.create('تُحفظ'); const snapshot = JSON.stringify(localStorage.getItem(VAULT_KEY));
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) { if (k === VAULT_KEY) throw new DOMException('quota', 'QuotaExceededError'); return real.call(this, k, v); });
    expect(() => act.backup.create('لن تُحفظ')).toThrow(/لم يُحذف شيء/);
    expect(JSON.stringify(localStorage.getItem(VAULT_KEY))).toBe(snapshot); expect(full.vault.list().map((c) => c.id)).toEqual([id0]);
    expect(full.db.backups.at(-1)).toMatchObject({ kind: 'create', ok: false }); expect(keep).toBeTruthy();
  });
  it('a damaged vault in storage is never overwritten', () => {
    localStorage.setItem(VAULT_KEY, '{not json');
    const st = new Store({ persist: true, now: NOW }); const act = makeActions(st); act.demo.switchTo('u_mh');
    expect(st.vault.damaged).toBe(true); expect(() => act.backup.create()).toThrow(/تالف/); expect(localStorage.getItem(VAULT_KEY)).toBe('{not json');
    expect(act.backup.overview().damaged).toBe(true);
  });
  it('copies survive a reload and a data-schema bump (they live under their own key)', () => {
    const a = new Store({ persist: true, now: NOW }); const act = makeActions(a); act.demo.switchTo('u_mh'); const id = act.backup.create('تبقى');
    const b = new Store({ persist: true, now: NOW }); expect(b.vault.get(id)?.note).toBe('تبقى');
  });
});

describe('importing a file: every bad file is rejected, logged, and changes nothing', () => {
  const base = () => { const s = setup('u_mh'); const id = s.act.backup.create(); const env = clone(s.store.vault.get(id)!); return { ...s, env }; };
  const unchanged = (s: ReturnType<typeof setup>, run: () => void) => { const w = work(s.store.db), i = identity(s.store.db); run(); expect(work(s.store.db)).toBe(w); expect(identity(s.store.db)).toBe(i); };
  const cases: [string, (e: BackupEnvelope) => string][] = [
    ['truncated file', (e) => fileOf(e).slice(0, 500)],
    ['not JSON', () => 'هذا ليس ملفًا'],
    ['content edited after the backup', (e) => { (e.work.tasks as { title: string }[])[0]!.title += '!'; return fileOf(e); }],
    ['checksum swapped', (e) => fileOf({ ...e, checksum: '0'.repeat(64) })],
    ['wrong format name', (e) => fileOf({ ...e, format: 'other' } as never)],
    ['newer file format', (e) => fileOf(reseal({ ...e, formatVersion: 99 }))],
    ['newer data schema (from a newer app)', (e) => fileOf(reseal({ ...e, dbVersion: DB_VERSION + 1 }))],
    ['data schema too old to migrate', (e) => fileOf(reseal({ ...e, dbVersion: 2 }))],
    ['real (non-synthetic) data', (e) => fileOf(reseal({ ...e, synthetic: false }))],
    ['smuggled accounts collection', (e) => { (e.work as Record<string, unknown>).accounts = [{ id: 'u_x', roles: ['media_head'] }]; return fileOf(reseal(e)); }],
    ['prototype pollution key', (e) => fileOf(e).replace('"work":{', '"work":{"__proto__":{"x":1},')],
    ['duplicate ids', (e) => { (e.work.tasks as { id: string }[]).push({ ...(e.work.tasks as { id: string }[])[0]! }); return fileOf(reseal(e)); }],
  ];
  it.each(cases)('%s', (_name, make) => {
    const s = base(); const text = make(clone(s.env)); const before = s.store.db.backups.length;
    unchanged(s, () => { const r = s.act.backup.inspect(text); expect(r.ok).toBe(false); expect(r.problems.length).toBeGreaterThan(0); expect(r.preview).toBeUndefined(); });
    expect(s.store.db.backups.length).toBe(before + 1); expect(s.store.db.backups.at(-1)).toMatchObject({ kind: 'inspect', ok: false });
    unchanged(s, () => expect(() => s.act.backup.restore({ text }, 'محاولة استعادة')).toThrow(/رُفضت الاستعادة/));
    expect(s.store.db.backups.at(-1)).toMatchObject({ kind: 'restore', ok: false });
    expect(s.store.vault.safety()).toBeNull(); // a rejected file does not even take a safety copy
  });
  it('an intact file is accepted and previews what a restore would change', () => {
    const s = base(); addTask(s, 'بعد-النسخة');
    const r = s.act.backup.inspect(fileOf(s.env));
    expect(r).toMatchObject({ ok: true, compat: 'same' }); expect(r.preview!.rows.find((x) => x.key === 'tasks')).toMatchObject({ lost: 1, gained: 0 });
    expect(r.preview!.untouched.join()).toContain('الحسابات'); expect(r.preview!.archivedOnly.length).toBeGreaterThan(0);
  });
});

describe('restore', () => {
  it('brings the work data back exactly as backed up: later additions go, deletions return, nothing is duplicated, counts equal the file', () => {
    const s = setup('u_mh'); const { act, store } = s;
    const id = act.backup.create('نقطة العودة'); const env = store.vault.get(id)!; const w0 = work(store.db);
    addTask(s, 'مهمة-لاحقة'); store.commit((d) => ({ ...d, plans: [], content: d.content.slice(1) })); expect(work(store.db)).not.toBe(w0);
    const out = act.backup.restore({ localId: id }, 'تراجع عن تجربة خاطئة');
    expect(out.restored).toBe(Object.keys(env.work).length);
    expect(work(store.db)).toBe(w0);
    for (const k of WORK_KEYS) { const arr = (store.db as unknown as Record<string, unknown>)[k]; if (Array.isArray(arr)) { expect(new Set(arr.map((x: { id: string }) => x.id)).size, k).toBe(arr.length); expect(arr.length, k).toBe(env.counts[k]); } }
    expect(store.db.tasks.some((t) => t.id === 'tk_مهمة-لاحقة')).toBe(false);
  });
  it('is idempotent: restoring the same copy twice gives the same data, with no growth', () => {
    const { act, store } = setup('u_mh'); const id = act.backup.create();
    act.backup.restore({ localId: id }, 'المرة الأولى'); const w1 = work(store.db);
    act.backup.restore({ localId: id }, 'المرة الثانية'); expect(work(store.db)).toBe(w1);
  });
  it('who/when/why: the log line carries the actor, the reason and the checksum; audit has it; the log and the audit trail are KEPT, not rolled back', () => {
    const s = setup('u_mh'); const { act, store } = s; const id = act.backup.create();
    const auditBefore = store.db.audit.length; addTask(s, 'x'); const logBefore = store.db.backups.length;
    act.backup.restore({ localId: id }, 'سبب الاستعادة');
    const e = store.db.backups.at(-1)!; expect(e).toMatchObject({ kind: 'restore', ok: true, actorId: 'u_mh', reason: 'سبب الاستعادة', backupId: id, checksum: store.vault.get(id)!.checksum });
    expect(store.db.backups.length).toBe(logBefore + 1); expect(store.db.audit.length).toBeGreaterThan(auditBefore);
    expect(store.db.audit.at(-1)).toMatchObject({ action: 'backup_restore', actor: 'u_mh' });
  });
  it('never touches accounts, roles, passwords, sessions, invitations, notifications or governance (design themes, legal documents, consents)', () => {
    const s = setup('u_mh'); const { act, store } = s; const id = act.backup.create();
    store.commit((d) => ({ ...d, accounts: d.accounts.map((a) => (a.id === 'u_cw' ? { ...a, roles: ['media_head'] as never } : a)), designState: { ...d.designState, activeId: 'dsn_demo_green' } }));
    const i1 = identity(store.db), n1 = JSON.stringify(store.db.notifications.length);
    act.backup.restore({ localId: id }, 'سبب كافٍ');
    expect(identity(store.db)).toBe(i1); expect(store.db.designState.activeId).toBe('dsn_demo_green'); expect(store.db.accounts.find((a) => a.id === 'u_cw')!.roles).toEqual(['media_head']);
    expect(JSON.stringify(store.db.notifications.length)).toBe(n1);
  });
  it('the session stays signed in as the same user', () => { const { act, store } = setup('u_mh'); const id = act.backup.create(); act.backup.restore({ localId: id }, 'سبب كافٍ'); expect(store.me?.id).toBe('u_mh'); });
  it('media head only, with a reason of at least three characters, and an unknown copy is refused', () => {
    const s = setup('u_mh'); const id = s.act.backup.create();
    expect(() => s.act.backup.restore({ localId: id }, '')).toThrow(/سبب/); expect(() => s.act.backup.restore({ localId: id }, 'ab')).toThrow(/سبب/);
    expect(() => s.act.backup.restore({ localId: 'nope' }, 'سبب كافٍ')).toThrow(/غير موجودة/);
    for (const who of ['u_dp', 'u_ts', 'u_sg', 'u_cw']) { const o = setup(who); o.store.vault.put(s.store.vault.get(id)!); const w = work(o.store.db); expect(() => o.act.backup.restore({ localId: id }, 'سبب كافٍ'), who).toThrow(/غير مصرح/); expect(work(o.store.db)).toBe(w); }
  });
  it('a restore from a file produces the same result as from the local copy', () => {
    const s = setup('u_mh'); const id = s.act.backup.create(); const text = s.act.backup.export(id).text; const w0 = work(s.store.db);
    addTask(s, 'y'); s.act.backup.restore({ text }, 'من ملف'); expect(work(s.store.db)).toBe(w0); expect(s.store.db.backups.at(-1)!.detail).toContain('من ملف');
  });
  it('an older copy (schema v10, without tickets) is migrated; collections the file lacks are kept as they are now, never replaced or dropped', () => {
    const s = setup('u_mh'); const { act, store } = s;
    const old = clone(store.db) as unknown as Record<string, unknown>; old.version = 10; delete old.tickets; delete old.backups;
    const env = buildEnvelope(old as unknown as DB, { id: 'bk_old', createdAt: '2026-12-10T10:00:00.000Z', createdBy: 'u_mh', note: 'قديمة', channel: 'preview', appVersion: '1', synthetic: true });
    expect(env.dbVersion).toBe(10); expect(env.work.tickets).toBeUndefined();
    const tickets0 = JSON.stringify(store.db.tickets); addTask(s, 'لاحقة');
    expect(act.backup.inspect(fileOf(env))).toMatchObject({ ok: true, compat: 'older' });
    act.backup.restore({ text: fileOf(env) }, 'ترحيل نسخة أقدم');
    expect(JSON.stringify(store.db.tickets)).toBe(tickets0); expect(store.db.version).toBe(DB_VERSION); expect(store.db.tasks.some((t) => t.id === 'tk_لاحقة')).toBe(false);
  });
  it('an older file whose content needs an upgrade is upgraded while restoring (v7 content gains its defaults)', () => {
    const s = setup('u_mh'); const old = clone(s.store.db) as unknown as Record<string, unknown> & { content: Record<string, unknown>[] };
    old.version = 7; old.content = old.content.map(({ category: _c, tags: _t, pinned: _p, breaking: _b, relatedEventIds: _r, ...rest }) => rest); delete old.tickets; delete old.backups; delete old.legalDocs; delete old.consents; delete old.designThemes; delete old.designState;
    const env = buildEnvelope(old as unknown as DB, { id: 'bk_v7', createdAt: '2026-12-01T10:00:00.000Z', createdBy: 'u_mh', note: '', channel: 'preview', appVersion: '1', synthetic: true });
    s.act.backup.restore({ text: fileOf(env) }, 'نسخة v7');
    expect(s.store.db.content.length).toBe(env.counts.content); expect(s.store.db.content.every((c) => c.category && Array.isArray(c.tags))).toBe(true);
  });
});

describe('undoing a restore', () => {
  it('a safety copy is taken before every restore, and undo puts the data back exactly as it was just before', () => {
    const s = setup('u_mh'); const { act, store } = s; const id = act.backup.create();
    addTask(s, 'قبل-الاستعادة'); const wBefore = work(store.db);
    expect(store.vault.safety()).toBeNull();
    act.backup.restore({ localId: id }, 'استعادة تجريبية');
    expect(store.vault.safety()).not.toBeNull(); expect(work(store.db)).not.toBe(wBefore);
    act.backup.undoRestore('كانت الاستعادة خطأ');
    expect(work(store.db)).toBe(wBefore); expect(store.db.backups.at(-1)).toMatchObject({ kind: 'undo_restore', ok: true, reason: 'كانت الاستعادة خطأ' });
    expect(store.vault.safety()).toBeNull(); expect(() => act.backup.undoRestore('مرة أخرى')).toThrow(/لا توجد نسخة أمان/);
  });
  it('needs a reason and the restore permission', () => {
    const s = setup('u_mh'); const id = s.act.backup.create(); s.act.backup.restore({ localId: id }, 'سبب كافٍ');
    expect(() => s.act.backup.undoRestore('')).toThrow(/سبب/);
    const dp = setup('u_dp'); dp.store.vault.putSafety(s.store.vault.safety()!); expect(() => dp.act.backup.undoRestore('سبب كافٍ')).toThrow(/غير مصرح/);
  });
});

describe('failures during a restore never leave half-restored data', () => {
  it('when the safety copy cannot be saved, the restore does not start', () => {
    const st = new Store({ persist: true, now: NOW }); const act = makeActions(st); act.demo.switchTo('u_mh'); const id = act.backup.create();
    st.commit((d) => ({ ...d, tasks: [] })); const w = work(st.db);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) { if (k === VAULT_KEY) throw new DOMException('quota', 'QuotaExceededError'); return real.call(this, k, v); });
    expect(() => act.backup.restore({ localId: id }, 'سبب كافٍ')).toThrow(/نسخة الأمان/);
    expect(work(st.db)).toBe(w); expect(st.db.backups.at(-1)).toMatchObject({ kind: 'restore', ok: false });
  });
  it('when the data cannot be written to the device, the restore is rolled back automatically and says so', () => {
    const st = new Store({ persist: true, now: NOW }); const act = makeActions(st); act.demo.switchTo('u_mh'); const id = act.backup.create();
    st.commit((d) => ({ ...d, tasks: d.tasks.slice(1) })); const w = work(st.db);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) { if (k.startsWith('hmos.preview.db')) throw new DOMException('quota', 'QuotaExceededError'); return real.call(this, k, v); });
    expect(() => act.backup.restore({ localId: id }, 'سبب كافٍ')).toThrow(/أُلغيت الاستعادة/);
    expect(work(st.db)).toBe(w); expect(st.db.backups.some((l) => l.kind === 'restore' && !l.ok)).toBe(true); expect(st.db.backups.some((l) => l.kind === 'restore' && l.ok)).toBe(false);
  });
});

describe('local data v11 → v12', () => {
  it('adds an empty backup log; the user’s work is untouched; an existing log is never replaced', () => {
    const base = buildSeed(NOW) as unknown as Record<string, unknown> & { tasks: { id: string }[] };
    const { backups: _b, ...rest } = base; void _b;
    localStorage.setItem('hmos.preview.db.v11', JSON.stringify({ ...rest, version: 11, tasks: [...base.tasks, { ...base.tasks[0], id: 'tk_v11_user' }] }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION); expect(st.db.backups).toEqual([]); expect(st.db.tasks.some((t) => t.id === 'tk_v11_user')).toBe(true); expect(st.localData.status).toBe('migrated');
    localStorage.clear();
    const mine = [{ id: 'bkl_1', at: '2026-12-01T00:00:00Z', actorId: 'u_mh', kind: 'create', ok: true, detail: 'x' }];
    localStorage.setItem('hmos.preview.db.v11', JSON.stringify({ ...base, version: 11, backups: mine }));
    expect(new Store({ persist: true, now: NOW }).db.backups).toEqual(mine);
  });
});
