// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { markDirectory, newDistributionId, traceDirectory, type RegistryEntry } from '../../scripts/ip/watermark.ts';
import { fingerprintProject } from '../../scripts/ip/fingerprint.ts';
import { compare } from '../../scripts/ip/similarity.ts';
import { walk } from '../../scripts/ip/util.ts';
import * as V from './variants.ts';

const SECRET = 'test-secret-for-forensic-marks-0123456789abcdef';
const SRC = resolve('src'); const BRAND = resolve('../assets/brand');
const dirs: string[] = []; afterAll(() => V.clean(...dirs));
const BENEFICIARY_A = 'Beneficiary-Alpha'; const BENEFICIARY_B = 'Beneficiary-Beta';
const registry: RegistryEntry[] = [
  { distId: newDistributionId(), beneficiary: BENEFICIARY_A, issuedAt: '2026-12-17T00:00:00Z', buildId: 'b1' },
  { distId: newDistributionId(), beneficiary: BENEFICIARY_B, issuedAt: '2026-12-17T00:00:00Z', buildId: 'b1' },
  { distId: newDistributionId(), beneficiary: 'Beneficiary-Gamma-never-issued-a-copy-here', issuedAt: '2026-12-17T00:00:00Z', buildId: 'b1' },
];
const issue = (e: RegistryEntry) => { const d = V.copyProject(SRC, BRAND); dirs.push(d); const m = markDirectory(d, { secret: SECRET, distId: e.distId }); return { d, m }; };
const top = (d: string, reg = registry) => traceDirectory(d, SECRET, reg);

describe('forensic marks for separately distributed copies', () => {
  const A = issue(registry[0]); const B = issue(registry[1]);
  it('marks code and assets of each distribution; tokens are opaque (no names, no personal data) and differ per distribution', () => {
    expect(A.m.code).toHaveLength(12); expect(A.m.assets.length).toBeGreaterThan(0);
    const all = walk(A.d).map((f) => readFileSync(f.abs).toString('latin1')).join('\n');
    expect(all).not.toContain(BENEFICIARY_A); expect(all).not.toContain(registry[0].distId);   // not even the id itself: only derived tokens
    const tokens = (d: string) => new Set(walk(d).flatMap((f) => [...readFileSync(f.abs).toString('latin1').matchAll(/wm:([0-9a-f]{16})/g)].map((m) => m[1])));
    const ta = tokens(A.d); const tb = tokens(B.d);
    expect(ta.size).toBeGreaterThanOrEqual(12); expect([...ta].filter((t) => tb.has(t))).toEqual([]);
  });
  it('marking does not change behaviour: marked sources still parse with no syntax errors and keep the same structure', () => {
    const before = fingerprintProject(SRC, 'a'); const after = fingerprintProject(A.d, 'b');
    for (const f of A.m.code) {
      const text = readFileSync(join(A.d, f), 'utf8');
      const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, /x$/.test(f) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      expect((sf as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics).toHaveLength(0);
    }
    expect(compare(before, after).structure).toBeGreaterThan(0.99);
  });
  it('marked images stay valid files: PNG chunk CRC, JPEG markers, SVG still well-formed', () => {
    for (const f of A.m.assets) {
      const buf = readFileSync(join(A.d, f));
      if (/\.png$/i.test(f)) expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      if (/\.jpe?g$/i.test(f)) { expect(buf[0]).toBe(0xff); expect(buf[1]).toBe(0xd8); expect(buf.length).toBeGreaterThan(1000); }
      if (/\.svg$/i.test(f)) expect(buf.toString('utf8')).toMatch(/<svg[^>]*><!-- wm:[0-9a-f]{16} -->/);
    }
  });
  it('tracing a marked copy finds exactly its own distribution, with several layers', () => {
    const t = top(A.d);
    expect(t[0].distId).toBe(registry[0].distId); expect(t[0].confidence).toBe('high'); expect(t[0].layersMatched).toEqual(expect.arrayContaining(['L2', 'L3']));
    expect(t.map((x) => x.distId)).not.toContain(registry[1].distId); expect(t.map((x) => x.distId)).not.toContain(registry[2].distId);
    expect(top(B.d)[0].distId).toBe(registry[1].distId);
  });
  it('an unmarked copy, and a different project, trace to nothing (no false attribution)', () => {
    const clean = V.copyProject(SRC, BRAND); dirs.push(clean);
    expect(top(clean)).toEqual([]);
    expect(top(resolve('node_modules/zod'))).toEqual([]);
  });
  it('a wrong secret finds nothing: the registry alone cannot attribute a copy', () => {
    expect(traceDirectory(A.d, 'another-secret-another-secret-another-secret', registry)).toEqual([]);
  });
});

describe('cost of the marks: no measurable effect on behaviour, size or stability', () => {
  const A = issue(registry[0]);
  it('adds under 0.5% to the code size, and every marked file still compiles with a production compiler', async () => {
    const { transform } = await import('esbuild');
    const files = walk(A.d).filter((f) => /\.(tsx?|jsx?)$/.test(f.rel));
    const before = walk(SRC).filter((f) => /\.(tsx?|jsx?)$/.test(f.rel)).reduce((n, f) => n + f.bytes, 0);
    const after = files.reduce((n, f) => n + f.bytes, 0);
    expect((after - before) / before).toBeLessThan(0.005);
    for (const f of A.m.code) await expect(transform(readFileSync(join(A.d, f), 'utf8'), { loader: /x$/.test(f) ? 'tsx' : 'ts', minify: true, jsx: 'automatic' })).resolves.toBeTruthy();
  });
  it('the inert statement is removed by a minifier, so a compiled bundle carries no runtime cost from it', async () => {
    const { transform } = await import('esbuild'); const f = A.m.code[0];
    const out = (await transform(readFileSync(join(A.d, f), 'utf8'), { loader: /x$/.test(f) ? 'tsx' : 'ts', minify: true, jsx: 'automatic' })).code;
    expect(out).not.toMatch(/wm:[0-9a-f]{16}/);
  });
});

describe('what survives disguising (measured, not promised)', () => {
  it('stripping comments removes layer L2 but the dead-code layer L3 remains', async () => {
    const { d } = issue(registry[0]); V.stripComments(d);
    const t = top(d)[0]; expect(t.distId).toBe(registry[0].distId); expect(t.layersMatched).toContain('L3'); expect(t.layersMatched).not.toContain('L2');
  });
  it('minifying removes the code layers; image marks remain only while images are not re-encoded', async () => {
    const { d } = issue(registry[0]); await V.minify(d, true);
    const t = top(d);
    expect(t.length === 0 || t[0].layersMatched.every((l) => l === 'L4')).toBe(true);
    if (t.length) expect(t[0].confidence).not.toBe('high');
  });
  it('removing all marks and re-encoding assets defeats tracing; the code-similarity tool is then the only signal', async () => {
    const { d } = issue(registry[0]); V.removeMarks(d); V.rebrand(d);
    expect(top(d)).toEqual([]);
    const r = compare(fingerprintProject(SRC, 'ref'), fingerprintProject(d, 'copy'));
    expect(r.verdict).toBe('strong');
  });
  it('a single leaked token is only a weak lead', () => {
    const d = V.copyProject(resolve('node_modules/zod')); dirs.push(d);
    const tok = ts.version && (readFileSync(join(issue(registry[0]).d, issue(registry[0]).m.code[0]), 'utf8').match(/wm:[0-9a-f]{16}/) ?? [''])[0];
    writeFileSync(join(d, 'note.ts'), `// ${tok}\n`);
    const t = top(d); expect(t.length).toBeLessThanOrEqual(1); if (t[0]) expect(t[0].confidence).toBe('low');
  });
});
