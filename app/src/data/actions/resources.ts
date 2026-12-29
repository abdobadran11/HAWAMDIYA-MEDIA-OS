import type { Account, ArchiveItem, Expense, GearItem, ID } from '@/core/types';
import * as gear from '@/core/gear';
import * as arc from '@/core/archive';
import { validateExpense } from '@/core/finance';
import { can } from '@/core/roles';
import { newId } from '../store';
import { must, now, type Kit } from './kit';
import type { ApprovalActions } from './approvals';

/** Expenses, equipment, archive and training. */
export function resourceActions({ st, upd }: Kit, { approvals }: { approvals: ApprovalActions }) {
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

  return { finance, gear: gearA, archive, team };
}
