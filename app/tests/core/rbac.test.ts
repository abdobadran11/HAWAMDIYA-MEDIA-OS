import { describe, expect, it } from 'vitest';
import { ROLE_KEYS, ROLE_PERMISSIONS, can, canGrantRole, isLeadershipRole, permissionsOf, PERMISSIONS, type AccountStatus, type RoleKey } from '@/core/roles';

const acct = (roles: RoleKey[], status: AccountStatus = 'active', id = 'x') => ({ id, roles, status });

describe('RBAC', () => {
  it('only active accounts hold permissions', () => {
    for (const s of ['pending', 'suspended', 'banned'] as const) expect(permissionsOf(acct(['media_head'], s)).size).toBe(0);
    expect(can(acct(['media_head']), 'accounts.manage')).toBe(true);
  });
  it('a new account (no roles) has no permission at all', () => {
    expect(permissionsOf(acct([])).size).toBe(0);
  });
  it('every permission referenced by a role exists', () => {
    for (const r of ROLE_KEYS) for (const p of ROLE_PERMISSIONS[r]) expect(PERMISSIONS).toContain(p);
  });
  it('trainees and members cannot see finance or audit or manage accounts', () => {
    for (const r of ['trainee', 'member', 'specialized_secretary'] as const) {
      const a = acct([r]);
      for (const p of ['finance.view', 'finance.manage', 'audit.view', 'accounts.manage', 'roles.grant', 'decisions.issue'] as const) expect(can(a, p)).toBe(false);
    }
  });
  it('media head cannot issue decisions, grant leadership, or approve leadership matters', () => {
    const mh = acct(['media_head']);
    expect(can(mh, 'decisions.issue')).toBe(false);
    expect(can(mh, 'roles.grant_leadership')).toBe(false);
    expect(can(mh, 'reports.leadership')).toBe(false);
  });
  it('leadership cannot edit operational content (oversight only)', () => {
    for (const r of ['secretary_general', 'secretary_branch'] as const) {
      const a = acct([r]);
      for (const p of ['content.write', 'plans.write', 'finance.manage', 'gear.manage', 'archive.delete', 'accounts.manage'] as const) expect(can(a, p)).toBe(false);
      expect(can(a, 'audit.view')).toBe(true);
    }
  });
  describe('role granting (privilege escalation)', () => {
    const mh = acct(['media_head'], 'active', 'mh');
    it('nobody changes their own roles', () => {
      expect(canGrantRole(mh, mh, 'member').ok).toBe(false);
    });
    it('media head can grant operational roles but never leadership roles', () => {
      expect(canGrantRole(mh, acct([], 'active', 't'), 'editor').ok).toBe(true);
      expect(canGrantRole(mh, acct([], 'active', 't'), 'secretary_general').ok).toBe(false);
      expect(canGrantRole(mh, acct([], 'active', 't'), 'secretary_branch').ok).toBe(false);
    });
    it('a role carrying permissions the granter lacks cannot be granted', () => {
      const dep = acct(['deputy_media_head'], 'active', 'dp');
      // deputy has no roles.grant at all
      expect(canGrantRole(dep, acct([], 'active', 't'), 'member').ok).toBe(false);
    });
    it('inactive granter cannot grant', () => {
      expect(canGrantRole(acct(['media_head'], 'suspended', 'g'), acct([], 'active', 't'), 'member').ok).toBe(false);
    });
    it('leadership grants leadership roles', () => {
      expect(canGrantRole(acct(['secretary_general'], 'active', 'sg'), acct([], 'active', 't'), 'secretary_branch').ok).toBe(true);
      expect(isLeadershipRole('secretary_branch')).toBe(true);
    });
  });
});
