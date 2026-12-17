import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useApp } from '@/app/context';
import { Button, Card, DemoNotice, Empty, Field, PageHeader, Select } from '@/ui/kit';
import { allowedReports, buildReport, PERIOD_LABELS, REPORT_KINDS, type ReportKind, type ReportPeriod } from '@/data/reports';
import { download, toCSV, toExcelXml } from '@/core/report';

export default function Reports() {
  const { me, db, can, mode } = useApp();
  const kinds = allowedReports(me);
  const [kind, setKind] = useState<ReportKind>(kinds[0] ?? 'tasks_done'); const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const rep = buildReport(db, me, kind, period);
  const matrix = [rep.head, ...rep.rows];
  const exp = can('reports.export');
  return (
    <>
      <PageHeader title="التقارير" subtitle="تعرض الأرقام الفعلية المسجلة في المنظومة فقط، وبحدود صلاحياتك." />
      {mode === 'preview' && <DemoNotice>جميع الأرقام هنا مأخوذة من بيانات صناعية خاصة بوضع Demo.</DemoNotice>}
      <div className="grid sm:grid-cols-3 gap-3 mb-4 no-print">
        <Field label="نوع التقرير">{(i) => <Select id={i} value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>{kinds.map((k) => <option key={k} value={k}>{REPORT_KINDS[k]}</option>)}</Select>}</Field>
        <Field label="الفترة">{(i) => <Select id={i} value={period} onChange={(e) => setPeriod(e.target.value as ReportPeriod)}>{Object.entries(PERIOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <div className="flex items-end gap-2">{exp && <><Button variant="ghost" onClick={() => download(`${kind}.csv`, 'text/csv;charset=utf-8', toCSV(matrix))}><Download size={14} /> CSV</Button><Button variant="ghost" onClick={() => download(`${kind}.xls`, 'application/vnd.ms-excel', toExcelXml(rep.title.slice(0, 30), matrix))}><Download size={14} /> Excel</Button></>}<Button variant="ghost" onClick={() => window.print()}><Printer size={14} /> طباعة / PDF</Button></div>
      </div>
      <Card className="print-area"><h2 className="font-black text-lg mb-1">{rep.title}</h2><p className="text-xs text-muted mb-3">{rep.summary}</p>
        {!rep.rows.length ? <Empty title="لا بيانات ضمن هذه الفترة" /> : <div className="overflow-x-auto"><table className="tbl"><thead><tr>{rep.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rep.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>}
      </Card>
    </>
  );
}
