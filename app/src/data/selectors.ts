import type { DB } from './db';
import { isPublic, toPublic, type PublicContent } from '@/core/content';
import { isPublicEpisode } from '@/core/podcast';
import { canExecute } from '@/core/approvals';
import type { CalItem, ContentItem, ContentType } from '@/core/types';
import { APP_MODE } from './store';
import { publicRemote } from './publicRemote';
import { publicIdentityOf, resolveActive } from '@/core/design';
import { bannerLive, COUNTER_LABELS, COUNTER_SOURCE, toPublicBanner, type CounterKey, type HomeSectionId, type PublicBanner } from '@/core/site';

/**
 * Everything the public site may read. Each selector returns whitelisted public shapes only:
 * no authors, approvals, drafts, minutes, attendees, costs or personal data.
 */
export function publicContent(db: DB, types: ContentType[], now = new Date()): PublicContent[] {
  const items = APP_MODE === 'stable' ? (publicRemote()?.content ?? []).filter((c) => types.includes(c.type)) : db.content.filter((c) => types.includes(c.type) && isPublic(c, now)).map((c) => publicShape(db, c));
  // pinned first, then newest first
  return [...items]
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
}

/** The public shape of one item, with related events limited to events that are themselves public. */
function publicShape(db: DB, c: ContentItem): PublicContent {
  const p = toPublic(c);
  const open = new Map(publicCalendar(db).map((e) => [e.id, e]));
  p.relatedEvents = c.relatedEventIds.map((id) => open.get(id)).filter((e): e is PublicCalItem => !!e).map((e) => ({ id: e.id, title: e.title, startAt: e.startAt }));
  return p;
}

/** Internal preview: exactly what the visitor would get if this item were public now (no status check; never reachable from the public site). */
export function previewContent(db: DB, c: ContentItem): PublicContent { return publicShape(db, c); }

/** Breaking items for the public ticker: public, flagged, news-like; newest first, at most three. */
export function publicBreaking(db: DB, now = new Date()): PublicContent[] {
  return publicContent(db, ['news', 'announcement', 'press_release'], now).filter((c) => c.breaking).slice(0, 3);
}

/** Public categories and tags actually in use (for filters). */
export function publicFacets(items: PublicContent[]) {
  const cats = [...new Set(items.map((i) => i.category))];
  const tags = [...new Set(items.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'ar'));
  return { cats, tags };
}

export interface PublicEpisode { id: string; number: number; title: string; topic: string; secretariat: string; url: string; embedUrl?: string; embeddable: boolean; label: string; demoSample: boolean; shorts: { url: string; label: string }[] }
export function publicEpisodes(db: DB): PublicEpisode[] {
  if (APP_MODE === 'stable') return [];
  return db.episodes.filter((e) => isPublicEpisode(e, db.approvals)).map((e) => ({
    id: e.id, number: e.number, title: e.title, topic: e.topic, secretariat: e.secretariat, url: e.releaseUrl!.url, embedUrl: e.releaseUrl!.embedUrl, embeddable: e.releaseUrl!.embeddable,
    label: e.releaseUrl!.label, demoSample: e.demoSample, shorts: e.shorts.map((s) => ({ url: s.url, label: s.label })),
  })).sort((a, b) => b.number - a.number);
}

export interface PublicCalItem { id: string; title: string; kind: CalItem['kind']; startAt: string; endAt: string; place: string }
export function publicCalendar(db: DB): PublicCalItem[] {
  if (APP_MODE === 'stable') return [...(publicRemote()?.calendar ?? [])].sort((a, b) => a.startAt.localeCompare(b.startAt));
  return db.calendar.filter((c) => c.isPublic && c.status !== 'cancelled' && (!c.requiresApproval || canExecute(db.approvals.find((a) => a.id === c.approvalId))))
    .map((c) => ({ id: c.id, title: c.title, kind: c.kind, startAt: c.startAt, endAt: c.endAt, place: c.place }))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}

/** Org structure / secretariat directory: only KB articles that went through the full review cycle (published). */
export function publicKb(db: DB, section: 'structure' | 'secretariats') {
  return db.kb.filter((k) => k.section === section && k.status === 'published' && !k.demoSample).map((k) => ({ id: k.id, title: k.title, body: k.body }));
}

export function publicStats(db: DB, now = new Date()) {
  const c = publicContent(db, ['news', 'article', 'photo', 'video', 'announcement', 'event', 'album', 'press_release', 'initiative', 'reel', 'document'], now);
  return { published: c.length, episodes: publicEpisodes(db).length, events: publicCalendar(db).filter((e) => e.kind === 'event').length };
}


export interface PublicCounter { key: CounterKey; label: string; value: number; synthetic: boolean }
export interface PublicSite { sections: HomeSectionId[]; banners: PublicBanner[]; ticker: PublicBanner[]; counters: PublicCounter[]; autoplay: boolean }
/** Home-page configuration the visitor may see: visible sections in order, approved+live banners, and counters that are real or explicitly synthetic (Preview only). */
export function publicSite(db: DB, now = new Date()): PublicSite {
  if (APP_MODE === 'stable') return { sections: publicRemote() ? db.site.sections.filter((s) => s.visible).map((s) => s.id) : [], banners: [], ticker: [], counters: [], autoplay: false };
  const live = db.site.banners.filter((b) => bannerLive(b, now));
  const real: Partial<Record<CounterKey, number>> = {
    news: publicContent(db, ['news', 'announcement', 'article', 'press_release'], now).length, events: publicCalendar(db).filter((e) => new Date(e.startAt) >= now).length, episodes: publicEpisodes(db).length,
  };
  // Preview-only synthetic figures: fixed, clearly flagged. Stable shows only collector-backed counters once a privacy-preserving collector exists.
  const demo: Partial<Record<CounterKey, number>> = { visits: 12480, visitors: 3150, members: 30, online: 7, views: 40210 };
  return {
    sections: db.site.sections.filter((s) => s.visible).map((s) => s.id),
    banners: live.filter((b) => b.kind !== 'ticker').map(toPublicBanner),
    ticker: live.filter((b) => b.kind === 'ticker').map(toPublicBanner),
    counters: db.site.counters.filter((c) => c.visible).map((c) => ({ key: c.key, label: COUNTER_LABELS[c.key], value: (COUNTER_SOURCE[c.key] === 'content' ? real[c.key] : demo[c.key]) ?? 0, synthetic: COUNTER_SOURCE[c.key] === 'collector' })),
    autoplay: db.site.autoplay,
  };
}

/** The live visual identity for public pages: whitelisted fields of the ACTIVE, APPROVED theme (never drafts, reviewers or revisions). */
export function publicIdentity(db: DB) {
  return publicIdentityOf(resolveActive(db.designThemes, db.designState).identity);
}
