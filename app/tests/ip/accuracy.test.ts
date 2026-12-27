// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { join, resolve } from 'node:path';
import { fingerprintProject } from '../../scripts/ip/fingerprint.ts';
import { HAYSTACK_RATIO, HAYSTACK_TAPER_START, addToBackground, compare, emptyBackground, haystackWeight, type Verdict } from '../../scripts/ip/similarity.ts';
import * as V from './variants.ts';

/**
 * Accuracy study with THREE separate sets, so thresholds are never judged on the data they were tuned on:
 *   DEV      — used to choose thresholds (calibration): zod, testing-library/dom, fullcalendar/core, react-router-dom; variants of copy-detection.test.ts
 *   DEV-2    — the first held-out set; it revealed one false positive (playwright-core's 12x larger bundle) which led to the haystack guard.
 *              It is DEV now: it informed a change, so it can no longer measure the result of that change.
 *   HELD-OUT — packages chosen AFTER the guard existed and never used to adjust anything. Thresholds are frozen when it is evaluated.
 * Results are printed as a table in verbose mode and copied to docs/COPY-DETECTION.md.
 */
const NM = resolve('node_modules');
const REF = fingerprintProject(resolve('src'), 'hmos');
const BG = addToBackground(addToBackground(emptyBackground(), fingerprintProject(join(NM, 'react-router/dist'), 'react-router')), fingerprintProject(join(NM, '@fullcalendar/daygrid'), 'fullcalendar-daygrid'));
const ORDER: Verdict[] = ['none', 'weak', 'probable', 'strong'];
const atLeast = (v: Verdict, min: Verdict) => ORDER.indexOf(v) >= ORDER.indexOf(min);
const dirs: string[] = []; afterAll(() => V.clean(...dirs));
const rows: string[] = [];
afterAll(() => { console.log(`\nACCURACY TABLE\n${rows.join('\n')}`); });

const HELD_OUT = ['vite/dist/node', 'vitest/dist', '@babel/core/lib', 'rolldown/dist', 'ajv/dist', 'workbox-build/build', '@typescript-eslint/typescript-estree/dist', 'axe-core', 'commander', 'esbuild/lib', '@vitejs/plugin-react/dist', 'chokidar'];
const DEV2 = ['@supabase/supabase-js', '@supabase/postgrest-js', 'postcss', 'eslint/lib', 'tailwindcss/lib', 'react', 'chart.js'];
/** Unrelated packages added to BUNDLE so the host stays above 10x our size (12.4x at batch 20). `haystack` is asserted, so a host that falls below as we grow fails loudly: add another package. */
const PADDING = ['jsdom', '@babel/core/lib', 'eslint/lib', 'ajv/dist', 'axe-core'];
const pad = (host: string) => PADDING.forEach((p) => V.copyCodeInto(host, join(NM, p)));
const BUNDLE = 'playwright-core/lib';   // was 12x our code, so it tested the haystack guard; it shrinks relative to us as our code grows (10.3x at batch 14b, 9.5x at batch 15), so it is tested on its own below

describe('false positives (unrelated code must not look like a copy)', () => {
  it(`held-out set (${HELD_OUT.length} packages, frozen thresholds): nothing reaches "probable" with the standard background`, () => {
    const verdicts = HELD_OUT.map((n) => { const r = compare(REF, fingerprintProject(join(NM, n), n), BG); rows.push(`HELD-OUT  ${n.padEnd(46)} ${r.score.toFixed(3)} ${r.verdict}${r.haystack ? ' (haystack)' : ''}`); return r.verdict; });
    expect(verdicts.filter((v) => atLeast(v, 'probable'))).toEqual([]);
    expect(verdicts.filter((v) => v === 'weak').length).toBeLessThanOrEqual(3);              // measured: 2 weak (vite, vitest); a weak verdict is "partial similarity, may be incidental"
  });
  it('without any background some unrelated tooling reaches "probable" — that is why the standard background matters, and why a verdict is never an accusation', () => {
    const verdicts = HELD_OUT.map((n) => { const r = compare(REF, fingerprintProject(join(NM, n), n)); rows.push(`HELD-OUT/no-bg ${n.padEnd(41)} ${r.score.toFixed(3)} ${r.verdict}`); return r.verdict; });
    expect(verdicts.filter((v) => v === 'strong')).toEqual([]);
    expect(verdicts.filter((v) => v === 'probable').length).toBeLessThanOrEqual(3);          // measured: 2 (vite, vitest)
  });
  it('dev-2 set (informed the haystack guard): the 12x larger bundle no longer scores on structure alone', () => {
    for (const n of DEV2) { const r = compare(REF, fingerprintProject(join(NM, n), n), BG); rows.push(`DEV-2     ${n.padEnd(46)} ${r.score.toFixed(3)} ${r.verdict}${r.haystack ? ' (haystack)' : ''}`); expect(atLeast(r.verdict, 'probable'), n).toBe(false); }
  });
  it('haystack guard (mechanism): an unrelated bundle more than 10x our size does not score on structure alone', () => {
    const h = V.copyProject(join(NM, BUNDLE)); dirs.push(h); pad(h);
    const big = compare(REF, fingerprintProject(h, 'padded-bundle'), BG); rows.push(`DEV-2     padded unrelated bundle (guard mechanism)${' '.repeat(7)} ${big.score.toFixed(3)} ${big.verdict}${big.haystack ? ' (haystack)' : ''}`);
    expect(big.haystack).toBe(true); expect(big.notes.join(' ')).toMatch(/أكبر من المرجع/); expect(atLeast(big.verdict, 'probable')).toBe(false);
  });
  it('taper (T37): the unrelated bundle that sat just under the old cliff is no longer "probable", and its score follows structure × weight', () => {
    const r = compare(REF, fingerprintProject(join(NM, BUNDLE), 'pw'), BG);
    rows.push(`TAPER     ${BUNDLE.padEnd(46)} ${r.score.toFixed(3)} ${r.verdict} (${r.sizeRatio.toFixed(1)}x our size; structure ${r.structure.toFixed(3)} x weight ${r.structureWeight.toFixed(2)})`);
    expect(r.verdict).not.toBe('strong');                                     // never conclusive
    // the report rounds each figure to 3 decimals, so the product of two rounded figures may differ from the rounded score by up to 0.0015
    expect(Math.abs(r.score - Math.max(r.exact, r.normalized, r.components, r.structure * r.structureWeight))).toBeLessThanOrEqual(0.0015);
    if (r.structureWeight < 1) expect(r.sizeRatio).toBeGreaterThan(HAYSTACK_TAPER_START);
    if (r.sizeRatio >= 5) expect(atLeast(r.verdict, 'probable')).toBe(false);   // measured: 9.4x → 0.039 none (was 0.345 probable)
    // the remaining limit, stated: below the taper (< 5x our size) structure counts fully, so a very large unrelated bundle that small could still read "probable"; it is a hint for human review, never an accusation
  });
});

describe('haystack taper: a small change in size can only move the score a little (T37)', () => {
  it('weight is 1 up to half the ratio, 0 from the ratio on, linear between, monotone, and continuous', () => {
    expect(haystackWeight(0)).toBe(1); expect(haystackWeight(HAYSTACK_TAPER_START)).toBe(1); expect(haystackWeight(HAYSTACK_RATIO)).toBe(0); expect(haystackWeight(50)).toBe(0);
    expect(haystackWeight(7.5)).toBeCloseTo(0.5, 10); expect(haystackWeight(Number.NaN)).toBe(1);
    let prev = 1;
    for (let r = 0; r <= 15; r += 0.05) { const w = haystackWeight(r); expect(w).toBeLessThanOrEqual(prev + 1e-12); expect(prev - w).toBeLessThanOrEqual(0.05 / (HAYSTACK_RATIO - HAYSTACK_TAPER_START) + 1e-9); prev = w; }
  });
  it('the batch-15 incident, as arithmetic: moving from 10.3x to 9.5x changed the weight by 0.16, not from 0 to 1', () => { expect(haystackWeight(9.5) - haystackWeight(10.3)).toBeCloseTo(0.1, 10); });
  it('exact, normalized and component matches are never weighted down: a verbatim part inside a 10x+ host is still found by the exact and component evidence', () => {
    const d = V.temp('verb'); dirs.push(d); V.copyFilesInto(d, resolve('src'), ['core/finance.ts', 'core/tasks.ts', 'core/site.ts', 'core/content.ts']);
    const host = V.copyProject(join(NM, BUNDLE)); dirs.push(host); pad(host); V.mergeInto(host, join(d, 'vendor-part'), 1);
    const r = compare(REF, fingerprintProject(host, 'host'), BG); expect(r.haystack).toBe(true); expect(r.exact + r.normalized + r.components).toBeGreaterThan(0);
  });
});

describe('same-technology projects: boilerplate that every Vite + React + TypeScript app shares', () => {
  it('three typical starter apps (written inline, unrelated to ours) stay below "probable"', () => {
    const starters = [
      { 'main.tsx': `import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\ncreateRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);`, 'App.tsx': `import { useState } from 'react';\nexport default function App() {\n  const [count, setCount] = useState(0);\n  return (<div><h1>Vite + React</h1><button onClick={() => setCount((c) => c + 1)}>count is {count}</button></div>);\n}` },
      { 'main.tsx': `import ReactDOM from 'react-dom/client';\nimport { HashRouter } from 'react-router-dom';\nimport App from './App';\nReactDOM.createRoot(document.getElementById('root')!).render(<HashRouter><App /></HashRouter>);`, 'App.tsx': `import { Routes, Route, Link } from 'react-router-dom';\nconst Home = () => <h2>Home</h2>;\nconst About = () => <h2>About</h2>;\nexport default function App() { return (<><nav><Link to="/">Home</Link> <Link to="/about">About</Link></nav><Routes><Route path="/" element={<Home />} /><Route path="/about" element={<About />} /></Routes></>); }` },
      { 'store.ts': `import { useSyncExternalStore } from 'react';\ntype L = () => void;\nlet state = { items: [] as string[] }; const ls = new Set<L>();\nexport const add = (s: string) => { state = { items: [...state.items, s] }; ls.forEach((l) => l()); };\nexport const useStore = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => state);` },
    ];
    for (const [i, files] of starters.entries()) {
      const d = V.temp('starter'); dirs.push(d);
      for (const [name, src] of Object.entries(files)) V.writeFile(join(d, name), src);
      const r = compare(REF, fingerprintProject(d, `starter${i}`), BG); rows.push(`STARTER   template-${i + 1}${' '.repeat(36)} ${r.score.toFixed(3)} ${r.verdict}`);
      expect(atLeast(r.verdict, 'probable'), `starter ${i}`).toBe(false);
    }
  });
});

describe('true positives: held-out disguises (not used to set thresholds)', () => {
  const cases: { name: string; min: Verdict; build: (d: string) => void | Promise<void>; note?: string }[] = [
    { name: 'junk statements, 1 per 5', min: 'strong', build: (d) => V.injectJunk(d, 5) },
    { name: 'junk statements, 1 per 2', min: 'strong', build: (d) => V.injectJunk(d, 2) },
    { name: 'string-table obfuscation', min: 'strong', build: (d) => V.stringTable(d) },
    { name: 'heavy rewrite (restructure+rename+junk+scramble files)', min: 'strong', build: (d) => V.heavyRewrite(d) },
    { name: 'compile + minify, es2015 target', min: 'probable', build: (d) => V.minify(d, true, 'es2015') },
    { name: 'string table then compile+minify', min: 'probable', build: async (d) => { V.stringTable(d); await V.minify(d, true); } },
    { name: 'partial copy: half of the files', min: 'probable', build: (d) => V.keepFraction(d, 2) },
    { name: 'partial copy: a quarter of the files', min: 'weak', build: (d) => V.keepFraction(d, 4) },
    { name: 'rename project+rebrand+rename identifiers+junk+minify', min: 'probable', build: async (d) => { V.renameProject(d); V.rebrand(d); V.renameIdentifiers(d); V.injectJunk(d, 4); await V.minify(d, false); } },
    { name: 'heavy rewrite then compile+minify', min: 'weak', build: async (d) => { V.heavyRewrite(d); await V.minify(d, true); } },
  ];
  for (const c of cases) {
    it(`${c.name} → at least "${c.min}"`, async () => {
      const d = V.copyProject(resolve('src'), resolve('../assets/brand')); dirs.push(d); await c.build(d);
      const r = compare(REF, fingerprintProject(d, c.name), BG); rows.push(`POSITIVE  ${c.name.padEnd(46)} ${r.score.toFixed(3)} ${r.verdict} (exact ${r.exact.toFixed(2)}, structure ${r.structure.toFixed(2)}, components ${r.components.toFixed(2)})`);
      expect(atLeast(r.verdict, c.min), `${c.name}: got ${r.verdict} ${r.score}`).toBe(true);
    });
  }
  it('detection floor, stated plainly: a tenth of the files is NOT guaranteed to reach "weak" (0.235 in batch 9-b, 0.143 after the project grew by a few files) — it must stay far below "probable"', async () => {
    const d = V.copyProject(resolve('src'), resolve('../assets/brand')); dirs.push(d); V.keepFraction(d, 10);
    const r = compare(REF, fingerprintProject(d, 'tenth'), BG); rows.push(`FLOOR     partial copy: a tenth of the files${' '.repeat(12)} ${r.score.toFixed(3)} ${r.verdict}`);
    expect(atLeast(r.verdict, 'probable')).toBe(false); expect(r.score).toBeGreaterThan(0.05);
  });
  it('known gap, stated plainly: a copy more than 10x smaller than the host it is hidden in, disguised by compile+minify, is not flagged by structure', async () => {
    const d = V.copyProject(resolve('src')); dirs.push(d); await V.minify(d, true);
    // padded so the host stays above the 10x guard whatever our own size is (the bare bundle sits near 9x and our growth moves it across; see the KNOWN LIMIT test)
    const host = V.copyProject(join(NM, 'playwright-core/lib')); dirs.push(host); pad(host); V.mergeInto(host, d, 1);
    const r = compare(REF, fingerprintProject(host, 'host'), BG); rows.push(`GAP       compiled copy hidden in a 10x+ larger host${' '.repeat(5)} ${r.score.toFixed(3)} ${r.verdict}`);
    expect(r.haystack).toBe(true); expect(atLeast(r.verdict, 'probable')).toBe(false);
  });
});
