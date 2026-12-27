import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = fileURLToPath(new URL('../../../supabase/', import.meta.url));
export const migrationFiles = () => readdirSync(`${ROOT}migrations`).filter((f) => f.endsWith('.sql')).sort();
export const readSql = (rel: string) => readFileSync(`${ROOT}${rel}`, 'utf8');

export type Role = 'anon' | 'authenticated' | 'service_role';
export interface Harness {
  db: PGlite;
  /** run `fn` as a database role, optionally impersonating an auth user (JWT sub) */
  as<T>(role: Role, sub: string | null, fn: () => Promise<T>): Promise<T>;
  /** run SQL as a role and return rows, or the error message */
  q(role: Role, sub: string | null, sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[]; error?: string }>;
  owner(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  user(id: string, email: string, opts?: { status?: string; roles?: string[]; units?: string[]; meta?: Record<string, unknown> }): Promise<void>;
}

/** `unit`: the unit the session states for new rows (0013). Suites written before units work in Hawamdiya; the units suite passes null and states it per row. */
export async function makeDb(opts: { migrate?: boolean; legacyRows?: boolean; unit?: string | null } = {}): Promise<Harness> {
  const db = new PGlite();
  await db.exec(readSql('tests/baseline_v1.sql'));
  if (opts.legacyRows !== false) {
    // synthetic legacy rows (no real data) to prove migrations keep existing data, including complaints
    await db.exec(`
      insert into public.secretariats (name, category) values ('أمانة تجريبية 1', 'نوعية'), ('أمانة تجريبية 2', 'نوعية');
      insert into public.complaints (citizen_name, platform, details) values ('مواطن تجريبي', 'تجربة', 'شكوى صناعية للاختبار');
      insert into public.expenses (category, amount, funding_source) values ('الإنتاج', 100, 'تجربة');
    `);
  }
  if (opts.migrate !== false) for (const f of migrationFiles()) await db.exec(readSql(`migrations/${f}`));
  const ensure = async () => { await db.exec('reset role'); };
  const as: Harness['as'] = async (role, sub, fn) => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${sub ?? ''}', false); select set_config('app.unit', '${opts.unit === undefined ? 'hawamdiya' : opts.unit ?? ''}', false); set role ${role};`);
    try { return await fn(); } finally { await ensure(); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const q: Harness['q'] = (role, sub, sql, params) => as(role, sub, async () => {
    try { const r = await db.query<Record<string, unknown>>(sql, params as never); return { rows: r.rows }; }
    catch (e) { return { rows: [], error: (e as Error).message }; }
  });
  const owner: Harness['owner'] = async (sql, params) => { await ensure(); return (await db.query<Record<string, unknown>>(sql, params as never)).rows; };
  const user: Harness['user'] = async (id, email, o = {}) => {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)`, [id, email, JSON.stringify(o.meta ?? { name: email })]);
    if (opts.migrate !== false) {
      if (o.status) await db.query(`update public.users set status = $2 where id = $1`, [id, o.status]);
      // 0013: Hawamdiya by default, both units for the people who run the whole system
      const units = o.units ?? (o.roles?.some((r) => ['secretary_general', 'secretary_branch', 'media_head', 'deputy_media_head'].includes(r)) ? ['hawamdiya', 'abu_nomros'] : ['hawamdiya']);
      if (o.status !== 'pending') for (const u of units) await db.query(`insert into public.unit_members (user_id, unit_id) select $1, $2 where to_regclass('public.unit_members') is not null`, [id, u]);
      for (const r of o.roles ?? []) await db.query(`insert into public.user_roles (user_id, role_key) values ($1, $2)`, [id, r]);
    }
  };
  return { db, as, q, owner, user };
}

export const U = {
  sg: '00000000-0000-4000-8000-000000000001', sb: '00000000-0000-4000-8000-000000000002', mh: '00000000-0000-4000-8000-000000000003',
  pm: '00000000-0000-4000-8000-000000000004', go: '00000000-0000-4000-8000-000000000005', ar: '00000000-0000-4000-8000-000000000006',
  m1: '00000000-0000-4000-8000-000000000007', tr: '00000000-0000-4000-8000-000000000008', pend: '00000000-0000-4000-8000-000000000009', susp: '00000000-0000-4000-8000-00000000000a',
  pb: '00000000-0000-4000-8000-00000000000b',
};
export async function seedUsers(h: Harness) {
  const spec: [keyof typeof U, string[], string][] = [
    ['sg', ['secretary_general'], 'active'], ['sb', ['secretary_branch'], 'active'], ['mh', ['media_head'], 'active'], ['pm', ['production_manager'], 'active'],
    ['go', ['gear_officer'], 'active'], ['ar', ['archivist'], 'active'], ['m1', ['member'], 'active'], ['tr', ['trainee'], 'active'], ['pend', ['member'], 'pending'], ['susp', ['member'], 'suspended'],
    ['pb', ['publisher'], 'active'],
  ];
  for (const [k, roles, status] of spec) await h.user(U[k], `${k}@demo.invalid`, { status, roles });
}
