import type { DB } from './db';
import { isPublic, toPublic, type PublicContent } from '@/core/content';
import { isPublicEpisode } from '@/core/podcast';
import { canExecute } from '@/core/approvals';
import type { CalItem, ContentItem, ContentType } from '@/core/types';
import { APP_MODE } from './store';
import { publicRemote } from './publicRemote';
import { publicIdentityOf, resolveActive } from '@/core/design';
import type { ParsedLink } from '@/core/links';
import { counterFromRow } from '@/core/analytics';
import { introFrom, type IntroConfig, defaultSiteConfig, bannerLive, COUNTER_LABELS, COUNTER_SOURCE, toPublicBanner, type CounterKey, type HomeSectionId, type PublicBanner } from '@/core/site';
import { unitPageOf, type UnitPage } from '@/core/unitPages';
import { unitOf, type UnitId } from '@/core/units';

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

export interface PublicEpisode { id: string; unit: string; number: number; title: string; topic: string; secretariat: string; url: string; embedUrl?: string; embeddable: boolean; label: string; demoSample: boolean; shorts: ParsedLink[]; release: ParsedLink }
export function publicEpisodes(db: DB): PublicEpisode[] {
  const shape = (e: { id: string; unit: string; number: number; title: string; topic: string; secretariat: string; release: ParsedLink; shorts: ParsedLink[]; demoSample: boolean }): PublicEpisode => ({ ...e, url: e.release.url, embedUrl: e.release.embedUrl, embeddable: e.release.embeddable, label: e.release.label });
  const items = APP_MODE === 'stable' ? (publicRemote()?.episodes ?? []).map((e) => shape({ ...e, demoSample: false })) : db.episodes.filter((e) => isPublicEpisode(e, db.approvals)).map((e) => shape({ id: e.id, unit: unitOf(e), number: e.number, title: e.title, topic: e.topic, secretariat: e.secretariat, release: e.releaseUrl!, shorts: e.shorts, demoSample: e.demoSample }));
  return items.sort((a, b) => b.number - a.number);
}

export interface PublicCalItem { id: string; title: string; kind: CalItem['kind']; startAt: string; endAt: string; place: string; unit: string }
export function publicCalendar(db: DB): PublicCalItem[] {
  if (APP_MODE === 'stable') return [...(publicRemote()?.calendar ?? [])].sort((a, b) => a.startAt.localeCompare(b.startAt));
  return db.calendar.filter((c) => c.isPublic && c.status !== 'cancelled' && (!c.requiresApproval || canExecute(db.approvals.find((a) => a.id === c.approvalId))))
    .map((c) => ({ id: c.id, title: c.title, kind: c.kind, startAt: c.startAt, endAt: c.endAt, place: c.place, unit: unitOf(c) }))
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
/** Counters of the shared version: the chosen ones that are really counted, never a made-up figure. */
export function publicCounterValues(published: Partial<Record<CounterKey, number>>): PublicCounter[] {
  const r = publicRemote();
  return (r?.site?.counters ?? []).flatMap((key) => { const value = counterFromRow(key, r!.counters) ?? published[key]; return value === undefined ? [] : [{ key, label: COUNTER_LABELS[key], value, synthetic: false }]; });
}
/** Home-page configuration the visitor may see: visible sections in order, approved+live banners, and counters that are real or explicitly synthetic (Preview only). */
export function publicSite(db: DB, now = new Date()): PublicSite {
  const real: Partial<Record<CounterKey, number>> = {
    news: publicContent(db, ['news', 'announcement', 'article', 'press_release'], now).length, events: publicCalendar(db).filter((e) => new Date(e.startAt) >= now).length, episodes: publicEpisodes(db).length,
  };
  if (APP_MODE === 'stable') {
    const r = publicRemote(); const banners = r?.banners ?? [];
    return { sections: r?.site?.sections ?? defaultSiteConfig('').sections.filter((s) => s.visible).map((s) => s.id), banners: banners.filter((b) => b.kind !== 'ticker'), ticker: banners.filter((b) => b.kind === 'ticker'), counters: publicCounterValues(real), autoplay: r?.site?.autoplay ?? true };
  }
  const live = db.site.banners.filter((b) => bannerLive(b, now));
  // Preview-only synthetic figures: fixed and clearly flagged.
  const demo: Partial<Record<CounterKey, number>> = { visits: 12480, visitors: 3150, members: 30, online: 7, views: 40210 };
  return {
    sections: db.site.sections.filter((s) => s.visible).map((s) => s.id),
    banners: live.filter((b) => b.kind !== 'ticker').map(toPublicBanner),
    ticker: live.filter((b) => b.kind === 'ticker').map(toPublicBanner),
    counters: db.site.counters.filter((c) => c.visible).map((c) => ({ key: c.key, label: COUNTER_LABELS[c.key], value: (COUNTER_SOURCE[c.key] === 'content' ? real[c.key] : demo[c.key]) ?? 0, synthetic: COUNTER_SOURCE[c.key] === 'collector' })),
    autoplay: db.site.autoplay,
  };
}

export function publicIntro(db: DB): IntroConfig {
  return APP_MODE === 'stable' ? introFrom(publicRemote()?.site?.intro) : db.site.intro;
}
export function publicUnit(db: DB, id: UnitId): UnitPage {
  return unitPageOf(APP_MODE === 'stable' ? publicRemote()?.units ?? [] : db.unitPages, id);
}

/** The live visual identity for public pages: whitelisted fields of the ACTIVE, APPROVED theme (never drafts, reviewers or revisions). */
export function publicIdentity(db: DB) {
  return publicIdentityOf(resolveActive(db.designThemes, db.designState).identity);
}
