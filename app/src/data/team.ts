import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { contactLabel, parseContact } from '@/core/contact';
import type { RoleKey, AccountStatus } from '@/core/roles';
import { isUnit, SHARED_UNIT } from '@/core/units';
import { makeActions, type Actions } from './actions';
import { setAnalyticsClient, type RpcClient } from './analyticsClient';
import { emptyDb } from './empty';
import { googleAddress, takeGoogleAnswer, type GoogleAnswer } from './googleReturn';
import { setPublicRemote, type PublicRows } from './publicRemote';
import { summarize, type DailyRow } from '@/core/analytics';
import { INVITE_DEFAULT_DAYS, type InviteStatus } from '@/core/invitations';
import { planUpload, setMediaBase, type UploadKind } from '@/core/media';
import { missingFromServer, readBackupFile, writeBackupFile, type BackupChange, type BackupDoc, type BackupKind, type BackupRow, type RestoreResult } from '@/core/teamBackup';
import { loadAccounts, openSession, signInStable, verifyMfaStable, type AuthClient, type SignInResult } from './stable';
import { Store } from './store';
import { TeamGateway } from './teamGateway';

const MIN_PASSWORD = 10;
const BUCKET = 'site-media';
const GOOGLE_TRIP = 'hmos.google';
const INVITE_TRIP = 'hmos.invite';
const DAY = 86_400_000;
const GOOGLE_UNFINISHED: SignInResult = { ok: false, error: 'لم يكتمل الدخول بحساب Google. حاول مرة أخرى.' };
export interface UnitOverview { members: number; pending: number; drafts: number; review: number; published: number; events: number; lastActivity: string | null }
export interface TeamInvite { id: string; email: string; roles: RoleKey[]; unit: string; expiresAt: string; status: InviteStatus }
export interface Visits { today: number; week: number; month: number; total: number; pages: number; top: { id: string; views: number }[] }
export interface Overview { units: Record<string, UnitOverview>; databaseBytes: number; files: number; storageBytes: number }
/** Database messages are English and technical; people get the reason in Arabic. */
const REASONS: [RegExp, string][] = [
  [/outside your unit|do not belong to unit/i, 'هذا الحساب خارج أمانتك'], [/not authorized|row-level security|permission denied/i, 'غير مصرح لك بهذا الإجراء'],
  [/own (roles|status|units)|yourself/i, 'لا يجوز تعديل حسابك بنفسك'], [/not awaiting review/i, 'راجع شخص آخر هذا الطلب بالفعل'], [/at least one role/i, 'اختر دورًا واحدًا على الأقل'],
  [/account with this e-mail already/i, 'لهذا البريد حساب بالفعل'], [/open invitation already/i, 'توجد دعوة مفتوحة لهذا البريد'], [/invalid e-mail/i, 'البريد الإلكتروني غير صحيح'],
  [/carries permissions you do not hold|leadership roles/i, 'لا تستطيع منح هذا الدور'], [/invitation (is )?not (available|open)/i, 'الدعوة غير متاحة'], [/backup not found/i, 'النسخة لم تعد موجودة'], [/reason of 3-300/i, 'اكتب السبب'],
  [/owner account is protected/i, 'هذا حساب مالك الموقع، ولا يعدّله غيره'], [/only the owner/i, 'نقل الملكية لمالك الموقع وحده'], [/active manager of both/i, 'المالك الجديد يجب أن يكون أمين إعلام نشطًا على الأمانتين'],
  [/too many roles/i, 'اختر 5 أدوار على الأكثر'], [/rate limit|too many requests/i, 'محاولات كثيرة، انتظر قليلًا ثم أعد المحاولة'], [/fetch|network/i, 'تعذر الاتصال بالخادم'],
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
  /** True until the session kept by the browser is known: a slow server must not look like being signed out. */
  starting = true;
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
  signIn(login: string, password: string) { return this.settle(signInStable(this.auth, this.store, this.gateway, login, password, this.opening)); }
  private opening = { enroll: true, askUnit: true, before: () => this.acceptInvite() };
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
    return u && !this.recovering ? this.settle(openSession(this.auth, this.store, this.gateway, { id: u.id, email: contactLabel(u.email, u.phone) }, this.opening)) : null;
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
    if (r.ok && !r.needsMfa) void this.sb.rpc('daily_backup').then(() => undefined, () => undefined);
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
  transferOwnership(id: string) { return this.change('transfer_ownership', { target: id }); }
  setUnits(id: string, units: string[]) { return this.change('admin_set_units', { target: id, new_units: units }); }

  /** What everyone may see; works signed out. */
  async loadPublic() {
    const views = { content: 'public_content', calendar: 'public_calendar', episodes: 'public_podcast', units: 'public_units', banners: 'public_site_banners', site: 'public_site_config', counters: 'public_counters' } as const;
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
  // ── invitations ──
  /** Remember the invitation across signing in, including the trip to Google and back. */
  holdInvite(id: string) { sessionStorage.setItem(INVITE_TRIP, id); }
  /** Uses the held invitation, if any. Returns what to tell someone whose account it did not open. */
  private async acceptInvite(): Promise<string | undefined> {
    const id = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(INVITE_TRIP);
    if (!id) return undefined;
    const r = await this.sb.rpc('accept_invitation', { p_id: id });
    if (r.error && /fetch|network/i.test(r.error.message)) return 'تعذر الاتصال بالخادم. حاول مرة أخرى';
    sessionStorage.removeItem(INVITE_TRIP);
    if (r.error) return /confirm your e-mail/i.test(r.error.message) ? 'أكّد بريدك أولًا، ثم افتح رابط الدعوة من جديد' : 'هذه الدعوة ليست لهذا البريد، أو استُخدمت من قبل. ادخل بالبريد الذي دُعيت به، أو اطلب رابطًا جديدًا';
    return r.data === 'expired' ? 'انتهت مدة الدعوة. اطلب رابطًا جديدًا' : r.data === 'awaiting_review' ? 'قبلت الدعوة. يتبقى أن يفعّل المسؤول حسابك' : undefined;
  }
  inviteLink(id: string) { return `${this.home()}#/invite/${id}`; }
  async invite(email: string, unit: string, roles: RoleKey[]): Promise<string> { const r = await this.sb.rpc('invite_member', { p_email: email, p_roles: roles, p_unit: unit, p_days: INVITE_DEFAULT_DAYS }); check(r); return String(r.data); }
  async cancelInvite(id: string) { check(await this.sb.rpc('revoke_invitation', { p_id: id })); }
  async invites(): Promise<TeamInvite[]> {
    const r = await this.sb.from('invitations').select('id, email, role_keys, unit, expires_at, status').eq('status', 'pending').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50); check(r);
    return (r.data ?? []).map((x) => ({ id: x.id, email: x.email, roles: x.role_keys, unit: x.unit, expiresAt: x.expires_at, status: x.status }));
  }

  // ── backups ──
  async backups(): Promise<BackupRow[]> {
    const r = await this.sb.from('backups').select('id, created_at, created_by, kind, note, units, counts').order('created_at', { ascending: false }).limit(60); check(r);
    return (r.data ?? []).map((x) => ({ id: x.id, createdAt: x.created_at, createdBy: x.created_by, kind: x.kind as BackupKind, note: x.note, units: x.units, counts: x.counts }));
  }
  async createBackup(note: string) { check(await this.sb.rpc('create_backup', { p_note: note })); }
  async backupChanges(id: string): Promise<BackupChange[]> { const r = await this.sb.rpc('backup_changes', { p_id: id }); check(r); return (r.data as BackupChange[]).filter((x) => x.missing || x.changed); }
  async backupFile(id: string): Promise<string> { const r = await this.sb.rpc('backup_file', { p_id: id }); check(r); return writeBackupFile(r.data as { createdAt: string; units: string[]; docs: BackupDoc[] }); }
  async restoreBackup(id: string, reason: string, changed: boolean): Promise<RestoreResult> {
    await this.store.flush(); const r = await this.sb.rpc('restore_backup', { p_id: id, p_reason: reason, p_changed: changed }); check(r);
    await this.store.refresh(); void this.loadPublic(); return r.data as RestoreResult;
  }
  /** What a file holds that the server no longer has. */
  async inspectFile(text: string): Promise<BackupDoc[]> {
    const { docs } = readBackupFile(text); const existing = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const r = await this.sb.from('app_docs').select('collection, id').order('collection').order('id').range(from, from + 999); check(r);
      for (const x of r.data ?? []) existing.add(`${x.collection}/${x.id}`);
      if ((r.data ?? []).length < 1000) break;
    }
    const mine = this.store.me?.units ?? [];
    return missingFromServer(docs, existing, mine.length > 1 ? [...mine, SHARED_UNIT] : mine);
  }
  /** One by one, under the same rules as typing them in again. */
  async restoreFile(docs: BackupDoc[]): Promise<RestoreResult> {
    this.store.require('backup.restore'); let restored = 0;
    for (const d of docs) if (!(await this.sb.from('app_docs').insert({ collection: d.collection, id: d.id, data: d.data })).error) restored++;
    await this.store.refresh(); void this.loadPublic(); return { restored, drafts: 0, skipped: docs.length - restored };
  }

  /** Counts of visits, never of people. Days are UTC days. */
  async visits(): Promise<Visits> {
    const day = (back: number) => new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
    const [rows, all] = await Promise.all([this.sb.rpc('analytics_summary', { p_from: day(29), p_to: day(0) }), this.sb.from('public_counters').select('visits').single()]); check(rows); check(all);
    const list = (rows.data as DailyRow[]).map((r) => ({ ...r, views: Number(r.views) })); const since = (from: string) => summarize(list.filter((r) => r.day >= from)).totals.visits; const month = summarize(list);
    return { today: since(day(0)), week: since(day(6)), month: month.totals.visits, total: Number(all.data!.visits), pages: month.totals.page_views, top: month.topItems.slice(0, 5) };
  }
  async overview(): Promise<Overview> { const r = await this.sb.rpc('system_overview'); check(r); return r.data as Overview; }

  /** A number is offered only when the server accepts it without a text message, which would cost money. */
  async loadMethods(url: string, key: string) {
    const s = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } })).json() as { external?: Record<string, boolean>; phone_autoconfirm?: boolean };
    this.methods = { google: s.external?.google === true, phone: s.external?.phone === true && s.phone_autoconfirm === true };
  }
  private home() { return typeof location === 'undefined' ? undefined : `${location.origin}${location.pathname}`; }
}

/** Milliseconds before the site opens without the server's answer, before a read is given up, and before signing in is considered finished. */
const OPEN_AFTER = 4_000, READ_LIMIT = 15_000, START_LIMIT = 30_000;
const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
/** A read that never answers must not hold the page; the next refresh tries again. Writes and uploads are never cut short. */
export const fetchWithLimit: typeof fetch = (input, init) => {
  if ((init?.method ?? 'GET').toUpperCase() !== 'GET') return fetch(input, init);
  const stop = new AbortController(); const timer = setTimeout(() => stop.abort(), READ_LIMIT);
  init?.signal?.addEventListener('abort', () => stop.abort());
  return fetch(input, { ...init, signal: stop.signal }).finally(() => clearTimeout(timer));
};

export async function startTeam(url: string, key: string, googleClientId = ''): Promise<Team> {
  const google = takeGoogleAnswer();
  const sb = createClient(url, key, { auth: { flowType: 'pkce', storageKey: 'hmos.team.auth' }, global: { fetch: fetchWithLimit } });
  const team = new Team(sb, googleClientId);
  setAnalyticsClient(sb as unknown as RpcClient);
  setMediaBase(`${url}/storage/v1/object/public/${BUCKET}/`);
  sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') { team.recovering = true; team.store.touch(); } });
  const settled = (async () => {
    try { await sb.auth.initialize(); await Promise.all([team.finishGoogle(google).then((back) => (back ? null : team.restore())), team.loadPublic(), team.loadMethods(url, key).catch(() => undefined)]); } catch { /* offline: the site still opens, signed out */ }
  })();
  void Promise.race([settled, wait(START_LIMIT)]).then(() => { team.starting = false; team.store.touch(); });
  // a slow server delays the data, not the site; coming back from Google needs the answer first
  await Promise.race([settled, wait(google ? START_LIMIT : OPEN_AFTER)]);
  const pull = () => { if (document.visibilityState === 'visible') void team.pull().catch(() => undefined); };
  setInterval(pull, 20_000); document.addEventListener('visibilitychange', pull);
  return team;
}
