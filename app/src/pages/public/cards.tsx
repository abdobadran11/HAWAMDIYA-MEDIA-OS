import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { CONTENT_TYPE_LABELS, type PublicContent } from '@/core/content';
import { mediaSrc } from '@/core/media';
import { inUnit, isUnit, unitName, UNITS } from '@/core/units';
import type { PublicCalItem, PublicEpisode } from '@/data/selectors';
import { Badge } from '@/ui/kit';
import { Tilt } from '@/ui/depth';
import { fmtDate, fmtDateTime, num } from '@/ui/format';

export const Wrap = ({ children }: { children: ReactNode }) => <div className="mx-auto max-w-6xl px-4 py-8">{children}</div>;
export const Demo = ({ on }: { on: boolean }) => (on ? <Badge tone="red">نموذج تجريبي</Badge> : null);
export const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;

export function Shelf({ title, to, children }: { title: string; to?: string; children: ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <div className="mb-4 flex items-end justify-between gap-3"><h2 className="gold-text text-2xl font-black">{title}</h2>{to && <Link className="link text-sm" to={to}>عرض الكل<span className="sr-only">: {title}</span></Link>}</div>
      {children}
    </section>
  );
}

export function ContentCard({ c }: { c: PublicContent }) {
  const image = c.cover ?? c.images[0];
  return (
    <Tilt className="h-full"><Link to={`/${c.type === 'event' ? 'events' : 'news'}/${c.id}`} className="glass block h-full overflow-hidden transition hover:shadow-glow">
      {image ? <img src={mediaSrc(image)} alt="" loading="lazy" className="aspect-video w-full object-cover" /> : <div className="card-blank aspect-video" aria-hidden="true"><img src="brand/emblem.jpg" alt="" loading="lazy" className="h-24 w-24 rounded-full" /></div>}
      <div className="p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2"><Badge tone="gold">{CONTENT_TYPE_LABELS[c.type]}</Badge><Badge tone="blue">{unitName(c.unit)}</Badge>{c.breaking && <Badge tone="red">عاجل</Badge>}{c.pinned && <Badge tone="green">مثبّت</Badge>}<Demo on={c.demoSample} /></div>
        <h3 className="font-bold leading-7">{c.title}</h3>
        {c.summary && <p className="mt-1 line-clamp-2 text-sm text-muted">{c.summary}</p>}
        <p className="mt-2 text-xs text-muted">{fmtDate(c.publishedAt)}</p>
      </div>
    </Link></Tilt>
  );
}

export function EventCard({ e }: { e: PublicCalItem }) {
  return (
    <div className="glass p-4"><Badge tone="blue">{unitName(e.unit)}</Badge><h3 className="mt-2 font-bold leading-7">{e.title}</h3>
      <p className="mt-1 text-sm text-muted">{fmtDateTime(e.startAt)}</p>{e.place && <p className="flex items-center gap-1 text-sm text-muted"><MapPin size={14} />{e.place}</p>}</div>
  );
}

export function EpisodeCard({ e }: { e: PublicEpisode }) {
  return (
    <Tilt className="h-full"><Link to={`/podcast/${e.id}`} className="glass block h-full p-5 transition hover:shadow-glow">
      <div className="mb-2 flex flex-wrap items-center gap-2"><Badge tone="gold">الحلقة {num(e.number)}</Badge><Demo on={e.demoSample} /></div>
      <h3 className="text-lg font-bold">{e.title}</h3><p className="mt-1 text-sm text-muted">{e.secretariat}</p>
    </Link></Tilt>
  );
}

export function useUnitFilter() {
  const [params, setParams] = useSearchParams();
  const asked = params.get('unit') ?? ''; const unit = isUnit(asked) ? asked : '';
  const filter = (
    <div role="group" aria-label="الأمانة" className="mb-5 flex flex-wrap gap-2">
      {[{ id: '', name: 'الأمانتان' }, ...UNITS].map((u) => <button key={u.id} aria-pressed={unit === u.id} onClick={() => setParams(u.id ? { unit: u.id } : {}, { replace: true })} className={`btn ${unit === u.id ? 'btn-gold' : 'btn-ghost'}`}>{u.name}</button>)}
    </div>
  );
  return { filter, keep: (x: { unit: string }) => inUnit(x, unit) };
}
