// @vitest-environment node
// 0013 on PGlite: the border between the two secretariats holds in the database itself, whoever asks and whichever function is used.
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, type Harness } from './harness';

let h: Harness;
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const P = { central: id(1), hHead: id(2), aHead: id(3), hWriter: id(4), aWriter: id(5), aPub: id(6), pendA: id(7), pendNone: id(8), orphan: id(9), hSec: id(10) };
type Who = keyof typeof P;
const q = (w: Who | null, sql: string, p?: unknown[]) => h.q(w ? 'authenticated' : 'anon', w ? P[w] : null, sql, p);
const put = (w: Who, coll: string, docId: string, data: Record<string, unknown>) => q(w, `insert into public.app_docs (collection, id, data) values ($1, $2, $3) returning unit, data ->> 'unit' as du`, [coll, docId, JSON.stringify(data)]);
const news = (unit?: string) => ({ type: 'news', title: 'عنوان اختباري', summary: 'ملخص', body: 'نص', status: 'draft', ...(unit ? { unit } : {}) });
const ids = async (w: Who, coll: string) => (await q(w, `select id from public.app_docs where collection = $1 order by id`, [coll])).rows.map((r) => r.id);

beforeAll(async () => {
  h = await makeDb({ unit: null });
  const both = ['hawamdiya', 'abu_nomros'];
  await h.user(P.central, 'central@demo.invalid', { status: 'active', roles: ['media_head'], units: both });
  await h.user(P.hHead, 'hhead@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] });
  await h.user(P.aHead, 'ahead@demo.invalid', { status: 'active', roles: ['media_head'], units: ['abu_nomros'] });
  await h.user(P.hWriter, 'hw@demo.invalid', { status: 'active', roles: ['content_writer'], units: ['hawamdiya'] });
  await h.user(P.aWriter, 'aw@demo.invalid', { status: 'active', roles: ['content_writer'], units: ['abu_nomros'] });
  await h.user(P.aPub, 'ap@demo.invalid', { status: 'active', roles: ['publisher'], units: ['abu_nomros'] });
  await h.user(P.hSec, 'hs@demo.invalid', { status: 'active', roles: ['secretary_general'], units: ['hawamdiya'] });
  await h.user(P.pendA, 'pa@demo.invalid', { status: 'pending', meta: { name: 'طالب', requested_unit: 'abu_nomros', status: 'active', role: 'admin' } });
  await h.user(P.pendNone, 'pn@demo.invalid', { status: 'pending', meta: { name: 'طالب', requested_unit: 'elsewhere' } });
  await h.user(P.orphan, 'or@demo.invalid', { status: 'active', roles: ['media_head'], units: [] });
});

describe('documents', () => {
  it('a new row takes the unit of its author; a central person must state it; an unknown unit is refused', async () => {
    expect((await put('hWriter', 'content', 'h1', news())).rows[0]).toMatchObject({ unit: 'hawamdiya', du: 'hawamdiya' });
    expect((await put('aWriter', 'content', 'a1', news())).rows[0]).toMatchObject({ unit: 'abu_nomros' });
    expect((await put('central', 'content', 'c0', news())).error).toMatch(/state the unit/);
    expect((await put('central', 'content', 's1', news('shared'))).error).toBeUndefined();
    expect((await put('central', 'content', 'c1', news('giza'))).error).toBeTruthy();
  });
  it('each side reads its own rows and the shared ones; central reads all; someone without a unit reads nothing', async () => {
    expect(await ids('hWriter', 'content')).toEqual(['h1', 's1']); expect(await ids('aHead', 'content')).toEqual(['a1', 's1']);
    expect(await ids('central', 'content')).toEqual(['a1', 'h1', 's1']); expect(await ids('orphan', 'content')).toEqual([]);
  });
  it('writing across the border fails even for a media head with every permission', async () => {
    expect((await put('hHead', 'content', 'x1', news('abu_nomros'))).error).toMatch(/row-level security/);
    expect((await put('hHead', 'content', 'x2', news('shared'))).error).toMatch(/row-level security/);            // joint work is opened by central management
    expect((await q('hHead', `update public.app_docs set data = data || '{"title":"تم التلاعب"}' where id = 'a1' returning id`)).rows).toHaveLength(0);
    expect((await q('hHead', `delete from public.app_docs where id = 'a1' returning id`)).rows).toHaveLength(0);
    expect((await q('aHead', `update public.app_docs set data = data || '{"title":"تعديل مشترك"}' where id = 's1' returning id`)).rows).toHaveLength(0);
    expect((await put('orphan', 'content', 'x3', news())).error).toMatch(/no unit/);
  });
  it('an item cannot be pushed to, or pulled from, the other side; central may move it', async () => {
    expect((await q('hWriter', `update public.app_docs set data = data || '{"unit":"abu_nomros"}' where id = 'h1'`)).error).toMatch(/central|row-level/);
    expect((await q('hWriter', `update public.app_docs set data = data - 'unit' where id = 'h1' returning unit`)).rows[0].unit).toBe('hawamdiya');   // dropping the field changes nothing
    expect((await q('hWriter', `update public.app_docs set unit = 'abu_nomros' where id = 'h1'`)).error).toBeTruthy();                             // generated column
  });
  it.each(['tasks', 'calendar', 'podcast', 'guests', 'budget', 'expenses', 'gear', 'archive', 'plans', 'kb', 'templates', 'training', 'evaluations'])('%s: invisible across the border', async (coll) => {
    await h.owner(`insert into public.app_docs (collection, id, data, owner_id) values ($1, $2, $3, $4)`, [coll, `z_${coll}`, JSON.stringify({ unit: 'abu_nomros', title: 'سجل', status: coll === 'tasks' ? 'assigned' : 'draft', createdBy: P.aHead }), P.aHead]);
    expect(await ids('hHead', coll)).toEqual([]); expect(await ids('central', coll)).toEqual([`z_${coll}`]);
  });
  it('site settings and banners belong to both: only central people change them', async () => {
    const cfg = `insert into public.app_docs (collection, id, data) values ('banners', $1, $2)`; const b = JSON.stringify({ title: 'بنر', status: 'draft', kind: 'image', unit: 'hawamdiya' });
    const one = await q('hHead', cfg, ['b1', b]); expect(one.error).toMatch(/row-level security/);
  });
});

describe('people', () => {
  it('nobody sees the accounts, roles or audit rows of the other side', async () => {
    const seen = async (w: Who) => (await q(w, `select id from public.users`)).rows.map((r) => r.id);
    expect(await seen('hHead')).not.toContain(P.aWriter); expect(await seen('hHead')).not.toContain(P.pendA); expect(await seen('aHead')).toEqual(expect.arrayContaining([P.aWriter, P.pendA]));
    expect((await q('hHead', `select 1 from public.user_roles where user_id = $1`, [P.aWriter])).rows).toHaveLength(0);
    expect((await q('hHead', `select 1 from public.unit_members where user_id = $1`, [P.aWriter])).rows).toHaveLength(0);
  });
  it('sign-up metadata may only name a real unit: never a status, a role or membership', async () => {
    const r = await h.owner(`select status, role, requested_unit from public.users where id = any($1) order by id`, [[P.pendA, P.pendNone]]);
    expect(r).toEqual([{ status: 'pending', role: 'moderator', requested_unit: 'abu_nomros' }, { status: 'pending', role: 'moderator', requested_unit: null }]);
    expect(await h.owner(`select 1 from public.unit_members where user_id = $1`, [P.pendA])).toHaveLength(0);
  });
  it('the other side cannot approve, reject, suspend or re-role an account through the admin functions', async () => {
    for (const sql of [`select public.approve_account('${P.pendA}', 'hawamdiya', '{member}')`, `select public.admin_set_status('${P.pendA}', 'active')`, `select public.reject_account('${P.pendA}', 'سبب كاف')`,
      `select public.admin_set_status('${P.aWriter}', 'suspended')`, `select public.admin_set_roles('${P.aWriter}', '{member}')`, `select public.admin_set_units('${P.aWriter}', '{hawamdiya}')`]) expect((await q('hHead', sql)).error, sql).toBeTruthy();
    expect((await h.owner(`select status from public.users where id = $1`, [P.aWriter]))[0].status).toBe('active');
  });
  it('a one-unit head cannot give the other unit, touch a central person, or widen their own reach', async () => {
    expect((await q('hHead', `select public.admin_set_units('${P.hWriter}', '{hawamdiya,abu_nomros}')`)).error).toMatch(/do not belong/);
    expect((await q('hHead', `select public.admin_set_units('${P.hHead}', '{hawamdiya,abu_nomros}')`)).error).toMatch(/own units/);
    expect((await q('hHead', `select public.admin_set_status('${P.central}', 'suspended')`)).error).toBeTruthy();
    expect((await q('hHead', `insert into public.unit_members (user_id, unit_id) values ('${P.hHead}', 'abu_nomros')`)).error).toMatch(/permission denied/);
    expect((await q('pendA', `update public.users set requested_unit = 'hawamdiya' where id = '${P.pendA}'`)).error).toMatch(/permission denied/);
  });
  it('the right side approves in one step: unit, roles and activation together, or nothing at all', async () => {
    expect((await q('aHead', `select public.approve_account('${P.pendA}', 'abu_nomros', '{no_such_role}')`)).error).toMatch(/unknown role/);
    expect(await h.owner(`select 1 from public.unit_members where user_id = $1`, [P.pendA])).toHaveLength(0);          // rolled back as a whole
    expect((await q('aHead', `select public.applicant_email('${P.pendA}') e`)).rows[0].e).toBe('pa@demo.invalid'); expect((await q('hHead', `select public.applicant_email('${P.pendA}') e`)).rows[0].e).toBeNull();
    expect((await q('aHead', `select public.approve_account('${P.pendA}', 'abu_nomros', '{member}')`)).error).toBeUndefined();
    expect((await h.owner(`select status from public.users where id = $1`, [P.pendA]))[0].status).toBe('active');
    expect((await q('aHead', `select public.approve_account('${P.pendA}', 'abu_nomros', '{member}')`)).error).toMatch(/not awaiting/);
    // an applicant who named no unit waits for central management
    expect((await q('aHead', `select public.approve_account('${P.pendNone}', 'abu_nomros', '{member}')`)).error).toBeTruthy();
    expect((await q('central', `select public.approve_account('${P.pendNone}', 'hawamdiya', '{member}')`)).error).toBeUndefined();
  });
  it('invitations carry a unit, and accepting one gives that unit only', async () => {
    expect((await q('hHead', `select public.invite_user_to_unit('n1@demo.invalid', '{member}', 'abu_nomros')`)).error).toMatch(/outside/);
    expect((await q('central', `select public.invite_user('n0@demo.invalid', '{member}')`)).error).toMatch(/state the unit/);
    const r = await q('central', `select public.invite_user_to_unit('n1@demo.invalid', '{member}', 'abu_nomros') as i`); expect(r.error).toBeUndefined();
    expect((await q('hHead', `select 1 from public.invitations`)).rows).toHaveLength(0);
    expect((await q('hHead', `select public.revoke_invitation('${r.rows[0].i}')`)).error).toMatch(/outside/);
    await h.user(id(20), 'n1@demo.invalid', { status: 'pending' });
    expect((await h.q('authenticated', id(20), `select public.accept_invitation('${r.rows[0].i}') s`)).rows[0].s).toBe('active');
    expect(await h.owner(`select unit_id from public.unit_members where user_id = $1`, [id(20)])).toEqual([{ unit_id: 'abu_nomros' }]);
  });
  it('messages and notifications cannot be sent to someone on the other side', async () => {
    const msg = (to: string) => ({ from: P.hHead, to: [to], status: 'draft', title: 'رسالة', body: 'نص' });
    expect((await put('hHead', 'messages', 'ms1', msg(P.aWriter))).error).toMatch(/outside your unit/); expect((await put('hHead', 'messages', 'ms2', msg(P.hWriter))).error).toBeUndefined();
    expect((await put('hHead', 'notifications', 'nt1', { userId: P.aWriter, title: 'تنبيه' })).error).toMatch(/outside your unit/);
  });
});

describe('approvals and decisions', () => {
  it('a request takes the unit of its document; the other side neither sees nor decides it', async () => {
    const r = await q('aWriter', `select public.request_approval('publish', 'نشر', 'content', 'a1') as i`); expect(r.error).toBeUndefined(); const rid = r.rows[0].i as string;
    expect((await h.owner(`select unit from public.approval_requests where id = $1`, [rid]))[0].unit).toBe('abu_nomros');
    expect((await q('hHead', `select 1 from public.approval_requests where id = '${rid}'`)).rows).toHaveLength(0);
    expect((await q('hHead', `select public.decide_approval('${rid}', 'approve', '')`)).error).toMatch(/outside your unit/);
    expect((await q('hSec', `select public.void_approval_on_change('${rid}', 'x')`)).error).toBeTruthy();
    expect((await q('aHead', `select public.decide_approval('${rid}', 'approve', '')`)).error).toBeUndefined();
    expect((await q('hHead', `select 1 from public.approval_decisions where request_id = '${rid}'`)).rows).toHaveLength(0);
  });
  it('a request about the other side’s document is refused', async () => { expect((await q('hWriter', `select public.request_approval('publish', 'نشر', 'content', 'a1')`)).error).toMatch(/outside your unit/); });
  it('leadership decisions stay on their side', async () => {
    expect((await q('hSec', `insert into public.leadership_decisions (kind, title, body, issued_by) values ('decision', 'قرار', 'نص القرار', '${P.hSec}')`)).error).toBeUndefined();
    expect((await q('hSec', `insert into public.leadership_decisions (kind, title, body, issued_by, unit) values ('decision', 'قرار', 'نص القرار', '${P.hSec}', 'abu_nomros')`)).error).toMatch(/outside your unit/);
    expect((await q('aHead', `select 1 from public.leadership_decisions`)).rows).toHaveLength(0); expect((await q('central', `select 1 from public.leadership_decisions`)).rows).toHaveLength(1);
  });
});

describe('public view and rollback', () => {
  it('visitors see the unit label of published items, and no membership', async () => {
    expect((await q(null, `select id, label from public.org_units order by id`)).rows).toHaveLength(2);
    expect((await q(null, `select 1 from public.unit_members`)).error).toMatch(/permission denied/);
  });
  it('rollback refuses to expose Abu Al-Numrus unless the owner says so explicitly', async () => {
    await expect(h.db.exec(readSql('rollback/20261227000013_down.sql'))).rejects.toThrow(/rollback refused/);
    expect((await h.owner(`select count(*)::int c from pg_policies where policyname = 'docs_unit_read'`))[0].c).toBe(1);
  });
});
