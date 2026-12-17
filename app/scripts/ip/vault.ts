import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign as edSign, verify as edVerify } from 'node:crypto';
import { canonicalize, sha256 } from './util.ts';
import { newDistributionId, type RegistryEntry } from './watermark.ts';

/**
 * Evidence Vault, distribution registry and access audit: ONE append-only, hash-chained log in a PRIVATE directory.
 *
 *  - Lives OUTSIDE any repository that is (or may become) public. `openVault` refuses a directory inside a git work tree,
 *    unless `allowInsideRepo` is set explicitly (used by tests with temp dirs that are not in a repo).
 *  - Each entry commits to the previous one: editing, deleting, inserting or reordering an entry breaks verification.
 *    Truncating the END of the log cannot be seen from the log alone; it is detected against an `anchor` (head hash recorded
 *    elsewhere: e.g. printed in the owner's own notes or signed with the release key). `verifyVault(…, {anchor})`.
 *  - Corrections are NEW entries that reference the old one (`amends`); nothing is rewritten.
 *  - Privacy by construction: access events and every `data` object are screened; fields that identify devices or people
 *    (ip, mac, deviceId, userAgent, fingerprint, location, email, phone…) are rejected. The registry stores an opaque
 *    beneficiary LABEL chosen by the owner, never contact details.
 *  - Nothing here sends data anywhere or executes anything from a suspect copy.
 */
export type EntryType = 'release' | 'distribution' | 'access' | 'incident' | 'review' | 'amendment' | 'candidate' | 'report';
export interface VaultEntry { seq: number; ts: string; type: EntryType; subject: string; data: Record<string, unknown>; amends?: number; prev: string; hash: string }
export const GENESIS = '0'.repeat(64);

const FORBIDDEN_KEY = /^(ip|ipaddress|ip_address|mac|macaddress|deviceid|device_id|useragent|user_agent|fingerprint|deviceprint|location|geo|lat|lng|latitude|longitude|email|phone|mobile|address|nationalid|ssn|cookie|token|secret|password|privatekey)$/i;
const FORBIDDEN_VALUE = /(-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[\w.+-]+@[\w-]+\.[\w.]+\b|\bsbp_[A-Za-z0-9]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,})/;
/** Throws if `data` carries identifying fields/values or secrets. Deep. */
export function assertPrivacySafe(data: unknown, path = 'data'): void {
  if (Array.isArray(data)) { data.forEach((v, i) => assertPrivacySafe(v, `${path}[${i}]`)); return; }
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) { if (FORBIDDEN_KEY.test(k)) throw new Error(`privacy: field "${path}.${k}" is not allowed in the vault`); assertPrivacySafe(v, `${path}.${k}`); }
    return;
  }
  if (typeof data === 'string' && FORBIDDEN_VALUE.test(data)) throw new Error(`privacy: ${path} looks like a secret or contact detail`);
}

const hashOf = (e: Omit<VaultEntry, 'hash'>): string => sha256(canonicalize(e));
const LOG = 'vault.log.jsonl';

export interface Vault { dir: string }
export function openVault(dir: string, opts: { allowInsideRepo?: boolean } = {}): Vault {
  const abs = resolve(dir);
  if (!opts.allowInsideRepo) {
    try {
      const top = execFileSync('git', ['-C', existsSync(abs) ? abs : dirname(abs), 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (top) throw new Error(`the vault must live outside any git repository (found one at ${top})`);
    } catch (e) { if ((e as Error).message.startsWith('the vault')) throw e; /* not a repository: fine */ }
  }
  mkdirSync(abs, { recursive: true, mode: 0o700 });
  return { dir: abs };
}

export function readEntries(v: Vault): VaultEntry[] {
  const f = join(v.dir, LOG);
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as VaultEntry);
}
export const head = (v: Vault): string => readEntries(v).at(-1)?.hash ?? GENESIS;

export function append(v: Vault, type: EntryType, subject: string, data: Record<string, unknown>, opts: { amends?: number; now?: Date } = {}): VaultEntry {
  assertPrivacySafe(data);
  if (!subject || /[\r\n]/.test(subject)) throw new Error('subject must be a single line');
  const entries = readEntries(v);
  if (opts.amends !== undefined && !entries.some((e) => e.seq === opts.amends)) throw new Error(`amends: no entry ${opts.amends}`);
  const base: Omit<VaultEntry, 'hash'> = { seq: entries.length + 1, ts: (opts.now ?? new Date()).toISOString(), type, subject, data, ...(opts.amends !== undefined ? { amends: opts.amends } : {}), prev: entries.at(-1)?.hash ?? GENESIS };
  const entry: VaultEntry = { ...base, hash: hashOf(base) };
  appendFileSync(join(v.dir, LOG), `${JSON.stringify(entry)}\n`, { mode: 0o600 });
  return entry;
}

export type ChainProblem = 'bad_json' | 'seq_gap' | 'hash_mismatch' | 'chain_broken' | 'anchor_mismatch' | 'anchor_not_found' | 'bad_amends';
export function verifyVault(v: Vault, opts: { anchor?: { seq: number; hash: string } } = {}): { ok: boolean; entries: number; problems: { type: ChainProblem; seq?: number }[] } {
  const problems: { type: ChainProblem; seq?: number }[] = [];
  const f = join(v.dir, LOG);
  const lines = existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : [];
  let prev = GENESIS; const seen = new Set<number>(); const entries: VaultEntry[] = [];
  lines.forEach((l, i) => {
    let e: VaultEntry;
    try { e = JSON.parse(l) as VaultEntry; } catch { problems.push({ type: 'bad_json', seq: i + 1 }); return; }
    entries.push(e);
    if (e.seq !== i + 1) problems.push({ type: 'seq_gap', seq: e.seq });
    const { hash, ...rest } = e;
    if (hashOf(rest) !== hash) problems.push({ type: 'hash_mismatch', seq: e.seq });
    if (e.prev !== prev) problems.push({ type: 'chain_broken', seq: e.seq });
    if (e.amends !== undefined && !seen.has(e.amends)) problems.push({ type: 'bad_amends', seq: e.seq });
    seen.add(e.seq); prev = hash;
  });
  if (opts.anchor) {
    const at = entries.find((e) => e.seq === opts.anchor!.seq);
    if (!at) problems.push({ type: 'anchor_not_found', seq: opts.anchor.seq });
    else if (at.hash !== opts.anchor.hash) problems.push({ type: 'anchor_mismatch', seq: opts.anchor.seq });
  }
  return { ok: problems.length === 0, entries: lines.length, problems };
}

/** Signs the current head with the release key so the owner can anchor the log outside the vault. Ed25519, standard crypto. */
export function sealHead(v: Vault, privateKeyPem: string): { seq: number; hash: string; ts: string; keyId?: string; signature: string } {
  const entries = readEntries(v); const last = entries.at(-1);
  if (!last) throw new Error('empty vault');
  const body = { seq: last.seq, hash: last.hash, ts: new Date().toISOString() };
  return { ...body, signature: edSign(null, Buffer.from(canonicalize(body)), createPrivateKey(privateKeyPem)).toString('base64') };
}
export function verifySeal(seal: { seq: number; hash: string; ts: string; signature: string }, publicKeyPem: string): boolean {
  try { const { signature, ...body } = seal; return edVerify(null, Buffer.from(canonicalize(body)), createPublicKey(publicKeyPem), Buffer.from(signature, 'base64')); } catch { return false; }
}

// ---- domain operations -------------------------------------------------------------------------------------------------

export const ACCESS_ACTIONS = ['login', 'issue_distribution', 'download', 'verify_copy', 'revoke_distribution', 'export_report', 'view_vault'] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];
/** Authorised-operation audit: who (an account label) did what to which distribution, when, with what result. Nothing about devices. */
export function logAccess(v: Vault, e: { actor: string; action: AccessAction; distId?: string; result: 'ok' | 'denied' | 'failed'; note?: string }, now?: Date): VaultEntry {
  if (!ACCESS_ACTIONS.includes(e.action)) throw new Error(`unknown access action: ${e.action}`);
  return append(v, 'access', `${e.actor}:${e.action}`, { actor: e.actor, action: e.action, distId: e.distId ?? null, result: e.result, note: e.note ?? null }, { now });
}

export function recordRelease(v: Vault, r: { projectId: string; buildId: string; version: string; commit: string; manifestSha256: string; fingerprintSha256?: string; signed: boolean; keyId?: string }): VaultEntry {
  return append(v, 'release', `${r.projectId}@${r.version}`, { ...r });
}

/** Issues a distribution id for a beneficiary LABEL (never contact data) and records it. The caller marks the copy with the same id. */
export function issueDistribution(v: Vault, d: { beneficiary: string; buildId: string; purpose: string; actor: string }, now?: Date): RegistryEntry {
  const distId = newDistributionId();
  append(v, 'distribution', distId, { distId, beneficiary: d.beneficiary, buildId: d.buildId, purpose: d.purpose, status: 'active' }, { now });
  logAccess(v, { actor: d.actor, action: 'issue_distribution', distId, result: 'ok' }, now);
  return { distId, beneficiary: d.beneficiary, issuedAt: (now ?? new Date()).toISOString(), buildId: d.buildId };
}
export function revokeDistribution(v: Vault, distId: string, actor: string, reason: string): VaultEntry {
  const at = readEntries(v).find((e) => e.type === 'distribution' && e.data.distId === distId);
  if (!at) throw new Error('unknown distribution');
  logAccess(v, { actor, action: 'revoke_distribution', distId, result: 'ok', note: reason });
  return append(v, 'amendment', distId, { distId, status: 'revoked', reason }, { amends: at.seq });
}
/** The registry used by `traceDirectory`, derived from the vault (the single source of truth). */
export function registryFromVault(v: Vault): RegistryEntry[] {
  return readEntries(v).filter((e) => e.type === 'distribution').map((e) => ({ distId: String(e.data.distId), beneficiary: String(e.data.beneficiary), issuedAt: e.ts, buildId: String(e.data.buildId) }));
}
export const distributionStatus = (v: Vault, distId: string): 'active' | 'revoked' | 'unknown' => {
  const es = readEntries(v); const d = es.find((e) => e.type === 'distribution' && e.data.distId === distId); if (!d) return 'unknown';
  return es.some((e) => e.type === 'amendment' && e.data.distId === distId && e.data.status === 'revoked') ? 'revoked' : 'active';
};

// ---- incidents: a human decides, the tool only records ----------------------------------------------------------------------

export type IncidentStatus = 'open' | 'under_review' | 'confirmed' | 'dismissed';
const NEXT: Record<IncidentStatus, IncidentStatus[]> = { open: ['under_review', 'dismissed'], under_review: ['confirmed', 'dismissed'], confirmed: [], dismissed: [] };
export function openIncident(v: Vault, i: { title: string; source: string; reportSha256?: string; summary: string; actor: string }): VaultEntry {
  return append(v, 'incident', i.title, { status: 'open', source: i.source, reportSha256: i.reportSha256 ?? null, summary: i.summary, openedBy: i.actor });
}
export function incidentStatus(v: Vault, incidentSeq: number): IncidentStatus {
  const es = readEntries(v); const base = es.find((e) => e.seq === incidentSeq && e.type === 'incident'); if (!base) throw new Error('unknown incident');
  return es.filter((e) => e.type === 'review' && e.amends === incidentSeq).reduce<IncidentStatus>((_s, e) => e.data.to as IncidentStatus, 'open');
}
/** Moves an incident forward. Every step needs a named human reviewer and a written reason; `confirmed` needs a SECOND reviewer. */
export function reviewIncident(v: Vault, incidentSeq: number, r: { to: IncidentStatus; reviewer: string; reason: string }): VaultEntry {
  const from = incidentStatus(v, incidentSeq);
  if (!NEXT[from].includes(r.to)) throw new Error(`illegal transition ${from} → ${r.to}`);
  if (!r.reviewer.trim() || r.reason.trim().length < 10) throw new Error('a named reviewer and a written reason (≥10 chars) are required');
  const prior = readEntries(v).filter((e) => e.type === 'review' && e.amends === incidentSeq);
  const opener = String(readEntries(v).find((e) => e.seq === incidentSeq)?.data.openedBy);
  if (r.to === 'confirmed' && (r.reviewer === opener || prior.some((p) => p.data.reviewer === r.reviewer))) throw new Error('confirming needs a reviewer who neither opened nor already reviewed this incident');
  return append(v, 'review', `incident#${incidentSeq}`, { from, to: r.to, reviewer: r.reviewer, reason: r.reason }, { amends: incidentSeq });
}

export function exportReport(v: Vault, opts: { incidentSeq?: number } = {}): string {
  const chain = verifyVault(v); const es = readEntries(v);
  const sel = opts.incidentSeq ? es.filter((e) => e.seq === opts.incidentSeq || e.amends === opts.incidentSeq) : es;
  const lines = [`# تقرير مخزن الأدلة`, `سلامة السلسلة: **${chain.ok ? 'سليمة' : 'مكسورة'}** (${chain.entries} إدخالًا)${chain.ok ? '' : ' — ' + JSON.stringify(chain.problems)}`, `رأس السلسلة: \`${head(v)}\``, '',
    '> هذا التقرير سجل لوقائع وقرارات بشرية؛ لا يثبت هوية أحد، والتطابق ليس دليلًا قاطعًا.', ''];
  for (const e of sel) lines.push(`- #${e.seq} ${e.ts} [${e.type}] ${e.subject}${e.amends ? ` (يعدّل #${e.amends})` : ''} — hash ${e.hash.slice(0, 12)}`);
  return lines.join('\n');
}
export const writePrivate = (path: string, text: string): void => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text, { mode: 0o600 }); };
