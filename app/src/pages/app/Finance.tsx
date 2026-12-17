import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Progress, Select, STATUS_TONE, Stat, Tabs } from '@/ui/kit';
import { BarChart } from '@/ui/charts';
import { fmtDate } from '@/ui/format';
import { EXPENSE_CATEGORIES, money, planVsActual, visibleBudget, visibleExpenses } from '@/core/finance';
import { statusOf } from '@/core/approvals';
import { download, toCSV, toExcelXml } from '@/core/report';

const ST = { draft: 'مسودة', pending: 'بانتظار الاعتماد', approved: 'معتمد', rejected: 'مرفوض', paid: 'تم الصرف' } as const;

export default function Finance() {
  const { me, db, can, act, run } = useApp(); const name = useNames();
  const [tab, setTab] = useState<'exp' | 'budget'>('exp'); const [neu, setNeu] = useState(false);
  const [f, setF] = useState({ title: '', category: EXPENSE_CATEGORIES[0] as string, amount: '', source: 'ميزانية الأمانة' });
  const [period] = useState(new Date().toISOString().slice(0, 7));
  if (!me) return null;
  const exps = visibleExpenses(db.expenses, me); const budget = visibleBudget(db.budget, me);
  const rows = planVsActual(budget, exps, period); const full = can('finance.view');
  const totalP = rows.reduce((a, r) => a + r.planned, 0); const totalA = rows.reduce((a, r) => a + r.actual, 0);
  const matrix = [['البند', 'التصنيف', 'المبلغ', 'المصدر', 'الحالة', 'التاريخ'], ...exps.map((e) => [e.title, e.category, e.amount, e.source, ST[e.status], e.date.slice(0, 10)])];
  return (
    <>
      <PageHeader title="المصروفات والميزانية" subtitle={full ? 'عرض كامل (مصرّح لك).' : 'ترى طلبات الصرف الخاصة بك فقط.'}
        actions={<>{full && <><Button variant="ghost" onClick={() => download('expenses.csv', 'text/csv;charset=utf-8', toCSV(matrix))}><Download size={14} /> CSV</Button><Button variant="ghost" onClick={() => download('expenses.xls', 'application/vnd.ms-excel', toExcelXml('المصروفات', matrix))}><Download size={14} /> Excel</Button></>}{(can('finance.request') || can('finance.manage')) && <Button onClick={() => setNeu(true)}><Plus size={16} /> طلب صرف</Button>}</>} />
      <DemoNotice />
      {full && <div className="grid sm:grid-cols-3 gap-3 mb-4"><Stat label={`المخطط (${period})`} value={money(totalP)} /><Stat label="الفعلي المعتمد" value={money(totalA)} /><Stat label="المتبقي" value={money(totalP - totalA)} tone={totalP - totalA < 0 ? 'red' : undefined} /></div>}
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'exp', label: 'طلبات الصرف', count: exps.length }, ...(full ? [{ id: 'budget' as const, label: 'المخطط مقابل الفعلي' }] : [])]} />
      {tab === 'exp' && (!exps.length ? <Card><Empty title="لا توجد طلبات" /></Card> : <Card><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>البند</th><th>التصنيف</th><th>المبلغ</th><th>مقدّم الطلب</th><th>المصدر</th><th>الحالة</th><th /></tr></thead><tbody>{exps.map((e) => {
        const r = e.approvalId ? db.approvals.find((a) => a.id === e.approvalId) : undefined;
        return <tr key={e.id}><td className="font-semibold">{e.title}<div className="text-[11px] text-muted">{fmtDate(e.date)}</div></td><td>{e.category}</td><td>{money(e.amount)}</td><td>{name(e.requestedBy)}</td><td>{e.source}</td><td><Badge tone={STATUS_TONE[e.status]}>{ST[e.status]}</Badge>{r && <div className="text-[11px] text-muted">{statusOf(r)}</div>}</td>
          <td className="space-x-1 space-x-reverse">{e.status === 'draft' && e.requestedBy === me.id && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.finance.submit(e.id), 'رُفع للاعتماد')}>رفع للاعتماد</Button>}{e.status === 'approved' && can('finance.manage') && <Button className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.finance.markPaid(e.id), 'سُجّل الصرف')}>تسجيل الصرف</Button>}</td></tr>; })}</tbody></table></div></Card>)}
      {tab === 'budget' && full && <Card><BarChart labels={rows.map((r) => r.category)} series={[{ label: 'المخطط', data: rows.map((r) => r.planned) }, { label: 'الفعلي', data: rows.map((r) => r.actual) }]} summary={`المخطط الكلي ${money(totalP)} مقابل الفعلي ${money(totalA)}`} />
        <table className="tbl mt-4"><thead><tr><th>التصنيف</th><th>المخطط</th><th>الفعلي</th><th>الفرق</th><th>النسبة</th></tr></thead><tbody>{rows.map((r) => <tr key={r.category}><td>{r.category}</td><td>{money(r.planned)}</td><td>{money(r.actual)}</td><td className={r.variance < 0 ? 'text-red-300' : ''}>{money(r.variance)}</td><td className="w-40"><Progress value={r.pct} label={`${r.category} ${r.pct}%`} /></td></tr>)}</tbody></table>
        {can('finance.manage') && <BudgetEditor period={period} />}</Card>}
      <Modal open={neu} onClose={() => setNeu(false)} title="طلب صرف">
        <div className="space-y-3"><Field label="البند">{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field><Field label="التصنيف">{(i) => <Select id={i} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>}</Field><Field label="المبلغ (ج.م)">{(i) => <Input id={i} type="number" min={1} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />}</Field><Field label="مصدر التمويل">{(i) => <Input id={i} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />}</Field>
          <p className="text-xs text-muted">الإيصالات تُرفع إلى التخزين المعتمد في النسخة المستقرة فقط.</p>
          <Button onClick={() => run(() => { act.finance.save({ title: f.title, category: f.category, amount: Number(f.amount), source: f.source }); setNeu(false); setF({ ...f, title: '', amount: '' }); }, 'حُفظ الطلب كمسودة')}>حفظ كمسودة</Button></div>
      </Modal>
    </>
  );
}

function BudgetEditor({ period }: { period: string }) {
  const { act, run } = useApp();
  const [c, setC] = useState<string>(EXPENSE_CATEGORIES[0]); const [v, setV] = useState('');
  return <div className="flex flex-wrap gap-2 items-end mt-4"><Field label="تعديل ميزانية تصنيف">{(i) => <Select id={i} value={c} onChange={(e) => setC(e.target.value)}>{EXPENSE_CATEGORIES.map((x) => <option key={x}>{x}</option>)}</Select>}</Field><Field label="المخطط">{(i) => <Input id={i} type="number" min={0} value={v} onChange={(e) => setV(e.target.value)} />}</Field><Button variant="ghost" onClick={() => run(() => act.finance.setBudget(period, c, Number(v)), 'حُدّثت الميزانية')}>حفظ</Button></div>;
}
