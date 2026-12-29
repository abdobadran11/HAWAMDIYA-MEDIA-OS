import type { Account, ID, Task, TaskStatus } from '@/core/types';
import * as tsk from '@/core/tasks';
import * as arc from '@/core/archive';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** Assignments and their progress. */
export function taskActions({ st, acc, upd }: Kit) {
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
  };

  return tasks;
}

export type TaskActions = ReturnType<typeof taskActions>;
