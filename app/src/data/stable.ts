import type { Account } from '@/core/types';
import { contactLabel, parseContact, type Contact } from '@/core/contact';
import { isLeadershipRole, ROLE_KEYS, type AccountStatus, type RoleKey } from '@/core/roles';
import type { DataGateway } from './gateway';
import type { Store } from './store';

/**
 * Stable backend boot (Supabase Auth + guarded tables). DISABLED BY DEFAULT: the Stable build ships with login off
 * until the owner approves the migrations and security tests (docs/MIGRATIONS.md). Nothing here runs in Preview.
 */

type Err = { message: string } | null;
/** The slice of supabase-js used for identity (fakeable in tests). */
export interface AuthClient {
  auth: {
    signInWithPassword(c: Contact & { password: string }): PromiseLike<{ data: { user: { id: string; email?: string; phone?: string } | null }; error: Err }>;
    signOut(): PromiseLike<{ error: Err }>;
    mfa: {
      getAuthenticatorAssuranceLevel(): PromiseLike<{ data: { currentLevel: string | null; nextLevel: string | null } | null; error: Err }>;
      listFactors(): PromiseLike<{ data: { totp: { id: string; status: string }[] } | null; error: Err }>;
      challengeAndVerify(p: { factorId: string; code: string }): PromiseLike<{ error: Err }>;
    };
  };
  from(table: 'users' | 'user_roles' | 'unit_members'): { select(cols: string): PromiseLike<{ data: Record<string, unknown>[] | null; error: Err }> };
}

const STATUSES: AccountStatus[] = ['pending', 'active', 'suspended', 'banned', 'rejected'];

/** Pure mapping from the identity tables to app accounts. Unknown roles/statuses are dropped, never trusted. */
export function mapAccounts(users: Record<string, unknown>[], roleRows: Record<string, unknown>[], myId: string, myEmail: string, unitRows: Record<string, unknown>[] = []): Account[] {
  const byUser = new Map<string, RoleKey[]>();
  for (const r of roleRows) {
    const k = r.role_key as RoleKey;
    if (!ROLE_KEYS.includes(k)) continue;
    byUser.set(String(r.user_id), [...(byUser.get(String(r.user_id)) ?? []), k]);
  }
  return users.map((u) => {
    const id = String(u.id);
    const status = STATUSES.includes(u.status as AccountStatus) ? (u.status as AccountStatus) : 'pending';
    return {
      id, name: String(u.name ?? ''), email: id === myId ? myEmail : '', orgTitle: String(u.org_title ?? u.title ?? ''),
      roles: status === 'active' ? byUser.get(id) ?? [] : [], status, twoFactor: false,
      skills: Array.isArray(u.skills) ? (u.skills as unknown[]).map(String) : [], createdAt: String(u.created_at ?? ''),
      statusReason: u.status_reason ? String(u.status_reason) : undefined, requestedUnit: u.requested_unit ? String(u.requested_unit) : undefined,
      units: unitRows.filter((m) => String(m.user_id) === id).map((m) => String(m.unit_id)), isOwner: u.is_owner === true,
    } as Account;
  });
}

export type SignInResult = { ok: true; needsMfa: boolean; /** leadership without an authenticator yet: must add one now */ needsEnroll?: boolean; factorId?: string; userId?: string } | { ok: false; error: string; /** a waiting applicant who has not named a unit; the session is kept for that one step */ needsUnit?: boolean };

interface OpenOptions { enroll?: boolean; askUnit?: boolean; /** runs first with the new session; its answer is what someone without an active account is told */ before?: () => Promise<string | undefined> }

export async function signInStable(client: AuthClient, store: Store, gateway: DataGateway, login: string, password: string, opts: OpenOptions = {}): Promise<SignInResult> {
  const contact = parseContact(login);
  if (!contact) return { ok: false, error: 'اكتب بريدًا إلكترونيًا أو رقم موبايل صحيحًا' };
  const { data, error } = await client.auth.signInWithPassword({ ...contact, password });
  if (error || !data.user) return { ok: false, error: `${'phone' in contact ? 'رقم الموبايل' : 'البريد الإلكتروني'} أو كلمة المرور غير صحيحة` };
  return openSession(client, store, gateway, { id: data.user.id, email: contactLabel(data.user.email, data.user.phone) }, opts);
}

/** Identity as the database lets this person see it. Null when it cannot be read. */
export async function loadAccounts(client: AuthClient, myId: string, myEmail: string): Promise<Account[] | null> {
  const [u, r, m] = await Promise.all([client.from('users').select('*'), client.from('user_roles').select('user_id, role_key'), client.from('unit_members').select('user_id, unit_id')]);
  if (u.error || r.error || m.error) return null;
  return mapAccounts(u.data ?? [], r.data ?? [], myId, myEmail, m.data ?? []);
}
const statusMessage = (a?: Account) => (a?.status === 'pending' ? 'حسابك قيد المراجعة' : a?.status === 'rejected' ? `لم يُقبل طلب انضمامك${a.statusReason ? `: ${a.statusReason}` : ''}` : 'الحساب غير نشط');

/** Everything after the password (or a restored session): account state, second factor for leadership, then data. */
export async function openSession(client: AuthClient, store: Store, gateway: DataGateway, user: { id: string; email: string }, opts: OpenOptions = {}): Promise<SignInResult> {
  const news = await opts.before?.();
  const accounts = await loadAccounts(client, user.id, user.email);
  if (!accounts) { await client.auth.signOut(); return { ok: false, error: 'تعذر تحميل بيانات الحساب' }; }
  const me = accounts.find((a) => a.id === user.id);
  if (news && me?.status !== 'active') { await client.auth.signOut(); return { ok: false, error: news }; }
  if (opts.askUnit && me?.status === 'pending' && !me.requestedUnit) return { ok: false, error: '', needsUnit: true };
  if (!me || me.status !== 'active') { await client.auth.signOut(); return { ok: false, error: statusMessage(me) }; }

  // leadership must hold an AAL2 (TOTP-verified) session before any data is loaded
  if (me.roles.some(isLeadershipRole)) {
    const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.error || aal.data?.currentLevel !== 'aal2') {
      const f = await client.auth.mfa.listFactors();
      const factor = f.data?.totp.find((x) => x.status === 'verified');
      if (!factor && opts.enroll) return { ok: true, needsMfa: true, needsEnroll: true, userId: me.id };
      if (!factor) { await client.auth.signOut(); return { ok: false, error: 'حسابات القيادة تتطلب تفعيل المصادقة الثنائية أولًا' }; }
      // the AAL1 session is kept only to complete the TOTP challenge; no data has been loaded into the app
      return { ok: true, needsMfa: true, factorId: factor.id, userId: me.id };
    }
  }
  await completeSignIn(store, gateway, accounts, me.id);
  return { ok: true, needsMfa: false };
}

async function completeSignIn(store: Store, gateway: DataGateway, accounts: Account[], myId: string) {
  store.hydrate(await gateway.load());
  store.commitAccounts(accounts);
  store.setSession({ userId: myId, pending2fa: null });
}

/** Second step for leadership: verify the TOTP code, then (and only then) load data. */
export async function verifyMfaStable(client: AuthClient, store: Store, gateway: DataGateway, userId: string, factorId: string, code: string): Promise<SignInResult> {
  if (!/^\d{6}$/.test(code.trim())) return { ok: false, error: 'رمز التحقق من 6 أرقام' };
  const v = await client.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
  if (v.error) return { ok: false, error: 'رمز التحقق غير صحيح' };
  const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.error || aal.data?.currentLevel !== 'aal2') { await client.auth.signOut(); return { ok: false, error: 'تعذر رفع مستوى الجلسة' }; }
  const accounts = await loadAccounts(client, userId, '');
  if (!accounts) { await client.auth.signOut(); return { ok: false, error: 'تعذر تحميل بيانات الحساب' }; }
  if (!accounts.some((a) => a.id === userId && a.status === 'active')) { await client.auth.signOut(); return { ok: false, error: 'الحساب غير نشط' }; }
  await completeSignIn(store, gateway, accounts, userId);
  return { ok: true, needsMfa: false };
}
