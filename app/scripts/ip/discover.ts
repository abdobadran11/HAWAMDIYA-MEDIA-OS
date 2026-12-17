import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprintProject, type ProjectFp } from './fingerprint.ts';
import { compare, type Report, type Background } from './similarity.ts';
import { append, type Vault } from './vault.ts';

/**
 * Public-copy discovery: a MANUAL or scheduled search of PUBLIC sources through their official, free APIs.
 *  - Reads public data only. It never logs in as anyone, never touches anyone's device or account, never runs a suspect copy.
 *  - Respects the API's published limits: paced requests, stops on a rate-limit answer instead of retrying in a loop.
 *  - A hit is a CANDIDATE for human review. The tool records "needs_review" with an advisory similarity verdict; it takes no action.
 *  - Probes (the distinctive strings to search for) are private configuration: they are never committed.
 */
export interface Probe { id: string; query: string; kind: 'code' | 'repo' }
export interface Hit { repo: string; url: string; path?: string; probe: string }
export interface SearchClient {
  search(probe: Probe): Promise<Hit[]>;
  /** Downloads a public repository archive into `dest` (extracted, no scripts run). */
  fetchArchive(repo: string, dest: string): Promise<void>;
}
export interface DiscoverOptions { ownRepos: string[]; allowOwners?: string[]; maxCandidates?: number }
export interface Candidate { repo: string; urls: string[]; probes: string[] }

export async function discover(client: SearchClient, probes: Probe[], o: DiscoverOptions): Promise<{ candidates: Candidate[]; errors: { probe: string; message: string }[] }> {
  const own = new Set(o.ownRepos.map((r) => r.toLowerCase())); const allow = new Set((o.allowOwners ?? []).map((x) => x.toLowerCase()));
  const byRepo = new Map<string, Candidate>(); const errors: { probe: string; message: string }[] = [];
  for (const p of probes) {
    try {
      for (const h of await client.search(p)) {
        const key = h.repo.toLowerCase();
        if (own.has(key) || allow.has(key.split('/')[0])) continue;
        const c = byRepo.get(key) ?? { repo: h.repo, urls: [], probes: [] };
        if (!c.urls.includes(h.url)) c.urls.push(h.url);
        if (!c.probes.includes(p.id)) c.probes.push(p.id);
        byRepo.set(key, c);
      }
    } catch (e) { errors.push({ probe: p.id, message: (e as Error).message }); if ((e as Error).name === 'RateLimited') break; }   // stop on a limit; do not hammer
  }
  const candidates = [...byRepo.values()].sort((a, b) => b.probes.length - a.probes.length).slice(0, o.maxCandidates ?? 20);
  return { candidates, errors };
}

export class RateLimited extends Error { override name = 'RateLimited'; }

/** Official GitHub REST client. Token (optional, read-only scope) from the environment. Free tier: search ≈10 requests/min authenticated. */
export function githubClient(opts: { token?: string; minIntervalMs?: number; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; maxArchiveBytes?: number } = {}): SearchClient {
  const f = opts.fetchImpl ?? fetch; const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const gap = opts.minIntervalMs ?? 7000; let last = 0;
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'User-Agent': 'ip-discovery', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) };
  const pace = async () => { const wait = last + gap - Date.now(); if (wait > 0) await sleep(wait); last = Date.now(); };
  const guard = (r: Response) => { if (r.status === 403 || r.status === 429) throw new RateLimited(`GitHub answered ${r.status} (limit or access); stopping, retry later`); if (!r.ok) throw new Error(`GitHub answered ${r.status}`); };
  return {
    async search(p) {
      await pace();
      const url = p.kind === 'code' ? `https://api.github.com/search/code?q=${encodeURIComponent(p.query)}&per_page=30` : `https://api.github.com/search/repositories?q=${encodeURIComponent(p.query)}&per_page=30`;
      const r = await f(url, { headers }); guard(r);
      const j = (await r.json()) as { items?: { html_url: string; path?: string; full_name?: string; repository?: { full_name: string } }[] };
      return (j.items ?? []).map((i) => ({ repo: i.repository?.full_name ?? i.full_name ?? '', url: i.html_url, path: i.path, probe: p.id })).filter((h) => h.repo);
    },
    async fetchArchive(repo, dest) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('invalid repository name');
      await pace();
      const r = await f(`https://api.github.com/repos/${repo}/tarball`, { headers, redirect: 'follow' }); guard(r);
      const max = opts.maxArchiveBytes ?? 60_000_000;
      const len = Number(r.headers.get('content-length') ?? 0); if (len > max) throw new Error('archive too large');
      const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > max) throw new Error('archive too large');
      const tmp = mkdtempSync(join(tmpdir(), 'ipd-')); const file = join(tmp, 'a.tar.gz'); writeFileSync(file, buf);
      try { extractTarGz(file, dest); } finally { rmSync(tmp, { recursive: true, force: true }); }
    },
  };
}

/** Extracts into `dest` only: members with absolute or `..` paths are dropped by tar; symlinks are never followed later (the scanner ignores them). */
export function extractTarGz(file: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  execFileSync('tar', ['-xzf', file, '-C', dest, '--strip-components=1', '--no-same-owner', '--no-same-permissions', '--no-overwrite-dir'], { stdio: ['ignore', 'ignore', 'ignore'] });
}

export interface Assessment { repo: string; report: Report | null; error?: string }
/** Downloads (via the injected client), fingerprints and compares one candidate. The fetched files are only read as text, then deleted. */
export async function assess(client: SearchClient, c: Candidate, ref: ProjectFp, bg?: Background): Promise<Assessment> {
  const dir = mkdtempSync(join(tmpdir(), 'ipc-'));
  try {
    await client.fetchArchive(c.repo, dir);
    if (!statSync(dir).isDirectory()) throw new Error('empty archive');
    return { repo: c.repo, report: compare(ref, fingerprintProject(dir, c.repo), bg) };
  } catch (e) { return { repo: c.repo, report: null, error: (e as Error).message }; }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Full pass: search → assess → record every candidate in the vault as `needs_review`. Returns what was recorded. */
export async function monitor(client: SearchClient, probes: Probe[], ref: ProjectFp, v: Vault, o: DiscoverOptions & { bg?: Background; actor: string }): Promise<{ recorded: number; errors: { probe: string; message: string }[] }> {
  const { candidates, errors } = await discover(client, probes, o);
  for (const c of candidates) {
    const a = await assess(client, c, ref, o.bg);
    append(v, 'candidate', c.repo, {
      status: 'needs_review', urls: c.urls.slice(0, 5), probes: c.probes, runBy: o.actor,
      advisory: a.report ? { verdict: a.report.verdict, confidence: a.report.confidence, score: Number(a.report.score.toFixed(3)), exact: a.report.exact, structure: Number(a.report.structure.toFixed(3)) } : null,
      error: a.error ?? null, note: 'Advisory only: similarity is not proof of copying or of anyone\'s identity. A human must review before any action.',
    });
  }
  return { recorded: candidates.length, errors };
}
