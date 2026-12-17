import type { DB } from './db';
import { isPublic, toPublic, type PublicContent } from '@/core/content';
import { isPublicEpisode } from '@/core/podcast';
import { canExecute } from '@/core/approvals';
import type { CalItem, ContentType } from '@/core/types';
import { APP_MODE } from './store';

/**
 * Everything the public site may read. Each selector returns whitelisted public shapes only:
 * no authors, approvals, drafts, minutes, attendees, costs or personal data.
 */
export function publicContent(db: DB, types: ContentType[], now = new Date()): PublicContent[] {
  if (APP_MODE === 'stable') return [];
  return db.content.filter((c) => types.includes(c.type) && isPublic(c, now)).map(toPublic)
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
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
  if (APP_MODE === 'stable') return [];
  return db.calendar.filter((c) => c.isPublic && c.status !== 'cancelled' && (!c.requiresApproval || canExecute(db.approvals.find((a) => a.id === c.approvalId))))
    .map((c) => ({ id: c.id, title: c.title, kind: c.kind, startAt: c.startAt, endAt: c.endAt, place: c.place }))
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}

/** Org structure / secretariat directory: only KB articles that went through the full review cycle (published). */
export function publicKb(db: DB, section: 'structure' | 'secretariats') {
  return db.kb.filter((k) => k.section === section && k.status === 'published' && !k.demoSample).map((k) => ({ id: k.id, title: k.title, body: k.body }));
}

export function publicStats(db: DB, now = new Date()) {
  const c = publicContent(db, ['news', 'article', 'photo', 'video', 'announcement', 'event', 'album'], now);
  return { published: c.length, episodes: publicEpisodes(db).length, events: publicCalendar(db).filter((e) => e.kind === 'event').length };
}
