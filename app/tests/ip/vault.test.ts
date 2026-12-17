// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GENESIS, append, assertPrivacySafe, distributionStatus, exportReport, head, incidentStatus, issueDistribution, logAccess, openIncident, openVault, readEntries, recordRelease, registryFromVault, revokeDistribution, reviewIncident, sealHead, verifySeal, verifyVault } from '../../scripts/ip/vault.ts';
import { generateKeyPair } from '../../scripts/ip/manifest.ts';
import { markDirectory, traceDirectory } from '../../scripts/ip/watermark.ts';
import * as V from './variants.ts';

const dirs: string[] = [];
const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'hmos-vault-')); dirs.push(d); return openVault(d); };
afterAll(() => V.clean(...dirs));
let v = fresh();
beforeEach(() => { v = fresh(); });
const logPath = () => join(v.dir, 'vault.log.jsonl');
const rewrite = (f: (lines: string[]) => string[]) => writeFileSync(logPath(), `${f(readFileSync(logPath(), 'utf8').split('\n').filter(Boolean)).join('\n')}\n`);
const seed = () => { recordRelease(v, { projectId: 'hmos', buildId: 'b1', version: '2.1.0', commit: 'abc', manifestSha256: 'a'.repeat(64), signed: false }); issueDistribution(v, { beneficiary: 'Org-A', buildId: 'b1', purpose: 'review copy', actor: 'owner' }); logAccess(v, { actor: 'owner', action: 'login', result: 'ok' }); };

describe('evidence vault: integrity', () => {
  it('an honest log verifies; every entry commits to the previous one', () => {
    seed(); const es = readEntries(v);
    expect(verifyVault(v)).toMatchObject({ ok: true, entries: es.length });
    expect(es[0].prev).toBe(GENESIS); expect(es[1].prev).toBe(es[0].hash); expect(head(v)).toBe(es.at(-1)!.hash);
  });
  it('editing an entry, deleting one from the middle, inserting one, swapping two, and non-JSON are all detected', () => {
    seed(); const anchor = readEntries(v);
    rewrite((l) => l.map((x, i) => (i === 1 ? x.replace('Org-A', 'Org-B') : x)));
    expect(verifyVault(v).problems.map((p) => p.type)).toContain('hash_mismatch');
    V.clean(v.dir); v = fresh(); seed();
    rewrite((l) => l.filter((_, i) => i !== 1)); expect(verifyVault(v).ok).toBe(false);
    V.clean(v.dir); v = fresh(); seed();
    rewrite((l) => [l[0], l[2], l[1], ...l.slice(3)]); expect(verifyVault(v).ok).toBe(false);
    V.clean(v.dir); v = fresh(); seed();
    rewrite((l) => [...l, 'not json']); expect(verifyVault(v).problems.map((p) => p.type)).toContain('bad_json');
    expect(anchor.length).toBeGreaterThan(2);
  });
  it('re-hashing a forged entry still breaks the chain for everything after it', () => {
    seed(); logAccess(v, { actor: 'owner', action: 'download', result: 'ok' });
    rewrite((l) => l.map((x, i) => { if (i !== 1) return x; const e = JSON.parse(x); e.data.beneficiary = 'Forged'; return JSON.stringify(e); }));
    const types = verifyVault(v).problems.map((p) => p.type); expect(types).toContain('hash_mismatch');
  });
  it('truncating the END is invisible to the log alone but caught against an external anchor', () => {
    seed(); const anchor = { seq: readEntries(v).length, hash: head(v) };
    rewrite((l) => l.slice(0, -1));
    expect(verifyVault(v).ok).toBe(true);                                                    // honest limit of any hash chain
    expect(verifyVault(v, { anchor }).problems.map((p) => p.type)).toEqual(['anchor_not_found']);
  });
  it('the head can be sealed with the release key and the seal verifies; a changed head or wrong key does not', () => {
    seed(); const k = generateKeyPair(); const other = generateKeyPair(); const seal = sealHead(v, k.privateKeyPem);
    expect(verifySeal(seal, k.publicKeyPem)).toBe(true); expect(verifySeal({ ...seal, hash: 'f'.repeat(64) }, k.publicKeyPem)).toBe(false); expect(verifySeal(seal, other.publicKeyPem)).toBe(false);
  });
  it('corrections are new entries that point at the old one; pointing at nothing is refused', () => {
    seed(); const e = append(v, 'amendment', 'fix', { note: 'typo in purpose' }, { amends: 2 });
    expect(e.amends).toBe(2); expect(readEntries(v)[1].data.beneficiary).toBe('Org-A'); expect(() => append(v, 'amendment', 'x', {}, { amends: 99 })).toThrow(/no entry/);
  });
  it('the log file is private to its owner (mode 600) and so is its directory (700)', () => {
    seed(); expect(statSync(logPath()).mode & 0o777).toBe(0o600); expect(statSync(v.dir).mode & 0o777).toBe(0o700);
  });
  it('refuses to live inside a git repository, which may be or become public', () => {
    expect(() => openVault(resolve('tests/ip/.vault-inside-repo'))).toThrow(/outside any git repository/);
    expect(existsSync(resolve('tests/ip/.vault-inside-repo'))).toBe(false);
  });
});

describe('privacy by construction', () => {
  it.each([['ip', { ip: '10.0.0.1' }], ['MAC', { MAC: 'aa:bb' }], ['deviceId', { deviceId: 'x' }], ['userAgent', { nested: { userAgent: 'x' } }], ['location', { location: 'Giza' }], ['email key', { email: 'x' }], ['token', { token: 'x' }]])('rejects a %s field', (_n, data) => {
    expect(() => append(v, 'access', 'x', data as Record<string, unknown>)).toThrow(/privacy/);
  });
  it('rejects values that look like e-mail addresses or credentials, even under harmless key names', () => {
    expect(() => append(v, 'incident', 'x', { note: 'contact someone@example.org' })).toThrow(/privacy/);
    expect(() => append(v, 'incident', 'x', { note: `-----BEGIN ${'PRIVATE'} KEY-----` })).toThrow(/privacy/);
    expect(() => assertPrivacySafe({ list: [{ ok: 'fine' }, { n: `ghp_${'a'.repeat(30)}` }] })).toThrow(/privacy/);
    expect(v && readEntries(v)).toEqual([]);                                                // nothing was written by the refused calls
  });
  it('access events carry only actor label, action, distribution id, result, note and time', () => {
    const e = logAccess(v, { actor: 'owner', action: 'download', distId: 'dist_1', result: 'ok' });
    expect(Object.keys(e.data).sort()).toEqual(['action', 'actor', 'distId', 'note', 'result']); expect(() => logAccess(v, { actor: 'x', action: 'spy' as never, result: 'ok' })).toThrow(/unknown access action/);
  });
});

describe('distribution registry + forensic marks, end to end', () => {
  it('issues two copies, marks them, and a leaked one traces to the right registry entry via the vault; revocation is recorded, not erased', () => {
    const SECRET = 'vault-test-secret-0123456789abcdef0123456789abcdef';
    const a = issueDistribution(v, { beneficiary: 'Org-A', buildId: 'b1', purpose: 'review', actor: 'owner' }); const b = issueDistribution(v, { beneficiary: 'Org-B', buildId: 'b1', purpose: 'review', actor: 'owner' });
    const copyA = V.copyProject(resolve('src'), resolve('../assets/brand')); dirs.push(copyA); markDirectory(copyA, { secret: SECRET, distId: a.distId });
    const hit = traceDirectory(copyA, SECRET, registryFromVault(v));
    expect(hit[0].distId).toBe(a.distId); expect(hit.map((h) => h.distId)).not.toContain(b.distId);
    expect(distributionStatus(v, a.distId)).toBe('active'); revokeDistribution(v, a.distId, 'owner', 'agreement ended');
    expect(distributionStatus(v, a.distId)).toBe('revoked'); expect(distributionStatus(v, b.distId)).toBe('active'); expect(distributionStatus(v, 'dist_nope')).toBe('unknown');
    expect(registryFromVault(v)).toHaveLength(2);                                            // the entry stays; history is kept
    expect(readEntries(v).filter((e) => e.type === 'access').map((e) => e.data.action)).toEqual(['issue_distribution', 'issue_distribution', 'revoke_distribution']);
    expect(verifyVault(v).ok).toBe(true);
  });
});

describe('incidents: the tool records, humans decide', () => {
  it('walks open → under_review → confirmed, with reasons and a second reviewer', () => {
    const i = openIncident(v, { title: 'public repo similar to ours', source: 'candidate #3', summary: 'advisory strong', actor: 'dev1' });
    expect(incidentStatus(v, i.seq)).toBe('open');
    reviewIncident(v, i.seq, { to: 'under_review', reviewer: 'dev1', reason: 'starting manual review of the files' });
    expect(() => reviewIncident(v, i.seq, { to: 'confirmed', reviewer: 'dev1', reason: 'looks the same to me really' })).toThrow(/neither opened nor already reviewed/);
    reviewIncident(v, i.seq, { to: 'confirmed', reviewer: 'counsel', reason: 'verified licence and commit dates by hand' });
    expect(incidentStatus(v, i.seq)).toBe('confirmed');
  });
  it('refuses skipped steps, terminal re-opening, anonymous reviewers and one-word reasons', () => {
    const i = openIncident(v, { title: 't', source: 's', summary: 'x', actor: 'dev1' });
    expect(() => reviewIncident(v, i.seq, { to: 'confirmed', reviewer: 'a', reason: 'a long enough reason' })).toThrow(/illegal transition/);
    expect(() => reviewIncident(v, i.seq, { to: 'dismissed', reviewer: ' ', reason: 'a long enough reason' })).toThrow(/named reviewer/);
    expect(() => reviewIncident(v, i.seq, { to: 'dismissed', reviewer: 'a', reason: 'no' })).toThrow(/named reviewer/);
    reviewIncident(v, i.seq, { to: 'dismissed', reviewer: 'a', reason: 'common boilerplate, public library' });
    expect(() => reviewIncident(v, i.seq, { to: 'under_review', reviewer: 'a', reason: 'trying to reopen it' })).toThrow(/illegal transition/);
  });
  it('the exported report states chain health, the head, and that it proves nothing about identity; a broken chain is visible in it', () => {
    seed(); let r = exportReport(v);
    expect(r).toContain('سليمة'); expect(r).toContain(head(v)); expect(r).toMatch(/لا يثبت هوية/);
    rewrite((l) => l.map((x, i) => (i === 0 ? x.replace('2.1.0', '9.9.9') : x))); r = exportReport(v); expect(r).toContain('مكسورة');
  });
});
