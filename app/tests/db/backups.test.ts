// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, type Harness } from './harness';

let h: Harness;
const id = (n: number) => `00000000-0000-4000-8000-00000000050${n}`;
const CENTRAL = id(1), H_HEAD = id(2), A_HEAD = id(3), WRITER = id(4), DEPUTY = id(5), SUPPORT = id(6);
const as = (who: string, sql: string) => h.q('authenticated', who, sql);
const doc = async (collection: string, key: string) => (await h.owner(`select data d, unit, owner_id o from public.app_docs where collection = '${collection}' and id = '${key}'`))[0] as { d: Record<string, unknown>; unit: string; o: string } | undefined;
const put = (collection: string, key: string, data: object, owner = WRITER) => h.owner(`insert into public.app_docs (collection, id, data, owner_id) values ('${collection}', '${key}', '${JSON.stringify(data)}', '${owner}') on conflict (collection, id) do update set data = excluded.data`);
const copy = async (who = CENTRAL) => { const r = await as(who, `select public.create_backup('') id`); expect(r.error).toBeUndefined(); return String(r.rows[0]!.id); };
const restore = async (who: string, b: string, changed = false, reason = 'استرجاع') => { const r = await as(who, `select public.restore_backup('${b}', '${reason}', ${changed}) r`); return { error: r.error, ...(r.rows[0]?.r as { restored: number; drafts: number; skipped: number; safety: string } | undefined) }; };
const news = (over: object = {}) => ({ unit: 'hawamdiya', type: 'news', title: 'خبر صناعي', summary: '', body: 'النص الأول', status: 'draft', ...over });

beforeAll(async () => {
  h = await makeDb({ unit: null });
  await h.user(CENTRAL, 'c5@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya', 'abu_nomros'] });
  await h.user(H_HEAD, 'h5@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] });
  await h.user(A_HEAD, 'a5@demo.invalid', { status: 'active', roles: ['media_head'], units: ['abu_nomros'] });
  await h.user(WRITER, 'w5@demo.invalid', { status: 'active', roles: ['content_writer'], units: ['hawamdiya'] });
  await h.user(DEPUTY, 'd5@demo.invalid', { status: 'active', roles: ['deputy_media_head'], units: ['hawamdiya'] });
  await h.user(SUPPORT, 's5@demo.invalid', { status: 'active', roles: ['technical_support'], units: ['hawamdiya'] });
});

describe('0017 backups: who may do what', () => {
  it('takes a copy for managers only, and shows it only to people of all its units', async () => {
    await put('content', 'h1', news()); await put('content', 'a1', news({ unit: 'abu_nomros' }));
    expect((await as(WRITER, `select public.create_backup('')`)).error).toMatch(/not authorized/); expect((await h.q('anon', null, `select public.create_backup('')`)).error).toMatch(/permission denied/);
    const all = await copy(), mine = await copy(H_HEAD);
    const seen = async (who: string) => (await as(who, `select id from public.backups`)).rows.map((r) => r.id);
    expect(await seen(CENTRAL)).toEqual(expect.arrayContaining([all, mine])); expect(await seen(H_HEAD)).toEqual([mine]); expect(await seen(A_HEAD)).toEqual([]); expect(await seen(WRITER)).toEqual([]); expect(await seen(SUPPORT)).toEqual([mine]);
    expect((await h.owner(`select counts -> 'content' n from public.backups where id = '${mine}'`))[0]!.n).toBe(1);
  });
  it('never hands out the documents except through the download, which managers of those units alone may use', async () => {
    const mine = await copy(H_HEAD);
    expect((await as(CENTRAL, `select docs from public.backups`)).error).toMatch(/permission denied/); expect((await as(CENTRAL, `delete from public.backups`)).error).toMatch(/permission denied/);
    expect((await as(A_HEAD, `select public.backup_file('${mine}')`)).error).toMatch(/not found/); expect((await as(SUPPORT, `select public.backup_file('${mine}')`)).error).toMatch(/not authorized/);
    const f = (await as(H_HEAD, `select public.backup_file('${mine}') f`)).rows[0]!.f as { docs: { id: string }[] }; expect(f.docs.map((d) => d.id)).toEqual(['h1']);
  });
  it('restoring needs its own permission, the right units and a reason', async () => {
    const mine = await copy(H_HEAD);
    expect((await restore(DEPUTY, mine)).error).toMatch(/not authorized/); expect((await restore(SUPPORT, mine)).error).toMatch(/not authorized/); expect((await restore(A_HEAD, mine)).error).toMatch(/not found/);
    expect((await restore(H_HEAD, mine, false, ' ')).error).toMatch(/reason/); expect((await restore(H_HEAD, mine)).error).toBeUndefined();
    for (const f of [`take_backup('daily', '')`, 'my_backup_units()']) expect((await as(CENTRAL, `select public.${f}`)).error).toMatch(/permission denied/);
  });
  it('leaves personal messages and notifications out', async () => {
    await put('messages', 'm1', { unit: 'hawamdiya', from: WRITER, to: [H_HEAD], status: 'draft', title: 'خاص' });
    const f = (await as(CENTRAL, `select public.backup_file('${await copy()}') f`)).rows[0]!.f as { docs: { collection: string }[] }; expect(f.docs.map((d) => d.collection)).not.toContain('messages');
  });
  it('takes one copy a day by itself, and keeps ten of each kind', async () => {
    expect((await as(H_HEAD, `select public.daily_backup() d`)).rows[0]!.d).toBeNull(); expect((await as(WRITER, `select public.daily_backup() d`)).rows[0]!.d).toBeNull();
    await h.owner(`update public.backups set created_at = now() - interval '2 days'`);
    expect((await as(H_HEAD, `select public.daily_backup() d`)).rows[0]!.d).toBeTruthy(); expect((await as(H_HEAD, `select public.daily_backup() d`)).rows[0]!.d).toBeNull();
    for (let i = 0; i < 12; i++) await copy(H_HEAD);
    expect((await h.owner(`select count(*)::int n from public.backups where kind = 'manual' and units = '{hawamdiya}'`))[0]!.n).toBe(10);
  });
});

describe('0017 backups: what comes back', () => {
  it('brings back a deleted item to its owner, and touches nothing else unless asked', async () => {
    await put('content', 'del', news()); await put('content', 'edit', news()); const b = await copy(H_HEAD);
    await h.owner(`delete from public.app_docs where id = 'del'`); await put('content', 'edit', news({ body: 'نص لاحق' })); await put('content', 'later', news());
    expect((await as(H_HEAD, `select * from public.backup_changes('${b}') where collection = 'content'`)).rows[0]).toMatchObject({ missing: 1, changed: 1 });
    expect(await restore(H_HEAD, b)).toMatchObject({ restored: 1, drafts: 0, skipped: 0 });
    expect(await doc('content', 'del')).toMatchObject({ o: WRITER, unit: 'hawamdiya' }); expect((await doc('content', 'edit'))!.d.body).toBe('نص لاحق'); expect(await doc('content', 'later')).toBeTruthy();
    const r = await restore(H_HEAD, b, true); expect(r.restored).toBe(1); expect((await doc('content', 'edit'))!.d.body).toBe('النص الأول');
    expect((await restore(H_HEAD, r.safety!, true)).error).toBeUndefined(); expect((await doc('content', 'edit'))!.d.body).toBe('نص لاحق');   // the safety copy undoes it
  });
  it('is not a way around approval', async () => {
    await put('content', 'pub', news({ title: 'خبر منشور' })); const rq = String((await as(WRITER, `select public.request_approval('publish', 'نشر', 'content', 'pub') id`)).rows[0]!.id);
    expect((await as(H_HEAD, `select public.decide_approval('${rq}', 'approve', '')`)).error).toBeUndefined();
    const old = news({ title: 'خبر منشور', status: 'published', approvalId: rq, body: 'نص معتمد' }); await put('content', 'pub', old); const published = await copy(H_HEAD);
    await put('content', 'pub', { ...old, body: 'نص معتمد لاحق' }); await restore(H_HEAD, published, true); expect((await doc('content', 'pub'))!.d).toMatchObject({ status: 'published', body: 'نص معتمد' });
    await put('content', 'pub', { ...old, status: 'unpublished' }); expect((await restore(H_HEAD, published, true)).drafts).toBe(1);
    const d = (await doc('content', 'pub'))!.d; expect(d.status).toBe('draft'); expect(d.approvalId).toBeUndefined(); const draft = await copy(H_HEAD);
    await put('content', 'pub', old); expect((await restore(H_HEAD, draft, true)).skipped).toBe(1); expect((await doc('content', 'pub'))!.d).toMatchObject({ status: 'published', body: 'نص معتمد' });   // a published item is not taken down
    await put('plans', 'p1', { unit: 'hawamdiya', title: 'خطة', status: 'approved', approvalId: rq }); await put('calendar', 'c1', { unit: 'hawamdiya', kind: 'event', title: 'فعالية', isPublic: true, status: 'confirmed', requiresApproval: true, approvalId: rq });
    const gone = await copy(H_HEAD); await h.owner(`delete from public.app_docs where id in ('p1', 'c1')`); expect((await restore(H_HEAD, gone)).drafts).toBe(2);
    expect((await doc('plans', 'p1'))!.d).toEqual({ unit: 'hawamdiya', title: 'خطة', status: 'draft' }); expect((await doc('calendar', 'c1'))!.d.approvalId).toBeUndefined();
  });
  it('never sends money records back in time', async () => {
    await put('budget', 'b1', { unit: 'hawamdiya', title: 'بند', amount: 100 }, H_HEAD); const b = await copy(H_HEAD); await put('budget', 'b1', { unit: 'hawamdiya', title: 'بند', amount: 250 }, H_HEAD);
    await restore(H_HEAD, b, true); expect((await doc('budget', 'b1'))!.d.amount).toBe(250);
  });
  it('one unit cannot pull back an item that now belongs to the other', async () => {
    await put('content', 'moved', news()); const b = await copy(H_HEAD); await put('content', 'moved', news({ unit: 'abu_nomros', body: 'عند الأخرى' }));
    const before = await doc('content', 'moved'); await restore(H_HEAD, b, true); expect(await doc('content', 'moved')).toEqual(before);
  });
  it('the caller is themselves again afterwards, and the action is on record', async () => {
    const b = await copy(H_HEAD); await restore(H_HEAD, b, false, 'سبب موثق');
    expect((await h.owner(`select actor, detail from public.audit_log where action = 'backup_restore' order by id desc limit 1`))[0]).toMatchObject({ actor: H_HEAD, detail: expect.stringContaining('سبب موثق') });
  });
});

describe('0017 invitation links', () => {
  const invite = (who: string, email: string, roles: string, unit = 'abu_nomros') => as(who, `select public.invite_member('${email}', '{${roles}}', '${unit}') id`);
  const accept = (who: string, inv: unknown) => as(who, `select public.accept_invitation('${String(inv)}') r`);
  const state = async (who: string) => (await h.owner(`select u.status, u.requested_unit, (select array_agg(role_key order by role_key) from public.user_roles where user_id = u.id) roles, (select array_agg(unit_id order by unit_id) from public.unit_members where user_id = u.id) units from public.users u where id = '${who}'`))[0];
  it('opens the account in its unit with its role, for the invited address only', async () => {
    await h.user(id(7), 'new7@demo.invalid', { status: 'pending' }); await h.user(id(8), 'other8@demo.invalid', { status: 'pending' });
    const r = await invite(A_HEAD, 'new7@demo.invalid', 'content_writer'); expect(r.error).toBeUndefined(); const inv = r.rows[0]!.id;
    expect((await accept(id(8), inv)).error).toMatch(/not available/); expect((await accept(id(7), inv)).rows[0]!.r).toBe('active'); expect((await accept(id(7), inv)).error).toMatch(/not available/);
    expect(await state(id(7))).toMatchObject({ status: 'active', roles: ['content_writer'], units: ['abu_nomros'] });
  });
  it('is refused to people without the right, for another unit, and without a role', async () => {
    expect((await invite(WRITER, 'x9@demo.invalid', 'member', 'hawamdiya')).error).toMatch(/not authorized/); expect((await invite(H_HEAD, 'x9@demo.invalid', 'member')).error).toMatch(/outside your unit/);
    expect((await invite(CENTRAL, 'x9@demo.invalid', '')).error).toMatch(/at least one role/); expect((await invite(CENTRAL, 'x9@demo.invalid', 'secretary_general')).error).toMatch(/leadership/);
  });
  it('a link alone never makes an administrator: the account waits for one more approval', async () => {
    const inv = (await invite(CENTRAL, 'other8@demo.invalid', 'media_head')).rows[0]!.id; expect((await accept(id(8), inv)).rows[0]!.r).toBe('awaiting_review');
    expect(await state(id(8))).toEqual({ status: 'pending', requested_unit: 'abu_nomros', roles: null, units: null });
    expect((await as(A_HEAD, `select public.approve_account('${id(8)}', 'abu_nomros', '{media_head}')`)).error).toBeUndefined();
    expect(await state(id(8))).toMatchObject({ status: 'active', roles: ['media_head'], units: ['abu_nomros'] }); expect((await h.owner(`select status from public.invitations where id = '${String(inv)}'`))[0]!.status).toBe('accepted');
  });
  it('approving into another unit withdraws the invitation instead of adding both', async () => {
    await h.user(id(9), 'nine@demo.invalid', { status: 'pending' }); const inv = (await invite(CENTRAL, 'nine@demo.invalid', 'media_head')).rows[0]!.id; await accept(id(9), inv);
    expect((await as(CENTRAL, `select public.approve_account('${id(9)}', 'hawamdiya', '{member}')`)).error).toBeUndefined(); expect((await state(id(9)))!.units).toEqual(['hawamdiya']);
  });
  it('stops working once the inviter loses the authority', async () => {
    const T = '00000000-0000-4000-8000-000000000510', N = '00000000-0000-4000-8000-000000000511'; await h.user(T, 't@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] }); await h.user(N, 'n@demo.invalid', { status: 'pending' });
    const inv = (await invite(T, 'n@demo.invalid', 'content_writer', 'hawamdiya')).rows[0]!.id; await h.owner(`update public.users set status = 'suspended' where id = '${T}'`);
    expect((await accept(N, inv)).rows[0]!.r).toBe('awaiting_review'); expect((await state(N))!.status).toBe('pending');
  });
});

it('0017 rolls back and applies again', async () => {
  await h.db.exec(readSql('rollback/20261229000017_down.sql')); expect((await as(CENTRAL, `select public.create_backup('')`)).error).toMatch(/does not exist/);
  expect((await h.owner(`select pg_get_functiondef('public.accept_invitation(uuid)'::regprocedure) f`))[0]!.f).not.toMatch(/direct|requested_unit/);
  await h.db.exec(readSql('migrations/20261229000017_backups_and_invite_links.sql')); await copy();
});
