import type { ApprovalKind, ApprovalRequest, DecisionKind, ID } from '@/core/types';
import * as appr from '@/core/approvals';
import { can } from '@/core/roles';
import { now, type Kit } from './kit';

/** Requests for approval and the decisions on them. Decisions are only ever added. */
export function approvalActions({ st, approval, approversOf, upd }: Kit) {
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

  return approvals;
}

export type ApprovalActions = ReturnType<typeof approvalActions>;
