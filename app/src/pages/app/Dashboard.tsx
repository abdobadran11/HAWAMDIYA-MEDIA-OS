import { Link } from 'react-router-dom';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Card, Empty, PageHeader, Progress, Stat, STATUS_TONE } from '@/ui/kit';
import { BarChart, DoughnutChart } from '@/ui/charts';
import { fmtDate, fmtDateTime, num } from '@/ui/format';
import { visibleTasks, isOverdue, TASK_STATUS_LABELS } from '@/core/tasks';
import { pendingFor } from '@/core/approvals';
import { upcoming } from '@/core/calendar';
import { isLeadership } from '@/core/roles';
import { money, planVsActual, visibleExpenses } from '@/core/finance';
import { ROLE_LABELS } from '@/core/roles';
import { GEAR_STATUS } from '@/core/gear';
import { progressOf } from '@/core/podcast';
import { ExecutiveDashboard, OperationsDashboard, SupervisoryDashboard } from './dashboards';

export default function Dashboard() {
  const { me, db, can } = useApp();
  const name = useNames();
  if (!me) return null;
  if (me.roles.includes('secretary_general')) return <ExecutiveDashboard />;
  if (me.roles.includes('secretary_branch')) return <SupervisoryDashboard />;
  if (me.roles.includes('media_head')) return <OperationsDashboard />;
  const leader = isLeadership(me);
  const myTasks = visibleTasks(db.tasks, me);
  const overdue = myTasks.filter((t) => isOverdue(t));
  const pending = pendingFor(db.approvals, me, db.accounts);
  const mine = myTasks.filter((t) => t.assigneeIds.includes(me.id) && !['done', 'cancelled'].includes(t.status));
  const cal = upcoming(db.calendar.filter((c) => c.attendees.some((a) => a.userId === me.id) || can('calendar.manage') || leader), new Date(), 14).slice(0, 5);
  const statuses = Object.keys(TASK_STATUS_LABELS) as (keyof typeof TASK_STATUS_LABELS)[];
  const unread = db.notifications.filter((n) => n.userId === me.id && !n.read);
  const period = new Date().toISOString().slice(0, 7);
  const budgetRows = can('finance.view') ? planVsActual(db.budget, visibleExpenses(db.expenses, me), period) : [];
  const roleTitle = me.roles.map((r) => ROLE_LABELS[r]).join(' · ');
  const planStates = (['draft', 'submitted', 'approved', 'in_execution', 'closed', 'rejected'] as const).map((s) => db.plans.filter((p) => p.status === s).length);

  return (
    <>
      <PageHeader title={leader ? 'لوحة الرقابة العليا' : can('accounts.manage') ? 'لوحة أمين الإعلام' : 'لوحتي'} subtitle={`${me.name.replace('حساب تجريبي — ', '')} — ${roleTitle}`} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Stat label="موافقات بانتظارك" value={num(pending.length)} tone={pending.length ? 'gold' : undefined} />
        <Stat label="تكليفاتي النشطة" value={num(mine.length)} />
        <Stat label="مهام متأخرة" value={num(overdue.length)} tone={overdue.length ? 'red' : undefined} hint={can('tasks.view_all') ? 'على مستوى الفريق' : undefined} />
        <Stat label="إشعارات غير مقروءة" value={num(unread.length)} />
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <div className="flex justify-between items-center mb-3"><h2 className="card-title">موافقات بانتظار قرارك</h2><Link to="/app/approvals" className="link text-sm">كل الموافقات</Link></div>
          {pending.length ? <ul className="space-y-2">{pending.slice(0, 5).map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 border-b border-gold/10 pb-2"><div><div className="font-semibold">{r.title}</div><div className="text-xs text-muted">من {name(r.requestedBy)} — {fmtDate(r.createdAt)}</div></div><Link to="/app/approvals" className="btn btn-ghost">مراجعة</Link></li>))}</ul>
            : <Empty title="لا توجد موافقات بانتظارك" />}
        </Card>
        <Card>
          <h2 className="card-title mb-3">الأيام القادمة</h2>
          {cal.length ? <ul className="space-y-2 text-sm">{cal.map((c) => <li key={c.id}><div className="font-semibold">{c.title}</div><div className="text-xs text-muted">{fmtDateTime(c.startAt)} — {c.place}</div></li>)}</ul> : <Empty title="لا مواعيد قريبة" />}
        </Card>

        <Card className="lg:col-span-2">
          <div className="flex justify-between items-center mb-3"><h2 className="card-title">{can('tasks.view_all') ? 'حالة التكليفات (الفريق)' : 'تكليفاتي'}</h2><Link to="/app/tasks" className="link text-sm">فتح المهام</Link></div>
          {myTasks.length ? <div className="grid md:grid-cols-2 gap-4 items-center">
            <DoughnutChart labels={statuses.map((s) => TASK_STATUS_LABELS[s])} data={statuses.map((s) => myTasks.filter((t) => t.status === s).length)} summary={`توزيع التكليفات: ${statuses.map((s) => `${TASK_STATUS_LABELS[s]} ${myTasks.filter((t) => t.status === s).length}`).join('، ')}`} />
            <ul className="space-y-2 text-sm">{mine.slice(0, 4).map((t) => <li key={t.id}><div className="flex justify-between"><span className="font-semibold">{t.title}</span><Badge tone={STATUS_TONE[t.status]}>{TASK_STATUS_LABELS[t.status]}</Badge></div><Progress value={t.progress} /></li>)}</ul>
          </div> : <Empty title="لا توجد تكليفات" />}
        </Card>
        <Card>
          <h2 className="card-title mb-3">الإشعارات الأخيرة</h2>
          {unread.length ? <ul className="space-y-2 text-sm">{unread.slice(0, 4).map((n) => <li key={n.id}><div className="font-semibold">{n.title}</div><div className="text-xs text-muted">{n.body}</div></li>)}</ul> : <Empty title="لا جديد" />}
        </Card>

        {(leader || can('plans.view')) && (
          <Card>
            <h2 className="card-title mb-3">الخطط</h2>
            <BarChart labels={['مسودة', 'مرفوعة', 'معتمدة', 'قيد التنفيذ', 'مغلقة', 'مرفوضة']} series={[{ label: 'عدد الخطط', data: planStates }]} summary={`الخطط حسب الحالة: ${planStates.join('، ')}`} />
          </Card>
        )}
        {can('finance.view') && (
          <Card className="lg:col-span-2">
            <h2 className="card-title mb-3">المخطط والفعلي هذا الشهر</h2>
            <BarChart labels={budgetRows.map((r) => r.category)} series={[{ label: 'مخطط', data: budgetRows.map((r) => r.planned) }, { label: 'فعلي (معتمد/مصروف)', data: budgetRows.map((r) => r.actual) }]} summary={budgetRows.map((r) => `${r.category}: مخطط ${money(r.planned)} فعلي ${money(r.actual)}`).join('؛ ')} />
          </Card>
        )}
        {can('podcast.view') && (
          <Card>
            <div className="flex justify-between items-center mb-3"><h2 className="card-title">البودكاست</h2><Link to="/app/podcast" className="link text-sm">فتح</Link></div>
            <ul className="space-y-3 text-sm">{db.episodes.slice(0, 3).map((e) => <li key={e.id}><div className="font-semibold">{e.title}</div><Progress value={progressOf(e)} label={`تقدم ${e.title}`} /></li>)}</ul>
          </Card>
        )}
        {leader && (
          <Card className="lg:col-span-3">
            <h2 className="card-title mb-3">القرارات والتوجيهات الأخيرة ومتابعة تنفيذها</h2>
            {db.decisions.length ? <ul className="space-y-2 text-sm">{[...db.decisions].reverse().slice(0, 4).map((d) => <li key={d.id} className="flex justify-between gap-2"><span>{d.title} <span className="text-xs text-muted">— {name(d.issuedBy)} {fmtDate(d.issuedAt)}</span></span><Badge tone={STATUS_TONE[d.followUp.status]}>{d.followUp.status === 'implemented' ? 'نُفّذ' : d.followUp.status === 'in_progress' ? 'قيد التنفيذ' : 'مفتوح'}</Badge></li>)}</ul> : <Empty title="لا قرارات بعد" />}
            <div className="mt-3"><Link to="/app/reports" className="btn btn-gold">التقارير القيادية</Link></div>
          </Card>
        )}
        {can('gear.view') && !leader && (
          <Card>
            <h2 className="card-title mb-3">المعدات</h2>
            <p className="text-sm">{(['ready', 'in_use', 'maintenance', 'faulty'] as const).map((c) => `${GEAR_STATUS[c]}: ${num(db.gear.filter((g) => g.condition === c).length)}`).join(' · ')}</p>
          </Card>
        )}
        {can('accounts.review') && db.joinRequests.some((j) => j.status === 'pending') && (
          <Card><h2 className="card-title mb-2">طلبات انضمام</h2><p className="text-sm text-muted mb-3">{num(db.joinRequests.filter((j) => j.status === 'pending').length)} طلب بانتظار المراجعة.</p><Link to="/app/admin" className="btn btn-gold">مراجعة</Link></Card>
        )}
      </div>
    </>
  );
}
