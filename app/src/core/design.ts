import type { ID, ISODate } from './types';

/**
 * Design System — pure rules for the visual identity. This file knows NOTHING about permissions, the database, the router or React:
 * it only describes tokens, validates them and compiles them to CSS custom properties. (An architecture test enforces that.)
 *
 *  - A theme is DATA, never code: colours are `#RRGGBB`, fonts/radius come from closed lists, text is plain, the logo comes from an allow-list.
 *    Nothing a user types is ever concatenated into CSS except numbers derived from a validated hex colour.
 *  - A theme revision is immutable once submitted; changing an approved theme creates a NEW draft (so every earlier approved revision stays restorable).
 *  - A theme can be activated only when approved, and only if every readable pair meets WCAG AA (4.5:1).
 */
export const COLOR_KEYS = ['ink', 'paper', 'surface', 'line', 'muted', 'accent'] as const;
export type ColorKey = (typeof COLOR_KEYS)[number];
export type ThemeColors = Record<ColorKey, string>;
export const COLOR_LABELS: Record<ColorKey, string> = { ink: 'النص الأساسي', paper: 'الخلفية', surface: 'سطح البطاقات', line: 'الحدود والخطوط', muted: 'النص الثانوي', accent: 'لون الروابط والتمييز' };

export const FONTS = ['cairo', 'system', 'serif'] as const;
export type FontKey = (typeof FONTS)[number];
/** The only font stacks a theme may select. Cairo is the one webfont the app already loads; the others are system stacks (no new network requests). */
export const FONT_STACKS: Record<FontKey, string> = {
  cairo: "Cairo, system-ui, sans-serif",
  system: "system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif",
  serif: "'Noto Naskh Arabic', 'Amiri', Georgia, 'Times New Roman', serif",
};
export const FONT_LABELS: Record<FontKey, string> = { cairo: 'Cairo (الافتراضي)', system: 'خط النظام', serif: 'نسخ (Serif)' };

export const RADII = ['sm', 'md', 'lg'] as const;
export type RadiusKey = (typeof RADII)[number];
/** [control radius, card radius] in rem. `md` is the current look. */
export const RADIUS_REM: Record<RadiusKey, [number, number]> = { sm: [0.375, 0.5], md: [0.75, 1], lg: [1, 1.5] };
export const RADIUS_LABELS: Record<RadiusKey, string> = { sm: 'حواف حادة', md: 'متوسطة (الافتراضي)', lg: 'مستديرة' };

/** Logos a theme may use: files that ship in `public/brand`. A theme can never point at an arbitrary URL. */
export const LOGO_ASSETS = [{ id: 'logo', path: 'brand/emblem.jpg', label: 'شعار الحزب', alt: 'شعار حزب حماة الوطن' }, { id: 'cover', path: 'brand/cover.jpg', label: 'الغلاف', alt: 'غلاف حزب حماة الوطن' }] as const;
export type LogoId = (typeof LOGO_ASSETS)[number]['id'];

export interface DesignTokens { dark: ThemeColors; light: ThemeColors; brand: { gold: string; red: string }; font: FontKey; radius: RadiusKey }
export interface Identity { orgName: string; unitName: string; tagline: string; logo: LogoId; loginHeadline: string; loginSubtitle: string }

export type DesignStatus = 'draft' | 'in_review' | 'approved' | 'retired';
export interface DesignRevision { at: ISODate; by: ID; note: string }
export interface DesignTheme {
  id: ID; name: string; /** counted per lineage: a fork of revision n is n+1 */ rev: number; parentId?: ID; status: DesignStatus; builtin?: boolean;
  tokens: DesignTokens; identity: Identity; notes: string;
  createdBy: ID; submittedBy?: ID; approvedBy?: ID; approvedAt?: ISODate; updatedAt: ISODate; revisions: DesignRevision[];
  /** everyone who created, edited or submitted this revision (grows only). None of them may approve it. Older snapshots lack it: see `contributorsOf`. */
  contributors?: ID[];
  /** the extra institutional approval required when the theme changes the OFFICIAL identity (see `officialChanges`) */
  officialApprovedBy?: ID; officialApprovedAt?: ISODate;
}
export interface DesignActivation { themeId: ID; at: ISODate; by: ID; kind: 'activate' | 'restore' | 'reset'; /** why (mandatory for restore/reset) */ reason?: string }
export interface DesignState { activeId: ID; history: DesignActivation[] }

export const DEFAULT_THEME_ID = 'dsn_default';

/** The look the app shipped with. Compiling it yields NO overrides (the stylesheet's own values apply), so the default is exact by construction. */
export const DEFAULT_TOKENS: DesignTokens = {
  dark: { ink: '#F5F0E1', paper: '#070B2E', surface: '#111B5A', line: '#D4AF37', muted: '#A8AFD2', accent: '#E6CB6E' },
  light: { ink: '#0D1236', paper: '#F7F5EE', surface: '#FFFFFF', line: '#B8962C', muted: '#586082', accent: '#7A5C00' },
  brand: { gold: '#D4AF37', red: '#C8102E' },
  font: 'cairo', radius: 'md',
};
export const DEFAULT_IDENTITY: Identity = {
  orgName: 'منظومة الإدارة الإعلامية', unitName: 'أمانتا الحوامدية وأبو النمرس', tagline: 'حزب حماة الوطن',
  logo: 'logo', loginHeadline: 'تسجيل الدخول', loginSubtitle: '',
};

/* ───────── colour maths (WCAG 2.x) ───────── */
const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
export function rgbOf(hex: string): [number, number, number] {
  if (!isHex(hex)) throw new Error('لون غير صالح');
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
export function luminance(hex: string): number { const [r, g, b] = rgbOf(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); }
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}
const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
/** Linear mix of `hex` towards `with` (0..1). Used to derive hover/shade stops of the brand colours. */
export function mix(hex: string, withHex: string, t: number): string {
  const a = rgbOf(hex), b = rgbOf(withHex);
  return `#${toHex(a[0] + (b[0] - a[0]) * t)}${toHex(a[1] + (b[1] - a[1]) * t)}${toHex(a[2] + (b[2] - a[2]) * t)}`;
}
/** Text colour placed ON a brand colour: whichever of the two dark/light inks reads better. */
export const onColor = (bg: string): string => (contrast(bg, '#070B2E') >= contrast(bg, '#FFFFFF') ? '#070B2E' : '#FFFFFF');

/* ───────── validation ───────── */
export interface Issue { path: string; message: string }
export interface Validation { errors: Issue[]; warnings: Issue[] }
const TEXT_BAD = /<[a-z!/][^>]*>|javascript:|data:|[{};]|url\s*\(|@import|expression\s*\(/i;
const LIMITS: Record<keyof Identity, number> = { orgName: 60, unitName: 60, tagline: 120, logo: 20, loginHeadline: 60, loginSubtitle: 200 };

/** Structural validation: unknown keys, bad colours, bad enums. Anything that fails here can never reach CSS. */
export function validateShape(t: unknown, identity: unknown): Issue[] {
  const errs: Issue[] = [];
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const only = (v: Record<string, unknown>, keys: readonly string[], path: string) => { for (const k of Object.keys(v)) if (!keys.includes(k)) errs.push({ path: `${path}.${k}`, message: 'حقل غير معروف' }); };
  if (!obj(t)) return [{ path: 'tokens', message: 'الرموز التصميمية غير صالحة' }];
  only(t, ['dark', 'light', 'brand', 'font', 'radius'], 'tokens');
  for (const mode of ['dark', 'light'] as const) {
    const c = t[mode];
    if (!obj(c)) { errs.push({ path: mode, message: 'ألوان الوضع مفقودة' }); continue; }
    only(c, COLOR_KEYS, mode);
    for (const k of COLOR_KEYS) if (!isHex(c[k])) errs.push({ path: `${mode}.${k}`, message: `${COLOR_LABELS[k]}: لون غير صالح (المطلوب #RRGGBB)` });
  }
  const b = t.brand;
  if (!obj(b)) errs.push({ path: 'brand', message: 'ألوان الهوية مفقودة' });
  else { only(b, ['gold', 'red'], 'brand'); if (!isHex(b.gold)) errs.push({ path: 'brand.gold', message: 'اللون الأساسي للهوية غير صالح' }); if (!isHex(b.red)) errs.push({ path: 'brand.red', message: 'لون التنبيه غير صالح' }); }
  if (!(FONTS as readonly unknown[]).includes(t.font)) errs.push({ path: 'font', message: 'الخط غير مسموح' });
  if (!(RADII as readonly unknown[]).includes(t.radius)) errs.push({ path: 'radius', message: 'قيمة الحواف غير مسموحة' });
  if (!obj(identity)) { errs.push({ path: 'identity', message: 'بيانات الهوية غير صالحة' }); return errs; }
  only(identity, Object.keys(LIMITS), 'identity');
  for (const k of Object.keys(LIMITS) as (keyof Identity)[]) {
    const v = identity[k];
    if (typeof v !== 'string') { errs.push({ path: `identity.${k}`, message: 'قيمة نصية مطلوبة' }); continue; }
    if (v.length > LIMITS[k]) errs.push({ path: `identity.${k}`, message: 'النص أطول من المسموح' });
    if (k !== 'logo' && TEXT_BAD.test(v)) errs.push({ path: `identity.${k}`, message: 'لا يُسمح بوسوم أو رموز برمجية أو روابط داخل النص' });
  }
  if (typeof identity.orgName === 'string' && !identity.orgName.trim()) errs.push({ path: 'identity.orgName', message: 'اسم الجهة مطلوب' });
  if (typeof identity.loginHeadline === 'string' && !identity.loginHeadline.trim()) errs.push({ path: 'identity.loginHeadline', message: 'عنوان شاشة الدخول مطلوب' });
  if (!LOGO_ASSETS.some((l) => l.id === identity.logo)) errs.push({ path: 'identity.logo', message: 'الشعار غير ضمن القائمة المسموحة' });
  return errs;
}

export const MIN_CONTRAST = 4.5;
/** Pairs that carry text. Failing any makes the theme unfit for approval. Hairlines/borders are decorative and only get a warning below 1.5:1. */
export function contrastReport(t: DesignTokens): { label: string; mode: string; fg: string; bg: string; ratio: number; ok: boolean }[] {
  const rows: { label: string; mode: string; fg: string; bg: string; ratio: number; ok: boolean }[] = [];
  const add = (label: string, mode: string, fg: string, bg: string) => { const ratio = Math.round(contrast(fg, bg) * 100) / 100; rows.push({ label, mode, fg, bg, ratio, ok: ratio >= MIN_CONTRAST }); };
  for (const mode of ['dark', 'light'] as const) {
    const c = t[mode], name = mode === 'dark' ? 'داكن' : 'فاتح';
    add('النص الأساسي على الخلفية', name, c.ink, c.paper);
    add('النص الأساسي على البطاقات', name, c.ink, c.surface);
    add('النص الثانوي على الخلفية', name, c.muted, c.paper);
    add('النص الثانوي على البطاقات', name, c.muted, c.surface);
    add('الروابط على الخلفية', name, c.accent, c.paper);
    add('الروابط على البطاقات', name, c.accent, c.surface);
  }
  add('نص زر الهوية على لونه', 'الكل', onColor(t.brand.gold), t.brand.gold);
  add('نص زر التنبيه على لونه', 'الكل', onColor(t.brand.red), t.brand.red);
  return rows;
}

export function validateTheme(tokens: unknown, identity: unknown): Validation {
  const errors = validateShape(tokens, identity);
  const warnings: Issue[] = [];
  if (errors.length) return { errors, warnings };
  const t = tokens as DesignTokens;
  for (const r of contrastReport(t)) if (!r.ok) errors.push({ path: 'contrast', message: `${r.label} (${r.mode}) ${r.ratio}:1 — الحد الأدنى ${MIN_CONTRAST}:1` });
  for (const mode of ['dark', 'light'] as const) if (contrast(t[mode].line, t[mode].paper) < 1.5) warnings.push({ path: `${mode}.line`, message: 'الحدود شبه غير مرئية على الخلفية' });
  if (contrast(t.dark.paper, t.light.paper) < 3) warnings.push({ path: 'paper', message: 'الوضعان الفاتح والداكن متقاربان جدًا' });
  return { errors, warnings };
}
/** Structural problems only (what blocks SAVING a draft). Contrast problems block SUBMITTING, so a designer can keep working on a rough draft. */
export const shapeErrors = (tokens: unknown, identity: unknown): Issue[] => validateShape(tokens, identity);

export const sameTokens = (a: DesignTokens, b: DesignTokens): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
export const sameIdentity = (a: Identity, b: Identity): boolean => JSON.stringify(a, Object.keys(a).sort()) === JSON.stringify(b, Object.keys(b).sort());
/** Colours compare case-insensitively. */
export function canonical(t: DesignTokens): DesignTokens {
  const up = (c: ThemeColors) => Object.fromEntries(COLOR_KEYS.map((k) => [k, c[k].toUpperCase()])) as ThemeColors;
  return { dark: up(t.dark), light: up(t.light), brand: { gold: t.brand.gold.toUpperCase(), red: t.brand.red.toUpperCase() }, font: t.font, radius: t.radius };
}

/* ───────── compile to CSS ───────── */
const triple = (hex: string) => rgbOf(hex).join(' ');
/** CSS variable → value for one mode. Only validated hex colours and enum members reach this, so every value is `r g b` numbers, a fixed stack or a fixed length. */
export function cssVars(t: DesignTokens, mode: 'dark' | 'light'): Record<string, string> {
  const c = t[mode], g = t.brand.gold, r = t.brand.red, [rc, cc] = RADIUS_REM[t.radius];
  const v: Record<string, string> = {};
  for (const k of COLOR_KEYS) v[`--c-${k}`] = triple(c[k]);
  // brand scale as `r g b` triples (Tailwind's gold-300…700 and the gradients read these); the built-in values are the stylesheet fallbacks
  v['--hm-g300'] = triple(mix(g, '#FFFFFF', 0.25)); v['--hm-g400'] = triple(mix(g, '#FFFFFF', 0.12)); v['--hm-g500'] = triple(g);
  v['--hm-g600'] = triple(mix(g, '#000000', 0.15)); v['--hm-g700'] = triple(mix(g, '#000000', 0.33)); v['--hm-on-gold'] = onColor(g);
  v['--hm-red'] = triple(r); v['--hm-red-lo'] = triple(mix(r, '#000000', 0.18)); v['--hm-on-red'] = onColor(r);
  v['--hm-font'] = FONT_STACKS[t.font]; v['--hm-r-ctl'] = `${rc}rem`; v['--hm-r-card'] = `${cc}rem`;
  return v;
}
/** Style stylesheet for the whole page. Returns '' for the default tokens: the stylesheet's own values then apply untouched. */
export function compileCss(t: DesignTokens): string {
  if (sameTokens(t, DEFAULT_TOKENS)) return '';
  const block = (sel: string, vars: Record<string, string>) => `${sel}{${Object.entries(vars).map(([k, x]) => `${k}:${x}`).join(';')}}`;
  return [block("html[data-theme='dark']", cssVars(t, 'dark')), block("html[data-theme='light']", cssVars(t, 'light'))].join('\n');
}
/** Inline-style variables for a scoped preview (Design Lab / Brand Studio): the same values, applied to one container instead of the page. */
export const scopedStyle = (t: DesignTokens, mode: 'dark' | 'light'): Record<string, string> => cssVars(t, mode);

export const nameOf = (t: Pick<DesignTheme, 'name' | 'rev'>) => `${t.name} — المراجعة ${t.rev}`;
export const isUsable = (t: DesignTheme) => t.status === 'approved';

/**
 * The theme the app should render with. Whatever is stored (a tampered snapshot, an unapproved or retired id, malformed tokens) is never trusted:
 * anything that is not an approved, structurally valid theme falls back to the built-in default.
 */
export function resolveActive(themes: readonly DesignTheme[] | undefined, state: DesignState | undefined): { tokens: DesignTokens; identity: Identity; themeId: ID; fellBack: boolean } {
  const fallback = { tokens: DEFAULT_TOKENS, identity: DEFAULT_IDENTITY, themeId: DEFAULT_THEME_ID, fellBack: false };
  if (!state || state.activeId === DEFAULT_THEME_ID) return fallback;
  const t = themes?.find((x) => x.id === state.activeId);
  if (!t || t.status !== 'approved' || validateShape(t.tokens, t.identity).length > 0 || activationBlock(t) !== null) return { ...fallback, fellBack: true };
  return { tokens: t.tokens, identity: t.identity, themeId: t.id, fellBack: false };
}
/** What public pages may show of the identity: names, tagline and the allow-listed logo path — nothing about who approved it or its drafts. */
export function publicIdentityOf(identity: Identity): { orgName: string; unitName: string; tagline: string; logoPath: string; logoAlt: string } {
  const logo = LOGO_ASSETS.find((l) => l.id === identity.logo) ?? LOGO_ASSETS[0];
  return { orgName: identity.orgName, unitName: identity.unitName, tagline: identity.tagline, logoPath: logo.path, logoAlt: logo.alt };
}

/* ───────── official identity: an extra institutional approval ───────── */
/**
 * Fields that ARE the party's official identity. Changing any of them (relative to the built-in original) is not an ordinary design decision:
 * it needs `design.approve_official` from someone who took no part in the theme and is not its design approver, in addition to the normal approval.
 * Colours, fonts, radii, unit name and login texts are ordinary design choices.
 * Owner decision (batch 12): the protected set also covers the organisational affiliation and secretariat name, the official seals/marks and the official
 * affiliation texts on the site and printed material. Today these are carried by `orgName` (affiliation + secretariat), `tagline` (official affiliation text)
 * and `logo` (the only allow-listed marks). FAIL-SAFE: any identity field added later is official unless it is declared ordinary below, and a test enforces it.
 */
export const ORDINARY_IDENTITY_FIELDS = ['unitName', 'loginHeadline', 'loginSubtitle'] as const;
export const OFFICIAL_FIELDS = ['identity.orgName', 'identity.tagline', 'identity.logo', 'brand.gold', 'brand.red'] as const;
export type OfficialField = (typeof OFFICIAL_FIELDS)[number];
export const OFFICIAL_LABELS: Record<OfficialField, string> = { 'identity.orgName': 'اسم الجهة والأمانة (الانتساب التنظيمي)', 'identity.tagline': 'نص الانتساب الرسمي', 'identity.logo': 'الشعار والأختام والعلامات الرسمية', 'brand.gold': 'لون الهوية الأساسي', 'brand.red': 'لون التنبيه' };
const officialValue = (t: DesignTokens, i: Identity, f: OfficialField): string =>
  f === 'brand.gold' ? t.brand.gold.toUpperCase() : f === 'brand.red' ? t.brand.red.toUpperCase() : String(i[f.slice(9) as keyof Identity]);
/** Official fields whose value differs from the built-in original. Always measured against the original, never against a parent revision, so a chain of small steps cannot drift away from it. */
export function officialChanges(tokens: DesignTokens, identity: Identity): OfficialField[] {
  return OFFICIAL_FIELDS.filter((f) => officialValue(tokens, identity, f) !== officialValue(DEFAULT_TOKENS, DEFAULT_IDENTITY, f));
}
export const contributorsOf = (t: Pick<DesignTheme, 'createdBy' | 'submittedBy' | 'contributors'>): ID[] =>
  [...new Set([t.createdBy, ...(t.submittedBy ? [t.submittedBy] : []), ...(t.contributors ?? [])])];
/** Why this theme cannot go live yet (null when it can). The built-in original can always be restored. */
export function activationBlock(t: DesignTheme): string | null {
  if (t.status !== 'approved') return 'لا تُفعَّل إلا هوية معتمدة';
  if (t.builtin) return null;
  const changed = officialChanges(t.tokens, t.identity);
  if (changed.length === 0) return null;
  if (!t.officialApprovedBy) return `تغيّر الهوية الرسمية (${changed.map((f) => OFFICIAL_LABELS[f]).join('، ')}) ويلزم اعتماد مؤسسي إضافي قبل التفعيل`;
  if (contributorsOf(t).includes(t.officialApprovedBy) || t.officialApprovedBy === t.approvedBy) return 'الاعتماد المؤسسي غير صالح: صدر ممن شارك في الهوية أو اعتمدها';
  return null;
}
