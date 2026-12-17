import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectFp } from './fingerprint.ts';
import { compare, type Background, type Report } from './similarity.ts';
import { levels, type LevelReport } from './levels.ts';
import { sha256 } from './util.ts';
import { logAccess, readEntries, recordRelease, writePrivate, type Vault } from './vault.ts';

/**
 * Historical reference fingerprints. A project that keeps growing dilutes the score against its CURRENT reference, but a copy
 * of an older release still matches that release's own fingerprint. Snapshots live in the private vault directory (never in a
 * repository); the vault's release entry carries each snapshot's SHA-256, so a replaced snapshot is detected.
 */
const dirOf = (v: Vault) => join(v.dir, 'fingerprints');
const safeId = (id: string) => { if (!/^[A-Za-z0-9._-]{1,80}$/.test(id)) throw new Error('معرّف البناء غير صالح'); return id; };

export function saveSnapshot(v: Vault, fp: ProjectFp, rel: { buildId: string; version: string; commit: string; manifestSha256: string; signed: boolean; keyId?: string }): string {
  const text = JSON.stringify(fp); const digest = sha256(text);
  if (!existsSync(dirOf(v))) mkdirSync(dirOf(v), { recursive: true, mode: 0o700 });
  writePrivate(join(dirOf(v), `${safeId(rel.buildId)}.fp.json`), text);
  recordRelease(v, { projectId: fp.projectId, ...rel, fingerprintSha256: digest });
  return digest;
}
export interface Snapshot { buildId: string; fp: ProjectFp; verified: boolean }
/** Loads every snapshot; `verified` is false when the file's digest is not the one recorded in the vault (replaced or corrupted). */
export function loadSnapshots(v: Vault): Snapshot[] {
  if (!existsSync(dirOf(v))) return [];
  const recorded = new Map(readEntries(v).filter((e) => e.type === 'release' && e.data.fingerprintSha256).map((e) => [String(e.data.buildId), String(e.data.fingerprintSha256)]));
  return readdirSync(dirOf(v)).filter((f) => f.endsWith('.fp.json')).sort().map((f) => {
    const text = readFileSync(join(dirOf(v), f), 'utf8'); const buildId = f.replace(/\.fp\.json$/, '');
    return { buildId, fp: JSON.parse(text) as ProjectFp, verified: recorded.get(buildId) === sha256(text) };
  });
}
export interface HistoryHit { buildId: string; verified: boolean; report: Report; levels: LevelReport }
/** Compares a suspect with every stored reference (unverified snapshots are reported as such, never silently trusted). Best score first. */
export function compareHistory(snaps: Snapshot[], sus: ProjectFp, bg?: Background): HistoryHit[] {
  return snaps.map((s) => ({ buildId: s.buildId, verified: s.verified, report: compare(s.fp, sus, bg), levels: levels(s.fp, sus, bg) }))
    .sort((a, b) => b.report.score - a.report.score || b.levels.matches.length - a.levels.matches.length);
}
export const logHistoryCompare = (v: Vault, actor: string, best: HistoryHit | undefined) =>
  logAccess(v, { actor, action: 'verify_copy', result: 'ok', note: best ? `history: best ${best.buildId} ${best.report.verdict} ${best.report.score}` : 'history: no snapshots' });
