import { describe, expect, it } from 'vitest';
import { BASE_ROLES, effectiveStatus, isOpen, needsLeadershipSignoff, validateInvite, type Invitation } from '@/core/invitations';
import type { Account } from '@/core/types';
import type { RoleKey } from '@/core/roles';

const NOW = new Date('2026-12-17T10:00:00Z');
const acct = (id: string, roles: RoleKey[], o: Partial<Account> = {}): Account => ({ id, name: id, email: `${id}@demo.invalid`, orgTitle: '', roles, status: 'active', twoFactor: false, skills: [], createdAt: '2026-01-01T00:00:00Z', ...o });
const mh = acct('mh', ['media_head']);
const inv = (o: Partial<Invitation> = {}): Invitation => ({ id: 'i1', email: 'new@x.invalid', roles: ['member'], invitedBy: 'mh', at: '2026-12-16T00:00:00Z', expiresAt: '2026-12-23T00:00:00Z', status: 'pending', ...o });
const ok = { email: 'new@x.invalid', roles: ['member'] as RoleKey[], days: 7 };

describe('validateInvite', () => {
  it('accepts a base-role invitation from the media head', () => expect(validateInvite(ok, mh, [mh], [], NOW)).toBeNull());
  it('rejects bad e-mails and bad lifetimes', () => {
    expect(validateInvite({ ...ok, email: 'nope' }, mh, [mh], [], NOW)).toMatch(/البريد/);
    expect(validateInvite({ ...ok, days: 0 }, mh, [mh], [], NOW)).toMatch(/مدة/);
    expect(validateInvite({ ...ok, days: 31 }, mh, [mh], [], NOW)).toMatch(/مدة/);
    expect(validateInvite({ ...ok, days: 1.5 }, mh, [mh], [], NOW)).toMatch(/مدة/);
  });
  it('refuses self-invites, even with different letter case', () => expect(validateInvite({ ...ok, email: 'MH@demo.invalid' }, mh, [mh], [], NOW)).toMatch(/نفسك/));
  it('never offers leadership roles', () => {
    for (const r of ['secretary_general', 'secretary_branch'] as RoleKey[]) expect(validateInvite({ ...ok, roles: [r] }, mh, [mh], [], NOW)).toMatch(/القيادية/);
  });
  it('refuses unknown roles', () => expect(validateInvite({ ...ok, roles: ['hacker' as RoleKey] }, mh, [mh], [], NOW)).toMatch(/غير معروف/));
  it('refuses inviters without roles.grant, and roles carrying permissions the inviter lacks', () => {
    const dep = acct('dep', ['deputy_media_head']);
    expect(validateInvite(ok, dep, [dep], [], NOW)).toBeTruthy();
    const sg = acct('sg', ['secretary_general']);
    expect(validateInvite(ok, sg, [sg], [], NOW)).toBeTruthy();
  });
  it('refuses existing active/suspended/banned accounts but allows pending and rejected ones', () => {
    for (const s of ['active', 'suspended', 'banned'] as const) expect(validateInvite(ok, mh, [mh, acct('n', [], { email: 'new@x.invalid', status: s })], [], NOW), s).toMatch(/حساب/);
    for (const s of ['pending', 'rejected'] as const) expect(validateInvite(ok, mh, [mh, acct('n', [], { email: 'new@x.invalid', status: s })], [], NOW), s).toBeNull();
  });
  it('refuses a second open invitation but allows one after the first expired or was closed', () => {
    expect(validateInvite(ok, mh, [mh], [inv()], NOW)).toMatch(/دعوة مفتوحة/);
    expect(validateInvite(ok, mh, [mh], [inv({ status: 'awaiting_review' })], NOW)).toMatch(/دعوة مفتوحة/);
    expect(validateInvite(ok, mh, [mh], [inv({ expiresAt: '2026-12-10T00:00:00Z' })], NOW)).toBeNull();
    for (const status of ['revoked', 'declined', 'accepted', 'expired'] as const) expect(validateInvite(ok, mh, [mh], [inv({ status })], NOW), status).toBeNull();
  });
});

describe('status helpers', () => {
  it('pending past its expiry reads as expired', () => {
    expect(effectiveStatus(inv(), NOW)).toBe('pending');
    expect(effectiveStatus(inv({ expiresAt: '2026-12-17T10:00:00Z' }), NOW)).toBe('expired'); // the boundary is already expired
    expect(isOpen(inv({ expiresAt: '2026-12-01T00:00:00Z' }), NOW)).toBe(false);
  });
  it('only the base roles skip leadership sign-off', () => {
    expect(BASE_ROLES).toEqual(['trainee', 'member']);
    expect(needsLeadershipSignoff(['member', 'trainee'])).toBe(false);
    expect(needsLeadershipSignoff([])).toBe(false);
    expect(needsLeadershipSignoff(['member', 'editor'])).toBe(true);
  });
});
