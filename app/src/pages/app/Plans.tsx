import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Progress, Select, STATUS_TONE, Textarea } from '@/ui/kit';
import { fmtDate } from '@/ui/format';
import { money } from '@/core/finance';
import { statusOf } from '@/core/approvals';
import type { Plan, PlanPeriod } from '@/core/types';

export const PERIOD_LABELS: Record<PlanPeriod, string> = { annual: 'سنوية', quarterly: 'ربع سنوية', monthly: 'شهرية', weekly: 'أسبوعية', coverage: 'تغطية', production: 'إنتاج', podcast: 'بودكاست', event: 'فعاليات', training: 'تدريب', publishing: 'نشر' };
const ST: Record<Plan['status'], string> = { draft: 'مسودة', submitted: 'بانتظار الاعتماد', approved: 'معتمدة', rejected: 'مرفوضة', in_execution: 'قيد التنفيذ', closed: 'مغلقة' };
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export default function Plans() {
  const { db, can } = useApp();
  const name = useNames();
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const [period, setPeriod] = useState('');
  const list = db.plans.filter((p) => !period || p.period === period);
  return (
    <>
      <PageHeader title="الخطط" subtitle="لا يبدأ تنفيذ أي خطة قبل اعتمادها. تعديل خطة معتمدة تعديلًا جوهريًا يُسقط الاعتماد ويستلزم إعادة الرفع."
        actions={can('plans.write') && <Button onClick={() => setOpen('new')}><Plus size={16} /> خطة جديدة</Button>} />
      <div className="w-56 mb-3"><label className="sr-only" htmlFor="pp">نوع الخطة</label><Select id="pp" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="">كل الأنواع</option>{Object.entries(PERIOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
      {!list.length ? <Card><Empty title="لا توجد خطط" /></Card> : (
        <div className="grid md:grid-cols-2 gap-3">{list.map((p) => (
          <button key={p.id} className="glass p-4 text-start hover:shadow-glow transition" onClick={() => setOpen(p.id)}>
            <div className="flex justify-between gap-2"><h2 className="font-black">{p.title}</h2><Badge tone={STATUS_TONE[p.status]}>{ST[p.status]}</Badge></div>
            <p className="text-xs text-muted my-1">خطة {PERIOD_LABELS[p.period]} · {fmtDate(p.start)} – {fmtDate(p.end)} · المسؤول {name(p.owner)}</p>
            <Progress value={p.progress} /></button>))}</div>)}
      {open && <PlanModal id={open === 'new' ? undefined : open} onClose={() => setOpen(null)} />}
    </>
  );
}

function PlanModal({ id, onClose }: { id?: string; onClose: () => void }) {
  const { db, act, run, can } = useApp();
  const name = useNames();
  const p = id ? db.plans.find((x) => x.id === id) : undefined;
  const [f, setF] = useState({ title: p?.title ?? '', period: p?.period ?? 'monthly' as PlanPeriod, start: (p?.start ?? new Date().toISOString()).slice(0, 10), end: (p?.end ?? new Date(Date.now() + 30 * 864e5).toISOString()).slice(0, 10), objectives: (p?.objectives ?? []).join('\n'), deliverables: (p?.deliverables ?? []).join('\n'), risks: (p?.risks ?? []).join('\n'), resources: p?.resources ?? '', cost: String(p?.cost ?? 0), kpis: (p?.kpis ?? []).map((k) => `${k.name}|${k.target}|${k.actual}`).join('\n') });
  const [report, setReport] = useState('');
  const req = p?.approvalId ? db.approvals.find((a) => a.id === p.approvalId) : undefined;
  const editable = !p || ['draft', 'rejected'].includes(p.status) || can('plans.write');
  const save = () => run(() => {
    const kpis = lines(f.kpis).map((l) => { const [n, t, a] = l.split('|'); return { name: n.trim(), target: Number(t) || 0, actual: Number(a) || 0 }; });
    act.plans.save({ id: p?.id, title: f.title, period: f.period, start: new Date(f.start).toISOString(), end: new Date(f.end).toISOString(), objectives: lines(f.objectives), deliverables: lines(f.deliverables), risks: lines(f.risks), resources: f.resources, cost: Number(f.cost), kpis });
    onClose();
  }, 'تم حفظ الخطة');
  return (
    <Modal open onClose={onClose} title={p ? p.title : 'خطة جديدة'} wide>
      {p && <div className="flex flex-wrap gap-2 mb-3"><Badge tone={STATUS_TONE[p.status]}>{ST[p.status]}</Badge>{req && <Badge tone={STATUS_TONE[statusOf(req)]}>اعتماد: {statusOf(req)}</Badge>}<Badge>المسؤول {name(p.owner)}</Badge><Badge>التكلفة {money(p.cost)}</Badge></div>}
      {p && p.status !== 'draft' && <div className="mb-3"><Progress value={p.progress} /></div>}
      <div className="grid md:grid-cols-2 gap-3">
        <div className="md:col-span-2"><Field label="العنوان">{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} disabled={!editable} />}</Field></div>
        <Field label="النوع">{(i) => <Select id={i} value={f.period} onChange={(e) => setF({ ...f, period: e.target.value as PlanPeriod })}>{Object.entries(PERIOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="التكلفة (ج.م)">{(i) => <Input id={i} type="number" min={0} value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} />}</Field>
        <Field label="من">{(i) => <Input id={i} type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />}</Field>
        <Field label="إلى">{(i) => <Input id={i} type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />}</Field>
        <Field label="الأهداف (سطر لكل هدف)">{(i) => <Textarea id={i} value={f.objectives} onChange={(e) => setF({ ...f, objectives: e.target.value })} />}</Field>
        <Field label="المخرجات (سطر لكل مخرج)">{(i) => <Textarea id={i} value={f.deliverables} onChange={(e) => setF({ ...f, deliverables: e.target.value })} />}</Field>
        <Field label="مؤشرات الإنجاز (اسم|المستهدف|الفعلي)">{(i) => <Textarea id={i} value={f.kpis} onChange={(e) => setF({ ...f, kpis: e.target.value })} />}</Field>
        <Field label="المخاطر (سطر لكل خطر)">{(i) => <Textarea id={i} value={f.risks} onChange={(e) => setF({ ...f, risks: e.target.value })} />}</Field>
        <div className="md:col-span-2"><Field label="الموارد">{(i) => <Textarea id={i} rows={2} value={f.resources} onChange={(e) => setF({ ...f, resources: e.target.value })} />}</Field></div>
      </div>
      <div className="flex flex-wrap gap-2 mt-4">
        {can('plans.write') && <Button onClick={save}>حفظ</Button>}
        {p && ['draft', 'rejected', 'submitted'].includes(p.status) && can('plans.submit') && (p.status !== 'submitted' || (req && statusOf(req) === 'changes_requested')) && <Button variant="ghost" onClick={() => run(() => { act.plans.submit(p.id); onClose(); }, 'رُفعت للاعتماد')}>رفع للاعتماد</Button>}
        {p && ['approved', 'in_execution'].includes(p.status) && can('plans.write') && <label className="flex items-center gap-2 text-sm">الإنجاز <input type="range" min={0} max={100} value={p.progress} onChange={(e) => run(() => act.plans.setProgress(p.id, +e.target.value))} /> {p.progress}%</label>}
      </div>
      {p && ['approved', 'in_execution'].includes(p.status) && can('plans.write') && (
        <div className="mt-4 glass p-3"><h3 className="font-bold text-sm mb-2">التقرير النهائي وإغلاق الخطة</h3><Textarea aria-label="التقرير النهائي" rows={3} value={report} onChange={(e) => setReport(e.target.value)} /><Button className="mt-2" variant="ghost" onClick={() => run(() => { act.plans.close(p.id, report); onClose(); }, 'أُغلقت الخطة')}>إغلاق بالتقرير</Button></div>)}
      {p?.finalReport && <div className="mt-3 text-sm"><b>التقرير النهائي:</b> {p.finalReport}</div>}
      {p && p.kpis.length > 0 && <table className="tbl mt-3"><thead><tr><th>المؤشر</th><th>المستهدف</th><th>الفعلي</th></tr></thead><tbody>{p.kpis.map((k) => <tr key={k.name}><td>{k.name}</td><td>{k.target}</td><td>{k.actual}</td></tr>)}</tbody></table>}
    </Modal>
  );
}
