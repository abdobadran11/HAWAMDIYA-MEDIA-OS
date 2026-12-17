import { describe, expect, it } from 'vitest';
import { makeActions } from '@/data/actions';
import { Store } from '@/data/store';
import { publicSite } from '@/data/selectors';

const NOW = new Date('2026-12-17T10:00:00Z');
const mk = () => { const st = new Store({ now: NOW }); return { st, act: makeActions(st) }; };
const draft = { kind: 'text' as const, title: 'بنر اختبار', text: 'نص' };

describe('site actions — permissions', () => {
  it('requires site.manage for every mutation', () => {
    const { act } = mk();
    act.demo.switchTo('u_tr');
    expect(() => act.site.setSection('news', false)).toThrow(/غير مصرح/);
    expect(() => act.site.moveSection('news', -1)).toThrow(/غير مصرح/);
    expect(() => act.site.setCounter('news', true)).toThrow(/غير مصرح/);
    expect(() => act.site.setAutoplay(false)).toThrow(/غير مصرح/);
    expect(() => act.site.saveBanner(draft)).toThrow(/غير مصرح/);
    expect(() => act.site.submitBanner('bn_4')).toThrow(/غير مصرح/);
    expect(() => act.site.deleteBanner('bn_4')).toThrow(/غير مصرح/);
  });
  it('lets the media head manage sections and counters', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    act.site.setSection('events', false);
    expect(st.db.site.sections.find((s) => s.id === 'events')?.visible).toBe(false);
    act.site.setCounter('news', false);
    expect(st.db.site.counters.find((c) => c.key === 'news')?.visible).toBe(false);
    expect(st.db.audit.some((a) => a.action === 'site_section')).toBe(true);
  });
});

describe('banner approval workflow', () => {
  it('a new banner is a draft and invisible to the public until approved by someone else', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    const b = act.site.saveBanner(draft);
    expect(b.status).toBe('draft');
    expect(publicSite(st.db, NOW).banners.map((x) => x.id)).not.toContain(b.id);
    act.site.submitBanner(b.id);
    expect(publicSite(st.db, NOW).banners.map((x) => x.id)).not.toContain(b.id);
    expect(() => act.site.approveBanner(b.id)).toThrow(/بنفسك/);
    act.demo.switchTo('u_sg');
    act.site.approveBanner(b.id);
    expect(publicSite(st.db, NOW).banners.map((x) => x.id)).toContain(b.id);
  });
  it('editing an approved banner drops it back to draft and hides it', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    const live = st.db.site.banners.find((b) => b.status === 'approved' && b.kind !== 'ticker' && b.active)!;
    expect(publicSite(st.db, NOW).banners.map((x) => x.id)).toContain(live.id);
    act.site.saveBanner({ ...live, title: 'عنوان معدّل' });
    expect(st.db.site.banners.find((b) => b.id === live.id)?.status).toBe('draft');
    expect(publicSite(st.db, NOW).banners.map((x) => x.id)).not.toContain(live.id);
  });
  it('a return needs a reason and sends the banner back to draft', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    const b = act.site.saveBanner(draft);
    act.site.submitBanner(b.id);
    act.demo.switchTo('u_sg');
    expect(() => act.site.approveBanner(b.id, false)).toThrow(/سبب الإرجاع/);
    act.site.approveBanner(b.id, false, 'عدّل الصياغة');
    expect(st.db.site.banners.find((x) => x.id === b.id)?.status).toBe('draft');
  });
  it('only content.approve holders can approve', () => {
    const { act } = mk();
    act.demo.switchTo('u_tr');
    expect(() => act.site.approveBanner('bn_3')).toThrow(/غير مصرح/);
  });
  it('rejects unsafe text in the action layer too', () => {
    const { act } = mk();
    act.demo.switchTo('u_mh');
    expect(() => act.site.saveBanner({ ...draft, text: '<script>alert(1)</script>' })).toThrow(/HTML/);
  });
});

describe('publicSite selector', () => {
  it('exposes only live banners (not drafts, in-review or expired)', () => {
    const { st } = mk();
    const ids = [...publicSite(st.db, NOW).banners, ...publicSite(st.db, NOW).ticker].map((b) => b.id);
    expect(ids).not.toContain('bn_3'); // in_review
    expect(ids).not.toContain('bn_4'); // draft
    expect(ids).not.toContain('bn_5'); // approved but expired
    expect(ids).toContain('bn_1');
  });
  it('never carries review metadata', () => {
    const { st } = mk();
    expect(JSON.stringify(publicSite(st.db, NOW))).not.toMatch(/submittedBy|approvedBy|revisions|u_mh/);
  });
  it('flags collector-backed counters as synthetic and content counters as real', () => {
    const { st } = mk();
    const c = publicSite(st.db, NOW).counters;
    expect(c.find((x) => x.key === 'visits')?.synthetic).toBe(true);
    expect(c.find((x) => x.key === 'news')?.synthetic).toBe(false);
  });
  it('hides a section once switched off', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    act.site.setSection('news', false);
    expect(publicSite(st.db, NOW).sections).not.toContain('news');
  });
});

describe('banner ordering, activation and schedule', () => {
  it('reordering changes the public order; first/last moves are no-ops', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    const before = publicSite(st.db, NOW).banners.map((b) => b.id);
    expect(before.length).toBeGreaterThan(1);
    act.site.moveBanner(before[0], 1);
    const after = publicSite(st.db, NOW).banners.map((b) => b.id);
    expect(after[0]).not.toBe(before[0]);
    expect([...after].sort()).toEqual([...before].sort());
    const first = st.db.site.banners[0].id;
    act.site.moveBanner(first, -1);
    expect(st.db.site.banners[0].id).toBe(first);
  });
  it('deactivating hides a live banner at once and reactivating restores it', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    act.site.setBannerActive('bn_1', false);
    expect(publicSite(st.db, NOW).banners.map((b) => b.id)).not.toContain('bn_1');
    act.site.setBannerActive('bn_1', true);
    expect(publicSite(st.db, NOW).banners.map((b) => b.id)).toContain('bn_1');
  });
  it('a scheduled banner appears only inside its window', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    const b = act.site.saveBanner({ kind: 'text', title: 'مجدول', text: '', startAt: '2026-12-20T00:00:00Z', endAt: '2026-12-25T00:00:00Z' });
    act.site.submitBanner(b.id);
    act.demo.switchTo('u_sg');
    act.site.approveBanner(b.id);
    const at = (d: string) => publicSite(st.db, new Date(d)).banners.map((x) => x.id);
    expect(at('2026-12-19T23:59:00Z')).not.toContain(b.id);
    expect(at('2026-12-22T00:00:00Z')).toContain(b.id);
    expect(at('2026-12-25T00:00:01Z')).not.toContain(b.id);
  });
  it('delete removes it everywhere', () => {
    const { st, act } = mk();
    act.demo.switchTo('u_mh');
    act.site.deleteBanner('bn_1');
    expect(st.db.site.banners.some((b) => b.id === 'bn_1')).toBe(false);
  });
});
