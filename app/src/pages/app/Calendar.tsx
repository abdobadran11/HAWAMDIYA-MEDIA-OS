import { useMemo, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import arLocale from '@fullcalendar/core/locales/ar';
import { Download, ExternalLink, Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useActiveUsers, useNames } from '@/app/hooks';
import { Badge, Button, Card, Field, Input, Modal, PageHeader, Select, STATUS_TONE, Textarea } from '@/ui/kit';
import { fmtDateTime, fromInputDateTime, toInputDateTime } from '@/ui/format';
import { googleCalendarUrl, toICS } from '@/core/calendar';
import { download } from '@/core/report';
import { statusOf } from '@/core/approvals';
import type { CalItem, CalKind } from '@/core/types';
import { CHECKLIST_LABELS, checklistProgress, overdueChecklist, PHASE_LABELS, upcomingOccasions, type ChecklistPhase, type ChecklistTemplateKey } from '@/core/checklists';

const KIND: Record<CalKind, string> = { meeting: 'اجتماع', event: 'فعالية', shoot: 'تصوير', episode: 'حلقة بودكاست', deadline: 'موعد نهائي', training: 'تدريب' };
const COLOR: Record<CalKind, string> = { meeting: '#1A2A7A', event: '#D4AF37', shoot: '#C8102E', episode: '#7B3FA0', deadline: '#E0701B', training: '#1D8F6E' };

export default function CalendarPage() {
  const { db, can } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const [view, setView] = useState<'dayGridMonth' | 'timeGridWeek' | 'timeGridDay'>('dayGridMonth');
  const items = useMemo(() => db.calendar.filter((c) => c.status !== 'cancelled'), [db.calendar]);
  const cur = open ? db.calendar.find((c) => c.id === open) : null;
  return (
    <>
      <PageHeader title="التقويم والاجتماعات والفعاليات" subtitle="يومي وأسبوعي وشهري. التصدير بصيغة ICS ورابط إضافة إلى Google Calendar (دون مزامنة مباشرة)."
        actions={<><Button variant="ghost" onClick={() => download('hawamdiya-calendar.ics', 'text/calendar;charset=utf-8', toICS(items))}><Download size={16} /> تصدير ICS</Button>{can('calendar.manage') && <Button onClick={() => setNeu(true)}><Plus size={16} /> موعد جديد</Button>}</>} />
      <div role="group" aria-label="طريقة العرض" className="flex gap-1 mb-3">{([['dayGridMonth', 'شهري'], ['timeGridWeek', 'أسبوعي'], ['timeGridDay', 'يومي']] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)} className={`px-3 py-1.5 rounded-lg text-sm font-bold ${view === k ? 'bg-gold text-navy-900' : 'btn-ghost border border-gold/30'}`}>{l}</button>)}</div>
      <Card>
        <FullCalendar key={view} plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]} locale={arLocale} direction="rtl" initialView={view} height="auto" firstDay={6} buttonIcons={false} buttonText={{ prev: 'السابق', next: 'التالي', today: 'اليوم' }} headerToolbar={{ start: 'title', end: 'prev,today,next' }}
          events={items.map((c) => ({ id: c.id, title: c.title, start: c.startAt, end: c.endAt, color: COLOR[c.kind] }))} eventClick={(i) => setOpen(i.event.id)} />
        <ul className="flex flex-wrap gap-3 text-xs mt-3">{Object.entries(KIND).map(([k, v]) => <li key={k} className="flex items-center gap-1"><span className="inline-block w-3 h-3 rounded" style={{ background: COLOR[k as CalKind] }} />{v}</li>)}</ul>
      </Card>
      {can('calendar.manage') && <Occasions />}
      {cur && <ItemModal item={cur} onClose={() => setOpen(null)} />}
      {neu && <NewItem onClose={() => setNeu(false)} />}
    </>
  );
}

function NewItem({ onClose }: { onClose: () => void }) {
  const { act, run } = useApp(); const users = useActiveUsers(); const name = useNames();
  const [f, setF] = useState({ kind: 'meeting' as CalKind, title: '', start: toInputDateTime(new Date(Date.now() + 2 * 864e5).toISOString()), end: toInputDateTime(new Date(Date.now() + 2 * 864e5 + 36e5).toISOString()), place: '', agenda: '', att: [] as string[], pub: false });
  return (
    <Modal open onClose={onClose} title="موعد جديد" wide>
      <div className="grid md:grid-cols-2 gap-3">
        <Field label="النوع">{(i) => <Select id={i} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as CalKind })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="العنوان">{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
        <Field label="البداية">{(i) => <Input id={i} type="datetime-local" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />}</Field>
        <Field label="النهاية">{(i) => <Input id={i} type="datetime-local" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />}</Field>
        <Field label="المكان">{(i) => <Input id={i} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />}</Field>
        <Field label="جدول الأعمال (سطر لكل بند)">{(i) => <Textarea id={i} rows={3} value={f.agenda} onChange={(e) => setF({ ...f, agenda: e.target.value })} />}</Field>
        <div className="md:col-span-2"><fieldset><legend className="label">المدعوون</legend><div className="grid sm:grid-cols-3 gap-1 max-h-32 overflow-auto">{users.map((u) => <label key={u.id} className="text-sm flex gap-2"><input type="checkbox" checked={f.att.includes(u.id)} onChange={(e) => setF({ ...f, att: e.target.checked ? [...f.att, u.id] : f.att.filter((x) => x !== u.id) })} />{name(u.id)}</label>)}</div></fieldset></div>
        {f.kind !== 'meeting' && <label className="flex gap-2 text-sm md:col-span-2"><input type="checkbox" checked={f.pub} onChange={(e) => setF({ ...f, pub: e.target.checked })} />يظهر في التقويم العام بعد الاعتماد</label>}
      </div>
      <Button className="mt-4" onClick={() => run(() => { act.calendar.create({ kind: f.kind, title: f.title, startAt: fromInputDateTime(f.start), endAt: fromInputDateTime(f.end), place: f.place, agenda: f.agenda.split('\n'), attendeeIds: f.att, isPublic: f.pub }); onClose(); }, 'أُنشئ الموعد وأُرسلت الدعوات داخل التطبيق')}>إنشاء</Button>
    </Modal>
  );
}

function ItemModal({ item: c, onClose }: { item: CalItem; onClose: () => void }) {
  const { me, db, can, act, run } = useApp(); const name = useNames(); const users = useActiveUsers();
  const [min, setMin] = useState(c.minutes ?? ''); const [out, setOut] = useState(c.outcomeReport ?? '');
  const [d, setD] = useState({ text: '', assignee: '', due: toInputDateTime(new Date(Date.now() + 7 * 864e5).toISOString()) });
  const [ex, setEx] = useState('');
  if (!me) return null;
  const mgr = can('calendar.manage'); const mine = c.attendees.find((a) => a.userId === me.id);
  const apr = c.approvalId ? db.approvals.find((a) => a.id === c.approvalId) : undefined;
  return (
    <Modal open onClose={onClose} title={c.title} wide>
      <div className="flex flex-wrap gap-2 mb-2"><Badge>{KIND[c.kind]}</Badge><Badge tone={STATUS_TONE[c.status]}>{{ planned: 'مخطط', confirmed: 'مؤكد', cancelled: 'ملغى', held: 'عُقد' }[c.status]}</Badge>{c.requiresApproval && <Badge tone={apr ? STATUS_TONE[statusOf(apr)] : 'amber'}>{apr ? `اعتماد: ${statusOf(apr)}` : 'يتطلب اعتمادًا'}</Badge>}{c.isPublic && <Badge tone="blue">عام</Badge>}</div>
      <p className="text-sm">{fmtDateTime(c.startAt)} ← {fmtDateTime(c.endAt)} · {c.place || 'المكان غير محدد'} · المنظِّم {name(c.organizer)}</p>
      {c.agenda.length > 0 && <ol className="list-decimal ps-5 text-sm my-2">{c.agenda.map((a, i) => <li key={i}>{a}</li>)}</ol>}
      <div className="flex flex-wrap gap-2 my-3">
        <Button variant="ghost" onClick={() => download(`${c.id}.ics`, 'text/calendar;charset=utf-8', toICS([c]))}><Download size={14} /> ICS</Button>
        <a className="btn btn-ghost" href={googleCalendarUrl(c)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> إضافة إلى Google Calendar</a>
        {mgr && c.requiresApproval && !c.approvalId && <Button variant="ghost" onClick={() => run(() => act.calendar.requestApproval(c.id), 'رُفع طلب الاعتماد')}>طلب اعتماد</Button>}
        {mgr && c.status === 'planned' && <Button onClick={() => run(() => act.calendar.confirm(c.id), 'تم التأكيد')}>تأكيد الموعد</Button>}
        {mgr && c.status !== 'cancelled' && <Button variant="red" onClick={() => { if (window.confirm('إلغاء الموعد؟')) run(() => act.calendar.cancel(c.id), 'أُلغي الموعد'); }}>إلغاء</Button>}
      </div>
      {mine && <div className="glass p-3 mb-3"><h3 className="font-bold text-sm mb-2">دعوتك: {{ invited: 'بانتظار ردك', confirmed: 'تم تأكيد حضورك', declined: 'اعتذرت' }[mine.rsvp]}</h3><div className="flex flex-wrap gap-2"><Button onClick={() => run(() => act.calendar.rsvp(c.id, 'confirmed'), 'تم تأكيد الحضور')}>تأكيد الحضور</Button><Input aria-label="سبب الاعتذار" className="!w-48" placeholder="سبب الاعتذار" value={ex} onChange={(e) => setEx(e.target.value)} /><Button variant="ghost" onClick={() => run(() => act.calendar.rsvp(c.id, 'declined', ex), 'سُجّل الاعتذار')}>اعتذار</Button></div></div>}
      <ChecklistPanel item={c} mgr={mgr} canTick={mgr || c.organizer === me.id || !!mine} />
      <h3 className="font-bold text-sm mb-1">المدعوون والحضور</h3>
      <table className="tbl mb-3"><thead><tr><th>الاسم</th><th>الرد</th><th>الحضور الفعلي</th></tr></thead><tbody>{c.attendees.map((a) => <tr key={a.userId}><td>{name(a.userId)}</td><td>{{ invited: 'لم يرد', confirmed: 'مؤكد', declined: `اعتذر${a.excuse ? ` — ${a.excuse}` : ''}` }[a.rsvp]}</td><td>{mgr ? <input type="checkbox" aria-label={`حضور ${name(a.userId)}`} checked={!!a.attended} onChange={(e) => run(() => act.calendar.attendance(c.id, a.userId, e.target.checked))} /> : a.attended ? 'حضر' : '—'}</td></tr>)}</tbody></table>
      {(mgr || c.minutes) && <><h3 className="font-bold text-sm mb-1">المحضر</h3>{mgr ? <><Textarea aria-label="محضر الاجتماع" rows={3} value={min} onChange={(e) => setMin(e.target.value)} /><Button className="mt-1" variant="ghost" onClick={() => run(() => act.calendar.minutes(c.id, min), 'حُفظ المحضر')}>حفظ المحضر</Button></> : <p className="text-sm">{c.minutes}</p>}</>}
      <h3 className="font-bold text-sm mt-3 mb-1">القرارات</h3>
      <ul className="text-sm mb-2">{c.decisions.map((x) => <li key={x.id}>• {x.text}{x.taskId && <Badge tone="blue">تحوّل إلى تكليف</Badge>}</li>)}{!c.decisions.length && <li className="text-muted">لا قرارات</li>}</ul>
      {mgr && <div className="grid sm:grid-cols-4 gap-2"><div className="sm:col-span-2"><Input aria-label="نص القرار" placeholder="نص القرار" value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} /></div><Select aria-label="المكلَّف" value={d.assignee} onChange={(e) => setD({ ...d, assignee: e.target.value })}><option value="">بدون تكليف</option>{users.map((u) => <option key={u.id} value={u.id}>{name(u.id)}</option>)}</Select><Input aria-label="موعد التكليف" type="datetime-local" value={d.due} onChange={(e) => setD({ ...d, due: e.target.value })} /><Button variant="ghost" onClick={() => run(() => { act.calendar.addDecision(c.id, d.text, d.assignee || undefined, d.assignee ? fromInputDateTime(d.due) : undefined); setD({ ...d, text: '' }); }, 'سُجّل القرار')}>تسجيل القرار</Button></div>}
      {(mgr || c.outcomeReport) && c.kind === 'event' && <><h3 className="font-bold text-sm mt-3 mb-1">تقرير نتائج الفعالية</h3>{mgr ? <><Textarea aria-label="تقرير النتائج" rows={3} value={out} onChange={(e) => setOut(e.target.value)} /><Button className="mt-1" variant="ghost" onClick={() => run(() => act.calendar.outcome(c.id, out), 'حُفظ التقرير')}>حفظ التقرير</Button></> : <p className="text-sm">{c.outcomeReport}</p>}</>}
    </Modal>
  );
}

function ChecklistPanel({ item: c, mgr, canTick }: { item: CalItem; mgr: boolean; canTick: boolean }) {
  const { act, run } = useApp();
  const prog = checklistProgress(c.checklist); const late = overdueChecklist(c.checklist).length;
  const phases: ChecklistPhase[] = ['before', 'during', 'after', 'general'];
  if (!c.checklist?.length && !mgr) return null;
  return (
    <section className="glass p-3 mb-3" aria-label="قوائم المراجعة">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="font-bold text-sm">قوائم المراجعة</h3>
        {prog.total > 0 && <Badge tone={prog.pct === 100 ? 'green' : 'blue'}>{prog.done}/{prog.total} ({prog.pct}%)</Badge>}
        {late > 0 && <Badge tone="red">{late} متأخر</Badge>}
      </div>
      {phases.map((ph) => { const items = (c.checklist ?? []).filter((i) => i.phase === ph); if (!items.length) return null; return (
        <fieldset key={ph} className="mb-2"><legend className="text-xs text-gold/80 mb-1">{PHASE_LABELS[ph]}</legend>
          <ul className="space-y-1">{items.map((i) => (
            <li key={i.id}><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={i.done} disabled={!canTick} onChange={() => run(() => act.calendar.toggleChecklist(c.id, i.id))} className="mt-1" /><span className={i.done ? 'line-through opacity-60' : ''}>{i.text}</span></label></li>
          ))}</ul>
        </fieldset>
      ); })}
      {mgr && <div className="flex flex-wrap gap-2 mt-2">{(Object.keys(CHECKLIST_LABELS) as ChecklistTemplateKey[]).map((k) => <Button key={k} variant="ghost" onClick={() => run(() => act.calendar.applyChecklist(c.id, k), 'أُضيفت القائمة')}>+ {CHECKLIST_LABELS[k]}</Button>)}</div>}
    </section>
  );
}

function Occasions() {
  const { act, run } = useApp();
  const list = useMemo(() => upcomingOccasions(new Date(), 400), []);
  return (
    <Card className="mt-4">
      <h2 className="font-black mb-1">المناسبات الوطنية الثابتة</h2>
      <p className="text-xs text-muted mb-2">تذكير بالتخطيط للمحتوى قبل كل مناسبة. المناسبات الدينية تتغير تواريخها: أضفها يدويًا بتاريخها الصحيح.</p>
      <ul className="grid sm:grid-cols-2 gap-2">{list.map(({ occasion, date }) => (
        <li key={occasion.key + date.getUTCFullYear()} className="glass p-3 text-sm flex items-start justify-between gap-2">
          <span><b>{occasion.name}</b> — {fmtDateTime(date.toISOString()).split('،')[0]}<br /><span className="text-muted text-xs">{occasion.suggestion}</span></span>
          <Button variant="ghost" onClick={() => run(() => act.calendar.addOccasion(occasion.key, date.getUTCFullYear()), 'أُضيفت إلى التقويم')}>إضافة</Button>
        </li>
      ))}</ul>
    </Card>
  );
}
