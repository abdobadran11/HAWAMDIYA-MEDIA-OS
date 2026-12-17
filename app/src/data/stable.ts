import type { Account } from '@/core/types';
import { isLeadershipRole, ROLE_KEYS, type AccountStatus, type RoleKey } from '@/core/roles';
import type { DataGateway } from './gateway';
import type { Store } from './store';

/**
 * Stable backend boot (Supabase Auth + guarded tables). DISABLED BY DEFAULT: the Stable build ships with login off
 * until the owner approves the migrations and security tests (docs/MIGRATIONS.md). Nothing here runs in Preview.
 */
export const STABLE_BACKEND_ENABLED = import.meta.env.VITE_STABLE_BACKEND === 'enabled';

type Err = { message: string } | null;
/** The slice of supabase-js used for identity (fakeable in tests). */
export interface AuthClient {
  auth: {
    signInWithPassword(c: { email: string; password: string }): PromiseLike<{ data: { user: { id: string; email?: string } | null }; error: Err }>;
    signOut(): PromiseLike<{ error: Err }>;
    mfa: {
      getAuthenticatorAssuranceLevel(): PromiseLike<{ data: { currentLevel: string | null; nextLevel: string | null } | null; error: Err }>;
      listFactors(): PromiseLike<{ data: { totp: { id: string; status: string }[] } | null; error: Err }>;
      challengeAndVerify(p: { factorId: string; code: string }): PromiseLike<{ error: Err }>;
    };
  };
  from(table: 'users' | 'user_roles'): { select(cols: string): PromiseLike<{ data: Record<string, unknown>[] | null; error: Err }> };
}

const STATUSES: AccountStatus[] = ['pending', 'active', 'suspended', 'banned', 'rejected'];

/** Pure mapping from the identity tables to app accounts. Unknown roles/statuses are dropped, never trusted. */
export function mapAccounts(users: Record<string, unknown>[], roleRows: Record<string, unknown>[], myId: string, myEmail: string): Account[] {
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
      skills: Array.isArray(u.skills) ? (u.skills as unknown[]).map(String) : [],
    } as Account;
  });
}

export type SignInResult = { ok: true; needsMfa: boolean; factorId?: string; userId?: string } | { ok: false; error: string };

export async function signInStable(client: AuthClient, store: Store, gateway: DataGateway, email: string, password: string): Promise<SignInResult> {
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) return { ok: false, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' };
  const [u, r] = await Promise.all([client.from('users').select('*'), client.from('user_roles').select('user_id, role_key')]);
  if (u.error || r.error) { await client.auth.signOut(); return { ok: false, error: 'تعذر تحميل بيانات الحساب' }; }
  const accounts = mapAccounts(u.data ?? [], r.data ?? [], data.user.id, data.user.email ?? email);
  const me = accounts.find((a) => a.id === data.user!.id);
  if (!me || me.status !== 'active') { await client.auth.signOut(); return { ok: false, error: me?.status === 'pending' ? 'حسابك قيد المراجعة' : 'الحساب غير نشط' }; }

  // leadership must hold an AAL2 (TOTP-verified) session before any data is loaded
  if (me.roles.some(isLeadershipRole)) {
    const aal = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal.error || aal.data?.currentLevel !== 'aal2') {
      const f = await client.auth.mfa.listFactors();
      const factor = f.data?.totp.find((x) => x.status === 'verified');
      if (!factor) { await client.auth.signOut(); return { ok: false, error: 'حسابات القيادة تتطلب تفعيل المصادقة الثنائية أولًا' }; }
      // the AAL1 session is kept only to complete the TOTP challenge; no data has been loaded into the app
      return { ok: true, needsMfa: true, factorId: factor.id, userId: me.id };
    }
  }
  await completeSignIn(store, gateway, accounts, me.id);
  return { ok: true, needsMfa: false };
}

export async function completeSignIn(store: Store, gateway: DataGateway, accounts: Account[], myId: string) {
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
  const [u, r] = await Promise.all([client.from('users').select('*'), client.from('user_roles').select('user_id, role_key')]);
  if (u.error || r.error) { await client.auth.signOut(); return { ok: false, error: 'تعذر تحميل بيانات الحساب' }; }
  const accounts = mapAccounts(u.data ?? [], r.data ?? [], userId, '');
  if (!accounts.some((a) => a.id === userId && a.status === 'active')) { await client.auth.signOut(); return { ok: false, error: 'الحساب غير نشط' }; }
  await completeSignIn(store, gateway, accounts, userId);
  return { ok: true, needsMfa: false };
}
