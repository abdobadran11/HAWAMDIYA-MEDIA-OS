import { describe, expect, it } from 'vitest';
import { Store } from '@/data/store';
import type { DataGateway } from '@/data/gateway';
import { mapAccounts, signInStable, verifyMfaStable, type AuthClient } from '@/data/stable';

const NOW = new Date('2026-12-17T10:00:00Z');
const gw = (): DataGateway & { loaded: number } => { const g = { loaded: 0, load: async () => { g.loaded++; return { tasks: [] }; }, save: async () => {} }; return g; };

function client(o: { users: Record<string, unknown>[]; roles: Record<string, unknown>[]; level?: string; factors?: { id: string; status: string }[]; badPassword?: boolean; badCode?: boolean }) {
  const log: string[] = [];
  let level = o.level ?? 'aal1';
  const c: AuthClient = {
    auth: {
      signInWithPassword: async () => o.badPassword ? { data: { user: null }, error: { message: 'bad' } } : { data: { user: { id: 'me', email: 'me@demo.invalid' } }, error: null },
      signOut: async () => { log.push('signOut'); return { error: null }; },
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: level, nextLevel: 'aal2' }, error: null }),
        listFactors: async () => ({ data: { totp: o.factors ?? [] }, error: null }),
        challengeAndVerify: async () => { if (o.badCode) return { error: { message: 'x' } }; level = 'aal2'; return { error: null }; },
      },
    },
    from: (t) => ({ select: async () => ({ data: t === 'users' ? o.users : t === 'user_roles' ? o.roles : [], error: null }) }),
  };
  return { c, log };
}
const U = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, name: id, status, org_title: 'عنوان', skills: ['تحرير'], ...extra });

describe('mapAccounts', () => {
  it('drops unknown roles, forces pending for unknown status and gives non-active accounts no roles', () => {
    const a = mapAccounts([U('a', 'active'), U('b', 'pending'), U('c', 'weird')], [
      { user_id: 'a', role_key: 'member' }, { user_id: 'a', role_key: 'god_mode' }, { user_id: 'b', role_key: 'media_head' }, { user_id: 'c', role_key: 'member' },
    ], 'a', 'a@x');
    expect(a[0].roles).toEqual(['member']);
    expect(a[0].email).toBe('a@x');
    expect(a[1].roles).toEqual([]);
    expect(a[2].status).toBe('pending');
    expect(a[2].roles).toEqual([]);
  });
});

describe('signInStable', () => {
  it('rejects bad credentials without loading data', async () => {
    const g = gw(); const s = new Store({ now: NOW, gateway: g });
    const r = await signInStable(client({ users: [], roles: [], badPassword: true }).c, s, g, 'a@b.c', 'x');
    expect(r).toEqual({ ok: false, error: expect.stringContaining('غير صحيحة') });
    expect(g.loaded).toBe(0);
    expect(s.me).toBeNull();
  });
  it('pending accounts are signed out and never get data', async () => {
    const g = gw(); const s = new Store({ now: NOW, gateway: g });
    const { c, log } = client({ users: [U('me', 'pending')], roles: [] });
    const r = await signInStable(c, s, g, 'a@b.c', 'x');
    expect(r.ok).toBe(false);
    expect(log).toContain('signOut');
    expect(g.loaded).toBe(0);
    expect(s.me).toBeNull();
  });
  it('an active member signs in and data is loaded', async () => {
    const g = gw(); const s = new Store({ now: NOW, gateway: g });
    const r = await signInStable(client({ users: [U('me', 'active')], roles: [{ user_id: 'me', role_key: 'member' }] }).c, s, g, 'a@b.c', 'x');
    expect(r).toEqual({ ok: true, needsMfa: false });
    expect(g.loaded).toBe(1);
    expect(s.me?.roles).toEqual(['member']);
    expect(s.db.tasks).toEqual([]); // synthetic seed replaced by backend data
  });
  it('leadership needs a verified TOTP factor and no data is loaded before AAL2', async () => {
    const g = gw(); const s = new Store({ now: NOW, gateway: g });
    const data = { users: [U('me', 'active')], roles: [{ user_id: 'me', role_key: 'secretary_general' }] };
    const none = await signInStable(client(data).c, s, g, 'a@b.c', 'x');
    expect(none).toEqual({ ok: false, error: expect.stringContaining('المصادقة الثنائية') });

    const { c } = client({ ...data, factors: [{ id: 'f1', status: 'verified' }] });
    const step1 = await signInStable(c, s, g, 'a@b.c', 'x');
    expect(step1).toEqual({ ok: true, needsMfa: true, factorId: 'f1', userId: 'me' });
    expect(g.loaded).toBe(0);
    expect(s.me).toBeNull();
    const bad = await verifyMfaStable(client({ ...data, factors: [{ id: 'f1', status: 'verified' }], badCode: true }).c, s, g, 'me', 'f1', '000000');
    expect(bad.ok).toBe(false);
    expect((await verifyMfaStable(c, s, g, 'me', 'f1', 'abc')).ok).toBe(false);
    const ok = await verifyMfaStable(c, s, g, 'me', 'f1', '123456');
    expect(ok).toEqual({ ok: true, needsMfa: false });
    expect(g.loaded).toBe(1);
    expect(s.me?.roles).toEqual(['secretary_general']);
  });
});
