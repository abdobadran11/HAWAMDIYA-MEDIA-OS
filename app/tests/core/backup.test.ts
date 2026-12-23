// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BACKUP_FORMAT_VERSION, EXCLUDED_KEYS, GOVERNANCE_KEYS, MAX_BACKUP_BYTES, WORK_KEYS, assessCompat, buildEnvelope, canonical, checksumOf, duplicateIds, freshness, parseEnvelope, previewRestore, validReason, verifyEnvelope, type BackupEnvelope } from '@/core/backup';
import { sha256Hex } from '@/core/sha256';
import { buildSeed } from '@/data/seed';

const NOW = new Date('2026-12-19T10:00:00Z');
const db = () => buildSeed(NOW);
const meta = { id: 'bk_t', createdAt: '2026-12-19T10:00:00.000Z', createdBy: 'u_mh', note: 'اختبار', channel: 'preview' as const, appVersion: '2.0.0', synthetic: true };
const env = () => buildEnvelope(db(), meta);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
/** re-seal after a deliberate change, so the test isolates the rule it targets instead of the checksum */
const reseal = (e: BackupEnvelope): BackupEnvelope => { e.counts = Object.fromEntries([...Object.entries(e.work), ...Object.entries(e.governance)].map(([k, v]) => [k, Array.isArray(v) ? v.length : 1])); e.checksum = checksumOf(e); return e; };

describe('sha256', () => {
  it('matches Node crypto on empty, ASCII, Arabic, block-boundary and long inputs', () => {
    for (const s of ['', 'abc', 'عربي ✓ 😀', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(63), 'x'.repeat(64), 'x'.repeat(65), 'y'.repeat(5000)]) expect(sha256Hex(s), s.slice(0, 8)).toBe(createHash('sha256').update(s).digest('hex'));
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('canonical form', () => {
  it('ignores key order and undefined, keeps arrays ordered', () => {
    expect(canonical({ b: 1, a: [2, 1], c: undefined })).toBe(canonical({ a: [2, 1], b: 1 }));
    expect(canonical({ a: [1, 2] })).not.toBe(canonical({ a: [2, 1] }));
    expect(canonical({ x: { z: 1, y: 2 } })).toBe('{"x":{"y":2,"z":1}}');
  });
});

describe('what a backup holds', () => {
  it('carries work and governance data only: never accounts, passwords, sessions, invitations, notifications, the audit trail or the backup log', () => {
    const e = env(); const all = JSON.stringify(e);
    expect(Object.keys(e.work).sort()).toEqual([...WORK_KEYS].sort());
    expect(Object.keys(e.governance).sort()).toEqual([...GOVERNANCE_KEYS].sort());
    for (const k of EXCLUDED_KEYS) expect(Object.keys(e.work).concat(Object.keys(e.governance)), k).not.toContain(k);
    expect(all).not.toContain('Demo@'); // no demo password text
    expect(all).not.toContain('"passwords"');
  });
  it('records counts per collection, a checksum, versions and the synthetic flag; the copy is detached from the live data', () => {
    const d = db(); const e = buildEnvelope(d, meta);
    expect(e).toMatchObject({ format: 'hmos-backup', formatVersion: BACKUP_FORMAT_VERSION, dbVersion: d.version, synthetic: true, createdBy: 'u_mh' });
    expect(e.counts.tasks).toBe(d.tasks.length); expect(e.counts.site).toBe(1); expect(e.checksum).toMatch(/^[0-9a-f]{64}$/);
    d.tasks[0]!.title = 'تغيّر بعد النسخ'; expect((e.work.tasks as { title: string }[])[0]!.title).not.toBe('تغيّر بعد النسخ');
  });
  it('the same data gives the same checksum whatever the id, time or note of the backup', () => { const d = db(); expect(buildEnvelope(d, meta).checksum).toBe(buildEnvelope(d, { ...meta, id: 'other', note: 'x', createdAt: '2027-01-01T00:00:00Z' }).checksum); const e = clone(d); e.tasks[0]!.title += '!'; expect(buildEnvelope(e, meta).checksum).not.toBe(buildEnvelope(d, meta).checksum); });
});

describe('verifyEnvelope', () => {
  it('an untouched envelope is intact, even after a JSON round trip', () => {
    expect(verifyEnvelope(env())).toEqual([]);
    expect(verifyEnvelope(JSON.parse(JSON.stringify(env())))).toEqual([]);
  });
  it('catches a changed byte of content, a changed count, and a swapped checksum', () => {
    const a = clone(env()); (a.work.tasks as { title: string }[])[0]!.title += 'x'; expect(verifyEnvelope(a).join()).toContain('SHA-256');
    const b = clone(env()); b.counts.tasks += 1; expect(verifyEnvelope(b).join()).toContain('أعداد');
    const c = clone(env()); c.checksum = 'a'.repeat(64); expect(verifyEnvelope(c).join()).toContain('SHA-256');
    const d = clone(env()); d.checksum = ''; expect(verifyEnvelope(d).length).toBeGreaterThan(0);
  });
  it('rejects a wrong format, a newer format version, and missing or malformed header fields', () => {
    expect(verifyEnvelope({ ...clone(env()), format: 'other' } as never)).toEqual(['ليس ملف نسخة احتياطية لهذه المنظومة']);
    expect(verifyEnvelope({ ...clone(env()), formatVersion: 2 }).join()).toContain('أحدث');
    expect(verifyEnvelope({ ...clone(env()), formatVersion: 0 }).length).toBeGreaterThan(0);
    for (const k of ['id', 'createdAt', 'createdBy', 'dbVersion'] as const) { const x = clone(env()) as unknown as Record<string, unknown>; delete x[k]; expect(verifyEnvelope(x as never).length, k).toBeGreaterThan(0); }
    expect(verifyEnvelope({ ...clone(env()), createdAt: 'not a date' }).join()).toContain('تاريخ');
    expect(verifyEnvelope(null as never).length).toBeGreaterThan(0);
  });
  it('rejects unknown collections (a file cannot smuggle accounts or roles), wrong container types and duplicate ids', () => {
    for (const key of ['accounts', 'passwords', 'audit', 'roleChanges']) { const e = clone(env()); (e.work as Record<string, unknown>)[key] = []; expect(verifyEnvelope(reseal(e)).join(), key).toContain('غير معروفة'); }
    const t = clone(env()); t.work.tasks = { not: 'an array' }; expect(verifyEnvelope(reseal(t)).join()).toContain('نوع بيانات');
    const s = clone(env()); s.work.site = []; expect(verifyEnvelope(reseal(s)).join()).toContain('نوع بيانات');
    const dup = clone(env()); (dup.work.tasks as { id: string }[]).push({ ...(dup.work.tasks as { id: string }[])[0]! }); expect(verifyEnvelope(reseal(dup)).join()).toContain('مكرر');
    const bad = clone(env()); (bad.work.tasks as unknown[]).push(5); expect(verifyEnvelope(reseal(bad)).join()).toContain('عنصر غير صالح');
    const g = clone(env()); (g.governance as Record<string, unknown>).tasks = []; expect(verifyEnvelope(reseal(g)).join()).toContain('غير معروفة');
    const m = clone(env()); delete (m as Partial<BackupEnvelope>).work; expect(verifyEnvelope(m).join()).toContain('مفقودة');
  });
  it('a real (non-synthetic) backup is refused by Preview and accepted only when the caller allows it', () => {
    const real = reseal({ ...clone(env()), synthetic: false });
    expect(verifyEnvelope(real).join()).toContain('ليست صناعية'); expect(verifyEnvelope(real, { allowReal: true })).toEqual([]);
  });
});

describe('parseEnvelope', () => {
  it('rejects truncated and non-JSON text, arrays and scalars, oversized files, and prototype-pollution keys', () => {
    const text = JSON.stringify(env());
    for (const bad of [text.slice(0, text.length - 40), '', 'not json', '[]', '5', 'null', '"x"']) expect(parseEnvelope(bad).ok, bad.slice(0, 12)).toBe(false);
    expect(parseEnvelope('x'.repeat(MAX_BACKUP_BYTES + 1))).toMatchObject({ ok: false, problems: [expect.stringContaining('أكبر')] });
    expect(parseEnvelope('{"format":"hmos-backup","work":{"__proto__":{"admin":true}}}')).toMatchObject({ ok: false, problems: [expect.stringContaining('محظورة')] });
    expect(parseEnvelope('{"a":{"b":{"constructor":{"prototype":{}}}}}').ok).toBe(false);
    expect(({} as Record<string, unknown>).admin).toBeUndefined();
  });
  it('a clean envelope parses and verifies', () => { const r = parseEnvelope(JSON.stringify(env())); expect(r.ok).toBe(true); if (r.ok) expect(verifyEnvelope(r.env)).toEqual([]); });
  it('rejects a deeply nested payload instead of recursing forever', () => { expect(parseEnvelope(`{"a":${'['.repeat(60)}${']'.repeat(60)}}`).ok).toBe(false); });
});

describe('compatibility', () => {
  const cur = { dbVersion: 12, minSupported: 5 };
  it('same, older (migrated first), newer and too old', () => {
    expect(assessCompat({ dbVersion: 12 }, cur)).toBe('same'); expect(assessCompat({ dbVersion: 9 }, cur)).toBe('older');
    expect(assessCompat({ dbVersion: 13 }, cur)).toBe('newer'); expect(assessCompat({ dbVersion: 4 }, cur)).toBe('too_old'); expect(assessCompat({ dbVersion: 5 }, cur)).toBe('older');
  });
});

describe('restore preview', () => {
  it('shows per collection what comes back and what would be lost, and names what is archived-only and what is never touched', () => {
    const d = db(); const e = buildEnvelope(d, meta);
    const before = clone(d);
    d.tasks = [...d.tasks.slice(1), { ...d.tasks[0]!, id: 'tk_new_after' }];   // one task gone from the data, one new
    const p = previewRestore(e, d);
    const row = p.rows.find((r) => r.key === 'tasks')!;
    expect(row).toMatchObject({ inBackup: e.counts.tasks, current: d.tasks.length, gained: 1, lost: 1 });
    expect(p.totalGained).toBeGreaterThanOrEqual(1); expect(p.totalLost).toBeGreaterThanOrEqual(1);
    expect(p.archivedOnly.length).toBe(GOVERNANCE_KEYS.length); expect(p.untouched.join()).toContain('الحسابات');
    expect(previewRestore(e, before).totalLost).toBe(0); expect(previewRestore(e, before).totalGained).toBe(0);
  });
  it('lists collections the file does not carry, so nothing is assumed', () => {
    const d = db(); const e = clone(buildEnvelope(d, meta)); delete e.work.tickets; reseal(e);
    expect(previewRestore(e, d).missingKeys).toEqual(['tickets']);
  });
});

describe('small rules', () => {
  it('detects duplicated ids after a merge', () => { expect(duplicateIds({ a: [{ id: '1' }, { id: '1' }], b: [{ id: '1' }] })).toEqual(['a']); expect(duplicateIds({ a: [{ id: '1' }, { id: '2' }] })).toEqual([]); });
  it('a reason needs at least three characters', () => { expect(validReason(' ')).toBe(false); expect(validReason('ab')).toBe(false); expect(validReason('سبب')).toBe(true); });
  it('freshness: none, fresh within a week, stale after', () => {
    const now = '2026-12-19T10:00:00.000Z';
    expect(freshness(undefined, now)).toBe('none'); expect(freshness('2026-12-15T10:00:00.000Z', now)).toBe('fresh'); expect(freshness('2026-12-01T10:00:00.000Z', now)).toBe('stale');
  });
});
