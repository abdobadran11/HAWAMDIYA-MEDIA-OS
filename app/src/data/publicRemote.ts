import type { PublicCountersRow } from '@/core/analytics';
import type { CalItem, ContentItem } from '@/core/types';
import type { PublicContent } from '@/core/content';
import type { ParsedLink } from '@/core/links';
import { introFrom, type IntroConfig, COUNTER_LABELS, HOME_SECTIONS, type CounterKey, type HomeSectionId, type PublicBanner } from '@/core/site';
import { emptyUnitPage, type UnitPage } from '@/core/unitPages';
import { isUnit } from '@/core/units';

export interface RemoteEpisode { id: string; unit: string; number: number; title: string; topic: string; secretariat: string; release: ParsedLink; shorts: ParsedLink[] }
export interface PublicRemote {
  content: PublicContent[];
  calendar: { id: string; title: string; kind: CalItem['kind']; startAt: string; endAt: string; place: string; unit: string }[];
  episodes: RemoteEpisode[];
  units: UnitPage[];
  banners: PublicBanner[];
  site: { sections: HomeSectionId[]; counters: CounterKey[]; autoplay: boolean; intro: IntroConfig } | null;
  counters: PublicCountersRow | null;
}
type Row = Record<string, unknown>;
export type PublicRows = Record<'content' | 'calendar' | 'episodes' | 'units' | 'banners' | 'site', Row[]> & { counters?: Row[] };

let remote: PublicRemote | null = null;
export const publicRemote = () => remote;

const list = <T,>(x: unknown) => (Array.isArray(x) ? (x as T[]) : []);
const text = (x: unknown) => String(x ?? '');
const optional = (x: unknown) => (x ? String(x) : undefined);
const LINKS: Record<string, string> = { news: '/news/', event: '/events/', episode: '/podcast/' };

export function setPublicRemote(rows: PublicRows | null) {
  if (!rows) { remote = null; return; }
  const site = rows.site[0];
  remote = {
    content: rows.content.map((r) => ({
      id: text(r.id), type: r.type as ContentItem['type'], title: text(r.title), summary: text(r.summary), body: text(r.body), media: list<ParsedLink>(r.media), images: list<string>(r.images),
      cover: optional(r.cover), category: r.category as ContentItem['category'], tags: list<string>(r.tags), pinned: r.pinned === true, breaking: r.breaking === true, publishedAt: optional(r.published_at),
      files: list<NonNullable<ContentItem['files']>[number]>(r.files), unit: text(r.unit), demoSample: false, relatedEvents: [],
    })),
    calendar: rows.calendar.map((r) => ({ id: text(r.id), title: text(r.title), kind: r.kind as CalItem['kind'], startAt: text(r.start_at), endAt: text(r.end_at), place: text(r.place), unit: text(r.unit) })),
    episodes: rows.episodes.map((r) => ({ id: text(r.id), unit: text(r.unit), number: Number(r.number), title: text(r.title), topic: text(r.topic), secretariat: text(r.secretariat), release: r.release_url as ParsedLink, shorts: list<ParsedLink>(r.shorts) })),
    units: rows.units.flatMap((r) => (isUnit(r.id) ? [{ ...emptyUnitPage(r.id), ...Object.fromEntries(Object.entries(r).filter(([, v]) => v)) } as UnitPage] : [])),
    banners: rows.banners.map((r) => ({
      id: text(r.id), kind: r.kind as PublicBanner['kind'], title: text(r.title), text: text(r.text), image: optional(r.image), embedUrl: optional(r.embed_url), sourceUrl: optional(r.source_url),
      linkTo: r.link_id ? `${LINKS[text(r.link_type)] ?? '/news/'}${text(r.link_id)}` : undefined, durationMs: Number(r.duration_ms), transition: r.transition as PublicBanner['transition'], showOn: r.show_on as PublicBanner['showOn'],
    })),
    site: site ? { sections: list<string>(site.sections).filter((s): s is HomeSectionId => (HOME_SECTIONS as readonly string[]).includes(s)), counters: list<string>(site.counters).filter((k): k is CounterKey => k in COUNTER_LABELS), autoplay: site.autoplay === true, intro: introFrom(site.intro) } : null,
    counters: (rows.counters?.[0] as unknown as PublicCountersRow) ?? null,
  };
}
