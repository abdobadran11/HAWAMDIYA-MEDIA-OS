/**
 * SYNTHETIC demonstration of the evidence-vault hash chain, for the Preview's developer centre.
 * It uses invented entries only. The real vault lives OUTSIDE the browser and outside the public repository
 * (scripts/ip/vault.ts, a private directory); nothing here reads, stores or sends real evidence.
 * The entry layout and hashing are identical to the real vault so the demonstration is faithful (a test checks parity).
 */
export type DemoType = 'release' | 'distribution' | 'access' | 'incident' | 'review' | 'amendment' | 'candidate';
export interface DemoEntry { seq: number; ts: string; type: DemoType; subject: string; data: Record<string, unknown>; amends?: number; prev: string; hash: string }
export const GENESIS = '0'.repeat(64);

export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalize(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const entryHash = (e: Omit<DemoEntry, 'hash'>): Promise<string> => sha256Hex(canonicalize(e));

const SEED: { type: DemoType; subject: string; data: Record<string, unknown>; amends?: number }[] = [
  { type: 'release', subject: 'demo-project@2.1.0', data: { buildId: 'demo-b1', signed: false, note: 'synthetic' } },
  { type: 'distribution', subject: 'dist_demo_0001', data: { distId: 'dist_demo_0001', beneficiary: 'جهة-تجريبية-أ', purpose: 'نسخة مراجعة', status: 'active' } },
  { type: 'access', subject: 'owner-demo:issue_distribution', data: { actor: 'owner-demo', action: 'issue_distribution', result: 'ok' } },
  { type: 'candidate', subject: 'example/public-repo', data: { status: 'needs_review', advisory: { verdict: 'weak' }, note: 'التشابه ليس إثباتًا' } },
  { type: 'incident', subject: 'اشتباه تجريبي', data: { status: 'open', summary: 'بيانات صناعية' } },
  { type: 'review', subject: 'incident#5', data: { from: 'open', to: 'dismissed', reviewer: 'reviewer-demo', reason: 'مكتبة عامة شائعة' }, amends: 5 },
];

export async function buildDemoVault(): Promise<DemoEntry[]> {
  const out: DemoEntry[] = []; let prev = GENESIS;
  for (const [i, s] of SEED.entries()) {
    const base: Omit<DemoEntry, 'hash'> = { seq: i + 1, ts: `2026-12-${String(10 + i).padStart(2, '0')}T09:00:00.000Z`, type: s.type, subject: s.subject, data: s.data, ...(s.amends ? { amends: s.amends } : {}), prev };
    const hash = await entryHash(base); out.push({ ...base, hash }); prev = hash;
  }
  return out;
}

export interface ChainProblem { seq: number; type: 'hash_mismatch' | 'chain_broken' | 'seq_gap' }
export async function verifyChain(entries: DemoEntry[]): Promise<{ ok: boolean; problems: ChainProblem[] }> {
  const problems: ChainProblem[] = []; let prev = GENESIS;
  for (const [i, e] of entries.entries()) {
    const { hash, ...rest } = e;
    if (e.seq !== i + 1) problems.push({ seq: e.seq, type: 'seq_gap' });
    if ((await entryHash(rest)) !== hash) problems.push({ seq: e.seq, type: 'hash_mismatch' });
    if (e.prev !== prev) problems.push({ seq: e.seq, type: 'chain_broken' });
    prev = hash;
  }
  return { ok: problems.length === 0, problems };
}
/** What "someone edited an old record" looks like: returns a copy with one entry's text changed (the stored hash is left as it was). */
export const tamper = (entries: DemoEntry[], seq: number): DemoEntry[] => entries.map((e) => (e.seq === seq ? { ...e, subject: `${e.subject} (معدَّل)` } : e));
