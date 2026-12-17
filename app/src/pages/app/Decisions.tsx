import { useState } from 'react';
import { Gavel } from 'lucide-react';
import { useApp } from '@/app/context';
import { useActiveUsers, useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, STATUS_TONE, Textarea } from '@/ui/kit';
import { fmtDateTime, fromInputDateTime, toInputDateTime } from '@/ui/format';

const FU = { open: 'مفتوح', in_progress: 'قيد التنفيذ', implemented: 'نُفِّذ' } as const;

export default function Decisions() {
  const { db, can, act, run } = useApp();
  const name = useNames(); const users = useActiveUsers();
  const [neu, setNeu] = useState(false);
  const [f, setF] = useState({ title: '', body: '', kind: 'decision' as 'decision' | 'directive', task: false, assignee: '', due: toInputDateTime(new Date(Date.now() + 7 * 864e5).toISOString()) });
  const list = [...db.decisions].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  const canFollow = can('decisions.issue') || can('tasks.review');
  return (
    <>
      <PageHeader title="سجل القرارات والتوجيهات" subtitle="القرارات الصادرة لا تُعدَّل ولا تُحذف؛ التصحيح يكون بقرار جديد. متابعة التنفيذ فقط هي التي تتغير."
        actions={can('decisions.issue') && <Button onClick={() => setNeu(true)}><Gavel size={16} /> إصدار قرار / توجيه</Button>} />
      {!list.length ? <Card><Empty title="لا توجد قرارات" /></Card> : (
        <ul className="space-y-3">{list.map((d) => (
          <li key={d.id}><Card as="article"><div className="flex flex-wrap items-center gap-2 mb-1"><h2 className="font-black">{d.title}</h2><Badge tone={d.kind === 'decision' ? 'gold' : 'blue'}>{d.kind === 'decision' ? 'قرار' : 'توجيه'}</Badge><Badge tone={STATUS_TONE[d.followUp.status]}>{FU[d.followUp.status]}</Badge></div>
            <p className="text-sm whitespace-pre-line">{d.body}</p>
            <p className="text-xs text-muted mt-2">صدر عن {name(d.issuedBy)} — {fmtDateTime(d.issuedAt)}{d.followUp.taskId && ' — مرتبط بتكليف تنفيذ'}</p>
            {canFollow && d.followUp.status !== 'implemented' && <div className="flex gap-2 mt-2">{d.followUp.status === 'open' && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.decisions.setFollowUp(d.id, 'in_progress'))}>قيد التنفيذ</Button>}<Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.decisions.setFollowUp(d.id, 'implemented'), 'سُجّل التنفيذ')}>تم التنفيذ</Button></div>}
          </Card></li>))}</ul>)}
      <Modal open={neu} onClose={() => setNeu(false)} title="إصدار قرار أو توجيه">
        <div className="space-y-3">
          <Field label="النوع">{(id) => <Select id={id} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'decision' | 'directive' })}><option value="decision">قرار</option><option value="directive">توجيه</option></Select>}</Field>
          <Field label="العنوان">{(id) => <Input id={id} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
          <Field label="النص">{(id) => <Textarea id={id} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />}</Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.task} onChange={(e) => setF({ ...f, task: e.target.checked })} /> تحويله إلى تكليف تنفيذ</label>
          {f.task && <div className="grid sm:grid-cols-2 gap-2"><Field label="المكلَّف">{(id) => <Select id={id} value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}><option value="">اختر</option>{users.map((u) => <option key={u.id} value={u.id}>{name(u.id)}</option>)}</Select>}</Field><Field label="الموعد">{(id) => <Input id={id} type="datetime-local" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />}</Field></div>}
          <p className="text-xs text-muted">بعد الإصدار لا يمكن تعديله أو حذفه.</p>
          <Button onClick={() => run(() => { act.decisions.issue({ title: f.title, body: f.body, kind: f.kind, createTask: f.task && f.assignee ? { assignee: f.assignee, dueAt: fromInputDateTime(f.due) } : undefined }); setNeu(false); setF({ ...f, title: '', body: '' }); }, 'تم الإصدار وإشعار المعنيين')}>إصدار</Button>
        </div>
      </Modal>
    </>
  );
}
