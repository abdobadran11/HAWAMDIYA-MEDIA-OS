import type { DB } from './db';
import { DB_VERSION } from './db';

/**
 * Local (Preview) data migration. A schema bump must never wipe what the user did on this device.
 * Each step upgrades a stored snapshot from version N to N+1; afterwards any collection the current build knows
 * and the snapshot lacks is filled from a fresh seed (existing collections are never overwritten).
 * A reset of the demo data stays an explicit action (demo centre), not a side effect of an update.
 */
export type RawDb = Record<string, unknown> & { version: number };
type Step = (db: RawDb, seed: DB) => RawDb;

/** Key N → upgrades vN to vN+1. v5→v6 introduced the public-site configuration. */
export const STEPS: Record<number, Step> = {
  5: (db, seed) => ({ ...db, site: db.site ?? seed.site, version: 6 }),
};

export const STORAGE_PREFIX = 'hmos.preview.db';
export const storageKey = () => `${STORAGE_PREFIX}.v${DB_VERSION}`;
export const BACKUP_KEY = `${STORAGE_PREFIX}.backup`;

export interface MigrationResult { db: DB; from: number; migrated: boolean; filled: string[] }

/** Pure: bring a stored snapshot to the current version, or return null when it cannot be understood (newer or corrupt). */
export function migrateSnapshot(raw: unknown, seed: DB): MigrationResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const snap = raw as RawDb;
  const from = snap.version;
  if (!Number.isInteger(from) || from < 1 || from > DB_VERSION) return null;
  let cur: RawDb = { ...snap };
  for (let v = from; v < DB_VERSION; v++) {
    const step = STEPS[v];
    cur = step ? step(cur, seed) : { ...cur, version: v + 1 };
  }
  const filled: string[] = [];
  for (const k of Object.keys(seed)) if (cur[k] === undefined) { cur[k] = (seed as unknown as Record<string, unknown>)[k]; filled.push(k); }
  cur.version = DB_VERSION;
  return { db: cur as unknown as DB, from, migrated: from !== DB_VERSION || filled.length > 0, filled };
}

/** Find the newest snapshot in storage (current key first, then older versions), migrate it, keep a backup of the original. */
export function loadAndMigrate(storage: Storage, seed: () => DB): MigrationResult | null {
  const keys: { key: string; v: number }[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    const m = k && new RegExp(`^${STORAGE_PREFIX.replace(/\./g, '\\.')}\\.v(\\d+)$`).exec(k);
    if (m) keys.push({ key: k, v: Number(m[1]) });
  }
  keys.sort((a, b) => b.v - a.v);
  for (const { key, v } of keys) {
    if (v > DB_VERSION) continue; // written by a newer build: leave it untouched
    try {
      const text = storage.getItem(key);
      if (!text) continue;
      const res = migrateSnapshot(JSON.parse(text), seed());
      if (!res) continue;
      if (key !== storageKey()) { try { storage.setItem(BACKUP_KEY, text); } catch { /* quota: backup is best effort */ } }
      return res;
    } catch { /* try the next one */ }
  }
  return null;
}

/** After the current snapshot is safely written, drop older-version snapshots (the pre-migration backup stays). */
export function pruneOldSnapshots(storage: Storage): void {
  const re = new RegExp(`^${STORAGE_PREFIX.replace(/\./g, '\\.')}\\.v(\\d+)$`);
  const old: string[] = [];
  for (let i = 0; i < storage.length; i++) { const k = storage.key(i); const m = k && re.exec(k); if (m && Number(m[1]) < DB_VERSION) old.push(k); }
  old.forEach((k) => storage.removeItem(k));
}
