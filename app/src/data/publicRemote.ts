import type { CalItem, ContentItem } from '@/core/types';
import type { PublicContent } from '@/core/content';

/** What the public views of the shared backend returned. Null until loaded, and always null in Preview. */
export interface PublicRemote { content: (PublicContent & { unit?: string })[]; calendar: { id: string; title: string; kind: CalItem['kind']; startAt: string; endAt: string; place: string; unit?: string }[] }
let remote: PublicRemote | null = null;
export const publicRemote = () => remote;
type Row = Record<string, unknown>;
const list = <T,>(x: unknown) => (Array.isArray(x) ? (x as T[]) : []);
export function setPublicRemote(content: Row[] | null, calendar: Row[] | null) {
  if (!content || !calendar) { remote = null; return; }
  remote = {
    content: content.map((r) => ({
      id: String(r.id), type: r.type as ContentItem['type'], title: String(r.title ?? ''), summary: String(r.summary ?? ''), body: String(r.body ?? ''),
      media: list<ContentItem['media'][number]>(r.media), images: list<ContentItem['images'][number]>(r.images), cover: (r.cover ?? undefined) as ContentItem['cover'], category: r.category as ContentItem['category'],
      tags: list<string>(r.tags), pinned: r.pinned === true, breaking: r.breaking === true, publishedAt: r.published_at ? String(r.published_at) : undefined, demoSample: false, relatedEvents: [], unit: String(r.unit ?? ''),
    })),
    calendar: calendar.map((r) => ({ id: String(r.id), title: String(r.title ?? ''), kind: r.kind as CalItem['kind'], startAt: String(r.start_at), endAt: String(r.end_at), place: String(r.place ?? ''), unit: String(r.unit ?? '') })),
  };
}
