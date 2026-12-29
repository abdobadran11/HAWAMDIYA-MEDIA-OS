import { CONTENT_TYPE_LABELS } from '../../src/core/content';
import type { ContentType } from '../../src/core/types';
import { PRIVACY_INTRO, PRIVACY_SECTIONS } from '../../src/core/privacy';
import { UNITS, unitName } from '../../src/core/units';

export interface LiveData { content: Record<string, unknown>[]; units: Record<string, unknown>[]; episodes: Record<string, unknown>[] }
export interface LivePage { path: string; title: string; description: string; image: string; modified?: string; kind: 'website' | 'article'; heading: string; body: string[]; links: { path: string; label: string }[]; data: object[] }
export interface LiveSite { siteUrl: string; mediaBase: string }

const NAME = 'منظومة الإدارة الإعلامية لأمانتي الحوامدية وأبو النمرس';
const PARTY = 'حزب حماة الوطن';
const SITE_DESCRIPTION = `الموقع الإعلامي لأمانتي الحوامدية وأبو النمرس بحزب حماة الوطن: أخبار وفعاليات وصور وفيديوهات وبودكاست صوت الأمانات.`;
const LISTS: { path: string; label: string; description: string; types: ContentType[] }[] = [
  { path: 'news/', label: 'الأخبار', description: 'أخبار وبيانات ومبادرات أمانتي الحوامدية وأبو النمرس.', types: ['news', 'announcement', 'article', 'press_release', 'initiative'] },
  { path: 'events/', label: 'الفعاليات', description: 'فعاليات أمانتي الحوامدية وأبو النمرس.', types: ['event'] },
  { path: 'gallery/', label: 'الصور', description: 'صور فعاليات وأنشطة أمانتي الحوامدية وأبو النمرس.', types: ['photo', 'album'] },
  { path: 'videos/', label: 'الفيديو', description: 'فيديوهات أمانتي الحوامدية وأبو النمرس.', types: ['video', 'reel'] },
  { path: 'documents/', label: 'المستندات', description: 'مستندات منشورة من الأمانتين.', types: ['document'] },
];
const DESCRIPTION_LENGTH = 160;

const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const shorten = (s: string) => { const flat = s.replace(/\s+/g, ' ').trim(); return flat.length <= DESCRIPTION_LENGTH ? flat : `${flat.slice(0, DESCRIPTION_LENGTH - 1).replace(/\s\S*$/, '')}…`; };
const contentPath = (c: Record<string, unknown>) => `${c.type === 'event' ? 'events' : 'news'}/${text(c.id)}/`;

/** On github.io the address follows the repository's owner, so moving the repository needs no edit here. A domain of our own is used as written. */
export function siteAddress(configured: string, repository = ''): string {
  const url = new URL(configured); const owner = repository.split('/')[0];
  if (owner && url.hostname.endsWith('.github.io')) url.hostname = `${owner.toLowerCase()}.github.io`;
  return url.href;
}

export function livePages(data: LiveData, { siteUrl, mediaBase }: LiveSite): LivePage[] {
  const url = (path: string) => new URL(path, siteUrl).href;
  const image = (src: unknown) => { const s = text(src); return s.startsWith('media/') ? mediaBase + s.slice('media/'.length) : url(s || 'brand/emblem.jpg'); };
  const organization = { '@type': 'Organization', name: PARTY, url: siteUrl, logo: url('brand/emblem.jpg') };
  const crumbs = (...trail: [string, string][]) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['الرئيسية', ''], ...trail].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url(path!) })) });
  const items = data.content.filter((c) => /^[A-Za-z0-9_-]+$/.test(text(c.id)));
  const link = (c: Record<string, unknown>) => ({ path: contentPath(c), label: text(c.title) });
  const unitLinks = UNITS.map((u) => ({ path: `unit/${u.id}/`, label: u.name }));
  const page = (p: Partial<LivePage> & Pick<LivePage, 'path' | 'heading' | 'description'>): LivePage => ({ title: `${p.heading} | ${PARTY}`, image: image(''), kind: 'website', body: [p.description], links: [], data: [], ...p });

  return [
    page({ path: '', heading: NAME, title: `أمانتا الحوامدية وأبو النمرس | ${PARTY}`, description: SITE_DESCRIPTION, links: [...unitLinks, ...LISTS, ...items.slice(0, 20).map(link)], data: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: NAME, url: siteUrl, inLanguage: 'ar', publisher: organization }] }),
    page({ path: 'about/', heading: 'عن المنظومة', description: SITE_DESCRIPTION, links: unitLinks, data: [crumbs(['عن المنظومة', 'about/'])] }),
    page({ path: 'privacy/', heading: 'سياسة الخصوصية', description: PRIVACY_INTRO, body: [PRIVACY_INTRO, ...PRIVACY_SECTIONS.flatMap((s) => [s.title, ...s.points])], data: [crumbs(['سياسة الخصوصية', 'privacy/'])] }),
    page({ path: 'podcast/', heading: 'بودكاست صوت الأمانات', description: 'بودكاست صوت الأمانات: حوارات للتعريف بدور الأمانات وخططها لخدمة الأهالي.', links: data.episodes.map((e) => ({ path: `podcast/${text(e.id)}/`, label: text(e.title) })), data: [crumbs(['صوت الأمانات', 'podcast/'])] }),
    ...UNITS.map((u) => {
      const row = data.units.find((x) => x.id === u.id) ?? {}; const about = text(row.about); const path = `unit/${u.id}/`;
      const sameAs = ['facebook', 'instagram', 'youtube', 'tiktok'].map((n) => text(row[n])).filter(Boolean);
      return page({ path, heading: `${u.name} — ${PARTY}`, title: `${u.name} | ${PARTY}`, description: shorten(about || `أخبار وفعاليات ${u.name} بحزب حماة الوطن.`), image: image(row.cover ?? row.logo), body: about ? [about] : [], links: items.filter((c) => c.unit === u.id).map(link),
        data: [{ '@context': 'https://schema.org', '@type': 'Organization', name: `${u.name} — ${PARTY}`, url: url(path), logo: image(row.logo), parentOrganization: organization, ...(text(row.address) && { address: text(row.address) }), ...(text(row.phone) && { telephone: text(row.phone) }), ...(sameAs.length && { sameAs }) }, crumbs([u.name, path])] });
    }),
    ...LISTS.map((l) => page({ path: l.path, heading: l.label, title: `${l.label} | أمانتا الحوامدية وأبو النمرس`, description: l.description, links: items.filter((c) => l.types.includes(c.type as ContentType)).map(link), data: [crumbs([l.label, l.path])] })),
    ...items.map((c) => {
      const path = contentPath(c), title = text(c.title), body = text(c.body), published = text(c.published_at); const images = Array.isArray(c.images) ? c.images : [];
      const lead = image(c.cover ?? images[0]); const list = LISTS.find((l) => l.types.includes(c.type as ContentType)) ?? LISTS[0]!;
      const news = list.path === 'news/';
      return page({ path, heading: title, title: `${title} | ${unitName(text(c.unit))}`, description: shorten(text(c.summary) || body || `${CONTENT_TYPE_LABELS[c.type as ContentType] ?? ''} من ${unitName(text(c.unit))}`), image: lead, modified: published, kind: 'article', body: body ? body.split(/\n{2,}/) : [], links: unitLinks,
        data: [{ '@context': 'https://schema.org', '@type': news ? 'NewsArticle' : 'Article', headline: title.slice(0, 110), ...(published && { datePublished: published }), image: [lead], inLanguage: 'ar', mainEntityOfPage: url(path), author: { '@type': 'Organization', name: unitName(text(c.unit)) }, publisher: organization }, crumbs([list.label, list.path], [title, path])] });
    }),
    ...data.episodes.filter((e) => /^[A-Za-z0-9_-]+$/.test(text(e.id))).map((e) => { const path = `podcast/${text(e.id)}/`, title = text(e.title); return page({ path, heading: title, title: `${title} | صوت الأمانات`, description: shorten(text(e.topic) || title), kind: 'article', data: [{ '@context': 'https://schema.org', '@type': 'PodcastEpisode', name: title, url: url(path), episodeNumber: Number(e.number) || undefined, partOfSeries: { '@type': 'PodcastSeries', name: 'صوت الأمانات', url: url('podcast/') } }, crumbs(['صوت الأمانات', 'podcast/'], [title, path])] }); }),
  ];
}

export function renderPage(shell: string, page: LivePage, siteUrl: string, verification = ''): string {
  const url = new URL(page.path, siteUrl).href; const e = escapeHtml;
  const meta = (key: 'name' | 'property', name: string, content: string) => `<meta ${key}="${name}" content="${e(content)}" />`;
  const head = [
    meta('name', 'description', page.description), `<link rel="canonical" href="${e(url)}" />`, meta('name', 'robots', 'index, follow, max-image-preview:large'),
    meta('property', 'og:type', page.kind), meta('property', 'og:locale', 'ar_EG'), meta('property', 'og:site_name', NAME), meta('property', 'og:title', page.title), meta('property', 'og:description', page.description), meta('property', 'og:url', url), meta('property', 'og:image', page.image),
    meta('name', 'twitter:card', 'summary_large_image'), ...(page.kind === 'article' && page.modified ? [meta('property', 'article:published_time', page.modified)] : []), ...(verification ? [meta('name', 'google-site-verification', verification)] : []),
    ...page.data.map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`),
  ].join('\n    ');
  const links = page.links.map((l) => `<li><a href="${e(new URL(l.path, siteUrl).href)}">${e(l.label)}</a></li>`).join('');
  const body = `<main><h1>${e(page.heading)}</h1>${page.body.map((p) => `<p>${e(p)}</p>`).join('')}${links && `<ul>${links}</ul>`}</main>`;
  return shell
    .replace(/<meta name="description"[^>]*>\s*/, '').replace(/<title>[^<]*<\/title>/, () => `<title>${e(page.title)}</title>\n    ${head}`)
    .replace('<div id="root">', () => `<noscript><style>.boot{display:none}</style>${body}</noscript>\n    <div id="root">`);
}

export const sitemap = (pages: LivePage[], siteUrl: string) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${escapeHtml(new URL(p.path, siteUrl).href)}</loc>${p.modified ? `<lastmod>${escapeHtml(p.modified.slice(0, 10))}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;
