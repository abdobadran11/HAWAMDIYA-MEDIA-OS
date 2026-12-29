// @vitest-environment node
// Runs against a REAL Supabase stack (scripts/local-supabase/up.sh): official Postgres, Auth and REST, reached over HTTP with supabase-js,
// exactly as two people on two devices would. Skipped when the stack is not running; `npm run test:real` fails instead of skipping.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { SupabaseGateway, type DocClient } from '@/data/gateway';
import type { DB } from '@/data/db';

const envFile = fileURLToPath(new URL('../../../.local-supabase/env', import.meta.url));
const present = existsSync(envFile);
const env = present ? Object.fromEntries(readFileSync(envFile, 'utf8').trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; })) : {};
if (present && !/^http:\/\/127\.0\.0\.1:/.test(env.SUPABASE_URL)) throw new Error('these tests only ever run against the local stack');
if (!present && process.env.REQUIRE_REAL === '1') throw new Error('start the stack first: bash scripts/local-supabase/up.sh');

const run = Date.now().toString(36); const PW = `Synthetic-${run}-pass`;
const device = () => createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const mail = (n: string) => `${n}.${run}@demo.invalid`;
const people = {} as Record<string, { c: SupabaseClient; id: string }>;
async function signUp(n: string, unit?: string) {
  const c = device(); const { data, error } = await c.auth.signUp({ email: mail(n), password: PW, options: { data: { name: `عضو ${n}`, ...(unit ? { requested_unit: unit } : {}), role: 'admin', status: 'active' } } });
  if (error || !data.user) throw new Error(error?.message ?? 'no user'); people[n] = { c, id: data.user.id }; return people[n];
}
const doc = (id: string, over: object = {}) => ({ collection: 'content', id: `${id}_${run}`, data: { type: 'news', title: 'خبر صناعي للاختبار', summary: 'ملخص', body: 'نص', status: 'draft', ...over } });

describe.skipIf(!present)('real Supabase: sign-up, approval, shared data, the border between the secretariats', () => {
  beforeAll(async () => {
    const svc = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
    await signUp('admin');
    const boot = await svc.rpc('bootstrap_first_admin', { target: people.admin.id });
    // a second run on the same stack already has its administrator: use a fresh stack
    if (boot.error) throw new Error(`${boot.error.message} — restart the stack: bash scripts/local-supabase/up.sh`);
  }, 30_000);

  it('a new account is pending with no roles, whatever it claims, and can read or write nothing', async () => {
    const p = await signUp('writer', 'hawamdiya');
    expect((await p.c.from('users').select('status, role, requested_unit')).data).toEqual([{ status: 'pending', role: 'moderator', requested_unit: 'hawamdiya' }]);
    expect((await p.c.from('app_docs').select('id')).data).toEqual([]);
    expect((await p.c.from('app_docs').insert(doc('early'))).error).toBeTruthy();
    expect((await p.c.rpc('bootstrap_first_admin', { target: p.id })).error).toBeTruthy();
  });
  it('the administrator sees the request with its e-mail and approves it into a unit with a role', async () => {
    const { c } = people.admin; const w = people.writer;
    expect((await c.from('users').select('id').eq('status', 'pending').eq('id', w.id)).data).toHaveLength(1); expect((await c.rpc('applicant_email', { target: w.id })).data).toBe(mail('writer'));
    expect((await c.rpc('approve_account', { target: w.id, p_unit: 'hawamdiya', p_roles: ['content_writer'] })).error).toBeNull();
    await signUp('headB', 'abu_nomros'); expect((await c.rpc('approve_account', { target: people.headB.id, p_unit: 'abu_nomros', p_roles: ['deputy_media_head'] })).error).toBeNull();
    await signUp('mateA', 'hawamdiya'); expect((await c.rpc('approve_account', { target: people.mateA.id, p_unit: 'hawamdiya', p_roles: ['content_writer'] })).error).toBeNull();
  });
  it('two people on two devices share data through the app’s own gateway; an edit by one reaches the other', async () => {
    const A = new SupabaseGateway(people.writer.c as unknown as DocClient), B = new SupabaseGateway(people.mateA.c as unknown as DocClient);
    const item = { id: `g_${run}`, ...doc('x').data }; await A.save([{ collection: 'content', id: item.id, op: 'upsert', data: item }]);
    const seen = async (g: SupabaseGateway) => ((await g.load()) as DB).content.find((x) => x.id === item.id);
    expect((await seen(B))?.title).toBe(item.title);
    await B.save([{ collection: 'content', id: item.id, op: 'upsert', data: { ...item, title: 'عنوان عدّله الزميل' } }]); expect((await seen(A))?.title).toBe('عنوان عدّله الزميل');
  });
  it('the other secretariat sees none of it and cannot reach the people either', async () => {
    const b = people.headB.c;
    expect((await b.from('app_docs').select('id').eq('id', `g_${run}`)).data).toEqual([]); expect((await b.from('users').select('id').eq('id', people.writer.id)).data).toEqual([]);
    expect((await b.from('app_docs').update({ data: doc('x').data }).eq('id', `g_${run}`).select('id')).data).toEqual([]);
    expect((await b.rpc('admin_set_status', { target: people.writer.id, new_status: 'suspended' })).error).toBeTruthy();
    expect((await b.from('app_docs').insert(doc('cross', { unit: 'hawamdiya' }))).error).toBeTruthy();
  });
  it('review, approval and publication: the author cannot approve, the public sees the item only at the end', async () => {
    const w = people.writer.c, a = people.admin.c, pub = device(); const d = doc('pub'); const vis = async () => (await pub.from('public_content').select('*').eq('id', d.id)).data ?? [];
    expect((await w.from('app_docs').insert(d)).error).toBeNull();
    const rq = await w.rpc('request_approval', { p_kind: 'publish', p_title: 'نشر', p_subject_type: 'content', p_subject_id: d.id }); expect(rq.error).toBeNull();
    const set = (c: SupabaseClient, over: object) => c.from('app_docs').update({ data: { ...d.data, unit: 'hawamdiya', approvalId: rq.data, ...over } }).eq('id', d.id).select('id');
    expect((await set(w, { status: 'in_review' })).error).toBeNull(); expect((await w.rpc('decide_approval', { p_request: rq.data, p_decision: 'approve', p_comment: '' })).error).toBeTruthy();
    expect((await set(a, { status: 'published' })).error).toBeTruthy(); expect(await vis()).toHaveLength(0);
    expect((await a.rpc('decide_approval', { p_request: rq.data, p_decision: 'approve', p_comment: '' })).error).toBeNull();
    expect((await set(a, { status: 'approved' })).error).toBeNull(); expect((await set(a, { status: 'published', publishedAt: new Date().toISOString() })).error).toBeNull();
    const row = (await vis())[0]; expect(row).toMatchObject({ title: d.data.title, unit: 'hawamdiya' }); expect(JSON.stringify(row)).not.toContain(people.writer.id);
    expect((await pub.from('app_docs').select('id')).error).toBeTruthy(); expect((await pub.from('users').select('id')).error).toBeTruthy();
  });
  it('suspending an account cuts its access at once, even with a session that is still valid', async () => {
    const m = people.mateA; expect((await m.c.from('app_docs').select('id')).data?.length).toBeGreaterThan(0);
    expect((await people.admin.c.rpc('admin_set_status', { target: m.id, new_status: 'suspended' })).error).toBeNull(); expect((await m.c.from('app_docs').select('id')).data).toEqual([]);
    expect((await people.admin.c.rpc('admin_set_status', { target: m.id, new_status: 'active' })).error).toBeNull(); expect((await m.c.from('app_docs').select('id')).data?.length).toBeGreaterThan(0);
  });
  it('a wrong password, a short password and a forged token are refused; signing out everywhere ends other sessions', async () => {
    expect((await device().auth.signInWithPassword({ email: mail('writer'), password: 'not-the-password' })).error).toBeTruthy(); expect((await device().auth.signUp({ email: mail('weak'), password: 'short' })).error).toBeTruthy();
    const forged = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { global: { headers: { Authorization: 'Bearer eyJhbGciOiJub25lIn0.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.' } }, auth: { persistSession: false } }); expect((await forged.from('users').select('id')).error).toBeTruthy();
    const one = device(), two = device(); for (const c of [one, two]) expect((await c.auth.signInWithPassword({ email: mail('writer'), password: PW })).error).toBeNull();
    expect((await one.auth.signOut({ scope: 'global' })).error).toBeNull(); expect((await two.auth.refreshSession()).error).toBeTruthy();
  });
  it('files: only into one’s own unit, only the allowed types, and readable by visitors', async () => {
    const store = (n: string) => people[n].c.storage.from('site-media'); const png = new Blob([Uint8Array.from([137, 80, 78, 71])], { type: 'image/png' }); const name = `${crypto.randomUUID()}.png`;
    expect((await store('writer').upload(`hawamdiya/${name}`, png)).error).toBeNull();
    for (const [who, path] of [['writer', `abu_nomros/${name}`], ['writer', `shared/${name}`], ['headB', `hawamdiya/${crypto.randomUUID()}.png`], ['writer', 'hawamdiya/any-name.png']]) expect((await store(who!).upload(path!, png)).error, `${who} ${path}`).toBeTruthy();
    expect((await store('writer').upload(`hawamdiya/${crypto.randomUUID()}.png`, new Blob(['<svg/>'], { type: 'image/svg+xml' }))).error).toBeTruthy();
    expect((await device().storage.from('site-media').upload(`hawamdiya/${crypto.randomUUID()}.png`, png)).error).toBeTruthy();
    expect((await fetch(device().storage.from('site-media').getPublicUrl(`hawamdiya/${name}`).data.publicUrl)).status).toBe(200);
    await store('headB').remove([`hawamdiya/${name}`]); expect((await store('writer').list('hawamdiya', { search: name })).data).toHaveLength(1);
  });
  it('a secretariat edits its own page only, and visitors read it', async () => {
    const b = people.headB.c; const page = (unit: string) => ({ collection: 'unit_pages', id: unit, data: { id: unit, unit, about: `نبذة ${run}` } });
    expect((await b.from('app_docs').insert(page('abu_nomros'))).error).toBeNull(); expect((await b.from('app_docs').insert(page('hawamdiya'))).error).toBeTruthy(); expect((await b.from('app_docs').insert({ collection: 'site', id: 'config', data: { sections: [], counters: [], autoplay: true } })).error).toBeTruthy();
    expect((await device().from('public_units').select('id, about').eq('id', 'abu_nomros')).data).toEqual([{ id: 'abu_nomros', about: `نبذة ${run}` }]);
  });
  it('the system overview answers central management only', async () => {
    expect((await people.headB.c.rpc('system_overview')).error).toBeTruthy(); expect((await device().rpc('system_overview')).error).toBeTruthy();
  });
  it('a deleted item comes back from a backup kept by the server, and only managers can reach the copies', async () => {
    const a = people.admin.c, w = people.writer.c; await w.auth.signInWithPassword({ email: mail('writer'), password: PW }); const d = doc('kept'); expect((await w.from('app_docs').insert(d)).error).toBeNull();
    const b = await a.rpc('create_backup', { p_note: '' }); expect(b.error).toBeNull(); expect((await w.rpc('create_backup', { p_note: '' })).error).toBeTruthy(); expect((await w.from('backups').select('id')).data).toEqual([]);
    expect((await a.from('app_docs').delete().eq('id', d.id)).error).toBeNull(); expect((await w.from('app_docs').select('id').eq('id', d.id)).data).toEqual([]);
    const r = await a.rpc('restore_backup', { p_id: b.data, p_reason: 'حُذف بالخطأ', p_changed: false }); expect(r.error).toBeNull(); expect(r.data).toMatchObject({ restored: 1, skipped: 0 });
    expect((await w.from('app_docs').select('owner_id').eq('id', d.id)).data).toEqual([{ owner_id: people.writer.id }]);
    expect((await a.rpc('backup_file', { p_id: b.data })).data.docs.some((x: { id: string }) => x.id === d.id)).toBe(true); expect((await a.from('backups').select('docs')).error).toBeTruthy(); expect((await a.rpc('daily_backup')).data).toBeNull();
  });
  it('visits are counted for the public and reported to those who may read reports', async () => {
    const v = device(); const before = Number((await v.from('public_counters').select('visits').single()).data!.visits); expect((await v.rpc('record_analytics', { p_metric: 'visits', p_subject: '' })).error).toBeNull();
    expect(Number((await v.from('public_counters').select('visits').single()).data!.visits)).toBe(before + 1); const today = new Date().toISOString().slice(0, 10);
    expect((await v.rpc('analytics_summary', { p_from: today, p_to: today })).error).toBeTruthy(); expect((await people.admin.c.rpc('analytics_summary', { p_from: today, p_to: today })).data).toEqual([{ day: today, metric: 'visits', subject: '', views: before + 1 }]);
  });
  it('an invitation opens the account of the invited address with its role and unit', async () => {
    const i = await people.admin.c.rpc('invite_member', { p_email: mail('guest'), p_roles: ['content_writer'], p_unit: 'abu_nomros' }); expect(i.error).toBeNull(); await signUp('guest'); await signUp('stranger');
    expect((await people.stranger.c.rpc('accept_invitation', { p_id: i.data })).error).toBeTruthy(); expect((await people.guest.c.rpc('accept_invitation', { p_id: i.data })).data).toBe('active');
    expect((await people.guest.c.from('unit_members').select('unit_id').eq('user_id', people.guest.id)).data).toEqual([{ unit_id: 'abu_nomros' }]); expect((await people.guest.c.from('app_docs').insert(doc('guest', { unit: 'abu_nomros' }))).error).toBeNull();
  });
});
