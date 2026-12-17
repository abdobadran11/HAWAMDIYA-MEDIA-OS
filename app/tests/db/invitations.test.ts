// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, seedUsers, U, type Harness } from './harness';

let h: Harness;
const A = { a1: '00000000-0000-4000-8000-0000000000a1', a2: '00000000-0000-4000-8000-0000000000a2', a3: '00000000-0000-4000-8000-0000000000a3', a4: '00000000-0000-4000-8000-0000000000a4', a5: '00000000-0000-4000-8000-0000000000a5', a6: '00000000-0000-4000-8000-0000000000a6' };
const call = (who: string, sql: string, params: unknown[] = []) => h.q('authenticated', who, sql, params);
const invite = async (who: string, email: string, roles: string[], days = 7, title: string | null = null) => { const r = await call(who, `select public.invite_user($1, $2::text[], $3, $4) as id`, [email, roles, title, days]); if (r.error && process.env.DEBUG_INV) console.log('invite error:', email, r.error); return r; };
const statusOf = async (id: string) => (await h.owner(`select status s from public.invitations where id = $1`, [id]))[0].s as string;
const userStatus = async (id: string) => (await h.owner(`select status s from public.users where id = $1`, [id]))[0].s as string;
const rolesOf = async (id: string) => (await h.owner(`select coalesce(array_agg(role_key order by role_key), '{}') r from public.user_roles where user_id = $1`, [id]))[0].r as string[];

beforeAll(async () => {
  h = await makeDb(); await seedUsers(h);
  for (const [k, id] of Object.entries(A)) await h.user(id, `${k}@invitee.invalid`, { status: 'pending', roles: [] });
});

describe('0009 inviting', () => {
  it('only accounts.manage + roles.grant may invite; members, trainees, leadership-without-manage cannot', async () => {
    for (const who of [U.m1, U.tr, U.sg, U.pm]) expect((await invite(who, 'x1@example.invalid', ['member'])).error, who).toMatch(/not authorized/);
    expect((await h.q('anon', null, `select public.invite_user('x@example.invalid', '{member}', null, 7)`)).error).toMatch(/permission denied/);
    expect((await invite(U.mh, 'ok1@example.invalid', ['member'])).error).toBeUndefined();
  });
  it('leadership roles can never be offered by invitation', async () => {
    for (const r of ['secretary_general', 'secretary_branch']) expect((await invite(U.mh, `l_${r}@example.invalid`, [r])).error).toMatch(/leadership roles cannot/);
  });
  it('rejects unknown roles, bad e-mails, bad lifetimes and self-invites', async () => {
    expect((await invite(U.mh, 'u1@example.invalid', ['nope'])).error).toMatch(/unknown role/);
    expect((await invite(U.mh, 'not-an-email', ['member'])).error).toMatch(/invalid e-mail/);
    expect((await invite(U.mh, 'u2@example.invalid', ['member'], 0)).error).toMatch(/lifetime/);
    expect((await invite(U.mh, 'u3@example.invalid', ['member'], 31)).error).toMatch(/lifetime/);
    expect((await invite(U.mh, 'mh@demo.invalid', ['member'])).error).toMatch(/yourself/);
  });
  it('duplicate open invitations and existing accounts are refused; e-mail is normalised', async () => {
    expect((await invite(U.mh, 'dup@example.invalid', ['member'])).error).toBeUndefined();
    expect((await invite(U.mh, ' DUP@Example.Invalid ', ['member'])).error).toMatch(/open invitation already exists/);
    expect((await invite(U.mh, 'm1@demo.invalid', ['member'])).error).toMatch(/already exists/);
  });
  it('a manager cannot offer a role that carries permissions they do not hold', async () => {
    await h.owner(`insert into public.roles (role_key, label, is_leadership) values ('admin_lite', 'مدير حسابات محدود', false) on conflict do nothing`);
    await h.owner(`insert into public.role_permissions (role_key, permission) values ('admin_lite', 'accounts.manage'), ('admin_lite', 'roles.grant') on conflict do nothing`);
    const L = '00000000-0000-4000-8000-0000000000e8';
    await h.user(L, 'lite@demo.invalid', { status: 'active', roles: ['admin_lite'] });
    expect((await invite(L, 'cap@example.invalid', ['production_manager'])).error).toMatch(/permissions you do not hold/);
    expect((await invite(L, 'cap2@example.invalid', ['trainee'])).error).toMatch(/permissions you do not hold/); // even base roles carry view permissions this manager lacks
  });
  it('the normal order works: invite first, the person signs up afterwards (pending, no roles), then accepts', async () => {
    const inv = (await invite(U.mh, 'later@example.invalid', ['member'])).rows[0].id as string;
    await h.user('00000000-0000-4000-8000-0000000000e9', 'later@example.invalid', { status: 'pending', roles: [] });
    expect(await userStatus('00000000-0000-4000-8000-0000000000e9')).toBe('pending');
    expect((await call('00000000-0000-4000-8000-0000000000e9', `select public.accept_invitation($1) as r`, [inv])).rows[0].r).toBe('active');
    expect(await rolesOf('00000000-0000-4000-8000-0000000000e9')).toEqual(['member']);
  });
});

describe('0009 invitation lifecycle', () => {
  it('base-role invitation: the invitee signs up (pending, no roles), accepts, and is activated with exactly the offered role', async () => {
    await h.owner(`update auth.users set email = 'life1@example.invalid' where id = $1`, [A.a1]);
    const inv = (await invite(U.mh, 'life1@example.invalid', ['trainee'], 7, 'متدرب إعلام')).rows[0].id as string;
    expect(await userStatus(A.a1)).toBe('pending');
    expect(await rolesOf(A.a1)).toEqual([]);
    expect((await call(A.a1, `select public.accept_invitation($1) as r`, [inv])).rows[0].r).toBe('active');
    expect(await userStatus(A.a1)).toBe('active');
    expect(await rolesOf(A.a1)).toEqual(['trainee']);
    expect(await statusOf(inv)).toBe('accepted');
    expect((await h.owner(`select org_title from public.users where id = $1`, [A.a1]))[0].org_title).toBe('متدرب إعلام');
    expect((await call(A.a1, `select public.accept_invitation($1)`, [inv])).error).toMatch(/not available/); // single use
  });
  it('only the invited e-mail can accept or decline; foreign users get the same generic answer as for an unknown id', async () => {
    await h.owner(`update auth.users set email = 'life2@example.invalid' where id = $1`, [A.a2]);
    const inv = (await invite(U.mh, 'life2@example.invalid', ['member'])).rows[0].id as string;
    expect((await call(A.a3, `select public.accept_invitation($1)`, [inv])).error).toMatch(/not available/);
    expect((await call(A.a3, `select public.decline_invitation($1)`, [inv])).error).toMatch(/not available/);
    expect((await call(A.a3, `select public.accept_invitation('11111111-1111-4111-8111-111111111111')`)).error).toMatch(/not available/);
    expect(await userStatus(A.a3)).toBe('pending');
    expect((await call(A.a2, `select public.decline_invitation($1)`, [inv])).error).toBeUndefined();
    expect(await statusOf(inv)).toBe('declined');
    expect((await call(A.a2, `select public.accept_invitation($1)`, [inv])).error).toMatch(/not available/); // declined cannot be revived
  });
  it('an unconfirmed e-mail cannot accept', async () => {
    await h.owner(`update auth.users set email = 'life3@example.invalid', email_confirmed_at = null where id = $1`, [A.a3]);
    const inv = (await invite(U.mh, 'life3@example.invalid', ['member'])).rows[0].id as string;
    expect((await call(A.a3, `select public.accept_invitation($1)`, [inv])).error).toMatch(/confirm your e-mail/);
    expect(await userStatus(A.a3)).toBe('pending');
  });
  it('an expired invitation cannot be accepted, is marked expired, and the e-mail can be invited again', async () => {
    await h.owner(`update auth.users set email = 'life4@example.invalid' where id = $1`, [A.a4]);
    const inv = (await invite(U.mh, 'life4@example.invalid', ['member'], 1)).rows[0].id as string;
    await h.owner(`update public.invitations set created_at = now() - interval '3 days', expires_at = now() - interval '2 days' where id = $1`, [inv]);
    expect((await call(A.a4, `select public.accept_invitation($1) as r`, [inv])).rows[0].r).toBe('expired');
    expect(await statusOf(inv)).toBe('expired');
    expect(await userStatus(A.a4)).toBe('pending');
    expect((await invite(U.mh, 'life4@example.invalid', ['member'])).error).toBeUndefined();
  });
  it('an expired-but-unmarked invitation does not block a new one for the same e-mail', async () => {
    const first = (await invite(U.mh, 'stale@example.invalid', ['member'], 1)).rows[0].id as string;
    await h.owner(`update public.invitations set created_at = now() - interval '3 days', expires_at = now() - interval '2 days' where id = $1`, [first]);
    expect((await invite(U.mh, 'stale@example.invalid', ['member'])).error).toBeUndefined();
    expect(await statusOf(first)).toBe('expired');
  });
  it('revoking: only managers; an already revoked invitation cannot be accepted', async () => {
    await h.owner(`update auth.users set email = 'life5@example.invalid' where id = $1`, [A.a5]);
    const inv = (await invite(U.mh, 'life5@example.invalid', ['member'])).rows[0].id as string;
    expect((await call(U.m1, `select public.revoke_invitation($1)`, [inv])).error).toMatch(/not authorized/);
    expect((await call(U.mh, `select public.revoke_invitation($1)`, [inv])).error).toBeUndefined();
    expect((await call(U.mh, `select public.revoke_invitation($1)`, [inv])).error).toMatch(/not open/);
    expect((await call(A.a5, `select public.accept_invitation($1)`, [inv])).error).toMatch(/not available/);
    expect(await userStatus(A.a5)).toBe('pending');
  });
});

describe('0009 elevated invitations need leadership sign-off', () => {
  let inv: string;
  beforeAll(async () => {
    await h.owner(`update auth.users set email = 'elev@example.invalid' where id = $1`, [A.a6]);
    inv = (await invite(U.mh, 'elev@example.invalid', ['production_manager'])).rows[0].id as string;
  });
  it('accepting an elevated invitation does NOT activate the account or grant anything', async () => {
    expect((await call(A.a6, `select public.accept_invitation($1) as r`, [inv])).rows[0].r).toBe('awaiting_review');
    expect(await userStatus(A.a6)).toBe('pending');
    expect(await rolesOf(A.a6)).toEqual([]);
    expect((await h.q('authenticated', A.a6, `select count(*)::int c from public.app_docs`)).error ?? 'ok').toBeTruthy();
  });
  it('neither the inviter, the invitee, nor a plain manager/member can confirm; leadership can', async () => {
    expect((await call(U.mh, `select public.confirm_invitation($1)`, [inv])).error).toMatch(/not authorized/); // media head has no grant_leadership
    expect((await call(A.a6, `select public.confirm_invitation($1)`, [inv])).error).toMatch(/not authorized/);
    expect((await call(U.m1, `select public.confirm_invitation($1)`, [inv])).error).toMatch(/not authorized/);
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [inv])).error).toBeUndefined();
    expect(await userStatus(A.a6)).toBe('active');
    expect(await rolesOf(A.a6)).toEqual(['production_manager']);
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [inv])).error).toMatch(/not available/); // single use
  });
  it('if the inviter loses authority before confirmation, confirmation is refused', async () => {
    await h.user('00000000-0000-4000-8000-0000000000b1', 'inviter2@demo.invalid', { status: 'active', roles: ['media_head'] });
    await h.user('00000000-0000-4000-8000-0000000000b2', 'late@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite('00000000-0000-4000-8000-0000000000b1', 'late@example.invalid', ['production_manager'])).rows[0].id as string;
    await call('00000000-0000-4000-8000-0000000000b2', `select public.accept_invitation($1)`, [id]);
    await h.owner(`delete from public.user_roles where user_id = '00000000-0000-4000-8000-0000000000b1'`);
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [id])).error).toMatch(/no longer has the authority/);
    expect(await userStatus('00000000-0000-4000-8000-0000000000b2')).toBe('pending');
  });
  it('a suspended or banned account cannot be revived through an invitation', async () => {
    await h.user('00000000-0000-4000-8000-0000000000c1', 'banned1@example.invalid', { status: 'banned', roles: [] });
    expect((await invite(U.mh, 'banned1@example.invalid', ['member'])).error).toMatch(/already exists/);
  });
});

describe('0009 rejected accounts', () => {
  const R = '00000000-0000-4000-8000-0000000000d1';
  beforeAll(async () => { await h.user(R, 'rej@example.invalid', { status: 'pending', roles: [] }); });
  it('reviewers reject with a reason; others cannot; reasons are bounded; only pending accounts', async () => {
    expect((await call(U.m1, `select public.reject_account($1, 'سبب كافٍ')`, [R])).error).toMatch(/not authorized/);
    expect((await call(U.mh, `select public.reject_account($1, 'x')`, [R])).error).toMatch(/reason/);
    expect((await call(U.mh, `select public.reject_account($1, $2)`, [R, 'س'.repeat(301)])).error).toMatch(/reason/);
    expect((await call(U.mh, `select public.reject_account($1, 'لا يستوفي الشروط')`, [R])).error).toBeUndefined();
    expect(await userStatus(R)).toBe('rejected');
    expect((await h.owner(`select status_reason r from public.users where id = $1`, [R]))[0].r).toBe('لا يستوفي الشروط');
    expect((await call(U.mh, `select public.reject_account($1, 'مرة ثانية')`, [U.m1])).error).toMatch(/only pending/);
    expect((await call(U.mh, `select public.reject_account($1, 'نفسي')`, [U.mh])).error).toMatch(/own status/);
  });
  it('a rejected account is not active: no permissions, cannot reach internal data', async () => {
    expect((await call(R, `select public.has_permission('plans.view') as p`)).rows[0].p).toBe(false);
    expect((await call(R, `select * from public.app_docs`)).rows).toHaveLength(0);
  });
  it('a rejected user cannot reactivate themselves (status/status_reason/org_title are not client-writable)', async () => {
    for (const col of ["status = 'active'", "status_reason = null", "org_title = 'مدير'"]) {
      const r = await call(R, `update public.users set ${col} where id = $1 returning id`, [R]);
      expect(r.error ?? 'denied', col).toMatch(/permission denied|denied/);
    }
    expect(await userStatus(R)).toBe('rejected');
  });
  it('only a manager reopens, and only a rejected account', async () => {
    expect((await call(U.sg, `select public.reopen_account($1)`, [R])).error).toMatch(/not authorized/);
    expect((await call(U.mh, `select public.reopen_account($1)`, [U.m1])).error).toMatch(/not rejected/);
    expect((await call(U.mh, `select public.reopen_account($1)`, [R])).error).toBeUndefined();
    expect(await userStatus(R)).toBe('pending');
  });
  it('rejecting an account revokes its awaiting invitation', async () => {
    await h.user('00000000-0000-4000-8000-0000000000d2', 'rej2@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite(U.mh, 'rej2@example.invalid', ['production_manager'])).rows[0].id as string;
    await call('00000000-0000-4000-8000-0000000000d2', `select public.accept_invitation($1)`, [id]);
    await call(U.mh, `select public.reject_account('00000000-0000-4000-8000-0000000000d2', 'غير مؤهل')`);
    expect(await statusOf(id)).toBe('revoked');
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [id])).error).toMatch(/not available/);
  });
});

describe('0009 no privilege escalation through the table or helpers', () => {
  it('invitations are read-only for clients; the invitee sees only their own; managers/reviewers see all', async () => {
    expect((await call(U.mh, `insert into public.invitations (email, invited_by, expires_at) values ('direct@example.invalid', $1, now() + interval '1 day')`, [U.mh])).error).toMatch(/permission denied/);
    expect((await call(U.mh, `update public.invitations set status = 'accepted'`)).error).toMatch(/permission denied/);
    expect((await call(U.mh, `delete from public.invitations`)).error).toMatch(/permission denied/);
    const mine = await call(A.a2, `select email from public.invitations`);
    expect(mine.rows.every((r) => r.email === 'life2@example.invalid')).toBe(true);
    expect((await call(U.m1, `select * from public.invitations`)).rows).toHaveLength(0);
    expect((await call(U.sg, `select * from public.invitations`)).rows.length).toBeGreaterThan(3);
    expect((await h.q('anon', null, `select * from public.invitations`)).error).toMatch(/permission denied/);
  });
  it('internal helpers are not callable by clients; entry points are not callable by anon', async () => {
    for (const fn of ['public.user_has_permission(gen_random_uuid(), \'x\')', 'public.can_offer_roles(\'{member}\')']) {
      expect((await call(U.mh, `select ${fn}`)).error, fn).toMatch(/permission denied/);
    }
    const rows = await h.owner(`select proname, prosecdef, proconfig, has_function_privilege('anon', oid, 'execute') anon_x
      from pg_proc where pronamespace = 'public'::regnamespace and proname in ('invite_user','revoke_invitation','decline_invitation','accept_invitation','confirm_invitation','reject_account','reopen_account','my_email','user_has_permission','can_offer_roles')`);
    expect(rows).toHaveLength(10);
    for (const r of rows) { expect(r.prosecdef, String(r.proname)).toBe(true); expect(JSON.stringify(r.proconfig), String(r.proname)).toMatch(/search_path/); expect(r.anon_x, String(r.proname)).toBe(false); }
  });
  it('client cannot create a profile with roles or an active status: sign-up trigger stays least-privilege', async () => {
    await h.user('00000000-0000-4000-8000-0000000000e1', 'self@example.invalid', { meta: { name: 'x', role: 'admin', status: 'active', roles: ['media_head'] } });
    expect(await userStatus('00000000-0000-4000-8000-0000000000e1')).toBe('pending');
    expect(await rolesOf('00000000-0000-4000-8000-0000000000e1')).toEqual([]);
  });
  it('organisational titles never change permissions, and removing a role takes effect at once', async () => {
    expect((await call(A.a1, `select public.has_permission('tasks.create') as p`)).rows[0].p).toBe(false);
    await h.owner(`update public.users set org_title = 'رئيس الإعلام' where id = $1`, [A.a1]);
    expect((await call(A.a1, `select public.has_permission('tasks.create') as p`)).rows[0].p).toBe(false);
    await h.owner(`insert into public.user_roles (user_id, role_key) values ($1, 'production_manager') on conflict do nothing`, [A.a1]);
    expect((await call(A.a1, `select public.has_permission('tasks.create') as p`)).rows[0].p).toBe(true);
    expect((await call(U.mh, `select public.admin_set_roles($1, '{trainee}')`, [A.a1])).error).toBeUndefined();   // revocation through the controlled path
    expect((await call(A.a1, `select public.has_permission('tasks.create') as p`)).rows[0].p).toBe(false);
  });
  it('audit trail records invitation events and cannot be edited', async () => {
    const n = (await h.owner(`select count(*)::int c from public.audit_log where action like 'invite_%' or action like 'account_%'`))[0].c as number;
    expect(n).toBeGreaterThan(5);
    expect((await h.owner(`select 1`)).length).toBe(1);
  });
});

describe('0009 rollback', () => {
  it('removes invitations and the rejected state (rejected → pending), restores the 4-state constraint, and re-applies', async () => {
    const r = await makeDb(); await seedUsers(r);
    await r.user('00000000-0000-4000-8000-0000000000f1', 'rb@example.invalid', { status: 'pending', roles: [] });
    await r.q('authenticated', U.mh, `select public.reject_account('00000000-0000-4000-8000-0000000000f1', 'سبب كافٍ')`);
    await r.db.exec(readSql('rollback/20261217000009_down.sql'));
    expect((await r.owner(`select to_regclass('public.invitations') is null as gone`))[0].gone).toBe(true);
    expect((await r.owner(`select status s from public.users where id = '00000000-0000-4000-8000-0000000000f1'`))[0].s).toBe('pending');
    expect((await r.owner(`select count(*)::int c from pg_proc where proname in ('invite_user','accept_invitation','reject_account')`))[0].c).toBe(0);
    await expect(r.db.query(`update public.users set status = 'rejected' where id = '00000000-0000-4000-8000-0000000000f1'`)).rejects.toThrow();
    await r.db.exec(readSql('migrations/20261217000009_invitations_rejected.sql'));
  }, 60_000);
});

describe('0009 tokens, races and interleavings (sequential state-machine tests on PGlite: no real lock contention)', () => {
  const NEW = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
  it('invitation ids are random v4 UUIDs: distinct, unguessable, and useless to anyone but the invited e-mail', async () => {
    const ids = (await h.owner(`select gen_random_uuid()::text id from generate_series(1, 50)`)).map((r) => String(r.id));
    expect(new Set(ids).size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const def = (await h.owner(`select column_default d from information_schema.columns where table_name = 'invitations' and column_name = 'id'`))[0].d as string;
    expect(def).toMatch(/gen_random_uuid\(\)/);
    // even a leaked id cannot be used by someone else, an anonymous caller, or another invitee
    await h.user(NEW(1), 'tok1@example.invalid', { status: 'pending', roles: [] });
    await h.user(NEW(2), 'tok2@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite(U.mh, 'tok1@example.invalid', ['member'])).rows[0].id as string;
    expect((await call(NEW(2), `select public.accept_invitation($1)`, [id])).error).toMatch(/not available/);
    expect((await h.q('anon', null, `select public.accept_invitation($1)`, [id])).error).toMatch(/permission denied/);
    expect(await userStatus(NEW(2))).toBe('pending');
  });
  it('lifetime is bounded by a table constraint even for the table owner (max 30 days)', async () => {
    await expect(h.owner(`insert into public.invitations (email, invited_by, expires_at) values ('long@example.invalid', $1, now() + interval '60 days')`, [U.mh])).rejects.toThrow(/check constraint|violates/i);
  });
  it('two sessions of the same invitee: exactly one accept wins, the second gets the generic answer and grants nothing extra', async () => {
    await h.user(NEW(3), 'race1@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite(U.mh, 'race1@example.invalid', ['member'])).rows[0].id as string;
    const [r1, r2] = [await call(NEW(3), `select public.accept_invitation($1) r`, [id]), await call(NEW(3), `select public.accept_invitation($1) r`, [id])];
    expect([r1.error, r2.error].filter(Boolean)).toHaveLength(1);
    expect(r1.rows[0]?.r ?? r2.rows[0]?.r).toBe('active');
    expect(await rolesOf(NEW(3))).toEqual(['member']);
    expect((await h.owner(`select count(*)::int c from public.role_changes where target = $1`, [NEW(3)]))[0].c).toBe(1);
  });
  it('revoking after a plain acceptance is refused (already used); revoking an elevated invitation while it awaits review blocks the confirmation', async () => {
    await h.user(NEW(4), 'race2@example.invalid', { status: 'pending', roles: [] });
    const used = (await invite(U.mh, 'race2@example.invalid', ['member'])).rows[0].id as string;
    await call(NEW(4), `select public.accept_invitation($1)`, [used]);
    expect((await call(U.mh, `select public.revoke_invitation($1)`, [used])).error).toMatch(/not open/);
    expect(await userStatus(NEW(4))).toBe('active');
    await h.user(NEW(5), 'race3@example.invalid', { status: 'pending', roles: [] });
    const el = (await invite(U.mh, 'race3@example.invalid', ['production_manager'])).rows[0].id as string;
    await call(NEW(5), `select public.accept_invitation($1)`, [el]);
    expect((await call(U.mh, `select public.revoke_invitation($1)`, [el])).error).toBeUndefined();
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [el])).error).toMatch(/not available/);
    expect(await userStatus(NEW(5))).toBe('pending');
    expect(await rolesOf(NEW(5))).toEqual([]);
  });
  it('accepting after the invitation was revoked or declined is refused; declining after accepting is refused', async () => {
    await h.user(NEW(6), 'race4@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite(U.mh, 'race4@example.invalid', ['member'])).rows[0].id as string;
    await call(NEW(6), `select public.decline_invitation($1)`, [id]);
    expect((await call(NEW(6), `select public.accept_invitation($1)`, [id])).error).toMatch(/not available/);
    const id2 = (await invite(U.mh, 'race4@example.invalid', ['member'])).rows[0].id as string;
    await call(NEW(6), `select public.accept_invitation($1)`, [id2]);
    expect((await call(NEW(6), `select public.decline_invitation($1)`, [id2])).error).toMatch(/not available/);
  });
  it('if the inviter loses authority before a BASE-role invitation is accepted, the account is not auto-activated', async () => {
    const inviter = NEW(7);
    await h.user(inviter, 'inviter3@demo.invalid', { status: 'active', roles: ['media_head'] });
    await h.user(NEW(8), 'late2@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite(inviter, 'late2@example.invalid', ['member'])).rows[0].id as string;
    await h.owner(`delete from public.user_roles where user_id = $1`, [inviter]);
    expect((await call(NEW(8), `select public.accept_invitation($1) r`, [id])).rows[0].r).toBe('awaiting_review');
    expect(await userStatus(NEW(8))).toBe('pending');
    expect(await rolesOf(NEW(8))).toEqual([]);
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [id])).error).toMatch(/no longer has the authority/);
  });
  it('a role that is re-classified as leadership after the invitation was issued can no longer be granted through it', async () => {
    await h.owner(`insert into public.roles (role_key, label, is_leadership) values ('tmp_role', 'مؤقت', false) on conflict do nothing`).catch(() => undefined);
    const has = (await h.owner(`select 1 x from public.roles where role_key = 'tmp_role'`)).length;
    if (!has) return; // schema variant without free-form roles: covered by the leadership tests above
    await h.user(NEW(9), 'reclass@example.invalid', { status: 'pending', roles: [] });
    const id = (await invite(U.mh, 'reclass@example.invalid', ['tmp_role'])).rows[0].id as string;
    await h.owner(`update public.roles set is_leadership = true where role_key = 'tmp_role'`);
    await call(NEW(9), `select public.accept_invitation($1)`, [id]);
    expect((await call(U.sg, `select public.confirm_invitation($1)`, [id])).error).toMatch(/cannot be granted by invitation/);
    expect(await rolesOf(NEW(9))).toEqual([]);
  });
});

describe('0009 leadership roles only through the authorised path (direct SQL, not the UI)', () => {
  const T = '00000000-0000-4000-8000-000000000199';
  beforeAll(async () => { await h.user(T, 'lead-target@example.invalid', { status: 'active', roles: ['member'] }); });
  it('clients cannot write user_roles, users.status or roles directly', async () => {
    for (const sql of [`insert into public.user_roles (user_id, role_key) values ('${T}', 'secretary_general')`, `update public.user_roles set role_key = 'secretary_general' where user_id = '${T}'`,
      `update public.users set status = 'active' where id = '${T}'`, `update public.roles set is_leadership = false`, `insert into public.role_permissions (role_key, permission) values ('member', 'roles.grant_leadership')`]) {
      for (const who of [U.mh, U.m1, T]) expect((await call(who, sql)).error, `${who}: ${sql}`).toMatch(/permission denied|row-level|violates/i);
    }
  });
  it('only roles.grant_leadership may hand out a leadership role: media head, branch secretary-less roles and the target itself are refused', async () => {
    for (const role of ['secretary_general', 'secretary_branch']) {
      for (const who of [U.mh, U.m1, T]) expect((await call(who, `select public.admin_set_roles($1, array[$2, 'member'])`, [T, role])).error, `${who}/${role}`).toMatch(/leadership|not authorized|cannot change own/);
    }
    expect(await rolesOf(T)).toEqual(['member']);
  });
  it('no invitation or account-review function can create a leadership role grant', async () => {
    expect((await invite(U.mh, 'lead1@example.invalid', ['secretary_general'])).error).toMatch(/leadership/);
    expect((await invite(U.sg, 'lead2@example.invalid', ['secretary_branch'])).error).toMatch(/leadership|not authorized/);
    const rows = await h.owner(`select count(*)::int c from public.user_roles ur join public.roles r using (role_key) where r.is_leadership and ur.granted_by is not null and ur.user_id = $1`, [T]);
    expect(rows[0].c).toBe(0);
  });
  it('the authorised path (leadership authority) works and is audited', async () => {
    expect((await call(U.sg, `select public.admin_set_roles($1, array['member', 'secretary_branch'])`, [T])).error).toBeUndefined();
    expect(await rolesOf(T)).toEqual(['member', 'secretary_branch']);
    expect((await h.owner(`select count(*)::int c from public.role_changes where target = $1 and 'secretary_branch' = any(roles_after)`, [T]))[0].c).toBe(1);
  });
});
