// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROLE_KEYS, can, type RoleKey } from '@/core/roles';
import { GENESIS, buildDemoVault, tamper, verifyChain } from '@/core/vaultDemo';
import { append, openVault, readEntries, verifyVault } from '../../scripts/ip/vault';

const acct = (r: RoleKey) => ({ id: 'x', roles: [r], status: 'active' as const });

describe('developer centre permission', () => {
  it('only the media head and the independent technical role hold developer.view; leadership and every other role do not', () => {
    for (const r of ['media_head', 'technical_support'] as const) expect(can(acct(r), 'developer.view'), r).toBe(true);
    for (const r of ROLE_KEYS.filter((k) => k !== 'media_head' && k !== 'technical_support')) expect(can(acct(r), 'developer.view'), r).toBe(false);
  });
  it('a pending, suspended or role-less account never holds it', () => {
    for (const status of ['pending', 'suspended', 'banned'] as const) expect(can({ id: 'x', roles: ['media_head'], status }, 'developer.view')).toBe(false);
    expect(can({ id: 'x', roles: [], status: 'active' }, 'developer.view')).toBe(false);
  });
});

describe('demo vault chain (browser demonstration) is the same algorithm as the real vault', () => {
  const dirs: string[] = []; afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  it('an untouched synthetic chain verifies; editing an old entry breaks it at that entry and after', async () => {
    const v = await buildDemoVault(); expect(v[0].prev).toBe(GENESIS); expect((await verifyChain(v)).ok).toBe(true);
    const bad = await verifyChain(tamper(v, 2)); expect(bad.ok).toBe(false); expect(bad.problems.map((p) => p.seq)).toContain(2);
  });
  it('parity: entries produced by the demo hash exactly as the real vault expects (same canonical form and digest)', async () => {
    const demo = await buildDemoVault();
    const dir = mkdtempSync(join(tmpdir(), 'hmos-parity-')); dirs.push(dir); const real = openVault(dir);
    // replay the same content through the real vault with the same timestamps; the hashes must be identical
    for (const e of demo) append(real, e.type, e.subject, e.data, { now: new Date(e.ts), ...(e.amends ? { amends: e.amends } : {}) });
    expect(readEntries(real).map((e) => e.hash)).toEqual(demo.map((e) => e.hash));
    expect(verifyVault(real).ok).toBe(true);
  });
  it('the demo contains no real data: every entry is labelled synthetic or uses invented names', async () => {
    const text = JSON.stringify(await buildDemoVault());
    expect(text).not.toMatch(/\S+@\S+\.(com|org|net|invalid)|PRIVATE KEY|sbp_|ghp_/); expect(text).toMatch(/demo/);
  });
});
