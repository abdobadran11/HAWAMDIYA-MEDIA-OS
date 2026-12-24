import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEDUPE_MS, HISTORY_LIMIT, NOTE_LIMIT, cleanNote, nextStep, parseHistory, shouldRecord, summarize, trustStatus, type UpdateHistoryItem } from '@/core/updates';
import { parseVersionInfo } from '@/app/version';
import { RELEASE_NOTES } from '@/data/releaseNotes';

const T0 = '2026-12-20T10:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(T0) + ms).toISOString();
const item = (o: Partial<UpdateHistoryItem> = {}): UpdateHistoryItem => ({ at: T0, from: 'aaaaaaa', to: 'bbbbbbb', result: 'failed', ...o });

describe('parseHistory: what is stored on the device is untrusted', () => {
  it('keeps well-formed entries, newest first, and drops everything else', () => {
    const raw = [item({ at: at(0) }), item({ at: at(1000), result: 'applied' }), 5, null, 'x', { at: 'nope', from: 'a', to: 'b', result: 'applied' }, item({ result: 'weird' as never }), item({ from: 'a b' }), item({ from: 'x'.repeat(41) }), item({ to: 'a/../b' }), { ...item(), at: 12 }];
    const out = parseHistory(raw);
    expect(out.map((h) => h.result)).toEqual(['applied', 'failed']);
    expect(parseHistory({ not: 'array' })).toEqual([]); expect(parseHistory(undefined)).toEqual([]);
  });
  it('accepts an empty "to" (a failed check has no target) and caps the list', () => {
    expect(parseHistory([item({ to: '', result: 'check_failed' })])).toHaveLength(1);
    expect(parseHistory(Array.from({ length: 50 }, (_, i) => item({ at: at(i * 1000) })))).toHaveLength(HISTORY_LIMIT);
  });
  it('cleans notes on the way in (markup, URL query strings, length)', () => {
    const n = parseHistory([item({ note: '<img src=x onerror=1>خطأ GET https://x.test/v.json?token=abc123 فشل' })])[0]!.note!;
    expect(n).not.toContain('<'); expect(n).not.toContain('abc123'); expect(n).toContain('خطأ');
    expect(cleanNote('ا'.repeat(500))).toHaveLength(NOTE_LIMIT);
    expect(parseHistory([item({ note: '   ' })])[0]!.note).toBeUndefined();
  });
  it('old stored entries (before the failed-check kind existed) still parse', () => { expect(parseHistory([{ at: T0, from: 'aaaaaaa', to: 'bbbbbbb', result: 'applied' }])).toHaveLength(1); });
});

describe('shouldRecord: one outage is one line, not one line every 30 minutes', () => {
  const failed = item({ result: 'check_failed', to: '', note: 'version.json: HTTP 500' });
  it('drops an identical failure inside the window and records it again after the window', () => {
    expect(shouldRecord([failed], { ...failed, at: at(30 * 60_000) })).toBe(false);
    expect(shouldRecord([failed], { ...failed, at: at(DEDUPE_MS + 1) })).toBe(true);
  });
  it('a different message, a different result, or an applied/postponed entry is always recorded', () => {
    expect(shouldRecord([failed], { ...failed, at: at(1000), note: 'version.json: HTTP 404' })).toBe(true);
    expect(shouldRecord([failed], { ...failed, at: at(1000), result: 'failed' })).toBe(true);
    expect(shouldRecord([failed], item({ at: at(1000), result: 'applied' }))).toBe(true);
    expect(shouldRecord([item({ result: 'applied' })], item({ result: 'applied' }))).toBe(true);
    expect(shouldRecord([item({ result: 'postponed' })], item({ result: 'postponed' }))).toBe(true);
  });
});

describe('summarize / nextStep', () => {
  it('counts every kind and finds the latest failure', () => {
    const h = [item({ result: 'applied' }), item({ result: 'check_failed', to: '', note: 'x' }), item({ result: 'failed', note: 'y' }), item({ result: 'postponed' })];
    expect(summarize(h)).toMatchObject({ applied: 1, failed: 1, checkFailed: 1, postponed: 1, lastFailure: { note: 'x' } });
    expect(summarize([]).lastFailure).toBeUndefined();
  });
  it('tells a person what to do and never says data was lost', () => {
    for (const r of ['check_failed', 'failed'] as const) { const t = nextStep(item({ result: r })); expect(t).toMatch(/تحقق الآن/); expect(t).not.toMatch(/فُقدت بياناتك|ضاعت/); }
    expect(nextStep(item({ result: 'applied' }))).toBe('');
  });
});

describe('trustStatus: a release is never called signed without a signature, and never "verified" by the browser', () => {
  it('no published build → unknown; no signature → unsigned, with the reason (the owner has not generated the key)', () => {
    expect(trustStatus(null).level).toBe('unsigned');
    const t = trustStatus({}); expect(t).toMatchObject({ level: 'unsigned', label: 'غير موقَّع' }); expect(t.detail).toMatch(/المالك/);
  });
  it('a declared signature is shown as declared, not as verified', () => {
    const t = trustStatus({ signature: { keyId: 'abcdef0123456789' } });
    expect(t).toMatchObject({ level: 'declared', keyId: 'abcdef0123456789' }); expect(t.label).not.toMatch(/موثَّق|محقَّق|تم التحقق/); expect(t.detail).toMatch(/المتصفح لا يتحقق/);
  });
  it('version.json: a malformed signature is ignored, never trusted', () => {
    const base = { version: '2.0.0-preview.1', appCommit: 'abc1234', channel: 'preview' };
    expect(parseVersionInfo(base)?.signature).toBeUndefined();
    expect(parseVersionInfo({ ...base, signature: { keyId: 'zz<script>' } })?.signature).toBeUndefined();
    expect(parseVersionInfo({ ...base, signature: 'yes' })?.signature).toBeUndefined();
    expect(parseVersionInfo({ ...base, signature: { keyId: 'abcdef0123456789' } })?.signature).toEqual({ keyId: 'abcdef0123456789' });
  });
});

describe('the release log covers the whole history in CHANGELOG.md', () => {
  const log = readFileSync(resolve(process.cwd(), '..', 'docs', 'CHANGELOG.md'), 'utf8');
  const heads = [...log.matchAll(/^## .*?(?:ال)?دفعة (\d+)(?: \((أ|ب|ج)\))?/gmu)].map((m) => `${m[1]}${m[2] ? ({ أ: 'a', ب: 'b', ج: 'c' } as const)[m[2] as 'أ'] : ''}`);
  it('has at least one note for every batch heading found there', () => {
    expect(heads.length).toBeGreaterThan(15);
    const have = (id: string) => RELEASE_NOTES.some((n) => n.batch === id || n.batch.startsWith(`${id}-`));
    expect(heads.filter((h) => !have(h))).toEqual([]);
  });
  it('lists batches newest first, ending with the foundation, and each states a PR for the early ones', () => {
    expect(Number.parseInt(RELEASE_NOTES[0]!.batch, 10)).toBeGreaterThanOrEqual(16); expect(RELEASE_NOTES.at(-1)!.batch).toBe('1');
    for (const b of ['1', '2', '3', '4', '6', '7', '8a', '10b']) expect(RELEASE_NOTES.find((n) => n.batch === b)!.pr, b).toBeGreaterThan(0);
  });
  it('never says a release was signed or applied to production', () => {
    const all = RELEASE_NOTES.flatMap((n) => [n.title, ...n.highlights]).join('\n');
    expect(all).not.toMatch(/(تم|جرى|جرت) (التوقيع|تطبيق)/); expect(all).not.toMatch(/طُبِّق\w* على (قاعدة )?الإنتاج/);
  });
});
