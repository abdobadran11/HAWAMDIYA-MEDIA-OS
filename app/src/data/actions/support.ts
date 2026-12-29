import type { Account, ID } from '@/core/types';
import * as sup from '@/core/support';
import { can } from '@/core/roles';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** Help and support tickets: synthetic, local to Preview, never sent to a real person. */
export function supportActions({ st }: Kit) {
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

  return supportA;
}
