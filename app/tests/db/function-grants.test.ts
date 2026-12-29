// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, type Harness } from './harness';

let h: Harness;
const HEAD = '00000000-0000-4000-8000-000000000301', WRITER = '00000000-0000-4000-8000-000000000302';
const callable = async (role: string) => (await h.owner(`select p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('${role}', p.oid, 'execute') order by 1`)).map((r) => r.n);
const version = async (id: string) => (await h.owner(`select version v from public.approval_requests where id = '${id}'`))[0]!.v;
const approved = async () => {
  await h.owner(`insert into public.app_docs (collection, id, data, owner_id) values ('content', 'g1', '{"unit":"hawamdiya","type":"news","title":"عنوان","status":"draft"}', '${WRITER}') on conflict do nothing`);
  const r = await h.q('authenticated', WRITER, `select public.request_approval('publish', 'طلب', 'content', 'g1') id`);
  const id = String(r.rows[0]!.id);
  expect((await h.q('authenticated', HEAD, `select public.decide_approval('${id}', 'approve', '')`)).error).toBeUndefined();
  return id;
};

beforeAll(async () => {
  h = await makeDb({ unit: null });
  await h.user(HEAD, 'head@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] });
  await h.user(WRITER, 'writer@demo.invalid', { status: 'active', roles: ['content_writer'], units: ['hawamdiya'] });
});

describe('function grants', () => {
  it('visitors can run exactly two functions', async () => { expect(await callable('anon')).toEqual(['approval_is_approved', 'record_analytics']); });
  it('members cannot call internal helpers', async () => {
    const list = await callable('authenticated');
    for (const f of ['approval_stage_state', 'design_themes_guard', 'expenses_require_approval', 'log_audit', 'bootstrap_first_admin', 'user_has_permission', 'owner_guard', 'place_ownership', 'set_site_owner']) expect(list).not.toContain(f);
    for (const f of ['request_approval', 'decide_approval', 'resubmit_approval', 'void_approval_on_change', 'approval_status', 'can_see_approval', 'approve_account', 'system_overview', 'transfer_ownership']) expect(list).toContain(f);
  });
  it('a visitor who knows a request id cannot drop its approval; its owner can', async () => {
    const id = await approved(); const before = await version(id);
    expect((await h.q('anon', null, `select public.void_approval_on_change('${id}', 'x')`)).error).toMatch(/permission denied/);
    expect((await h.q('anon', null, `select public.resubmit_approval('${id}')`)).error).toMatch(/permission denied/);
    expect(await version(id)).toBe(before);
    expect((await h.q('authenticated', WRITER, `select public.void_approval_on_change('${id}', 'تعديل')`)).error).toBeUndefined();
    expect(await version(id)).toBe(Number(before) + 1);
  });
  it('the public views still answer a visitor', async () => {
    for (const v of ['public_content', 'public_calendar', 'public_podcast', 'public_units', 'public_site_config', 'public_site_banners', 'public_design', 'public_counters']) expect((await h.q('anon', null, `select * from public.${v}`)).error, v).toBeUndefined();
    await h.owner(`insert into public.app_docs (collection, id, data, owner_id) values ('calendar', 'c1', '{"unit":"hawamdiya","kind":"event","title":"فعالية","isPublic":true,"status":"confirmed","requiresApproval":true,"approvalId":"00000000-0000-4000-8000-000000000999"}', '${WRITER}')`);
    expect((await h.q('anon', null, 'select id from public.public_calendar'))).toMatchObject({ rows: [] });
  });
  it('rolls back and applies again', async () => {
    await h.db.exec(readSql('rollback/20261228000015_down.sql')); expect(await callable('anon')).toContain('void_approval_on_change');
    await h.db.exec(readSql('migrations/20261228000015_function_grants.sql')); expect(await callable('anon')).toHaveLength(2);
  });
});
