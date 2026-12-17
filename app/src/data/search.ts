import type { DB } from './db';
import type { Account, KbArticle } from '@/core/types';
import { can } from '@/core/roles';
import { canDecide } from '@/core/approvals';
import { searchDocs, type Searchable } from '@/core/arabic';
import { visibleTasks } from '@/core/tasks';
import { visibleExpenses } from '@/core/finance';
import { visibleArchive } from '@/core/archive';
import { isPublic } from '@/core/content';

export type SearchKind = 'task' | 'approval' | 'plan' | 'content' | 'episode' | 'calendar' | 'decision' | 'kb' | 'gear' | 'archive' | 'expense' | 'message' | 'report' | 'user';
export const SEARCH_KIND_LABELS: Record<SearchKind, string> = {
  task: 'مهمة', approval: 'طلب اعتماد', plan: 'خطة', content: 'محتوى', episode: 'حلقة', calendar: 'موعد', decision: 'قرار', kb: 'الدليل', gear: 'معدة',
  archive: 'أرشيف', expense: 'مصروف', message: 'مراسلة', report: 'تقرير', user: 'عضو',
};
export interface SearchHit extends Searchable { kind: SearchKind; to: string; snippet: string }

/** KB drafts and in-review items are visible only to people who manage or review the knowledge base. */
export function visibleKb(db: DB, me: Account): KbArticle[] {
  if (!can(me, 'kb.read_internal')) return [];
  const editor = can(me, 'kb.manage') || can(me, 'kb.review');
  return db.kb.filter((a) => editor || ['approved', 'published'].includes(a.status));
}
export function visibleApprovals(db: DB, me: Account) {
  return db.approvals.filter((r) => r.requestedBy === me.id || can(me, 'approvals.view_all') || canDecide(r, me, db.accounts).ok);
}

/**
 * Global search. The candidate set is filtered by the SAME visibility rules as each module BEFORE matching,
 * so names/titles of unauthorised items are never scored, returned or leaked through counts.
 */
export function globalSearch(db: DB, me: Account | null, query: string, limit = 60): SearchHit[] {
  if (!me || me.status !== 'active' || !query.trim()) return [];
  const docs: SearchHit[] = [];
  const add = (kind: SearchKind, id: string, title: string, to: string, body = '', tags: string[] = []) => docs.push({ kind, id: `${kind}:${id}`, title, body, tags, to, snippet: body.slice(0, 120) });

  for (const t of visibleTasks(db.tasks, me)) add('task', t.id, t.title, '/app/tasks', t.description);
  if (can(me, 'approvals.view_own') || can(me, 'approvals.view_all')) for (const r of visibleApprovals(db, me)) add('approval', r.id, r.title, '/app/approvals');
  if (can(me, 'plans.view')) for (const p of db.plans) { add('plan', p.id, p.title, '/app/plans', p.objectives.join(' ')); if (p.finalReport) add('report', `plan-${p.id}`, `التقرير النهائي: ${p.title}`, '/app/plans', p.finalReport); }
  if (can(me, 'content.read_drafts')) for (const c of db.content) add('content', c.id, c.title, '/app/cms', `${c.summary} ${c.body}`);
  else for (const c of db.content) if (isPublic(c)) add('content', c.id, c.title, `/news/${c.id}`, c.summary);
  if (can(me, 'podcast.view')) for (const e of db.episodes) { add('episode', e.id, `#${e.number} ${e.title}`, '/app/podcast', `${e.topic} ${e.secretariat}`); if (e.finalReport) add('report', `ep-${e.id}`, `تقرير حلقة: ${e.title}`, '/app/podcast', e.finalReport); }
  if (can(me, 'calendar.view')) for (const c of db.calendar) { add('calendar', c.id, c.title, '/app/calendar', `${c.place} ${c.agenda.join(' ')}`); if (c.outcomeReport) add('report', `cal-${c.id}`, `تقرير: ${c.title}`, '/app/calendar', c.outcomeReport); }
  if (can(me, 'decisions.view')) for (const d of db.decisions) add('decision', d.id, d.title, '/app/decisions', d.body);
  for (const k of visibleKb(db, me)) add('kb', k.id, k.title, `/app/kb?open=${k.id}`, k.body, k.tags);
  if (can(me, 'gear.view')) for (const g of db.gear) add('gear', g.id, g.name, '/app/gear', `${g.category} ${g.location}`);
  for (const a of visibleArchive(db.archive, me)) add('archive', a.id, a.name, '/app/archive', a.folder, a.tags);
  for (const e of visibleExpenses(db.expenses, me)) add('expense', e.id, e.title, '/app/finance', e.category);
  for (const m of db.messages) if (m.to.includes(me.id) || m.from === me.id) add('message', m.id, m.subject, '/app/messages', m.body);
  if (can(me, 'users.search')) for (const u of db.accounts) if (u.status === 'active') add('user', u.id, u.name.replace('حساب تجريبي — ', ''), '/app/team', `${u.orgTitle} ${u.skills.join(' ')}`);
  return searchDocs(docs, query, limit) as SearchHit[];
}
