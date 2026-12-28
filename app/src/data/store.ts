import type { Account, AuditEntry, ID, Notification, NotifCategory } from '@/core/types';
import { can, type Permission } from '@/core/roles';
import type { DB } from './db';
import { buildSeed } from './seed';
import { BackupVault } from './backupVault';
import { loadAndMigrate, pruneSuperseded, restoreFromBackup, storageKey, writeVerified, type LocalDataState } from './localMigrate';
import { diffDocs, DOC_KEYS, type DataGateway } from './gateway';
import { diffApprovals } from './approvalSync';

export const APP_MODE: 'preview' | 'stable' = typeof __APP_MODE__ === 'undefined' ? 'preview' : __APP_MODE__;
const SESSION_KEY = 'hmos.preview.session';

export type SyncState = { status: 'idle' | 'saving' | 'error'; message?: string };
export interface SessionState { userId: ID | null; pending2fa: ID | null }

let counter = 0;
export const newId = (p: string) => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export class Store {
  private _db: DB;
  private _session: SessionState = { userId: null, pending2fa: null };
  private listeners = new Set<() => void>();
  private persist: boolean;
  /** State of the browser snapshot (migrated / refused / write failed) for the UI. */
  localData: LocalDataState = { status: 'fresh', message: '' };
  private pendingPrune: number | null = null;
  /** local backup copies (own storage key; never pruned by a data-schema update) */
  readonly vault: BackupVault;
  private seedNow: Date;
  private gateway?: DataGateway;
  private synced: DB;
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  private stale = false;   // the database issued ids or timestamps this snapshot does not have yet
  syncState: SyncState = { status: 'idle' };
  /** Bumped on every change; used as the React snapshot. */
  rev = 0;

  constructor(opts: { persist?: boolean; now?: Date; db?: DB; gateway?: DataGateway } = {}) {
    this.gateway = opts.gateway;
    // internal data is never written to browser storage when a real backend is attached
    this.persist = (opts.persist ?? false) && !opts.gateway;
    this.seedNow = opts.now ?? new Date();
    this.vault = new BackupVault(this.persist ? localStorage : null);
    this._db = opts.db ?? this.load() ?? buildSeed(this.seedNow);
    this.synced = this._db;
    if (this.persist) {
      try {
        const sid = sessionStorage.getItem(SESSION_KEY);
        if (sid && this._db.accounts.some((a) => a.id === sid && a.status === 'active')) this._session = { userId: sid, pending2fa: null };
      } catch { /* ignore */ }
    }
  }

  private load(): DB | null {
    if (!this.persist) return null;
    try {
      const r = loadAndMigrate(localStorage, () => buildSeed(this.seedNow));
      this.localData = r.state; this.pendingPrune = r.db ? r.supersedes : null;
      return r.db;
    } catch (e) { this.localData = { status: 'refused', reason: 'corrupt', message: `تعذّر قراءة التخزين المحلي: ${(e as Error).message}` }; return null; }
  }

  /** Write the snapshot; old snapshots are pruned only after the first write that was read back and validated. */
  private save() {
    try {
      if (this.pendingPrune !== null) {
        writeVerified(localStorage, this._db, buildSeed(this.seedNow));
        pruneSuperseded(localStorage, this.pendingPrune); this.pendingPrune = null;
      } else localStorage.setItem(storageKey(), JSON.stringify(this._db));
      if (this.localData.status === 'write_failed') this.localData = { status: 'ok', message: '' };
    } catch (e) {
      // keep every older snapshot; tell the user instead of failing silently
      this.localData = { status: 'write_failed', message: `تعذّر حفظ بياناتك على هذا الجهاز (${(e as Error).message || 'التخزين ممتلئ'}). لم يُحذف أي نسخة سابقة.` };
    }
  }

  /** Explicit user action: bring back the pre-migration backup (or the quarantined corrupt copy). Never partial. */
  restoreBackup(): { ok: boolean; message: string } {
    if (!this.persist) return { ok: false, message: 'غير متاح' };
    const out = restoreFromBackup(localStorage, buildSeed(this.seedNow));
    if (!out.ok) return { ok: false, message: out.detail };
    this._db = out.db; this.pendingPrune = null;
    this.localData = { status: 'ok', message: '' };
    this._session = { userId: null, pending2fa: null };
    this.emit(false);
    return { ok: true, message: 'استُعيدت النسخة الاحتياطية' };
  }

  get db(): DB { return this._db; }
  get session(): SessionState { return this._session; }
  get me(): Account | null { return this._session.userId ? this._db.accounts.find((a) => a.id === this._session.userId) ?? null : null; }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.rev;
  /** Replace the document collections with what the backend returned (RLS already filtered them). */
  hydrate(part: Partial<DB>) {
    const next = { ...this._db } as Record<string, unknown>;
    for (const k of DOC_KEYS) if (part[k]) next[k] = part[k];
    if (part.approvals) next.approvals = part.approvals;
    if (part.site) next.site = part.site;
    this._db = next as unknown as DB; this.synced = this._db;
    this.emit(false);
  }

  /** Identity comes from Supabase Auth tables, never from documents: replace accounts without syncing them. */
  commitAccounts(accounts: Account[]) { this._db = { ...this._db, accounts }; this.synced = this._db; this.emit(false); }

  /** Write-through: diff against the last synced snapshot and persist serially; on failure, resync from the backend. */
  private sync() {
    const gw = this.gateway;
    if (!gw) return;
    const changes = diffDocs(this.synced, this._db);
    const ops = gw.saveApprovals ? diffApprovals(this.synced.approvals, this._db.approvals) : [];
    if (!changes.length && !ops.length) return;
    this.synced = this._db;
    this.syncState = { status: 'saving' };
    this.waiting++;
    this.queue = this.queue.then(async () => {
      try {
        if (ops.length) { this.stale = true; await gw.saveApprovals!(ops); }
        await gw.save(changes);
        this.waiting--;
        if (!this.waiting) {
          if (this.syncState.status === 'saving') this.syncState = { status: 'idle' };
          if (this.stale) { await this.refresh(); this.stale = false; }
          else this.notifyListeners();
        }
      } catch (e) {
        this.waiting--;
        this.syncState = { status: 'error', message: (e as Error).message };
        try { this.hydrate(await gw.load()); } catch { /* keep error state */ }
        this.notifyListeners();
      }
    });
  }
  /** Re-render after something outside the documents changed. */
  touch() { this.notifyListeners(); }
  /** Drop everything on sign-out: the next person on this device must find nothing. */
  reset(db: DB) { this._db = db; this.synced = db; this._session = { userId: null, pending2fa: null }; this.syncState = { status: 'idle' }; this.notifyListeners(); }
  private notifyListeners() { this.rev++; this.listeners.forEach((l) => l()); }
  /** Fetch what others changed. Skipped while a local write is on its way, so it can never overwrite one. */
  async refresh(): Promise<void> {
    if (!this.gateway || this.waiting || !this.me) return;
    const at = this._db;
    const fresh = await this.gateway.load();
    if (!this.waiting && this._db === at && this.me) this.hydrate(fresh);
  }
  /** Resolves when every queued write has finished (used by tests and before sign-out). */
  flush() { return this.queue; }

  private emit(sync = true) {
    if (sync) this.sync();
    this.rev++;
    if (this.persist) this.save();
    this.listeners.forEach((l) => l());
  }

  /** Replace the DB through a pure mutator. Everything that changes data goes through here. */
  commit(mut: (d: DB) => DB, audit?: Omit<AuditEntry, 'id' | 'at' | 'actor'> & { actor?: ID | 'system' }) {
    let next = mut(this._db);
    if (audit) {
      const entry: AuditEntry = { id: newId('aud'), at: new Date().toISOString(), actor: audit.actor ?? this._session.userId ?? 'system', action: audit.action, entity: audit.entity, entityId: audit.entityId, detail: audit.detail };
      next = { ...next, audit: [...next.audit, entry] };
    }
    this._db = next;
    this.emit();
  }

  setSession(s: SessionState) {
    this._session = s;
    if (this.persist) { try { if (s.userId) sessionStorage.setItem(SESSION_KEY, s.userId); else sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } }
    this.emit();
  }

  /** Throws unless the signed-in user holds the permission. Used by every action. */
  require(p: Permission): Account {
    const u = this.me;
    if (!u) throw new Error('يلزم تسجيل الدخول');
    if (u.status !== 'active') throw new Error('الحساب غير نشط');
    if (!can(u, p)) throw new Error('غير مصرح لك بهذا الإجراء');
    return u;
  }
  requireUser(): Account {
    const u = this.me;
    if (!u || u.status !== 'active') throw new Error('يلزم تسجيل الدخول بحساب نشط');
    return u;
  }

  notify(userIds: ID[], n: { category: NotifCategory; title: string; body?: string; link?: string; priority?: Notification['priority']; requiresAck?: boolean }) {
    const unique = [...new Set(userIds)].filter((id) => id !== this._session.userId || n.category === 'overdue');
    if (!unique.length) return;
    const at = new Date().toISOString();
    const items: Notification[] = unique.map((userId) => ({
      id: newId('ntf'), userId, category: n.category, priority: n.priority ?? 'normal', title: n.title, body: n.body ?? '', link: n.link, at, read: false, requiresAck: !!n.requiresAck,
    }));
    this._db = { ...this._db, notifications: [...items, ...this._db.notifications] };
  }

  resetDemo(now = new Date()) {
    this._db = buildSeed(now);
    this.localData = { status: 'ok', message: '' };
    this._session = { userId: null, pending2fa: null };
    if (this.persist) { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } }
    this.emit();
  }
}

declare const __APP_MODE__: 'preview' | 'stable';
