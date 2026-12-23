import { describe, expect, it } from 'vitest';
import { buildStatus, measured, summarize, synthetic, unlinked, validateStatus, type StatusInputs } from '@/core/status';
import { PROBE_KEY, probeStorage } from '@/data/statusProbes';

const base: StatusInputs = {
  nowIso: '2026-12-19T10:00:00.000Z', channel: 'preview', version: '2.0.0-preview.1', appCommit: 'abc1234', online: true, storage: { ok: true, usedBytes: 10, quotaBytes: 1000 },
  localData: { status: 'ok', message: '' }, dbVersion: 11, expectedDbVersion: 11, published: { version: '2.0.0-preview.1', appCommit: 'abc1234', channel: 'preview' }, checkedAt: '2026-12-19T09:59:00.000Z', updatePhase: 'up_to_date', swSupported: true, hasSession: true,
  localBackup: { count: 1, lastAt: '2026-12-18T10:00:00.000Z', newestIntact: true },
};
const byId = (i: StatusInputs, id: string) => buildStatus(i).find((x) => x.id === id)!;

describe('status rules', () => {
  it('the healthy case satisfies every rule and covers every area the owner listed', () => {
    const items = buildStatus(base);
    expect(validateStatus(items)).toEqual([]);
    for (const id of ['version', 'connection', 'database', 'auth', 'storage', 'updates', 'backup', 'stable', 'signing']) expect(items.some((x) => x.id === id), id).toBe(true);
  });
  it('"ok" exists only for measured items: simulated and unconnected services are never shown as working', () => {
    for (const i of buildStatus(base)) if (i.level === 'ok') expect(i.basis, i.id).toBe('measured');
    expect(byId(base, 'auth')).toMatchObject({ basis: 'synthetic', level: 'simulated' });
    for (const id of ['database', 'backup', 'signing', 'stable']) expect(byId(base, id)).toMatchObject({ basis: 'unlinked', level: 'not_connected' });
  });
  it('the validator rejects an unmeasured "ok", a measurement without a time and a simulated service shown as healthy', () => {
    expect(validateStatus([{ id: 'x', label: 'x', basis: 'unlinked', level: 'ok', detail: '' }]).join()).toContain('غير مربوطة');
    expect(validateStatus([{ id: 'x', label: 'x', basis: 'synthetic', level: 'ok', detail: '' }]).join()).toContain('محاكاة');
    expect(validateStatus([{ id: 'x', label: 'x', basis: 'measured', level: 'ok', detail: '' }]).join()).toContain('بلا وقت');
    expect(validateStatus([{ id: 'x', label: 'x', basis: 'measured', level: 'simulated', detail: '', measuredAt: 'n' }]).join()).toContain('مستوى');
    expect(validateStatus([synthetic('a', 'a', ''), synthetic('a', 'b', '')]).join()).toContain('مكرر');
    expect(validateStatus([measured('a', 'a', 'ok', '', 't'), unlinked('b', 'b', '')])).toEqual([]);
  });
  it('connection, storage and local data report what was measured', () => {
    expect(byId({ ...base, online: false }, 'connection').level).toBe('down');
    expect(byId({ ...base, storage: { ok: false, error: 'QuotaExceededError' } }, 'storage')).toMatchObject({ level: 'down' });
    expect(byId({ ...base, storage: { ok: true, usedBytes: 900, quotaBytes: 1000 } }, 'storage').level).toBe('degraded');
    expect(byId({ ...base, localData: { status: 'refused', message: 'مرفوض' } }, 'local-db').level).toBe('down');
    expect(byId({ ...base, localData: { status: 'write_failed', message: 'ممتلئ' } }, 'local-db').level).toBe('down');
    expect(byId({ ...base, dbVersion: 10 }, 'local-db').level).toBe('degraded');
    expect(byId({ ...base, localData: { status: 'migrated', message: 'رُحِّلت' } }, 'local-db').level).toBe('ok');
  });
  it('updates are measured only after a real check ran; before that they are shown as not checked, never as working', () => {
    expect(byId({ ...base, updatePhase: 'idle', checkedAt: undefined }, 'updates')).toMatchObject({ basis: 'unlinked', level: 'not_connected' });
    expect(byId({ ...base, updatePhase: 'error' }, 'updates')).toMatchObject({ basis: 'measured', level: 'down' });
    expect(byId(base, 'updates')).toMatchObject({ basis: 'measured', level: 'ok' });
  });
  it('a Stable build shows its auth as not connected rather than simulated, and the summary separates the three bases', () => {
    expect(byId({ ...base, channel: 'stable' }, 'auth').basis).toBe('unlinked');
    const s = summarize(buildStatus(base)); expect(s.measured + s.synthetic + s.unlinked).toBe(buildStatus(base).length); expect(s.problems).toBe(0);
    expect(summarize(buildStatus({ ...base, online: false })).problems).toBe(1);
  });
});

describe('local backup status (measured from the local store)', () => {
  it('no copy → degraded; stale → degraded; corrupt newest copy → down; fresh and intact → ok; never "ok" without an integrity check passing', () => {
    expect(byId({ ...base, localBackup: { count: 0, newestIntact: null } }, 'backup-local')).toMatchObject({ level: 'degraded', basis: 'measured' });
    expect(byId({ ...base, localBackup: { count: 2, lastAt: '2026-12-01T10:00:00.000Z', newestIntact: true } }, 'backup-local').level).toBe('degraded');
    expect(byId({ ...base, localBackup: { count: 1, lastAt: base.nowIso, newestIntact: false } }, 'backup-local').level).toBe('down');
    expect(byId(base, 'backup-local')).toMatchObject({ level: 'ok', basis: 'measured' });
    expect(buildStatus(base).find((x) => x.id === 'backup')).toMatchObject({ basis: 'unlinked' });   // the central backup stays unlinked
  });
});

describe('storage probe', () => {
  const mem = (fail?: 'set' | 'mismatch') => { const m = new Map<string, string>(); return { m, s: { setItem: (k: string, v: string) => { if (fail === 'set') throw new Error('QuotaExceededError'); m.set(k, fail === 'mismatch' ? 'other' : v); }, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => { m.delete(k); } } }; };
  it('writes, reads back and removes its own key only', () => { const { m, s } = mem(); m.set('keep', '1'); expect(probeStorage(s, 't')).toEqual({ ok: true }); expect([...m.keys()]).toEqual(['keep']); });
  it('reports a failed write or a mismatch and leaves nothing behind', () => {
    const a = mem('set'); expect(probeStorage(a.s)).toMatchObject({ ok: false, error: expect.stringContaining('Quota') }); expect(a.m.has(PROBE_KEY)).toBe(false);
    const b = mem('mismatch'); expect(probeStorage(b.s)).toMatchObject({ ok: false }); expect(b.m.has(PROBE_KEY)).toBe(false);
  });
});
