// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, type Harness } from './harness';

let h: Harness;
const id = (n: number) => `00000000-0000-4000-8000-00000000060${n}`;
const OWNER = id(1), MANAGER = id(2), H_HEAD = id(3), WRITER = id(4), CHIEF = id(5);
const BOTH = ['hawamdiya', 'abu_nomros'];
const as = (who: string, sql: string) => h.q('authenticated', who, sql);
const owners = async () => (await h.owner(`select id from public.users where is_owner`)).map((r) => r.id);
const state = async (who: string) => (await h.owner(`select status, (select string_agg(role_key, ',') from public.user_roles where user_id = u.id) roles, (select count(*)::int from public.unit_members where user_id = u.id) units from public.users u where id = '${who}'`))[0];

beforeAll(async () => {
  h = await makeDb({ unit: null });
  await h.user(OWNER, 'o6@demo.invalid', { status: 'active', roles: ['media_head'], units: BOTH });
  await h.user(MANAGER, 'm6@demo.invalid', { status: 'active', roles: ['media_head'], units: BOTH });
  await h.user(H_HEAD, 'h6@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] });
  await h.user(WRITER, 'w6@demo.invalid', { status: 'active', roles: ['content_writer'], units: BOTH });
  await h.user(CHIEF, 'c6@demo.invalid', { status: 'active', roles: ['media_head', 'secretary_general'], units: BOTH });
  await h.owner(`select public.set_site_owner('${OWNER}')`);
});

describe('0018 the owner account', () => {
  it('no other manager can suspend it or change its roles or units, not even leadership', async () => {
    const before = await state(OWNER);
    for (const who of [MANAGER, CHIEF]) for (const call of [`admin_set_status('${OWNER}', 'suspended')`, `admin_set_status('${OWNER}', 'banned')`, `admin_set_roles('${OWNER}', '{content_writer}')`, `admin_set_roles('${OWNER}', '{media_head,designer}')`, `admin_set_units('${OWNER}', '{hawamdiya}')`])
      expect((await as(who, `select public.${call}`)).error, call).toMatch(/owner account is protected/);
    expect(await state(OWNER)).toEqual(before);
  });
  it('the owner still manages the others and their own name', async () => {
    expect((await as(OWNER, `select public.admin_set_status('${WRITER}', 'suspended')`)).error).toBeUndefined(); expect((await as(OWNER, `select public.admin_set_status('${WRITER}', 'active')`)).error).toBeUndefined();
    expect((await as(OWNER, `update public.users set name = 'المالك' where id = '${OWNER}'`)).error).toBeUndefined();
  });
  it('managers still manage each other', async () => {
    expect((await as(MANAGER, `select public.admin_set_roles('${WRITER}', '{content_writer,researcher}')`)).error).toBeUndefined(); expect((await as(MANAGER, `select public.admin_set_units('${WRITER}', '{hawamdiya}')`)).error).toBeUndefined();
  });
  it('nobody can name an owner except the owner, and never by writing the column', async () => {
    for (const who of [MANAGER, CHIEF, WRITER]) expect((await as(who, `select public.transfer_ownership('${who}')`)).error).toMatch(/only the owner/);
    expect((await h.q('anon', null, `select public.transfer_ownership('${MANAGER}')`)).error).toMatch(/permission denied/);
    for (const f of ['set_site_owner', 'place_ownership']) expect((await as(OWNER, `select public.${f}('${MANAGER}')`)).error, f).toMatch(/permission denied/);
    expect((await as(MANAGER, `update public.users set is_owner = true where id = '${MANAGER}'`)).error).toMatch(/permission denied/); expect(await owners()).toEqual([OWNER]);
  });
  it('hands over only to an active manager of both units', async () => {
    for (const who of [H_HEAD, WRITER, id(9)]) expect((await as(OWNER, `select public.transfer_ownership('${who}')`)).error, who).toMatch(/active manager of both/);
    expect((await as(OWNER, `select public.transfer_ownership('${OWNER}')`)).error).toMatch(/already own/);
    await h.owner(`update public.users set status = 'suspended' where id = '${CHIEF}'`); expect((await as(OWNER, `select public.transfer_ownership('${CHIEF}')`)).error).toMatch(/active manager of both/); expect(await owners()).toEqual([OWNER]);
  });
  it('a transfer moves the protection and is recorded', async () => {
    expect((await as(OWNER, `select public.transfer_ownership('${MANAGER}')`)).error).toBeUndefined(); expect(await owners()).toEqual([MANAGER]);
    expect((await as(OWNER, `select public.admin_set_status('${MANAGER}', 'suspended')`)).error).toMatch(/protected/); expect((await as(OWNER, `select public.transfer_ownership('${OWNER}')`)).error).toMatch(/only the owner/);
    expect((await as(MANAGER, `select public.admin_set_status('${OWNER}', 'suspended')`)).error).toBeUndefined();
    expect((await h.owner(`select actor, entity_id from public.audit_log where action = 'ownership_transfer'`))).toEqual([{ actor: OWNER, entity_id: MANAGER }]);
  });
  it('the SQL editor can recover a lost owner', async () => {
    await h.owner(`update public.users set status = 'active' where id = '${OWNER}'`); await h.owner(`select public.set_site_owner('${OWNER}')`); expect(await owners()).toEqual([OWNER]);
    await expect(h.owner(`select public.set_site_owner('${WRITER}')`)).rejects.toThrow(/active manager of both/);
  });
  it('the first administrator of a new site is its owner', async () => {
    const fresh = await makeDb({ unit: null }); await fresh.user(OWNER, 'f6@demo.invalid', { status: 'pending' }); await fresh.owner(`select public.bootstrap_first_admin('${OWNER}')`);
    expect((await fresh.owner(`select is_owner, status from public.users where id = '${OWNER}'`))[0]).toEqual({ is_owner: true, status: 'active' });
  });
  it('rolls back and applies again', async () => {
    await h.db.exec(readSql('rollback/20261229000018_down.sql')); expect((await as(MANAGER, `select public.admin_set_status('${OWNER}', 'suspended')`)).error).toBeUndefined();
    await h.db.exec(readSql('migrations/20261229000018_site_owner.sql')); expect(await owners()).toEqual([]);
    expect((await as(MANAGER, `select public.admin_set_status('${OWNER}', 'active')`)).error).toBeUndefined();
  });
});
