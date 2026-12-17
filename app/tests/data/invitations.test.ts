import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeActions } from '@/data/actions';
import { Store } from '@/data/store';

const NOW = new Date('2026-12-17T10:00:00Z');
const mk = () => { const st = new Store({ now: NOW }); return { st, act: makeActions(st) }; };
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());
const as = (act: ReturnType<typeof makeActions>, id: string) => act.demo.switchTo(id);
const invite = (act: ReturnType<typeof makeActions>, email: string, roles: Parameters<ReturnType<typeof makeActions>['invitations']['create']>[0]['roles'], days?: number) => act.invitations.create({ email, roles, days });
const pass = { name: 'اسم كامل', password: 'Passw0rd!x' };

describe('creating invitations', () => {
  it('needs accounts.manage: leadership, trainees and members cannot', () => {
    const { act } = mk();
    for (const who of ['u_sg', 'u_sb', 'u_tr', 'u_m1', 'u_pm']) { as(act, who); expect(() => invite(act, 'x@x.invalid', ['member']), who).toThrow(/غير مصرح/); }
  });
  it('the media head can; the invitation is stored with an expiry and audited', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'New@X.invalid', ['member'], 3);
    expect(i.email).toBe('new@x.invalid');
    expect(new Date(i.expiresAt).getTime() - NOW.getTime()).toBe(3 * 864e5);
    expect(st.db.audit.some((a) => a.action === 'invite_create' && a.entityId === i.id)).toBe(true);
  });
  it('leadership roles can never be offered, even by someone allowed to grant them elsewhere', () => {
    const { act } = mk(); as(act, 'u_mh');
    for (const r of ['secretary_general', 'secretary_branch'] as const) expect(() => invite(act, 'l@x.invalid', [r])).toThrow(/القيادية/);
  });
  it('duplicates and existing accounts are refused', () => {
    const { act } = mk(); as(act, 'u_mh');
    invite(act, 'dup@x.invalid', ['member']);
    expect(() => invite(act, 'DUP@x.invalid', ['member'])).toThrow(/دعوة مفتوحة/);
    expect(() => invite(act, 'u_m1@demo.invalid', ['member'])).toThrow(/حساب/);
  });
  it('an open demo invitation blocks a duplicate; the expired demo one does not', () => {
    const { act } = mk(); as(act, 'u_mh');
    expect(() => invite(act, 'invitee1@demo.invalid', ['member'])).toThrow(/دعوة مفتوحة/);
    expect(() => invite(act, 'invitee2@demo.invalid', ['trainee'])).not.toThrow();
  });
});

describe('accepting', () => {
  it('a base-role invitation activates the account with exactly the offered roles; the e-mail comes from the invitation', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'base@x.invalid', ['trainee']);
    st.setSession({ userId: null, pending2fa: null });
    expect(act.invitations.accept(i.id, pass)).toEqual({ status: 'active' });
    const a = st.db.accounts.find((x) => x.email === 'base@x.invalid')!;
    expect(a).toMatchObject({ status: 'active', roles: ['trainee'] });
    expect(st.db.invitations.find((x) => x.id === i.id)?.status).toBe('accepted');
    expect(st.db.roleChanges.some((c) => c.target === a.id && c.after.join() === 'trainee')).toBe(true);
    expect(() => act.auth.login('base@x.invalid', pass.password)).not.toThrow();
  });
  it('an elevated invitation creates a pending, role-less account that cannot sign in', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'elev@x.invalid', ['production_manager']);
    st.setSession({ userId: null, pending2fa: null });
    expect(act.invitations.accept(i.id, pass)).toEqual({ status: 'awaiting_review' });
    const a = st.db.accounts.find((x) => x.email === 'elev@x.invalid')!;
    expect(a).toMatchObject({ status: 'pending', roles: [] });
    expect(() => act.auth.login('elev@x.invalid', pass.password)).toThrow(/قيد المراجعة/);
  });
  it('tampered input cannot add roles or change the e-mail', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'tamper@x.invalid', ['member']);
    st.setSession({ userId: null, pending2fa: null });
    act.invitations.accept(i.id, { ...pass, roles: ['media_head'], email: 'evil@x.invalid', status: 'active' } as never);
    expect(st.db.accounts.find((x) => x.email === 'evil@x.invalid')).toBeUndefined();
    expect(st.db.accounts.find((x) => x.email === 'tamper@x.invalid')?.roles).toEqual(['member']);
  });
  it('weak passwords and short names are refused without consuming the invitation', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'weak@x.invalid', ['member']);
    expect(() => act.invitations.accept(i.id, { name: 'اسم كامل', password: '123' })).toThrow(/8 أحرف/);
    expect(() => act.invitations.accept(i.id, { name: 'اس', password: 'Passw0rd!x' })).toThrow(/الاسم/);
    expect(st.db.invitations.find((x) => x.id === i.id)?.status).toBe('pending');
  });
  it('is single-use, and unknown / used / revoked / declined all give the same generic answer', () => {
    const { act } = mk(); as(act, 'u_mh');
    const a = invite(act, 'a@x.invalid', ['member']); const b = invite(act, 'b@x.invalid', ['member']); const c = invite(act, 'c@x.invalid', ['member']);
    act.invitations.accept(a.id, pass);
    act.invitations.revoke(b.id); act.invitations.decline(c.id);
    for (const id of [a.id, b.id, c.id, 'inv_nope']) expect(() => act.invitations.accept(id, pass), id).toThrow(/الدعوة غير متاحة/);
  });
  it('an expired invitation cannot be accepted, is closed as expired, and the e-mail can be invited again', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'late@x.invalid', ['member'], 1);
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 864e5));
    expect(() => act.invitations.accept(i.id, pass)).toThrow(/انتهت صلاحية/);
    expect(st.db.invitations.find((x) => x.id === i.id)?.status).toBe('expired');
    expect(() => invite(act, 'late@x.invalid', ['member'])).not.toThrow();
  });
  it('an existing pending applicant is activated by a base-role invitation without creating a second account', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const before = st.db.accounts.length;
    const i = invite(act, 'u_pending@demo.invalid', ['member']);
    act.invitations.accept(i.id, pass);
    expect(st.db.accounts.length).toBe(before);
    expect(st.db.accounts.find((a) => a.id === 'u_pending')).toMatchObject({ status: 'active', roles: ['member'] });
  });
  it('banned or suspended accounts cannot be revived through an invitation', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    st.commit((d) => ({ ...d, invitations: [...d.invitations, { id: 'inv_x', email: 'u_susp@demo.invalid', roles: ['member'], invitedBy: 'u_mh', at: NOW.toISOString(), expiresAt: new Date(NOW.getTime() + 864e5).toISOString(), status: 'pending' }] }));
    expect(() => act.invitations.accept('inv_x', pass)).toThrow(/غير متاحة/);
    expect(st.db.accounts.find((a) => a.id === 'u_susp')?.status).toBe('suspended');
  });
  it('if the inviter lost authority before acceptance, a base invitation does not auto-activate', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'weakinv@x.invalid', ['member']);
    st.commit((d) => ({ ...d, accounts: d.accounts.map((a) => (a.id === 'u_mh' ? { ...a, roles: ['member'] } : a)) }));
    expect(act.invitations.accept(i.id, pass)).toEqual({ status: 'awaiting_review' });
    expect(st.db.accounts.find((a) => a.email === 'weakinv@x.invalid')).toMatchObject({ status: 'pending', roles: [] });
  });
});

describe('leadership sign-off for elevated invitations', () => {
  const setup = () => { const c = mk(); as(c.act, 'u_mh'); const i = invite(c.act, 'e@x.invalid', ['production_manager', 'editor']); c.st.setSession({ userId: null, pending2fa: null }); c.act.invitations.accept(i.id, pass); return { ...c, i }; };
  it('the inviter and the invitee cannot confirm; a plain manager cannot; the Secretary General can', () => {
    const { st, act, i } = setup();
    as(act, 'u_mh'); expect(() => act.invitations.confirm(i.id)).toThrow(/غير مصرح/);
    as(act, 'u_sb'); expect(() => act.invitations.confirm(i.id)).toThrow(/غير مصرح/); // no roles.grant_leadership
    as(act, 'u_sg'); act.invitations.confirm(i.id);
    expect(st.db.accounts.find((a) => a.email === 'e@x.invalid')).toMatchObject({ status: 'active', roles: ['production_manager', 'editor'] });
    expect(() => act.invitations.confirm(i.id)).toThrow(/ليست بانتظار/);
    st.setSession({ userId: null, pending2fa: null });
    expect(() => act.auth.login('e@x.invalid', pass.password)).not.toThrow();
  });
  it('confirmation is refused if the inviter no longer has the authority', () => {
    const { st, act, i } = setup();
    st.commit((d) => ({ ...d, accounts: d.accounts.map((a) => (a.id === 'u_mh' ? { ...a, roles: ['member'] } : a)) }));
    as(act, 'u_sg'); expect(() => act.invitations.confirm(i.id)).toThrow(/لم يعد صاحب الدعوة/);
    expect(st.db.accounts.find((a) => a.email === 'e@x.invalid')?.status).toBe('pending');
  });
  it('the awaiting demo invitation is confirmable by leadership and notifies the person', () => {
    const { st, act } = mk(); as(act, 'u_sg');
    act.invitations.confirm('inv_3');
    expect(st.db.accounts.find((a) => a.id === 'u_await')).toMatchObject({ status: 'active', roles: ['production_manager'] });
    expect(st.db.notifications.some((n) => n.userId === 'u_await')).toBe(true);
  });
});

describe('revoking and declining', () => {
  it('only managers revoke; closed invitations cannot be revoked again; the invitee cannot accept afterwards', () => {
    const { act } = mk(); as(act, 'u_mh');
    const i = invite(act, 'r@x.invalid', ['member']);
    as(act, 'u_m1'); expect(() => act.invitations.revoke(i.id)).toThrow(/غير مصرح/);
    as(act, 'u_mh'); act.invitations.revoke(i.id);
    expect(() => act.invitations.revoke(i.id)).toThrow(/ليست مفتوحة/);
    expect(() => act.invitations.accept(i.id, pass)).toThrow(/غير متاحة/);
  });
  it('revoking an awaiting invitation leaves the account pending and without roles', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    act.invitations.revoke('inv_3');
    expect(st.db.accounts.find((a) => a.id === 'u_await')).toMatchObject({ status: 'pending', roles: [] });
    as(act, 'u_sg'); expect(() => act.invitations.confirm('inv_3')).toThrow(/ليست بانتظار/);
  });
});

describe('rejected accounts', () => {
  it('reviewers reject with a written reason; the person sees it when signing in', () => {
    const { st, act } = mk(); as(act, 'u_sb');
    act.auth.rejectAccount('u_pending', 'الطلب غير مكتمل');
    expect(st.db.accounts.find((a) => a.id === 'u_pending')).toMatchObject({ status: 'rejected', statusReason: 'الطلب غير مكتمل' });
    st.setSession({ userId: null, pending2fa: null });
    expect(() => act.auth.login('u_pending@demo.invalid', 'Demo#2026')).toThrow(/رفض طلب انضمامك: الطلب غير مكتمل/);
    expect(() => act.auth.login('u_pending@demo.invalid', 'wrong')).toThrow(/بيانات الدخول غير صحيحة/); // no leak without the password
  });
  it('needs accounts.review, a reason of 3–300 characters, a pending target, and not yourself', () => {
    const { act } = mk();
    as(act, 'u_tr'); expect(() => act.auth.rejectAccount('u_pending', 'سبب كافٍ')).toThrow(/غير مصرح/);
    as(act, 'u_mh');
    expect(() => act.auth.rejectAccount('u_pending', 'x')).toThrow(/سبب/);
    expect(() => act.auth.rejectAccount('u_pending', 'س'.repeat(301))).toThrow(/سبب/);
    expect(() => act.auth.rejectAccount('u_m1', 'سبب كافٍ')).toThrow(/قيد التفعيل/);
    expect(() => act.auth.rejectAccount('u_mh', 'سبب كافٍ')).toThrow(/بنفسك/);
  });
  it('rejecting revokes the awaiting invitation of that account', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    act.auth.rejectAccount('u_await', 'غير مؤهل');
    expect(st.db.invitations.find((i) => i.id === 'inv_3')?.status).toBe('revoked');
  });
  it('the generic status path cannot set rejected; reopening needs accounts.manage and a rejected account', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    expect(() => act.auth.setStatus('u_m1', 'rejected')).toThrow(/الرفض يتم/);
    as(act, 'u_sb'); expect(() => act.auth.reopenAccount('u_rej')).toThrow(/غير مصرح/);
    as(act, 'u_mh'); expect(() => act.auth.reopenAccount('u_m1')).toThrow(/ليس مرفوضًا/);
    act.auth.reopenAccount('u_rej');
    expect(st.db.accounts.find((a) => a.id === 'u_rej')).toMatchObject({ status: 'pending' });
  });
  it('a rejected account cannot sign in, and a join request rejection needs a reason', () => {
    const { st, act } = mk();
    expect(() => act.auth.login('u_rej@demo.invalid', 'Demo#2026')).toThrow(/تم رفض طلب انضمامك/);
    as(act, 'u_mh');
    expect(() => act.auth.reviewJoin('jr_1', false)).toThrow(/سبب الرفض/);
    act.auth.reviewJoin('jr_1', false, ['member'], 'غير مستوفٍ');
    expect(st.db.joinRequests.find((j) => j.id === 'jr_1')).toMatchObject({ status: 'rejected', reason: 'غير مستوفٍ' });
  });
});

describe('no client-side privilege escalation', () => {
  it('nobody can change their own roles, and a new account never starts with elevated rights', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    expect(() => act.auth.setRoles('u_mh', ['media_head', 'secretary_general'])).toThrow();
    const i = invite(act, 'fresh@x.invalid', ['member']);
    st.setSession({ userId: null, pending2fa: null });
    act.invitations.accept(i.id, pass);
    const a = st.db.accounts.find((x) => x.email === 'fresh@x.invalid')!;
    act.auth.login(a.email, pass.password);
    expect(() => act.auth.setRoles(a.id, ['media_head'])).toThrow();
    expect(() => act.auth.setStatus(a.id, 'active')).toThrow(/غير مصرح/);
    expect(() => act.invitations.create({ email: 'z@x.invalid', roles: ['member'] })).toThrow(/غير مصرح/);
    expect(() => act.invitations.confirm('inv_3')).toThrow(/غير مصرح/);
  });
  it('titles are display only: changing orgTitle changes no permission', () => {
    const { st, act } = mk(); as(act, 'u_m1');
    const before = st.me!.roles;
    act.auth.updateProfile({ name: 'عضو' });
    st.commit((d) => ({ ...d, accounts: d.accounts.map((a) => (a.id === 'u_m1' ? { ...a, orgTitle: 'أمين الإعلام' } : a)) }));
    expect(st.me!.roles).toEqual(before);
    expect(() => st.require('finance.manage')).toThrow(/غير مصرح/);
  });
});
