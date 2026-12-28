import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarDays, LogIn, Mic, Newspaper } from 'lucide-react';
import { useApp } from '@/app/context';
import type { HomeSectionId } from '@/core/site';
import { mediaSrc } from '@/core/media';
import { UNITS } from '@/core/units';
import { publicBreaking, publicCalendar, publicContent, publicEpisodes, publicIntro, publicSite, publicUnit } from '@/data/selectors';
import { APP_MODE } from '@/data/store';
import { Card, Empty } from '@/ui/kit';
import { Coin3D, DepthStage, Reveal, Tilt } from '@/ui/depth';
import { Intro } from '@/ui/intro/Intro';
import { ContentCard, EpisodeCard, EventCard, Grid, Shelf, Wrap } from './cards';
import { BreakingStrip } from './ContentView';
import { BannerCarousel, CounterStrip, Ticker } from './HomeParts';
import { Socials } from './Unit';

function Hero() {
  const { me } = useApp();
  return (
    <DepthStage className="hero on-dark" contentClassName="relative mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 py-12 text-center md:flex-row md:justify-between md:py-20 md:text-start"
      layers={[{ depth: 0.25, node: <div className="hero-rings" /> }, { depth: 0.6, node: <div className="hero-rings hero-rings-far" /> }]}>
      <div className="md:order-1"><Coin3D src="brand/emblem.jpg" /></div>
      <div>
        <h1 className="gold-text text-3xl font-black leading-tight md:text-5xl">منظومة الإدارة الإعلامية</h1>
        <p className="mt-3 text-lg font-semibold text-white md:text-2xl">أمانتا الحوامدية وأبو النمرس</p>
        <p className="mt-1 font-bold text-gold-300">حزب حماة الوطن « معاً نحميه .. معاً نبنيه »</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2 md:justify-start">
          <Link to="/news" className="btn btn-gold"><Newspaper size={16} /> الأخبار</Link>
          <Link to="/podcast" className="btn btn-ghost text-white"><Mic size={16} /> صوت الأمانات</Link>
          {!me && <Link to="/login" className="btn btn-ghost text-white"><LogIn size={16} /> دخول الفريق</Link>}
        </div>
      </div>
    </DepthStage>
  );
}

function UnitCards() {
  const { db } = useApp();
  return (
    <section aria-label="الأمانتان" className="grid gap-4 md:grid-cols-2">
      {UNITS.map((u) => { const page = publicUnit(db, u.id); return (
        <Tilt key={u.id}><Link to={`/unit/${u.id}`} className="glass flex items-center gap-4 p-5 transition hover:shadow-glow">
          <img src={mediaSrc(page.logo ?? 'brand/emblem.jpg')} alt="" width={72} height={72} className="h-[72px] w-[72px] shrink-0 rounded-full object-cover ring-2 ring-gold/60" />
          <span className="min-w-0 flex-1"><span className="block text-xl font-black">{u.name}</span><span className="mt-1 line-clamp-2 block text-sm text-muted">{page.about || 'الأخبار والفعاليات والصور'}</span></span>
          <ArrowLeft className="shrink-0 text-gold" />
        </Link></Tilt>); })}
    </section>
  );
}

export function Home() {
  const { db } = useApp();
  const site = publicSite(db);
  const news = publicContent(db, ['news', 'announcement', 'article', 'press_release', 'initiative']).slice(0, 6);
  const photos = publicContent(db, ['album', 'photo']).slice(0, 3);
  const videos = publicContent(db, ['video', 'reel']).slice(0, 3);
  const episodes = publicEpisodes(db).slice(0, 3);
  const events = publicCalendar(db).filter((e) => new Date(e.endAt) >= new Date()).slice(0, 3);
  const shelf = <T,>(title: string, to: string, items: T[], card: (x: T) => ReactNode) => (items.length ? <Shelf title={title} to={to}><Grid>{items.map(card)}</Grid></Shelf> : null);
  const sections: Record<HomeSectionId, ReactNode> = {
    hero: <Hero />,
    units: <UnitCards />,
    banners: <BannerCarousel banners={site.banners} autoplay={site.autoplay} />,
    quick: <nav aria-label="روابط سريعة" className="flex flex-wrap gap-2"><Link to="/news" className="btn btn-ghost"><Newspaper size={16} /> الأخبار</Link><Link to="/calendar" className="btn btn-ghost"><CalendarDays size={16} /> التقويم</Link><Link to="/podcast" className="btn btn-ghost"><Mic size={16} /> صوت الأمانات</Link></nav>,
    news: shelf('آخر الأخبار', '/news', news, (c) => <ContentCard key={c.id} c={c} />),
    podcast: shelf('صوت الأمانات', '/podcast', episodes, (e) => <EpisodeCard key={e.id} e={e} />),
    events: shelf('فعاليات قادمة', '/events', events, (e) => <EventCard key={e.id} e={e} />),
    gallery: shelf('الصور', '/gallery', photos, (c) => <ContentCard key={c.id} c={c} />),
    videos: shelf('الفيديو', '/videos', videos, (c) => <ContentCard key={c.id} c={c} />),
    counters: <CounterStrip counters={site.counters} demo={APP_MODE === 'preview'} />,
    links: <Card>{UNITS.map((u) => <div key={u.id} className="flex flex-wrap items-center gap-3"><b>{u.name}</b><Socials page={publicUnit(db, u.id)} /></div>)}</Card>,
  };
  const wide: HomeSectionId[] = ['hero', 'banners'];
  const nothingYet = ![news, photos, videos, episodes, events].some((x) => x.length);
  return (
    <>
      <Intro intro={publicIntro(db)} />
      <Ticker items={site.ticker} />
      <BreakingStrip items={publicBreaking(db)} />
      {wide.filter((id) => site.sections.includes(id)).map((id) => <div key={id}>{sections[id]}</div>)}
      <Wrap>
        {site.sections.filter((id) => !wide.includes(id) && sections[id]).map((id) => <Reveal key={id} className="mt-10 first:mt-0">{sections[id]}</Reveal>)}
        {nothingYet && <Card className="mt-10"><Empty title="قريبًا" text="تظهر هنا أخبار الأمانتين وفعالياتهما فور نشرها." /></Card>}
      </Wrap>
    </>
  );
}
