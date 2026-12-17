import type { ApprovalRequest, CalItem, GearItem, Task } from './types';
import type { DB } from '@/data/db';
import { statusOf } from './approvals';
import { isOverdue } from './tasks';
import { progressOf } from './podcast';

/** Pure leadership indicators computed from the data itself, so any change (task done, plan approved, expense added) moves them. */
export interface Alert { level: 'red' | 'gold'; text: string; to: string }
export interface Kpis {
  plans: { total: number; byStatus: Record<string, number>; avgProgress: number };
  tasks: { total: number; done: number; overdue: number; active: number; submitted: number; onTimePct: number; byStatus: Record<string, number>; overdueList: Task[] };
  events: { upcoming: CalItem[]; held: CalItem[]; heldWithReport: number };
  meetings: { held: number; upcoming: CalItem[]; decisions: number };
  content: { published: number; inReview: number; scheduled: number; drafts: number; last30: number; prev30: number };
  episodes: { id: string; title: string; season: number; progress: number }[];
  approvals: { pending: number; approved: number; changes: number; rejected: number; oldestPendingDays: number; pendingList: ApprovalRequest[] };
  decisions: { total: number; implemented: number; inProgress: number; open: number; implementedPct: number };
  finance: { month: string; planned: number; committed: number; paid: number; pendingCount: number; pendingAmount: number };
  gear: { byCondition: Record<GearItem['condition'], number>; activeReservations: number };
  tasksComparison: { last30Done: number; prev30Done: number };
  alerts: Alert[];
}

/** When a task last changed state: the last activity entry (every transition appends one). */
const lastAt = (x: Task) => x.activity[x.activity.length - 1]?.at ?? x.createdAt;
const count = <T,>(xs: T[], f: (x: T) => string) => xs.reduce<Record<string, number>>((m, x) => { const k = f(x); m[k] = (m[k] ?? 0) + 1; return m; }, {});
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export function computeKpis(db: DB, now = new Date()): Kpis {
  const t = now.getTime(); const D = 86_400_000;
  const within = (iso: string | undefined, from: number, to: number) => !!iso && t - new Date(iso).getTime() >= from * D && t - new Date(iso).getTime() < to * D;
  const month = now.toISOString().slice(0, 7);

  const tasks = db.tasks.filter((x) => x.status !== 'cancelled');
  const done = tasks.filter((x) => x.status === 'done');
  const overdueList = tasks.filter((x) => isOverdue(x, now));
  const doneOnTime = done.filter((x) => new Date(lastAt(x)).getTime() <= new Date(x.dueAt).getTime()).length;

  const apps = db.approvals; const st = apps.map(statusOf);
  const pendingList = apps.filter((_, i) => st[i] === 'pending');
  const oldest = pendingList.reduce((m, r) => Math.max(m, Math.floor((t - new Date(r.createdAt).getTime()) / D)), 0);

  const dec = db.decisions; const impl = dec.filter((d) => d.followUp.status === 'implemented').length;
  const events = db.calendar.filter((c) => c.kind === 'event'); const meetings = db.calendar.filter((c) => c.kind === 'meeting');
  const exp = db.expenses.filter((e) => e.date.startsWith(month));
  const pendingEx = db.expenses.filter((e) => e.status === 'pending');
  const gearBy = { ready: 0, in_use: 0, maintenance: 0, faulty: 0, retired: 0, ...count(db.gear, (g) => g.condition) } as Kpis['gear']['byCondition'];

  const k: Kpis = {
    plans: { total: db.plans.length, byStatus: count(db.plans, (p) => p.status), avgProgress: db.plans.length ? Math.round(db.plans.reduce((a, p) => a + p.progress, 0) / db.plans.length) : 0 },
    tasks: { total: tasks.length, done: done.length, overdue: overdueList.length, active: tasks.filter((x) => !['done'].includes(x.status)).length, submitted: tasks.filter((x) => x.status === 'submitted').length, onTimePct: pct(doneOnTime, done.length), byStatus: count(tasks, (x) => x.status), overdueList },
    events: { upcoming: events.filter((c) => new Date(c.startAt) >= now && c.status !== 'cancelled').sort((a, b) => a.startAt.localeCompare(b.startAt)), held: events.filter((c) => c.status === 'held'), heldWithReport: events.filter((c) => c.status === 'held' && c.outcomeReport).length },
    meetings: { held: meetings.filter((c) => c.status === 'held').length, upcoming: meetings.filter((c) => new Date(c.startAt) >= now && c.status !== 'cancelled').sort((a, b) => a.startAt.localeCompare(b.startAt)), decisions: meetings.reduce((a, c) => a + c.decisions.length, 0) },
    content: { published: db.content.filter((c) => c.status === 'published').length, inReview: db.content.filter((c) => c.status === 'in_review').length, scheduled: db.content.filter((c) => c.status === 'scheduled').length, drafts: db.content.filter((c) => c.status === 'draft').length,
      last30: db.content.filter((c) => c.status === 'published' && within(c.publishedAt, 0, 30)).length, prev30: db.content.filter((c) => c.status === 'published' && within(c.publishedAt, 30, 60)).length },
    episodes: db.episodes.map((e) => ({ id: e.id, title: e.title, season: e.season ?? 1, progress: progressOf(e) })),
    approvals: { pending: pendingList.length, approved: st.filter((s) => s === 'approved').length, changes: st.filter((s) => s === 'changes_requested').length, rejected: st.filter((s) => s === 'rejected').length, oldestPendingDays: oldest, pendingList },
    decisions: { total: dec.length, implemented: impl, inProgress: dec.filter((d) => d.followUp.status === 'in_progress').length, open: dec.filter((d) => d.followUp.status === 'open').length, implementedPct: pct(impl, dec.length) },
    finance: { month, planned: db.budget.filter((b) => b.period === month).reduce((a, b) => a + b.planned, 0), committed: exp.filter((e) => ['approved', 'paid'].includes(e.status)).reduce((a, e) => a + e.amount, 0), paid: db.expenses.filter((e) => e.status === 'paid').reduce((a, e) => a + e.amount, 0), pendingCount: pendingEx.length, pendingAmount: pendingEx.reduce((a, e) => a + e.amount, 0) },
    gear: { byCondition: gearBy, activeReservations: db.gear.reduce((a, g) => a + g.reservations.filter((r) => r.status === 'active').length, 0) },
    tasksComparison: { last30Done: done.filter((x) => within(lastAt(x), 0, 30)).length, prev30Done: done.filter((x) => within(lastAt(x), 30, 60)).length },
    alerts: [],
  };
  if (k.tasks.overdue) k.alerts.push({ level: 'red', text: `${k.tasks.overdue} تكليفًا متأخرًا`, to: '/app/tasks' });
  if (k.approvals.oldestPendingDays >= 3) k.alerts.push({ level: 'gold', text: `طلب اعتماد متأخر ${k.approvals.oldestPendingDays} أيام`, to: '/app/approvals' });
  if (k.gear.byCondition.faulty) k.alerts.push({ level: 'red', text: `${k.gear.byCondition.faulty} معدة معطلة`, to: '/app/gear' });
  if (k.finance.pendingCount) k.alerts.push({ level: 'gold', text: `${k.finance.pendingCount} مصروفًا بانتظار الاعتماد`, to: '/app/finance' });
  if (k.decisions.open) k.alerts.push({ level: 'gold', text: `${k.decisions.open} قرارًا لم يبدأ تنفيذه`, to: '/app/decisions' });
  return k;
}
