import { describe, expect, it } from 'vitest';
import { callsFor, classifyPath, counterFromRow, summarize, COLLECTOR_PROVIDES, type SessionFlag } from '@/core/analytics';
import { setAnalyticsClient, trackNavigation } from '@/data/analyticsClient';
import { COUNTER_LABELS, type CounterKey } from '@/core/site';

const mem = (): SessionFlag & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

describe('classifyPath — what may be counted', () => {
  it('public routes map to a fixed category, ids only for news/events/podcast', () => {
    expect(classifyPath('#/')).toEqual({ category: 'home', contentId: undefined });
    expect(classifyPath('/news')).toEqual({ category: 'news', contentId: undefined });
    expect(classifyPath('#/news/abc-12')).toEqual({ category: 'news', contentId: 'abc-12' });
    expect(classifyPath('#/podcast/ep1?utm=x#frag')).toEqual({ category: 'podcast', contentId: 'ep1' });
    expect(classifyPath('/something-unknown')?.category).toBe('other');
  });
  it('internal pages are never counted, whatever follows', () => {
    for (const p of ['#/app', '#/app/admin', '/login', '/login?email=a@b.c', '#/invite/xyz', '/app/finance/1']) expect(classifyPath(p)).toBeNull();
  });
  it('query strings and fragments never reach the subject; malformed ids are dropped', () => {
    expect(classifyPath('/news/<script>')?.contentId).toBeUndefined();
    expect(classifyPath('/news/' + 'a'.repeat(65))?.contentId).toBeUndefined();
    expect(JSON.stringify(callsFor('/news/a?email=x@y.z', mem()))).not.toMatch(/email|@/);
  });
});

describe('callsFor — one visit per session, nothing on Do-Not-Track or internal pages', () => {
  it('counts the visit once, page views every time', () => {
    const s = mem();
    expect(callsFor('#/', s).map((c) => c.metric)).toEqual(['visits', 'page_views']);
    expect(callsFor('#/news/n1', s).map((c) => c.metric)).toEqual(['page_views', 'content_views']);
    expect(callsFor('#/news', s).map((c) => c.metric)).toEqual(['page_views']);
  });
  it('sends nothing for Do-Not-Track, internal pages, or when storage is blocked (no visit is invented)', () => {
    expect(callsFor('#/', mem(), { doNotTrack: true })).toEqual([]);
    expect(callsFor('#/app/admin', mem())).toEqual([]);
    const blocked: SessionFlag = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(callsFor('#/news', blocked).map((c) => c.metric)).toEqual(['page_views']);
  });
});

describe('trackNavigation — never breaks the page and never sends without a client', () => {
  it('Preview (no client): nothing is sent', async () => { setAnalyticsClient(null); expect(await trackNavigation('#/', mem())).toBe(0); });
  it('sends only metric+subject; errors and rejections are swallowed', async () => {
    const sent: unknown[] = [];
    setAnalyticsClient({ rpc: (fn, args) => { sent.push([fn, args]); return Promise.resolve({ error: null }); } });
    expect(await trackNavigation('#/news/n1', mem())).toBe(3);
    expect(sent).toEqual([['record_analytics', { p_metric: 'visits', p_subject: '' }], ['record_analytics', { p_metric: 'page_views', p_subject: 'news' }], ['record_analytics', { p_metric: 'content_views', p_subject: 'n1' }]]);
    setAnalyticsClient({ rpc: () => Promise.reject(new Error('offline')) });
    await expect(trackNavigation('#/', mem())).resolves.toBe(0);
    setAnalyticsClient({ rpc: () => Promise.resolve({ error: { message: 'x' } }) });
    expect(await trackNavigation('#/', mem())).toBe(0);
    setAnalyticsClient(null);
  });
});

describe('counters — only what a collector can honestly provide', () => {
  const row = { visits: '120', page_views: 400, content_views: '33', members: 7 };
  it('maps the public_counters row; unique visitors and "online" stay unavailable', () => {
    expect(counterFromRow('visits', row)).toBe(120); expect(counterFromRow('views', row)).toBe(33); expect(counterFromRow('members', row)).toBe(7);
    expect(counterFromRow('visitors', row)).toBeUndefined(); expect(counterFromRow('online', row)).toBeUndefined();
    expect(counterFromRow('visits', null)).toBeUndefined();
    expect(counterFromRow('visits', { ...row, visits: -5 })).toBeUndefined(); expect(counterFromRow('visits', { ...row, visits: 'x' })).toBeUndefined();
  });
  it('every counter key is classified', () => { for (const k of Object.keys(COUNTER_LABELS) as CounterKey[]) expect(typeof COLLECTOR_PROVIDES[k]).toBe('boolean'); });
});

describe('summarize', () => {
  it('aggregates daily rows without any per-person data', () => {
    const s = summarize([
      { day: '2026-12-02', metric: 'page_views', subject: 'news', views: 5 }, { day: '2026-12-01', metric: 'page_views', subject: 'home', views: 3 },
      { day: '2026-12-01', metric: 'visits', subject: '', views: 2 }, { day: '2026-12-01', metric: 'content_views', subject: 'a', views: 4 }, { day: '2026-12-02', metric: 'content_views', subject: 'b', views: 9 },
    ]);
    expect(s.totals).toEqual({ visits: 2, page_views: 8, content_views: 13 });
    expect(s.byCategory).toEqual({ news: 5, home: 3 }); expect(s.byDay.map((d) => d.day)).toEqual(['2026-12-01', '2026-12-02']);
    expect(s.topItems[0]).toEqual({ id: 'b', views: 9 });
  });
});
