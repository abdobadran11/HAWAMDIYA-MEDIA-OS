import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IDENTITY, DEFAULT_THEME_ID, DEFAULT_TOKENS, FONT_STACKS, LOGO_ASSETS, MIN_CONTRAST, compileCss, contrast, contrastReport, cssVars, isHex, luminance, mix, onColor, publicIdentityOf,
  resolveActive, sameTokens, scopedStyle, validateShape, validateTheme, type DesignState, type DesignTheme, type DesignTokens,
} from '@/core/design';
import { designSeed } from '@/data/seedDesign';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const withColor = (m: 'dark' | 'light', k: keyof DesignTokens['dark'], v: string): DesignTokens => { const t = clone(DEFAULT_TOKENS); t[m][k] = v; return t; };

describe('colour maths', () => {
  it('matches the WCAG reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(luminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrast('#767676', '#FFFFFF')).toBeGreaterThan(4.5); // the classic AA grey
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(4.5);
  });
  it('is symmetric and mix() moves towards the target', () => {
    expect(contrast('#123456', '#ABCDEF')).toBeCloseTo(contrast('#ABCDEF', '#123456'), 10);
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#336699', '#FFFFFF', 0)).toBe('#336699');
  });
  it('picks a readable ink for brand colours', () => {
    expect(onColor('#D4AF37')).toBe('#070B2E');
    expect(onColor('#C8102E')).toBe('#FFFFFF');
    expect(onColor('#000000')).toBe('#FFFFFF');
  });
});

describe('the built-in default', () => {
  it('is valid, passes every contrast pair and compiles to NO override (the stylesheet’s own look is used)', () => {
    expect(validateTheme(DEFAULT_TOKENS, DEFAULT_IDENTITY).errors).toEqual([]);
    expect(contrastReport(DEFAULT_TOKENS).every((r) => r.ok)).toBe(true);
    expect(compileCss(DEFAULT_TOKENS)).toBe('');
  });
  it('is the same colours the stylesheet declares (guards drift between index.css and the tokens)', async () => {
    const { readFileSync } = await import('node:fs'); const { resolve } = await import('node:path');
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const trip = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');
    const dark = /:root, \[data-theme='dark'\] \{([^}]*)\}/.exec(css)![1]!, light = /\[data-theme='light'\] \{([^}]*)\}/.exec(css)![1]!;
    for (const k of ['ink', 'paper', 'surface', 'line', 'muted', 'accent'] as const) {
      expect(dark, `dark ${k}`).toContain(`--c-${k}: ${trip(DEFAULT_TOKENS.dark[k])};`);
      expect(light, `light ${k}`).toContain(`--c-${k}: ${trip(DEFAULT_TOKENS.light[k])};`);
    }
  });
  it('the seeded samples are valid too, so approving them is possible', () => {
    for (const t of designSeed('2026-12-17T10:00:00.000Z').designThemes) expect(validateTheme(t.tokens, t.identity).errors, t.name).toEqual([]);
  });
});

describe('validation: only data of the known shape is accepted', () => {
  const ok = (t: unknown = DEFAULT_TOKENS, i: unknown = DEFAULT_IDENTITY) => validateShape(t, i);
  it('accepts the default', () => expect(ok()).toEqual([]));
  it.each([
    ['named colour', 'red'], ['short hex', '#FFF'], ['no hash', 'FFFFFF'], ['bad digit', '#12345G'], ['alpha hex', '#FFFFFF80'],
    ['css injection', '#FFFFFF;}body{display:none'], ['url()', 'url(https://evil.example/x)'], ['expression', 'rgb(0,0,0)'], ['style close', '#FFFFFF</style><script>1</script>'], ['empty', ''], ['number', 123 as unknown as string],
  ])('rejects a colour that is a %s', (_n, v) => { expect(ok(withColor('dark', 'accent', v as string)).length).toBeGreaterThan(0); });
  it('rejects unknown keys, fonts, radii and missing sections', () => {
    expect(ok({ ...clone(DEFAULT_TOKENS), extra: 1 }).length).toBeGreaterThan(0);
    expect(ok({ ...clone(DEFAULT_TOKENS), font: 'Comic Sans MS' }).length).toBeGreaterThan(0);
    expect(ok({ ...clone(DEFAULT_TOKENS), font: "cairo;}body{x:y" }).length).toBeGreaterThan(0);
    expect(ok({ ...clone(DEFAULT_TOKENS), radius: 'xl' }).length).toBeGreaterThan(0);
    const t = clone(DEFAULT_TOKENS) as unknown as Record<string, unknown>; delete t.light; expect(ok(t).length).toBeGreaterThan(0);
    const t2 = clone(DEFAULT_TOKENS); (t2.dark as unknown as Record<string, string>).sneaky = '#000000'; expect(ok(t2).length).toBeGreaterThan(0);
    expect(ok(null).length).toBeGreaterThan(0); expect(ok([]).length).toBeGreaterThan(0); expect(ok('x').length).toBeGreaterThan(0);
    expect(ok(JSON.parse('{"__proto__":{"x":1},"dark":{},"light":{},"brand":{},"font":"cairo","radius":"md"}')).length).toBeGreaterThan(0);
  });
  it.each(['<img src=x onerror=alert(1)>', 'javascript:alert(1)', 'a{b:c}', 'x; y', 'url(//evil)', '@import "x"', 'data:text/html,hi'])('rejects identity text %s', (bad) => {
    for (const k of ['orgName', 'unitName', 'tagline', 'loginHeadline', 'loginSubtitle'] as const) expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, [k]: bad }).length, k).toBeGreaterThan(0);
  });
  it('limits the logo to the allow-list and text to its length', () => {
    expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, logo: 'https://evil.example/logo.png' }).length).toBeGreaterThan(0);
    expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, logo: '../../etc/passwd' }).length).toBeGreaterThan(0);
    for (const l of LOGO_ASSETS) expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, logo: l.id })).toEqual([]);
    expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, orgName: 'ا'.repeat(61) }).length).toBeGreaterThan(0);
    expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, orgName: '   ' }).length).toBeGreaterThan(0);
    expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, loginHeadline: '' }).length).toBeGreaterThan(0);
    expect(ok(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, extra: 'x' })).not.toEqual([]);
  });
  it('fuzz: a random string is accepted as a colour only if it is exactly #RRGGBB', () => {
    let seed = 20261217; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
    const alphabet = '#0123456789abcdefABCDEFgxyz;:(){}<>/\\"\' \n';
    for (let n = 0; n < 1500; n++) {
      const len = Math.floor(rnd() * 10); let s = ''; for (let i = 0; i < len; i++) s += alphabet[Math.floor(rnd() * alphabet.length)];
      const errs = ok(withColor('light', 'muted', s));
      expect(errs.length === 0, JSON.stringify(s)).toBe(isHex(s));
    }
  });
});

describe('accessibility gate', () => {
  it('fails a theme whose text colour is too close to its background', () => {
    const t = withColor('dark', 'ink', '#0A0F35'); // almost the paper colour
    const v = validateTheme(t, DEFAULT_IDENTITY);
    expect(v.errors.some((e) => e.path === 'contrast')).toBe(true);
    expect(v.errors[0]!.message).toContain(`${MIN_CONTRAST}:1`);
  });
  it('fails unreadable muted text, links and brand buttons independently', () => {
    expect(validateTheme(withColor('light', 'muted', '#E5E5E5'), DEFAULT_IDENTITY).errors.length).toBeGreaterThan(0);
    expect(validateTheme(withColor('dark', 'accent', '#0B1244'), DEFAULT_IDENTITY).errors.length).toBeGreaterThan(0);
    const mid = clone(DEFAULT_TOKENS); mid.brand.gold = '#777777'; // neither dark nor white ink reaches 4.5 on a mid grey
    expect(validateTheme(mid, DEFAULT_IDENTITY).errors.some((e) => e.message.includes('زر الهوية'))).toBe(true);
  });
  it('the report covers both modes and both brand buttons', () => { expect(contrastReport(DEFAULT_TOKENS)).toHaveLength(14); });
});

describe('compiled CSS contains only generated values', () => {
  const t = designSeed('x').designThemes[1]!.tokens;
  it('every variable is an r g b triple, a validated hex, a fixed font stack or a fixed length', () => {
    for (const mode of ['dark', 'light'] as const) for (const [k, v] of Object.entries(cssVars(t, mode))) {
      expect(k).toMatch(/^--(c-[a-z]+|hm-[a-z0-9-]+)$/);
      const known = Object.values(FONT_STACKS).includes(v);
      expect(known || /^\d{1,3} \d{1,3} \d{1,3}$/.test(v) || /^#[0-9A-F]{6}$/.test(v) || /^[\d.]+rem$/.test(v), `${k}: ${v}`).toBe(true);
    }
  });
  it('is scoped to the page theme selectors and carries no braces/semicolons from data', () => {
    const css = compileCss(t);
    expect(css).toContain("html[data-theme='dark']{"); expect(css).toContain("html[data-theme='light']{");
    expect(css).not.toMatch(/url\(|@import|<|expression/i);
    expect(scopedStyle(t, 'dark')).toEqual(cssVars(t, 'dark'));
  });
  it('a changed theme differs from the default; an equal one compiles to nothing, case-insensitively', () => {
    expect(sameTokens(t, DEFAULT_TOKENS)).toBe(false); expect(compileCss(t)).not.toBe('');
    expect(compileCss(withColor('dark', 'paper', '#070b2e'))).toBe('');
  });
});

describe('resolveActive never trusts stored data', () => {
  const [def, green, royal] = designSeed('x').designThemes as [DesignTheme, DesignTheme, DesignTheme];
  const state = (id: string): DesignState => ({ activeId: id, history: [] });
  it('uses an approved, valid theme', () => expect(resolveActive([def, green, royal], state(green.id))).toMatchObject({ themeId: green.id, fellBack: false }));
  it.each([
    ['an unapproved id', () => resolveActive([def, green, royal], state(royal.id))],
    ['a missing id', () => resolveActive([def, green, royal], state('nope'))],
    ['no state at all', () => resolveActive([def, green, royal], undefined)],
    ['tampered tokens', () => resolveActive([def, { ...green, tokens: { ...green.tokens, font: 'x;}' as never } }], state(green.id))],
    ['a retired theme', () => resolveActive([def, { ...green, status: 'retired' }], state(green.id))],
  ])('falls back to the default for %s', (_n, f) => expect(f().tokens).toEqual(DEFAULT_TOKENS));
  it('the default id itself is just the default', () => expect(resolveActive([def], state(DEFAULT_THEME_ID))).toMatchObject({ themeId: DEFAULT_THEME_ID, fellBack: false }));
  it('publicIdentityOf exposes exactly five fields and an allow-listed logo path', () => {
    const p = publicIdentityOf({ ...DEFAULT_IDENTITY, logo: 'cover' });
    expect(Object.keys(p).sort()).toEqual(['logoAlt', 'logoPath', 'orgName', 'tagline', 'unitName']);
    expect(p.logoPath).toBe('brand/cover.jpg');
    expect(publicIdentityOf({ ...DEFAULT_IDENTITY, logo: 'zzz' as never }).logoPath).toBe('brand/emblem.jpg');
  });
});
