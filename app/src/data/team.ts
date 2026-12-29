import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Account } from '@/core/types';
import { contactLabel, parseContact } from '@/core/contact';
import type { RoleKey, AccountStatus } from '@/core/roles';
import { isUnit, SHARED_UNIT } from '@/core/units';
import { makeActions, type Actions } from './actions';
import { emptyDb } from './empty';
import { googleAddress, takeGoogleAnswer, type GoogleAnswer } from './googleReturn';
import { setPublicRemote, type PublicRows } from './publicRemote';
import { planUpload, setMediaBase, type UploadKind } from '@/core/media';
import { loadAccounts, openSession, signInStable, verifyMfaStable, type AuthClient, type SignInResult } from './stable';
import { Store } from './store';
import { TeamGateway } from './teamGateway';

export const MIN_PASSWORD = 10;
const BUCKET = 'site-media';
const GOOGLE_TRIP = 'hmos.google';
const GOOGLE_UNFINISHED: SignInResult = { ok: false, error: 'لم يكتمل الدخول بحساب Google. حاول مرة أخرى.' };
export interface UnitOverview { members: number; pending: number; drafts: number; review: number; published: number; events: number; lastActivity: string | null }
export interface Overview { units: Record<string, UnitOverview>; databaseBytes: number; files: number; storageBytes: number }
/** Database messages are English and technical; people get the reason in Arabic. */
const REASONS: [RegExp, string][] = [
  [/outside your unit|do not belong to unit/i, 'هذا الحساب خارج أمانتك'], [/not authorized|row-level security|permission denied/i, 'غير مصرح لك بهذا الإجراء'],
  [/own (roles|status|units)|yourself/i, 'لا يجوز تعديل حسابك بنفسك'], [/not awaiting review/i, 'راجع شخص آخر هذا الطلب بالفعل'], [/at least one role/i, 'اختر دورًا واحدًا على الأقل'],
  [/rate limit|too many/i, 'محاولات كثيرة، انتظر قليلًا ثم أعد المحاولة'], [/fetch|network/i, 'تعذر الاتصال بالخادم'],
];
export const arabicReason = (m: string): string => REASONS.find(([re]) => re.test(m))?.[1] ?? 'تعذر تنفيذ الإجراء على الخادم';
/** A refusal caused by the e-mail settings of the server is not the applicant's mistake, and must not read like one. */
export function signUpReason(e: { message: string; code?: string }): string {
  if (e.code === 'email_address_not_authorized' || e.code === 'signup_disabled' || /not authorized|signups not allowed|error sending/i.test(e.message)) return 'التسجيل غير متاح الآن. أبلغ إدارة الموقع لتراجع إعدادات البريد';
  if (e.code === 'over_email_send_rate_limit' || /rate limit/i.test(e.message)) return 'طلبات كثيرة الآن. أعد المحاولة بعد ساعة';
  if (/password/i.test(e.message)) return 'كلمة المرور ضعيفة';
  return /email/i.test(e.message) ? 'تحقق من البريد الإلكتروني' : arabicReason(e.message);
}
const check = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(arabicReason(r.error.message)); };

/** The running shared system in one browser: a signed-in session, the data it may see, and the operations on people. */
export class Team {
  readonly gateway: TeamGateway; readonly store: Store; readonly act: Actions;
  /** true after opening a password-recovery link: the only thing offered is choosing a new password */
  recovering = false;
  /** outcome of a return from Google, until the login screen shows it */
  arrival: SignInResult | null = null;
  /** ways to sign in besides an e-mail address, as switched on at the server */
  methods = { google: false, phone: false };
  private auth: AuthClient;
  constructor(readonly sb: SupabaseClient, private googleClientId = '') {
    this.gateway = new TeamGateway(sb); this.store = new Store({ gateway: this.gateway, db: emptyDb(new Date()) }); this.act = makeActions(this.store);
    this.auth = sb as unknown as AuthClient;
  }

  async signUp(f: { name: string; login: string; password: string; unit: string }) {
    if (f.name.trim().length < 3) throw new Error('اكتب اسمك الكامل');
    if (!isUnit(f.unit)) throw new Error('اختر الأمانة التي تنتمي إليها');
    if (f.password.length < MIN_PASSWORD) throw new Error(`كلمة المرور ${MIN_PASSWORD} أحرف على الأقل`);
    const contact = parseContact(f.login);
    if (!contact) throw new Error('اكتب بريدًا إلكترونيًا أو رقم موبايل صحيحًا');
    const data = { name: f.name.trim(), requested_unit: f.unit };
    const r = await this.sb.auth.signUp('phone' in contact ? { ...contact, password: f.password, options: { data } } : { ...contact, password: f.password, options: { data, emailRedirectTo: this.home() } });
    // an address that already has an account gets the same answer as a new one, so the form cannot be used to find out who is registered
    if (r.error && !/already/i.test(r.error.message)) throw new Error(signUpReason(r.error));
    await this.sb.auth.signOut();
  }
  signIn(login: string, password: string) { return this.settle(signInStable(this.auth, this.store, this.gateway, login, password, { enroll: true, askUnit: true })); }
  /** Leaves the page for Google and comes back to the site root; `finishGoogle` picks up from there. Without a client ID the trip goes through the server. */
  async signInWithGoogle() {
    if (this.googleClientId) { location.assign(await googleAddress(this.googleClientId, this.home()!)); return; }
    sessionStorage.setItem(GOOGLE_TRIP, '1');
    const r = await this.sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: this.home(), queryParams: { prompt: 'select_account' } } });
    if (r.error) { sessionStorage.removeItem(GOOGLE_TRIP); throw new Error('تعذر فتح صفحة Google. حاول مرة أخرى'); }
  }
  /** After the return from Google: the outcome waits for the login screen. */
  async finishGoogle(answer: GoogleAnswer | { token: null } | null = null) {
    if (answer) {
      const accepted = answer.token !== null && !(await this.sb.auth.signInWithIdToken({ provider: 'google', token: answer.token, nonce: answer.nonce })).error;
      this.arrival = (accepted ? await this.restore().catch(() => null) : null) ?? GOOGLE_UNFINISHED;
      return true;
    }
    if (!sessionStorage.getItem(GOOGLE_TRIP)) return false;
    sessionStorage.removeItem(GOOGLE_TRIP);
    this.arrival = await this.restore().catch(() => null) ?? GOOGLE_UNFINISHED;
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    return true;
  }
  /** The one thing a waiting applicant may still say: which unit they belong to. */
  async chooseUnit(unit: string) { if (!isUnit(unit)) throw new Error('اختر الأمانة التي تنتمي إليها'); check(await this.sb.rpc('request_unit', { p_unit: unit })); await this.sb.auth.signOut(); }
  /** Continue a session kept by the browser (page reload). */
  async restore(): Promise<SignInResult | null> {
    const u = (await this.sb.auth.getSession()).data.session?.user;
    return u && !this.recovering ? this.settle(openSession(this.auth, this.store, this.gateway, { id: u.id, email: contactLabel(u.email, u.phone) }, { enroll: true, askUnit: true })) : null;
  }
  verify(userId: string, factorId: string, code: string) { return this.settle(verifyMfaStable(this.auth, this.store, this.gateway, userId, factorId, code)); }
  /** Start adding an authenticator app; unfinished attempts are cleared first. */
  async enroll(): Promise<{ factorId: string; qr: string; secret: string }> {
    const old = await this.sb.auth.mfa.listFactors();
    for (const f of old.data?.all ?? []) if (f.status !== 'verified') await this.sb.auth.mfa.unenroll({ factorId: f.id });
    const r = await this.sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'HMOS' }); check(r);
    return { factorId: r.data!.id, qr: r.data!.totp.qr_code, secret: r.data!.totp.secret };
  }
  private async settle(p: Promise<SignInResult>) {
    const r = await p; const mine = this.store.me?.units ?? [];
    this.gateway.workUnit = mine[0] ?? null;
    return r;
  }
  async signOut(everywhere = false) {
    await this.store.flush(); await this.sb.auth.signOut({ scope: everywhere ? 'global' : 'local' });
    this.store.reset(emptyDb(new Date())); this.gateway.workUnit = null;
  }
  setWorkUnit(unit: string) { const mine = this.store.me?.units ?? []; if (mine.includes(unit) || (unit === SHARED_UNIT && mine.length > 1)) { this.gateway.workUnit = unit; this.store.touch(); } }

  /** Always answers the same way, so it does not reveal whether the address is registered. */
  async requestReset(email: string) { await this.sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: this.home() }); }
  async setPassword(password: string) {
    if (password.length < MIN_PASSWORD) throw new Error(`كلمة المرور ${MIN_PASSWORD} أحرف على الأقل`);
    const r = await this.sb.auth.updateUser({ password });
    if (r.error) throw new Error(/different/i.test(r.error.message) ? 'اختر كلمة مرور مختلفة عن السابقة' : 'انتهت صلاحية الرابط أو أن كلمة المرور ضعيفة. اطلب رابطًا جديدًا');
    this.recovering = false; await this.signOut(true);
  }

  // ── people ──
  async reloadPeople() { const me = this.store.me; if (!me) return; const a = await loadAccounts(this.auth, me.id, me.email); if (a) this.store.commitAccounts(a); }
  async contactOf(id: string): Promise<string> { const r = await this.sb.rpc('applicant_email', { target: id }); const c = r.error ? '' : String(r.data ?? ''); return c.includes('@') ? c : contactLabel('', c); }
  private async change(fn: string, args: Record<string, unknown>) { check(await this.sb.rpc(fn, args)); await this.reloadPeople(); }
  approve(id: string, unit: string, roles: RoleKey[]) { return this.change('approve_account', { target: id, p_unit: unit, p_roles: roles }); }
  reject(id: string, reason: string) { return this.change('reject_account', { target: id, reason }); }
  reopen(id: string) { return this.change('reopen_account', { target: id }); }
  setStatus(id: string, status: AccountStatus) { return this.change('admin_set_status', { target: id, new_status: status }); }
  setRoles(id: string, roles: RoleKey[]) { return this.change('admin_set_roles', { target: id, new_roles: roles }); }
  setUnits(id: string, units: string[]) { return this.change('admin_set_units', { target: id, new_units: units }); }

  /** What everyone may see; works signed out. */
  async loadPublic() {
    const views = { content: 'public_content', calendar: 'public_calendar', episodes: 'public_podcast', units: 'public_units', banners: 'public_site_banners', site: 'public_site_config' } as const;
    const rows = await Promise.all(Object.entries(views).map(async ([key, view]) => { const r = await this.sb.from(view).select('*').limit(500); return r.error ? null : [key, r.data] as const; }));
    if (rows.some((r) => !r)) return;
    setPublicRemote(Object.fromEntries(rows as [string, unknown][]) as PublicRows); this.store.touch();
  }
  /** Bring in what others did: data every 20 seconds while the page is visible, and at once on return. A suspended account is signed out here. */
  async pull() {
    await this.loadPublic();
    if (!this.store.me) return;
    await this.reloadPeople();
    if (this.store.me?.status !== 'active') { await this.signOut(); return; }
    await this.store.refresh();
  }
  /** Puts one file in the public store, under the unit the caller is working for. The server checks unit, type and size again. */
  async upload(file: Blob & { name: string }, unit: string): Promise<{ path: string; kind: UploadKind; name: string }> {
    const plan = planUpload(file, unit, crypto.randomUUID());
    const { error } = await this.sb.storage.from(BUCKET).upload(plan.path.slice('media/'.length), file, { contentType: file.type, cacheControl: '31536000' });
    if (error) throw new Error(/row-level|authorized/i.test(error.message) ? 'غير مصرح لك برفع ملفات لهذه الأمانة' : /size|large/i.test(error.message) ? 'الملف أكبر من 50 ميجابايت' : 'تعذر رفع الملف، حاول مرة أخرى');
    return plan;
  }
  async discard(path: string) { await this.sb.storage.from(BUCKET).remove([path.slice('media/'.length)]); }
  async overview(): Promise<Overview> { const r = await this.sb.rpc('system_overview'); check(r); return r.data as Overview; }

  /** A number is offered only when the server accepts it without a text message, which would cost money. */
  async loadMethods(url: string, key: string) {
    const s = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })).json() as { external?: Record<string, boolean>; phone_autoconfirm?: boolean };
    this.methods = { google: s.external?.google === true, phone: s.external?.phone === true && s.phone_autoconfirm === true };
  }
  private home() { return typeof location === 'undefined' ? undefined : `${location.origin}${location.pathname}`; }
}
export type { Account };

export async function startTeam(url: string, key: string, googleClientId = ''): Promise<Team> {
  const google = takeGoogleAnswer();
  const sb = createClient(url, key, { auth: { flowType: 'pkce', storageKey: 'hmos.team.auth' } });
  const team = new Team(sb, googleClientId);
  setMediaBase(`${url}/storage/v1/object/public/${BUCKET}/`);
  sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') { team.recovering = true; team.store.touch(); } });
  try { await sb.auth.initialize(); await Promise.all([team.finishGoogle(google).then((back) => (back ? null : team.restore())), team.loadPublic(), team.loadMethods(url, key).catch(() => undefined)]); } catch { /* offline: the site still opens, signed out */ }
  const pull = () => { if (document.visibilityState === 'visible') void team.pull().catch(() => undefined); };
  setInterval(pull, 20_000); document.addEventListener('visibilitychange', pull);
  return team;
}
