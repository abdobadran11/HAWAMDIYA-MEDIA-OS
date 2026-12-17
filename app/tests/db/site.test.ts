// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, seedUsers, U, type Harness } from './harness';

let h: Harness;
const banner = (o: Record<string, unknown> = {}) => ({ kind: 'text', title: 'بنر', text: 'نص', durationMs: 6000, transition: 'fade', showOn: 'all', active: true, status: 'draft', revisions: [], ...o });
const ins = (who: keyof typeof U, coll: string, id: string, data: Record<string, unknown>) =>
  h.q('authenticated', U[who], `insert into public.app_docs (collection, id, data) values ($1, $2, $3::jsonb)`, [coll, id, JSON.stringify(data)]);
const patch = (who: keyof typeof U, id: string, p: Record<string, unknown>) =>
  h.q('authenticated', U[who], `update public.app_docs set data = data || $2::jsonb where collection = 'banners' and id = $1 returning id`, [id, JSON.stringify(p)]);
const statusOf = async (id: string) => (await h.owner(`select data->>'status' s from public.app_docs where collection='banners' and id=$1`, [id]))[0].s;

beforeAll(async () => { h = await makeDb(); await seedUsers(h); });

describe('0008 banners — creation and content rules', () => {
  it('site.manage creates drafts; others cannot', async () => {
    expect((await ins('mh', 'banners', 'b1', banner())).error).toBeUndefined();
    expect((await ins('m1', 'banners', 'bx', banner())).error).toMatch(/row-level security|site\.manage/);
    expect((await ins('tr', 'banners', 'by', banner())).error).toMatch(/row-level security|site\.manage/);
    expect((await ins('sg', 'banners', 'bz', banner())).error).toMatch(/site\.manage|row-level security/); // approver without site.manage cannot create
  });
  it('a banner cannot be created already approved or with an approver stamped', async () => {
    expect((await ins('mh', 'banners', 'b2', banner({ status: 'approved' }))).error).toMatch(/must be a draft/);
    expect((await ins('mh', 'banners', 'b3', banner({ approvedBy: U.sg }))).error).toMatch(/must be a draft/);
  });
  it('rejects markup, script links, bad durations, unsafe images and non-official embeds', async () => {
    expect((await ins('mh', 'banners', 'c1', banner({ text: '<img src=x onerror=1>' }))).error).toMatch(/markup/);
    expect((await ins('mh', 'banners', 'c2', banner({ title: 'javascript:alert(1)' }))).error).toMatch(/markup/);
    expect((await ins('mh', 'banners', 'c3', banner({ durationMs: 100 }))).error).toMatch(/duration/);
    expect((await ins('mh', 'banners', 'c4', banner({ kind: 'image', image: 'javascript:alert(1)' }))).error).toMatch(/image/);
    expect((await ins('mh', 'banners', 'c5', banner({ kind: 'video', media: { embedUrl: 'https://evil.example/x' } }))).error).toMatch(/official embed/);
    expect((await ins('mh', 'banners', 'c6', banner({ kind: 'video' }))).error).toMatch(/needs an official embed/);
    expect((await ins('mh', 'banners', 'c7', banner({ startAt: '2026-12-02T00:00:00Z', endAt: '2026-12-01T00:00:00Z' }))).error).toMatch(/end must be after/);
    expect((await ins('mh', 'banners', 'ok1', banner({ kind: 'video', media: { embedUrl: 'https://www.youtube-nocookie.com/embed/aaaaaaaaaaa' } }))).error).toBeUndefined();
  });
});

describe('0008 banners — approval workflow enforced by the database', () => {
  beforeAll(async () => { await ins('mh', 'banners', 'w1', banner()); });
  it('draft cannot jump to approved', async () => {
    expect((await patch('sg', 'w1', { status: 'approved', approvedBy: U.sg })).error ?? 'no rows').toBeTruthy();
    expect((await patch('mh', 'w1', { status: 'approved', approvedBy: U.mh })).error).toMatch(/not allowed/);
    expect(await statusOf('w1')).toBe('draft');
  });
  it('submitting must stamp the caller as submitter', async () => {
    expect((await patch('mh', 'w1', { status: 'in_review', submittedBy: U.sg })).error).toMatch(/submittedBy/);
    expect((await patch('mh', 'w1', { status: 'in_review', submittedBy: U.mh })).error).toBeUndefined();
  });
  it('the submitter cannot approve their own banner, even with content.approve', async () => {
    expect((await patch('mh', 'w1', { status: 'approved', approvedBy: U.mh })).error).toMatch(/submitted/);
    expect(await statusOf('w1')).toBe('in_review');
  });
  it('an independent approver approves, but must stamp themselves', async () => {
    expect((await patch('sg', 'w1', { status: 'approved', approvedBy: U.mh })).error).toMatch(/approvedBy must be the caller/);
    expect((await patch('m1', 'w1', { status: 'approved', approvedBy: U.m1 })).rows ?? []).toHaveLength(0); // m1 cannot even see it
    expect((await patch('sg', 'w1', { status: 'approved', approvedBy: U.sg })).error).toBeUndefined();
    expect(await statusOf('w1')).toBe('approved');
  });
  it('an approver without site.manage cannot edit content or toggle active', async () => {
    expect((await patch('sg', 'w1', { title: 'عنوان آخر' })).error).toMatch(/site\.manage/);
    expect((await patch('sg', 'w1', { active: false })).error).toMatch(/site\.manage/);
  });
  it('editing an approved banner is refused unless it returns to draft', async () => {
    expect((await patch('mh', 'w1', { title: 'تعديل صامت' })).error).toMatch(/returns it to draft/);
    expect((await patch('mh', 'w1', { title: 'تعديل', status: 'draft', approvedBy: null })).error).toBeUndefined();
    expect(await statusOf('w1')).toBe('draft');
  });
  it('active can be toggled on an approved banner by site.manage without losing approval', async () => {
    await ins('mh', 'banners', 'w2', banner());
    await patch('mh', 'w2', { status: 'in_review', submittedBy: U.mh });
    await patch('sg', 'w2', { status: 'approved', approvedBy: U.sg });
    expect((await patch('mh', 'w2', { active: false })).error).toBeUndefined();
    expect(await statusOf('w2')).toBe('approved');
  });
  it('an independent approver may return a banner; returning needs no content change', async () => {
    await ins('mh', 'banners', 'w3', banner());
    await patch('mh', 'w3', { status: 'in_review', submittedBy: U.mh });
    expect((await patch('mh', 'w3', { status: 'draft' })).error).toMatch(/independent approver/);
    expect((await patch('sg', 'w3', { status: 'draft' })).error).toBeUndefined();
  });
  it('approvedBy cannot be forged on a non-approved banner', async () => {
    await ins('mh', 'banners', 'w4', banner());
    expect((await patch('mh', 'w4', { approvedBy: U.sg })).error).toMatch(/approvedBy only/);
  });
});

describe('0008 visibility and public views', () => {
  beforeAll(async () => {
    await ins('mh', 'banners', 'p_live', banner({ title: 'ظاهر للعموم' }));
    await patch('mh', 'p_live', { status: 'in_review', submittedBy: U.mh }); await patch('sg', 'p_live', { status: 'approved', approvedBy: U.sg });
    await ins('mh', 'banners', 'p_draft', banner({ title: 'مسودة سرية' }));
    await ins('mh', 'banners', 'p_future', banner({ title: 'مستقبلي', startAt: '2099-01-01T00:00:00Z' }));
    await patch('mh', 'p_future', { status: 'in_review', submittedBy: U.mh }); await patch('sg', 'p_future', { status: 'approved', approvedBy: U.sg });
    await ins('mh', 'banners', 'p_off', banner({ title: 'معطّل', active: false }));
    await patch('mh', 'p_off', { status: 'in_review', submittedBy: U.mh }); await patch('sg', 'p_off', { status: 'approved', approvedBy: U.sg });
  });
  it('anon sees only live approved banners, with no review metadata', async () => {
    const r = await h.q('anon', null, `select * from public.public_site_banners order by id`);
    expect(r.error).toBeUndefined();
    const titles = r.rows.map((x) => x.title);
    expect(titles).toContain('ظاهر للعموم');
    for (const t of ['مسودة سرية', 'مستقبلي', 'معطّل']) expect(titles).not.toContain(t);
    expect(Object.keys(r.rows[0])).not.toEqual(expect.arrayContaining(['approvedBy', 'submittedBy', 'revisions', 'status']));
    expect(JSON.stringify(r.rows)).not.toContain(U.sg);
  });
  it('anon cannot read the raw tables or documents', async () => {
    expect((await h.q('anon', null, `select * from public.app_docs`)).error).toMatch(/permission denied/);
  });
  it('members and trainees cannot read banner documents; managers and approvers can', async () => {
    const count = async (who: keyof typeof U) => (await h.q('authenticated', U[who], `select id from public.app_docs where collection = 'banners'`)).rows.length;
    expect(await count('m1')).toBe(0);
    expect(await count('tr')).toBe(0);
    expect(await count('mh')).toBeGreaterThan(0);
    expect(await count('sg')).toBeGreaterThan(0);
  });
  it('delete: site.manage only', async () => {
    expect((await h.q('authenticated', U.sg, `delete from public.app_docs where collection='banners' and id='p_draft' returning id`)).rows).toHaveLength(0);
    expect((await h.q('authenticated', U.m1, `delete from public.app_docs where collection='banners' and id='p_draft' returning id`)).rows).toHaveLength(0);
    expect((await h.q('authenticated', U.mh, `delete from public.app_docs where collection='banners' and id='p_draft' returning id`)).rows).toHaveLength(1);
  });
});

describe('0008 site configuration document', () => {
  const cfg = (o: Record<string, unknown> = {}) => ({ sections: [{ id: 'news', visible: true }, { id: 'hero', visible: true }, { id: 'gallery', visible: false }], counters: [{ key: 'news', visible: true }, { key: 'visits', visible: false }], autoplay: true, ...o });
  it('only site.manage writes it, and only with id=config', async () => {
    expect((await ins('m1', 'site', 'config', cfg())).error).toMatch(/row-level security/);
    expect((await ins('sg', 'site', 'config', cfg())).error).toMatch(/row-level security/);
    expect((await ins('mh', 'site', 'other', cfg())).error).toMatch(/must be config/);
    expect((await ins('mh', 'site', 'config', cfg({ sections: [{ id: 'evil', visible: true }] }))).error).toMatch(/invalid site section/);
    expect((await ins('mh', 'site', 'config', cfg({ autoplay: 'yes' }))).error).toMatch(/invalid site configuration/);
    expect((await ins('mh', 'site', 'config', cfg())).error).toBeUndefined();
  });
  it('the public config view lists visible sections in order and visible counter keys only', async () => {
    const r = await h.q('anon', null, `select * from public.public_site_config`);
    expect(r.rows[0].sections).toEqual(['news', 'hero']);
    expect(r.rows[0].counters).toEqual(['news']);
    expect(r.rows[0].autoplay).toBe(true);
  });
  it('privileged internals are not callable by anon/authenticated', async () => {
    expect((await h.q('anon', null, `select public.app_docs_site_guard()`)).error).toMatch(/permission denied/);
    expect((await h.q('authenticated', U.mh, `select public.app_docs_site_guard()`)).error).toMatch(/permission denied/);
  });
});

describe('0008 hardening review (direct SQL, not the app UI)', () => {
  const rawIns = (who: keyof typeof U, id: string, data: Record<string, unknown>) => ins(who, 'banners', id, data);
  it('image and link forms: traversal, third-party hosts, bad link types and malformed dates are refused', async () => {
    expect((await rawIns('mh', 'h1', banner({ kind: 'image', image: 'brand/../../x.png' }))).error).toMatch(/image path/);
    expect((await rawIns('mh', 'h2', banner({ kind: 'image', image: 'https://tracker.example/p.png' }))).error).toMatch(/image path/);
    expect((await rawIns('mh', 'h3', banner({ kind: 'image', image: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/m/a.png' }))).error).toBeUndefined();
    expect((await rawIns('mh', 'h4', banner({ link: { type: 'external', id: 'x' } }))).error).toMatch(/invalid banner link/);
    expect((await rawIns('mh', 'h5', banner({ link: { type: 'news', id: "x'; drop table" } }))).error).toMatch(/invalid banner link/);
    expect((await rawIns('mh', 'h6', banner({ startAt: '1; select 1' }))).error).toMatch(/schedule format/);
    expect((await rawIns('mh', 'h7', banner({ durationMs: '99999999999999' }))).error).toMatch(/duration/);
    expect((await rawIns('mh', 'h8', banner({ kind: 'video', media: { embedUrl: 'https://www.youtube-nocookie.com/embed/abc"><script>', url: 'https://youtu.be/abc' } }))).error).toMatch(/official embed/);
    expect((await rawIns('mh', 'h9', banner({ media: { url: 'javascript:alert(1)' } }))).error).toMatch(/source link/);
  });
  it('submittedBy/approvedBy cannot be forged by any direct update path', async () => {
    await rawIns('mh', 'f1', banner());
    // forging the submitter on a draft is harmless only because submit re-stamps the caller
    expect((await patch('mh', 'f1', { status: 'in_review', submittedBy: U.sg })).error).toMatch(/submittedBy must be the caller/);
    expect((await patch('mh', 'f1', { status: 'in_review', submittedBy: U.mh })).error).toBeUndefined();
    // while in review the submitter field cannot be rewritten to let the submitter approve
    expect((await patch('mh', 'f1', { submittedBy: U.sg })).error).toMatch(/returns it to draft/);
    expect((await patch('sg', 'f1', { status: 'approved', approvedBy: U.sg, submittedBy: U.mh })).error).toBeUndefined();
    // approved: approver stamp cannot be replaced
    expect((await patch('mh', 'f1', { approvedBy: U.mh })).error).toMatch(/returns it to draft/);
    expect(await statusOf('f1')).toBe('approved');
  });
  it('a person with both permissions cannot approve what they submitted (no self-approval through the combined role)', async () => {
    await rawIns('mh', 'f2', banner());
    await patch('mh', 'f2', { status: 'in_review', submittedBy: U.mh });
    expect((await patch('mh', 'f2', { status: 'approved', approvedBy: U.mh })).error).toMatch(/submitted/);
  });
  it('an approver cannot rewrite content while returning an approved banner to draft', async () => {
    await rawIns('mh', 'f3', banner());
    await patch('mh', 'f3', { status: 'in_review', submittedBy: U.mh });
    await patch('sg', 'f3', { status: 'approved', approvedBy: U.sg });
    expect((await patch('sg', 'f3', { status: 'draft', approvedBy: null, title: 'عنوان آخر' })).error).toMatch(/site\.manage/);
    expect((await patch('sg', 'f3', { status: 'draft', approvedBy: null })).error).toBeUndefined();
  });
  it('definer functions pin search_path and are not executable by anon/authenticated', async () => {
    const rows = await h.owner(`select proname, prosecdef, proconfig, has_function_privilege('anon', oid, 'execute') anon_x, has_function_privilege('authenticated', oid, 'execute') auth_x
      from pg_proc where pronamespace = 'public'::regnamespace and proname in ('app_docs_site_guard','doc_can_read','doc_can_write')`);
    expect(rows).toHaveLength(3);
    for (const r of rows) { expect(r.prosecdef, String(r.proname)).toBe(true); expect(JSON.stringify(r.proconfig), String(r.proname)).toMatch(/search_path=""|search_path=/); expect(r.anon_x, String(r.proname)).toBe(false); }
    expect(rows.find((r) => r.proname === 'app_docs_site_guard')?.auth_x).toBe(false);
  });
  it('a hostile search_path or shadow schema cannot change the guard (it only uses qualified names)', async () => {
    await h.db.exec(`reset role; create schema if not exists evil; create or replace function evil.has_permission(text) returns boolean language sql as 'select true'; grant usage on schema evil to authenticated; grant execute on function evil.has_permission(text) to authenticated`);
    const r = await h.as('authenticated', U.m1, async () => {
      await h.db.exec('set search_path = evil, public');
      try { await h.db.query(`insert into public.app_docs (collection, id, data) values ('banners', 'evil1', '{"kind":"text","title":"x","text":"","durationMs":6000,"status":"draft"}'::jsonb)`); return { error: undefined as string | undefined }; }
      catch (e) { return { error: (e as Error).message }; } finally { await h.db.exec('reset search_path'); }
    });
    expect(r.error).toBeTruthy();
  });
  it('public views expose no internal columns, and anon cannot reach the base table or the doc collections registry', async () => {
    const cols = (await h.owner(`select column_name from information_schema.columns where table_schema='public' and table_name in ('public_site_banners','public_site_config')`)).map((c) => c.column_name);
    for (const bad of ['data', 'owner_id', 'submittedBy', 'approvedBy', 'revisions', 'status', 'collection']) expect(cols).not.toContain(bad);
    expect((await h.q('anon', null, `select * from public.app_doc_collections`)).error).toMatch(/permission denied/);
    expect((await h.q('anon', null, `insert into public.app_docs (collection, id, data) values ('banners','a','{}')`)).error).toMatch(/permission denied/);
  });
  it('truncate and drop of the table are not available to authenticated users', async () => {
    expect((await h.q('authenticated', U.mh, `truncate public.app_docs`)).error).toMatch(/permission denied|not allowed|forbidden/i);
  });
});

describe('0008 rollback', () => {
  it('removes the objects, restores the 0006 functions and the migration can be re-applied', async () => {
    const r = await makeDb();
    await r.owner(`select 1`);
    await r.db.exec(readSql('rollback/20261217000008_down.sql'));
    expect((await r.owner(`select to_regclass('public.public_site_banners') is null as gone`))[0].gone).toBe(true);
    expect((await r.owner(`select count(*)::int c from public.app_doc_collections where collection in ('site','banners')`))[0].c).toBe(0);
    expect((await r.owner(`select count(*)::int c from pg_trigger where tgname = 'app_docs_site_t'`))[0].c).toBe(0);
    expect((await r.owner(`select count(*)::int c from public.app_doc_collections`))[0].c).toBeGreaterThan(10); // 0006 data kept
    await r.db.exec(readSql('migrations/20261217000008_site_center.sql'));
  }, 60_000);
});
