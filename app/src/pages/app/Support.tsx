import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { LifeBuoy, Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, Stat, Tabs, Textarea } from '@/ui/kit';
import {
  AREAS, AREA_LABELS, PRIORITY_LABELS, STATUS_LABELS, TICKET_KINDS, TICKET_KIND_LABELS, TICKET_PRIORITIES, TICKET_STATUSES, TRANSITIONS, canRate, canReopen, filterTickets, isOpen, supportReport,
  ticketCode, visibleTickets, type Ticket, type TicketFilter, type TicketKind, type TicketPriority, type TicketStatus,
} from '@/core/support';
import { fmtDateTime } from '@/ui/format';
import { can as hasPerm } from '@/core/roles';
import type { Account } from '@/core/types';

const TONE: Record<TicketStatus, 'gray' | 'gold' | 'green' | 'red' | 'blue'> = { new: 'gold', reviewing: 'blue', in_progress: 'blue', awaiting_user: 'red', resolved: 'green', closed: 'gray' };

export function HelpTabs({ current }: { current: 'support' | 'help' | 'status' }) {
  const links = [['support', '/app/support', 'تذاكر الدعم'], ['help', '/app/help', 'مركز المساعدة'], ['status', '/app/status', 'حالة النظام']] as const;
  return (
    <nav aria-label="أقسام الدعم" className="flex gap-2 flex-wrap mb-3">
      {links.map(([k, to, label]) => <Link key={k} to={to} aria-current={current === k ? 'page' : undefined} className={`px-4 py-2 rounded-xl text-sm font-bold ${current === k ? 'bg-gold text-navy-900' : 'btn-ghost border border-gold/30'}`}>{label}</Link>)}
    </nav>
  );
}

/** Support tickets: a local synthetic system. Nothing here is sent to a real person; a requester sees only their own tickets, a handler sees all. */
export default function Support() {
  const { db, me, can } = useApp();
  const handler = can('support.manage'), reporter = can('support.report');
  const [tab, setTab] = useState<'tickets' | 'report'>('tickets');
  const [f, setF] = useState<TicketFilter>({ status: 'all', kind: 'all', priority: 'all', assigneeId: 'all', q: '' });
  const [openId, setOpenId] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const visible = useMemo(() => (me ? visibleTickets(db.tickets, me.id, handler) : []), [db.tickets, me, handler]);
  const list = filterTickets(visible, f);
  const cur = visible.find((t) => t.id === openId) ?? null;
  const nameOf = (id?: string) => db.accounts.find((a) => a.id === id)?.name ?? '—';
  if (!me) return null;
  return (
    <>
      <PageHeader title="الدعم الفني" subtitle="افتح تذكرة، تابع حالتها، وقيّم الحل. تُنظَّم التذاكر بحالات واضحة، ولكل انتقال سبب مسجَّل."
        actions={<Button onClick={() => setCreate(true)}><Plus size={16} /> تذكرة جديدة</Button>} />
      <HelpTabs current="support" />
      <DemoNotice>نظام تذاكر تجريبي محلي داخل Preview: التذاكر والإشعارات صناعية ولا تُرسل إلى أي شخص حقيقي. لا تُدرج كلمات مرور أو مفاتيح أو أرقامًا قومية؛ تُرفض عند الحفظ.</DemoNotice>
      {reporter && <Tabs tabs={[{ id: 'tickets', label: handler ? 'كل التذاكر' : 'التذاكر' }, { id: 'report', label: 'تقارير الأداء' }]} value={tab} onChange={setTab} />}
      {tab === 'report' && reporter ? <ReportView /> : (
        <>
          <Card>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <Field label="بحث">{(i) => <Input id={i} value={f.q ?? ''} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="رقم التذكرة أو كلمة" />}</Field>
              <Field label="الحالة">{(i) => <Select id={i} value={f.status ?? 'all'} onChange={(e) => setF({ ...f, status: e.target.value as TicketFilter['status'] })}><option value="all">الكل</option><option value="open">المفتوحة</option>{TICKET_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</Select>}</Field>
              <Field label="النوع">{(i) => <Select id={i} value={f.kind ?? 'all'} onChange={(e) => setF({ ...f, kind: e.target.value as TicketFilter['kind'] })}><option value="all">الكل</option>{TICKET_KINDS.map((k) => <option key={k} value={k}>{TICKET_KIND_LABELS[k]}</option>)}</Select>}</Field>
              <Field label="الأولوية">{(i) => <Select id={i} value={f.priority ?? 'all'} onChange={(e) => setF({ ...f, priority: e.target.value as TicketFilter['priority'] })}><option value="all">الكل</option>{TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}</Select>}</Field>
              {handler && <Field label="المسؤول">{(i) => <Select id={i} value={f.assigneeId ?? 'all'} onChange={(e) => setF({ ...f, assigneeId: e.target.value })}><option value="all">الكل</option><option value="none">بلا مسؤول</option>{db.accounts.filter((a) => handlers(db.accounts).includes(a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>}
            </div>
          </Card>
          <div className="mt-4 grid gap-3" aria-live="polite">
            {list.length === 0 ? <Empty icon={<LifeBuoy />} title="لا تذاكر مطابقة" text={handler ? 'غيّر عوامل التصفية أو افتح تذكرة جديدة.' : 'لم تفتح تذاكر بعد، أو لا شيء يطابق التصفية.'} /> : list.map((t) => (
              <Card key={t.id} as="article">
                <button className="w-full text-start" onClick={() => setOpenId(t.id)}>
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <h2 className="font-black">{ticketCode(t.number)} — {t.title}</h2>
                    <span className="flex gap-1 flex-wrap"><Badge tone={TONE[t.status]}>{STATUS_LABELS[t.status]}</Badge><Badge tone={t.priority === 'urgent' || t.priority === 'high' ? 'red' : 'gray'}>{PRIORITY_LABELS[t.priority]}</Badge></span>
                  </div>
                  <p className="text-xs text-muted mt-1">{TICKET_KIND_LABELS[t.kind]} · {AREA_LABELS[t.area] ?? t.area} · {fmtDateTime(t.updatedAt)}{handler ? ` · صاحبها: ${nameOf(t.requesterId)} · المسؤول: ${nameOf(t.assigneeId)}` : ''}</p>
                </button>
              </Card>
            ))}
          </div>
        </>
      )}
      {create && <NewTicket onClose={() => setCreate(false)} onCreated={(id) => { setCreate(false); setOpenId(id); }} />}
      {cur && <TicketModal t={cur} onClose={() => setOpenId(null)} />}
    </>
  );
}

/** Active people who may handle tickets (they hold `support.manage`). */
const handlers = (accounts: Account[]) => accounts.filter((a) => a.status === 'active' && hasPerm(a, 'support.manage')).map((a) => a.id);

function NewTicket({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { act, run, can } = useApp();
  const [f, setF] = useState({ kind: 'technical' as TicketKind, priority: 'normal' as TicketPriority, area: 'other', title: '', description: '' });
  return (
    <Modal open onClose={onClose} title="تذكرة دعم جديدة" wide>
      <div className="grid gap-3">
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="النوع">{(i) => <Select id={i} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as TicketKind })}>{TICKET_KINDS.map((k) => <option key={k} value={k}>{TICKET_KIND_LABELS[k]}</option>)}</Select>}</Field>
          <Field label="المجال">{(i) => <Select id={i} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>{AREAS.map((a) => <option key={a} value={a}>{AREA_LABELS[a]}</option>)}</Select>}</Field>
          <Field label="الأولوية" hint={can('support.manage') ? undefined : 'العاجلة يحددها فريق الدعم'}>{(i) => <Select id={i} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as TicketPriority })}>{TICKET_PRIORITIES.filter((p) => p !== 'urgent' || can('support.manage')).map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}</Select>}</Field>
        </div>
        <Field label="العنوان">{(i) => <Input id={i} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
        <Field label="الوصف" hint="ماذا حدث؟ ما الصفحة؟ ما المتوقع؟ لا تنسخ كلمات مرور أو مفاتيح.">{(i) => <Textarea id={i} rows={6} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
      </div>
      <div className="mt-4 flex gap-2"><Button onClick={() => run(() => { const t = act.support.open(f); onCreated(t.id); }, 'فُتحت التذكرة')}>إرسال</Button><Button variant="ghost" onClick={onClose}>إلغاء</Button></div>
    </Modal>
  );
}

function TicketModal({ t, onClose }: { t: Ticket; onClose: () => void }) {
  const { db, me, act, run, can } = useApp();
  const handler = can('support.manage'); const mine = t.requesterId === me?.id;
  const [body, setBody] = useState(''); const [internal, setInternal] = useState(false);
  const [to, setTo] = useState<TicketStatus | ''>(''); const [reason, setReason] = useState('');
  const [assignee, setAssignee] = useState(t.assigneeId ?? ''); const [stars, setStars] = useState(5); const [comment, setComment] = useState('');
  const nameOf = (id?: string) => db.accounts.find((a) => a.id === id)?.name ?? '—';
  const team = db.accounts.filter((a) => handlers(db.accounts).includes(a.id));
  const reopenOk = canReopen(t, new Date().toISOString(), handler) && (mine || handler);
  const moves = TRANSITIONS[t.status];
  return (
    <Modal open onClose={onClose} title={`${ticketCode(t.number)} — ${t.title}`} wide>
      <div className="flex gap-1 flex-wrap mb-2"><Badge tone={TONE[t.status]}>{STATUS_LABELS[t.status]}</Badge><Badge>{TICKET_KIND_LABELS[t.kind]}</Badge><Badge tone={t.priority === 'urgent' || t.priority === 'high' ? 'red' : 'gray'}>{PRIORITY_LABELS[t.priority]}</Badge><Badge>{AREA_LABELS[t.area] ?? t.area}</Badge>{t.demo && <Badge tone="gold">تذكرة تجريبية</Badge>}</div>
      <p className="text-xs text-muted">صاحبها: {nameOf(t.requesterId)} · المسؤول: {nameOf(t.assigneeId)} · أُنشئت {fmtDateTime(t.createdAt)}{t.reopenCount ? ` · أُعيد فتحها ${t.reopenCount}` : ''}</p>
      <p className="whitespace-pre-wrap text-sm mt-3">{t.description}</p>

      <h3 className="font-black mt-4 mb-1">المراسلات</h3>
      {t.messages.length === 0 ? <p className="text-sm text-muted">لا ردود بعد.</p> : (
        <ul className="space-y-2">{t.messages.map((m) => (
          <li key={m.id} className={`glass p-2 text-sm ${m.internal ? 'border border-amber-300/40' : ''}`}>
            <div className="text-xs text-muted">{nameOf(m.authorId)} · {fmtDateTime(m.at)}{m.internal && <Badge tone="gold">ملاحظة داخلية — لا يراها صاحب التذكرة</Badge>}</div>
            <p className="whitespace-pre-wrap mt-1">{m.body}</p>
          </li>))}
        </ul>
      )}
      {(isOpen(t.status) || handler) && t.status !== 'closed' && (
        <div className="mt-3 grid gap-2">
          <Field label="ردّ جديد">{(i) => <Textarea id={i} rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />}</Field>
          <div className="flex items-center gap-3 flex-wrap">
            {handler && <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> ملاحظة داخلية (لفريق الدعم فقط)</label>}
            <Button onClick={() => run(() => { act.support.reply(t.id, body, internal); setBody(''); }, internal ? 'أُضيفت الملاحظة' : 'أُرسل الرد')}>إرسال</Button>
          </div>
        </div>
      )}

      {handler && t.status !== 'closed' && (
        <section className="mt-4 glass p-3 grid gap-3" aria-label="إجراءات الدعم">
          <h3 className="font-black">إجراءات فريق الدعم</h3>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="نقل إلى حالة">{(i) => <Select id={i} value={to} onChange={(e) => setTo(e.target.value as TicketStatus)}><option value="">—</option>{moves.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}</Select>}</Field>
            <Field label="المسؤول">{(i) => <Select id={i} value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">بلا مسؤول</option>{team.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>
            <Field label="السبب (مطلوب لكل إجراء)">{(i) => <Input id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button disabled={!to} onClick={() => run(() => { act.support.setStatus(t.id, to as TicketStatus, reason); setTo(''); setReason(''); }, 'تم نقل التذكرة')}>نقل الحالة</Button>
            <Button variant="ghost" onClick={() => run(() => { act.support.assign(t.id, assignee || null, reason); setReason(''); }, 'تم الإسناد')}>إسناد</Button>
            <Select aria-label="الأولوية" value={t.priority} onChange={(e) => run(() => act.support.classify(t.id, { priority: e.target.value as TicketPriority }, reason), 'تم تعديل الأولوية')}>{TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}</Select>
            <Select aria-label="النوع" value={t.kind} onChange={(e) => run(() => act.support.classify(t.id, { kind: e.target.value as TicketKind }, reason), 'تم تعديل النوع')}>{TICKET_KINDS.map((k) => <option key={k} value={k}>{TICKET_KIND_LABELS[k]}</option>)}</Select>
          </div>
          <p className="text-xs text-muted">تغيير الأولوية أو النوع يستعمل السبب المكتوب أعلاه.</p>
        </section>
      )}

      <div className="mt-4 flex gap-2 flex-wrap items-center">
        {mine && t.status === 'resolved' && <Button onClick={() => run(() => act.support.confirm(t.id), 'تم إغلاق التذكرة')}>أؤكد الحل وأغلق التذكرة</Button>}
        {reopenOk && <><Input aria-label="سبب إعادة الفتح" placeholder="سبب إعادة الفتح" value={reason} onChange={(e) => setReason(e.target.value)} className="input max-w-xs" /><Button variant="ghost" onClick={() => run(() => { act.support.reopen(t.id, reason); setReason(''); }, 'أُعيد فتح التذكرة')}>إعادة فتح</Button></>}
      </div>
      {mine && canRate(t) && (
        <section className="mt-3 glass p-3 grid gap-2" aria-label="تقييم الحل">
          <h3 className="font-black">قيّم الحل</h3>
          <div className="flex gap-2 flex-wrap items-end">
            <Field label="التقييم">{(i) => <Select id={i} value={stars} onChange={(e) => setStars(Number(e.target.value))}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} من 5</option>)}</Select>}</Field>
            <Field label="تعليق (اختياري)">{(i) => <Input id={i} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
            <Button onClick={() => run(() => act.support.rate(t.id, stars, comment), 'شكرًا على تقييمك')}>إرسال التقييم</Button>
          </div>
        </section>
      )}
      {t.rating && <p className="text-sm mt-2">تقييم الحل: {t.rating.stars} من 5{t.rating.comment ? ` — ${t.rating.comment}` : ''}</p>}

      <h3 className="font-black mt-4 mb-1">سجل الإجراءات</h3>
      <ol className="space-y-1 text-xs">{t.log.map((l) => <li key={l.id} className="glass p-2">{fmtDateTime(l.at)} · {nameOf(l.actorId)} · {l.action === 'status' || l.action === 'reopened' ? `${STATUS_LABELS[l.from as TicketStatus] ?? l.from ?? ''} ← ${STATUS_LABELS[l.to as TicketStatus] ?? l.to}` : l.action === 'created' ? 'فتح التذكرة' : l.action === 'assigned' ? `إسناد إلى ${nameOf(l.to)}` : l.action === 'priority' ? `الأولوية: ${PRIORITY_LABELS[l.to as TicketPriority] ?? l.to}` : l.action === 'kind' ? `النوع: ${TICKET_KIND_LABELS[l.to as TicketKind] ?? l.to}` : `تقييم ${l.to}`} — <span className="text-muted">السبب: {l.reason}</span></li>)}</ol>
    </Modal>
  );
}

function ReportView() {
  const { db } = useApp();
  const r = supportReport(db.tickets, new Date().toISOString());
  const h = (n: number | null) => (n === null ? '—' : `${n} ساعة`);
  return (
    <section aria-label="تقارير أداء الدعم">
      <DemoNotice>أرقام مجمّعة من تذاكر تجريبية؛ لا تتضمن أسماء أصحاب التذاكر ولا نصوصها.</DemoNotice>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="إجمالي التذاكر" value={r.total} /><Stat label="المفتوحة" value={r.open} /><Stat label="بلا مسؤول" value={r.unassigned} tone={r.unassigned ? 'red' : undefined} /><Stat label="تجاوز زمن أول رد" value={r.firstResponseBreaches} tone={r.firstResponseBreaches ? 'red' : undefined} hint="مقابل هدف حسب الأولوية" />
        <Stat label="متوسط أول رد" value={h(r.avgFirstResponseHours)} /><Stat label="متوسط زمن الحل" value={h(r.avgResolutionHours)} /><Stat label="متوسط التقييم" value={r.avgRating === null ? '—' : `${r.avgRating} / 5`} hint={`${r.ratingCount} تقييم`} /><Stat label="نسبة إعادة الفتح" value={r.reopenRate === null ? '—' : `${r.reopenRate}%`} hint={`${r.reopened} تذكرة`} />
      </div>
      <div className="grid md:grid-cols-3 gap-3 mt-4">
        <Card><h2 className="font-black mb-2">حسب الحالة</h2><ul className="text-sm space-y-1">{TICKET_STATUSES.map((s) => <li key={s} className="flex justify-between"><span>{STATUS_LABELS[s]}</span><b>{r.byStatus[s]}</b></li>)}</ul></Card>
        <Card><h2 className="font-black mb-2">حسب النوع</h2><ul className="text-sm space-y-1">{TICKET_KINDS.map((k) => <li key={k} className="flex justify-between"><span>{TICKET_KIND_LABELS[k]}</span><b>{r.byKind[k]}</b></li>)}</ul></Card>
        <Card><h2 className="font-black mb-2">حسب الأولوية</h2><ul className="text-sm space-y-1">{TICKET_PRIORITIES.map((p) => <li key={p} className="flex justify-between"><span>{PRIORITY_LABELS[p]}</span><b>{r.byPriority[p]}</b></li>)}</ul></Card>
      </div>
    </section>
  );
}
