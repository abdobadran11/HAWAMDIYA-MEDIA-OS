import { useState } from 'react';
import { Printer, Send } from 'lucide-react';
import { useApp } from '@/app/context';
import { useActiveUsers, useNames } from '@/app/hooks';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea } from '@/ui/kit';
import { fmtDateTime } from '@/ui/format';
import type { Message, MessageKind } from '@/core/types';

const KIND: Record<MessageKind, string> = { meeting_invite: 'دعوة اجتماع', event_invite: 'دعوة فعالية', podcast_invite: 'دعوة بودكاست', assignment: 'تكليف رسمي', directive: 'توجيه', circular: 'تعميم', announcement: 'إعلان داخلي' };

export default function Messages() {
  const { me, db, can, act, run } = useApp(); const name = useNames();
  const [tab, setTab] = useState<'in' | 'out'>('in'); const [open, setOpen] = useState<string | null>(null); const [neu, setNeu] = useState(false);
  if (!me) return null;
  const inbox = db.messages.filter((m) => m.to.includes(me.id)); const outbox = db.messages.filter((m) => m.from === me.id);
  const list = [...(tab === 'in' ? inbox : outbox)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const cur = open ? db.messages.find((m) => m.id === open) : null;
  return (
    <>
      <PageHeader title="مركز المراسلات الرسمية" subtitle="التسليم داخل التطبيق فقط. البريد الإلكتروني وواتساب غير موصولين، ولن تظهر حالة «تم الإرسال» لهما."
        actions={can('messages.issue') && <Button onClick={() => setNeu(true)}><Send size={16} /> مراسلة جديدة</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'in', label: 'الوارد', count: inbox.length }, { id: 'out', label: 'الصادر', count: outbox.length }]} />
      {!list.length ? <Card><Empty title="لا توجد مراسلات" /></Card> : <ul className="space-y-2">{list.map((m) => {
        const mine = m.deliveries.find((d) => d.userId === me.id);
        return <li key={m.id}><button className="glass p-3 w-full text-start hover:shadow-glow transition" onClick={() => setOpen(m.id)}><div className="flex flex-wrap gap-2 items-center"><b>{m.subject}</b><Badge tone="blue">{KIND[m.kind]}</Badge>{tab === 'in' && mine && !mine.ackAt && <Badge tone="amber">بانتظار تأكيد الاستلام</Badge>}{tab === 'out' && <Badge>{m.deliveries.filter((d) => d.ackAt).length}/{m.deliveries.length} أكدوا الاستلام</Badge>}</div><p className="text-xs text-muted">{tab === 'in' ? `من ${name(m.from)}` : `إلى ${m.to.map(name).join('، ')}`} — {fmtDateTime(m.createdAt)}</p></button></li>; })}</ul>}
      {cur && <Detail m={cur} onClose={() => setOpen(null)} ack={(att) => run(() => act.messages.ack(cur.id, att), 'تم تأكيد الاستلام')} />}
      {neu && <Compose onClose={() => setNeu(false)} />}
    </>
  );
}

function Detail({ m, onClose, ack }: { m: Message; onClose: () => void; ack: (a?: 'confirmed' | 'declined') => void }) {
  const { me } = useApp(); const name = useNames();
  const mine = m.deliveries.find((d) => d.userId === me?.id);
  const invite = ['meeting_invite', 'event_invite', 'podcast_invite'].includes(m.kind);
  return (
    <Modal open onClose={onClose} title={m.subject} wide>
      <article className="print-area">
        <div className="text-xs text-muted mb-2">{KIND[m.kind]} — من {name(m.from)} — {fmtDateTime(m.createdAt)}</div>
        <p className="whitespace-pre-line leading-8">{m.body}</p>
      </article>
      <h3 className="font-bold text-sm mt-4 mb-1">سجل التسليم</h3>
      <table className="tbl"><thead><tr><th>المستلم</th><th>داخل التطبيق</th><th>تأكيد الاستلام</th>{invite && <th>الحضور</th>}</tr></thead><tbody>{m.deliveries.map((d) => <tr key={d.userId}><td>{name(d.userId)}</td><td>تم التسليم</td><td>{d.ackAt ? fmtDateTime(d.ackAt) : 'لم يؤكد'}</td>{invite && <td>{d.attendance === 'confirmed' ? 'سيحضر' : d.attendance === 'declined' ? 'اعتذر' : '—'}</td>}</tr>)}</tbody></table>
      <p className="text-xs text-muted mt-2">القنوات الخارجية: {m.external.map((e) => `${e.channel === 'email' ? 'البريد' : 'واتساب'} — غير مفعّل (لم يُرسل)`).join(' · ')}</p>
      <div className="flex flex-wrap gap-2 mt-3 no-print">
        {mine && !mine.ackAt && <Button onClick={() => ack()}>تأكيد الاستلام</Button>}
        {mine && invite && <><Button variant="ghost" onClick={() => ack('confirmed')}>تأكيد الحضور</Button><Button variant="ghost" onClick={() => ack('declined')}>اعتذار</Button></>}
        <Button variant="ghost" onClick={() => window.print()}><Printer size={14} /> طباعة / حفظ PDF</Button>
      </div>
    </Modal>
  );
}

function Compose({ onClose }: { onClose: () => void }) {
  const { db, act, run, can } = useApp(); const users = useActiveUsers(); const name = useNames();
  const [f, setF] = useState({ kind: 'circular' as MessageKind, subject: '', body: '', to: [] as string[] });
  const apply = (id: string) => { const t = db.templates.find((x) => x.id === id); if (t) setF({ ...f, kind: t.kind, subject: t.subject, body: t.body }); };
  return (
    <Modal open onClose={onClose} title="مراسلة جديدة" wide>
      <DemoNotice>التسليم داخل التطبيق فقط. لا يوجد إرسال بريدي أو عبر واتساب.</DemoNotice>
      <div className="grid md:grid-cols-2 gap-3">
        <Field label="قالب جاهز">{(i) => <Select id={i} defaultValue="" onChange={(e) => apply(e.target.value)}><option value="">— اختر قالبًا (اختياري) —</option>{db.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>}</Field>
        <Field label="النوع">{(i) => <Select id={i} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as MessageKind })}>{Object.entries(KIND).filter(([k]) => k !== 'directive' || can('decisions.issue')).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <div className="md:col-span-2"><Field label="الموضوع">{(i) => <Input id={i} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} />}</Field></div>
        <div className="md:col-span-2"><Field label="النص">{(i) => <Textarea id={i} rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />}</Field></div>
        <div className="md:col-span-2"><fieldset><legend className="label">المستلمون</legend><div className="grid sm:grid-cols-3 gap-1 max-h-32 overflow-auto">{users.map((u) => <label key={u.id} className="text-sm flex gap-2"><input type="checkbox" checked={f.to.includes(u.id)} onChange={(e) => setF({ ...f, to: e.target.checked ? [...f.to, u.id] : f.to.filter((x) => x !== u.id) })} />{name(u.id)}</label>)}</div></fieldset></div>
      </div>
      <Button className="mt-4" onClick={() => run(() => { act.messages.issue(f); onClose(); }, 'أُصدرت المراسلة وسُلّمت داخل التطبيق')}>إصدار</Button>
    </Modal>
  );
}
