// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, seedUsers, U, type Harness } from './harness';

let h: Harness;
type W = keyof typeof U;
const put = (who: W, id: string, data: Record<string, unknown>) =>
  h.q('authenticated', U[who], `insert into public.app_docs (collection, id, data) values ('content', $1, $2::jsonb)`, [id, JSON.stringify(data)]);
const patch = (who: W, id: string, data: Record<string, unknown>) =>
  h.q('authenticated', U[who], `update public.app_docs set data = data || $2::jsonb where collection = 'content' and id = $1 returning id`, [id, JSON.stringify(data)]);
const field = async (id: string, k: string) => (await h.owner(`select data->>$2 v from public.app_docs where collection='content' and id=$1`, [id, k]))[0]?.v as string | undefined;
const base = { type: 'news', title: 'عنوان اختباري', summary: 'ملخص', body: 'نص', status: 'draft' };
/** an approved publish request (requested by pb, decided by mh) so that publishing is allowed on top of the permission */
async function approvedRequest(subject: string) {
  const rid = (await h.q('authenticated', U.pb, `select public.request_approval('publish', 'نشر', 'content', $1) as id`, [subject])).rows[0].id as string;
  expect((await h.q('authenticated', U.mh, `select public.decide_approval($1, 'approve', '')`, [rid])).error).toBeUndefined();
  return rid;
}
/** pb drafts, mh approves, pb publishes. Returns the request id. */
async function publishAs(id: string, extra: Record<string, unknown> = {}) {
  const rid = await approvedRequest(id);
  expect((await put('pb', id, { ...base, ...extra })).error).toBeUndefined();
  expect((await patch('pb', id, { status: 'in_review', approvalId: rid })).error).toBeUndefined();
  expect((await patch('mh', id, { status: 'approved' })).error).toBeUndefined();
  expect((await patch('pb', id, { status: 'published' })).error).toBeUndefined();
  return rid;
}

beforeAll(async () => { h = await makeDb(); await seedUsers(h); });

describe('0010 field validation (direct SQL, not the UI)', () => {
  it('accepts a well-formed item with the new fields', async () => {
    expect((await put('pb', 'v_ok', { ...base, category: 'initiatives', tags: ['وسم١', 'وسم٢'], cover: 'brand/cover.jpg', pinned: false, breaking: false, relatedEventIds: ['cal_1'], media: [{ kind: 'google_drive_file', url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', embedUrl: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/preview' }] })).error).toBeUndefined();
  });
  it('rejects bad titles, unknown types and categories, oversized text and markup', async () => {
    const bad: [string, Record<string, unknown>, RegExp][] = [
      ['v_t1', { title: 'ab' }, /title/], ['v_t2', { title: 'x'.repeat(161) }, /title/], ['v_ty', { type: 'weird' }, /type/], ['v_c', { category: 'weird' }, /category/],
      ['v_s', { summary: 'x'.repeat(401) }, /too long/], ['v_b', { body: 'x'.repeat(20001) }, /too long/],
      ['v_h1', { body: 'a <script>alert(1)</script>' }, /markup/], ['v_h2', { summary: 'javascript:alert(1)' }, /markup/], ['v_h3', { title: 'خبر <img src=x onerror=1>' }, /markup/],
    ];
    for (const [id, d, re] of bad) expect((await put('pb', id, { ...base, ...d })).error, id).toMatch(re);
  });
  it('rejects bad tags (count, length, duplicates, markup, non-array)', async () => {
    expect((await put('pb', 'g1', { ...base, tags: Array.from({ length: 9 }, (_, i) => `وسم${i}`) })).error).toMatch(/at most 8/);
    expect((await put('pb', 'g2', { ...base, tags: ['x'] })).error).toMatch(/2-30/);
    expect((await put('pb', 'g3', { ...base, tags: ['x'.repeat(31)] })).error).toMatch(/2-30/);
    expect((await put('pb', 'g4', { ...base, tags: ['مكرر', 'مكرر'] })).error).toMatch(/duplicate/);
    expect((await put('pb', 'g5', { ...base, tags: ['<b>x</b>'] })).error).toMatch(/markup|2-30/);
    expect((await put('pb', 'g6', { ...base, tags: 'نص' })).error).toMatch(/array/);
  });
  it('rejects covers from third-party hosts, traversal, data URLs and scripts; accepts brand assets and the project storage only', async () => {
    for (const [i, cover] of ['https://evil.example/x.jpg', 'brand/../secret.png', 'data:image/png;base64,AAAA', 'javascript:alert(1)', '//cdn.example/x.png', 'brand/x.exe'].entries()) {
      expect((await put('pb', `cv${i}`, { ...base, cover })).error, cover).toMatch(/cover/);
    }
    expect((await put('pb', 'cv_ok1', { ...base, cover: 'icons/icon-192.png' })).error).toBeUndefined();
    expect((await put('pb', 'cv_ok2', { ...base, cover: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/media/a.jpg' })).error).toBeUndefined();
    expect((await put('pb', 'cv_bad', { ...base, cover: 'https://abcdefghijklmnopqrst.evil.co/storage/v1/object/public/media/a.jpg' })).error).toMatch(/cover/);
  });
  it('rejects media links that are not https on an allowed host, unofficial embeds, and more than 10 links', async () => {
    const link = (url: string, embedUrl?: string) => ({ kind: 'facebook_video', url, ...(embedUrl ? { embedUrl } : {}) });
    for (const [i, m] of [link('http://www.facebook.com/x/videos/1'), link('https://evil.example/watch'), link('javascript:alert(1)'), link('https://www.facebook.com.evil.example/x'), link('https://www.youtube.com/watch?v=abcdefghijk', 'https://evil.example/embed/x'), link('https://www.youtube.com/watch?v=abcdefghijk', 'http://www.youtube-nocookie.com/embed/x')].entries()) {
      expect((await put('pb', `m${i}`, { ...base, media: [m] })).error, JSON.stringify(m)).toMatch(/media|embed/);
    }
    expect((await put('pb', 'm_ok', { ...base, media: [link('https://www.facebook.com/page/videos/1234567890', 'https://www.facebook.com/plugins/video.php?href=x')] })).error).toBeUndefined();
    expect((await put('pb', 'm_many', { ...base, media: Array.from({ length: 11 }, (_, i) => link(`https://www.facebook.com/p/videos/${i}`)) })).error).toMatch(/at most 10/);
  });
  it('accepts Drive files and folders, Google documents and public external links; each with its official embed only', async () => {
    const ID = '1AbCdEfGhIjKlMnOpQr';
    const good = [
      { kind: 'google_drive_file', url: `https://drive.google.com/file/d/${ID}/view`, embedUrl: `https://drive.google.com/file/d/${ID}/preview` },
      { kind: 'google_drive_folder', url: `https://drive.google.com/drive/folders/${ID}`, embedUrl: `https://drive.google.com/embeddedfolderview?id=${ID}#list` },
      { kind: 'google_doc', url: `https://docs.google.com/document/d/${ID}/edit`, embedUrl: `https://docs.google.com/document/d/${ID}/preview` },
      { kind: 'google_sheet', url: `https://docs.google.com/spreadsheets/d/${ID}/edit`, embedUrl: `https://docs.google.com/spreadsheets/d/${ID}/preview` },
      { kind: 'google_slides', url: `https://docs.google.com/presentation/d/${ID}/edit`, embedUrl: `https://docs.google.com/presentation/d/${ID}/preview` },
      { kind: 'external_link', url: 'https://news.example.org/a/report.pdf?id=7', externalType: 'document' },
      { kind: 'external_link', url: 'https://cdn.example.org/clip.mp4', externalType: 'video' },
    ];
    for (const [i, m] of good.entries()) expect((await put('pb', `lk_ok${i}`, { ...base, media: [m] })).error, JSON.stringify(m)).toBeUndefined();
  });
  it('rejects an external link that is not a public named https site, an embedded external link, unknown kinds and look-alike embeds', async () => {
    const ID = '1AbCdEfGhIjKlMnOpQr'; const ext = (url: string, more: Record<string, unknown> = {}) => ({ kind: 'external_link', url, externalType: 'other', ...more });
    const bad: unknown[] = [
      ext('http://example.org/a'), ext('https://127.0.0.1/a'), ext('https://10.0.0.5/a'), ext('https://[::1]/a'), ext('https://localhost/a'), ext('https://intranet/a'), ext('https://nas.lan/a'), ext('https://printer.local/a'),
      ext('https://example.org:8443/a'), ext('https://user:pw@example.org/a'), ext('https://EXAMPLE.org/a'), ext('https://example.org/a b'), ext('javascript:alert(1)'),
      ext('https://example.org/a', { embedUrl: 'https://example.org/embed/a' }), ext('https://example.org/a', { externalType: 'script' }),
      { kind: 'made_up', url: 'https://example.org/a' }, { url: 'https://example.org/a' },
      { kind: 'facebook_video', url: 'https://example.org/x/videos/1' },                                                                      // a platform kind must be on the platform's host
      { kind: 'google_doc', url: `https://docs.google.com/document/d/${ID}/edit`, embedUrl: `https://docs.google.com/forms/d/${ID}/viewform` },
      { kind: 'google_drive_folder', url: `https://drive.google.com/drive/folders/${ID}`, embedUrl: 'https://drive.google.com/open?id=' + ID },
      { kind: 'google_doc', url: `https://docs.google.com.evil.example/document/d/${ID}/edit` },
    ];
    for (const [i, m] of bad.entries()) expect((await put('pb', `lk_bad${i}`, { ...base, media: [m] })).error, JSON.stringify(m)).toMatch(/media|embed|kind/);
  });
  it('video content may stand on a Drive file or an external video file, but not on a document or a folder', async () => {
    const ID = '1AbCdEfGhIjKlMnOpQr';
    for (const [n, m, okay] of [['d1', { kind: 'google_drive_file', url: `https://drive.google.com/file/d/${ID}/view` }, true], ['d2', { kind: 'external_link', url: 'https://example.org/a.mp4', externalType: 'video' }, true],
      ['d3', { kind: 'external_link', url: 'https://example.org/a.pdf', externalType: 'document' }, false], ['d4', { kind: 'google_drive_folder', url: `https://drive.google.com/drive/folders/${ID}` }, false]] as const) {
      expect((await put('pb', `vd_${n}`, { ...base, type: 'video', media: [m] })).error).toBeUndefined();            // a draft is never blocked
      const rid = await approvedRequest(`vd_${n}`); const r = await patch('pb', `vd_${n}`, { status: 'in_review', approvalId: rid });
      if (okay) expect(r.error, n).toBeUndefined(); else expect(r.error, n).toMatch(/video link/);
    }
  });
  it('video and reel content need a video link once it leaves draft', async () => {
    expect((await put('pb', 'vr1', { ...base, type: 'reel' })).error).toBeUndefined();      // a draft may be incomplete
    const rid = await approvedRequest('vr1');
    expect((await patch('pb', 'vr1', { status: 'in_review', approvalId: rid })).error).toMatch(/video link/);
  });
});

describe('0010 emphasis flags: pinned and breaking', () => {
  beforeAll(async () => { await publishAs('f1'); await publishAs('f2'); await publishAs('f3'); await publishAs('f4'); await publishAs('fa', { type: 'album' }); });
  it('only content.publish may set them: writers, trainees and the approver without publish cannot', async () => {
    expect((await patch('m1', 'f1', { pinned: true })).rows ?? []).toHaveLength(0);          // cannot even see the row
    expect((await patch('tr', 'f1', { pinned: true })).rows ?? []).toHaveLength(0);
    const sb = await patch('sb', 'f1', { pinned: true });                                      // reviewer/approver without content.publish
    expect(sb.error ?? 'refused').toMatch(/content\.publish|refused|permission/);
    expect(await field('f1', 'pinned')).toBeFalsy();
  });
  it('the publisher can pin and mark breaking; breaking is refused for albums; at most three pinned', async () => {
    expect((await patch('pb', 'f1', { pinned: true, breaking: true })).error).toBeUndefined();
    expect((await patch('pb', 'fa', { breaking: true })).error).toMatch(/news-like/);
    expect((await patch('pb', 'f2', { pinned: true })).error).toBeUndefined();
    expect((await patch('pb', 'f3', { pinned: true })).error).toBeUndefined();
    expect((await patch('pb', 'f4', { pinned: true })).error).toMatch(/at most 3/);
    expect((await patch('pb', 'f3', { pinned: false })).error).toBeUndefined();
    expect((await patch('pb', 'f4', { pinned: true })).error).toBeUndefined();
  });
  it('drafts and items in review cannot carry flags, and withdrawing requires clearing them', async () => {
    expect((await put('pb', 'fd', { ...base, pinned: true })).error).toMatch(/approved or published/);
    expect((await patch('mh', 'f1', { status: 'unpublished' })).error).toMatch(/approved or published/);   // still flagged
    expect((await patch('mh', 'f1', { status: 'unpublished', pinned: false, breaking: false })).error).toBeUndefined();
  });
});

describe('0010 review integrity', () => {
  it('nobody approves content they created, even with content.approve', async () => {
    expect((await put('mh', 'r1', base)).error).toBeUndefined();
    expect((await patch('mh', 'r1', { status: 'in_review' })).error).toBeUndefined();
    expect((await patch('mh', 'r1', { status: 'approved' })).error).toMatch(/cannot approve content you created/);
    expect((await patch('sg', 'r1', { status: 'approved' })).error).toBeUndefined();               // another approver can
  });
  it('the approver cannot change the reviewed text while approving it', async () => {
    expect((await put('pb', 'r2', base)).error).toBeUndefined();
    expect((await patch('pb', 'r2', { status: 'in_review' })).error).toBeUndefined();
    expect((await patch('mh', 'r2', { status: 'approved', body: 'نص مختلف بعد المراجعة' })).error).toMatch(/while approving/);
    expect((await patch('mh', 'r2', { status: 'approved', title: 'عنوان آخر تمامًا' })).error).toMatch(/while approving/);
    expect((await patch('mh', 'r2', { status: 'approved' })).error).toBeUndefined();
  });
  it('a material edit of approved or published content is refused unless it returns to review in the same write; tags/category edits stay allowed', async () => {
    await publishAs('r3');
    expect((await patch('pb', 'r3', { body: 'نص جديد جوهري' })).error).toMatch(/return it to review/);
    expect((await patch('pb', 'r3', { cover: 'brand/logo.jpg' })).error).toMatch(/return it to review/);
    expect((await patch('pb', 'r3', { tags: ['جديد'], category: 'events' })).error).toBeUndefined();
    expect(await field('r3', 'status')).toBe('published');
    expect((await patch('pb', 'r3', { body: 'نص جديد جوهري', status: 'in_review' })).error).toBeUndefined();
    expect(await field('r3', 'status')).toBe('in_review');
    expect((await h.q('anon', null, `select id from public.public_content where id = 'r3'`)).rows).toHaveLength(0);   // no longer public while under review
  });
  it('writers cannot jump states or publish without a completed approval (0006/0007 still hold)', async () => {
    expect((await put('pb', 'r4', { ...base, status: 'published' })).error).toBeTruthy();
    expect((await put('pb', 'r5', base)).error).toBeUndefined();
    expect((await patch('pb', 'r5', { status: 'published' })).error).toBeTruthy();
  });
});

describe('0010 public view', () => {
  it('exposes only whitelisted public columns, with the new ones; never authors, approvals, revisions or status', async () => {
    const cols = (await h.owner(`select column_name from information_schema.columns where table_name='public_content' order by 1`)).map((r) => r.column_name);
    expect(cols).toEqual(['body', 'breaking', 'category', 'cover', 'files', 'id', 'images', 'media', 'pinned', 'published_at', 'summary', 'tags', 'title', 'type', 'unit']);
    const rows = (await h.q('anon', null, `select id, pinned, breaking, category, tags from public.public_content where id in ('f2','f4')`)).rows;
    expect(rows.every((r) => r.pinned === true)).toBe(true);
  });
  it('anon cannot read the table or the drafts', async () => {
    expect((await h.q('anon', null, `select * from public.app_docs`)).error).toBeTruthy();
    expect((await h.q('anon', null, `select id from public.public_content where id = 'v_ok'`)).rows).toHaveLength(0);
  });
  it('helper functions are not callable by clients', async () => {
    expect((await h.q('authenticated', U.mh, `select public.app_docs_content_guard()`)).error).toMatch(/permission denied/);
  });
});

describe('0010 rollback', () => {
  it('restores the 0007 guard and the 0006 view, and the migration re-applies', async () => {
    const r = await makeDb(); await seedUsers(r);
    await r.db.exec(readSql('rollback/20261217000010_down.sql'));
    const trg = await r.owner(`select tgname from pg_trigger where tgname = 'app_docs_content_guard_t'`);
    expect(trg).toHaveLength(0);
    const cols = (await r.owner(`select column_name from information_schema.columns where table_name='public_content' order by 1`)).map((x) => x.column_name);
    expect(cols).toEqual(['body', 'id', 'images', 'media', 'published_at', 'summary', 'title', 'type']);
    await r.db.exec(readSql('migrations/20261217000010_cms_expansion.sql'));
    expect((await r.owner(`select tgname from pg_trigger where tgname = 'app_docs_content_guard_t'`))).toHaveLength(1);
  });
});
