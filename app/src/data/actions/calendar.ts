import type { CalItem, ID } from '@/core/types';
import * as cal from '@/core/calendar';
import { can } from '@/core/roles';
import { buildChecklist, OCCASIONS, occasionDate, type ChecklistTemplateKey } from '@/core/checklists';
import { newId } from '../store';
import { must, now, type Kit } from './kit';
import type { ApprovalActions } from './approvals';
import type { TaskActions } from './tasks';

/** Calendar items, occasions and their checklists. */
export function calendarActions({ st, upd }: Kit, { approvals, tasks }: { approvals: ApprovalActions; tasks: TaskActions }) {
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

  return calendar;
}
