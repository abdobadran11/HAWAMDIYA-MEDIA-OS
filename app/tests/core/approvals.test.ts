import { describe, expect, it } from 'vitest';
import * as A from '@/core/approvals';
import type { Account, ApprovalKind, ApprovalStage } from '@/core/types';
import type { AccountStatus, RoleKey } from '@/core/roles';

const mk = (id: string, roles: RoleKey[], status: AccountStatus = 'active'): Account => ({ id, name: id, email: `${id}@x`, orgTitle: '', roles, status, twoFactor: false, skills: [], createdAt: '' });
const req = mk('req', ['content_writer']);
const mh = mk('mh', ['media_head']);
const sb = mk('sb', ['secretary_branch']);
const sg = mk('sg', ['secretary_general']);
const all = [req, mh, sb, sg];
const create = (kind: ApprovalKind = 'expense', stages?: ApprovalStage[]) => A.createRequest({ kind, title: 't', subject: { type: 'x', id: '1' }, requestedBy: 'req', stages });

describe('approval engine', () => {
  it('sequential stages: second approver cannot decide before the first', () => {
    const r = create('expense');
    expect(A.canDecide(r, sb, all).ok).toBe(false);
    expect(A.canDecide(r, mh, all).ok).toBe(true);
    const r1 = A.decide(r, mh, 'approve', '', all);
    expect(A.statusOf(r1)).toBe('pending');
    expect(A.canDecide(r1, sb, all).ok).toBe(true);
    const r2 = A.decide(r1, sb, 'approve', '', all);
    expect(A.statusOf(r2)).toBe('approved');
    expect(A.canExecute(r2)).toBe(true);
  });
  it('nothing may execute before approval completes', () => {
    const r = create('expense');
    expect(A.canExecute(r)).toBe(false);
    expect(A.canExecute(A.decide(r, mh, 'approve', '', all))).toBe(false);
    expect(A.canExecute(undefined)).toBe(false);
  });
  it('requester can never approve their own request', () => {
    const r = A.createRequest({ kind: 'publish', title: 't', subject: { type: 'x', id: '1' }, requestedBy: 'mh' });
    expect(A.canDecide(r, mh, all).ok).toBe(false);
    expect(() => A.decide(r, mh, 'approve', '', all)).toThrow();
  });
  it('wrong role / inactive account cannot decide', () => {
    const r = create('plan');
    expect(A.canDecide(r, mh, all).ok).toBe(false);
    expect(A.canDecide(r, { ...sb, status: 'suspended' }, all).ok).toBe(false);
  });
  it('reject / request-changes require a comment', () => {
    const r = create('plan');
    expect(() => A.decide(r, sb, 'reject', '  ', all)).toThrow();
    expect(() => A.decide(r, sb, 'request_changes', '', all)).toThrow();
  });
  it('rejection is final; changes-requested can be resubmitted and needs fresh approval', () => {
    const r = create('plan');
    const rej = A.decide(r, sb, 'reject', 'لا', all);
    expect(A.statusOf(rej)).toBe('rejected');
    expect(() => A.resubmit(rej, req, 'x')).toThrow();
    const chg = A.decide(r, sb, 'request_changes', 'عدّل', all);
    expect(A.statusOf(chg)).toBe('changes_requested');
    const re = A.resubmit(chg, req, 'تم');
    expect(re.version).toBe(2);
    expect(A.statusOf(re)).toBe('pending');
    expect(A.statusOf(A.decide(re, sb, 'approve', '', all))).toBe('approved');
  });
  it('decisions are append-only and never mutated', () => {
    const r = create('plan');
    const r1 = A.decide(r, sb, 'approve', 'ok', all);
    expect(r.decisions).toHaveLength(0);
    expect(r1.decisions).toHaveLength(1);
    expect(Object.isFrozen(r1.decisions)).toBe(false); // plain data, but engine returns new arrays only
    const r2 = A.invalidateForMaterialChange(r1, req, 'تعديل جوهري');
    expect(r2.decisions).toHaveLength(1);      // history kept
    expect(A.statusOf(r2)).toBe('pending');    // approval voided
    expect(A.canExecute(r2)).toBe(false);
  });
  it('parallel stage needs every listed approver', () => {
    const r = create('plan', [{ roles: ['media_head', 'secretary_branch'], quorum: 'all', approvers: ['mh', 'sb'] }]);
    const r1 = A.decide(r, mh, 'approve', '', all);
    expect(A.statusOf(r1)).toBe('pending');
    expect(A.statusOf(A.decide(r1, sb, 'approve', '', all))).toBe('approved');
  });
  it('same person cannot decide twice in a stage', () => {
    const r = create('plan', [{ roles: ['media_head', 'secretary_branch'], quorum: 'all', approvers: ['mh', 'sb'] }]);
    const r1 = A.decide(r, mh, 'approve', '', all);
    expect(A.canDecide(r1, mh, all).ok).toBe(false);
  });
  it('only the requester can withdraw; approved requests cannot be withdrawn', () => {
    const r = create('plan');
    expect(() => A.withdraw(r, sb)).toThrow();
    expect(A.statusOf(A.withdraw(r, req))).toBe('withdrawn');
    expect(() => A.withdraw(A.decide(r, sb, 'approve', '', all), req)).toThrow();
  });
  it('pendingFor lists only what the actor may decide now', () => {
    const r = create('expense');
    expect(A.pendingFor([r], mh, all)).toHaveLength(1);
    expect(A.pendingFor([r], sb, all)).toHaveLength(0);
    expect(A.pendingFor([r], sg, all)).toHaveLength(0);
  });
});
