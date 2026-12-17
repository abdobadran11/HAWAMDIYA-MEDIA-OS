// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, seedUsers, U, type Harness } from './harness';

let h: Harness;
const rec = (role: 'anon' | 'authenticated', who: keyof typeof U | null, metric: string, subject?: string) =>
  h.q(role, who ? U[who] : null, `select public.record_analytics($1, $2)`, [metric, subject ?? '']);
const total = async (metric: string) => Number((await h.owner(`select coalesce(sum(views),0)::int n from public.analytics_daily where metric=$1`, [metric]))[0].n);

beforeAll(async () => {
  h = await makeDb(); await seedUsers(h);
  // seeding fixtures directly: the publish-approval guards are exercised in cms.test.ts, not here
  await h.owner(`alter table public.app_docs disable trigger user`);
  await h.owner(`insert into public.app_docs (collection, id, owner_id, data) values ('content', 'pub1', '${U.mh}', '{"status":"published","type":"news","title":"خبر"}'), ('content', 'draft1', '${U.mh}', '{"status":"draft","type":"news","title":"مسودة"}')`);
});

describe('0011 record_analytics — what may be counted', () => {
  it('anonymous visitors can count a visit, a route category and a published item', async () => {
    expect((await rec('anon', null, 'visits')).error).toBeUndefined();
    expect((await rec('anon', null, 'page_views', 'news')).error).toBeUndefined();
    expect((await rec('anon', null, 'content_views', 'pub1')).error).toBeUndefined();
    expect(await total('visits')).toBe(1); expect(await total('page_views')).toBe(1); expect(await total('content_views')).toBe(1);
  });
  it('the same day accumulates in one row (no per-event rows, no timestamps)', async () => {
    await rec('anon', null, 'page_views', 'news'); await rec('authenticated', 'm1', 'page_views', 'news');
    const rows = await h.owner(`select views::int v from public.analytics_daily where metric='page_views' and subject='news'`);
    expect(rows).toHaveLength(1); expect(rows[0].v).toBe(3);
    const cols = (await h.owner(`select column_name from information_schema.columns where table_schema='public' and table_name='analytics_daily' order by 1`)).map((r) => r.column_name);
    expect(cols).toEqual(['day', 'metric', 'subject', 'views']);    // nothing that could identify a person or device
  });
  it('rejects unknown metrics, free-text subjects, unpublished or non-existent items', async () => {
    expect((await rec('anon', null, 'clicks')).error).toMatch(/unknown metric/);
    expect((await rec('anon', null, 'page_views', '/app/admin?email=a@b.c')).error).toMatch(/unknown route category/);
    expect((await rec('anon', null, 'page_views', 'secret-page')).error).toMatch(/unknown route category/);
    expect((await rec('anon', null, 'visits', 'x')).error).toMatch(/no subject/);
    expect((await rec('anon', null, 'content_views', 'draft1')).error).toMatch(/not a published item/);
    expect((await rec('anon', null, 'content_views', 'nope')).error).toMatch(/not a published item/);
    expect((await rec('anon', null, 'content_views', "x'; drop table users;--")).error).toMatch(/not a published item/);
  });
  it('the raw tables are unreachable for every client role', async () => {
    for (const [role, who] of [['anon', null], ['authenticated', 'sg'], ['authenticated', 'mh']] as const) {
      expect((await h.q(role, who ? U[who] : null, `select * from public.analytics_daily`)).error).toMatch(/permission denied/);
      expect((await h.q(role, who ? U[who] : null, `insert into public.analytics_daily (day, metric, subject, views) values (current_date, 'visits', '', 1000000)`)).error).toMatch(/permission denied/);
      expect((await h.q(role, who ? U[who] : null, `update public.analytics_daily set views = 0`)).error).toMatch(/permission denied/);
      expect((await h.q(role, who ? U[who] : null, `select * from public.analytics_budget`)).error).toMatch(/permission denied/);
    }
  });
  it('a script cannot inflate beyond the per-minute cap', async () => {
    const before = await total('visits');
    for (let i = 0; i < 20; i++) await h.owner(`select public.record_analytics('visits')`);   // well under the cap
    expect(await total('visits')).toBe(before + 20);
    await h.owner(`insert into public.analytics_budget (minute, n) values (date_trunc('minute', now()), 600) on conflict (minute) do update set n = 600`);
    await rec('anon', null, 'visits'); await rec('anon', null, 'visits');
    expect(await total('visits')).toBe(before + 20);   // dropped silently
    await h.owner(`delete from public.analytics_budget`);
  });
});

describe('0011 reading', () => {
  it('public_counters gives totals only and is readable by anon', async () => {
    const r = await h.q('anon', null, `select * from public.public_counters`);
    expect(r.error).toBeUndefined(); expect(r.rows).toHaveLength(1);
    expect(Object.keys(r.rows[0]).sort()).toEqual(['content_views', 'members', 'page_views', 'visits']);
    expect(Number(r.rows[0].members)).toBeGreaterThan(0);
  });
  it('analytics_summary needs reports.view and a sane range', async () => {
    const q = (who: keyof typeof U | null, role: 'anon' | 'authenticated' = 'authenticated') => h.q(role, who ? U[who] : null, `select * from public.analytics_summary(current_date - 1, current_date + 1)`);
    expect((await q('mh')).rows.length).toBeGreaterThan(0);
    expect((await q('sg')).error).toBeUndefined();
    expect((await q('tr')).error).toMatch(/reports\.view required/);
    expect((await q('pend')).error).toMatch(/reports\.view required/);
    expect((await q(null, 'anon')).error).toMatch(/permission denied/);
    expect((await h.q('authenticated', U.mh, `select * from public.analytics_summary(current_date - 400, current_date)`)).error).toMatch(/range/);
    expect((await h.q('authenticated', U.mh, `select * from public.analytics_summary(current_date, current_date - 1)`)).error).toMatch(/range/);
  });
});

describe('0011 rollback', () => {
  it('keeps the counted data in a renamed table and removes every entry point', async () => {
    const hh = await makeDb(); await hh.owner(`select public.record_analytics('visits')`);
    await hh.db.exec(readSql('rollback/20261217000011_down.sql'));
    const gone = await hh.owner(`select to_regclass('public.analytics_daily') a, to_regclass('public.analytics_daily_rolled_back') b, to_regproc('public.record_analytics') f`);
    expect(gone[0].a).toBeNull(); expect(gone[0].b).not.toBeNull(); expect(gone[0].f).toBeNull();
    expect(Number((await hh.owner(`select sum(views)::int n from public.analytics_daily_rolled_back`))[0].n)).toBe(1);
    expect((await hh.q('anon', null, `select * from public.public_counters`)).error).toMatch(/does not exist/);
  });
});
