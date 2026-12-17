import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Card, Empty, PageHeader, Progress, Stat } from '@/ui/kit';
import { BarChart, DoughnutChart } from '@/ui/charts';
import { fmtDate, fmtDateTime, num } from '@/ui/format';
import { computeKpis, type Kpis } from '@/core/kpis';
import { TASK_STATUS_LABELS } from '@/core/tasks';
import { money } from '@/core/finance';
import { GEAR_STATUS } from '@/core/gear';
import { statusOf } from '@/core/approvals';
import type { Task } from '@/core/types';

const PLAN_LABELS: Record<string, string> = { draft: 'مسودة', submitted: 'مرفوعة', approved: 'معتمدة', in_execution: 'قيد التنفيذ', closed: 'مغلقة', rejected: 'مرفوضة' };

/** A stat that opens the module behind the number (drill-down). */
function Kpi({ to, ...p }: { to: string; label: string; value: ReactNode; hint?: string; tone?: 'red' | 'gold' }) {
  return <Link to={to} className="block rounded-2xl focus-visible:outline outline-2 outline-gold hover:shadow-glow transition"><Stat {...p} tone={p.tone} /></Link>;
}
function Delta({ now, prev, label }: { now: number; prev: number; label: string }) {
  const d = now - prev;
  return <span className="text-xs text-muted">{label}: <b className={d < 0 ? 'text-red-300' : 'text-emerald-300'}>{d > 0 ? '▲' : d < 0 ? '▼' : '■'} {num(Math.abs(d))}</b> عن الفترة السابقة ({num(prev)})</span>;
}
function Alerts({ k }: { k: Kpis }) {
  return (
    <Card className="mb-4" aria-label="تنبيهات مهمة">
      <h2 className="card-title mb-2">تنبيهات مهمة</h2>
      {k.alerts.length ? <ul className="flex flex-wrap gap-2">{k.alerts.map((a, i) => <li key={i}><Link to={a.to}><Badge tone={a.level}>{a.text}</Badge></Link></li>)}</ul> : <p className="text-sm text-muted">لا توجد تنبيهات.</p>}
    </Card>
  );
}
function Episodes({ k }: { k: Kpis }) {
  const seasons = [...new Set(k.episodes.map((e) => e.season))].sort();
  return <ul className="space-y-3 text-sm">{seasons.map((s) => <li key={s}><div className="font-bold mb-1">الموسم {num(s)} (تجريبي)</div><ul className="space-y-2">{k.episodes.filter((e) => e.season === s).map((e) => <li key={e.id}><div>{e.title}</div><Progress value={e.progress} label={`تقدم ${e.title}`} /></li>)}</ul></li>)}</ul>;
}
const taskStatuses = Object.keys(TASK_STATUS_LABELS) as Task['status'][];

/** الأمين العام — executive and oversight view: outcomes, decisions to execution, period comparison. No operational detail. */
export function ExecutiveDashboard() {
  const { me, db } = useApp();
  const name = useNames();
  const k = computeKpis(db);
  if (!me) return null;
  const recentDecisions = [...db.decisions].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)).slice(0, 5);
  return (
    <>
      <PageHeader title="لوحة الأمين العام — الرقابة العليا" subtitle="مؤشرات تنفيذية مجمّعة. كل رقم يفتح تفاصيله. بيانات تجريبية في هذه النسخة." />
      <Alerts k={k} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi to="/app/approvals" label="بانتظار قرارك" value={num(k.approvals.pending)} tone={k.approvals.pending ? 'gold' : undefined} hint={k.approvals.oldestPendingDays ? `أقدمها ${num(k.approvals.oldestPendingDays)} يوم` : undefined} />
        <Kpi to="/app/plans" label="متوسط إنجاز الخطط" value={`${num(k.plans.avgProgress)}٪`} hint={`${num(k.plans.total)} خطة`} />
        <Kpi to="/app/tasks" label="تنفيذ التكليفات" value={`${num(k.tasks.done)} / ${num(k.tasks.total)}`} hint={`متأخر: ${num(k.tasks.overdue)} · في الموعد: ${num(k.tasks.onTimePct)}٪`} tone={k.tasks.overdue ? 'red' : undefined} />
        <Kpi to="/app/decisions" label="القرارات المنفّذة" value={`${num(k.decisions.implementedPct)}٪`} hint={`${num(k.decisions.implemented)} من ${num(k.decisions.total)}`} />
        <Kpi to="/app/cms" label="مواد منشورة" value={num(k.content.published)} hint={`${num(k.content.inReview)} قيد المراجعة`} />
        <Kpi to="/app/calendar" label="فعاليات قادمة" value={num(k.events.upcoming.length)} hint={`منفذة: ${num(k.events.held.length)}`} />
        <Kpi to="/app/finance" label="المعتمد هذا الشهر" value={money(k.finance.committed)} hint={`المخطط ${money(k.finance.planned)}`} />
        <Kpi to="/app/gear" label="معدات جاهزة" value={`${num(k.gear.byCondition.ready)} / ${num(db.gear.length)}`} hint={`معطلة: ${num(k.gear.byCondition.faulty)}`} tone={k.gear.byCondition.faulty ? 'red' : undefined} />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <h2 className="card-title mb-3">حالة الخطط</h2>
          <BarChart labels={Object.values(PLAN_LABELS)} series={[{ label: 'عدد الخطط', data: Object.keys(PLAN_LABELS).map((s) => k.plans.byStatus[s] ?? 0) }]} summary={`الخطط: ${Object.keys(PLAN_LABELS).map((s) => `${PLAN_LABELS[s]} ${k.plans.byStatus[s] ?? 0}`).join('، ')}`} />
        </Card>
        <Card>
          <h2 className="card-title mb-3">مقارنة الأداء (آخر 30 يومًا)</h2>
          <ul className="space-y-3 text-sm">
            <li><div className="font-bold">المواد المنشورة: {num(k.content.last30)}</div><Delta now={k.content.last30} prev={k.content.prev30} label="الفرق" /></li>
            <li><div className="font-bold">التكليفات المنجزة: {num(k.tasksComparison.last30Done)}</div><Delta now={k.tasksComparison.last30Done} prev={k.tasksComparison.prev30Done} label="الفرق" /></li>
            <li><div className="font-bold">اجتماعات منعقدة: {num(k.meetings.held)}</div><span className="text-xs text-muted">قرارات صدرت عنها: {num(k.meetings.decisions)}</span></li>
          </ul>
        </Card>
        <Card className="lg:col-span-2">
          <div className="flex justify-between mb-3"><h2 className="card-title">القرارات ومتابعة التنفيذ</h2><Link to="/app/decisions" className="link text-sm">كل القرارات</Link></div>
          {recentDecisions.length ? <ul className="space-y-2 text-sm">{recentDecisions.map((d) => <li key={d.id} className="flex justify-between gap-2 border-b border-gold/10 pb-2"><span>{d.title} <span className="text-xs text-muted">— {name(d.issuedBy)} · {fmtDate(d.issuedAt)}</span></span><Badge tone={d.followUp.status === 'implemented' ? 'green' : d.followUp.status === 'open' ? 'red' : 'gold'}>{{ implemented: 'منفَّذ', in_progress: 'قيد التنفيذ', open: 'لم يبدأ' }[d.followUp.status]}</Badge></li>)}</ul> : <Empty title="لا توجد قرارات" />}
        </Card>
        <Card>
          <h2 className="card-title mb-3">الإنتاج الإعلامي — البودكاست</h2>
          <Episodes k={k} />
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="card-title mb-3">الفعاليات القادمة ونتائج السابقة</h2>
          <div className="grid md:grid-cols-2 gap-4 text-sm">
            <ul className="space-y-2">{k.events.upcoming.slice(0, 4).map((c) => <li key={c.id}><b>{c.title}</b><div className="text-xs text-muted">{fmtDateTime(c.startAt)}</div></li>)}{!k.events.upcoming.length && <Empty title="لا توجد فعاليات قادمة" />}</ul>
            <ul className="space-y-2">{k.events.held.slice(-3).reverse().map((c) => <li key={c.id}><b>{c.title}</b><div className="text-xs text-muted">{c.outcomeReport ?? 'لا يوجد تقرير نتائج بعد'}</div></li>)}</ul>
          </div>
        </Card>
        <Card>
          <h2 className="card-title mb-3">الموافقات</h2>
          <DoughnutChart labels={['بانتظار', 'معتمدة', 'طلب تعديل', 'مرفوضة']} data={[k.approvals.pending, k.approvals.approved, k.approvals.changes, k.approvals.rejected]} summary={`الموافقات: بانتظار ${k.approvals.pending}، معتمدة ${k.approvals.approved}`} />
        </Card>
      </div>
      <div className="mt-4"><Link to="/app/reports" className="btn btn-gold">التقارير التنفيذية</Link></div>
    </>
  );
}

/** أمين الحوامدية — supervisory view: coordination, blockers, approvals and follow-up. Supervision, not execution. */
export function SupervisoryDashboard() {
  const { me, db } = useApp();
  const name = useNames();
  const k = computeKpis(db);
  if (!me) return null;
  const blocked = db.tasks.filter((t) => t.requiresApprovalId && !['done', 'cancelled'].includes(t.status) && statusOf(db.approvals.find((a) => a.id === t.requiresApprovalId) ?? ({ stages: [], decisions: [], version: 1 } as never)) !== 'approved');
  const byOwner = Object.entries(k.tasks.overdueList.reduce<Record<string, number>>((m, t) => { m[t.responsibleId] = (m[t.responsibleId] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return (
    <>
      <PageHeader title="لوحة أمين الحوامدية — الإشراف" subtitle="متابعة الخطط والتكليفات والمعوقات والموافقات. التنفيذ لدى أمانة الإعلام." />
      <Alerts k={k} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi to="/app/approvals" label="موافقات بانتظارك" value={num(k.approvals.pending)} tone={k.approvals.pending ? 'gold' : undefined} />
        <Kpi to="/app/plans" label="خطط قيد التنفيذ" value={num(k.plans.byStatus.in_execution ?? 0)} hint={`متوسط الإنجاز ${num(k.plans.avgProgress)}٪`} />
        <Kpi to="/app/tasks" label="تكليفات متأخرة" value={num(k.tasks.overdue)} tone={k.tasks.overdue ? 'red' : undefined} hint={`بانتظار المراجعة: ${num(k.tasks.submitted)}`} />
        <Kpi to="/app/decisions" label="قرارات لم تُنفَّذ" value={num(k.decisions.open + k.decisions.inProgress)} hint={`منفّذة ${num(k.decisions.implementedPct)}٪`} />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <h2 className="card-title mb-3">حالة التكليفات</h2>
          <DoughnutChart labels={taskStatuses.map((s) => TASK_STATUS_LABELS[s])} data={taskStatuses.map((s) => k.tasks.byStatus[s] ?? 0)} summary={`التكليفات: ${taskStatuses.map((s) => `${TASK_STATUS_LABELS[s]} ${k.tasks.byStatus[s] ?? 0}`).join('، ')}`} />
        </Card>
        <Card>
          <h2 className="card-title mb-3">المعوقات</h2>
          <ul className="space-y-2 text-sm">
            <li>تكليفات موقوفة بانتظار اعتماد: <b>{num(blocked.length)}</b></li>
            <li>أقدم طلب اعتماد معلّق: <b>{num(k.approvals.oldestPendingDays)} يوم</b></li>
            <li>معدات معطلة: <b>{num(k.gear.byCondition.faulty)}</b> · صيانة: <b>{num(k.gear.byCondition.maintenance)}</b></li>
            <li>مصروفات بانتظار الاعتماد: <b>{num(k.finance.pendingCount)}</b> ({money(k.finance.pendingAmount)})</li>
          </ul>
        </Card>
        <Card>
          <h2 className="card-title mb-3">أكثر المسؤولين تأخرًا</h2>
          {byOwner.length ? <ul className="space-y-1 text-sm">{byOwner.map(([id, n]) => <li key={id} className="flex justify-between"><span>{name(id)}</span><Badge tone="red">{num(n)}</Badge></li>)}</ul> : <Empty title="لا توجد تأخيرات" />}
        </Card>
        <Card className="lg:col-span-2">
          <div className="flex justify-between mb-3"><h2 className="card-title">موافقات معلّقة</h2><Link to="/app/approvals" className="link text-sm">فتح</Link></div>
          {k.approvals.pendingList.length ? <ul className="space-y-2 text-sm">{k.approvals.pendingList.slice(0, 6).map((r) => <li key={r.id} className="flex justify-between gap-2 border-b border-gold/10 pb-2"><span>{r.title}</span><span className="text-xs text-muted">{name(r.requestedBy)} · {fmtDate(r.createdAt)}</span></li>)}</ul> : <Empty title="لا توجد موافقات معلّقة" />}
        </Card>
        <Card>
          <h2 className="card-title mb-3">الاجتماعات القادمة</h2>
          <ul className="space-y-2 text-sm">{k.meetings.upcoming.slice(0, 4).map((c) => <li key={c.id}><b>{c.title}</b><div className="text-xs text-muted">{fmtDateTime(c.startAt)}</div></li>)}{!k.meetings.upcoming.length && <Empty title="لا توجد اجتماعات" />}</ul>
        </Card>
        <Card className="lg:col-span-3">
          <h2 className="card-title mb-3">الموارد: المخطط والمعتمد هذا الشهر</h2>
          <BarChart labels={['المخطط', 'المعتمد/المصروف']} series={[{ label: 'المبلغ', data: [k.finance.planned, k.finance.committed] }]} summary={`المخطط ${money(k.finance.planned)} والمعتمد ${money(k.finance.committed)}`} />
        </Card>
      </div>
    </>
  );
}

/** أمين الإعلام — the daily operations centre: team load, queues to act on, today's production. Cannot approve own work (approval centre enforces it). */
export function OperationsDashboard() {
  const { me, db } = useApp();
  const name = useNames();
  const k = computeKpis(db);
  if (!me) return null;
  const load = Object.entries(db.tasks.filter((t) => !['done', 'cancelled'].includes(t.status)).reduce<Record<string, number>>((m, t) => { m[t.responsibleId] = (m[t.responsibleId] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const toReview = db.tasks.filter((t) => t.status === 'submitted');
  const mine = db.approvals.filter((a) => a.requestedBy === me.id && ['pending', 'changes_requested'].includes(statusOf(a)));
  return (
    <>
      <PageHeader title="لوحة أمين الإعلام — مركز التشغيل" subtitle="ما يحتاج إجراءً اليوم: مراجعة التسليمات، المحتوى، التصوير، والبودكاست. الاعتماد النهائي بيد القيادة." />
      <Alerts k={k} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi to="/app/tasks" label="تسليمات بانتظار مراجعتك" value={num(toReview.length)} tone={toReview.length ? 'gold' : undefined} />
        <Kpi to="/app/cms" label="محتوى قيد المراجعة" value={num(k.content.inReview)} hint={`مجدول ${num(k.content.scheduled)} · مسودات ${num(k.content.drafts)}`} />
        <Kpi to="/app/approvals" label="طلباتي لدى القيادة" value={num(mine.length)} hint="معلّقة أو تحتاج تعديلًا" />
        <Kpi to="/app/tasks" label="متأخرة" value={num(k.tasks.overdue)} tone={k.tasks.overdue ? 'red' : undefined} />
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <div className="flex justify-between mb-3"><h2 className="card-title">تسليمات بانتظار المراجعة</h2><Link to="/app/tasks" className="link text-sm">كل المهام</Link></div>
          {toReview.length ? <ul className="space-y-2 text-sm">{toReview.slice(0, 6).map((t) => <li key={t.id} className="flex justify-between gap-2 border-b border-gold/10 pb-2"><span>{t.title}</span><span className="text-xs text-muted">{name(t.responsibleId)}</span></li>)}</ul> : <Empty title="لا توجد تسليمات معلّقة" />}
        </Card>
        <Card>
          <h2 className="card-title mb-3">حمل الفريق (مهام نشطة)</h2>
          <ul className="space-y-1 text-sm">{load.map(([id, n]) => <li key={id} className="flex justify-between"><span>{name(id)}</span><Badge tone={n > 4 ? 'red' : 'gold'}>{num(n)}</Badge></li>)}</ul>
        </Card>
        <Card>
          <h2 className="card-title mb-3">البودكاست</h2>
          <Episodes k={k} />
        </Card>
        <Card>
          <h2 className="card-title mb-3">التصوير والفعاليات</h2>
          <ul className="space-y-2 text-sm">{[...k.events.upcoming, ...db.calendar.filter((c) => c.kind === 'shoot' && new Date(c.startAt) >= new Date())].sort((a, b) => a.startAt.localeCompare(b.startAt)).slice(0, 5).map((c) => <li key={c.id}><b>{c.title}</b><div className="text-xs text-muted">{fmtDateTime(c.startAt)}</div></li>)}</ul>
        </Card>
        <Card>
          <h2 className="card-title mb-3">المعدات</h2>
          <p className="text-sm">{(['ready', 'in_use', 'maintenance', 'faulty'] as const).map((c) => `${GEAR_STATUS[c]}: ${num(k.gear.byCondition[c])}`).join(' · ')}</p>
          <p className="text-xs text-muted mt-2">حجوزات نشطة: {num(k.gear.activeReservations)}</p>
          <Link to="/app/gear" className="link text-sm">فتح المعدات</Link>
        </Card>
      </div>
    </>
  );
}
