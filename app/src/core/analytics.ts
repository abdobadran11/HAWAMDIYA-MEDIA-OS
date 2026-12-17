import type { CounterKey } from './site';

/**
 * Privacy-preserving aggregate analytics — pure rules, mirrored by supabase migration 0011.
 * We count events, not people: a visit (one browsing session), a page view by ROUTE CATEGORY, a view of a PUBLISHED item.
 * Never collected: IP, user agent, cookies or persistent ids, geolocation, referrer, user id, time of day. Internal pages
 * (/app, /login, /invite) are never counted. The numbers are approximate by design and are not an audit trail.
 */
export const ROUTE_CATEGORIES = ['home', 'news', 'events', 'podcast', 'gallery', 'about', 'links', 'other'] as const;
export type RouteCategory = (typeof ROUTE_CATEGORIES)[number];

export type AnalyticsCall = { metric: 'visits'; subject: '' } | { metric: 'page_views'; subject: RouteCategory } | { metric: 'content_views'; subject: string };

const PUBLIC_FIRST: Record<string, RouteCategory> = {
  '': 'home', news: 'news', events: 'events', podcast: 'podcast', gallery: 'gallery', videos: 'gallery', documents: 'links', about: 'about',
  org: 'about', directory: 'about', calendar: 'events', stats: 'other',
};
const NEVER = new Set(['app', 'login', 'invite']);
const ID_OK = /^[A-Za-z0-9_-]{1,64}$/;

/** `#/news/abc?x=1` or `/news/abc` → what may be counted, or null when the page must not be counted at all. Query strings are discarded. */
export function classifyPath(path: string): { category: RouteCategory; contentId?: string } | null {
  const clean = path.replace(/^#/, '').split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
  const [first = '', second] = clean.split('/');
  if (NEVER.has(first)) return null;
  const category = PUBLIC_FIRST[first] ?? 'other';
  const detail = (first === 'news' || first === 'events' || first === 'podcast') && second && ID_OK.test(second) ? second : undefined;
  return { category, contentId: detail };
}

export interface SessionFlag { getItem(k: string): string | null; setItem(k: string, v: string): void }
const VISIT_KEY = 'hmos.analytics.visit';
/** The calls to send for one navigation. The visit is counted once per browsing session (a flag in sessionStorage, which dies with the tab and identifies nobody). */
export function callsFor(path: string, session: SessionFlag | null, opts: { doNotTrack?: boolean } = {}): AnalyticsCall[] {
  if (opts.doNotTrack) return [];
  const c = classifyPath(path); if (!c) return [];
  const calls: AnalyticsCall[] = [];
  let first = false;
  try { if (session && !session.getItem(VISIT_KEY)) { session.setItem(VISIT_KEY, '1'); first = true; } } catch { /* storage blocked: no visit is counted rather than counting every page */ }
  if (first) calls.push({ metric: 'visits', subject: '' });
  calls.push({ metric: 'page_views', subject: c.category });
  if (c.contentId) calls.push({ metric: 'content_views', subject: c.contentId });
  return calls;
}

/** Which public counters a collector can honestly provide. Unique visitors and "online now" would need identifiers or presence tracking, so they are not offered as real. */
export const COLLECTOR_PROVIDES: Record<CounterKey, boolean> = { visits: true, views: true, members: true, visitors: false, online: false, news: true, events: true, episodes: true };
export interface PublicCountersRow { visits: number | string; page_views: number | string; content_views: number | string; members: number | string }
/** Maps the public_counters view to counter values. Returns undefined for a counter that cannot be provided honestly. */
export function counterFromRow(key: CounterKey, row: PublicCountersRow | null): number | undefined {
  if (!row || !COLLECTOR_PROVIDES[key]) return undefined;
  const n = (v: number | string) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : undefined; };
  switch (key) { case 'visits': return n(row.visits); case 'views': return n(row.content_views); case 'members': return n(row.members); default: return undefined; }
}

export interface DailyRow { day: string; metric: 'visits' | 'page_views' | 'content_views'; subject: string; views: number }
/** Report-side aggregation of the daily rows returned by analytics_summary(). */
export function summarize(rows: DailyRow[]) {
  const totals = { visits: 0, page_views: 0, content_views: 0 };
  const byCategory: Partial<Record<RouteCategory, number>> = {}; const byDay = new Map<string, number>(); const byItem = new Map<string, number>();
  for (const r of rows) {
    totals[r.metric] += r.views;
    if (r.metric === 'page_views') { byCategory[r.subject as RouteCategory] = (byCategory[r.subject as RouteCategory] ?? 0) + r.views; byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.views); }
    if (r.metric === 'content_views') byItem.set(r.subject, (byItem.get(r.subject) ?? 0) + r.views);
  }
  return { totals, byCategory, byDay: [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, views]) => ({ day, views })), topItems: [...byItem].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 10).map(([id, views]) => ({ id, views })) };
}
