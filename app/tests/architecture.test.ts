import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * Layering, enforced. Dependencies point one way:
 *   core  ←  data  ←  app (context/layouts)  ←  ui  ←  pages
 * so business rules never depend on screens, and the visual identity (core/design + ui/ThemeScope + ui/designApply) never depends on data, permissions or approvals.
 */
const SRC = resolve(process.cwd(), 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
interface Imp { from: string; spec: string; typeOnly: boolean }
const all = files(SRC).flatMap((f) => {
  const text = readFileSync(f, 'utf8'); const out: Imp[] = []; const rel = relative(SRC, f).replace(/\\/g, '/');
  for (const m of text.matchAll(/^\s*(import|export)\s+(type\s+)?[^;'"]*?from\s+['"]([^'"]+)['"]/gm)) out.push({ from: rel, spec: m[3]!, typeOnly: !!m[2] });
  for (const m of text.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push({ from: rel, spec: m[1]!, typeOnly: false });
  return out;
});
/** Resolve to a top-level area of src: core | data | app | ui | pages | (other). */
const area = (from: string, spec: string): string => {
  if (spec.startsWith('@/')) return spec.slice(2).split('/')[0]!;
  if (spec.startsWith('.')) { const p = resolve(SRC, from, '..', spec); return relative(SRC, p).split(/[\\/]/)[0]!; }
  return 'ext';
};
const target = (from: string, spec: string) => {
  if (spec.startsWith('@/')) return spec.slice(2);
  if (spec.startsWith('.')) return relative(SRC, resolve(SRC, from, '..', spec)).replace(/\\/g, '/');
  return spec;
};
const bad = (pred: (i: Imp) => boolean) => all.filter(pred).map((i) => `${i.from} → ${i.spec}`);

describe('the scanner itself', () => {
  it('sees the imports it is meant to police (so a green run is not an empty one)', () => {
    expect(all.length).toBeGreaterThan(150);
    expect(all.some((i) => i.from === 'core/kpis.ts' && i.typeOnly && i.spec === '@/data/db')).toBe(true);
    expect(all.some((i) => i.from === 'app/context.tsx' && i.spec === '@/core/design')).toBe(true);
  });
});

describe('layers', () => {
  it('core imports nothing from data/app/ui/pages (type-only imports of the DB shape are the one exception)', () => {
    expect(bad((i) => i.from.startsWith('core/') && ['data', 'app', 'ui', 'pages'].includes(area(i.from, i.spec)) && !(i.typeOnly && target(i.from, i.spec) === 'data/db'))).toEqual([]);
  });
  it('data imports nothing from app/ui/pages', () => {
    expect(bad((i) => i.from.startsWith('data/') && ['app', 'ui', 'pages'].includes(area(i.from, i.spec)))).toEqual([]);
  });
  it('ui and app never import pages', () => {
    expect(bad((i) => (i.from.startsWith('ui/') || i.from.startsWith('app/')) && area(i.from, i.spec) === 'pages')).toEqual([]);
  });
});

describe('the visual identity is separate from business logic, data and permissions', () => {
  it('core/design.ts imports nothing but the shared id/date types', () => {
    expect(all.filter((i) => i.from === 'core/design.ts').map((i) => i.spec)).toEqual(['./types']);
    expect(all.filter((i) => i.from === 'core/design.ts').every((i) => i.typeOnly)).toBe(true);
  });
  it('the design UI helpers depend only on core/design (and React)', () => {
    for (const f of ['ui/ThemeScope.tsx', 'ui/designApply.ts']) {
      const specs = all.filter((i) => i.from === f).map((i) => i.spec).filter((s) => !['react'].includes(s));
      expect(specs, f).toEqual(specs.filter((s) => s === '@/core/design'));
    }
  });
  it('business-logic modules never depend on the design module (one-way dependency)', () => {
    expect(bad((i) => i.from.startsWith('core/') && i.from !== 'core/design.ts' && target(i.from, i.spec) === 'core/design')).toEqual([]);
  });
  it('design pages reach data only through the app context, never the data layer directly', () => {
    expect(bad((i) => i.from.startsWith('pages/app/design/') && area(i.from, i.spec) === 'data')).toEqual([]);
  });
  it('the design CSS lives in tokens, not in pages: no hard-coded brand hex colours in the design screens', () => {
    for (const f of files(join(SRC, 'pages/app/design'))) expect(readFileSync(f, 'utf8'), relative(SRC, f)).not.toMatch(/#(D4AF37|070B2E|C8102E|111B5A)/i);
  });
});
