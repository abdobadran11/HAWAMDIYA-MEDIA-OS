import type { Account, ApprovalRequest, ID, Task, TaskStatus } from './types';
import { can } from './roles';
import { canExecute } from './approvals';

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  assigned: 'مُسنَدة', acknowledged: 'تم الاستلام', in_progress: 'قيد التنفيذ', submitted: 'مُسلَّمة للمراجعة',
  changes_requested: 'أُعيد فتحها', done: 'معتمدة', cancelled: 'ملغاة',
};
export const PRIORITY_LABELS = { low: 'منخفضة', normal: 'عادية', high: 'عالية', urgent: 'عاجلة' } as const;

const ALLOWED: Record<TaskStatus, TaskStatus[]> = {
  assigned: ['acknowledged', 'cancelled'],
  acknowledged: ['in_progress', 'cancelled'],
  in_progress: ['submitted', 'cancelled'],
  submitted: ['done', 'changes_requested'],
  changes_requested: ['in_progress', 'cancelled'],
  done: ['changes_requested'], // reopen
  cancelled: [],
};

export const isAssignee = (t: Task, u: Account) => t.assigneeIds.includes(u.id) || t.responsibleId === u.id;
export const isReviewer = (t: Task, u: Account) => u.status === 'active' && u.id !== t.responsibleId && !t.assigneeIds.includes(u.id) && (t.createdBy === u.id || can(u, 'tasks.review'));

export function isOverdue(t: Task, now = new Date()): boolean {
  return !['done', 'cancelled'].includes(t.status) && new Date(t.dueAt).getTime() < now.getTime();
}

export function blockedByApproval(t: Task, approvals: ApprovalRequest[]): boolean {
  if (!t.requiresApprovalId) return false;
  return !canExecute(approvals.find((a) => a.id === t.requiresApprovalId));
}

const log = (t: Task, by: ID, text: string, now: Date): Task => ({ ...t, activity: [...t.activity, { at: now.toISOString(), by, text }] });

export function transition(t: Task, to: TaskStatus, actor: Account, ctx: { approvals: ApprovalRequest[]; note?: string; now?: Date }): Task {
  const now = ctx.now ?? new Date();
  if (actor.status !== 'active') throw new Error('الحساب غير نشط');
  if (!ALLOWED[t.status].includes(to)) throw new Error(`انتقال غير مسموح: ${TASK_STATUS_LABELS[t.status]} ← ${TASK_STATUS_LABELS[to]}`);
  const assignee = isAssignee(t, actor);
  const reviewer = isReviewer(t, actor);
  switch (to) {
    case 'acknowledged': case 'in_progress': case 'submitted':
      if (!assignee) throw new Error('هذا الإجراء للمكلَّف فقط');
      break;
    case 'done': case 'changes_requested':
      if (!reviewer) throw new Error('المراجعة لصاحب التكليف أو المراجع المصرح له، وليس للمكلَّف نفسه');
      if (to === 'changes_requested' && !(ctx.note ?? '').trim()) throw new Error('اذكر سبب إعادة الفتح');
      break;
    case 'cancelled':
      if (!(t.createdBy === actor.id || can(actor, 'tasks.assign'))) throw new Error('غير مصرح بإلغاء التكليف');
      break;
    default: break;
  }
  if ((to === 'acknowledged' || to === 'in_progress') && blockedByApproval(t, ctx.approvals)) {
    throw new Error('لا يبدأ التنفيذ قبل اكتمال الاعتماد المطلوب');
  }
  let next: Task = { ...t, status: to };
  if (to === 'submitted') next = { ...next, progress: 100 };
  if (to === 'changes_requested') next = { ...next, progress: Math.min(next.progress, 90) };
  return log(next, actor.id, `${TASK_STATUS_LABELS[t.status]} ← ${TASK_STATUS_LABELS[to]}${ctx.note ? ` — ${ctx.note}` : ''}`, now);
}

export function setProgress(t: Task, pct: number, actor: Account): Task {
  if (!isAssignee(t, actor)) throw new Error('تحديث الإنجاز للمكلَّف فقط');
  if (!['acknowledged', 'in_progress', 'changes_requested'].includes(t.status)) throw new Error('لا يمكن تحديث الإنجاز في هذه الحالة');
  const p = Math.max(0, Math.min(99, Math.round(pct)));
  return { ...t, progress: p };
}

export function requestExtension(t: Task, actor: Account, to: string, reason: string): Task {
  if (!isAssignee(t, actor)) throw new Error('طلب التمديد للمكلَّف فقط');
  if (new Date(to).getTime() <= new Date(t.dueAt).getTime()) throw new Error('الموعد المطلوب يجب أن يكون بعد الموعد الحالي');
  if (!reason.trim()) throw new Error('اذكر سبب التمديد');
  return { ...t, extension: { requestedBy: actor.id, to, reason, status: 'pending' } };
}

export function decideExtension(t: Task, actor: Account, grant: boolean): Task {
  if (!t.extension || t.extension.status !== 'pending') throw new Error('لا يوجد طلب تمديد معلّق');
  if (!isReviewer(t, actor)) throw new Error('غير مصرح');
  return { ...t, dueAt: grant ? t.extension.to : t.dueAt, extension: { ...t.extension, status: grant ? 'granted' : 'denied' } };
}

export function reassign(t: Task, actor: Account, assigneeIds: ID[], responsibleId: ID): Task {
  if (!(t.createdBy === actor.id || can(actor, 'tasks.assign'))) throw new Error('غير مصرح بإعادة الإسناد');
  if (['done', 'cancelled'].includes(t.status)) throw new Error('لا يمكن إعادة إسناد تكليف منتهٍ');
  if (!assigneeIds.length) throw new Error('حدد مكلَّفًا واحدًا على الأقل');
  return { ...t, assigneeIds, responsibleId, status: 'assigned', progress: 0, activity: [...t.activity, { at: new Date().toISOString(), by: actor.id, text: 'إعادة إسناد' }] };
}

/** Which tasks an account may see: own tasks, or everything with tasks.view_all. */
export function visibleTasks(tasks: Task[], u: Account): Task[] {
  if (can(u, 'tasks.view_all')) return tasks;
  if (!can(u, 'tasks.view_own')) return [];
  return tasks.filter((t) => isAssignee(t, u) || t.createdBy === u.id);
}
