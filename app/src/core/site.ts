import type { ISODate, ID } from './types';
import { parseMediaLink, type ParsedLink } from './links';

/**
 * Public-site configuration: home sections (show/hide/order), animated banners and the breaking-news ticker, public counters.
 * Pure rules only. A banner reaches the public only when it is approved, active and inside its schedule window; only the
 * whitelisted shape from `toPublicBanner` ever leaves the admin side.
 */
export const HOME_SECTIONS = ['hero', 'banners', 'quick', 'news', 'podcast', 'events', 'gallery', 'videos', 'counters', 'links'] as const;
export type HomeSectionId = (typeof HOME_SECTIONS)[number];
export const SECTION_LABELS: Record<HomeSectionId, string> = {
  hero: 'الغلاف الرئيسي', banners: 'البنرات المتحركة', quick: 'الروابط السريعة', news: 'آخر الأخبار', podcast: 'أحدث الحلقات', events: 'الفعاليات القادمة',
  gallery: 'معرض الصور', videos: 'معرض الفيديوهات', counters: 'العدادات العامة', links: 'الروابط الرسمية',
};
export interface HomeSection { id: HomeSectionId; visible: boolean }

export type BannerKind = 'image' | 'video' | 'text' | 'ticker';
export type BannerStatus = 'draft' | 'in_review' | 'approved';
export interface Banner {
  id: ID; kind: BannerKind; title: string; text: string; image?: string; media?: ParsedLink;
  link?: { type: 'news' | 'event' | 'episode'; id: ID };
  active: boolean; startAt?: ISODate; endAt?: ISODate; durationMs: number; transition: 'fade' | 'slide'; showOn: 'all' | 'mobile' | 'desktop';
  status: BannerStatus; submittedBy?: ID; approvedBy?: ID;
  revisions: { at: ISODate; by: ID; note: string }[];
}
export type CounterKey = 'visits' | 'visitors' | 'members' | 'online' | 'news' | 'events' | 'episodes' | 'views';
export const COUNTER_LABELS: Record<CounterKey, string> = { visits: 'إجمالي الزيارات', visitors: 'الزوار الفريدون (تقديري)', members: 'المستخدمون المسجلون', online: 'المتصلون الآن (تقديري)', news: 'الأخبار المنشورة', events: 'الفعاليات المنشورة', episodes: 'حلقات البودكاست', views: 'مشاهدات المحتوى' };
/** Counters that come from real published content vs. ones that need a privacy-preserving collector (not built: synthetic in Preview, hidden in Stable). */
export const COUNTER_SOURCE: Record<CounterKey, 'content' | 'collector'> = { visits: 'collector', visitors: 'collector', members: 'collector', online: 'collector', news: 'content', events: 'content', episodes: 'content', views: 'collector' };
export interface CounterSetting { key: CounterKey; visible: boolean }

export interface SiteConfig { sections: HomeSection[]; banners: Banner[]; counters: CounterSetting[]; autoplay: boolean; version: number; updatedAt: ISODate }

export const defaultSiteConfig = (now: ISODate): SiteConfig => ({
  sections: HOME_SECTIONS.map((id) => ({ id, visible: !['gallery', 'videos', 'counters', 'links'].includes(id) })),
  banners: [], counters: (Object.keys(COUNTER_LABELS) as CounterKey[]).map((key) => ({ key, visible: false })), autoplay: true, version: 1, updatedAt: now,
});

export function moveSection(sections: HomeSection[], id: HomeSectionId, dir: -1 | 1): HomeSection[] {
  const i = sections.findIndex((s) => s.id === id); const j = i + dir;
  if (i < 0 || j < 0 || j >= sections.length) return sections;
  const next = [...sections]; [next[i], next[j]] = [next[j], next[i]]; return next;
}

const MAX = { title: 120, text: 280 };
/** The only image sources the public site may show: brand/icon assets or the project's own public storage (never third-party hosts). */
export const isAllowedImage = (src: string): boolean =>
  /^(brand|icons)\/(?!.*\.\.)[A-Za-z0-9._/-]{1,120}\.(jpg|jpeg|png|webp|svg)$/.test(src) || /^https:\/\/[a-z0-9]{20}\.supabase\.co\/storage\/v1\/object\/public\/[A-Za-z0-9._/-]{1,200}\.(jpg|jpeg|png|webp)$/.test(src);
/** Validation for the admin form; returns an Arabic error or null. No HTML is ever accepted (text is rendered as text). */
export function validateBanner(b: Pick<Banner, 'kind' | 'title' | 'text' | 'image' | 'durationMs' | 'startAt' | 'endAt'> & { mediaUrl?: string }): string | null {
  if (!b.title.trim()) return 'العنوان مطلوب';
  if (b.title.length > MAX.title || b.text.length > MAX.text) return 'النص أطول من المسموح';
  if (/<[a-z!/][^>]*>|javascript:|data:text\/html/i.test(`${b.title} ${b.text}`)) return 'لا يُسمح بوسوم HTML أو روابط برمجية في النص';
  if (b.kind === 'image' && !b.image) return 'اختر صورة للبنر';
  if (b.image && !isAllowedImage(b.image)) return 'مسار الصورة غير مسموح (صور الهوية أو مخزن المشروع فقط)';
  if (b.kind === 'video') { const p = parseMediaLink(b.mediaUrl ?? ''); if (!p.ok) return `رابط الفيديو: ${p.error}`; if (!p.embeddable) return 'يلزم رابط فيديو قابل للتضمين الرسمي'; }
  if (b.durationMs < 2000 || b.durationMs > 30000) return 'مدة العرض بين 2 و30 ثانية';
  if (b.startAt && b.endAt && b.endAt <= b.startAt) return 'نهاية العرض يجب أن تكون بعد بدايته';
  return null;
}

export const bannerLive = (b: Banner, now: Date): boolean =>
  b.status === 'approved' && b.active && (!b.startAt || new Date(b.startAt) <= now) && (!b.endAt || new Date(b.endAt) > now);

/** Shape exposed to visitors (no authors, approvers, revisions or review state). */
export interface PublicBanner { id: ID; kind: BannerKind; title: string; text: string; image?: string; embedUrl?: string; sourceUrl?: string; linkTo?: string; durationMs: number; transition: Banner['transition']; showOn: Banner['showOn'] }
export function toPublicBanner(b: Banner): PublicBanner {
  const linkTo = b.link ? ({ news: `/news/${b.link.id}`, event: `/events/${b.link.id}`, episode: `/podcast/${b.link.id}` })[b.link.type] : undefined;
  return { id: b.id, kind: b.kind, title: b.title, text: b.text, image: b.image, embedUrl: b.media?.embedUrl, sourceUrl: b.media?.url, linkTo, durationMs: b.durationMs, transition: b.transition, showOn: b.showOn };
}
