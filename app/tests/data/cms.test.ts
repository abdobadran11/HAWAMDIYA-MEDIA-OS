import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeActions } from '@/data/actions';
import { Store } from '@/data/store';
import { previewContent, publicBreaking, publicContent, publicFacets } from '@/data/selectors';
import { MAX_PINNED, isMaterialChange, normaliseTags, validateContent } from '@/core/content';
import { parseMediaLink } from '@/core/links';

const NOW = new Date('2026-12-17T10:00:00Z');
const mk = () => { const st = new Store({ now: NOW }); return { st, act: makeActions(st) }; };
type Act = ReturnType<typeof makeActions>;
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());
const as = (act: Act, id: string) => act.demo.switchTo(id);
const base = { type: 'news' as const, title: 'عنوان اختباري', summary: 'ملخص', body: 'نص' };
/** writer drafts → submits → media head approves → media head publishes */
function publish(act: Act, over: Partial<Parameters<Act['content']['create']>[0]> = {}) {
  as(act, 'u_cw'); const c = act.content.create({ ...base, ...over });
  act.content.move(c.id, 'in_review');
  as(act, 'u_mh'); act.content.move(c.id, 'approved'); act.content.move(c.id, 'published');
  return c.id;
}
const get = (st: Store, id: string) => st.db.content.find((c) => c.id === id)!;

describe('validation (shared by UI, actions and mirrored in SQL)', () => {
  const ok = { type: 'news' as const, title: 'عنوان', summary: '', body: '', category: 'general' as const, tags: [], media: [] };
  it('accepts a minimal item and rejects bad titles, HTML, unknown type/category', () => {
    expect(validateContent(ok)).toBeNull();
    expect(validateContent({ ...ok, title: 'ab' })).toMatch(/العنوان/);
    expect(validateContent({ ...ok, title: 'x'.repeat(161) })).toMatch(/أطول/);
    expect(validateContent({ ...ok, body: 'نص <script>alert(1)</script>' })).toMatch(/HTML/);
    expect(validateContent({ ...ok, summary: '[x](javascript:alert(1))' })).toMatch(/HTML|برمجية/);
    expect(validateContent({ ...ok, type: 'nope' as never })).toMatch(/نوع/);
    expect(validateContent({ ...ok, category: 'nope' as never })).toMatch(/التصنيف/);
  });
  it('tags: count, length, duplicates, markup; normaliseTags splits Arabic and Latin commas and de-duplicates', () => {
    expect(validateContent({ ...ok, tags: Array.from({ length: 9 }, (_, i) => `وسم${i}`) })).toMatch(/حتى 8/);
    expect(validateContent({ ...ok, tags: ['a'] })).toMatch(/الوسم/);
    expect(validateContent({ ...ok, tags: ['x'.repeat(31)] })).toMatch(/الوسم/);
    expect(validateContent({ ...ok, tags: ['مكرر', 'مكرر'] })).toMatch(/مكرر/);
    expect(validateContent({ ...ok, tags: ['<b>x</b>'] })).toMatch(/HTML/);
    expect(normaliseTags('أ١، ب٢, أ١\n ج٣ ')).toEqual(['أ١', 'ب٢', 'ج٣']);
  });
  it('covers: only brand/icon assets or the project storage; no traversal, no third-party hosts', () => {
    expect(validateContent({ ...ok, cover: 'brand/cover.jpg' })).toBeNull();
    for (const bad of ['https://evil.example/x.jpg', 'brand/../secret.png', '//cdn.example/x.png', 'javascript:alert(1)', 'brand/x.exe', 'data:image/png;base64,AAAA']) expect(validateContent({ ...ok, cover: bad }), bad).toMatch(/الغلاف/);
  });
  it('video/reel need a video link; documents need a Drive link; invalid or too many links are refused', () => {
    const yt = parseMediaLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); const drive = parseMediaLink('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view');
    expect(validateContent({ ...ok, type: 'reel' })).toMatch(/فيديو/);
    expect(validateContent({ ...ok, type: 'reel', media: [yt] })).toBeNull();
    expect(validateContent({ ...ok, type: 'document', media: [yt] })).toMatch(/Drive/);
    expect(validateContent({ ...ok, type: 'document', media: [drive] })).toBeNull();
    expect(validateContent({ ...ok, media: [parseMediaLink('http://insecure.example/x')] })).toMatch(/رابط غير صالح/);
    expect(validateContent({ ...ok, media: Array.from({ length: 11 }, () => yt) })).toMatch(/حتى 10/);
  });
});

describe('creating and editing', () => {
  it('every content type can be created as a draft with category, tags and cover; the author is the actor', () => {
    const { act } = mk(); as(act, 'u_cw');
    const yt = 'https://www.youtube.com/shorts/ZZZZZZZZZZZ'; const drive = 'https://drive.google.com/file/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa987654/view';
    const cases: [string, string[]][] = [['news', []], ['article', []], ['announcement', []], ['press_release', []], ['initiative', []], ['event', []], ['photo', []], ['album', []], ['video', ['https://www.youtube.com/watch?v=abcdefghijk']], ['reel', [yt]], ['document', [drive]]];
    for (const [type, links] of cases) {
      const c = act.content.create({ ...base, type: type as never, title: `عنوان ${type}`, links, category: 'initiatives', tags: ['وسم١', 'وسم٢'], cover: 'brand/logo.jpg' });
      expect(c.status).toBe('draft'); expect(c.pinned).toBe(false); expect(c.breaking).toBe(false); expect(c.category).toBe('initiatives'); expect(c.tags).toEqual(['وسم١', 'وسم٢']);
    }
  });
  it('needs content.write; invalid input is refused with the same rules as the validator', () => {
    const { act } = mk();
    as(act, 'u_tr'); expect(() => act.content.create(base)).toThrow(/غير مصرح/);
    as(act, 'u_cw');
    expect(() => act.content.create({ ...base, cover: 'https://evil.example/a.jpg' })).toThrow(/الغلاف/);
    expect(() => act.content.create({ ...base, body: '<img src=x onerror=alert(1)>' })).toThrow(/HTML/);
    expect(() => act.content.create({ ...base, type: 'reel' })).toThrow(/فيديو/);
  });
  it('multiple Facebook/Drive/YouTube links are kept; the same link cannot be registered twice (within or across items)', () => {
    const { act } = mk(); as(act, 'u_cw');
    const links = ['https://drive.google.com/file/d/1AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1/view', 'https://drive.google.com/drive/folders/1BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB2', 'https://www.youtube.com/watch?v=zzzzzzzzzzz'];
    const c = act.content.create({ ...base, links });
    expect(c.media.map((m) => m.kind)).toEqual(['google_drive_file', 'google_drive_folder', 'youtube_video']);
    expect(() => act.content.create({ ...base, title: 'آخر', links: [links[0]] })).toThrow(/مكرر/);
    expect(() => act.content.create({ ...base, title: 'ثالث', links: [links[2], links[2]] })).toThrow(/مكرر/);
    expect(() => act.content.edit(c.id, { links })).not.toThrow(); // re-saving its own links is fine
  });
  it('content from Drive, Google documents and external links goes through review, approval and publication; the public sees links and previews, never the author guidance or an unreviewed change', () => {
    const ID = '1AbCdEfGhIjKlMnOpQr';
    const { st, act } = mk();
    const id = publish(act, { type: 'document', title: 'ملف ختامي بروابط متنوعة', links: [`https://drive.google.com/drive/folders/${ID}?usp=sharing`, `https://docs.google.com/document/d/${ID}/edit`, 'https://example.org/files/report.pdf?utm_source=x'] });
    const pub = publicContent(st.db, ['document'], NOW).find((c) => c.id === id)!;
    expect(pub.media.map((m) => m.kind)).toEqual(['google_drive_folder', 'google_doc', 'external_link']);
    expect(pub.media[0]).toMatchObject({ embedUrl: `https://drive.google.com/embeddedfolderview?id=${ID}#list`, url: `https://drive.google.com/drive/folders/${ID}` });
    expect(pub.media[2]).toMatchObject({ url: 'https://example.org/files/report.pdf', externalType: 'document', embeddable: false });
    expect(JSON.stringify(pub)).not.toMatch(/أي شخص لديه الرابط/);                 // advice is computed in the editor only, never stored or published
    // swapping a folder for another file is a material change: the approval falls and the item leaves the public site until re-approved
    as(act, 'u_cw'); act.content.edit(id, { links: [`https://drive.google.com/file/d/${ID}/view`] });
    expect(get(st, id).status).not.toBe('published'); expect(publicContent(st.db, ['document'], NOW).some((c) => c.id === id)).toBe(false);
    // the same Drive file written another way is the same file: it cannot be registered again elsewhere
    expect(() => act.content.create({ ...base, title: 'نسخة ثانية', links: [`https://drive.google.com/open?id=${ID}`] })).toThrow(/مكرر/);
  });
  it('non-material edits (tags, category) keep an approved/published item live; material edits return it to review and drop its emphasis', () => {
    const { st, act } = mk(); const id = publish(act);
    as(act, 'u_cw'); act.content.edit(id, { tags: ['جديد'], category: 'events' });
    expect(get(st, id).status).toBe('published'); expect(get(st, id).tags).toEqual(['جديد']);
    as(act, 'u_mh'); act.content.setFlags(id, { pinned: true, breaking: true });
    as(act, 'u_cw'); act.content.edit(id, { body: 'نص مختلف جوهريًا' });
    const c = get(st, id);
    expect(c.status).toBe('in_review'); expect(c.pinned).toBe(false); expect(c.breaking).toBe(false);
    expect(publicContent(st.db, ['news']).some((x) => x.id === id)).toBe(false);   // no longer public while under review
  });
  it('isMaterialChange compares real differences, not just presence', () => {
    const { st } = mk(); const c = st.db.content[0];
    expect(isMaterialChange(c, { title: c.title, summary: c.summary, body: c.body })).toBe(false);
    expect(isMaterialChange(c, { title: c.title + ' ' })).toBe(true);
    expect(isMaterialChange(c, { cover: 'brand/logo.jpg' })).toBe(true);
  });
});

describe('review → approve → publish stays intact', () => {
  it('nobody approves their own content; publishing needs an approved item; unpublish and republish go through approval again', () => {
    const { st, act } = mk(); as(act, 'u_mh');
    const c = act.content.create(base); act.content.move(c.id, 'in_review');
    expect(() => act.content.move(c.id, 'approved')).toThrow(/بنفسك/);
    as(act, 'u_cw'); expect(() => act.content.move(c.id, 'published')).toThrow(/غير مسموح/);
    as(act, 'u_sg'); act.content.move(c.id, 'approved');
    as(act, 'u_mh'); act.content.move(c.id, 'published');
    expect(publicContent(st.db, ['news']).some((x) => x.id === c.id)).toBe(true);
    act.content.move(c.id, 'unpublished');
    expect(publicContent(st.db, ['news']).some((x) => x.id === c.id)).toBe(false);
    expect(() => act.content.move(c.id, 'published')).toThrow(/غير مسموح/);
    as(act, 'u_sg'); act.content.move(c.id, 'approved'); as(act, 'u_mh'); act.content.move(c.id, 'published');
    expect(get(st, c.id).status).toBe('published');
  });
  it('scheduling requires a future time; the item becomes public only when the time comes', () => {
    const { st, act } = mk(); as(act, 'u_cw'); const c = act.content.create(base); act.content.move(c.id, 'in_review');
    as(act, 'u_mh'); act.content.move(c.id, 'approved');
    expect(() => act.content.move(c.id, 'scheduled', new Date(NOW.getTime() - 1000).toISOString())).toThrow(/المستقبل/);
    act.content.move(c.id, 'scheduled', new Date(NOW.getTime() + 3600e3).toISOString());
    expect(publicContent(st.db, ['news']).some((x) => x.id === c.id)).toBe(false);
    expect(publicContent(st.db, ['news'], new Date(NOW.getTime() + 7200e3)).some((x) => x.id === c.id)).toBe(true);
  });
});

describe('pinned and breaking', () => {
  it('only content.publish may set them; writers, trainees and even reviewers without publish cannot', () => {
    const { act } = mk(); const id = publish(act);
    for (const who of ['u_cw', 'u_tr', 'u_m1', 'u_sg']) { as(act, who); expect(() => act.content.setFlags(id, { pinned: true }), who).toThrow(/غير مصرح/); }
    as(act, 'u_mh'); expect(() => act.content.setFlags(id, { pinned: true, breaking: true })).not.toThrow();
  });
  it('drafts and in-review items cannot be pinned; breaking is for news-like types only', () => {
    const { act } = mk(); as(act, 'u_cw'); const d = act.content.create(base);
    as(act, 'u_mh'); expect(() => act.content.setFlags(d.id, { pinned: true })).toThrow(/المعتمد أو المنشور/);
    const alb = publish(act, { type: 'album', title: 'ألبوم اختباري' });
    as(act, 'u_mh'); expect(() => act.content.setFlags(alb, { breaking: true })).toThrow(/عاجل/);
    expect(() => act.content.setFlags(alb, { pinned: true })).not.toThrow();
  });
  it(`at most ${MAX_PINNED} public items can be pinned at once`, () => {
    const { st, act } = mk();
    for (const c of st.db.content) if (c.pinned) c.pinned = false;
    const ids = Array.from({ length: MAX_PINNED + 1 }, (_, i) => publish(act, { title: `مثبّت رقم ${i}` }));
    as(act, 'u_mh');
    ids.slice(0, MAX_PINNED).forEach((id) => act.content.setFlags(id, { pinned: true }));
    expect(() => act.content.setFlags(ids[MAX_PINNED], { pinned: true })).toThrow(/الحد الأقصى/);
    act.content.setFlags(ids[0], { pinned: false });
    expect(() => act.content.setFlags(ids[MAX_PINNED], { pinned: true })).not.toThrow();
  });
  it('withdrawing (unpublish) clears the emphasis; pinned items sort first on the public list; breaking feeds the public strip', () => {
    const { st, act } = mk(); const a = publish(act, { title: 'خبر أول' }); const b = publish(act, { title: 'خبر ثان' });
    as(act, 'u_mh'); act.content.setFlags(a, { pinned: true, breaking: true });
    const list = publicContent(st.db, ['news']);
    expect(list.findIndex((x) => x.id === a)).toBeLessThan(list.findIndex((x) => x.id === b));
    expect(publicBreaking(st.db).some((x) => x.id === a)).toBe(true);
    act.content.move(a, 'unpublished');
    expect(get(st, a).pinned).toBe(false); expect(get(st, a).breaking).toBe(false);
    expect(publicBreaking(st.db).some((x) => x.id === a)).toBe(false);
  });
});

describe('public exposure', () => {
  it('the public shape has no author, approval, revisions or status; drafts and in-review items never appear', () => {
    const { st, act } = mk(); as(act, 'u_cw'); const d = act.content.create({ ...base, title: 'مسودة سرية' });
    const pub = publicContent(st.db, ['news', 'announcement', 'article', 'press_release', 'initiative', 'reel', 'document', 'event', 'photo', 'album', 'video']);
    expect(pub.some((x) => x.id === d.id)).toBe(false);
    for (const p of pub) for (const k of ['author', 'approvalId', 'revisions', 'status', 'createdAt', 'updatedAt', 'relatedEventIds']) expect(Object.keys(p), k).not.toContain(k);
  });
  it('related events appear only when the event itself is public (an unapproved or internal event is never named)', () => {
    const { st, act } = mk(); as(act, 'u_cw');
    const open = st.db.calendar.find((e) => e.isPublic && !e.requiresApproval)!; const hidden = st.db.calendar.find((e) => !e.isPublic)!;
    const id = publish(act, { relatedEventIds: [open.id, hidden.id] });
    const p = publicContent(st.db, ['news']).find((x) => x.id === id)!;
    expect(p.relatedEvents.map((e) => e.id)).toEqual([open.id]);
    expect(JSON.stringify(p)).not.toContain(hidden.title);
  });
  it('the internal preview shows an unpublished draft exactly as the public shape, but is not reachable through the public selectors', () => {
    const { st, act } = mk(); as(act, 'u_cw'); const d = act.content.create({ ...base, tags: ['معاينة'] });
    const pv = previewContent(st.db, get(st, d.id));
    expect(pv.title).toBe(d.title); expect(pv.tags).toEqual(['معاينة']);
    expect(publicContent(st.db, ['news']).some((x) => x.id === d.id)).toBe(false);
  });
  it('facets list only categories and tags of PUBLIC items', () => {
    const { st, act } = mk(); as(act, 'u_cw'); act.content.create({ ...base, tags: ['لا-يظهر'], category: 'training' });
    const f = publicFacets(publicContent(st.db, ['news', 'announcement', 'article', 'press_release', 'initiative']));
    expect(f.tags).not.toContain('لا-يظهر'); expect(f.cats).not.toContain('training');
  });
  it('the demo seed shows every new type publicly, with a pinned item and a breaking item', () => {
    const { st } = mk();
    const all = publicContent(st.db, ['news', 'article', 'photo', 'video', 'announcement', 'event', 'album', 'press_release', 'initiative', 'reel', 'document']);
    for (const t of ['press_release', 'initiative', 'reel', 'document']) expect(all.some((c) => c.type === t), t).toBe(true);
    expect(all.some((c) => c.pinned)).toBe(true); expect(publicBreaking(st.db).length).toBeGreaterThan(0);
  });
});
