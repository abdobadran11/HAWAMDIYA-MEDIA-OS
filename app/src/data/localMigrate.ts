import type { DB } from './db';
import { DB_VERSION } from './db';

/**
 * LOCAL (Preview) data migration — the browser snapshot of the synthetic demo database.
 * This is NOT related to `supabase/migrations/*.sql` (server schema); the two are versioned and tested separately.
 *
 * Rules:
 *  - A schema bump must never wipe what the user did on this device. Every version from MIN_SUPPORTED to DB_VERSION-1
 *    needs an explicit step in STEPS (enforced by a test). A missing step means the snapshot is REFUSED and left untouched.
 *  - Snapshots from a newer build, older than MIN_SUPPORTED, corrupt or structurally invalid are never modified or deleted.
 *  - Older snapshots are removed only after the migrated snapshot was written, read back and validated (see Store).
 *  - Resetting the demo data is an explicit user action, never a side effect of an update.
 */
export type RawDb = Record<string, unknown> & { version: number };
type Step = (db: RawDb, seed: DB) => RawDb;

export const MIN_SUPPORTED = 5;
/** Key N upgrades vN → vN+1. v5→v6 introduced the public-site configuration, v6→v7 invitations, v7→v8 richer content metadata, v8→v9 legal documents and the consent log, v9→v10 design themes. */
export const STEPS: Record<number, Step> = {
  5: (db, seed) => ({ ...db, site: db.site ?? seed.site, version: 6 }),
  /** v6→v7: invitations (the seed carries synthetic demo invitations; the user's own accounts and requests are untouched). */
  6: (db, seed) => ({ ...db, invitations: db.invitations ?? seed.invitations, version: 7 }),
  /** v7→v8: content gains category, tags, cover, pinned/breaking flags and related events. Existing items keep every field and get neutral defaults. */
  7: (db) => ({
    ...db,
    content: ((db.content as Record<string, unknown>[] | undefined) ?? []).map((c) => ({ category: 'general', tags: [], pinned: false, breaking: false, relatedEventIds: [], ...c })),
    version: 8,
  }),
  /** v8→v9: legal documents (the seed carries the unapproved drafts) and an empty consent log. Nothing the user did is touched. */
  8: (db, seed) => ({ ...db, legalDocs: db.legalDocs ?? seed.legalDocs, consents: db.consents ?? [], version: 9 }),
  /** v9→v10: design themes and the active-theme state (the seed carries the built-in default and two synthetic samples; the default stays active, so nothing looks different after the update). */
  9: (db, seed) => ({ ...db, designThemes: db.designThemes ?? seed.designThemes, designState: db.designState ?? seed.designState, version: 10 }),
  /** v10→v11: support tickets (the seed carries synthetic demo tickets; the user's own tickets are never created or altered here). */
  10: (db, seed) => ({ ...db, tickets: db.tickets ?? seed.tickets, version: 11 }),
  /** v11→v12: the backup log (starts empty; local backup copies live under their own storage key and are not part of this snapshot). */
  11: (db) => ({ ...db, backups: (db.backups as unknown[] | undefined) ?? [], version: 12 }),
  12: (db, seed) => {
    const site = db.site as Record<string, unknown> | undefined;
    const sections = (site?.sections as { id: string }[] | undefined) ?? [];
    const withUnits = sections.some((s) => s.id === 'units') ? sections : [...sections.slice(0, 1), { id: 'units', visible: true }, ...sections.slice(1)];
    return { ...db, unitPages: db.unitPages ?? seed.unitPages, site: site ? { ...site, sections: withUnits, intro: site.intro ?? seed.site.intro } : seed.site, version: 13 };
  },
};

export const STORAGE_PREFIX = 'hmos.preview.db';
export const storageKey = (v = DB_VERSION) => `${STORAGE_PREFIX}.v${v}`;
export const BACKUP_KEY = `${STORAGE_PREFIX}.backup`;
export const CORRUPT_KEY = `${STORAGE_PREFIX}.corrupt`;
const KEY_RE = new RegExp(`^${STORAGE_PREFIX.replace(/\./g, '\\.')}\\.v(\\d+)$`);

export type Refusal = 'newer' | 'unsupported' | 'missing_step' | 'corrupt' | 'invalid';
export type MigrationOutcome =
  | { ok: true; db: DB; from: number; filled: string[] }
  | { ok: false; reason: Refusal; from?: number; detail: string };

/** Structural check against the current seed: same collections, same container kinds, and a non-empty account list. */
export function validateShape(db: unknown, seed: DB, target = DB_VERSION): string | null {
  if (!db || typeof db !== 'object') return 'ليست كائنًا';
  const d = db as Record<string, unknown>;
  if (d.version !== target) return 'رقم الإصدار غير مطابق';
  for (const [k, v] of Object.entries(seed as unknown as Record<string, unknown>)) {
    if (d[k] === undefined) return `المجموعة ${k} مفقودة`;
    if (Array.isArray(v) !== Array.isArray(d[k])) return `نوع المجموعة ${k} غير صالح`;
    if (!Array.isArray(v) && typeof v === 'object' && v !== null && (typeof d[k] !== 'object' || d[k] === null)) return `نوع ${k} غير صالح`;
  }
  if (!Array.isArray(d.accounts) || d.accounts.length === 0) return 'لا حسابات';
  return null;
}

/** Pure: upgrade a stored snapshot to the current version or explain why it is refused. Never guesses a missing step. */
export function migrateSnapshot(raw: unknown, seed: DB, opts: { target?: number; steps?: Record<number, Step> } = {}): MigrationOutcome {
  const target = opts.target ?? DB_VERSION, steps = opts.steps ?? STEPS;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'corrupt', detail: 'المحتوى ليس لقطة بيانات' };
  const snap = raw as RawDb;
  const from = snap.version;
  if (!Number.isInteger(from) || from < 1) return { ok: false, reason: 'corrupt', detail: 'رقم الإصدار غير صالح' };
  if (from > target) return { ok: false, reason: 'newer', from, detail: `البيانات من إصدار أحدث (v${from}) من هذا التطبيق (v${target})` };
  if (from < MIN_SUPPORTED) return { ok: false, reason: 'unsupported', from, detail: `الإصدار v${from} أقدم من الحد المدعوم (v${MIN_SUPPORTED})` };
  let cur: RawDb = { ...snap };
  for (let v = from; v < target; v++) {
    const step = steps[v];
    if (!step) return { ok: false, reason: 'missing_step', from, detail: `لا توجد خطوة ترحيل من v${v} إلى v${v + 1}` };
    let next: RawDb;
    try { next = step(cur, seed); } catch (e) { return { ok: false, reason: 'invalid', from, detail: `فشلت خطوة الترحيل v${v}: ${(e as Error).message}` }; }
    if (!next || next.version !== v + 1) return { ok: false, reason: 'invalid', from, detail: `خطوة v${v} لم تنتج الإصدار v${v + 1}` };
    cur = next;
  }
  const filled: string[] = [];
  for (const k of Object.keys(seed)) if (cur[k] === undefined) { cur[k] = (seed as unknown as Record<string, unknown>)[k]; filled.push(k); }
  const bad = validateShape(cur, seed, target);
  if (bad) return { ok: false, reason: 'invalid', from, detail: bad };
  return { ok: true, db: cur as unknown as DB, from, filled };
}

export type LocalDataStatus = 'fresh' | 'ok' | 'migrated' | 'refused' | 'write_failed';
export interface LocalDataState { status: LocalDataStatus; reason?: Refusal; from?: number; message: string }
export interface LoadResult { state: LocalDataState; db: DB | null; /** highest snapshot version that the loaded data supersedes (older ones may be pruned after a verified write) */ supersedes: number | null }

const snapshotKeys = (storage: Storage) => {
  const out: { key: string; v: number }[] = [];
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); const m = k ? KEY_RE.exec(k) : null; if (k && m) out.push({ key: k, v: Number(m[1]) }); }
  return out.sort((a, b) => b.v - a.v);
};

/**
 * Find the newest usable snapshot (current key first, then older), migrate it in memory and return it.
 * Nothing is written or deleted here, except a best-effort copy of a corrupt current snapshot and of the migration source.
 */
export function loadAndMigrate(storage: Storage, seed: () => DB): LoadResult {
  const s = seed();
  let firstRefusal: { reason: Refusal; detail: string; from?: number } | null = null;
  for (const { key, v } of snapshotKeys(storage)) {
    let text: string | null = null;
    try { text = storage.getItem(key); } catch { /* unreadable */ }
    if (!text) continue;
    let out: MigrationOutcome;
    try { out = migrateSnapshot(JSON.parse(text), s); } catch { out = { ok: false, reason: 'corrupt', detail: 'JSON غير صالح' }; }
    if (out.ok) {
      if (v !== DB_VERSION) { try { storage.setItem(BACKUP_KEY, text); } catch { /* quota: the source stays in place anyway */ } }
      const migrated = v !== DB_VERSION || out.filled.length > 0;
      return { db: out.db, supersedes: v, state: migrated ? { status: 'migrated', from: out.from, message: `رُحِّلت بياناتك المحلية من الإصدار v${out.from} إلى v${DB_VERSION} دون فقدان.` } : { status: 'ok', message: '' } };
    }
    if (out.reason === 'corrupt' || out.reason === 'invalid') { try { storage.setItem(CORRUPT_KEY, text); } catch { /* best effort */ } }
    firstRefusal ??= { reason: out.reason, detail: out.detail, from: out.from };
  }
  if (firstRefusal) return { db: null, supersedes: null, state: { status: 'refused', reason: firstRefusal.reason, from: firstRefusal.from, message: `تعذّر ترحيل البيانات المحلية: ${firstRefusal.detail}. لم يُحذف شيء؛ يعمل التطبيق ببيانات تجريبية جديدة مؤقتًا.` } };
  return { db: null, supersedes: null, state: { status: 'fresh', message: '' } };
}

/** Write the snapshot and prove it: read back, byte-compare, parse and validate. Throws on any failure (quota, mismatch, invalid). */
export function writeVerified(storage: Storage, db: DB, seed: DB): void {
  const json = JSON.stringify(db);
  storage.setItem(storageKey(), json);
  const back = storage.getItem(storageKey());
  if (back !== json) throw new Error('القراءة المرتدة لا تطابق ما كُتب');
  const bad = validateShape(JSON.parse(back), seed);
  if (bad) throw new Error(bad);
}

/** Remove snapshots that the verified current one supersedes (versions ≤ the source it was migrated from, never the current key). */
export function pruneSuperseded(storage: Storage, upTo: number): void {
  for (const { key, v } of snapshotKeys(storage)) if (v <= upTo && v < DB_VERSION) storage.removeItem(key);
}

/** Restore from the pre-migration backup or the quarantined corrupt copy. Fails clearly; never touches the current data on failure. */
export function restoreFromBackup(storage: Storage, seed: DB): MigrationOutcome {
  for (const key of [BACKUP_KEY, CORRUPT_KEY]) {
    let text: string | null = null;
    try { text = storage.getItem(key); } catch { /* ignore */ }
    if (!text) continue;
    try { const out = migrateSnapshot(JSON.parse(text), seed); if (out.ok) return out; } catch { /* try next */ }
  }
  return { ok: false, reason: 'corrupt', detail: 'لا توجد نسخة احتياطية صالحة للاستعادة' };
}
