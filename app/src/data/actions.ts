import type { Attachment } from '@/core/media';
import { validateIntro, type IntroConfig } from '@/core/site';
import { emptyUnitPage, validateUnitPage, type UnitPage } from '@/core/unitPages';
import { unitName } from '@/core/units';
import type {
  Account, ApprovalKind, Decision, ApprovalRequest, ArchiveItem, CalItem, ContentItem, ContentStatus, DecisionKind, Episode, Expense, GearItem, ID,
  KbArticle, KbStatus, Message, MessageKind, Plan, Task, TaskStatus,
} from '@/core/types';
import * as appr from '@/core/approvals';
import * as tsk from '@/core/tasks';
import * as pod from '@/core/podcast';
import * as cal from '@/core/calendar';
import * as gear from '@/core/gear';
import * as arc from '@/core/archive';
import * as cnt from '@/core/content';
import { validateExpense } from '@/core/finance';
import { canGrantRole, can, hasRole, isLeadership, isLeadershipRole, ROLE_KEYS, type RoleKey } from '@/core/roles';
import type { AccountStatus } from '@/core/roles';
import { parseMediaLink } from '@/core/links';
import * as siteCore from '@/core/site';
import * as inviteCore from '@/core/invitations';
import * as legalCore from '@/core/legal';
import * as dsn from '@/core/design';
import * as sup from '@/core/support';
import * as bk from '@/core/backup';
import { buildChecklist, OCCASIONS, occasionDate, type ChecklistTemplateKey } from '@/core/checklists';
import { buildSeed, DEMO_2FA_CODE } from './seed';
import { migrateSnapshot, MIN_SUPPORTED } from './localMigrate';
import { APP_MODE, newId, type Store } from './store';
import { DB_VERSION, type DB } from './db';

declare const __APP_VERSION__: string;

type Lists = {
  plans: Plan; expenses: Expense; content: ContentItem; tasks: Task; decisions: Decision; kb: KbArticle; episodes: Episode;
  calendar: CalItem; messages: Message; gear: GearItem; archive: ArchiveItem;
};

const now = () => new Date().toISOString();
const must = <T,>(v: T | undefined | null, msg: string): T => { if (v == null) throw new Error(msg); return v; };

/** All state-changing operations. Every one re-checks permissions; the UI is never the only gate. */
export function makeActions(st: Store) {
  const upd = <K extends keyof Lists>(key: K, id: ID, fn: (x: Lists[K]) => Lists[K]) => {
    st.commit((d) => ({ ...d, [key]: (d[key] as unknown as Lists[K][]).map((x) => ((x as { id: ID }).id === id ? fn(x) : x)) }) as DB);
  };
  const acc = (id: ID) => st.db.accounts.find((a) => a.id === id);
  const leaders = () => st.db.accounts.filter((a) => isLeadership(a)).map((a) => a.id);
  const approversOf = (r: ApprovalRequest) => st.db.accounts.filter((a) => appr.canDecide(r, a, st.db.accounts).ok).map((a) => a.id);
  const approval = (id: ID) => must(st.db.approvals.find((a) => a.id === id), 'الطلب غير موجود');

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

  /* ───────── approvals ───────── */
  const approvals = {
    request(args: { kind: ApprovalKind; title: string; subject: { type: string; id: ID }; attachments?: string[] }): ApprovalRequest {
      const me = st.requireUser();
      if (!can(me, 'approvals.request') && !can(me, 'finance.request')) throw new Error('غير مصرح برفع طلب اعتماد');
      const dup = st.db.approvals.find((a) => a.subject.type === args.subject.type && a.subject.id === args.subject.id && a.kind === args.kind && ['pending', 'changes_requested'].includes(appr.statusOf(a)));
      if (dup) throw new Error('يوجد طلب اعتماد مفتوح لنفس العنصر');
      const r = appr.createRequest({ ...args, requestedBy: me.id });
      st.commit((d) => ({ ...d, approvals: [...d.approvals, r] }), { action: 'approval_request', entity: 'approval', entityId: r.id, detail: r.title });
      st.notify(approversOf(r), { category: 'approval', priority: 'high', title: 'طلب اعتماد جديد', body: r.title, link: '/app/approvals', requiresAck: false });
      return r;
    },
    decide(id: ID, decision: DecisionKind, comment: string) {
      const me = st.requireUser();
      const r = approval(id);
      const next = appr.decide(r, me, decision, comment, st.db.accounts);
      st.commit((d) => ({ ...d, approvals: d.approvals.map((a) => (a.id === id ? next : a)) }), { action: `approval_${decision}`, entity: 'approval', entityId: id, detail: comment });
      const s = appr.statusOf(next);
      st.notify([r.requestedBy], { category: 'approval', priority: 'high', title: s === 'approved' ? 'تم اعتماد طلبك' : s === 'rejected' ? 'تم رفض طلبك' : s === 'changes_requested' ? 'مطلوب تعديل على طلبك' : 'تقدّم طلبك للمرحلة التالية', body: r.title, link: '/app/approvals' });
      if (s === 'pending') st.notify(approversOf(next), { category: 'approval', title: 'طلب اعتماد بانتظارك', body: r.title, link: '/app/approvals' });
      afterApproval(next);
    },
    resubmit(id: ID, note: string) {
      const me = st.requireUser();
      const next = appr.resubmit(approval(id), me, note);
      st.commit((d) => ({ ...d, approvals: d.approvals.map((a) => (a.id === id ? next : a)) }), { action: 'approval_resubmit', entity: 'approval', entityId: id, detail: note });
      st.notify(approversOf(next), { category: 'approval', title: 'إعادة تقديم طلب اعتماد', body: next.title, link: '/app/approvals' });
    },
    withdraw(id: ID) {
      const me = st.requireUser();
      const next = appr.withdraw(approval(id), me);
      st.commit((d) => ({ ...d, approvals: d.approvals.map((a) => (a.id === id ? next : a)) }), { action: 'approval_withdraw', entity: 'approval', entityId: id, detail: '' });
    },
    comment(id: ID, text: string) {
      const me = st.requireUser();
      if (!text.trim()) throw new Error('اكتب التعليق');
      const r = approval(id);
      const involved = r.requestedBy === me.id || can(me, 'approvals.view_all') || appr.canDecide(r, me, st.db.accounts).ok;
      if (!involved) throw new Error('غير مصرح');
      st.commit((d) => ({ ...d, approvals: d.approvals.map((a) => (a.id === id ? appr.addComment(a, me.id, text.trim().slice(0, 1000)) : a)) }), { action: 'approval_comment', entity: 'approval', entityId: id, detail: '' });
    },
  };
  /** Keeps linked subjects in step when a decision completes a request. */
  function afterApproval(r: ApprovalRequest) {
    const s = appr.statusOf(r);
    if (r.subject.type === 'plan') upd('plans', r.subject.id, (p) => ({ ...p, status: s === 'approved' ? 'approved' : s === 'rejected' ? 'rejected' : 'submitted' }));
    if (r.subject.type === 'expense') upd('expenses', r.subject.id, (e) => ({ ...e, status: s === 'approved' ? 'approved' : s === 'rejected' ? 'rejected' : 'pending', history: [...e.history, { at: now(), by: st.me?.id ?? 'system', text: `الاعتماد: ${appr.STATUS_LABELS[s]}` }] }));
    if (r.subject.type === 'content' && s === 'approved') upd('content', r.subject.id, (c) => (c.status === 'in_review' ? { ...c, status: 'approved', approvalId: r.id } : c));
  }

  /* ───────── plans & decisions ───────── */
  const plans = {
    save(p: Partial<Plan> & { title: string }): Plan {
      const me = st.require('plans.write');
      if (!p.title.trim()) throw new Error('عنوان الخطة مطلوب');
      const existing = p.id ? st.db.plans.find((x) => x.id === p.id) : undefined;
      if (existing && !['draft', 'rejected'].includes(existing.status)) {
        // editing an approved/submitted plan is a material change → needs re-approval
        if (existing.approvalId) {
          const r = approval(existing.approvalId);
          const voided = appr.invalidateForMaterialChange(r, me, 'تعديل على الخطة');
          st.commit((d) => ({ ...d, approvals: d.approvals.map((a) => (a.id === r.id ? voided : a)) }));
        }
      }
      const plan: Plan = {
        id: existing?.id ?? newId('pl'), title: p.title.trim(), period: p.period ?? existing?.period ?? 'monthly', owner: existing?.owner ?? me.id,
        start: p.start ?? existing?.start ?? now(), end: p.end ?? existing?.end ?? now(), objectives: p.objectives ?? existing?.objectives ?? [], resources: p.resources ?? existing?.resources ?? '',
        cost: Math.max(0, Number(p.cost ?? existing?.cost ?? 0) || 0), tasks: existing?.tasks ?? [], deliverables: p.deliverables ?? existing?.deliverables ?? [],
        kpis: p.kpis ?? existing?.kpis ?? [], risks: p.risks ?? existing?.risks ?? [], approvalId: existing?.approvalId, progress: p.progress ?? existing?.progress ?? 0,
        status: existing ? (['approved', 'in_execution', 'submitted'].includes(existing.status) ? 'draft' : existing.status) : 'draft', finalReport: existing?.finalReport, createdAt: existing?.createdAt ?? now(),
      };
      st.commit((d) => ({ ...d, plans: existing ? d.plans.map((x) => (x.id === plan.id ? plan : x)) : [...d.plans, plan] }), { action: existing ? 'plan_update' : 'plan_create', entity: 'plan', entityId: plan.id, detail: plan.title });
      return plan;
    },
    submit(id: ID) {
      st.require('plans.submit');
      const p = must(st.db.plans.find((x) => x.id === id), 'الخطة غير موجودة');
      if (!p.objectives.length) throw new Error('أضف هدفًا واحدًا على الأقل قبل الرفع');
      const existingReq = p.approvalId ? approval(p.approvalId) : null;
      if (existingReq && appr.statusOf(existingReq) === 'changes_requested') { approvals.resubmit(existingReq.id, 'تعديل بعد الملاحظات'); upd('plans', id, (x) => ({ ...x, status: 'submitted' })); return; }
      const r = approvals.request({ kind: 'plan', title: `اعتماد خطة: ${p.title}`, subject: { type: 'plan', id } });
      upd('plans', id, (x) => ({ ...x, status: 'submitted', approvalId: r.id }));
    },
    setProgress(id: ID, progress: number) {
      st.require('plans.write');
      const p = must(st.db.plans.find((x) => x.id === id), 'الخطة غير موجودة');
      if (!['approved', 'in_execution'].includes(p.status)) throw new Error('لا يبدأ تنفيذ الخطة قبل اعتمادها');
      upd('plans', id, (x) => ({ ...x, progress: Math.max(0, Math.min(100, Math.round(progress))), status: 'in_execution' }));
    },
    close(id: ID, report: string) {
      st.require('plans.write');
      if (!report.trim()) throw new Error('التقرير النهائي مطلوب');
      upd('plans', id, (x) => ({ ...x, finalReport: report.trim(), status: 'closed', progress: 100 }));
    },
  };
  const decisions = {
    issue(input: { title: string; body: string; kind: 'decision' | 'directive'; createTask?: { assignee: ID; dueAt: string } }) {
      const me = st.require('decisions.issue');
      if (!input.title.trim() || !input.body.trim()) throw new Error('العنوان والنص مطلوبان');
      let taskId: ID | undefined;
      if (input.createTask) {
        const t = tasks.createInternal(me, { title: `تنفيذ: ${input.title}`, description: input.body, assigneeIds: [input.createTask.assignee], dueAt: input.createTask.dueAt, priority: 'high', link: { type: 'decision', id: 'pending' } });
        taskId = t.id;
      }
      const dec = { id: newId('dc'), title: input.title.trim(), body: input.body.trim(), issuedBy: me.id, issuedAt: now(), kind: input.kind, followUp: { taskId, status: 'open' as const } };
      st.commit((d) => ({ ...d, decisions: [...d.decisions, dec] }), { action: 'decision_issue', entity: 'decision', entityId: dec.id, detail: dec.title });
      const everyone = st.db.accounts.filter((a) => a.status === 'active' && can(a, 'decisions.view')).map((a) => a.id);
      st.notify(everyone, { category: 'decision', priority: 'high', title: input.kind === 'decision' ? 'قرار جديد' : 'توجيه جديد', body: dec.title, link: '/app/decisions', requiresAck: true });
    },
    setFollowUp(id: ID, status: 'open' | 'in_progress' | 'implemented') {
      const me = st.requireUser();
      if (!(can(me, 'decisions.issue') || can(me, 'tasks.review'))) throw new Error('غير مصرح');
      upd('decisions', id, (x) => ({ ...x, followUp: { ...x.followUp, status } }));
    },
    // Intentionally NO edit / delete: decisions are immutable. A correction is a new decision that supersedes the old one.
  };

  function createTaskInternal(me: Account, i: { title: string; description?: string; assigneeIds: ID[]; dueAt: string; priority?: Task['priority']; scope?: Task['scope']; scopeName?: string; requiresApprovalId?: ID; link?: Task['link'] }): Task {
      if (!i.title.trim()) throw new Error('عنوان التكليف مطلوب');
      if (!i.assigneeIds.length) throw new Error('حدد مكلَّفًا واحدًا على الأقل');
      for (const id of i.assigneeIds) { const a = acc(id); if (!a || a.status !== 'active') throw new Error('لا يمكن تكليف حساب غير نشط'); }
      const t: Task = {
        id: newId('tk'), title: i.title.trim(), description: (i.description ?? '').trim(), scope: i.scope ?? (i.assigneeIds.length > 1 ? 'group' : 'individual'), scopeName: i.scopeName,
        assigneeIds: i.assigneeIds, responsibleId: i.assigneeIds[0], createdBy: me.id, priority: i.priority ?? 'normal', dueAt: i.dueAt, status: 'assigned', progress: 0,
        subtasks: [], checklist: [], comments: [], attachments: [], activity: [{ at: now(), by: me.id, text: 'إنشاء وإسناد التكليف' }], requiresApprovalId: i.requiresApprovalId, link: i.link, createdAt: now(),
      };
      st.commit((d) => ({ ...d, tasks: [...d.tasks, t] }), { action: 'task_create', entity: 'task', entityId: t.id, detail: t.title });
      st.notify(t.assigneeIds, { category: 'task', priority: t.priority === 'urgent' ? 'high' : 'normal', title: 'تكليف جديد', body: t.title, link: '/app/tasks', requiresAck: true });
      return t;
    }

  /* ───────── tasks ───────── */
  const tasks = {
    createInternal: createTaskInternal,
    create(i: Parameters<typeof createTaskInternal>[1]) {
      const me = st.require('tasks.create');
      return tasks.createInternal(me, i);
    },
    transition(id: ID, to: TaskStatus, note?: string) {
      const me = st.requireUser();
      const t = must(st.db.tasks.find((x) => x.id === id), 'التكليف غير موجود');
      const next = tsk.transition(t, to, me, { approvals: st.db.approvals, note });
      st.commit((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === id ? next : x)) }), { action: `task_${to}`, entity: 'task', entityId: id, detail: note ?? '' });
      if (to === 'submitted') st.notify([t.createdBy], { category: 'task', title: 'تم تسليم تكليف للمراجعة', body: t.title, link: '/app/tasks' });
      if (to === 'done') st.notify(t.assigneeIds, { category: 'task', title: 'تم اعتماد إنجازك', body: t.title, link: '/app/tasks' });
      if (to === 'changes_requested') st.notify(t.assigneeIds, { category: 'task', priority: 'high', title: 'أُعيد فتح التكليف', body: `${t.title}${note ? ` — ${note}` : ''}`, link: '/app/tasks' });
      if (to === 'acknowledged') st.notify([t.createdBy], { category: 'task', title: 'تم استلام التكليف', body: t.title, link: '/app/tasks' });
    },
    setProgress(id: ID, pct: number) {
      const me = st.requireUser();
      upd('tasks', id, (t) => tsk.setProgress(t, pct, me));
    },
    comment(id: ID, text: string) {
      const me = st.requireUser();
      const t = must(st.db.tasks.find((x) => x.id === id), 'التكليف غير موجود');
      if (!tsk.visibleTasks([t], me).length) throw new Error('غير مصرح');
      if (!text.trim()) throw new Error('اكتب التعليق');
      upd('tasks', id, (x) => ({ ...x, comments: [...x.comments, { id: newId('cm'), by: me.id, text: text.trim().slice(0, 1000), at: now() }] }));
      st.notify([...t.assigneeIds, t.createdBy], { category: 'task', title: 'تعليق جديد', body: t.title, link: '/app/tasks' });
    },
    toggleChecklist(id: ID, itemId: ID) {
      const me = st.requireUser();
      upd('tasks', id, (t) => { if (!tsk.isAssignee(t, me) && t.createdBy !== me.id) throw new Error('غير مصرح'); return { ...t, checklist: t.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)) }; });
    },
    addChecklist(id: ID, text: string) {
      const me = st.requireUser();
      upd('tasks', id, (t) => { if (!tsk.isAssignee(t, me) && t.createdBy !== me.id) throw new Error('غير مصرح'); if (!text.trim()) throw new Error('اكتب البند'); return { ...t, checklist: [...t.checklist, { id: newId('ck'), text: text.trim(), done: false }] }; });
    },
    addSubtask(id: ID, title: string) {
      const me = st.requireUser();
      upd('tasks', id, (t) => { if (!tsk.isAssignee(t, me) && t.createdBy !== me.id) throw new Error('غير مصرح'); if (!title.trim()) throw new Error('اكتب المهمة الفرعية'); return { ...t, subtasks: [...t.subtasks, { id: newId('sb'), title: title.trim().slice(0, 200), done: false }] }; });
    },
    toggleSubtask(id: ID, subId: ID) {
      const me = st.requireUser();
      upd('tasks', id, (t) => { if (!tsk.isAssignee(t, me) && t.createdBy !== me.id) throw new Error('غير مصرح'); return { ...t, subtasks: t.subtasks.map((x) => (x.id === subId ? { ...x, done: !x.done } : x)) }; });
    },
    attach(id: ID, fileName: string) {
      const me = st.requireUser();
      const err = arc.validateUpload({ name: fileName, mime: /\.pdf$/i.test(fileName) ? 'application/pdf' : /\.png$/i.test(fileName) ? 'image/png' : /\.jpe?g$/i.test(fileName) ? 'image/jpeg' : 'application/octet-stream', sizeBytes: 1 });
      if (err) throw new Error(err);
      upd('tasks', id, (t) => { if (!tsk.isAssignee(t, me) && t.createdBy !== me.id) throw new Error('غير مصرح'); return { ...t, attachments: [...t.attachments, fileName] }; });
    },
    requestExtension(id: ID, to: string, reason: string) {
      const me = st.requireUser();
      const t = must(st.db.tasks.find((x) => x.id === id), 'التكليف غير موجود');
      const next = tsk.requestExtension(t, me, to, reason);
      upd('tasks', id, () => next);
      st.notify([t.createdBy], { category: 'task', title: 'طلب تمديد موعد', body: t.title, link: '/app/tasks' });
    },
    decideExtension(id: ID, grant: boolean) {
      const me = st.requireUser();
      const t = must(st.db.tasks.find((x) => x.id === id), 'التكليف غير موجود');
      upd('tasks', id, () => tsk.decideExtension(t, me, grant));
      st.notify(t.assigneeIds, { category: 'task', title: grant ? 'تمت الموافقة على التمديد' : 'تم رفض التمديد', body: t.title, link: '/app/tasks' });
    },
    reassign(id: ID, assigneeIds: ID[], responsibleId: ID) {
      const me = st.requireUser();
      const t = must(st.db.tasks.find((x) => x.id === id), 'التكليف غير موجود');
      for (const a of assigneeIds) if (acc(a)?.status !== 'active') throw new Error('لا يمكن الإسناد لحساب غير نشط');
      upd('tasks', id, () => tsk.reassign(t, me, assigneeIds, responsibleId));
      st.notify(assigneeIds, { category: 'task', title: 'أُسنِد إليك تكليف', body: t.title, link: '/app/tasks', requiresAck: true });
    },
    ackNotification: undefined as never,
  };
  delete (tasks as Partial<typeof tasks>).ackNotification;

  /* ───────── CMS ───────── */
  const content = {
    /** Parses and de-duplicates media links. The normalised source URL is the key (within the item and across other items); page links are references and may repeat. */
    _links(links: string[] | undefined, exceptId?: ID) {
      const media = (links ?? []).filter((l) => l.trim()).map((l) => parseMediaLink(l));
      const bad = media.find((m) => !m.ok);
      if (bad && !bad.ok) throw new Error(`رابط غير صالح: ${bad.error}`);
      const parsed = media.filter((m): m is Extract<typeof m, { ok: true }> => m.ok);
      const seen = new Set(st.db.content.filter((x) => x.id !== exceptId).flatMap((x) => x.media.filter((m) => m.kind !== 'facebook_page').map((m) => m.url)));
      for (const m of parsed) {
        if (m.kind === 'facebook_page') continue;
        if (seen.has(m.url)) throw new Error(`الرابط مكرر ومسجَّل مسبقًا: ${m.url}`);
        seen.add(m.url);
      }
      return parsed;
    },
    create(i: { type: ContentItem['type']; title: string; summary: string; body: string; links?: string[]; category?: ContentItem['category']; tags?: string[]; cover?: string; images?: string[]; files?: Attachment[]; unit?: string; relatedEventIds?: ID[] }): ContentItem {
      const me = st.require('content.write');
      const media = content._links(i.links);
      const meta = { type: i.type, title: i.title, summary: i.summary.trim(), body: i.body.trim(), category: i.category ?? 'general', tags: i.tags ?? [], cover: i.cover || undefined, media, images: i.images ?? [], files: i.files ?? [] };
      const err = cnt.validateContent(meta); if (err) throw new Error(err);
      const c: ContentItem = { id: newId('ct'), ...meta, title: meta.title.trim(), ...(i.unit ? { unit: i.unit } : {}), pinned: false, breaking: false, relatedEventIds: i.relatedEventIds ?? [], status: 'draft', author: me.id, createdAt: now(), updatedAt: now(), demoSample: false, revisions: [{ at: now(), by: me.id, note: 'إنشاء', title: meta.title.trim() }] };
      st.commit((d) => ({ ...d, content: [...d.content, c] }), { action: 'content_create', entity: 'content', entityId: c.id, detail: c.title });
      return c;
    },
    /** `material` is derived from what actually changed unless the caller states it: tags, category and related events never invalidate an approval. */
    edit(id: ID, patch: { title?: string; summary?: string; body?: string; links?: string[]; category?: ContentItem['category']; tags?: string[]; cover?: string; images?: string[]; files?: Attachment[]; relatedEventIds?: ID[] }, material?: boolean) {
      const me = st.requireUser();
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      const media = patch.links ? content._links(patch.links, id) : undefined;
      const next = { title: patch.title ?? c.title, summary: patch.summary ?? c.summary, body: patch.body ?? c.body, category: patch.category ?? c.category, tags: patch.tags ?? c.tags, cover: patch.cover === undefined ? c.cover : patch.cover || undefined, media: media ?? c.media, images: patch.images ?? c.images, files: patch.files ?? c.files ?? [] };
      const err = cnt.validateContent({ type: c.type, ...next }); if (err) throw new Error(err);
      const isMaterial = material ?? cnt.isMaterialChange(c, { title: next.title.trim(), summary: next.summary, body: next.body, cover: next.cover, media: next.media, images: next.images, files: next.files });
      upd('content', id, () => cnt.editContent(c, { title: next.title.trim(), summary: next.summary, body: next.body, category: next.category, tags: next.tags, cover: next.cover, media: next.media, images: next.images, files: next.files, ...(patch.relatedEventIds ? { relatedEventIds: patch.relatedEventIds } : {}) }, me, isMaterial));
      st.commit((d) => d, { action: 'content_edit', entity: 'content', entityId: id, detail: c.title });
    },
    /** Pin / breaking: publishing authority only (content.publish). */
    setFlags(id: ID, flags: { pinned?: boolean; breaking?: boolean }) {
      const me = st.requireUser();
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      upd('content', id, () => cnt.setFlags(c, flags, me, st.db.content));
      st.commit((d) => d, { action: 'content_flags', entity: 'content', entityId: id, detail: `${c.title} · pinned=${flags.pinned ?? c.pinned} breaking=${flags.breaking ?? c.breaking}` });
    },
    move(id: ID, to: ContentStatus, scheduledAt?: string) {
      const me = st.requireUser();
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      upd('content', id, () => cnt.moveContent(c, to, me, st.db.approvals, { scheduledAt }));
      st.commit((d) => d, { action: `content_${to}`, entity: 'content', entityId: id, detail: c.title });
      if (to === 'in_review') st.notify(st.db.accounts.filter((a) => can(a, 'content.approve') && a.id !== me.id).map((a) => a.id), { category: 'content', title: 'محتوى بانتظار المراجعة', body: c.title, link: '/app/cms' });
    },
    requestPublish(id: ID) {
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      const r = approvals.request({ kind: 'publish', title: `اعتماد نشر: ${c.title}`, subject: { type: 'content', id } });
      upd('content', id, (x) => ({ ...x, approvalId: r.id, status: x.status === 'draft' ? 'in_review' : x.status }));
    },
  };

  /* ───────── knowledge base ───────── */
  const kb = {
    save(a: Partial<KbArticle> & { title: string; section: KbArticle['section'] }) {
      const me = st.require('kb.manage');
      if (!a.title.trim()) throw new Error('العنوان مطلوب');
      const ex = a.id ? st.db.kb.find((x) => x.id === a.id) : undefined;
      const art: KbArticle = { id: ex?.id ?? newId('kb'), section: a.section, title: a.title.trim(), body: (a.body ?? ex?.body ?? '').trim(), tags: a.tags ?? ex?.tags ?? [], status: 'draft', source: a.source ?? ex?.source ?? null, updatedAt: now(), demoSample: false, role: a.role ?? ex?.role };
      st.commit((d) => ({ ...d, kb: ex ? d.kb.map((x) => (x.id === art.id ? art : x)) : [...d.kb, art] }), { action: 'kb_save', entity: 'kb', entityId: art.id, detail: `${me.id}:${art.title}` });
    },
    /** draft → in_review (kb.manage) → approved (kb.review, internal) → published (kb.publish, public). Never skips a step. */
    move(id: ID, to: KbStatus) {
      const me = st.requireUser();
      const a = must(st.db.kb.find((x) => x.id === id), 'المقال غير موجود');
      const order: KbStatus[] = ['draft', 'in_review', 'approved', 'published'];
      const from = order.indexOf(a.status); const target = order.indexOf(to);
      if (target !== from + 1 && !(target < from)) throw new Error('لا يمكن تخطي مرحلة المراجعة');
      const need = to === 'published' ? 'kb.publish' : to === 'approved' ? 'kb.review' : 'kb.manage';
      if (!can(me, need)) throw new Error('غير مصرح بهذه المرحلة');
      if (to === 'published' && a.demoSample) throw new Error('المحتوى التجريبي لا يُنشر للعموم');
      upd('kb', id, (x) => ({ ...x, status: to, reviewedBy: me.id, updatedAt: now() }));
      st.commit((d) => d, { action: `kb_${to}`, entity: 'kb', entityId: id, detail: a.title });
    },
  };

  /* ───────── podcast ───────── */
  const podcast = {
    create(i: { title: string; topic: string; secretariat: string }): Episode {
      const me = st.require('podcast.manage');
      if (!i.title.trim()) throw new Error('عنوان الحلقة مطلوب');
      const n = Math.max(0, ...st.db.episodes.map((e) => e.number)) + 1;
      const ep: Episode = { id: newId('ep'), number: n, title: i.title.trim(), topic: i.topic.trim(), secretariat: i.secretariat.trim(), stages: pod.newStages(), approvalIds: {}, shorts: [], archived: false, demoSample: false, createdAt: now() };
      st.commit((d) => ({ ...d, episodes: [...d.episodes, ep] }), { action: 'episode_create', entity: 'episode', entityId: ep.id, detail: `${ep.title} (${me.id})` });
      return ep;
    },
    setStage(id: ID, index: number, patch: { ownerId?: ID; dueAt?: string; cost?: number; note?: string }) {
      st.require('podcast.manage');
      if (patch.cost != null && (!Number.isFinite(patch.cost) || patch.cost < 0)) throw new Error('التكلفة غير صحيحة');
      if (patch.ownerId && acc(patch.ownerId)?.status !== 'active') throw new Error('المسؤول غير نشط');
      upd('episodes', id, (e) => ({ ...e, stages: e.stages.map((s) => (s.index === index ? { ...s, ...patch } : s)) }));
    },
    complete(id: ID, index: number) {
      const me = st.requireUser();
      const e = must(st.db.episodes.find((x) => x.id === id), 'الحلقة غير موجودة');
      const next = pod.completeStage(e, index, me, st.db.approvals);
      upd('episodes', id, () => next);
      st.commit((d) => d, { action: 'episode_stage_done', entity: 'episode', entityId: id, detail: `${index}: ${pod.PODCAST_STAGES[index - 1].name}` });
      const nxt = pod.PODCAST_STAGES[index];
      if (nxt) { const owner = next.stages[index]?.ownerId; if (owner) st.notify([owner], { category: 'podcast', title: 'حان دور مرحلتك في الحلقة', body: `${e.title} — ${nxt.name}`, link: '/app/podcast' }); }
    },
    requestApproval(id: ID, which: 'plan' | 'publish') {
      const e = must(st.db.episodes.find((x) => x.id === id), 'الحلقة غير موجودة');
      const r = approvals.request({ kind: which === 'plan' ? 'episode' : 'publish', title: `${which === 'plan' ? 'اعتماد حلقة' : 'اعتماد نشر حلقة'}: ${e.title}`, subject: { type: 'episode', id } });
      upd('episodes', id, (x) => ({ ...x, approvalIds: { ...x.approvalIds, [which]: r.id } }));
    },
    setRelease(id: ID, url: string) {
      st.require('podcast.manage');
      const p = parseMediaLink(url);
      if (!p.ok) throw new Error(p.error);
      upd('episodes', id, (e) => ({ ...e, releaseUrl: p }));
    },
    addShort(id: ID, url: string) {
      st.require('podcast.manage');
      const p = parseMediaLink(url);
      if (!p.ok) throw new Error(p.error);
      upd('episodes', id, (e) => ({ ...e, shorts: [...e.shorts, p] }));
    },
    saveGuest(episodeId: ID, g: { displayName: string; officialTitle: string; secretariat: string; phone: string; topPoints: string[]; consentSigned: boolean }) {
      st.require('podcast.manage');
      if (!g.displayName.trim() || !g.officialTitle.trim()) throw new Error('اسم الضيف وصفته مطلوبان');
      const ex = st.db.guests.find((x) => x.episodeId === episodeId);
      const sheet = { id: ex?.id ?? newId('gs'), episodeId, ...g, signedAt: g.consentSigned ? ex?.signedAt ?? now() : undefined };
      st.commit((d) => ({ ...d, guests: ex ? d.guests.map((x) => (x.id === sheet.id ? sheet : x)) : [...d.guests, sheet] }), { action: 'guest_sheet_save', entity: 'guest', entityId: sheet.id, detail: 'ملف ضيف' });
      upd('episodes', episodeId, (e) => ({ ...e, guestSheetId: sheet.id }));
    },
    finalReport(id: ID, text: string) {
      st.require('podcast.manage');
      if (!text.trim()) throw new Error('اكتب التقرير');
      upd('episodes', id, (e) => ({ ...e, finalReport: text.trim() }));
    },
  };

  /* ───────── calendar ───────── */
  const calendar = {
    create(i: { kind: CalItem['kind']; title: string; startAt: string; endAt: string; place: string; agenda: string[]; attendeeIds: ID[]; isPublic?: boolean; link?: CalItem['link']; unit?: string }): CalItem {
      const me = st.require('calendar.manage');
      if (!i.title.trim()) throw new Error('العنوان مطلوب');
      if (new Date(i.endAt) <= new Date(i.startAt)) throw new Error('وقت النهاية يجب أن يكون بعد البداية');
      const needs = i.kind === 'event' || i.kind === 'meeting';
      const item: CalItem = { id: newId('cal'), ...(i.unit ? { unit: i.unit } : {}), kind: i.kind, title: i.title.trim(), startAt: i.startAt, endAt: i.endAt, place: i.place.trim(), agenda: i.agenda.filter(Boolean), organizer: me.id, requiresApproval: needs, status: 'planned',
        attendees: i.attendeeIds.map((userId) => ({ userId, rsvp: 'invited' as const })), decisions: [], isPublic: !!i.isPublic && i.kind !== 'meeting', reminders: [1440, 60], link: i.link };
      if (i.kind === 'event') item.checklist = buildChecklist('event_coverage', item, newId);
      st.commit((d) => ({ ...d, calendar: [...d.calendar, item] }), { action: 'calendar_create', entity: 'calendar', entityId: item.id, detail: item.title });
      st.notify(i.attendeeIds, { category: item.kind === 'meeting' ? 'meeting' : 'event', title: 'دعوة جديدة', body: item.title, link: '/app/calendar', requiresAck: true });
      return item;
    },
    /** Adds a standard checklist (event coverage, gear pre-check, handover). Replaces nothing: existing items are kept. */
    applyChecklist(id: ID, key: ChecklistTemplateKey) {
      st.require('calendar.manage');
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      const items = buildChecklist(key, c, newId);
      if (c.checklist?.some((i) => i.text === items[0].text)) throw new Error('هذه القائمة مضافة بالفعل');
      upd('calendar', id, (x) => ({ ...x, checklist: [...(x.checklist ?? []), ...items] }));
      st.commit((d) => d, { action: 'checklist_apply', entity: 'calendar', entityId: id, detail: key });
    },
    /** Any invited attendee or organiser may tick items; managers may tick any. */
    toggleChecklist(id: ID, itemId: ID) {
      const me = st.requireUser();
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      const allowed = can(me, 'calendar.manage') || c.organizer === me.id || c.attendees.some((a) => a.userId === me.id);
      if (!allowed) throw new Error('غير مصرح لك بتحديث هذه القائمة');
      if (!c.checklist?.some((i) => i.id === itemId)) throw new Error('البند غير موجود');
      upd('calendar', id, (x) => ({ ...x, checklist: x.checklist!.map((i) => (i.id === itemId ? (i.done ? { ...i, done: false, doneBy: undefined, doneAt: undefined } : { ...i, done: true, doneBy: me.id, doneAt: now() }) : i)) }));
    },
    /** Creates a planned calendar item for a fixed national occasion (a content-planning reminder, never public by default). */
    addOccasion(key: string, year: number) {
      const me = st.require('calendar.manage');
      const o = OCCASIONS.find((x) => x.key === key);
      if (!o) throw new Error('المناسبة غير معروفة');
      const date = occasionDate(o, year);
      if (!date) throw new Error('مناسبة متغيرة التاريخ: أنشئ الموعد يدويًا بالتاريخ الصحيح');
      if (st.db.calendar.some((x) => x.kind === 'deadline' && x.title.startsWith(`مناسبة: ${o.name}`) && x.startAt.slice(0, 10) === date.toISOString().slice(0, 10))) throw new Error('المناسبة مضافة بالفعل');
      const item: CalItem = { id: newId('cal'), kind: 'deadline', title: `مناسبة: ${o.name} — ${o.suggestion}`, startAt: date.toISOString(), endAt: new Date(date.getTime() + 36e5).toISOString(), place: '', agenda: [], organizer: me.id, requiresApproval: false, status: 'planned', attendees: [], decisions: [], isPublic: false, reminders: [10080, 1440] };
      st.commit((d) => ({ ...d, calendar: [...d.calendar, item] }), { action: 'occasion_add', entity: 'calendar', entityId: item.id, detail: o.name });
      return item;
    },
    requestApproval(id: ID) {
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      const r = approvals.request({ kind: c.kind === 'meeting' ? 'meeting' : 'event', title: `اعتماد: ${c.title}`, subject: { type: 'calendar', id } });
      upd('calendar', id, (x) => ({ ...x, approvalId: r.id }));
    },
    confirm(id: ID) {
      st.require('calendar.manage');
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      const ok = cal.canConfirm(c, st.db.approvals);
      if (!ok.ok) throw new Error(ok.reason);
      upd('calendar', id, (x) => ({ ...x, status: 'confirmed' }));
      st.notify(c.attendees.map((a) => a.userId), { category: 'meeting', title: 'تم تأكيد الموعد', body: c.title, link: '/app/calendar' });
    },
    cancel(id: ID) {
      st.require('calendar.manage');
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      upd('calendar', id, (x) => ({ ...x, status: 'cancelled' }));
      st.notify(c.attendees.map((a) => a.userId), { category: 'meeting', priority: 'high', title: 'تم إلغاء الموعد', body: c.title, link: '/app/calendar' });
    },
    rsvp(id: ID, answer: 'confirmed' | 'declined', excuse?: string) {
      const me = st.requireUser();
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      upd('calendar', id, () => cal.rsvp(c, me.id, answer, excuse));
      st.notify([c.organizer], { category: 'meeting', title: answer === 'confirmed' ? 'تأكيد حضور' : 'اعتذار عن الحضور', body: `${me.name} — ${c.title}`, link: '/app/calendar' });
    },
    attendance(id: ID, userId: ID, attended: boolean) {
      const me = st.require('calendar.manage');
      const c = must(st.db.calendar.find((x) => x.id === id), 'العنصر غير موجود');
      upd('calendar', id, () => cal.recordAttendance(c, me, userId, attended));
    },
    minutes(id: ID, text: string) {
      st.require('calendar.manage');
      upd('calendar', id, (x) => ({ ...x, minutes: text.trim(), status: x.status === 'cancelled' ? x.status : 'held' }));
    },
    /** A recorded decision becomes a real task (decision → assignment). */
    addDecision(id: ID, text: string, assignee?: ID, dueAt?: string) {
      const me = st.require('calendar.manage');
      if (!text.trim()) throw new Error('اكتب القرار');
      let taskId: ID | undefined;
      if (assignee && dueAt) taskId = tasks.createInternal(me, { title: text.trim(), assigneeIds: [assignee], dueAt, link: { type: 'calendar', id } }).id;
      upd('calendar', id, (x) => ({ ...x, decisions: [...x.decisions, { id: newId('cd'), text: text.trim(), taskId }] }));
    },
    outcome(id: ID, text: string) {
      st.require('calendar.manage');
      upd('calendar', id, (x) => ({ ...x, outcomeReport: text.trim() }));
    },
  };

  /* ───────── correspondence ───────── */
  const messages = {
    issue(i: { kind: MessageKind; subject: string; body: string; to: ID[]; link?: Message['link'] }): Message {
      const me = st.require('messages.issue');
      if (!i.subject.trim() || !i.body.trim()) throw new Error('الموضوع والنص مطلوبان');
      if (!i.to.length) throw new Error('حدد مستلمًا واحدًا على الأقل');
      if (['directive'].includes(i.kind) && !can(me, 'decisions.issue')) throw new Error('إصدار التوجيهات للقيادات');
      const m: Message = { id: newId('ms'), kind: i.kind, subject: i.subject.trim(), body: i.body.trim(), from: me.id, to: i.to, createdAt: now(), status: 'issued',
        deliveries: i.to.map((userId) => ({ userId, inApp: true })), external: [{ channel: 'email', state: 'not_configured' }, { channel: 'whatsapp', state: 'not_configured' }], link: i.link };
      st.commit((d) => ({ ...d, messages: [...d.messages, m] }), { action: 'message_issue', entity: 'message', entityId: m.id, detail: m.subject });
      st.notify(i.to, { category: 'message', priority: 'high', title: m.subject, body: 'مراسلة رسمية جديدة', link: '/app/messages', requiresAck: true });
      return m;
    },
    ack(id: ID, attendance?: 'confirmed' | 'declined') {
      const me = st.requireUser();
      const m = must(st.db.messages.find((x) => x.id === id), 'المراسلة غير موجودة');
      if (!m.to.includes(me.id)) throw new Error('لست مستلمًا');
      upd('messages', id, (x) => ({ ...x, deliveries: x.deliveries.map((d) => (d.userId === me.id ? { ...d, ackAt: d.ackAt ?? now(), attendance: attendance ?? d.attendance } : d)) }));
      st.notify([m.from], { category: 'message', title: 'تأكيد استلام', body: `${me.name} — ${m.subject}`, link: '/app/messages' });
    },
  };

  /* ───────── notifications ───────── */
  const notifications = {
    read(id: ID) { const me = st.requireUser(); st.commit((d) => ({ ...d, notifications: d.notifications.map((n) => (n.id === id && n.userId === me.id ? { ...n, read: true } : n)) })); },
    readAll() { const me = st.requireUser(); st.commit((d) => ({ ...d, notifications: d.notifications.map((n) => (n.userId === me.id ? { ...n, read: true } : n)) })); },
    ack(id: ID) { const me = st.requireUser(); st.commit((d) => ({ ...d, notifications: d.notifications.map((n) => (n.id === id && n.userId === me.id ? { ...n, read: true, ackAt: now() } : n)) })); },
    /** Deadline / overdue scanner — called when the app opens; idempotent per task and day. */
    scan() {
      const me = st.me; if (!me) return;
      const today = now().slice(0, 10);
      const mine = tsk.visibleTasks(st.db.tasks, me).filter((t) => tsk.isAssignee(t, me));
      const fresh: { title: string; body: string; cat: 'overdue' | 'deadline' }[] = [];
      for (const t of mine) {
        const key = `${t.id}:${today}`;
        if (st.db.notifications.some((n) => n.userId === me.id && n.link === `/app/tasks#${key}`)) continue;
        if (tsk.isOverdue(t)) fresh.push({ title: 'تكليف متأخر', body: t.title, cat: 'overdue' });
        else if (!['done', 'cancelled'].includes(t.status) && new Date(t.dueAt).getTime() - Date.now() < 36e5 * 24) fresh.push({ title: 'اقترب موعد التسليم', body: t.title, cat: 'deadline' });
        else continue;
        st.commit((d) => ({ ...d, notifications: [{ id: newId('ntf'), userId: me.id, category: fresh[fresh.length - 1].cat, priority: 'high', title: fresh[fresh.length - 1].title, body: t.title, link: `/app/tasks#${key}`, at: now(), read: false, requiresAck: false }, ...d.notifications] }));
      }
    },
  };

  /* ───────── finance ───────── */
  const finance = {
    save(i: { id?: ID; title: string; category: string; amount: number; source: string; link?: Expense['link'] }): Expense {
      const me = st.requireUser();
      if (!(can(me, 'finance.request') || can(me, 'finance.manage'))) throw new Error('غير مصرح برفع طلب صرف');
      const err = validateExpense(i); if (err) throw new Error(err);
      const ex = i.id ? st.db.expenses.find((x) => x.id === i.id) : undefined;
      if (ex && ex.requestedBy !== me.id && !can(me, 'finance.manage')) throw new Error('غير مصرح');
      if (ex && !['draft', 'rejected'].includes(ex.status)) throw new Error('لا يُعدَّل طلب قيد الاعتماد أو معتمد');
      const e: Expense = { id: ex?.id ?? newId('ex'), title: i.title.trim(), category: i.category, amount: i.amount, source: i.source.trim(), date: ex?.date ?? now(), requestedBy: ex?.requestedBy ?? me.id, status: 'draft', approvalId: ex?.approvalId, receipts: ex?.receipts ?? [], link: i.link, history: [...(ex?.history ?? []), { at: now(), by: me.id, text: ex ? 'تعديل' : 'إنشاء مسودة' }] };
      st.commit((d) => ({ ...d, expenses: ex ? d.expenses.map((x) => (x.id === e.id ? e : x)) : [...d.expenses, e] }), { action: 'expense_save', entity: 'expense', entityId: e.id, detail: `${e.title}: ${e.amount}` });
      return e;
    },
    submit(id: ID) {
      const e = must(st.db.expenses.find((x) => x.id === id), 'الطلب غير موجود');
      const me = st.requireUser();
      if (e.requestedBy !== me.id) throw new Error('يرفع الطلب صاحبه');
      const r = approvals.request({ kind: 'expense', title: `طلب صرف: ${e.title} (${e.amount})`, subject: { type: 'expense', id } });
      upd('expenses', id, (x) => ({ ...x, status: 'pending', approvalId: r.id, history: [...x.history, { at: now(), by: me.id, text: 'رفع للاعتماد' }] }));
    },
    markPaid(id: ID) {
      const me = st.require('finance.manage');
      const e = must(st.db.expenses.find((x) => x.id === id), 'الطلب غير موجود');
      if (e.status !== 'approved') throw new Error('لا يُصرف إلا بعد الاعتماد الكامل');
      upd('expenses', id, (x) => ({ ...x, status: 'paid', history: [...x.history, { at: now(), by: me.id, text: 'تم الصرف' }] }));
    },
    setBudget(period: string, category: string, planned: number) {
      st.require('finance.manage');
      if (!Number.isFinite(planned) || planned < 0) throw new Error('قيمة غير صحيحة');
      st.commit((d) => ({ ...d, budget: d.budget.some((b) => b.period === period && b.category === category) ? d.budget.map((b) => (b.period === period && b.category === category ? { ...b, planned } : b)) : [...d.budget, { id: newId('b'), period, category, planned }] }),
        { action: 'budget_set', entity: 'budget', entityId: `${period}:${category}`, detail: String(planned) });
    },
  };

  /* ───────── gear ───────── */
  const g = (fn: (it: GearItem, me: Account) => GearItem, id: ID) => { const me = st.requireUser(); upd('gear', id, (x) => fn(x, me)); st.commit((d) => d, { action: 'gear_change', entity: 'gear', entityId: id, detail: '' }); };
  const gearA = {
    add(i: { name: string; category: string; serial: string; location: string }) {
      st.require('gear.manage');
      if (!i.name.trim()) throw new Error('اسم المعدة مطلوب');
      st.commit((d) => ({ ...d, gear: [...d.gear, { id: newId('g'), name: i.name.trim(), category: i.category, serial: i.serial.trim(), condition: 'ready', location: i.location, log: [], reservations: [] }] }), { action: 'gear_add', entity: 'gear', entityId: i.serial, detail: i.name });
    },
    reserve: (id: ID, from: string, to: string, link?: { type: string; id: string }) => g((it, me) => gear.reserve(it, me, from, to, link), id),
    checkout: (id: ID, userId: ID, note?: string) => g((it, me) => gear.checkout(it, me, userId, note), id),
    giveBack: (id: ID, ok: boolean, note?: string) => g((it, me) => gear.giveBack(it, me, ok, note), id),
    fault: (id: ID, note: string) => g((it, me) => gear.reportFault(it, me, note), id),
    maintenance: (id: ID, note: string) => g((it, me) => gear.sendToMaintenance(it, me, note), id),
    repaired: (id: ID, note: string) => g((it, me) => gear.markRepaired(it, me, note), id),
  };

  /* ───────── archive ───────── */
  const archive = {
    add(i: { name: string; mime: string; sizeBytes: number; folder: string; tags: string[]; link?: ArchiveItem['link'] }) {
      const me = st.require('archive.write');
      const err = arc.validateUpload({ name: i.name, mime: i.mime, sizeBytes: i.sizeBytes }); if (err) throw new Error(err);
      const it: ArchiveItem = { id: newId('a'), name: i.name, kind: arc.UPLOAD_POLICY[i.mime].kind, folder: i.folder, tags: i.tags.slice(0, 10), sizeKb: Math.ceil(i.sizeBytes / 1024), mime: i.mime,
        versions: [{ v: 1, at: now(), by: me.id, note: 'إضافة' }], favoriteBy: [], trashed: false, storage: 'demo-metadata', addedBy: me.id, addedAt: now(), link: i.link };
      st.commit((d) => ({ ...d, archive: [...d.archive, it] }), { action: 'archive_add', entity: 'archive', entityId: it.id, detail: it.name });
    },
    favorite(id: ID) { const me = st.require('archive.view'); upd('archive', id, (x) => arc.toggleFavorite(x, me.id)); },
    trash(id: ID) { const me = st.requireUser(); upd('archive', id, (x) => arc.trash(x, me)); st.commit((d) => d, { action: 'archive_trash', entity: 'archive', entityId: id, detail: '' }); },
    restore(id: ID) { const me = st.requireUser(); upd('archive', id, (x) => arc.restore(x, me)); },
    version(id: ID, note: string) { const me = st.requireUser(); upd('archive', id, (x) => arc.addVersion(x, me, note)); },
  };

  /* ───────── training / team ───────── */
  const team = {
    completeTraining(programId: ID) {
      const me = st.require('training.view');
      st.commit((d) => ({ ...d, training: d.training.map((t) => (t.id === programId && !t.completed.includes(me.id) ? { ...t, completed: [...t.completed, me.id] } : t)) }));
    },
    requestSkill(skill: string) {
      const me = st.requireUser();
      if (!skill.trim()) throw new Error('اكتب المهارة');
      st.commit((d) => ({ ...d, skillRequests: [...d.skillRequests, { id: newId('sk'), userId: me.id, skill: skill.trim().slice(0, 80), at: now(), status: 'open' }] }));
    },
    evaluate(taskId: ID, userId: ID, criteria: { name: string; score: number }[]) {
      const me = st.require('tasks.review');
      if (me.id === userId) throw new Error('لا يجوز تقييم نفسك');
      if (criteria.some((c) => !(c.score >= 1 && c.score <= 5))) throw new Error('الدرجة من 1 إلى 5');
      st.commit((d) => ({ ...d, evaluations: [...d.evaluations, { id: newId('ev'), userId, taskId, by: me.id, criteria, at: now() }] }), { action: 'evaluation', entity: 'evaluation', entityId: userId, detail: taskId });
    },
  };

  void isLeadership; void leaders;
  /* ───────── demo centre (Preview ONLY: never available in Stable) ───────── */
  const demo = {
    /** Instant switch between synthetic accounts, bypassing the demo 2FA. Refuses any non-demo account and Stable builds. */
    switchTo(userId: ID) {
      if (APP_MODE !== 'preview') throw new Error('تبديل الحساب متاح في النسخة التجريبية فقط');
      const a = must(acc(userId), 'الحساب غير موجود');
      if (!a.email.endsWith('@demo.invalid')) throw new Error('هذا ليس حسابًا تجريبيًا');
      if (a.status !== 'active') throw new Error('الحساب التجريبي غير نشط');
      st.commit((d) => d, { actor: userId, action: 'demo_switch', entity: 'account', entityId: userId, detail: 'تبديل تجريبي' });
      st.setSession({ userId: a.id, pending2fa: null });
    },
    reset() {
      if (APP_MODE !== 'preview') throw new Error('إعادة الضبط متاحة في النسخة التجريبية فقط');
      st.resetDemo();
    },
  };


  /* ───────── public site management ───────── */
  const siteA = {
    setSection(id: siteCore.HomeSectionId, visible: boolean) {
      const me = st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, sections: cfg.sections.map((x) => (x.id === id ? { ...x, visible } : x)), version: cfg.version + 1, updatedAt: now() } }), { action: 'site_section', entity: 'site', entityId: id, detail: `${visible ? 'إظهار' : 'إخفاء'} ${siteCore.SECTION_LABELS[id]} — ${me.name}` });
    },
    moveSection(id: siteCore.HomeSectionId, dir: -1 | 1) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, sections: siteCore.moveSection(cfg.sections, id, dir), version: cfg.version + 1, updatedAt: now() } }), { action: 'site_section_move', entity: 'site', entityId: id, detail: dir < 0 ? 'أعلى' : 'أسفل' });
    },
    setCounter(key: siteCore.CounterKey, visible: boolean) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, counters: cfg.counters.map((x) => (x.key === key ? { ...x, visible } : x)), version: cfg.version + 1, updatedAt: now() } }), { action: 'site_counter', entity: 'site', entityId: key, detail: `${visible ? 'إظهار' : 'إخفاء'} ${siteCore.COUNTER_LABELS[key]}` });
    },
    setIntro(intro: IntroConfig) {
      st.require('site.manage');
      const next = { scene: intro.scene, title: intro.title.trim(), subtitle: intro.subtitle.trim() };
      const err = validateIntro(next); if (err) throw new Error(err);
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, intro: next, version: cfg.version + 1, updatedAt: now() } }), { action: 'site_intro', entity: 'site', entityId: next.scene, detail: next.title });
    },
    savePage(page: UnitPage) {
      const me = st.require('site.manage');
      if (me.units && !me.units.includes(page.id)) throw new Error('هذه صفحة أمانة أخرى');
      const clean = Object.fromEntries(Object.entries(page).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]).filter(([, v]) => v)) as Partial<UnitPage>;
      const next = { ...emptyUnitPage(page.id), ...clean };
      const err = validateUnitPage(next); if (err) throw new Error(err);
      st.commit((d) => ({ ...d, unitPages: [...d.unitPages.filter((p) => p.id !== next.id), next] }), { action: 'unit_page', entity: 'unit', entityId: next.id, detail: unitName(next.id) });
    },
    setAutoplay(on: boolean) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, autoplay: on, version: cfg.version + 1, updatedAt: now() } }), { action: 'site_autoplay', entity: 'site', entityId: 'autoplay', detail: String(on) });
    },
    /** Create or edit a banner. Any edit of an approved banner drops it back to draft: it must be approved again before the public sees it. */
    saveBanner(i: Partial<siteCore.Banner> & Pick<siteCore.Banner, 'kind' | 'title'> & { mediaUrl?: string }): siteCore.Banner {
      const me = st.require('site.manage');
      const cur = i.id ? st.db.site.banners.find((b) => b.id === i.id) : undefined;
      if (i.id && !cur) throw new Error('البنر غير موجود');
      const draft = { text: '', durationMs: 6000, ...cur, ...i } as siteCore.Banner & { mediaUrl?: string };
      const err = siteCore.validateBanner({ kind: draft.kind, title: draft.title, text: draft.text, image: draft.image, durationMs: draft.durationMs, startAt: draft.startAt, endAt: draft.endAt, mediaUrl: i.mediaUrl ?? draft.media?.url });
      if (err) throw new Error(err);
      const mp = draft.kind === 'video' ? parseMediaLink(i.mediaUrl ?? draft.media?.url ?? '') : undefined;
      const b: siteCore.Banner = {
        id: cur?.id ?? newId('bn'), kind: draft.kind, title: draft.title.trim(), text: draft.text.trim(), image: draft.image, media: mp && mp.ok ? mp : undefined, link: draft.link,
        active: draft.active ?? true, startAt: draft.startAt, endAt: draft.endAt, durationMs: draft.durationMs, transition: draft.transition ?? 'fade', showOn: draft.showOn ?? 'all',
        status: 'draft', revisions: [...(cur?.revisions ?? []), { at: now(), by: me.id, note: cur ? (cur.status === 'approved' ? 'تعديل بنر معتمد — يلزم اعتماد جديد' : 'تعديل') : 'إنشاء' }],
      };
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cur ? cfg.banners.map((x) => (x.id === b.id ? b : x)) : [...cfg.banners, b], version: cfg.version + 1, updatedAt: now() } }), { action: 'banner_save', entity: 'banner', entityId: b.id, detail: b.title });
      return b;
    },
    submitBanner(id: ID) {
      const me = st.require('site.manage');
      const b = must(st.db.site.banners.find((x) => x.id === id), 'البنر غير موجود');
      if (b.status !== 'draft') throw new Error('يُرفع للمراجعة بنر في حالة مسودة فقط');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.map((x) => (x.id === id ? { ...x, status: 'in_review', submittedBy: me.id, revisions: [...x.revisions, { at: now(), by: me.id, note: 'رُفع للاعتماد' }] } : x)) } }), { action: 'banner_submit', entity: 'banner', entityId: id, detail: b.title });
      st.notify(st.db.accounts.filter((a) => can(a, 'content.approve') && a.id !== me.id).map((a) => a.id), { category: 'content', title: 'بنر بانتظار الاعتماد', body: b.title, link: '/app/site' });
    },
    /** Approval is independent: needs content.approve and can never be done by the person who submitted it. */
    approveBanner(id: ID, approve = true, note = '') {
      const me = st.require('content.approve');
      const b = must(st.db.site.banners.find((x) => x.id === id), 'البنر غير موجود');
      if (b.status !== 'in_review') throw new Error('البنر ليس قيد المراجعة');
      if (b.submittedBy === me.id) throw new Error('لا يجوز اعتماد بنر رفعته بنفسك');
      if (!approve && !note.trim()) throw new Error('سبب الإرجاع مطلوب');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.map((x) => (x.id === id ? { ...x, status: approve ? 'approved' : 'draft', approvedBy: approve ? me.id : undefined, revisions: [...x.revisions, { at: now(), by: me.id, note: approve ? 'اعتماد' : `إرجاع: ${note.trim()}` }] } : x)) } }), { action: approve ? 'banner_approve' : 'banner_return', entity: 'banner', entityId: id, detail: b.title });
    },
    setBannerActive(id: ID, active: boolean) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.map((x) => (x.id === id ? { ...x, active } : x)) } }), { action: 'banner_active', entity: 'banner', entityId: id, detail: String(active) });
    },
    moveBanner(id: ID, dir: -1 | 1) {
      st.require('site.manage');
      const cfg = st.db.site; const i = cfg.banners.findIndex((x) => x.id === id); const j = i + dir;
      if (i < 0 || j < 0 || j >= cfg.banners.length) return;
      const banners = [...cfg.banners]; [banners[i], banners[j]] = [banners[j], banners[i]];
      st.commit((d) => ({ ...d, site: { ...cfg, banners } }), { action: 'banner_move', entity: 'banner', entityId: id, detail: dir < 0 ? 'أعلى' : 'أسفل' });
    },
    deleteBanner(id: ID) {
      st.require('site.manage');
      const cfg = st.db.site;
      st.commit((d) => ({ ...d, site: { ...cfg, banners: cfg.banners.filter((x) => x.id !== id) } }), { action: 'banner_delete', entity: 'banner', entityId: id, detail: id });
    },
  };

  /* ───────── legal documents and the consent log ───────── */
  const legalA = {
    /** Create or edit a DRAFT. A material edit of an approved document raises the version, drops the approval and voids earlier consents. */
    save(i: Partial<legalCore.LegalDoc> & Pick<legalCore.LegalDoc, 'kind' | 'title' | 'body'>): legalCore.LegalDoc {
      const me = st.require('legal.manage');
      const cur = i.id ? st.db.legalDocs.find((x) => x.id === i.id) : undefined;
      if (i.id && !cur) throw new Error('الوثيقة غير موجودة');
      if (cur?.demo) throw new Error('الوثيقة التجريبية للعرض فقط ولا تُعدَّل');
      const next = { kind: i.kind, title: i.title.trim(), summary: (i.summary ?? cur?.summary ?? '').trim(), body: i.body.trim() };
      const err = legalCore.validateLegal(next); if (err) throw new Error(err);
      if (!(legalCore.LEGAL_KINDS as readonly string[]).includes(next.kind) || next.kind === 'demo') throw new Error('نوع الوثيقة غير صالح');
      const material = !cur || legalCore.isMaterialLegalEdit(cur, next);
      if (cur && !material) return cur;
      const version = cur ? cur.version + 1 : 1;
      const doc: legalCore.LegalDoc = {
        id: cur?.id ?? newId('lg'), ...next, version, status: 'draft', updatedAt: now(),
        revisions: [...(cur?.revisions ?? []), { at: now(), by: me.id, version, note: cur ? (cur.status === 'approved' ? 'تعديل جوهري لوثيقة معتمدة — إصدار جديد ويلزم اعتماد جديد' : 'تعديل') : 'إنشاء مسودة' }],
      };
      st.commit((d) => ({ ...d, legalDocs: cur ? d.legalDocs.map((x) => (x.id === doc.id ? doc : x)) : [...d.legalDocs, doc] }), { action: 'legal_save', entity: 'legal', entityId: doc.id, detail: `${doc.title} v${doc.version}` });
      return doc;
    },
    submit(id: ID) {
      const me = st.require('legal.manage');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (d.status !== 'draft') throw new Error('يُرفع للمراجعة مسودة فقط');
      st.commit((x) => ({ ...x, legalDocs: x.legalDocs.map((y) => (y.id === id ? { ...y, status: 'in_review', submittedBy: me.id, revisions: [...y.revisions, { at: now(), by: me.id, version: y.version, note: 'رُفعت للاعتماد' }] } : y)) }), { action: 'legal_submit', entity: 'legal', entityId: id, detail: d.title });
    },
    /** Approval belongs to `legal.approve` (no role holds it by default) and never to whoever submitted the text. */
    decide(id: ID, approve: boolean, note = '') {
      const me = st.require('legal.approve');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (d.status !== 'in_review') throw new Error('الوثيقة ليست قيد المراجعة');
      if (d.submittedBy === me.id) throw new Error('لا يجوز اعتماد وثيقة رفعتَها بنفسك');
      if (!approve && !note.trim()) throw new Error('سبب الإرجاع مطلوب');
      st.commit((x) => ({ ...x, legalDocs: x.legalDocs.map((y) => (y.id === id ? { ...y, status: approve ? 'approved' : 'draft', approvedBy: approve ? me.id : undefined, approvedAt: approve ? now() : undefined, revisions: [...y.revisions, { at: now(), by: me.id, version: y.version, note: approve ? 'اعتماد' : `إرجاع: ${note.trim()}` }] } : y)) }), { action: approve ? 'legal_approve' : 'legal_return', entity: 'legal', entityId: id, detail: `${d.title} v${d.version}` });
    },
    retire(id: ID) {
      st.require('legal.approve');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (d.demo) throw new Error('الوثيقة التجريبية للعرض فقط');
      st.commit((x) => ({ ...x, legalDocs: x.legalDocs.map((y) => (y.id === id ? { ...y, status: 'retired' } : y)) }), { action: 'legal_retire', entity: 'legal', entityId: id, detail: d.title });
    },
    /** Records the CURRENT user's own consent for the CURRENT version of an APPROVED document. Append-only. */
    consent(id: ID, kind: 'accepted' | 'withdrawn' = 'accepted') {
      const me = st.require('legal.view');
      const d = must(st.db.legalDocs.find((x) => x.id === id), 'الوثيقة غير موجودة');
      if (!legalCore.canConsentTo(d)) throw new Error('لا تُسجَّل موافقة على وثيقة غير معتمدة');
      const state = legalCore.consentState(st.db.consents, me.id, d);
      if (state === kind || (kind === 'withdrawn' && state === 'none')) throw new Error(kind === 'accepted' ? 'سبق تسجيل موافقتك على هذا الإصدار' : 'لا توجد موافقة لسحبها');
      const c: legalCore.Consent = { id: newId('cs'), userId: me.id, docId: id, version: d.version, kind, at: now() };
      st.commit((x) => ({ ...x, consents: [...x.consents, c] }), { action: kind === 'accepted' ? 'consent_accept' : 'consent_withdraw', entity: 'legal', entityId: id, detail: `${d.title} v${d.version}` });
    },
  };

  /* ───────── visual identity: themes are data; approved revisions are immutable; activation and restore are recorded ───────── */
  /* ───────── help and support tickets (synthetic, local to Preview; nothing is ever sent to a real person) ───────── */
  const supportA = {
    /** Tickets the signed-in user may see: their own (internal notes removed) or, for a handler, all. */
    list(): sup.Ticket[] {
      const me = st.require('support.view');
      return sup.visibleTickets(st.db.tickets, me.id, can(me, 'support.manage'));
    },
    open(i: { kind: sup.TicketKind; priority: sup.TicketPriority; title: string; description: string; area?: string }): sup.Ticket {
      const me = st.require('support.view');
      const err = sup.validateTicketInput({ ...i, area: i.area ?? 'other' }); if (err) throw new Error(err);
      if (i.priority === 'urgent' && !can(me, 'support.manage')) throw new Error('الأولوية العاجلة يحددها فريق الدعم؛ اختر «مرتفعة» وسنعيد التقييم');
      const at = now();
      const t: sup.Ticket = {
        id: newId('tk'), number: sup.nextNumber(st.db.tickets), kind: i.kind, priority: i.priority, status: 'new', title: i.title.trim(), description: i.description.trim(), area: i.area ?? 'other',
        requesterId: me.id, createdAt: at, updatedAt: at, reopenCount: 0, messages: [], log: [{ id: newId('tl'), at, actorId: me.id, action: 'created', to: 'new', reason: 'فتح التذكرة' }],
      };
      st.commit((d) => ({ ...d, tickets: [...d.tickets, t] }), { action: 'ticket_open', entity: 'ticket', entityId: t.id, detail: `${sup.ticketCode(t.number)} · ${sup.TICKET_KIND_LABELS[t.kind]}` });
      st.notify(handlersOf(), { category: 'system', priority: t.priority === 'high' ? 'high' : 'normal', title: 'تذكرة دعم جديدة (تجريبية)', body: `${sup.ticketCode(t.number)} — ${t.title}`, link: '/app/support' });
      return t;
    },
    /** A reply by the requester (own ticket) or by a handler; `internal` notes are a handler-only channel. */
    reply(id: ID, body: string, internal = false) {
      const me = st.require('support.view');
      const t = ownOrHandled(id, me); const handler = can(me, 'support.manage');
      if (internal && !handler) throw new Error('الملاحظات الداخلية لفريق الدعم فقط');
      if (!internal && !sup.isOpen(t.status)) throw new Error('التذكرة منتهية؛ أعد فتحها أولًا لإضافة رد');
      if (t.status === 'closed') throw new Error('التذكرة مغلقة؛ أعد فتحها أولًا');
      const err = sup.validateMessage(body); if (err) throw new Error(err);
      const at = now(); const byRequester = me.id === t.requesterId;
      const msg: sup.TicketMessage = { id: newId('tm'), authorId: me.id, at, body: body.trim(), internal };
      const wakes = byRequester && t.status === 'awaiting_user';
      const log = wakes ? [...t.log, { id: newId('tl'), at, actorId: me.id, action: 'status' as const, from: t.status, to: 'in_progress', reason: 'رد صاحب التذكرة' }] : t.log;
      st.commit((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, messages: [...x.messages, msg], log, status: wakes ? 'in_progress' : x.status, updatedAt: at, firstResponseAt: x.firstResponseAt ?? (handler && !byRequester && !internal ? at : undefined) } : x)) }),
        { action: internal ? 'ticket_note' : 'ticket_reply', entity: 'ticket', entityId: id, detail: sup.ticketCode(t.number) });
      if (!internal) st.notify(byRequester ? handlersOf(t) : [t.requesterId], { category: 'message', title: byRequester ? 'رد جديد على تذكرة دعم (تجريبي)' : 'رد على تذكرتك (تجريبي)', body: sup.ticketCode(t.number), link: '/app/support' });
    },
    /** Handler transition. Every move needs a reason and an allowed edge. */
    setStatus(id: ID, to: sup.TicketStatus, reason: string) {
      const me = st.require('support.manage'); const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
      if (!sup.canTransition(t.status, to)) throw new Error('انتقال غير مسموح بين هاتين الحالتين');
      if (!sup.validReason(reason)) throw new Error('سبب الانتقال مطلوب');
      transition(t, me.id, to, reason.trim());
    },
    /** The requester confirms a resolved ticket is closed (also needs no extra permission beyond owning it). */
    confirm(id: ID) {
      const me = st.require('support.view'); const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
      if (t.requesterId !== me.id) throw new Error('غير مصرح لك بهذا الإجراء');
      if (t.status !== 'resolved') throw new Error('لا يُؤكَّد إلا ما حُلَّ');
      transition(t, me.id, 'closed', 'تأكيد الحل من صاحب التذكرة');
    },
    reopen(id: ID, reason: string) {
      const me = st.require('support.view'); const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
      const handler = can(me, 'support.manage');
      if (t.requesterId !== me.id && !handler) throw new Error('غير مصرح لك بهذا الإجراء');
      if (!sup.validReason(reason)) throw new Error('سبب إعادة الفتح مطلوب');
      if (!sup.canReopen(t, now(), handler)) throw new Error(t.status === 'closed' || t.status === 'resolved' ? 'انتهت مهلة إعادة الفتح؛ افتح تذكرة جديدة وأشر إلى هذه' : 'لا تُعاد فتح إلا تذكرة تم حلها أو أُغلقت');
      const at = now();
      st.commit((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, status: 'reviewing', reopenCount: x.reopenCount + 1, resolvedAt: undefined, closedAt: undefined, rating: undefined, updatedAt: at, log: [...x.log, { id: newId('tl'), at, actorId: me.id, action: 'reopened' as const, from: x.status, to: 'reviewing', reason: reason.trim() }] } : x)) }),
        { action: 'ticket_reopen', entity: 'ticket', entityId: id, detail: sup.ticketCode(t.number) });
      st.notify(handlersOf(t), { category: 'system', priority: 'high', title: 'أُعيد فتح تذكرة (تجريبي)', body: sup.ticketCode(t.number), link: '/app/support' });
    },
    assign(id: ID, assigneeId: ID | null, reason: string) {
      const me = st.require('support.manage'); const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
      if (!sup.validReason(reason)) throw new Error('سبب الإسناد مطلوب');
      if (assigneeId) { const a = st.db.accounts.find((x) => x.id === assigneeId); if (!a || a.status !== 'active' || !can(a, 'support.manage')) throw new Error('المُسنَد إليه يجب أن يكون من فريق الدعم'); }
      if ((t.assigneeId ?? null) === assigneeId) throw new Error('التذكرة مُسنَدة إلى الشخص نفسه');
      if (t.status === 'closed') throw new Error('التذكرة مغلقة');
      const at = now();
      st.commit((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, assigneeId: assigneeId ?? undefined, updatedAt: at, log: [...x.log, { id: newId('tl'), at, actorId: me.id, action: 'assigned' as const, from: x.assigneeId, to: assigneeId ?? undefined, reason: reason.trim() }] } : x)) }),
        { action: 'ticket_assign', entity: 'ticket', entityId: id, detail: sup.ticketCode(t.number) });
      if (assigneeId) st.notify([assigneeId], { category: 'task', title: 'أُسندت إليك تذكرة دعم (تجريبي)', body: sup.ticketCode(t.number), link: '/app/support' });
    },
    /** Reclassify. A requester's own picks are suggestions; the handler's classification is what the reports use. */
    classify(id: ID, patch: { kind?: sup.TicketKind; priority?: sup.TicketPriority; area?: string }, reason: string) {
      const me = st.require('support.manage'); const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
      if (!sup.validReason(reason)) throw new Error('سبب التصنيف مطلوب');
      if (patch.kind !== undefined && !(sup.TICKET_KINDS as readonly string[]).includes(patch.kind)) throw new Error('نوع التذكرة غير صالح');
      if (patch.priority !== undefined && !(sup.TICKET_PRIORITIES as readonly string[]).includes(patch.priority)) throw new Error('الأولوية غير صالحة');
      if (patch.area !== undefined && !(sup.AREAS as readonly string[]).includes(patch.area)) throw new Error('المجال غير صالح');
      if (t.status === 'closed') throw new Error('التذكرة مغلقة');
      const at = now(); const entries: sup.TicketLog[] = [];
      if (patch.kind && patch.kind !== t.kind) entries.push({ id: newId('tl'), at, actorId: me.id, action: 'kind', from: t.kind, to: patch.kind, reason: reason.trim() });
      if (patch.priority && patch.priority !== t.priority) entries.push({ id: newId('tl'), at, actorId: me.id, action: 'priority', from: t.priority, to: patch.priority, reason: reason.trim() });
      if (!entries.length && (!patch.area || patch.area === t.area)) throw new Error('لا يوجد تغيير');
      st.commit((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, ...(patch.kind ? { kind: patch.kind } : {}), ...(patch.priority ? { priority: patch.priority } : {}), ...(patch.area ? { area: patch.area } : {}), updatedAt: at, log: [...x.log, ...entries] } : x)) }),
        { action: 'ticket_classify', entity: 'ticket', entityId: id, detail: sup.ticketCode(t.number) });
    },
    /** Only the requester rates, only once per resolution, only after the ticket is resolved or closed. */
    rate(id: ID, stars: number, comment = '') {
      const me = st.require('support.view'); const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
      if (t.requesterId !== me.id) throw new Error('التقييم لصاحب التذكرة فقط');
      if (!sup.canRate(t)) throw new Error(t.rating ? 'سبق تقييم هذه التذكرة' : 'يُقيَّم الحل بعد حل التذكرة');
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error('التقييم من 1 إلى 5');
      const err = comment.trim() ? sup.validateMessage(comment) : null; if (err) throw new Error(err);
      const at = now();
      st.commit((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === id ? { ...x, rating: { stars, comment: comment.trim(), at }, updatedAt: at, log: [...x.log, { id: newId('tl'), at, actorId: me.id, action: 'rated' as const, to: String(stars), reason: 'تقييم الحل' }] } : x)) }),
        { action: 'ticket_rate', entity: 'ticket', entityId: id, detail: sup.ticketCode(t.number) });
    },
    /** Aggregates only (no requester, no text). */
    report(): sup.SupportReport { st.require('support.report'); return sup.supportReport(st.db.tickets, now()); },
  };
  /** Active handlers; the current user is dropped by `notify`. Prefers the assignee when the ticket has one. */
  const handlersOf = (t?: sup.Ticket): ID[] => (t?.assigneeId ? [t.assigneeId] : st.db.accounts.filter((a) => a.status === 'active' && can(a, 'support.manage')).map((a) => a.id));
  const ownOrHandled = (id: ID, me: Account): sup.Ticket => {
    const t = must(st.db.tickets.find((x) => x.id === id), 'التذكرة غير موجودة');
    if (t.requesterId !== me.id && !can(me, 'support.manage')) throw new Error('غير مصرح لك بهذا الإجراء');
    return t;
  };
  function transition(t: sup.Ticket, actorId: ID, to: sup.TicketStatus, reason: string) {
    const at = now();
    st.commit((d) => ({ ...d, tickets: d.tickets.map((x) => (x.id === t.id ? {
      ...x, status: to, updatedAt: at, resolvedAt: to === 'resolved' ? at : x.resolvedAt, closedAt: to === 'closed' ? at : x.closedAt,
      firstResponseAt: x.firstResponseAt ?? (actorId !== x.requesterId ? at : undefined), log: [...x.log, { id: newId('tl'), at, actorId, action: 'status' as const, from: x.status, to, reason }],
    } : x)) }), { action: 'ticket_status', entity: 'ticket', entityId: t.id, detail: `${sup.ticketCode(t.number)} → ${sup.STATUS_LABELS[to]}` });
    st.notify(actorId === t.requesterId ? handlersOf(t) : [t.requesterId], { category: 'system', title: `تذكرتك: ${sup.STATUS_LABELS[to]} (تجريبي)`, body: sup.ticketCode(t.number), link: '/app/support' });
  }

  /* ───────── backup & restore of the Preview's local (synthetic) data ───────── */
  const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-test';
  const logEntry = (actorId: ID, kind: bk.BackupLogKind, ok: boolean, detail: string, extra: Partial<bk.BackupLogEntry> = {}): bk.BackupLogEntry => ({ id: newId('bkl'), at: now(), actorId, kind, ok, detail, ...extra });
  /** Writes one log line (and the audit line) without touching any other data. */
  const record = (e: bk.BackupLogEntry) => st.commit((d) => ({ ...d, backups: [...d.backups, e] }), { action: `backup_${e.kind}${e.ok ? '' : '_failed'}`, entity: 'backup', entityId: e.backupId ?? e.id, detail: e.detail });
  const header = (e: bk.BackupEnvelope) => ({ id: e.id, createdAt: e.createdAt, createdBy: e.createdBy, note: e.note, dbVersion: e.dbVersion, channel: e.channel, synthetic: e.synthetic, counts: e.counts, checksum: e.checksum });
  const summary = (counts: Record<string, number>) => `${Object.values(counts).reduce((a, b) => a + b, 0)} عنصرًا في ${Object.keys(counts).length} مجموعة`;
  const compatNow = { dbVersion: DB_VERSION, minSupported: MIN_SUPPORTED };
  /** Everything a restore decides before writing: the file must be intact, compatible, and migratable. Pure; never touches the data. */
  function planRestore(env: bk.BackupEnvelope): { ok: true; work: Record<string, unknown>; compat: bk.Compat } | { ok: false; detail: string } {
    const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
    if (problems.length) return { ok: false, detail: problems.join('؛ ') };
    const compat = bk.assessCompat(env, compatNow);
    if (compat === 'newer' || compat === 'too_old') return { ok: false, detail: bk.COMPAT_LABELS[compat] };
    const cur = st.db as unknown as Record<string, unknown>;
    const raw = { ...cur, ...env.work, ...env.governance, version: env.dbVersion };
    const out = migrateSnapshot(raw, buildSeed(new Date(st.db.seededAt)));
    if (!out.ok) return { ok: false, detail: `تعذّر ترحيل النسخة: ${out.detail}` };
    const migrated = out.db as unknown as Record<string, unknown>;
    const work = Object.fromEntries(Object.keys(env.work).map((k) => [k, migrated[k]]));
    const dup = bk.duplicateIds(work); if (dup.length) return { ok: false, detail: `تكرار معرّفات بعد الترحيل في: ${dup.join('، ')}` };
    for (const k of Object.keys(work)) if (bk.countOf(work[k]) !== env.counts[k]) return { ok: false, detail: `اختلف عدد عناصر ${bk.KEY_LABELS[k] ?? k} بعد الترحيل` };
    return { ok: true, work, compat };
  }
  /** The one write path of a restore: safety copy first, one commit, read-back check, automatic rollback if the write failed. */
  function applyRestore(me: Account, env: bk.BackupEnvelope, kind: 'restore' | 'undo_restore', reason: string, source: string) {
    const plan = planRestore(env);
    if (!plan.ok) { record(logEntry(me.id, kind, false, `رُفضت الاستعادة (${source}): ${plan.detail}`, { reason: reason.trim(), backupId: env.id })); throw new Error(`رُفضت الاستعادة: ${plan.detail}. لم تتغير بياناتك`); }
    const before = st.db;
    if (kind === 'restore') {
      try { st.vault.putSafety(bk.buildEnvelope(before, { id: newId('bks'), createdAt: now(), createdBy: me.id, note: 'نسخة أمان تلقائية قبل الاستعادة', channel: APP_MODE, appVersion, synthetic: APP_MODE === 'preview' })); }
      catch (e) { record(logEntry(me.id, kind, false, `لم تُنفَّذ الاستعادة: تعذّر حفظ نسخة الأمان (${(e as Error).message})`, { reason: reason.trim(), backupId: env.id })); throw new Error(`لم تُنفَّذ الاستعادة لأن نسخة الأمان لم تُحفظ: ${(e as Error).message}`, { cause: e }); }
    }
    const e = logEntry(me.id, kind, true, `${kind === 'restore' ? 'استُعيدت' : 'استُعيدت نسخة الأمان'} ${source}: ${summary(env.counts)}`, { reason: reason.trim(), backupId: env.id, checksum: env.checksum });
    st.commit((d) => ({ ...d, ...plan.work, backups: [...d.backups, e] }), { action: `backup_${kind}`, entity: 'backup', entityId: env.id, detail: e.detail });
    if (st.localData.status === 'write_failed') {
      const msg = st.localData.message;
      st.commit(() => before); st.localData = { status: 'ok', message: '' };
      record(logEntry(me.id, kind, false, 'أُلغيت الاستعادة تلقائيًا: تعذّر حفظ البيانات على الجهاز', { reason: reason.trim(), backupId: env.id }));
      throw new Error(`أُلغيت الاستعادة وأُعيدت بياناتك كما كانت: ${msg}`);
    }
    return { restored: Object.keys(plan.work).length };
  }
  const backupA = {
    /** Log and the local copies' metadata (no content). */
    overview() {
      st.require('backup.view');
      return { log: [...st.db.backups].reverse(), copies: st.vault.list().map(header), safety: st.vault.safety() ? header(st.vault.safety()!) : null, damaged: st.vault.damaged };
    },
    create(note = ''): bk.BackupEnvelope['id'] {
      const me = st.require('backup.manage');
      const env = bk.buildEnvelope(st.db, { id: newId('bk'), createdAt: now(), createdBy: me.id, note, channel: APP_MODE, appVersion, synthetic: APP_MODE === 'preview' });
      const bad = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      try {
        if (bad.length) throw new Error(`فشل فحص النسخة بعد إنشائها: ${bad.join('؛ ')}`);
        st.vault.put(env);
      } catch (e) { record(logEntry(me.id, 'create', false, (e as Error).message)); throw e; }
      record(logEntry(me.id, 'create', true, `أُنشئت نسخة محلية: ${summary(env.counts)}`, { backupId: env.id, checksum: env.checksum }));
      return env.id;
    },
    /** The file text for a local copy. Re-checked before it leaves the vault. */
    export(id: ID): { filename: string; text: string } {
      const me = st.require('backup.manage');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      const bad = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      if (bad.length) { record(logEntry(me.id, 'export', false, `رُفض التصدير: ${bad.join('؛ ')}`, { backupId: id })); throw new Error(`النسخة تالفة ولن تُصدَّر: ${bad.join('؛ ')}`); }
      record(logEntry(me.id, 'export', true, `صُدِّرت نسخة إلى ملف: ${summary(env.counts)}`, { backupId: id, checksum: env.checksum }));
      return { filename: `hmos-backup-${env.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.json`, text: JSON.stringify(env) };
    },
    /** Integrity check of a stored copy (checksum, structure, counts, compatibility). Reads no content out. */
    verify(id: ID): { ok: boolean; problems: string[]; compat: bk.Compat | null } {
      const me = st.require('backup.verify');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      const compat = problems.length ? null : bk.assessCompat(env, compatNow);
      if (compat === 'newer' || compat === 'too_old') problems.push(bk.COMPAT_LABELS[compat]);
      const ok = problems.length === 0;
      record(logEntry(me.id, 'verify', ok, ok ? `سليمة (${bk.COMPAT_LABELS[compat!]})` : `غير سليمة: ${problems.join('؛ ')}`, { backupId: id, checksum: env.checksum }));
      return { ok, problems, compat };
    },
    /** Look at a file before anything else: is it intact, compatible, and what would a restore change. Never writes data. */
    inspect(text: string): { ok: boolean; problems: string[]; compat: bk.Compat | null; header?: ReturnType<typeof header>; preview?: bk.RestorePreview; env?: bk.BackupEnvelope } {
      const me = st.require('backup.verify');
      const fail = (problems: string[], detail?: string) => { record(logEntry(me.id, 'inspect', false, `ملف مرفوض: ${detail ?? problems.join('؛ ')}`)); return { ok: false, problems, compat: null }; };
      const parsed = bk.parseEnvelope(text);
      if (!parsed.ok) return fail(parsed.problems);
      const env = parsed.env;
      const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      if (problems.length) return fail(problems);
      const compat = bk.assessCompat(env, compatNow);
      if (compat === 'newer' || compat === 'too_old') return fail([bk.COMPAT_LABELS[compat]]);
      const plan = planRestore(env); if (!plan.ok) return fail([plan.detail]);
      record(logEntry(me.id, 'inspect', true, `ملف سليم (${bk.COMPAT_LABELS[compat]}): ${summary(env.counts)}`, { backupId: env.id, checksum: env.checksum }));
      return { ok: true, problems: [], compat, header: header(env), preview: bk.previewRestore(env, st.db), env };
    },
    /** What restoring a stored copy would change. */
    previewCopy(id: ID) {
      st.require('backup.verify');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      return { problems, compat: problems.length ? null : bk.assessCompat(env, compatNow), preview: problems.length ? null : bk.previewRestore(env, st.db) };
    },
    /** Restore from a stored copy or an imported file. Media head only; a reason is mandatory; the data is never touched when anything fails. */
    restore(source: { localId: ID } | { text: string }, reason: string) {
      const me = st.require('backup.restore');
      if (!bk.validReason(reason)) throw new Error('سبب الاستعادة مطلوب');
      let env: bk.BackupEnvelope;
      if ('localId' in source) env = must(st.vault.get(source.localId), 'النسخة غير موجودة');
      else {
        const parsed = bk.parseEnvelope(source.text);
        if (!parsed.ok) { record(logEntry(me.id, 'restore', false, `رُفضت الاستعادة (ملف): ${parsed.problems.join('؛ ')}`, { reason: reason.trim() })); throw new Error(`رُفضت الاستعادة: ${parsed.problems.join('؛ ')}. لم تتغير بياناتك`); }
        env = parsed.env;
      }
      return applyRestore(me, env, 'restore', reason, 'localId' in source ? 'من نسخة محلية' : 'من ملف');
    },
    /** Put the data back as it was just before the last restore (the automatic safety copy). */
    undoRestore(reason: string) {
      const me = st.require('backup.restore');
      if (!bk.validReason(reason)) throw new Error('سبب التراجع مطلوب');
      const safety = must(st.vault.safety(), 'لا توجد نسخة أمان للتراجع عنها');
      const out = applyRestore(me, safety, 'undo_restore', reason, 'من نسخة الأمان');
      try { st.vault.clearSafety(); } catch { /* the data is already back; the safety copy just stays */ }
      return out;
    },
    remove(id: ID, reason: string) {
      const me = st.require('backup.manage');
      if (!bk.validReason(reason)) throw new Error('سبب الحذف مطلوب');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      st.vault.remove(id);
      record(logEntry(me.id, 'delete', true, `حُذفت نسخة محلية (${summary(env.counts)})`, { reason: reason.trim(), backupId: id, checksum: env.checksum }));
    },
  };

  const designA = {
    /** Create a draft, or edit an existing DRAFT in place. Only structurally valid data is stored (contrast is checked at submission). */
    save(i: { id?: ID; name: string; tokens: dsn.DesignTokens; identity: dsn.Identity; notes?: string }): dsn.DesignTheme {
      const me = st.require('design.manage');
      const cur = i.id ? st.db.designThemes.find((x) => x.id === i.id) : undefined;
      if (i.id && !cur) throw new Error('الهوية غير موجودة');
      if (cur && cur.status !== 'draft') throw new Error('لا يُعدَّل إلا المسودة؛ أنشئ مراجعة جديدة من الهوية المعتمدة');
      const name = i.name.trim();
      if (!name || name.length > 80 || /<|>/.test(name)) throw new Error('اسم الهوية مطلوب (حتى 80 حرفًا وبلا وسوم)');
      const notes = (i.notes ?? '').trim();
      if (notes.length > 500 || /<[a-z!/][^>]*>|javascript:/i.test(notes)) throw new Error('الملاحظات أطول من المسموح أو تحوي وسومًا');
      const bad = dsn.shapeErrors(i.tokens, i.identity); if (bad.length) throw new Error(bad[0]!.message);
      const tokens = dsn.canonical(i.tokens), identity = { ...i.identity };
      const t: dsn.DesignTheme = cur
        ? { ...cur, name, tokens, identity, notes, updatedAt: now(), contributors: [...new Set([...dsn.contributorsOf(cur), me.id])], revisions: [...cur.revisions, { at: now(), by: me.id, note: 'تعديل المسودة' }] }
        : { id: newId('dsn'), name, rev: 1, status: 'draft', tokens, identity, notes, createdBy: me.id, contributors: [me.id], updatedAt: now(), revisions: [{ at: now(), by: me.id, note: 'إنشاء مسودة' }] };
      st.commit((d) => ({ ...d, designThemes: cur ? d.designThemes.map((x) => (x.id === t.id ? t : x)) : [...d.designThemes, t] }), { action: 'design_save', entity: 'design', entityId: t.id, detail: dsn.nameOf(t) });
      return t;
    },
    /** A new draft that starts from any existing revision (the original is never touched, so it stays restorable). */
    fork(id: ID): dsn.DesignTheme {
      const me = st.require('design.manage');
      const p = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (p.status === 'retired') throw new Error('لا يُبنى على هوية مسحوبة');
      const lineageMax = Math.max(...st.db.designThemes.filter((x) => x.name === p.name).map((x) => x.rev));
      const t: dsn.DesignTheme = { id: newId('dsn'), name: p.name, rev: lineageMax + 1, parentId: p.id, status: 'draft', tokens: p.tokens, identity: p.identity, notes: p.notes, createdBy: me.id, contributors: [me.id], updatedAt: now(), revisions: [{ at: now(), by: me.id, note: `مراجعة جديدة مبنية على المراجعة ${p.rev}` }] };
      st.commit((d) => ({ ...d, designThemes: [...d.designThemes, t] }), { action: 'design_fork', entity: 'design', entityId: t.id, detail: dsn.nameOf(t) });
      return t;
    },
    submit(id: ID) {
      const me = st.require('design.manage');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.status !== 'draft') throw new Error('يُرفع للاعتماد مسودة فقط');
      const v = dsn.validateTheme(t.tokens, t.identity); if (v.errors.length) throw new Error(`لا يمكن الرفع: ${v.errors[0]!.message}`);
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, status: 'in_review', submittedBy: me.id, contributors: [...new Set([...dsn.contributorsOf(x), me.id])], updatedAt: now(), revisions: [...x.revisions, { at: now(), by: me.id, note: 'رُفعت للاعتماد' }] } : x)) }), { action: 'design_submit', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
    /** Approval is never by the person who wrote or submitted the theme. */
    decide(id: ID, approve: boolean, note = '') {
      const me = st.require('design.approve');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.status !== 'in_review') throw new Error('الهوية ليست قيد المراجعة');
      if (dsn.contributorsOf(t).includes(me.id)) throw new Error('لا يجوز اعتماد هوية أعددتَها أو عدّلتَها أو رفعتَها بنفسك');
      if (!approve && !note.trim()) throw new Error('سبب الإرجاع مطلوب');
      if (approve) { const v = dsn.validateTheme(t.tokens, t.identity); if (v.errors.length) throw new Error(`لا يمكن الاعتماد: ${v.errors[0]!.message}`); }
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, status: approve ? 'approved' : 'draft', approvedBy: approve ? me.id : undefined, approvedAt: approve ? now() : undefined, updatedAt: now(), revisions: [...x.revisions, { at: now(), by: me.id, note: approve ? 'اعتماد' : `إرجاع: ${note.trim()}` }] } : x)) }), { action: approve ? 'design_approve' : 'design_return', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
    /** Make an APPROVED theme the live one. Nothing but `designState` changes: tasks, content, accounts and settings are untouched. */
    activate(id: ID) {
      const me = st.require('design.approve');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      const block = dsn.activationBlock(t); if (block) throw new Error(block);
      if (st.db.designState.activeId === id) throw new Error('هذه الهوية مفعّلة بالفعل');
      const v = dsn.validateTheme(t.tokens, t.identity); if (v.errors.length) throw new Error(`لا يمكن التفعيل: ${v.errors[0]!.message}`);
      st.commit((d) => ({ ...d, designState: { activeId: id, history: [...d.designState.history, { themeId: id, at: now(), by: me.id, kind: 'activate' }] } }), { action: 'design_activate', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
    /**
     * Go back to the built-in default or to a revision that was live before. Same checks as activation (so it cannot skip an approval); the only
     * unconditional target is the original. The reason is mandatory and is recorded with who and when.
     */
    restore(id: ID, reason: string) {
      const me = st.require('design.approve');
      const why = (reason ?? '').trim();
      if (!why) throw new Error('سبب الاستعادة مطلوب');
      if (why.length > 300 || /<[a-z!/][^>]*>|javascript:/i.test(why)) throw new Error('سبب الاستعادة أطول من المسموح أو يحوي وسومًا');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (!dsn.isUsable(t)) throw new Error('لا تُستعاد إلا هوية معتمدة');
      const block = dsn.activationBlock(t); if (block) throw new Error(block);
      if (id !== dsn.DEFAULT_THEME_ID && !st.db.designState.history.some((h) => h.themeId === id)) throw new Error('لم تكن هذه الهوية مفعّلة سابقًا');
      if (st.db.designState.activeId === id) throw new Error('هذه الهوية مفعّلة بالفعل');
      st.commit((d) => ({ ...d, designState: { activeId: id, history: [...d.designState.history, { themeId: id, at: now(), by: me.id, kind: id === dsn.DEFAULT_THEME_ID ? 'reset' : 'restore', reason: why }] } }), { action: 'design_restore', entity: 'design', entityId: id, detail: `${dsn.nameOf(t)} — ${why}` });
    },
    /**
     * The extra institutional approval for a theme that changes the OFFICIAL identity. It is not implied by `design.approve`, it must come from
     * someone who took no part in the theme and is not its design approver, and it is recorded with actor and time. Restoring the original never needs it.
     */
    approveOfficial(id: ID, note = '') {
      const me = st.require('design.approve_official');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.status !== 'approved') throw new Error('يُطلب الاعتماد المؤسسي بعد الاعتماد الأول فقط');
      const changed = dsn.officialChanges(t.tokens, t.identity);
      if (changed.length === 0) throw new Error('لا تغيير في الهوية الرسمية؛ لا حاجة لاعتماد مؤسسي');
      if (t.officialApprovedBy) throw new Error('سبق الاعتماد المؤسسي');
      if (dsn.contributorsOf(t).includes(me.id) || t.approvedBy === me.id) throw new Error('لا يجوز الاعتماد المؤسسي ممن شارك في الهوية أو اعتمدها');
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, officialApprovedBy: me.id, officialApprovedAt: now(), updatedAt: now(), revisions: [...x.revisions, { at: now(), by: me.id, note: `اعتماد مؤسسي (${changed.map((f) => dsn.OFFICIAL_LABELS[f]).join('، ')})${note.trim() ? `: ${note.trim()}` : ''}` }] } : x)) }), { action: 'design_approve_official', entity: 'design', entityId: id, detail: `${dsn.nameOf(t)} — ${changed.join(', ')}` });
    },
    retire(id: ID) {
      st.require('design.approve');
      const t = must(st.db.designThemes.find((x) => x.id === id), 'الهوية غير موجودة');
      if (t.builtin) throw new Error('الهوية الأصلية لا تُسحب');
      if (st.db.designState.activeId === id) throw new Error('لا تُسحب هوية مفعّلة؛ فعّل غيرها أولًا');
      st.commit((d) => ({ ...d, designThemes: d.designThemes.map((x) => (x.id === id ? { ...x, status: 'retired', updatedAt: now() } : x)) }), { action: 'design_retire', entity: 'design', entityId: id, detail: dsn.nameOf(t) });
    },
  };

  return { auth, demo, legal: legalA, design: designA, support: supportA, backup: backupA, site: siteA, invitations: invitationsA, approvals, plans, decisions, tasks, content, kb, podcast, calendar, messages, notifications, finance, gear: gearA, archive, team };
}
export type Actions = ReturnType<typeof makeActions>;
