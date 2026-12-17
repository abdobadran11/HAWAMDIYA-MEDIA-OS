// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fingerprintCode, fingerprintProject, normalizeSvg, type ProjectFp } from '../../scripts/ip/fingerprint.ts';
import { addToBackground, compare, emptyBackground, renderReport, type Background, type Verdict } from '../../scripts/ip/similarity.ts';
import * as V from './variants.ts';

/**
 * Real measurements on isolated synthetic copies of THIS project (src + brand assets) and on unrelated public packages.
 * The expectations are the measured behaviour, not a promise: heavy semantic rewrites are NOT detected (see the last cases).
 */
const SRC = resolve('src'); const BRAND = resolve('../assets/brand'); const NM = resolve('node_modules');
const RANK: Record<Verdict, number> = { none: 0, weak: 1, probable: 2, strong: 3 };
let ref: ProjectFp; let bg: Background; const cleanup: string[] = [];

beforeAll(() => {
  const base = V.copyProject(SRC, BRAND); cleanup.push(base);
  ref = fingerprintProject(base, 'reference');
  // background = public code the app legitimately resembles (router, calendar grid); negatives below are DIFFERENT packages
  bg = addToBackground(addToBackground(emptyBackground(), fingerprintProject(join(NM, 'react-router/dist'), 'react-router')), fingerprintProject(join(NM, '@fullcalendar/daygrid'), 'fullcalendar-daygrid'));
}, 120_000);
afterAll(() => V.clean(...cleanup));

async function variant(name: string, mut: (dir: string) => void | Promise<void>) {
  const d = V.copyProject(SRC, BRAND); cleanup.push(d); await mut(d);
  return compare(ref, fingerprintProject(d, name), bg);
}

describe('layers: what each fingerprint can and cannot see', () => {
  it('an identical copy matches on every layer', () => {
    const r = compare(ref, ref, bg);
    expect([r.exact, r.normalized, r.structure, r.components, r.assets]).toEqual([1, 1, 1, 1, 1]);
    expect(r.verdict).toBe('strong'); expect(r.evidence.length).toBeGreaterThan(0);
  });
  it('exact hashing is defeated by any byte change, normalized hashing by renaming, structure survives both', () => {
    const a = 'export function total(items: number[]) {\n  // sum\n  let s = 0;\n  for (const i of items) s += i;\n  return s;\n}\n';
    const b = 'export function total(items:number[]){let s=0;for(const i of items)s+=i;return s;}';             // reformatted, comments gone
    const c = 'export function sum(xs: number[]) { let acc = 0; for (const x of xs) acc += x; return acc; }';     // renamed
    const [fa, fb, fc] = [a, b, c].map((t) => fingerprintCode('x.ts', new TextEncoder().encode(t)));
    expect(fa.exact).not.toBe(fb.exact); expect(fa.normalized).toBe(fb.normalized);
    expect(fa.normalized).not.toBe(fc.normalized);
    expect(fa.nodes).toBe(fc.nodes);
  });
  it('SVG normalisation ignores comments, metadata and whitespace but not shapes', () => {
    const base = '<svg xmlns="x"><circle r="5"/></svg>';
    expect(normalizeSvg(`<svg xmlns="x">\n  <!-- wm:abcdef0123456789 -->\n  <metadata>m</metadata>\n  <circle r="5"/>\n</svg>`)).toBe(normalizeSvg(base));
    expect(normalizeSvg('<svg xmlns="x"><circle r="6"/></svg>')).not.toBe(normalizeSvg(base));
  });
});

describe('detection after disguising a copy (isolated synthetic copies of this project)', () => {
  const strongCases: [string, (d: string) => void | Promise<void>][] = [
    ['project renamed', V.renameProject], ['logo and colours changed', V.rebrand], ['comments deleted and code reprinted', V.stripComments],
    ['all identifiers renamed, files renamed/moved', V.renameIdentifiers], ['files reordered and flattened', V.reorderFiles],
    ['components restructured (function→arrow, ?? rewritten)', V.restructure], ['simulated AI-style rewrite (rename + restructure)', V.simulatedRewrite],
    ['syntax-minified (JSX kept)', (d) => V.minify(d, false)],
    ['a quarter of the files replaced with unrelated code', (d) => V.replaceFraction(d, join(NM, 'zod'), 4)],
  ];
  for (const [name, mut] of strongCases) {
    it(`${name} → strong`, async () => { const r = await variant(name, mut); expect(r.verdict, JSON.stringify(r)).toBe('strong'); expect(r.score).toBeGreaterThanOrEqual(0.6); });
  }
  it('half of the files replaced → at least probable (which files are replaced depends on file order, so this case is size-sensitive: 0.62 when first measured, 0.48 after the reference grew by two files)', async () => {
    const r = await variant('half replaced', (d) => V.replaceFraction(d, join(NM, 'zod'), 2));
    expect(RANK[r.verdict]).toBeGreaterThanOrEqual(RANK.probable); expect(r.exact).toBeGreaterThan(0.3);
  });
  it('fully minified AND compiled (JSX→calls, types erased, names mangled) → still at least probable, but exact/normalized layers see nothing', async () => {
    const r = await variant('compiled', (d) => V.minify(d, true));
    expect(RANK[r.verdict]).toBeGreaterThanOrEqual(RANK.probable); expect(r.exact).toBe(0); expect(r.normalized).toBe(0);
  });
  it('rebranding changes asset fingerprints but not the code verdict', async () => {
    const r = await variant('rebrand', V.rebrand);
    expect(r.assets).toBe(0); expect(r.structure).toBeGreaterThan(0.95);
  });
  it('a 30% slice merged into an unrelated project is found, with the matching files named', async () => {
    const host = V.copyProject(join(NM, 'zod')); cleanup.push(host); V.mergeInto(host, resolve('src'), 0.3);
    const r = compare(ref, fingerprintProject(host, 'merged'), bg);
    expect(RANK[r.verdict]).toBeGreaterThanOrEqual(RANK.weak); expect(r.exact).toBeGreaterThan(0.1);
    expect(r.evidence.some((e) => e.kind === 'exact' && /vendor-copy/.test(e.matchedIn ?? ''))).toBe(true);
  });
  it('LIMIT: a full rewrite that shares no code is not detected (this tool does not prove idea or behaviour copying)', async () => {
    const r = await variant('full-rewrite', (d) => V.replaceFraction(d, join(NM, 'zod'), 1));
    expect(r.verdict).toBe('none');
  });
});

describe('false positives: unrelated projects', () => {
  for (const pkg of ['zod', '@testing-library/dom', '@fullcalendar/core', 'react-router-dom']) {
    it(`${pkg} is not reported as a copy`, () => {
      const r = compare(ref, fingerprintProject(join(NM, pkg), pkg), bg);
      expect(r.verdict, JSON.stringify(r)).toBe('none'); expect(r.exact).toBe(0); expect(r.components).toBeLessThan(0.05);
      const raw = compare(ref, fingerprintProject(join(NM, pkg), pkg));            // without any background
      expect(RANK[raw.verdict]).toBeLessThanOrEqual(RANK.weak);
    });
  }
  it('similarity to public libraries is not evidence: the project compared with a library it uses reports no copying', () => {
    const lib = fingerprintProject(join(NM, 'react-router/dist'), 'react-router');
    expect(compare(ref, lib, bg).verdict).toBe('none');
  });
});

describe('safety of the scanner', () => {
  it('never executes the inspected code and survives hostile or broken input', () => {
    const d = mkdtempSync(join(tmpdir(), 'hmos-ip-evil-')); cleanup.push(d);
    const marker = join(d, 'EXECUTED');
    writeFileSync(join(d, 'evil.ts'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'x'); process.exit(1);`);
    writeFileSync(join(d, 'evil.js'), `require('fs').writeFileSync(${JSON.stringify(marker)}, 'x');`);
    writeFileSync(join(d, 'broken.ts'), 'function ((( {{{ <<< ');
    writeFileSync(join(d, 'binary.ts'), Buffer.from([0, 255, 254, 1, 2, 3, 0, 0]));
    mkdirSync(join(d, 'node_modules/x'), { recursive: true }); writeFileSync(join(d, 'node_modules/x/ignored.js'), 'x');
    const fp = fingerprintProject(d, 'evil');
    expect(existsSync(marker)).toBe(false);
    expect(fp.files.map((f) => f.path)).not.toContain('node_modules/x/ignored.js');
    expect(() => compare(ref, fp, bg)).not.toThrow();
  });
  it('the report states its limits and never claims identity', async () => {
    const md = renderReport(await variant('x', V.stripComments));
    expect(md).toMatch(/ليس إثباتًا/); expect(md).toMatch(/مراجعة بشرية/);
  });
});
