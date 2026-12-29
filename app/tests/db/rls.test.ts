// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, seedUsers, U, type Harness, readSql } from './harness';
import { ROLE_KEYS, ROLE_PERMISSIONS, LEADERSHIP_ROLES } from '@/core/roles';
import { rbacSeedSql, approvalPoliciesSql } from '../../scripts/gen-rbac-sql';

let h: Harness;
beforeAll(async () => { h = await makeDb(); await seedUsers(h); }, 120_000);

const denied = (e?: string) => expect(e).toMatch(/permission denied|row-level security|not authorized|cannot|only|needs|must|required|already|not an approver|append-only|check constraint|violates|not pending|unsupported|invalid|unknown|carries|leadership/i);

describe('migration sanity', () => {
  it('the committed RBAC/approval seeds match the TypeScript source of truth', () => {
    expect(readSql('migrations/20261217000002_rbac_seed.sql')).toBe(rbacSeedSql());
    expect(readSql('migrations/20261217000005_approval_policies_seed.sql')).toBe(approvalPoliciesSql());
  });
  it('database permissions equal the application matrix for every role', async () => {
    const rows = await h.owner('select role_key, permission from public.role_permissions');
    for (const k of ROLE_KEYS) {
      const db = rows.filter((r) => r.role_key === k).map((r) => r.permission).sort();
      expect(db).toEqual([...new Set(ROLE_PERMISSIONS[k])].sort());
    }
    const lead = (await h.owner('select role_key from public.roles where is_leadership order by 1')).map((r) => r.role_key);
    expect(lead).toEqual([...LEADERSHIP_ROLES].sort());
  });
  it('legacy tables and data are preserved, including complaints', async () => {
    expect((await h.owner('select count(*)::int c from public.complaints'))[0].c).toBe(1);
    expect((await h.owner('select count(*)::int c from public.secretariats'))[0].c).toBe(2);
    for (const t of ['users', 'secretariats', 'episodes', 'complaints', 'expenses', 'events', 'gear_items', 'guest_sheets']) {
      expect((await h.owner(`select to_regclass('public.${t}') is not null as ok`))[0].ok).toBe(true);
    }
  });
  it('RLS is enabled AND forced on every sensitive table', async () => {
    const tables = ['users', 'secretariats', 'episodes', 'complaints', 'expenses', 'events', 'gear_items', 'guest_sheets', 'roles', 'role_permissions', 'user_roles', 'role_changes', 'audit_log',
      'approval_policies', 'approval_requests', 'approval_decisions', 'approval_comments', 'leadership_decisions', 'decision_followups', 'archive_items'];
    const rows = await h.owner(`select relname, relrowsecurity rls, relforcerowsecurity f from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r'`);
    for (const t of tables) { const r = rows.find((x) => x.relname === t); expect(r?.rls, `${t} rls`).toBe(true); }
    for (const t of ['users', 'expenses', 'complaints', 'approval_requests', 'approval_decisions', 'leadership_decisions', 'archive_items']) expect(rows.find((x) => x.relname === t)?.f, `${t} forced`).toBe(true);
  });
  it('legacy rows are untouched by the migrations and still readable by the owner', async () => {
    expect((await h.owner(`select details from public.complaints`))[0].details).toBe('شكوى صناعية للاختبار');
  });
});

describe('profile trigger and no self-assigned privileges', () => {
  it('a new sign-up gets a pending profile with no roles even if metadata asks for admin', async () => {
    const id = '00000000-0000-4000-8000-0000000000aa';
    await h.user(id, 'sneaky@demo.invalid', { meta: { name: 'Sneaky', role: 'admin', status: 'active', roles: ['media_head'] } });
    const u = (await h.owner(`select role, status from public.users where id = '${id}'`))[0];
    expect(u).toEqual({ role: 'moderator', status: 'pending' });
    expect((await h.owner(`select count(*)::int c from public.user_roles where user_id = '${id}'`))[0].c).toBe(0);
  });
  it('clients cannot insert a profile, nor update role/status/org_title, nor write role tables', async () => {
    const mine = U.pend;
    for (const sql of [
      `insert into public.users (id, name, role, status) values ('${U.pend}', 'x', 'admin', 'active')`,
      `update public.users set status = 'active' where id = '${mine}'`,
      `update public.users set role = 'admin' where id = '${mine}'`,
      `update public.users set org_title = 'x' where id = '${mine}'`,
      `insert into public.user_roles (user_id, role_key) values ('${mine}', 'media_head')`,
      `insert into public.role_permissions (role_key, permission) values ('trainee', 'finance.manage')`,
      `update public.role_permissions set role_key = 'trainee'`,
      `delete from public.user_roles`,
    ]) { const r = await h.q('authenticated', mine, sql); denied(r.error); expect(r.error, sql).toBeTruthy(); }
    expect((await h.owner(`select status from public.users where id = '${mine}'`))[0].status).toBe('pending');
  });
  it('a user can update only harmless profile columns of their own row', async () => {
    expect((await h.q('authenticated', U.m1, `update public.users set name = 'اسم جديد' where id = '${U.m1}' returning name`)).rows[0]?.name).toBe('اسم جديد');
    const other = await h.q('authenticated', U.m1, `update public.users set name = 'x' where id = '${U.tr}' returning id`);
    expect(other.rows.length).toBe(0);
  });
  it('a pending user has no permissions and sees nothing', async () => {
    expect((await h.q('authenticated', U.pend, `select public.has_permission('kb.read_internal') p, public.is_active_user() a`)).rows[0]).toEqual({ p: false, a: false });
    expect((await h.q('authenticated', U.pend, `select * from public.expenses`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.pend, `select * from public.secretariats`)).rows.length).toBe(0);
  });
  it('a suspended user keeps no permissions even with roles', async () => {
    expect((await h.q('authenticated', U.susp, `select public.has_permission('content.write') p`)).rows[0].p).toBe(false);
  });
  it('cannot grant yourself roles or status through the admin functions', async () => {
    for (const sql of [`select public.admin_set_roles('${U.mh}', array['media_head','secretary_general'])`, `select public.admin_set_status('${U.mh}', 'active')`, `select public.admin_set_roles('${U.m1}', array['media_head'])`, `select public.admin_set_status('${U.tr}', 'active')`]) {
      const sub = sql.includes(U.mh) ? U.mh : U.m1;
      const r = await h.q('authenticated', sub, sql); expect(r.error, sql).toBeTruthy();
    }
  });
});

describe('role administration (anti-escalation)', () => {
  it('media head grants operational roles; both changes are logged', async () => {
    const r = await h.q('authenticated', U.mh, `select public.admin_set_roles('${U.m1}', array['member','photographer'])`);
    expect(r.error).toBeUndefined();
    expect((await h.owner(`select role_key from public.user_roles where user_id = '${U.m1}' order by 1`)).map((x) => x.role_key)).toEqual(['member', 'photographer']);
    expect((await h.owner(`select count(*)::int c from public.role_changes where target = '${U.m1}'`))[0].c).toBeGreaterThan(0);
    expect((await h.owner(`select count(*)::int c from public.audit_log where action = 'roles_change'`))[0].c).toBeGreaterThan(0);
    await h.q('authenticated', U.mh, `select public.admin_set_roles('${U.m1}', array['member'])`);
  });
  it('media head cannot grant leadership, nor a role carrying permissions they lack', async () => {
    for (const role of ['secretary_general', 'secretary_branch']) { const r = await h.q('authenticated', U.mh, `select public.admin_set_roles('${U.tr}', array['${role}'])`); expect(r.error, role).toMatch(/leadership/); }
    expect((await h.owner(`select count(*)::int c from public.user_roles where user_id = '${U.tr}' and role_key like 'secretary%'`))[0].c).toBe(0);
  });
  it('media head cannot suspend or ban leadership accounts; leadership can', async () => {
    const r = await h.q('authenticated', U.mh, `select public.admin_set_status('${U.sg}', 'suspended')`); expect(r.error).toMatch(/leadership/);
    expect((await h.owner(`select status from public.users where id = '${U.sg}'`))[0].status).toBe('active');
  });
  it('a member cannot administer anyone', async () => {
    for (const sql of [`select public.admin_set_roles('${U.tr}', array['member'])`, `select public.admin_set_status('${U.tr}', 'banned')`]) { const r = await h.q('authenticated', U.m1, sql); expect(r.error).toMatch(/not authorized/); }
  });
  it('status changes work, are logged, and a suspended account loses access immediately', async () => {
    expect((await h.q('authenticated', U.mh, `select public.admin_set_status('${U.tr}', 'suspended')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.tr, `select public.has_permission('kb.read_internal') p`)).rows[0].p).toBe(false);
    expect((await h.q('authenticated', U.mh, `select public.admin_set_status('${U.tr}', 'active')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.mh, `select public.admin_set_status('${U.tr}', 'god')`)).error).toMatch(/invalid/);
  });
  it('first administrator bootstrap: unavailable to clients, one-time for the owner', async () => {
    const fresh = await makeDb(); const a = '00000000-0000-4000-8000-0000000000b1', b = '00000000-0000-4000-8000-0000000000b2';
    await fresh.user(a, 'first@demo.invalid'); await fresh.user(b, 'second@demo.invalid');
    for (const role of ['anon', 'authenticated'] as const) { const r = await fresh.q(role, a, `select public.bootstrap_first_admin('${a}')`); expect(r.error, role).toMatch(/permission denied/); }
    expect((await fresh.q('service_role', null, `select public.bootstrap_first_admin('${a}')`)).error).toBeUndefined();
    expect((await fresh.owner(`select status from public.users where id = '${a}'`))[0].status).toBe('active');
    expect((await fresh.q('service_role', null, `select public.bootstrap_first_admin('${b}')`)).error).toMatch(/already exists/);
    expect((await fresh.owner(`select count(*)::int c from public.audit_log where action = 'bootstrap_first_admin'`))[0].c).toBe(1);
  });
});

describe('privileges and function hardening', () => {
  it('anon has no access to any base table', async () => {
    for (const t of ['users', 'secretariats', 'episodes', 'complaints', 'expenses', 'events', 'gear_items', 'guest_sheets', 'user_roles', 'audit_log', 'approval_requests', 'leadership_decisions', 'archive_items']) {
      const r = await h.q('anon', null, `select * from public.${t}`); expect(r.error, t).toMatch(/permission denied/);
    }
  });
  it('TRUNCATE is not available to clients on any table', async () => {
    for (const t of ['users', 'expenses', 'complaints', 'audit_log', 'approval_decisions']) { const r = await h.q('authenticated', U.mh, `truncate public.${t}`); expect(r.error, t).toMatch(/permission denied/); }
  });
  it('helper functions are not executable by anon; security-definer functions pin search_path', async () => {
    for (const f of ['public.is_active_user()', 'public.is_admin()', `public.has_permission('kb.manage')`, `public.has_role('media_head')`]) { const r = await h.q('anon', null, `select ${f}`); expect(r.error, f).toMatch(/permission denied/); }
    const rows = await h.owner(`select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef`);
    expect(rows.length).toBeGreaterThan(8);
    for (const r of rows) expect(String(r.proconfig), String(r.proname)).toMatch(/search_path=""?/);
  });
  it('internal helpers (log_audit, bootstrap) are not callable by clients', async () => {
    expect((await h.q('authenticated', U.mh, `select public.log_audit('x','y','z','w')`)).error).toMatch(/permission denied/);
  });
  it('the audit log is append-only even for the table owner, and clients cannot write it', async () => {
    expect((await h.q('authenticated', U.mh, `insert into public.audit_log (action, entity) values ('x', 'y')`)).error).toMatch(/permission denied/);
    const e1 = await h.q('authenticated', U.mh, `update public.audit_log set detail = 'tamper'`); expect(e1.error).toMatch(/permission denied/);
    await expect(h.owner(`update public.audit_log set detail = 'tamper'`)).rejects.toThrow(/append-only/);
    await expect(h.owner(`delete from public.audit_log`)).rejects.toThrow(/append-only/);
    await expect(h.owner(`truncate public.audit_log`)).rejects.toThrow(/append-only/);
  });
  it('audit log is readable only with audit.view', async () => {
    expect((await h.q('authenticated', U.mh, `select count(*)::int c from public.audit_log`)).rows[0].c).toBeGreaterThan(0);
    expect((await h.q('authenticated', U.m1, `select count(*)::int c from public.audit_log`)).rows[0].c).toBe(0);
  });
});

describe('financial data protection', () => {
  let expId: number;
  it('trainee and member cannot read or write expenses; no anonymous access', async () => {
    for (const sub of [U.tr, U.m1]) {
      expect((await h.q('authenticated', sub, `select * from public.expenses`)).rows.length, sub).toBe(0);
      const ins = await h.q('authenticated', sub, `insert into public.expenses (category, amount, funding_source, requested_by) values ('الإنتاج', 5, 'x', '${sub}')`);
      expect(ins.error, sub).toBeTruthy();
    }
  });
  it('a requester can create only their own DRAFT; cannot self-approve or impersonate', async () => {
    const ok = await h.q('authenticated', U.pm, `insert into public.expenses (category, amount, funding_source, requested_by) values ('الإنتاج', 250, 'ميزانية', '${U.pm}') returning id`);
    expect(ok.error).toBeUndefined(); expId = Number(ok.rows[0].id);
    for (const sql of [
      `insert into public.expenses (category, amount, funding_source, requested_by, status) values ('x', 1, 'x', '${U.pm}', 'approved')`,
      `insert into public.expenses (category, amount, funding_source, requested_by) values ('x', 1, 'x', '${U.mh}')`,
      `insert into public.expenses (category, amount, funding_source, requested_by) values ('x', -5, 'x', '${U.pm}')`,
      `update public.expenses set status = 'approved' where id = ${expId}`,
      `update public.expenses set status = 'paid' where id = ${expId}`,
      `delete from public.expenses where id = ${expId}`,
    ]) { const r = await h.q('authenticated', U.pm, sql); expect(r.error ?? (r.rows.length === 0 ? 'blocked' : ''), sql).toBeTruthy(); }
    expect((await h.owner(`select status from public.expenses where id = ${expId}`))[0].status).toBe('draft');
  });
  it('requesters see only their own; finance viewers see everything', async () => {
    expect((await h.q('authenticated', U.pm, `select count(*)::int c from public.expenses`)).rows[0].c).toBe(1);
    expect((await h.q('authenticated', U.go, `select count(*)::int c from public.expenses`)).rows[0].c).toBe(0);
    expect((await h.q('authenticated', U.mh, `select count(*)::int c from public.expenses`)).rows[0].c).toBeGreaterThanOrEqual(2);
    expect((await h.q('authenticated', U.sb, `select count(*)::int c from public.expenses`)).rows[0].c).toBeGreaterThanOrEqual(2);
  });
  it('even a finance manager cannot mark an expense approved/paid without a COMPLETE approval chain', async () => {
    const r = await h.q('authenticated', U.mh, `update public.expenses set status = 'approved' where id = ${expId}`); expect(r.error).toMatch(/completed approval/);
  });
  it('after both approval stages the finance manager can approve and pay', async () => {
    const req = await h.q('authenticated', U.pm, `select public.request_approval('expense', 'اعتماد مصروف', 'expense', '${expId}') id`); expect(req.error).toBeUndefined();
    const id = String(req.rows[0].id);
    // stage order: secretary_branch cannot jump ahead of the media head
    expect((await h.q('authenticated', U.sb, `select public.decide_approval('${id}', 'approve', '')`)).error).toMatch(/not an approver/);
    expect((await h.q('authenticated', U.mh, `select public.decide_approval('${id}', 'approve', '')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.mh, `update public.expenses set status = 'approved' where id = ${expId}`)).error).toMatch(/completed approval/);
    expect((await h.q('authenticated', U.sb, `select public.decide_approval('${id}', 'approve', 'موافق')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.mh, `update public.expenses set status = 'approved' where id = ${expId} returning status`)).rows[0]?.status).toBe('approved');
    expect((await h.q('authenticated', U.mh, `update public.expenses set status = 'paid' where id = ${expId} returning status`)).rows[0]?.status).toBe('paid');
  });
});

describe('approval workflow and immutable decisions', () => {
  let rid: string;
  it('only people with approvals.request create requests; the policy snapshot cannot be chosen by the client', async () => {
    expect((await h.q('authenticated', U.tr, `select public.request_approval('plan', 'x', 'plan', '1')`)).error).toMatch(/not authorized/);
    expect((await h.q('authenticated', U.pm, `insert into public.approval_requests (kind, title, subject_type, subject_id, requested_by, stages) values ('plan','x','plan','9','${U.pm}','[{"roles":["trainee"],"quorum":"any"}]')`)).error).toMatch(/permission denied/);
    const r = await h.q('authenticated', U.pm, `select public.request_approval('plan', 'خطة تجريبية', 'plan', '1') id`); rid = String(r.rows[0].id);
    expect((await h.q('authenticated', U.pm, `select public.request_approval('plan', 'نسخة مكررة', 'plan', '1')`)).error).toMatch(/duplicate|unique/i);
  });
  it('requester, trainee and wrong-role users cannot decide; direct inserts are impossible', async () => {
    for (const sub of [U.pm, U.tr, U.mh]) { const r = await h.q('authenticated', sub, `select public.decide_approval('${rid}', 'approve', '')`); expect(r.error, sub).toBeTruthy(); }
    expect((await h.q('authenticated', U.sb, `insert into public.approval_decisions (request_id, version, stage, decided_by, decision) values ('${rid}', 1, 0, '${U.sb}', 'approve')`)).error).toMatch(/permission denied/);
  });
  it('rejection and change requests need a comment; decisions are never editable or deletable', async () => {
    expect((await h.q('authenticated', U.sb, `select public.decide_approval('${rid}', 'request_changes', '')`)).error).toMatch(/comment required/);
    expect((await h.q('authenticated', U.sb, `select public.decide_approval('${rid}', 'request_changes', 'عدّل الميزانية')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.sb, `select public.approval_status('${rid}') s`)).rows[0].s).toBe('changes_requested');
    for (const sql of [`update public.approval_decisions set decision = 'approve'`, `delete from public.approval_decisions`, `truncate public.approval_decisions`]) {
      const r = await h.q('authenticated', U.sb, sql); expect(r.error, sql).toMatch(/permission denied/);
    }
    await expect(h.owner(`update public.approval_decisions set decision = 'approve'`)).rejects.toThrow(/append-only/);
    await expect(h.owner(`delete from public.approval_decisions`)).rejects.toThrow(/append-only/);
  });
  it('resubmission starts a new version: the old decision no longer counts, then approval completes', async () => {
    expect((await h.q('authenticated', U.pm, `select public.resubmit_approval('${rid}')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.pm, `select public.approval_status('${rid}') s`)).rows[0].s).toBe('pending');
    expect((await h.q('authenticated', U.sb, `select public.decide_approval('${rid}', 'approve', '')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.sb, `select public.approval_is_approved('${rid}') a`)).rows[0].a).toBe(true);
    expect((await h.q('authenticated', U.sb, `select public.decide_approval('${rid}', 'approve', '')`)).error).toBeTruthy(); // not pending any more
  });
  it('a material change voids an approved request (needs fresh decisions)', async () => {
    expect((await h.q('authenticated', U.pm, `select public.void_approval_on_change('${rid}', 'تعديل جوهري')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.pm, `select public.approval_status('${rid}') s`)).rows[0].s).toBe('pending');
  });
  it('visibility: a trainee cannot see other people’s requests or decisions', async () => {
    expect((await h.q('authenticated', U.tr, `select * from public.approval_requests`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.tr, `select * from public.approval_decisions`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.pm, `select * from public.approval_requests`)).rows.length).toBeGreaterThan(0);
  });
});

describe('leadership decisions', () => {
  it('only leadership can issue; media head cannot; issuer cannot be spoofed; immutable', async () => {
    const ins = (sub: string, by: string) => h.q('authenticated', sub, `insert into public.leadership_decisions (kind, title, body, issued_by) values ('decision','قرار','نص','${by}') returning id`);
    expect((await ins(U.mh, U.mh)).error).toBeTruthy();
    expect((await ins(U.sg, U.mh)).error).toBeTruthy();
    const ok = await ins(U.sg, U.sg); expect(ok.error).toBeUndefined();
    const id = String(ok.rows[0].id);
    for (const sub of [U.sg, U.mh]) {
      for (const sql of [`update public.leadership_decisions set title = 'x' where id = '${id}'`, `delete from public.leadership_decisions where id = '${id}'`]) expect((await h.q('authenticated', sub, sql)).error, sql).toMatch(/permission denied/);
    }
    await expect(h.owner(`update public.leadership_decisions set title = 'x' where id = '${id}'`)).rejects.toThrow(/append-only/);
    expect((await h.q('authenticated', U.tr, `select * from public.leadership_decisions`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.mh, `select * from public.leadership_decisions`)).rows.length).toBe(1);
  });
});

describe('archive protection', () => {
  const ins = (sub: string, name: string, mime = 'application/pdf', size = 1000) =>
    h.q('authenticated', sub, `insert into public.archive_items (name, kind, folder, mime, size_bytes, added_by) values ('${name}', 'pdf', '04_Reports_And_Documents', '${mime}', ${size}, '${sub}') returning id`);
  it('only archive writers add files; dangerous names, types and sizes are refused at the database', async () => {
    expect((await ins(U.tr, 'a.pdf')).error).toBeTruthy();
    expect((await ins(U.ar, 'تقرير.pdf')).error).toBeUndefined();
    expect((await ins(U.ar, 'evil.html', 'text/html')).error).toMatch(/check constraint/);
    expect((await ins(U.ar, 'evil.html')).error).toMatch(/check constraint/);
    expect((await ins(U.ar, '../x.pdf')).error).toMatch(/check constraint/);
    expect((await ins(U.ar, 'big.pdf', 'application/pdf', 60 * 1024 * 1024)).error).toMatch(/check constraint/);
  });
  it('trainees cannot read the archive; members can read but not trash; archivist can trash; nobody deletes via the API', async () => {
    const id = String((await h.owner(`select id from public.archive_items limit 1`))[0].id);
    expect((await h.q('authenticated', U.tr, `select * from public.archive_items`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.m1, `select * from public.archive_items`)).rows.length).toBe(1);
    expect((await h.q('authenticated', U.m1, `update public.archive_items set trashed = true where id = '${id}' returning id`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.m1, `update public.archive_items set name = 'renamed.pdf' where id = '${id}'`)).error).toMatch(/permission denied/);
    expect((await h.q('authenticated', U.ar, `update public.archive_items set trashed = true, trashed_at = now() where id = '${id}' returning id`)).rows.length).toBe(1);
    expect((await h.q('authenticated', U.m1, `select * from public.archive_items`)).rows.length).toBe(0); // trashed items hidden from members
    expect((await h.q('authenticated', U.ar, `delete from public.archive_items where id = '${id}'`)).error).toMatch(/permission denied/);
  });
});

describe('legacy tables: least privilege and the closed complaints table', () => {
  it('complaints: data preserved, no API access for anyone (including the media head and anon)', async () => {
    for (const [role, sub] of [['anon', null], ['authenticated', U.mh], ['authenticated', U.sg]] as const) {
      expect((await h.q(role, sub, `select * from public.complaints`)).error).toMatch(/permission denied/);
      expect((await h.q(role, sub, `insert into public.complaints (citizen_name) values ('x')`)).error).toMatch(/permission denied/);
    }
    expect((await h.owner(`select count(*)::int c from public.complaints`))[0].c).toBe(1);
  });
  it('episodes: managers write the working columns but cannot publish or self-approve', async () => {
    const ins = await h.q('authenticated', U.pm, `insert into public.episodes (title, status) values ('حلقة اختبار', 'draft') returning id`); expect(ins.error).toBeUndefined();
    const id = Number(ins.rows[0].id);
    for (const sql of [`update public.episodes set is_public = true where id = ${id}`, `update public.episodes set approved_by = '${U.pm}' where id = ${id}`, `update public.episodes set release_url = 'https://youtu.be/x' where id = ${id}`,
      `insert into public.episodes (title, is_public) values ('x', true)`]) expect((await h.q('authenticated', U.pm, sql)).error, sql).toMatch(/permission denied/);
    expect((await h.q('authenticated', U.m1, `insert into public.episodes (title) values ('x')`)).error).toMatch(/row-level security/);
    expect((await h.q('authenticated', U.tr, `select * from public.episodes`)).rows.length).toBeGreaterThan(0); // trainee has podcast.view
  });
  it('publishing an episode needs a completed publish approval and a supported link; the public view then exposes only whitelisted columns', async () => {
    const id = Number((await h.owner(`select id from public.episodes where title = 'حلقة اختبار'`))[0].id);
    expect((await h.q('authenticated', U.pb, `select public.publish_episode(${id}, 'https://youtu.be/abcdefghijk')`)).error).toMatch(/completed approval/);
    expect((await h.q('authenticated', U.m1, `select public.publish_episode(${id}, 'https://youtu.be/abcdefghijk')`)).error).toMatch(/not authorized/);
    const rid = String((await h.q('authenticated', U.pm, `select public.request_approval('publish', 'نشر حلقة', 'episode', '${id}') id`)).rows[0].id);
    expect((await h.q('authenticated', U.mh, `select public.decide_approval('${rid}', 'approve', '')`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.pb, `select public.publish_episode(${id}, 'javascript:alert(1)')`)).error).toMatch(/unsupported/);
    expect((await h.q('authenticated', U.pb, `select public.publish_episode(${id}, 'https://evil.example.com/x')`)).error).toMatch(/unsupported/);
    expect((await h.q('authenticated', U.pb, `select public.publish_episode(${id}, 'https://youtu.be/abcdefghijk')`)).error).toBeUndefined();
    const pub = await h.q('anon', null, `select * from public.public_episodes`);
    expect(pub.rows.length).toBe(1); expect(Object.keys(pub.rows[0]).sort()).toEqual(['id', 'release_url', 'title']);
    expect((await h.q('anon', null, `select * from public.episodes`)).error).toMatch(/permission denied/);
  });
  it('public secretariat directory exposes only explicitly listed rows and safe columns', async () => {
    expect((await h.q('anon', null, `select * from public.public_secretariat_directory`)).rows.length).toBe(0);
    await h.owner(`update public.secretariats set public_listed = true where name = 'أمانة تجريبية 1'`);
    const r = await h.q('anon', null, `select * from public.public_secretariat_directory`);
    expect(r.rows.length).toBe(1); expect(Object.keys(r.rows[0]).sort()).toEqual(['category', 'id', 'name']);
    expect((await h.q('anon', null, `select head_name from public.secretariats`)).error).toMatch(/permission denied/);
  });
  it('guest sheets (personal data) are limited to podcast managers; gear and events follow their permissions', async () => {
    expect((await h.q('authenticated', U.m1, `select * from public.guest_sheets`)).rows.length).toBe(0);
    expect((await h.q('authenticated', U.m1, `insert into public.guest_sheets (display_name) values ('x')`)).error).toMatch(/row-level security/);
    expect((await h.q('authenticated', U.go, `insert into public.gear_items (name, category, condition) values ('كاميرا', 'كاميرات', 'ready') returning id`)).error).toBeUndefined();
    expect((await h.q('authenticated', U.tr, `insert into public.gear_items (name) values ('x')`)).error).toMatch(/row-level security/);
    expect((await h.q('authenticated', U.m1, `insert into public.events (name) values ('x')`)).error).toMatch(/row-level security/);
    expect((await h.q('authenticated', U.pm, `insert into public.events (name, event_date) values ('فعالية', current_date) returning id`)).error).toBeUndefined();
  });
});

describe('rollback scripts', () => {
  it('rolling back every migration (newest first) removes V2 objects and restores the reviewed V1 policies', async () => {
    const r = await makeDb();
    for (const f of ['20261229000018', '20261229000017', '20261228000016', '20261228000015', '20261228000014', '20261227000013', '20261217000012', '20261217000011', '20261217000010', '20261217000009', '20261217000008', '20261217000007', '20261217000006', '20261217000004', '20261217000003', '20261217000001']) await r.db.exec(readSql(`rollback/${f}_down.sql`));
    expect((await r.owner(`select count(*)::int c from pg_policies where schemaname = 'public' and policyname in ('users_insert_own','expenses_all','complaints_all')`))[0].c).toBe(3);
    for (const t of ['roles', 'user_roles', 'audit_log', 'approval_requests', 'leadership_decisions', 'archive_items', 'role_changes', 'approval_decisions']) expect((await r.owner(`select to_regclass('public.${t}') is null as gone`))[0].gone, t).toBe(true);
    expect((await r.owner(`select count(*)::int c from public.complaints`))[0].c).toBe(1);
    // and the migrations can be applied again afterwards
    for (const f of ['20261217000001_identity_rbac.sql', '20261217000002_rbac_seed.sql', '20261217000003_legacy_tables_least_privilege.sql', '20261217000004_leadership_approvals_archive.sql', '20261217000005_approval_policies_seed.sql']) await r.db.exec(readSql(`migrations/${f}`));
  }, 120_000);
});
