import type { Account, ID } from '@/core/types';
import * as inviteCore from '@/core/invitations';
import { can, canGrantRole, hasRole, isLeadership, isLeadershipRole, ROLE_KEYS, type AccountStatus, type RoleKey } from '@/core/roles';
import { DEMO_2FA_CODE } from '../seed';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** Accounts, sign-in to the synthetic Preview, and invitations. */
export function peopleActions({ st, acc }: Kit) {
  /* ───────── auth & accounts ───────── */
  const auth = {
    login(email: string, password: string) {
      const a = st.db.accounts.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
      // same message for unknown account and wrong password (no account enumeration)
      if (!a || st.db.passwords[a.email] !== password) throw new Error('بيانات الدخول غير صحيحة');
      if (a.status === 'pending') throw new Error('حسابك قيد المراجعة ولم يُفعَّل بعد');
      if (a.status === 'suspended') throw new Error('الحساب موقوف مؤقتًا');
      if (a.status === 'banned') throw new Error('تم حظر هذا الحساب');
      if (a.status === 'rejected') throw new Error(`تم رفض طلب انضمامك${a.statusReason ? `: ${a.statusReason}` : ''}. تواصل مع أمانة الإعلام إن رأيت أن في الأمر خطأ.`);
      if (a.twoFactor) { st.setSession({ userId: null, pending2fa: a.id }); return { needs2fa: true as const }; }
      auth.finish(a);
      return { needs2fa: false as const };
    },
    verify2fa(code: string) {
      const id = st.session.pending2fa;
      const a = id ? acc(id) : null;
      if (!a) throw new Error('انتهت الجلسة، أعد تسجيل الدخول');
      if (code.trim() !== DEMO_2FA_CODE) throw new Error('رمز التحقق غير صحيح');
      auth.finish(a);
    },
    finish(a: Account) {
      st.commit((d) => ({ ...d, sessions: [...d.sessions.filter((s) => s.userId !== a.id).map((s) => ({ ...s, current: false })), { id: newId('ses'), userId: a.id, device: 'متصفح حالي', at: now(), current: true }] }), { actor: a.id, action: 'login', entity: 'account', entityId: a.id, detail: 'تسجيل دخول' });
      st.setSession({ userId: a.id, pending2fa: null });
    },
    logout() {
      const u = st.me;
      if (u) st.commit((d) => ({ ...d, sessions: d.sessions.filter((s) => s.userId !== u.id) }), { action: 'logout', entity: 'account', entityId: u.id, detail: 'تسجيل خروج' });
      st.setSession({ userId: null, pending2fa: null });
    },
    /** Public sign-up creates a JOIN REQUEST only: no account, no role, no status chosen by the user. */
    signup(input: { name: string; email: string; wantedRole: string; note: string }) {
      const name = input.name.trim(); const email = input.email.trim().toLowerCase();
      if (name.length < 3) throw new Error('اكتب الاسم الكامل');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('البريد الإلكتروني غير صحيح');
      if (st.db.joinRequests.some((j) => j.email === email && j.status === 'pending')) throw new Error('يوجد طلب سابق قيد المراجعة بهذا البريد');
      st.commit((d) => ({ ...d, joinRequests: [...d.joinRequests, { id: newId('jr'), name, email, wantedRole: input.wantedRole.slice(0, 80), note: input.note.slice(0, 500), at: now(), status: 'pending' }] }),
        { actor: 'system', action: 'join_request', entity: 'join_request', entityId: email, detail: 'طلب انضمام جديد' });
      const mh = st.db.accounts.filter((a) => hasRole(a, 'media_head')).map((a) => a.id);
      st.notify(mh, { category: 'system', title: 'طلب انضمام جديد', body: name, link: '/app/admin' });
    },
    resetPasswordDemo(_email: string) { /* Preview never sends email; the UI says so explicitly. */ },
    reviewJoin(id: ID, accept: boolean, roles: RoleKey[] = ['member'], reason = '') {
      const me = st.require('accounts.review');
      if (!accept && (reason.trim().length < 3 || reason.trim().length > 300)) throw new Error('اكتب سبب الرفض (3 إلى 300 حرفًا)');
      const jr = must(st.db.joinRequests.find((j) => j.id === id), 'الطلب غير موجود');
      if (jr.status !== 'pending') throw new Error('تمت مراجعة الطلب');
      if (accept) {
        for (const r of roles) { const g = canGrantRole(me, { id: 'new', status: 'active', roles: [] }, r); if (!g.ok) throw new Error(g.reason); }
      }
      const newAcc: Account | null = accept ? { id: newId('u'), name: jr.name, email: jr.email, orgTitle: jr.wantedRole || 'عضو', roles, status: 'active', twoFactor: false, skills: [], createdAt: now() } : null;
      st.commit((d) => ({
        ...d, joinRequests: d.joinRequests.map((j) => (j.id === id ? { ...j, status: accept ? 'accepted' : 'rejected', reviewedBy: me.id, reason: accept ? undefined : reason.trim() } : j)),
        accounts: newAcc ? [...d.accounts, newAcc] : d.accounts, passwords: newAcc ? { ...d.passwords, [newAcc.email]: 'Demo#2026' } : d.passwords,
      }), { action: accept ? 'join_accept' : 'join_reject', entity: 'join_request', entityId: id, detail: jr.name });
    },
    /** Reject a PENDING account with a reason the person will see when they try to sign in. */
    rejectAccount(userId: ID, reason: string) {
      const me = st.require('accounts.review');
      if (me.id === userId) throw new Error('لا يجوز تغيير حالة حسابك بنفسك');
      const t = must(acc(userId), 'الحساب غير موجود');
      const r = reason.trim();
      if (r.length < 3 || r.length > 300) throw new Error('اكتب سبب الرفض (3 إلى 300 حرفًا)');
      if (t.status !== 'pending') throw new Error('يُرفض الحساب قيد التفعيل فقط');
      st.commit((d) => ({
        ...d, accounts: d.accounts.map((a) => (a.id === userId ? { ...a, status: 'rejected' as const, statusReason: r } : a)),
        invitations: d.invitations.map((i) => (i.acceptedBy === userId && i.status === 'awaiting_review' ? { ...i, status: 'revoked' as const, resolvedBy: me.id, resolvedAt: now() } : i)),
        roleChanges: [...d.roleChanges, { id: newId('rc'), at: now(), by: me.id, target: userId, before: [], after: [], statusBefore: 'pending', statusAfter: 'rejected' }],
      }), { action: 'account_reject', entity: 'account', entityId: userId, detail: r.slice(0, 200) });
    },
    reopenAccount(userId: ID) {
      const me = st.require('accounts.manage');
      if (me.id === userId) throw new Error('لا يجوز تغيير حالة حسابك بنفسك');
      const t = must(acc(userId), 'الحساب غير موجود');
      if (t.status !== 'rejected') throw new Error('الحساب ليس مرفوضًا');
      st.commit((d) => ({
        ...d, accounts: d.accounts.map((a) => (a.id === userId ? { ...a, status: 'pending' as const, statusReason: undefined } : a)),
        roleChanges: [...d.roleChanges, { id: newId('rc'), at: now(), by: me.id, target: userId, before: [], after: [], statusBefore: 'rejected', statusAfter: 'pending' }],
      }), { action: 'account_reopen', entity: 'account', entityId: userId, detail: '' });
    },
    setStatus(userId: ID, status: AccountStatus) {
      const me = st.require('accounts.manage');
      if (status === 'rejected') throw new Error('الرفض يتم عبر إجراء الرفض بسبب مكتوب');
      if (me.id === userId) throw new Error('لا يجوز تغيير حالة حسابك بنفسك');
      const t = must(acc(userId), 'الحساب غير موجود');
      if (isLeadership(t) && !can(me, 'roles.grant_leadership')) throw new Error('الحسابات القيادية لا يغيّر حالتها أمين الإعلام');
      st.commit((d) => ({
        ...d, accounts: d.accounts.map((a) => (a.id === userId ? { ...a, status } : a)),
        roleChanges: [...d.roleChanges, { id: newId('rc'), at: now(), by: me.id, target: userId, before: t.roles, after: t.roles, statusBefore: t.status, statusAfter: status }],
      }), { action: 'status_change', entity: 'account', entityId: userId, detail: `${t.status} → ${status}` });
    },
    setRoles(userId: ID, roles: RoleKey[]) {
      const me = st.requireUser();
      const t = must(acc(userId), 'الحساب غير موجود');
      for (const r of roles) if (!ROLE_KEYS.includes(r)) throw new Error('دور غير معروف');
      const added = roles.filter((r) => !t.roles.includes(r));
      const removed = t.roles.filter((r) => !roles.includes(r));
      for (const r of added) { const g = canGrantRole(me, t, r); if (!g.ok) throw new Error(g.reason); }
      for (const r of removed) {
        if (me.id === t.id) throw new Error('لا يجوز تعديل صلاحيات الحساب الذاتي');
        const need = ['secretary_general', 'secretary_branch'].includes(r) ? 'roles.grant_leadership' : 'roles.grant';
        if (!can(me, need)) throw new Error('غير مصرح بسحب هذا الدور');
      }
      st.commit((d) => ({
        ...d, accounts: d.accounts.map((a) => (a.id === userId ? { ...a, roles } : a)),
        roleChanges: [...d.roleChanges, { id: newId('rc'), at: now(), by: me.id, target: userId, before: t.roles, after: roles, statusBefore: t.status, statusAfter: t.status }],
      }), { action: 'roles_change', entity: 'account', entityId: userId, detail: `${t.roles.join(',')} → ${roles.join(',')}` });
      st.notify([userId], { category: 'system', title: 'تم تحديث أدوارك', body: roles.join('، ') });
    },
    /** Profile edits can never touch roles, status or 2FA flag. */
    updateProfile(patch: { name?: string; skills?: string[] }) {
      const me = st.requireUser();
      st.commit((d) => ({ ...d, accounts: d.accounts.map((a) => (a.id === me.id ? { ...a, name: (patch.name ?? a.name).trim().slice(0, 80) || a.name, skills: (patch.skills ?? a.skills).slice(0, 15) } : a)) }),
        { action: 'profile_update', entity: 'account', entityId: me.id, detail: 'تحديث الملف الشخصي' });
    },
    revokeSession(id: ID) {
      const me = st.requireUser();
      st.commit((d) => ({ ...d, sessions: d.sessions.filter((s) => !(s.id === id && s.userId === me.id)) }), { action: 'session_revoke', entity: 'session', entityId: id, detail: '' });
    },
  };

  /* ───────── invitations & rejected accounts ───────── */
  const setInvite = (id: ID, fn: (i: inviteCore.Invitation) => inviteCore.Invitation) =>
    st.commit((d) => ({ ...d, invitations: d.invitations.map((i) => (i.id === id ? fn(i) : i)) }));
  const inviteRoleCheck = (inviter: Account, roles: RoleKey[]) => {
    // roles are re-validated against the INVITER's current authority (it may have been reduced since the invitation was issued)
    if (!can(inviter, 'accounts.manage') || !can(inviter, 'roles.grant') || inviter.status !== 'active') throw new Error('لم يعد صاحب الدعوة يملك صلاحية منح الأدوار');
    for (const r of roles) {
      if (isLeadershipRole(r)) throw new Error('الأدوار القيادية لا تُمنح بالدعوة');
      const g = canGrantRole(inviter, { id: 'invitee', status: 'active', roles: [] }, r); if (!g.ok) throw new Error(g.reason ?? 'لا يجوز منح هذا الدور');
    }
  };
  const invitationsA = {
    create(input: { email: string; roles: RoleKey[]; orgTitle?: string; days?: number }) {
      const me = st.require('accounts.manage');
      const days = input.days ?? inviteCore.INVITE_DEFAULT_DAYS;
      const err = inviteCore.validateInvite({ ...input, days }, me, st.db.accounts, st.db.invitations, new Date());
      if (err) throw new Error(err);
      const inv: inviteCore.Invitation = {
        id: newId('inv'), email: inviteCore.normaliseEmail(input.email), roles: [...new Set(input.roles)], orgTitle: input.orgTitle?.trim() || undefined,
        invitedBy: me.id, at: now(), expiresAt: new Date(Date.now() + days * 864e5).toISOString(), status: 'pending',
      };
      // an old pending invitation for the same e-mail that has expired is closed, not left dangling
      st.commit((d) => ({ ...d, invitations: [...d.invitations.map((i) => (i.email === inv.email && i.status === 'pending' && new Date(i.expiresAt) <= new Date() ? { ...i, status: 'expired' as const, resolvedAt: now() } : i)), inv] }),
        { action: 'invite_create', entity: 'invitation', entityId: inv.id, detail: `${inv.email} [${inv.roles.join(',')}]` });
      return inv;
    },
    revoke(id: ID) {
      const me = st.require('accounts.manage');
      const i = must(st.db.invitations.find((x) => x.id === id), 'الدعوة غير موجودة');
      if (!inviteCore.isOpen(i, new Date())) throw new Error('الدعوة ليست مفتوحة');
      setInvite(id, (x) => ({ ...x, status: 'revoked', resolvedBy: me.id, resolvedAt: now() }));
      st.commit((d) => d, { action: 'invite_revoke', entity: 'invitation', entityId: id, detail: i.email });
    },
    /** The invitee (no session) signs up through the invitation. The e-mail comes from the invitation, never from the form. Preview has no e-mail confirmation (Stable requires it). */
    accept(id: ID, input: { name: string; password: string }): { status: 'active' | 'awaiting_review' } {
      const i = st.db.invitations.find((x) => x.id === id);
      // one generic answer for unknown / used / revoked / declined, so invitations cannot be probed
      if (!i || inviteCore.effectiveStatus(i, new Date()) !== 'pending') {
        if (i && i.status === 'pending') setInvite(id, (x) => ({ ...x, status: 'expired', resolvedAt: now() }));
        throw new Error(i && inviteCore.effectiveStatus(i, new Date()) === 'expired' ? 'انتهت صلاحية الدعوة' : 'الدعوة غير متاحة');
      }
      const name = input.name.trim();
      if (name.length < 3) throw new Error('اكتب الاسم الكامل');
      if (input.password.length < 8) throw new Error('كلمة المرور 8 أحرف على الأقل');
      const existing = st.db.accounts.find((a) => a.email.toLowerCase() === i.email);
      if (existing && !['pending', 'rejected'].includes(existing.status)) throw new Error('الدعوة غير متاحة');
      const inviter = st.db.accounts.find((a) => a.id === i.invitedBy);
      const inviterStillValid = (() => { if (!inviter) return false; try { inviteRoleCheck(inviter, i.roles); return true; } catch { return false; } })();
      const auto = !inviteCore.needsLeadershipSignoff(i.roles) && inviterStillValid && (!existing || existing.status === 'pending');
      const base: Account = existing ?? { id: newId('u'), name, email: i.email, orgTitle: i.orgTitle || 'عضو', roles: [], status: 'pending', twoFactor: false, skills: [], createdAt: now() };
      const acct: Account = auto ? { ...base, name, orgTitle: i.orgTitle || base.orgTitle, roles: i.roles, status: 'active', statusReason: undefined } : { ...base, name, status: 'pending', statusReason: undefined, roles: [] };
      st.commit((d) => ({
        ...d,
        accounts: existing ? d.accounts.map((a) => (a.id === existing.id ? acct : a)) : [...d.accounts, acct],
        passwords: { ...d.passwords, [acct.email]: input.password },
        invitations: d.invitations.map((x) => (x.id === id ? { ...x, status: auto ? 'accepted' as const : 'awaiting_review' as const, acceptedBy: acct.id, resolvedAt: auto ? now() : undefined } : x)),
        roleChanges: auto ? [...d.roleChanges, { id: newId('rc'), at: now(), by: i.invitedBy, target: acct.id, before: [], after: i.roles, statusBefore: existing?.status ?? 'pending', statusAfter: 'active' }] : d.roleChanges,
      }), { actor: acct.id, action: 'invite_accept', entity: 'invitation', entityId: id, detail: auto ? 'active' : 'awaiting_review' });
      if (!auto) st.notify(st.db.accounts.filter((a) => can(a, 'roles.grant_leadership')).map((a) => a.id), { category: 'system', title: 'دعوة بأدوار موسّعة بانتظار تأكيدك', body: `${name} — ${i.roles.join('، ')}`, link: '/app/admin' });
      return { status: auto ? 'active' : 'awaiting_review' };
    },
    decline(id: ID) {
      const i = st.db.invitations.find((x) => x.id === id);
      if (!i || inviteCore.effectiveStatus(i, new Date()) !== 'pending') throw new Error('الدعوة غير متاحة');
      setInvite(id, (x) => ({ ...x, status: 'declined', resolvedAt: now() }));
      st.commit((d) => d, { actor: 'system', action: 'invite_decline', entity: 'invitation', entityId: id, detail: i.email });
    },
    /** Leadership signs off an invitation that offers more than the base roles. Never the inviter, never the invitee. */
    confirm(id: ID) {
      const me = st.require('roles.grant_leadership');
      const i = must(st.db.invitations.find((x) => x.id === id), 'الدعوة غير موجودة');
      if (i.status !== 'awaiting_review' || !i.acceptedBy) throw new Error('الدعوة ليست بانتظار التأكيد');
      if (me.id === i.invitedBy || me.id === i.acceptedBy) throw new Error('لا يجوز لصاحب الدعوة أو المدعو تأكيدها');
      const inviter = must(acc(i.invitedBy), 'صاحب الدعوة غير موجود');
      inviteRoleCheck(inviter, i.roles);
      const target = must(acc(i.acceptedBy), 'حساب المدعو غير موجود');
      if (!['pending', 'rejected'].includes(target.status)) throw new Error('الحساب ليس بانتظار التفعيل');
      st.commit((d) => ({
        ...d,
        accounts: d.accounts.map((a) => (a.id === target.id ? { ...a, status: 'active' as const, statusReason: undefined, roles: i.roles, orgTitle: i.orgTitle || a.orgTitle } : a)),
        invitations: d.invitations.map((x) => (x.id === id ? { ...x, status: 'accepted' as const, resolvedBy: me.id, resolvedAt: now() } : x)),
        roleChanges: [...d.roleChanges, { id: newId('rc'), at: now(), by: me.id, target: target.id, before: [], after: i.roles, statusBefore: target.status, statusAfter: 'active' }],
      }), { action: 'invite_confirm', entity: 'invitation', entityId: id, detail: i.roles.join(',') });
      st.notify([target.id, i.invitedBy], { category: 'system', title: 'تم تفعيل الحساب المدعو', body: target.name });
    },
  };

  return { auth, invitations: invitationsA };
}
