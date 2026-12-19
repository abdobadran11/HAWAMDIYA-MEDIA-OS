// @vitest-environment node
// The independent technical role and the support permissions as seeded in the database (PGlite, NOT real Supabase).
// There are no server tables for tickets yet (tracked in BLOCKERS); this proves the role model is identical on both sides.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_KEYS, ROLE_PERMISSIONS } from '../../src/core/roles';
import { makeDb, seedUsers, type Harness } from './harness';

let h: Harness;
const TS = '00000000-0000-4000-8000-0000000000e1', TS_SUSP = '00000000-0000-4000-8000-0000000000e2', MEMBER = '00000000-0000-4000-8000-0000000000e3';
const has = async (who: string, perm: string) => (await h.q('authenticated', who, `select public.has_permission('${perm}') as p`)).rows[0]?.p;

beforeAll(async () => {
  h = await makeDb(); await seedUsers(h);
  await h.user(TS, 'ts@demo.invalid', { status: 'active', roles: ['technical_support'] });
  await h.user(TS_SUSP, 'tssusp@demo.invalid', { status: 'suspended', roles: ['technical_support'] });
  await h.user(MEMBER, 'm@demo.invalid', { status: 'active', roles: ['member'] });
}, 120_000);
afterAll(async () => { await h.db.close(); });

describe('technical_support in the seeded database', () => {
  it('exists as a role and its stored permissions equal the application matrix exactly', async () => {
    const rows = await h.owner(`select permission from public.role_permissions where role_key = 'technical_support' order by permission`);
    expect(rows.map((r) => r.permission)).toEqual([...ROLE_PERMISSIONS.technical_support].sort());
  });
  it('every application role is seeded with exactly the application permissions (no drift in either direction)', async () => {
    for (const r of ROLE_KEYS) {
      const rows = await h.owner(`select permission from public.role_permissions where role_key = $1 order by permission`, [r]);
      expect(rows.map((x) => x.permission), r).toEqual([...ROLE_PERMISSIONS[r]].sort());
    }
  });
  it('an active holder has the support and developer permissions through has_permission, and none of the institutional ones', async () => {
    for (const p of ['support.view', 'support.manage', 'support.report', 'developer.view']) expect(await has(TS, p), p).toBe(true);
    for (const p of ['kb.read_internal', 'archive.view', 'finance.view', 'audit.view', 'accounts.manage', 'roles.grant', 'design.approve', 'design.approve_official', 'legal.approve']) expect(await has(TS, p), p).toBe(false);
  });
  it('a suspended holder has nothing; an ordinary member has support.view only', async () => {
    for (const p of ['support.view', 'support.manage', 'developer.view']) expect(await has(TS_SUSP, p), p).toBe(false);
    expect(await has(MEMBER, 'support.view')).toBe(true);
    for (const p of ['support.manage', 'support.report']) expect(await has(MEMBER, p), p).toBe(false);
  });
  it('the role is not a leadership role (it cannot be used to grant or approve leadership items)', async () => {
    const r = await h.owner(`select is_leadership from public.roles where role_key = 'technical_support'`);
    expect(r[0]?.is_leadership).toBe(false);
  });
});
