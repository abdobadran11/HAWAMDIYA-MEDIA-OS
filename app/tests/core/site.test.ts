import { describe, expect, it } from 'vitest';
import { bannerLive, defaultSiteConfig, moveSection, toPublicBanner, validateBanner, type Banner } from '@/core/site';

const base = { kind: 'text' as const, title: 'عنوان', text: 'نص', durationMs: 6000 };
const banner = (p: Partial<Banner> = {}): Banner => ({
  id: 'b1', kind: 'text', title: 't', text: '', active: true, durationMs: 6000, transition: 'fade', showOn: 'all', status: 'approved', revisions: [], ...p,
});

describe('validateBanner', () => {
  it('accepts a plain text banner', () => expect(validateBanner(base)).toBeNull());
  it('requires a title', () => expect(validateBanner({ ...base, title: '  ' })).toMatch(/العنوان/));
  it('rejects HTML and script-like text', () => {
    expect(validateBanner({ ...base, text: '<img src=x onerror=alert(1)>' })).toMatch(/HTML/);
    expect(validateBanner({ ...base, title: 'javascript:alert(1)' })).toMatch(/HTML/);
  });
  it('requires an image for image banners and restricts its path', () => {
    expect(validateBanner({ ...base, kind: 'image' })).toMatch(/صورة/);
    expect(validateBanner({ ...base, kind: 'image', image: 'javascript:alert(1)' })).toMatch(/غير مسموح/);
    expect(validateBanner({ ...base, kind: 'image', image: 'brand/cover.jpg' })).toBeNull();
    expect(validateBanner({ ...base, kind: 'image', image: 'https://tracker.example/pixel.png' })).toMatch(/غير مسموح/);
    expect(validateBanner({ ...base, kind: 'image', image: 'brand/../../etc/passwd.png' })).toMatch(/غير مسموح/); // no path traversal
    expect(validateBanner({ ...base, kind: 'image', image: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/media/b.png' })).toBeNull();
  });
  it('requires an embeddable video link for video banners', () => {
    expect(validateBanner({ ...base, kind: 'video', mediaUrl: 'https://evil.example/x.mp4' })).not.toBeNull();
    expect(validateBanner({ ...base, kind: 'video', mediaUrl: 'https://youtu.be/bbbbbbbbbbb' })).toBeNull();
  });
  it('limits duration and checks the schedule order', () => {
    expect(validateBanner({ ...base, durationMs: 500 })).toMatch(/مدة/);
    expect(validateBanner({ ...base, durationMs: 60000 })).toMatch(/مدة/);
    expect(validateBanner({ ...base, startAt: '2026-12-02T00:00:00Z', endAt: '2026-12-01T00:00:00Z' })).toMatch(/نهاية/);
  });
});

describe('bannerLive', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  it('is live only when approved, active and in window', () => {
    expect(bannerLive(banner(), now)).toBe(true);
    expect(bannerLive(banner({ status: 'draft' }), now)).toBe(false);
    expect(bannerLive(banner({ status: 'in_review' }), now)).toBe(false);
    expect(bannerLive(banner({ active: false }), now)).toBe(false);
    expect(bannerLive(banner({ startAt: '2026-12-18T00:00:00Z' }), now)).toBe(false);
    expect(bannerLive(banner({ endAt: '2026-12-17T09:00:00Z' }), now)).toBe(false);
    expect(bannerLive(banner({ startAt: '2026-12-01T00:00:00Z', endAt: '2026-12-31T00:00:00Z' }), now)).toBe(true);
  });
});

describe('public shape and sections', () => {
  it('toPublicBanner leaks no review or author fields', () => {
    const p = toPublicBanner(banner({ submittedBy: 'u1', approvedBy: 'u2', revisions: [{ at: 'x', by: 'u1', note: 'n' }], link: { type: 'news', id: 'n1' } }));
    expect(Object.keys(p)).not.toEqual(expect.arrayContaining(['submittedBy', 'approvedBy', 'revisions', 'status']));
    expect(p.linkTo).toBe('/news/n1');
  });
  it('moveSection swaps neighbours and ignores out-of-range moves', () => {
    const s = defaultSiteConfig('2026-12-17T00:00:00Z').sections;
    expect(moveSection(s, s[1].id, -1)[0].id).toBe(s[1].id);
    expect(moveSection(s, s[0].id, -1)).toBe(s);
    expect(moveSection(s, s[s.length - 1].id, 1)).toBe(s);
  });
  it('all counters start hidden', () => expect(defaultSiteConfig('x').counters.every((c) => !c.visible)).toBe(true));
});
