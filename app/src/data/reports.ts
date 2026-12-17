import type { DB } from './db';
import type { Account } from '@/core/types';
import { can } from '@/core/roles';
import { visibleTasks, isOverdue, TASK_STATUS_LABELS } from '@/core/tasks';
import { money, planVsActual, visibleBudget, visibleExpenses } from '@/core/finance';
import { statusOf } from '@/core/approvals';
import { progressOf, episodeCost } from '@/core/podcast';
import { GEAR_STATUS } from '@/core/gear';
import { visibleApprovals } from './search';

export type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly';
export const PERIOD_LABELS: Record<ReportPeriod, string> = { daily: 'يومي', weekly: 'أسبوعي', monthly: 'شهري', yearly: 'سنوي' };
export const REPORT_KINDS = {
  tasks_done: 'المهام المكتملة', tasks_late: 'الأعمال المتأخرة', tasks_current: 'الأعمال الحالية', tasks_future: 'الأعمال المستقبلية',
  plans: 'الخطط (المعتمدة والمنتظرة)', events: 'نتائج الفعاليات', meetings: 'الاجتماعات والحضور', podcast: 'حلقات البودكاست والإنتاج',
  decisions: 'القرارات والتوجيهات', approvals: 'الموافقات', expenses: 'المصروفات', budget: 'الميزانية: المخطط والفعلي', gear: 'المعدات',
} as const;
export type ReportKind = keyof typeof REPORT_KINDS;

const NEEDS: Partial<Record<ReportKind, Parameters<typeof can>[1]>> = { expenses: 'finance.view', budget: 'finance.view', decisions: 'decisions.view', gear: 'gear.view', podcast: 'podcast.view', plans: 'plans.view', meetings: 'calendar.view', events: 'calendar.view' };
export const allowedReports = (me: Account | null): ReportKind[] => (!me || !can(me, 'reports.view') ? [] : (Object.keys(REPORT_KINDS) as ReportKind[]).filter((k) => !NEEDS[k] || can(me, NEEDS[k]!)));

export function periodRange(p: ReportPeriod, now = new Date()): { from: Date; to: Date } {
  const to = new Date(now); const from = new Date(now);
  if (p === 'daily') from.setHours(0, 0, 0, 0); else if (p === 'weekly') from.setDate(from.getDate() - 7); else if (p === 'monthly') from.setMonth(from.getMonth() - 1); else from.setFullYear(from.getFullYear() - 1);
  return { from, to };
}
export interface Report { title: string; head: string[]; rows: (string | number)[][]; summary: string }
const d10 = (iso?: string) => (iso ? iso.slice(0, 10) : '');

/** Reports contain only what the viewer may already see in the modules; unauthorised kinds return an empty report. */
export function buildReport(db: DB, me: Account | null, kind: ReportKind, period: ReportPeriod, now = new Date()): Report {
  const title = `${REPORT_KINDS[kind]} — ${PERIOD_LABELS[period]}`;
  if (!me || !allowedReports(me).includes(kind)) return { title, head: [], rows: [], summary: 'غير مصرح بهذا التقرير' };
  const { from, to } = periodRange(period, now); const inR = (iso?: string) => !!iso && new Date(iso) >= from && new Date(iso) <= to;
  const nm = (id?: string) => db.accounts.find((a) => a.id === id)?.name.replace('حساب تجريبي — ', '') ?? '—';
  const tasks = visibleTasks(db.tasks, me);
  let head: string[] = []; let rows: (string | number)[][] = [];
  switch (kind) {
    case 'tasks_done': { const l = tasks.filter((t) => t.status === 'done' && inR(t.activity.at(-1)?.at)); head = ['المهمة', 'المكلَّف', 'الموعد', 'اكتملت']; rows = l.map((t) => [t.title, t.assigneeIds.map(nm).join('، '), d10(t.dueAt), d10(t.activity.at(-1)?.at)]); break; }
    case 'tasks_late': { const l = tasks.filter((t) => isOverdue(t, now)); head = ['المهمة', 'المكلَّف', 'الموعد', 'الحالة']; rows = l.map((t) => [t.title, t.assigneeIds.map(nm).join('، '), d10(t.dueAt), TASK_STATUS_LABELS[t.status]]); break; }
    case 'tasks_current': { const l = tasks.filter((t) => !['done', 'cancelled'].includes(t.status)); head = ['المهمة', 'المكلَّف', 'الحالة', 'الإنجاز %']; rows = l.map((t) => [t.title, t.assigneeIds.map(nm).join('، '), TASK_STATUS_LABELS[t.status], t.progress]); break; }
    case 'tasks_future': { const l = tasks.filter((t) => !['done', 'cancelled'].includes(t.status) && new Date(t.dueAt) > now); head = ['المهمة', 'المكلَّف', 'الموعد']; rows = l.map((t) => [t.title, t.assigneeIds.map(nm).join('، '), d10(t.dueAt)]); break; }
    case 'plans': head = ['الخطة', 'النوع', 'الحالة', 'الإنجاز %', 'التكلفة']; rows = db.plans.map((p) => [p.title, p.period, p.status, p.progress, p.cost]); break;
    case 'events': { const l = db.calendar.filter((c) => c.kind === 'event' && (inR(c.startAt) || c.outcomeReport)); head = ['الفعالية', 'التاريخ', 'الحالة', 'تقرير النتائج']; rows = l.map((c) => [c.title, d10(c.startAt), c.status, c.outcomeReport ?? 'لم يُعد بعد']); break; }
    case 'meetings': { const l = db.calendar.filter((c) => c.kind === 'meeting' && inR(c.startAt)); head = ['الاجتماع', 'التاريخ', 'المدعوون', 'الحضور الفعلي', 'قرارات']; rows = l.map((c) => [c.title, d10(c.startAt), c.attendees.length, c.attendees.filter((a) => a.attended).length, c.decisions.length]); break; }
    case 'podcast': head = ['الحلقة', 'الأمانة', 'الإنجاز %', 'التكلفة']; rows = db.episodes.map((e) => [`#${e.number} ${e.title}`, e.secretariat, progressOf(e), episodeCost(e)]); break;
    case 'decisions': head = ['القرار', 'النوع', 'التاريخ', 'المتابعة']; rows = db.decisions.map((x) => [x.title, x.kind === 'decision' ? 'قرار' : 'توجيه', d10(x.issuedAt), x.followUp.status]); break;
    case 'approvals': head = ['الطلب', 'الحالة', 'التاريخ']; rows = visibleApprovals(db, me).map((r) => [r.title, statusOf(r), d10(r.createdAt)]); break;
    case 'expenses': head = ['البند', 'التصنيف', 'المبلغ', 'الحالة', 'التاريخ']; rows = visibleExpenses(db.expenses, me).filter((e) => inR(e.date)).map((e) => [e.title, e.category, e.amount, e.status, d10(e.date)]); break;
    case 'budget': { const per = now.toISOString().slice(0, 7); head = ['التصنيف', 'المخطط', 'الفعلي', 'الفرق']; rows = planVsActual(visibleBudget(db.budget, me), visibleExpenses(db.expenses, me), per).map((r) => [r.category, r.planned, r.actual, r.variance]); break; }
    case 'gear': head = ['المعدة', 'التصنيف', 'الحالة', 'الموقع']; rows = db.gear.map((g) => [g.name, g.category, GEAR_STATUS[g.condition], g.location]); break;
  }
  const sum = ['expenses', 'budget'].includes(kind) ? ` — الإجمالي ${money(rows.reduce((a, r) => a + (Number(r[kind === 'expenses' ? 2 : 2]) || 0), 0))}` : '';
  return { title, head, rows, summary: `${rows.length} سجل${sum}` };
}
