// @vitest-environment node
import { afterAll, describe, expect, it } from 'vitest';
import { join, resolve } from 'node:path';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fingerprintProject } from '../../scripts/ip/fingerprint.ts';
import { addToBackground, compare, emptyBackground } from '../../scripts/ip/similarity.ts';
import { FILE_MATCH, MIN_FILE_SHINGLES, PARTIAL_MIN_FILES, PARTIAL_MIN_SHINGLES, defaultClassifier, levels, renderLevels, moduleOf } from '../../scripts/ip/levels.ts';
import { compareHistory, loadSnapshots, saveSnapshot } from '../../scripts/ip/history.ts';
import { openVault, verifyVault } from '../../scripts/ip/vault.ts';
import * as V from './variants.ts';

/**
 * Levels study. The constants (FILE_MATCH 0.6, PARTIAL_MIN_FILES 2, PARTIAL_MIN_SHINGLES 60, MIN_FILE_SHINGLES 20) were fixed before any
 * measurement and are not tuned here. Fixture files for "a small part" were chosen by name beforehand (below), not by score.
 */
const NM = resolve('node_modules');
const REF = fingerprintProject(resolve('src'), 'hmos');
const BG = addToBackground(addToBackground(emptyBackground(), fingerprintProject(join(NM, 'react-router/dist'), 'react-router')), fingerprintProject(join(NM, '@fullcalendar/daygrid'), 'fullcalendar-daygrid'));
const PART = ['core/site.ts', 'core/content.ts', 'core/finance.ts', 'core/tasks.ts'];
const HOSTS = ['playwright-core/lib', 'vite/dist/node', 'zod'];
const NEGATIVES = ['vite/dist/node', 'vitest/dist', '@babel/core/lib', 'rolldown/dist', 'ajv/dist', 'workbox-build/build', '@typescript-eslint/typescript-estree/dist', 'axe-core', 'commander', 'esbuild/lib', '@vitejs/plugin-react/dist', 'chokidar', '@supabase/supabase-js', '@supabase/postgrest-js', 'postcss', 'eslint/lib', 'tailwindcss/lib', 'react', 'chart.js', 'playwright-core/lib', 'zod', '@testing-library/dom', '@fullcalendar/core', 'react-router-dom'];
const dirs: string[] = []; afterAll(() => V.clean(...dirs));
const rows: string[] = []; afterAll(() => { console.log(`\nLEVELS TABLE\n${rows.join('\n')}`); });

describe('constants are the a-priori ones', () => { it('frozen', () => { expect([FILE_MATCH, PARTIAL_MIN_FILES, PARTIAL_MIN_SHINGLES, MIN_FILE_SHINGLES]).toEqual([0.6, 2, 60, 20]); }); });

describe('levels on unrelated code (measured, not tuned)', () => {
  it(`${NEGATIVES.length} unrelated packages: zero matched files, never "partial"`, () => {
    const bad: string[] = [];
    for (const n of NEGATIVES) { const l = levels(REF, fingerprintProject(join(NM, n), n), BG); rows.push(`NEGATIVE ${n.padEnd(44)} files ${l.matches.length} shingles ${l.matchedShingles} layout ${l.layout}`); if (l.partial || l.matches.length > 0) bad.push(`${n}:${l.matches.length}`); }
    expect(bad).toEqual([]);
  });
});

describe('a full copy lights every level', () => {
  it('modules, kinds and files all show coverage; the report renders', () => {
    const d = V.copyProject(resolve('src'), resolve('../assets/brand')); dirs.push(d);
    const l = levels(REF, fingerprintProject(d, 'copy'), BG);
    expect(l.partial).toBe(true); expect(l.matches.length).toBe(l.eligibleFiles);
    expect(l.kinds.component.coverage).toBe(1); expect(l.kinds.service.coverage).toBe(1); expect(l.kinds.rule.coverage).toBe(1);
    expect(l.modules.every((m) => m.coverage === 1)).toBe(true); expect(l.layout).toBeGreaterThan(0.9);
    expect(renderLevels(l)).toContain('نسخ جزئي محتمل');
  });
  it('classification follows folder conventions and is overridable', () => {
    expect(defaultClassifier('pages/app/Legal.tsx')).toBe('component'); expect(defaultClassifier('data/actions.ts')).toBe('service'); expect(defaultClassifier('core/legal.ts')).toBe('rule'); expect(defaultClassifier('main.tsx')).toBe('other');
    expect(moduleOf('core/a.ts')).toBe('core'); expect(moduleOf('main.tsx')).toBe('(root)');
  });
});

describe('a small part pasted inside a much larger project', () => {
  const cases = [
    { name: 'verbatim', build: (_d: string) => {} },
    { name: 'identifiers renamed + junk 1/4', build: (d: string) => { V.renameIdentifiers(d); V.injectJunk(d, 4); } },
    { name: 'restructured (function forms) + renamed', build: (d: string) => { V.restructure(d); V.renameIdentifiers(d); } },
  ];
  for (const host of HOSTS) for (const c of cases) {
    it(`${PART.length} files, ${c.name}, hidden in ${host}`, () => {
      const part = V.temp('part'); dirs.push(part); V.copyFilesInto(part, resolve('src'), PART);
      c.build(join(part, 'vendor-part'));
      const h = V.copyProject(join(NM, host)); dirs.push(h); V.copyCodeInto(h, join(part, 'vendor-part'));
      const sus = fingerprintProject(h, 'host'); const l = levels(REF, sus, BG); const g = compare(REF, sus, BG);
      rows.push(`PART      ${c.name.padEnd(42)} in ${host.padEnd(20)} files ${l.matches.length}/${PART.length} partial=${l.partial}  | global ${g.score.toFixed(3)} ${g.verdict}${g.haystack ? ' (haystack)' : ''}`);
      expect(l.partial).toBe(true); expect(l.matches.length).toBeGreaterThanOrEqual(PART.length - 1);
    });
  }
  it('the contrast that motivates the levels: the project-wide score of such a copy is "none" while the file level finds it', () => {
    // the host is padded so it is 10x+ our size whatever our own size is (the bare bundle sits at ~9.5x and our growth moves it across the guard's cliff; see accuracy.test.ts KNOWN LIMIT)
    const h = V.copyProject(join(NM, 'playwright-core/lib')); dirs.push(h); V.copyCodeInto(h, join(NM, 'jsdom')); V.copyFilesInto(h, resolve('src'), PART);
    const sus = fingerprintProject(h, 'host'); expect(compare(REF, sus, BG).verdict).toBe('none'); expect(levels(REF, sus, BG).partial).toBe(true);
  });
  it('detection floor, stated plainly: after compile+minify (es2015) the small part is NOT reliably found by files', async () => {
    const part = V.temp('part'); dirs.push(part); V.copyFilesInto(part, resolve('src'), PART); await V.minify(part, false, 'es2015');
    const h = V.copyProject(join(NM, 'zod')); dirs.push(h); V.copyCodeInto(h, join(part, 'vendor-part'));
    const l = levels(REF, fingerprintProject(h, 'host'), BG); rows.push(`FLOOR     small part after compile+minify es2015 in zod        files ${l.matches.length}/${PART.length} partial=${l.partial}`);
    expect(l.matches.length).toBeLessThan(PART.length);
  });
  it('detection floor: one small file (< 20 distinct patterns) is below the minimum and is not evaluated', () => {
    const small = REF.files.filter((f) => f.shingles.length < MIN_FILE_SHINGLES && f.nodes > 0);
    expect(small.length).toBeGreaterThan(0);
    expect(levels(REF, REF, emptyBackground()).eligibleFiles).toBe(REF.files.filter((f) => f.shingles.length >= MIN_FILE_SHINGLES).length);
  });
});

describe('growth: the score against the CURRENT reference dilutes, the historical reference does not', () => {
  it('a copy of the old release scores high against the old snapshot even after the project doubled', () => {
    const oldRoot = V.copyProject(resolve('src')); dirs.push(oldRoot); const oldFp = fingerprintProject(oldRoot, 'v1');
    const grown = V.copyProject(resolve('src')); dirs.push(grown);
    for (const host of ['playwright-core/lib', 'zod']) V.mergeInto(grown, join(NM, host), 1);         // the project "grows" by a lot of other code
    const newFp = fingerprintProject(grown, 'v2');
    const stolen = V.copyProject(resolve('src')); dirs.push(stolen); const sus = fingerprintProject(stolen, 'suspect');
    const vsNew = compare(newFp, sus, BG), vsOld = compare(oldFp, sus, BG);
    rows.push(`GROWTH    copy of v1 vs current reference ${vsNew.score.toFixed(3)} ${vsNew.verdict} | vs v1 snapshot ${vsOld.score.toFixed(3)} ${vsOld.verdict}`);
    expect(vsNew.score).toBeLessThan(vsOld.score); expect(vsOld.verdict).toBe('strong');
    const v = openVault(V.temp('vault')); dirs.push(v.dir);
    saveSnapshot(v, oldFp, { buildId: 'b1', version: '1.0.0', commit: 'aaa', manifestSha256: 'x'.repeat(64), signed: false });
    saveSnapshot(v, newFp, { buildId: 'b2', version: '2.0.0', commit: 'bbb', manifestSha256: 'y'.repeat(64), signed: false });
    const hits = compareHistory(loadSnapshots(v), sus, BG);
    expect(hits.map((h) => h.buildId)[0]).toBe('b1'); expect(hits[0].report.verdict).toBe('strong'); expect(hits.every((h) => h.verified)).toBe(true);
    expect(verifyVault(v).ok).toBe(true);
  });
  it('a replaced or edited snapshot is reported as UNVERIFIED, never silently trusted', () => {
    const v = openVault(V.temp('vault')); dirs.push(v.dir);
    saveSnapshot(v, REF, { buildId: 'b1', version: '1.0.0', commit: 'aaa', manifestSha256: 'x'.repeat(64), signed: false });
    const f = join(v.dir, 'fingerprints', 'b1.fp.json'); expect(existsSync(f)).toBe(true);
    writeFileSync(f, readFileSync(f, 'utf8').replace('"projectId":"hmos"', '"projectId":"evil"'));
    expect(loadSnapshots(v)[0].verified).toBe(false);
  });
  it('snapshot ids cannot escape the vault folder', () => {
    const v = openVault(V.temp('vault')); dirs.push(v.dir);
    expect(() => saveSnapshot(v, REF, { buildId: '../../x', version: '1', commit: 'a', manifestSha256: 'z', signed: false })).toThrow(/غير صالح/);
  });
});
