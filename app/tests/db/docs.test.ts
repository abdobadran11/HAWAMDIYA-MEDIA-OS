// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, seedUsers, U, type Harness } from './harness';

let h: Harness;
const put = (who: keyof typeof U | null, coll: string, id: string, data: Record<string, unknown>) =>
  h.q(who ? 'authenticated' : 'anon', who ? U[who] : null, `insert into public.app_docs (collection, id, data, owner_id) values ($1, $2, $3::jsonb, $4)`, [coll, id, JSON.stringify(data), who ? U[who] : U.mh]);
const get = async (who: keyof typeof U, coll: string) => (await h.q('authenticated', U[who], `select id from public.app_docs where collection = $1 order by id`, [coll])).rows.map((r) => r.id as string);

beforeAll(async () => {
  h = await makeDb();
  await seedUsers(h);
});

describe('app_docs: access', () => {
  it('anonymous users cannot read or write any document', async () => {
    expect((await h.q('anon', null, 'select * from public.app_docs')).error).toMatch(/permission denied/i);
    expect((await put(null, 'plans', 'x', { title: 't' })).error).toBeTruthy();
  });
  it('pending and suspended accounts see and write nothing', async () => {
    await put('mh', 'plans', 'p1', { title: 'خطة تجريبية' });
    expect(await get('pend', 'plans')).toEqual([]);
    expect(await get('susp', 'plans')).toEqual([]);
    expect((await put('pend', 'plans', 'p9', { title: 'x' })).error).toBeTruthy();
  });
  it('write needs the collection permission: trainee cannot write plans, media head can', async () => {
    expect((await put('tr', 'plans', 'p2', { title: 'x' })).error).toMatch(/row-level security/i);
    expect((await put('mh', 'plans', 'p3', { title: 'ok' })).error).toBeUndefined();
  });
  it('owner_id may be omitted by the client: the server stamps it (what the data gateway sends)', async () => {
    const r = await h.q('authenticated', U.mh, `insert into public.app_docs (collection, id, data) values ('plans', 'noowner', '{"title":"x"}')`);
    expect(r.error).toBeUndefined();
    expect((await h.owner(`select owner_id from public.app_docs where id='noowner'`))[0].owner_id).toBe(U.mh);
  });
  it('unknown collections are rejected', async () => {
    expect((await put('mh', 'secrets', 's1', { a: 1 })).error).toBeTruthy();
  });
  it('owner is stamped by the server and cannot be spoofed', async () => {
    const r = await h.q('authenticated', U.mh, `insert into public.app_docs (collection, id, data, owner_id) values ('plans', 'spoof', '{"title":"x"}', $1)`, [U.sg]);
    expect(r.error).toBeUndefined();
    expect((await h.owner(`select owner_id from public.app_docs where id = 'spoof'`))[0].owner_id).toBe(U.mh);
  });
  it('identity columns are immutable and version bumps on update', async () => {
    const bad = await h.q('authenticated', U.mh, `update public.app_docs set owner_id = $1 where collection = 'plans' and id = 'p3'`, [U.sg]);
    expect(bad.error).toBeTruthy();
    await h.q('authenticated', U.mh, `update public.app_docs set data = '{"title":"محدّث"}' where collection = 'plans' and id = 'p3'`);
    expect((await h.owner(`select version from public.app_docs where id = 'p3'`))[0].version).toBe(2);
  });
  it('oversized and non-object documents are rejected', async () => {
    expect((await put('mh', 'plans', 'big', { t: 'x'.repeat(300000) })).error).toBeTruthy();
    expect((await h.q('authenticated', U.mh, `insert into public.app_docs (collection, id, data, owner_id) values ('plans','arr','[1]',$1)`, [U.mh])).error).toBeTruthy();
  });
  it('TRUNCATE is refused for everyone', async () => {
    expect((await h.q('authenticated', U.mh, 'truncate public.app_docs')).error).toBeTruthy();
    expect((await h.owner('select count(*)::int n from public.app_docs'))[0].n).toBeGreaterThan(0);
  });
});

describe('app_docs: tasks row rules', () => {
  beforeAll(async () => {
    await put('mh', 'tasks', 't_a', { title: 'للعضو', status: 'assigned', createdBy: U.mh, assigneeIds: [U.m1], responsibleId: U.m1 });
    await put('mh', 'tasks', 't_b', { title: 'لغيره', status: 'assigned', createdBy: U.mh, assigneeIds: [U.pm], responsibleId: U.pm });
  });
  it('a member sees only their own tasks; managers see all', async () => {
    expect(await get('m1', 'tasks')).toEqual(['t_a']);
    expect(await get('mh', 'tasks')).toEqual(['t_a', 't_b']);
    expect(await get('sg', 'tasks')).toEqual(['t_a', 't_b']);
  });
  it('a member may update their own task but not someone else’s, and cannot create tasks', async () => {
    expect((await h.q('authenticated', U.m1, `update public.app_docs set data = jsonb_set(data, '{status}', '"acknowledged"') where collection='tasks' and id='t_a' returning id`)).rows).toHaveLength(1);
    expect((await h.q('authenticated', U.m1, `update public.app_docs set data = jsonb_set(data, '{status}', '"done"') where collection='tasks' and id='t_b' returning id`)).rows).toHaveLength(0);
    expect((await put('m1', 'tasks', 't_new', { title: 'x', status: 'assigned', createdBy: U.m1 })).error).toBeTruthy();
  });
});

describe('app_docs: finance protection', () => {
  beforeAll(async () => {
    await put('mh', 'budget', 'b1', { period: '2026-12', category: 'الإنتاج', planned: 1000 });
    await put('mh', 'expenses', 'e_mine', { title: 'مصروفي', requestedBy: U.m1, status: 'draft', amount: 50 });
  });
  it('members and trainees cannot read the budget; managers can', async () => {
    expect(await get('m1', 'budget')).toEqual([]);
    expect(await get('tr', 'budget')).toEqual([]);
    expect(await get('mh', 'budget')).toEqual(['b1']);
  });
  it('a requester sees only their own expenses, not others', async () => {
    await put('mh', 'expenses', 'e_other', { title: 'غيره', requestedBy: U.pm, status: 'draft', amount: 70 });
    expect(await get('m1', 'expenses')).toEqual(['e_mine']);
    expect(await get('tr', 'expenses')).toEqual([]);
    expect((await get('mh', 'expenses')).sort()).toEqual(['e_mine', 'e_other']);
  });
  it('an expense cannot be approved or paid without a completed approval, even by finance managers', async () => {
    const r = await put('mh', 'expenses', 'e_paid', { title: 'x', requestedBy: U.mh, status: 'paid', amount: 5 });
    expect(r.error).toMatch(/completed approval/);
    const r2 = await h.q('authenticated', U.mh, `update public.app_docs set data = jsonb_set(data, '{status}', '"approved"') where collection='expenses' and id='e_mine'`);
    expect(r2.error).toMatch(/completed approval/);
  });
  it('a requester cannot mark their own expense as paid', async () => {
    const r = await h.q('authenticated', U.m1, `update public.app_docs set data = jsonb_set(data, '{status}', '"paid"') where collection='expenses' and id='e_mine'`);
    expect(r.error ?? 'blocked').toBeTruthy();
    expect((await h.owner(`select data->>'status' s from public.app_docs where id = 'e_mine'`))[0].s).toBe('draft');
  });
});

describe('app_docs: messages, notifications, knowledge base', () => {
  it('only the sender and recipients can read a message', async () => {
    await put('mh', 'messages', 'm1', { subject: 'تكليف', from: U.mh, to: [U.m1], status: 'draft', deliveries: [{ userId: U.m1, inApp: true }] });
    expect(await get('m1', 'messages')).toEqual(['m1']);
    expect(await get('tr', 'messages')).toEqual([]);
    expect(await get('sg', 'messages')).toEqual([]);
  });
  it('a recipient can acknowledge via function but cannot edit the message', async () => {
    expect((await h.q('authenticated', U.m1, `update public.app_docs set data = jsonb_set(data,'{subject}','"x"') where collection='messages' and id='m1' returning id`)).rows).toHaveLength(0);
    expect((await h.q('authenticated', U.m1, `select public.doc_ack_message('m1','confirmed')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.tr, `select public.doc_ack_message('m1')`)).error).toMatch(/not authorized/);
    const d = (await h.owner(`select data from public.app_docs where id='m1'`))[0].data as { deliveries: { ackAt?: string; attendance?: string }[]; subject: string };
    expect(d.deliveries[0].attendance).toBe('confirmed');
    expect(d.subject).toBe('تكليف');
  });
  it('issuing a message needs messages.issue', async () => {
    expect((await put('m1', 'messages', 'm_iss', { subject: 'x', from: U.m1, to: [U.mh], status: 'issued' })).error).toBeTruthy();
  });
  it('notifications are private to their owner, but anyone active can notify', async () => {
    await put('mh', 'notifications', 'n1', { userId: U.m1, title: 'مهمة جديدة', read: false });
    expect(await get('m1', 'notifications')).toEqual(['n1']);
    expect(await get('tr', 'notifications')).toEqual([]);
    expect(await get('mh', 'notifications')).toEqual([]);
    expect((await h.q('authenticated', U.m1, `update public.app_docs set data = jsonb_set(data,'{read}','true') where collection='notifications' and id='n1' returning id`)).rows).toHaveLength(1);
  });
  it('knowledge base: drafts are visible only to editors/reviewers; trainees see approved only', async () => {
    await put('mh', 'kb', 'k_draft', { title: 'مسودة', status: 'draft' });
    await put('mh', 'kb', 'k_ok', { title: 'معتمد', status: 'approved' });
    expect(await get('tr', 'kb')).toEqual(['k_ok']);
    expect((await get('mh', 'kb')).sort()).toEqual(['k_draft', 'k_ok']);
    expect((await put('tr', 'kb', 'k_tr', { title: 'x', status: 'approved' })).error).toBeTruthy();
  });
});

describe('app_docs: content publishing and public views', () => {
  it('publishing requires a completed approval; drafts stay private; anon sees only published via the view', async () => {
    await put('mh', 'content', 'c_draft', { type: 'news', title: 'مسودة', status: 'draft' });
    expect((await put('mh', 'content', 'c_pub', { type: 'news', title: 'منشور', status: 'published', approvalId: 'not-a-uuid' })).error).toMatch(/completed approval/);
    // build a fully approved request for the publish stage
    const rid = (await h.q('authenticated', U.pb, `select public.request_approval('publish', 'نشر', 'content', 'c_pub2') as id`)).rows[0].id as string;
    expect((await put('pb', 'content', 'c_pub2', { type: 'news', title: 'قيد الاعتماد', status: 'published', approvalId: rid })).error).toMatch(/completed approval/);
    expect((await h.q('authenticated', U.pb, `select public.decide_approval($1, 'approve', '')`, [rid])).error).toMatch(/own request/);
    expect((await h.q('authenticated', U.mh, `select public.decide_approval($1, 'approve', '')`, [rid])).error).toBeUndefined();
    // the full workflow: draft -> in_review (writer) -> approved (content.approve) -> published (needs the completed approval too)
    expect((await put('pb', 'content', 'c_pub2', { type: 'news', title: 'منشور معتمد', status: 'draft' })).error).toBeUndefined();
    const step = (who: keyof typeof U, status: string) => h.q('authenticated', U[who], `update public.app_docs set data = data || jsonb_build_object('status', $1::text, 'approvalId', $2::text) where collection='content' and id='c_pub2'`, [status, rid]);
    expect((await step('pb', 'in_review')).error).toBeUndefined();
    expect((await step('mh', 'approved')).error).toBeUndefined();
    expect((await step('pb', 'published')).error).toBeUndefined();
    const pub = await h.q('anon', null, 'select id, title from public.public_content');
    expect(pub.rows.map((r) => r.id)).toEqual(['c_pub2']);
    expect((await h.q('anon', null, 'select * from public.app_docs')).error).toBeTruthy();
    expect(Object.keys(pub.rows[0]).sort()).toEqual(['id', 'title']);
  });
  it('published content cannot be deleted directly (must be unpublished first)', async () => {
    const r = await h.q('authenticated', U.mh, `delete from public.app_docs where collection='content' and id='c_pub2' returning id`);
    expect(r.rows).toHaveLength(0);
  });
  it('public_content never exposes authors, approvals or internal fields', async () => {
    const cols = (await h.owner(`select column_name from information_schema.columns where table_name='public_content' order by 1`)).map((r) => r.column_name);
    expect(cols).toEqual(['body', 'breaking', 'category', 'cover', 'files', 'id', 'images', 'media', 'pinned', 'published_at', 'summary', 'tags', 'title', 'type', 'unit']);   // whitelist after 0010
  });
});
