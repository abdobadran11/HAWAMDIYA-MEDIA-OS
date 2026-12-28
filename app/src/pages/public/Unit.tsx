import type { ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { ExternalLink, Mail, MapPin, Phone, UserRound } from 'lucide-react';
import { useApp } from '@/app/context';
import type { ContentType } from '@/core/types';
import { mediaSrc } from '@/core/media';
import { SOCIAL_LABELS, SOCIAL_NETWORKS, type UnitPage } from '@/core/unitPages';
import { inUnit, isUnit, unitName, type UnitId } from '@/core/units';
import { publicCalendar, publicContent, publicEpisodes, publicUnit } from '@/data/selectors';
import { Card, Empty } from '@/ui/kit';
import { ContentCard, EpisodeCard, EventCard, Grid, Shelf, Wrap } from './cards';

export function Socials({ page }: { page: UnitPage }) {
  return <>{SOCIAL_NETWORKS.filter((n) => page[n]).map((n) => <a key={n} className="link inline-flex items-center gap-1 text-sm" href={page[n]} target="_blank" rel="noopener noreferrer">{SOCIAL_LABELS[n]} <ExternalLink size={13} /></a>)}</>;
}

const SHELVES: { title: string; to: string; types: ContentType[] }[] = [
  { title: 'الأخبار', to: '/news', types: ['news', 'announcement', 'article', 'press_release', 'initiative'] },
  { title: 'الفعاليات', to: '/events', types: ['event'] },
  { title: 'الصور', to: '/gallery', types: ['photo', 'album'] },
  { title: 'الفيديو', to: '/videos', types: ['video', 'reel'] },
  { title: 'المستندات', to: '/documents', types: ['document'] },
];

export function UnitPublic() {
  const { id } = useParams();
  if (!isUnit(id)) return <Wrap><Card><Empty title="الصفحة غير موجودة" /></Card></Wrap>;
  return <UnitView id={id} />;
}

function UnitView({ id }: { id: UnitId }) {
  const { db } = useApp();
  const page = publicUnit(db, id); const mine = (x: { unit: string }) => inUnit(x, id);
  const upcoming = publicCalendar(db).filter((e) => mine(e) && new Date(e.endAt) >= new Date()).slice(0, 3);
  const episodes = publicEpisodes(db).filter(mine).slice(0, 3);
  const shelves = SHELVES.map((s) => ({ ...s, items: publicContent(db, s.types).filter(mine).slice(0, 3) })).filter((s) => s.items.length);
  const facts: [ReactNode, string, string, string?][] = [
    [<UserRound key="s" size={18} />, 'أمين الأمانة', page.secretary], [<Phone key="p" size={18} />, 'الهاتف', page.phone, `tel:${page.phone.replace(/[^+0-9]/g, '')}`],
    [<Mail key="m" size={18} />, 'البريد', page.email, `mailto:${page.email}`], [<MapPin key="a" size={18} />, 'المقر', page.address],
  ];
  const known = facts.filter(([, , value]) => value);
  return (
    <>
      <div className="hero on-dark relative overflow-hidden">
        {page.cover ? <img src={mediaSrc(page.cover)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-50" /> : <div className="hero-rings absolute inset-0" aria-hidden="true" />}
        <div className="relative mx-auto flex max-w-6xl flex-col items-center gap-5 px-4 py-12 text-center md:flex-row md:text-start">
          <img src={mediaSrc(page.logo ?? 'brand/emblem.jpg')} alt="" width={112} height={112} className="h-28 w-28 rounded-full object-cover ring-4 ring-gold/70" />
          <div><h1 className="gold-text text-3xl font-black md:text-5xl">{unitName(id)}</h1><p className="mt-2 font-semibold text-white">حزب حماة الوطن</p></div>
        </div>
      </div>
      <Wrap>
        {(page.about || known.length > 0) && (
          <div className="grid gap-4 md:grid-cols-3">
            {page.about && <Card className="md:col-span-2"><h2 className="card-title mb-2">عن الأمانة</h2><p className="whitespace-pre-line leading-8">{page.about}</p></Card>}
            {(known.length > 0 || SOCIAL_NETWORKS.some((n) => page[n])) && <Card><h2 className="card-title mb-2">التواصل</h2>
              <dl className="space-y-2 text-sm">{known.map(([icon, label, value, href]) => <div key={label} className="flex items-center gap-2"><dt className="text-gold">{icon}<span className="sr-only">{label}</span></dt><dd>{href ? <a className="link" dir="ltr" href={href}>{value}</a> : value}</dd></div>)}</dl>
              <div className="mt-3 flex flex-wrap gap-3"><Socials page={page} /></div></Card>}
          </div>)}
        {upcoming.length > 0 && <Shelf title="مواعيد قادمة" to={`/events?unit=${id}`}><Grid>{upcoming.map((e) => <EventCard key={e.id} e={e} />)}</Grid></Shelf>}
        {shelves.map((s) => <Shelf key={s.to} title={s.title} to={`${s.to}?unit=${id}`}><Grid>{s.items.map((c) => <ContentCard key={c.id} c={c} />)}</Grid></Shelf>)}
        {episodes.length > 0 && <Shelf title="صوت الأمانات" to="/podcast"><Grid>{episodes.map((e) => <EpisodeCard key={e.id} e={e} />)}</Grid></Shelf>}
        {!upcoming.length && !shelves.length && !episodes.length && <Card className="mt-6"><Empty title="قريبًا" text="يظهر هنا ما تنشره الأمانة." /></Card>}
      </Wrap>
    </>
  );
}
