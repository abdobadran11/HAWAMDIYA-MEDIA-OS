import type { ID, Message, MessageKind } from '@/core/types';
import * as tsk from '@/core/tasks';
import { can } from '@/core/roles';
import { newId } from '../store';
import { must, now, type Kit } from './kit';

/** Internal correspondence and notifications. */
export function officeActions({ st, upd }: Kit) {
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

  return { messages, notifications };
}
