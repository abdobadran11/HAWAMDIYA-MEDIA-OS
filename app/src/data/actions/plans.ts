import type { ID, Plan } from '@/core/types';
import * as appr from '@/core/approvals';
import { can } from '@/core/roles';
import { newId } from '../store';
import { must, now, type Kit } from './kit';
import type { ApprovalActions } from './approvals';
import type { TaskActions } from './tasks';

/** Plans and leadership decisions. */
export function planActions({ st, approval, upd }: Kit, { approvals, tasks }: { approvals: ApprovalActions; tasks: TaskActions }) {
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

  return { plans, decisions };
}
