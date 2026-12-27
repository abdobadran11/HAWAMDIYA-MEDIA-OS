import { describe, expect, it } from 'vitest';
import { isAllowedEmbedUrl, isDocumentLink, isVideoLink, linkAdvice, parseMediaLink, type ParsedLink } from '@/core/links';
import { validateContent } from '@/core/content';

const ID = '1AbCdEfGhIjKlMnOpQr';
const ok = (raw: string) => { const r = parseMediaLink(raw); if (!r.ok) throw new Error(`${raw}: ${r.error}`); return r; };
const input = (type: string, links: string[]) => ({ type, title: 'عنوان اختباري', summary: 'ملخص', body: 'نص', category: 'general', tags: [] as string[], media: links.map(parseMediaLink) }) as Parameters<typeof validateContent>[0];

describe('Google Drive links: every common sharing shape reduces to one canonical link', () => {
  it('files', () => {
    const shapes = [`https://drive.google.com/file/d/${ID}/view?usp=sharing`, `https://drive.google.com/file/d/${ID}/edit`, `https://drive.google.com/file/u/0/d/${ID}/view`,
      `https://drive.google.com/open?id=${ID}`, `https://drive.google.com/uc?id=${ID}&export=download`];
    for (const raw of shapes) expect(ok(raw), raw).toMatchObject({ kind: 'google_drive_file', id: ID, url: `https://drive.google.com/file/d/${ID}/view`, embedUrl: `https://drive.google.com/file/d/${ID}/preview` });
  });
  it('folders: embeddable through the official folder viewer, which needs no sign-in to this system', () => {
    const shapes = [`https://drive.google.com/drive/folders/${ID}?usp=sharing`, `https://drive.google.com/drive/u/1/folders/${ID}`, `https://drive.google.com/drive/mobile/folders/${ID}`,
      `https://drive.google.com/folderview?id=${ID}`, `https://drive.google.com/embeddedfolderview?id=${ID}#list`];
    for (const raw of shapes) {
      const r = ok(raw);
      expect(r, raw).toMatchObject({ kind: 'google_drive_folder', id: ID, embeddable: true, url: `https://drive.google.com/drive/folders/${ID}`, embedUrl: `https://drive.google.com/embeddedfolderview?id=${ID}#list` });
      expect(isAllowedEmbedUrl(r.embedUrl!)).toBe(true);
    }
  });
  it('keeps a valid resource key (older shared files need it) and drops a malformed one', () => {
    expect(ok(`https://drive.google.com/file/d/${ID}/view?resourcekey=0-AbCd_1234`).url).toBe(`https://drive.google.com/file/d/${ID}/view?resourcekey=0-AbCd_1234`);
    expect(ok(`https://drive.google.com/file/d/${ID}/view?resourcekey="><script>`).url).toBe(`https://drive.google.com/file/d/${ID}/view`);
  });
  it('rejects ids that are too short, empty ids, and Drive pages that are neither a file nor a folder', () => {
    for (const bad of ['https://drive.google.com/file/d/short/view', 'https://drive.google.com/open?id=', 'https://drive.google.com/open', 'https://drive.google.com/drive/my-drive', 'https://drive.google.com/drive/folders/abc', 'https://drive.google.com/embeddedfolderview?id=abc', 'https://drive.google.com/']) {
      expect(parseMediaLink(bad).ok, bad).toBe(false);
    }
  });
});

describe('Google Docs, Sheets and Slides', () => {
  it('map to read-only previews and a stable edit link', () => {
    expect(ok(`https://docs.google.com/document/d/${ID}/edit?usp=sharing`)).toMatchObject({ kind: 'google_doc', url: `https://docs.google.com/document/d/${ID}/edit`, embedUrl: `https://docs.google.com/document/d/${ID}/preview`, embeddable: true });
    expect(ok(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)).toMatchObject({ kind: 'google_sheet', embedUrl: `https://docs.google.com/spreadsheets/d/${ID}/preview` });
    expect(ok(`https://docs.google.com/presentation/d/${ID}/edit`)).toMatchObject({ kind: 'google_slides', embedUrl: `https://docs.google.com/presentation/d/${ID}/preview` });
    expect(ok(`https://docs.google.com/document/u/0/d/${ID}/edit`).id).toBe(ID);
  });
  it('refuses forms, web-published links, other Google pages and short ids', () => {
    for (const bad of [`https://docs.google.com/forms/d/${ID}/edit`, 'https://docs.google.com/document/d/e/2PACX-1vSabcdefghij/pub', `https://docs.google.com/document/d/short/edit`, 'https://docs.google.com/', 'https://www.google.com/maps', 'https://sites.google.com/view/abc', 'https://lh3.googleusercontent.com/abc']) {
      expect(parseMediaLink(bad).ok, bad).toBe(false);
    }
  });
  it('their previews pass the frame allow-list, and nothing next to them does', () => {
    for (const seg of ['document', 'spreadsheets', 'presentation']) expect(isAllowedEmbedUrl(`https://docs.google.com/${seg}/d/${ID}/preview`)).toBe(true);
    for (const bad of [`https://docs.google.com/forms/d/${ID}/preview`, `https://docs.google.com/document/d/${ID}/edit`, `https://docs.google.com/document/d/${ID}/preview/../../x`, 'https://drive.google.com/embeddedfolderview?id=short', 'https://drive.google.com/embeddedfolderview', 'https://drive.google.com/drive/folders/' + ID, 'http://docs.google.com/document/d/' + ID + '/preview', 'https://docs.google.com.evil.com/document/d/' + ID + '/preview']) {
      expect(isAllowedEmbedUrl(bad), bad).toBe(false);
    }
  });
});

describe('external links: a public page or file, shown as a link and never loaded by the system', () => {
  it('classifies by extension only and never creates an embed', () => {
    expect(ok('https://example.org/files/report.pdf')).toMatchObject({ kind: 'external_link', externalType: 'document', embeddable: false });
    expect(ok('https://cdn.example.org/a/photo.JPG')).toMatchObject({ externalType: 'image' });
    expect(ok('https://cdn.example.org/a/clip.mp4?x=1')).toMatchObject({ externalType: 'video' });
    expect(ok('https://news.example.org/article/12')).toMatchObject({ externalType: 'other' });
    for (const raw of ['https://example.org/a.pdf', 'https://example.org/a.jpg', 'https://example.org/a.mp4', 'https://example.org/']) expect((ok(raw) as ParsedLink).embedUrl).toBeUndefined();
  });
  it('shows the real host in the label so a visitor sees where it leads', () => {
    expect(ok('https://news.example.org/a/b').label).toContain('news.example.org');
  });
  it('strips tracking parameters so the same page is not registered twice, and keeps the rest', () => {
    expect(ok('https://example.org/a?utm_source=x&id=7&fbclid=abc&gclid=z').url).toBe('https://example.org/a?id=7');
    expect(ok('https://example.org/a?utm_source=x').url).toBe('https://example.org/a');
    expect(ok('https://EXAMPLE.org/a#section').url).toBe('https://example.org/a');
  });
  it('refuses anything that is not a public named https site', () => {
    for (const bad of ['http://example.org/a', 'https://127.0.0.1/a', 'https://10.0.0.5/a', 'https://[::1]/a', 'https://localhost/a', 'https://intranet/a', 'https://printer.local/a', 'https://nas.lan/a', 'https://example.org:8443/a', 'https://user:pw@example.org/a', 'ftp://example.org/a', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'https://exa mple.org/a', 'https://example.org./a']) {
      expect(parseMediaLink(bad).ok, bad).toBe(false);
    }
  });
});

describe('what each content type accepts', () => {
  it('a document accepts Drive, Google documents and document files, but not a page or a social post', () => {
    for (const good of [`https://drive.google.com/file/d/${ID}/view`, `https://docs.google.com/document/d/${ID}/edit`, 'https://example.org/a.pdf', `https://drive.google.com/drive/folders/${ID}`]) expect(validateContent(input('document', [good])), good).toBeNull();
    for (const bad of ['https://example.org/page', 'https://example.org/a.mp4', 'https://www.facebook.com/page/posts/123']) expect(validateContent(input('document', [bad])), bad).toMatch(/المستند/);
  });
  it('video accepts social video, a Drive file or an external video file, but not a document or a folder', () => {
    for (const good of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', `https://drive.google.com/file/d/${ID}/view`, 'https://example.org/a.mp4']) expect(validateContent(input('video', [good])), good).toBeNull();
    for (const bad of ['https://example.org/a.pdf', `https://drive.google.com/drive/folders/${ID}`, `https://docs.google.com/document/d/${ID}/edit`]) expect(validateContent(input('video', [bad])), bad).toMatch(/فيديو/);
  });
  it('predicates agree with the kinds', () => {
    expect(isDocumentLink(ok('https://example.org/a.pdf'))).toBe(true); expect(isVideoLink(ok('https://example.org/a.pdf'))).toBe(false);
    expect(isVideoLink(ok('https://www.facebook.com/reel/123456789'))).toBe(true);
  });
});

describe('guidance for the author', () => {
  it('explains the sharing limits of Drive, Docs and external links, and says nothing for YouTube', () => {
    expect(linkAdvice(ok(`https://drive.google.com/drive/folders/${ID}`))).toMatch(/المجلدات الخاصة|الرابط/);
    expect(linkAdvice(ok(`https://drive.google.com/drive/folders/${ID}`))).toMatch(/لا يقرأ النظام حساب Drive/);
    expect(linkAdvice(ok(`https://drive.google.com/file/d/${ID}/view`))).toMatch(/أي شخص لديه الرابط/);
    expect(linkAdvice(ok(`https://docs.google.com/document/d/${ID}/edit`))).toMatch(/PDF/);
    expect(linkAdvice(ok('https://example.org/a'))).toMatch(/لا يُحمَّل/);
    expect(linkAdvice(ok('https://www.youtube.com/watch?v=dQw4w9WgXcQ'))).toBeNull();
  });
});
