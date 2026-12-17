// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { RateLimited, assess, discover, extractTarGz, githubClient, monitor, type Hit, type Probe, type SearchClient } from '../../scripts/ip/discover.ts';
import { fingerprintProject } from '../../scripts/ip/fingerprint.ts';
import { openVault, readEntries, verifyVault } from '../../scripts/ip/vault.ts';
import * as V from './variants.ts';

const dirs: string[] = []; afterAll(() => V.clean(...dirs));
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'hmos-disc-')); dirs.push(d); return d; };
const REF = fingerprintProject(resolve('src'), 'hmos');
const probes: Probe[] = [{ id: 'p1', query: 'distinctive-string-1', kind: 'code' }, { id: 'p2', query: 'distinctive-string-2', kind: 'repo' }];

/** Offline fake of a public search service and of the repositories it would serve. */
function fake(opts: { hits: Record<string, Hit[]>; archives?: Record<string, string>; throwOn?: string }): SearchClient & { searches: string[]; downloads: string[] } {
  const searches: string[] = []; const downloads: string[] = [];
  return {
    searches, downloads,
    async search(p) { searches.push(p.id); if (opts.throwOn === p.id) throw new RateLimited('limit'); return opts.hits[p.id] ?? []; },
    async fetchArchive(repo, dest) { downloads.push(repo); const src = opts.archives?.[repo]; if (!src) throw new Error('not found'); cpSync(src, dest, { recursive: true }); },
  };
}
const hit = (repo: string, probe: string): Hit => ({ repo, url: `https://github.com/${repo}`, probe });

describe('discover: candidates from public search', () => {
  it('merges hits per repository, ranks by how many probes matched, and skips our own repositories and allow-listed owners', async () => {
    const c = fake({ hits: { p1: [hit('x/copy', 'p1'), hit('abdobadran11/HAWAMDIYA-MEDIA-OS', 'p1'), hit('friend/fork', 'p1')], p2: [hit('x/copy', 'p2'), hit('y/other', 'p2')] } });
    const r = await discover(c, probes, { ownRepos: ['abdobadran11/hawamdiya-media-os'], allowOwners: ['friend'] });
    expect(r.candidates.map((x) => x.repo)).toEqual(['x/copy', 'y/other']); expect(r.candidates[0].probes).toEqual(['p1', 'p2']);
  });
  it('stops at the first rate-limit answer instead of hammering the service, and reports it', async () => {
    const c = fake({ hits: { p2: [hit('y/other', 'p2')] }, throwOn: 'p1' });
    const r = await discover(c, probes, { ownRepos: [] });
    expect(c.searches).toEqual(['p1']); expect(r.errors).toEqual([{ probe: 'p1', message: 'limit' }]);
  });
  it('a failing probe does not hide results from the others', async () => {
    const c: SearchClient = { async search(p) { if (p.id === 'p1') throw new Error('boom'); return [hit('y/other', 'p2')]; }, async fetchArchive() { /* unused */ } };
    const r = await discover(c, probes, { ownRepos: [] }); expect(r.candidates).toHaveLength(1); expect(r.errors[0].probe).toBe('p1');
  });
});

describe('official GitHub client: pacing, limits, safety', () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  it('paces calls, sends a read-only bearer token only when given, and maps results', async () => {
    const waits: number[] = []; const seen: { url: string; auth?: string }[] = []; let now = 0; const realNow = Date.now; Date.now = () => now;
    try {
      const f = (async (url: string, init: RequestInit) => { seen.push({ url, auth: (init.headers as Record<string, string>).Authorization }); return json({ items: [{ html_url: 'https://github.com/a/b/x.ts', path: 'x.ts', repository: { full_name: 'a/b' } }] }); }) as unknown as typeof fetch;
      const c = githubClient({ token: 'TESTTOKEN', fetchImpl: f, minIntervalMs: 7000, sleep: async (ms) => { waits.push(ms); now += ms; } });
      expect(await c.search(probes[0])).toEqual([{ repo: 'a/b', url: 'https://github.com/a/b/x.ts', path: 'x.ts', probe: 'p1' }]); await c.search(probes[1]);
      expect(waits.length).toBeGreaterThanOrEqual(1); expect(waits.at(-1)).toBeGreaterThan(6000);
      expect(seen[0].url).toContain('search/code'); expect(seen[1].url).toContain('search/repositories'); expect(seen[0].auth).toBe('Bearer TESTTOKEN');
      const anon = githubClient({ fetchImpl: (async (_u: string, init: RequestInit) => { seen.push({ url: _u, auth: (init.headers as Record<string, string>).Authorization }); return json({ items: [] }); }) as unknown as typeof fetch, sleep: async () => undefined });
      await anon.search(probes[0]); expect(seen.at(-1)!.auth).toBeUndefined();
    } finally { Date.now = realNow; }
  });
  it('turns 403/429 into RateLimited and other failures into plain errors', async () => {
    const mk = (status: number) => githubClient({ fetchImpl: (async () => json({}, status)) as unknown as typeof fetch, sleep: async () => undefined });
    await expect(mk(403).search(probes[0])).rejects.toBeInstanceOf(RateLimited); await expect(mk(429).search(probes[0])).rejects.toBeInstanceOf(RateLimited); await expect(mk(500).search(probes[0])).rejects.not.toBeInstanceOf(RateLimited);
  });
  it('refuses odd repository names and oversized archives before extracting anything', async () => {
    const c = githubClient({ fetchImpl: (async () => new Response(Buffer.alloc(2000), { status: 200, headers: { 'content-length': '2000' } })) as unknown as typeof fetch, sleep: async () => undefined, maxArchiveBytes: 1000 });
    const dest = tmp(); await expect(c.fetchArchive('a/b;rm -rf', dest)).rejects.toThrow(/invalid repository/); await expect(c.fetchArchive('a/b', dest)).rejects.toThrow(/too large/);
  });
});

describe('archive extraction and assessment never execute or escape', () => {
  it('a hostile archive (path traversal, absolute path, symlink, install script) leaves nothing outside the target and runs nothing', () => {
    const work = tmp(); const marker = join(work, 'EXECUTED'); const outside = join(work, 'escape.txt');
    const py = `
import tarfile, io, sys
t = tarfile.open(sys.argv[1], 'w:gz')
def add(name, data, typ=None, link=None):
    i = tarfile.TarInfo(name); 
    if typ: i.type = typ; i.linkname = link
    else: i.size = len(data)
    t.addfile(i, None if typ else io.BytesIO(data))
add('repo-root/ok.ts', b'export const a = 1;')
add('repo-root/package.json', ('{"scripts":{"postinstall":"touch ' + sys.argv[2] + '"}}').encode())
add('../escape.txt', b'x')
add('/tmp/abs-escape-hmos.txt', b'x')
add('repo-root/link', b'', tarfile.SYMTYPE, '/etc/hostname')
t.close()`;
    const tgz = join(work, 'a.tar.gz'); execFileSync('python3', ['-I', '-c', py, tgz, marker]);
    const dest = join(work, 'dest'); try { extractTarGz(tgz, dest); } catch { /* tar may exit non-zero on dropped members; what matters is below */ }
    expect(existsSync(join(dest, 'ok.ts'))).toBe(true); expect(existsSync(outside)).toBe(false); expect(existsSync('/tmp/abs-escape-hmos.txt')).toBe(false); expect(existsSync(marker)).toBe(false);
    const fp = fingerprintProject(dest, 'x'); expect(fp.files.map((f) => f.path)).not.toContain('link');   // symlinks are ignored by the scanner
  });
  it('assess() compares a candidate with the reference and deletes the downloaded copy afterwards', async () => {
    const copy = V.copyProject(resolve('src'), resolve('../assets/brand')); dirs.push(copy); V.renameProject(copy); V.stripComments(copy);
    const c = fake({ hits: {}, archives: { 'x/copy': copy } }); const a = await assess(c, { repo: 'x/copy', urls: [], probes: [] }, REF);
    expect(a.report?.verdict).toBe('strong'); const bad = await assess(c, { repo: 'x/missing', urls: [], probes: [] }, REF); expect(bad.report).toBeNull(); expect(bad.error).toBe('not found');
  });
});

describe('monitor: everything found is recorded for human review, nothing else happens', () => {
  it('records a copy and an unrelated repo as needs_review with advisory verdicts, and the vault stays intact', async () => {
    const copy = V.copyProject(resolve('src'), resolve('../assets/brand')); dirs.push(copy); V.renameIdentifiers(copy);
    const unrelated = V.copyProject(resolve('node_modules/zod')); dirs.push(unrelated);
    const c = fake({ hits: { p1: [hit('x/copy', 'p1'), hit('y/zodlike', 'p1')] }, archives: { 'x/copy': copy, 'y/zodlike': unrelated } });
    const v = openVault(tmp());
    const r = await monitor(c, probes, REF, v, { ownRepos: [], actor: 'scheduler' });
    expect(r.recorded).toBe(2);
    const es = readEntries(v).filter((e) => e.type === 'candidate'); const by = Object.fromEntries(es.map((e) => [e.subject, e.data]));
    expect(by['x/copy']).toMatchObject({ status: 'needs_review', advisory: { verdict: 'strong' } });
    expect((by['y/zodlike'].advisory as { verdict: string }).verdict).not.toBe('strong');
    expect(String(by['x/copy'].note)).toMatch(/not proof/); expect(es.every((e) => e.data.status === 'needs_review')).toBe(true);
    expect(readEntries(v).some((e) => e.type === 'incident')).toBe(false);                    // no incident, no action: a person decides
    expect(verifyVault(v).ok).toBe(true);
  });
});
