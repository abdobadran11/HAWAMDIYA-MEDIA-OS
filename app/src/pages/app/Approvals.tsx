import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, STATUS_TONE, Tabs, Textarea } from '@/ui/kit';
import { fmtDateTime } from '@/ui/format';
import { activeStage, canDecide, DEFAULT_POLICIES, KIND_LABELS, stageState, STATUS_LABELS, statusOf } from '@/core/approvals';
import { ROLE_LABELS } from '@/core/roles';
import type { ApprovalKind, ApprovalRequest } from '@/core/types';

const DECISION_LABELS = { approve: 'اعتماد', reject: 'رفض', request_changes: 'طلب تعديل' } as const;

export default function Approvals() {
  const { me, db, can, act, run } = useApp();
  const name = useNames();
  const [tab, setTab] = useState<'todo' | 'mine' | 'all'>('todo');
  const [open, setOpen] = useState<ApprovalRequest | null>(null);
  const [neu, setNeu] = useState(false);
  if (!me) return null;
  const all = can('approvals.view_all');
  const todo = db.approvals.filter((r) => canDecide(r, me, db.accounts).ok);
  const mine = db.approvals.filter((r) => r.requestedBy === me.id);
  const list = tab === 'todo' ? todo : tab === 'mine' ? mine : all ? db.approvals : [];
  const sorted = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const cur = open ? db.approvals.find((r) => r.id === open.id) ?? open : null;

  return (
    <>
      <PageHeader title="مركز الموافقات والاعتمادات" subtitle="لا يبدأ تنفيذ أي عمل يتطلب اعتمادًا قبل اكتمال الموافقات المطلوبة. القرارات لا تُعدَّل بعد اتخاذها."
        actions={(can('approvals.request') || can('finance.request')) && <Button onClick={() => setNeu(true)}><Plus size={16} /> طلب اعتماد جديد</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'todo', label: 'بانتظار قراري', count: todo.length }, { id: 'mine', label: 'طلباتي', count: mine.length }, ...(all ? [{ id: 'all' as const, label: 'كل الطلبات', count: db.approvals.length }] : [])]} />
      <Card>
        {sorted.length ? (
          <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>الطلب</th><th>النوع</th><th>مقدّم الطلب</th><th>المرحلة</th><th>الحالة</th><th /></tr></thead>
            <tbody>{sorted.map((r) => { const s = statusOf(r); return (
              <tr key={r.id}><td className="font-semibold">{r.title}</td><td>{KIND_LABELS[r.kind]}</td><td>{name(r.requestedBy)}</td>
                <td className="text-xs">{s === 'pending' ? `${activeStage(r) + 1} من ${r.stages.length}` : '—'}</td>
                <td><Badge tone={STATUS_TONE[s]}>{STATUS_LABELS[s]}</Badge></td><td><Button variant="ghost" onClick={() => setOpen(r)}>فتح</Button></td></tr>); })}</tbody></table></div>
        ) : <Empty title="لا توجد طلبات هنا" />}
      </Card>
      {cur && <Detail r={cur} onClose={() => setOpen(null)} />}
      {neu && <NewRequest onClose={() => setNeu(false)} />}
      <p className="text-xs text-muted mt-3">سلاسل الاعتماد الافتراضية افتراضات مؤقتة بانتظار تأكيد المالك: {Object.entries(DEFAULT_POLICIES).map(([k, st]) => `${KIND_LABELS[k as ApprovalKind]}: ${st.map((x) => x.roles.map((r) => ROLE_LABELS[r]).join('/')).join(' ← ')}`).join(' | ')}</p>
    </>
  );

  function Detail({ r, onClose }: { r: ApprovalRequest; onClose: () => void }) {
    const [comment, setComment] = useState('');
    const chk = canDecide(r, me!, db.accounts);
    const s = statusOf(r);
    const decide = (d: keyof typeof DECISION_LABELS) => run(() => { act.approvals.decide(r.id, d, comment); setComment(''); }, 'تم تسجيل القرار');
    return (
      <Modal open onClose={onClose} title={r.title} wide>
        <div className="flex flex-wrap gap-2 mb-3"><Badge tone={STATUS_TONE[s]}>{STATUS_LABELS[s]}</Badge><Badge>{KIND_LABELS[r.kind]}</Badge><Badge>الإصدار {r.version}</Badge></div>
        <ol className="space-y-2 mb-4">{r.stages.map((st, i) => { const state = stageState(r, i); return (
          <li key={i} className="glass p-3 text-sm flex justify-between"><span>المرحلة {i + 1}: {st.roles.map((x) => ROLE_LABELS[x]).join(' / ')} <span className="text-xs text-muted">({st.quorum === 'all' ? 'موافقة الجميع' : 'يكفي واحد'})</span></span>
            <Badge tone={state === 'approved' ? 'green' : state === 'rejected' ? 'red' : state === 'changes_requested' ? 'amber' : 'gray'}>{{ approved: 'معتمدة', rejected: 'مرفوضة', changes_requested: 'مطلوب تعديل', waiting: 'بانتظار القرار', blocked: 'لم تبدأ' }[state]}</Badge></li>); })}</ol>
        <h3 className="font-bold text-sm mb-2">سجل القرارات (لا يُعدَّل)</h3>
        {r.decisions.length ? <ul className="space-y-1.5 text-sm mb-4">{r.decisions.map((d) => <li key={d.id} className="border-b border-gold/10 pb-1.5"><b>{DECISION_LABELS[d.decision]}</b> — {name(d.by)} <span className="text-xs text-muted">({fmtDateTime(d.at)} · إصدار {d.version})</span>{d.comment && <div className="text-muted">{d.comment}</div>}</li>)}</ul> : <p className="text-sm text-muted mb-4">لا قرارات بعد.</p>}
        {r.comments.length > 0 && <><h3 className="font-bold text-sm mb-2">التعليقات</h3><ul className="space-y-1 text-sm mb-4">{r.comments.map((c) => <li key={c.id}><b>{name(c.by)}:</b> {c.text} <span className="text-xs text-muted">{fmtDateTime(c.at)}</span></li>)}</ul></>}
        {chk.ok && (
          <div className="space-y-2"><Field label="التعليق (إلزامي عند الرفض أو طلب التعديل)">{(id) => <Textarea id={id} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
            <div className="flex flex-wrap gap-2"><Button onClick={() => decide('approve')}>اعتماد</Button><Button variant="ghost" onClick={() => decide('request_changes')}>طلب تعديل</Button><Button variant="red" onClick={() => decide('reject')}>رفض</Button></div></div>
        )}
        {!chk.ok && s === 'pending' && <p className="text-xs text-muted">لا يمكنك اتخاذ قرار الآن: {chk.reason}</p>}
        {r.requestedBy === me!.id && s === 'changes_requested' && <Button className="mt-3" onClick={() => run(() => act.approvals.resubmit(r.id, comment || 'تم التعديل'), 'أُعيد التقديم')}>إعادة التقديم بعد التعديل</Button>}
        {r.requestedBy === me!.id && !['approved', 'withdrawn', 'rejected'].includes(s) && <Button variant="ghost" className="mt-3 ms-2" onClick={() => run(() => act.approvals.withdraw(r.id), 'تم سحب الطلب')}>سحب الطلب</Button>}
        <div className="mt-4 flex gap-2"><Input placeholder="أضف تعليقًا…" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="تعليق" /><Button variant="ghost" onClick={() => run(() => { act.approvals.comment(r.id, comment); setComment(''); })}>تعليق</Button></div>
      </Modal>
    );
  }
  function NewRequest({ onClose }: { onClose: () => void }) {
    const [kind, setKind] = useState<ApprovalKind>('report'); const [title, setTitle] = useState('');
    return (
      <Modal open onClose={onClose} title="طلب اعتماد جديد">
        <div className="space-y-3">
          <Field label="النوع">{(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as ApprovalKind)}>{(['report', 'task', 'gear_purchase', 'publish'] as ApprovalKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}</Select>}</Field>
          <Field label="العنوان">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <p className="text-xs text-muted">الخطط والمصروفات والفعاليات والحلقات تُرفع من صفحاتها المرتبطة بها.</p>
          <Button onClick={() => run(() => { act.approvals.request({ kind, title: title.trim() || KIND_LABELS[kind], subject: { type: 'general', id: `g_${Date.now()}` } }); onClose(); }, 'تم رفع الطلب')}>رفع الطلب</Button>
        </div>
      </Modal>
    );
  }
}
