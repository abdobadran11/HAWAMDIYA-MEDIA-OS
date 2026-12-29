import { describe, expect, it } from 'vitest';
import { livePages, renderPage, siteAddress, sitemap } from '../../scripts/live/pages';

const site = { siteUrl: 'https://example.org/app/', mediaBase: 'https://files.example/' };
const shell = '<html><head><meta name="description" content="x" /><title>x</title></head><body><div id="root"></div></body></html>';
const data = {
  content: [{ id: 'n1', type: 'news', title: 'خبر "مهم" </script><b>', summary: '', body: 'فقرة أولى\n\nفقرة ثانية', unit: 'abu_nomros', images: ['media/abu_nomros/a.webp'], published_at: '2026-12-20T10:00:00Z' }, { id: '../x', type: 'news', title: 'مسار مزوّر' }],
  units: [{ id: 'hawamdiya', about: 'نبذة', phone: '010', facebook: 'https://www.facebook.com/x' }], episodes: [{ id: 'e1', number: 1, title: 'حلقة' }],
};
const pages = livePages(data, site); const find = (path: string) => pages.find((p) => p.path === path)!;

describe('search-engine pages', () => {
  it('one page per section, secretariat, item and episode; an odd id makes no path', () => {
    expect(pages.map((p) => p.path)).toEqual(expect.arrayContaining(['', 'unit/hawamdiya/', 'unit/abu_nomros/', 'news/', 'news/n1/', 'podcast/e1/'])); expect(pages.some((p) => p.path.includes('..'))).toBe(false); expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
  });
  it('each has its own title, description, canonical address, picture and structured data', () => {
    const html = renderPage(shell, find('news/n1/'), site.siteUrl, 'token'); const dom = new DOMParser().parseFromString(html, 'text/html');
    expect(dom.title).toBe('خبر "مهم" </script><b> | أمانة أبو النمرس'); expect(dom.querySelectorAll('title, meta[name=description], link[rel=canonical]')).toHaveLength(3);
    expect(dom.querySelector('link[rel=canonical]')!.getAttribute('href')).toBe('https://example.org/app/news/n1/'); expect(dom.querySelector('meta[property="og:image"]')!.getAttribute('content')).toBe('https://files.example/abu_nomros/a.webp');
    const blocks = [...dom.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent!)); expect(blocks.map((b) => b['@type'])).toEqual(['NewsArticle', 'BreadcrumbList']); expect(blocks[0].headline).toContain('خبر');
    expect(dom.querySelector('b')).toBeNull(); expect(dom.querySelectorAll('noscript p')).toHaveLength(2); expect(dom.querySelector('#root')!.textContent).toBe(''); expect(dom.querySelector('meta[name=google-site-verification]')).not.toBeNull();
  });
  it('the privacy page can be read without running the app', () => { const html = renderPage(shell, find('privacy/'), site.siteUrl); expect(html).toContain('<h1>سياسة الخصوصية</h1>'); expect(html).toContain('الدخول بحساب Google'); });
  it('the address follows the repository to another owner, but never replaces a domain of our own', () => {
    expect(siteAddress('https://old.github.io/repo/amanati/', 'New-Org/repo')).toBe('https://new-org.github.io/repo/amanati/'); expect(siteAddress('https://old.github.io/repo/amanati/')).toBe('https://old.github.io/repo/amanati/');
    expect(siteAddress('https://news.example/', 'New-Org/repo')).toBe('https://news.example/');
  });
  it('the sitemap lists them all with dates', () => { const xml = sitemap(pages, site.siteUrl); expect(xml.match(/<url>/g)).toHaveLength(pages.length); expect(xml).toContain('<loc>https://example.org/app/news/n1/</loc><lastmod>2026-12-20</lastmod>'); });
});
