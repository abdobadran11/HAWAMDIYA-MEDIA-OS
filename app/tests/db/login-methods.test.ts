// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, type Harness } from './harness';

let h: Harness;
const id = (n: number) => `00000000-0000-4000-8000-00000000040${n}`;
const CENTRAL = id(1), H_HEAD = id(2), A_HEAD = id(3), GOOGLE = id(4), PHONE = id(5), MEMBER = id(6);
const ask = (who: string | null, unit: string) => h.q(who ? 'authenticated' : 'anon', who, `select public.request_unit('${unit}')`);
const contact = async (who: string, target: string) => (await h.q('authenticated', who, `select public.applicant_email('${target}') c`)).rows[0]?.c;
const row = async (who: string) => (await h.owner(`select status, requested_unit from public.users where id = '${who}'`))[0];

beforeAll(async () => {
  h = await makeDb({ unit: null });
  await h.user(CENTRAL, 'c@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya', 'abu_nomros'] });
  await h.user(H_HEAD, 'hh@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] });
  await h.user(A_HEAD, 'ah@demo.invalid', { status: 'active', roles: ['media_head'], units: ['abu_nomros'] });
  await h.user(MEMBER, 'm@demo.invalid', { status: 'active', roles: ['member'], units: ['hawamdiya'] });
  await h.user(GOOGLE, 'g@demo.invalid', { status: 'pending', meta: { name: 'عضو صناعي', full_name: 'عضو صناعي' } });
  await h.owner(`insert into auth.users (id, email, phone, raw_user_meta_data) values ('${PHONE}', null, '201000000000', '{"name":"عضو بالموبايل","requested_unit":"abu_nomros"}')`);
});

describe('login methods', () => {
  it('an account that arrives without a unit is seen by the central administration only, until it names one', async () => {
    expect(await contact(CENTRAL, GOOGLE)).toBe('g@demo.invalid'); expect(await contact(H_HEAD, GOOGLE)).toBeNull();
    expect((await ask(GOOGLE, 'giza')).error).toMatch(/unknown unit/); expect((await ask(GOOGLE, 'shared')).error).toMatch(/unknown unit/);
    expect((await ask(GOOGLE, 'hawamdiya')).error).toBeUndefined();
    expect(await row(GOOGLE)).toEqual({ status: 'pending', requested_unit: 'hawamdiya' });
    expect(await contact(H_HEAD, GOOGLE)).toBe('g@demo.invalid'); expect(await contact(A_HEAD, GOOGLE)).toBeNull();
  });
  it('the choice is made once, by a waiting applicant, for themselves', async () => {
    expect((await ask(GOOGLE, 'abu_nomros')).error).toMatch(/not authorized/); expect((await ask(MEMBER, 'abu_nomros')).error).toMatch(/not authorized/);
    expect((await ask(null, 'hawamdiya')).error).toMatch(/permission denied/); expect((await row(GOOGLE))?.requested_unit).toBe('hawamdiya');
  });
  it('a number stands in for the missing address, for reviewers of that unit only', async () => {
    expect(await contact(A_HEAD, PHONE)).toBe('201000000000'); expect(await contact(H_HEAD, PHONE)).toBeNull(); expect(await contact(MEMBER, PHONE)).toBeNull();
  });
  it('rolls back and applies again', async () => {
    await h.db.exec(readSql('rollback/20261228000016_down.sql')); expect((await ask(GOOGLE, 'hawamdiya')).error).toMatch(/does not exist/); expect(await contact(A_HEAD, PHONE)).toBeNull();
    await h.db.exec(readSql('migrations/20261228000016_login_methods.sql')); expect(await contact(A_HEAD, PHONE)).toBe('201000000000');
    expect((await h.owner(`select has_function_privilege('anon', 'public.request_unit(text)', 'execute') x`))[0]!.x).toBe(false);
  });
});
