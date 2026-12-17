// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, seedUsers, U, type Harness } from './harness';

let h: Harness;
const ins = (who: keyof typeof U, coll: string, id: string, data: Record<string, unknown>) =>
  h.q('authenticated', U[who], `insert into public.app_docs (collection, id, data) values ($1, $2, $3::jsonb)`, [coll, id, JSON.stringify(data)]);
const setStatus = (who: keyof typeof U, coll: string, id: string, status: string, extra = '{}') =>
  h.q('authenticated', U[who], `update public.app_docs set data = data || $3::jsonb || jsonb_build_object('status', $4::text) where collection = $1 and id = $2 returning id`, [coll, id, extra, status]);
const statusOf = async (coll: string, id: string) => (await h.owner(`select data->>'status' s from public.app_docs where collection=$1 and id=$2`, [coll, id]))[0].s;

beforeAll(async () => { h = await makeDb(); await seedUsers(h); });

describe('task state machine enforced by the database', () => {
  beforeAll(async () => { await ins('mh', 'tasks', 't1', { title: 'مهمة', status: 'assigned', createdBy: U.mh, responsibleId: U.m1, assigneeIds: [U.m1] }); });
  it('a new task cannot be inserted in an advanced state', async () => {
    expect((await ins('mh', 'tasks', 'tdone', { status: 'done', createdBy: U.mh, assigneeIds: [] })).error).toMatch(/initial state/);
  });
  it('steps cannot be skipped: assigned -> done is refused even for the creator', async () => {
    expect((await setStatus('mh', 'tasks', 't1', 'done')).error).toMatch(/not allowed/);
    expect(await statusOf('tasks', 't1')).toBe('assigned');
  });
  it('only the assignee may acknowledge / progress / submit; outsiders cannot', async () => {
    expect((await setStatus('pm', 'tasks', 't1', 'acknowledged')).rows ?? []).toHaveLength(0); // pm cannot even see the row (RLS) unless view_all
    expect((await setStatus('m1', 'tasks', 't1', 'acknowledged')).error).toBeUndefined();
    expect((await setStatus('m1', 'tasks', 't1', 'in_progress')).error).toBeUndefined();
    expect((await setStatus('m1', 'tasks', 't1', 'submitted')).error).toBeUndefined();
    expect(await statusOf('tasks', 't1')).toBe('submitted');
  });
  it('the assignee cannot review their own work; the creator can', async () => {
    expect((await setStatus('m1', 'tasks', 't1', 'done')).error).toMatch(/never the assignee|not allowed|row-level/);
    expect(await statusOf('tasks', 't1')).toBe('submitted');
    expect((await setStatus('mh', 'tasks', 't1', 'done')).error).toBeUndefined();
    expect(await statusOf('tasks', 't1')).toBe('done');
  });
  it('cancelled is final', async () => {
    await ins('mh', 'tasks', 't2', { status: 'assigned', createdBy: U.mh, responsibleId: U.m1, assigneeIds: [U.m1] });
    expect((await setStatus('mh', 'tasks', 't2', 'cancelled')).error).toBeUndefined();
    expect((await setStatus('mh', 'tasks', 't2', 'assigned')).error).toMatch(/not allowed/);
  });
  it('work cannot start before the required approval is complete', async () => {
    await ins('mh', 'tasks', 't3', { status: 'assigned', createdBy: U.mh, responsibleId: U.m1, assigneeIds: [U.m1], requiresApprovalId: '11111111-1111-4111-8111-111111111111' });
    expect((await setStatus('m1', 'tasks', 't3', 'acknowledged')).error).toMatch(/required approval/);
  });
});

describe('content workflow enforced by the database', () => {
  beforeAll(async () => { await ins('pb', 'content', 'c1', { type: 'news', title: 'خبر', status: 'draft' }); });
  it('cannot start published, cannot jump draft -> published', async () => {
    expect((await ins('pb', 'content', 'cx', { type: 'news', title: 'خبر اختبار', status: 'approved' })).error).toMatch(/initial state/);
    expect((await ins('pb', 'content', 'cy', { type: 'news', title: 'خبر اختبار', status: 'published' })).error).toBeTruthy();
    expect((await setStatus('pb', 'content', 'c1', 'published')).error).toBeTruthy();
    expect(await statusOf('content', 'c1')).toBe('draft');
  });
  it('review -> approve -> publish needs the right permissions at each step', async () => {
    expect((await setStatus('pb', 'content', 'c1', 'in_review')).error).toBeUndefined();
    expect((await setStatus('pb', 'content', 'c1', 'approved')).error).toMatch(/content\.approve/);   // publisher cannot approve own content
    expect((await setStatus('mh', 'content', 'c1', 'approved')).error).toBeUndefined();
    // publishing still needs a completed approval request (0006 gate) on top of the permission
    expect((await setStatus('pb', 'content', 'c1', 'published')).error).toMatch(/completed approval/);
  });
  it('a trainee cannot move content through any step', async () => {
    expect((await setStatus('tr', 'content', 'c1', 'unpublished')).rows ?? []).toHaveLength(0);
  });
});

describe('expense workflow enforced by the database', () => {
  beforeAll(async () => { await ins('m1', 'expenses', 'e1', { title: 'مصروف', amount: 10, requestedBy: U.m1, status: 'draft' }).catch(() => undefined); await ins('mh', 'expenses', 'e1', { title: 'مصروف', amount: 10, requestedBy: U.mh, status: 'draft' }); });
  it('a requester cannot insert an approved/paid expense', async () => {
    expect((await ins('mh', 'expenses', 'e_bad', { amount: 1, requestedBy: U.mh, status: 'rejected' })).error).toMatch(/initial state/);
    expect((await ins('mh', 'expenses', 'e_bad2', { amount: 1, requestedBy: U.mh, status: 'paid' })).error).toBeTruthy();
  });
  it('draft -> pending is allowed; pending -> paid is not (must pass approved)', async () => {
    expect((await setStatus('mh', 'expenses', 'e1', 'pending')).error).toBeUndefined();
    expect((await setStatus('mh', 'expenses', 'e1', 'paid')).error).toBeTruthy();
    expect(await statusOf('expenses', 'e1')).toBe('pending');
  });
  it('approving needs finance.manage and a completed approval request', async () => {
    expect((await setStatus('mh', 'expenses', 'e1', 'approved')).error).toMatch(/completed approval/);
  });
});
