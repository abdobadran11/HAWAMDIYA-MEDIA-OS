import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Mic, Newspaper, CalendarDays, Image as ImageIcon, PlayCircle, Network, ListTree, FileText } from 'lucide-react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import arLocale from '@fullcalendar/core/locales/ar';
import { useApp } from '@/app/context';
import { SOCIAL } from '@/app/config';
import { Badge, Card, Empty, PageHeader } from '@/ui/kit';
import { MediaEmbed } from '@/ui/Embed';
import { fmtDate, fmtDateTime, num } from '@/ui/format';
import { publicBreaking, publicCalendar, publicContent, publicEpisodes, publicFacets, publicKb, publicSite, publicStats } from '@/data/selectors';
import type { HomeSectionId } from '@/core/site';
import { APP_MODE } from '@/data/store';
import { BannerCarousel, CounterStrip, Ticker } from './HomeParts';
import type { PublicContent } from '@/core/content';
import { CONTENT_CATEGORY_LABELS, CONTENT_TYPE_LABELS } from '@/core/content';
import { BreakingStrip, ContentArticle } from './ContentView';
import { IntroVideo } from './IntroVideo';
import { Coin3D, DepthStage, Reveal, Tilt } from '@/ui/depth';

const Wrap = ({ children }: { children: React.ReactNode }) => <div className="max-w-6xl mx-auto px-4 py-8">{children}</div>;
const Demo = ({ on }: { on: boolean }) => (on ? <Badge tone="red">نموذج تجريبي</Badge> : null);

function ContentCard({ c, base }: { c: PublicContent; base: string }) {
  return (
    <Tilt><Link to={`${base}/${c.id}`} className="glass p-4 block hover:shadow-glow transition">
      {(c.cover ?? c.images[0]) && <img src={c.cover ?? c.images[0]} alt="" loading="lazy" className="w-full h-40 object-cover rounded-xl mb-3" />}
      <div className="flex flex-wrap items-center gap-2 mb-2"><Badge tone="gold">{CONTENT_TYPE_LABELS[c.type]}</Badge>{c.breaking && <Badge tone="red">عاجل</Badge>}{c.pinned && <Badge tone="green">مثبّت</Badge>}<Demo on={c.demoSample} /></div>
      <h3 className="font-bold">{c.title}</h3>
      <p className="text-sm text-muted mt-1 line-clamp-2">{c.summary}</p>
      <p className="text-xs text-muted mt-2">{fmtDate(c.publishedAt)}</p>
    </Link></Tilt>
  );
}

export function Home() {
  const { db } = useApp();
  const site = publicSite(db);
  const news = publicContent(db, ['news', 'announcement', 'article', 'press_release']).slice(0, 3);
  const breaking = publicBreaking(db);
  const eps = publicEpisodes(db).slice(0, 3);
  const events = publicCalendar(db).filter((e) => new Date(e.startAt) >= new Date()).slice(0, 3);
  const photos = publicContent(db, ['album', 'photo']).slice(0, 6);
  const videos = publicContent(db, ['video']).slice(0, 3);
  const H2 = ({ children, first }: { children: React.ReactNode; first?: boolean }) => <h2 className={`text-2xl font-black mb-4 gold-text ${first ? '' : 'mt-10'}`}>{children}</h2>;
  const sections: Record<HomeSectionId, React.ReactNode> = {
    hero: (
      <DepthStage className="h-[46vh] md:h-[62vh]" contentClassName="absolute inset-x-0 bottom-0"
        layers={[
          { depth: 0.25, decorative: false, node: <img src="brand/cover.jpg" alt="غلاف أمانة مدينة الحوامدية — حزب حماة الوطن" className="w-full h-full object-cover" fetchPriority="high" /> },
          { depth: 0, node: <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgb(7 11 46 / .15), rgb(7 11 46 / .92))' }} /> },
          { depth: 0.9, className: 'hidden md:flex items-center justify-end p-12', node: <Coin3D src="brand/logo.jpg" /> },
        ]}>
        <div className="max-w-6xl mx-auto px-4 pb-8">
          <h1 className="text-3xl md:text-5xl font-black gold-text">منظومة الإدارة الإعلامية</h1>
          <p className="mt-2 text-lg md:text-xl font-semibold text-white">أمانة مدينة الحوامدية — حزب حماة الوطن</p>
          <p className="text-gold-300 font-bold mt-1">« معاً نحميه .. معاً نبنيه »</p>
          <div className="flex flex-wrap gap-2 mt-5">
            <Link to="/podcast" className="btn btn-gold"><Mic size={16} /> بودكاست «صوت الأمانات»</Link>
            <a href={SOCIAL.facebook} target="_blank" rel="noopener noreferrer" className="btn btn-ghost text-white">صفحتنا على فيسبوك <ExternalLink size={14} /></a>
          </div>
        </div>
      </DepthStage>
    ),
    banners: <BannerCarousel banners={site.banners} autoplay={site.autoplay} />,
    quick: (
      <div className="grid md:grid-cols-3 gap-4 mb-10">
        {[{ i: <Newspaper />, t: 'الأخبار المعتمدة', d: 'كل خبر يمر بمراجعة واعتماد قبل نشره.', to: '/news' }, { i: <Mic />, t: 'صوت الأمانات', d: 'حوارات مع الأمانات النوعية لخدمة أهالي الحوامدية.', to: '/podcast' }, { i: <CalendarDays />, t: 'الفعاليات والتقويم', d: 'مواعيد الفعاليات العامة المعتمدة.', to: '/calendar' }].map((x) => (
          <Tilt key={x.to}><Link to={x.to} className="glass p-5 block hover:shadow-glow transition"><div className="text-gold mb-2">{x.i}</div><h2 className="font-black">{x.t}</h2><p className="text-sm text-muted mt-1">{x.d}</p></Link></Tilt>
        ))}
      </div>
    ),
    news: <><H2 first>آخر الأخبار</H2>{news.length ? <div className="grid md:grid-cols-3 gap-4">{news.map((c) => <ContentCard key={c.id} c={c} base="/news" />)}</div> : <Card><Empty title="لا توجد أخبار منشورة بعد" text="تظهر هنا الأخبار بعد اعتمادها." /></Card>}</>,
    podcast: <><H2>حلقات البودكاست</H2>{eps.length ? <div className="grid md:grid-cols-3 gap-4">{eps.map((e) => <Tilt key={e.id}><Link to={`/podcast/${e.id}`} className="glass p-4 block"><Badge tone="gold">الحلقة {num(e.number)}</Badge> <Demo on={e.demoSample} /><h3 className="font-bold mt-2">{e.title}</h3></Link></Tilt>)}</div> : <Card><Empty title="لا توجد حلقات معتمدة منشورة بعد" /></Card>}</>,
    events: <><H2>فعاليات قادمة</H2>{events.length ? <div className="grid md:grid-cols-3 gap-4">{events.map((e) => <Card key={e.id}><h3 className="font-bold">{e.title}</h3><p className="text-sm text-muted mt-1">{fmtDateTime(e.startAt)}</p><p className="text-sm text-muted">{e.place}</p></Card>)}</div> : <Card><Empty title="لا توجد فعاليات عامة معتمدة قادمة" /></Card>}</>,
    gallery: <><H2>معرض الصور</H2>{photos.length ? <div className="grid md:grid-cols-3 gap-4">{photos.map((c) => <ContentCard key={c.id} c={c} base="/news" />)}</div> : <Card><Empty title="لا توجد صور منشورة بعد" /></Card>}<p className="mt-2"><Link className="link" to="/gallery">كل الصور</Link></p></>,
    videos: <><H2>معرض الفيديوهات</H2>{videos.length ? <div className="grid md:grid-cols-3 gap-4">{videos.map((c) => <ContentCard key={c.id} c={c} base="/news" />)}</div> : <Card><Empty title="لا توجد فيديوهات منشورة بعد" /></Card>}<p className="mt-2"><Link className="link" to="/videos">كل الفيديوهات</Link></p></>,
    counters: <CounterStrip counters={site.counters} demo={APP_MODE === 'preview'} />,
    links: <Card><h2 className="font-black mb-2">الروابط الرسمية</h2><a className="link" href={SOCIAL.facebook} target="_blank" rel="noopener noreferrer">الصفحة الرسمية على فيسبوك</a></Card>,
  };
  const body = site.sections.filter((id) => !['hero', 'banners'].includes(id));
  return (
    <>
      <IntroVideo />
      <Ticker items={site.ticker} />
      <BreakingStrip items={breaking} />
      {site.sections.includes('hero') && sections.hero}
      {site.sections.includes('banners') && sections.banners}
      <Wrap><div className="space-y-2">{body.map((id) => <Reveal key={id}>{sections[id]}</Reveal>)}</div></Wrap>
    </>
  );
}

export function About() {
  return (
    <Wrap>
      <PageHeader title="التعريف بالأمانة" />
      <Card className="space-y-3 leading-8">
        <p>أمانة مدينة الحوامدية — حزب حماة الوطن. تعمل أمانة الإعلام على التعريف بدور الأمانات النوعية وإبراز جهودها وخطتها لخدمة أهالي الحوامدية، من خلال بودكاست «صوت الأمانات» والتغطيات الميدانية والمحتوى الرقمي.</p>
        <p className="text-sm text-muted">لا تُعرض هنا بيانات داخلية. يُستكمل هذا القسم بنص رسمي معتمد من الأمانة قبل اعتماد الموقع الرسمي.</p>
        <p><a className="link" href={SOCIAL.facebook} target="_blank" rel="noopener noreferrer">الصفحة الرسمية على فيسبوك</a></p>
      </Card>
    </Wrap>
  );
}

function ListPage({ title, types, base, icon }: { title: string; types: Parameters<typeof publicContent>[1]; base: string; icon: React.ReactNode }) {
  const { db } = useApp();
  const all = publicContent(db, types);
  const { cats, tags } = publicFacets(all);
  const [cat, setCat] = useState(''); const [tag, setTag] = useState('');
  const items = all.filter((c) => (!cat || c.category === cat) && (!tag || c.tags.includes(tag)));
  return (
    <Wrap>
      <PageHeader title={title} />
      {(cats.length > 1 || tags.length > 0) && (
        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="تصفية المحتوى">
          <select aria-label="التصنيف" className="input !w-44" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">كل التصنيفات</option>{cats.map((k) => <option key={k} value={k}>{CONTENT_CATEGORY_LABELS[k]}</option>)}</select>
          <select aria-label="الوسم" className="input !w-44" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">كل الوسوم</option>{tags.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </div>
      )}
      {items.length ? <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">{items.map((c) => <ContentCard key={c.id} c={c} base={base} />)}</div> : <Card><Empty icon={icon} title="لا يوجد محتوى منشور بعد" text="يظهر هنا المحتوى بعد مراجعته واعتماده فقط." /></Card>}
    </Wrap>
  );
}
export const News = () => <ListPage title="الأخبار والإعلانات" types={['news', 'announcement', 'article', 'press_release', 'initiative']} base="/news" icon={<Newspaper />} />;
export const Events = () => <ListPage title="الفعاليات" types={['event']} base="/events" icon={<CalendarDays />} />;
export const Gallery = () => <ListPage title="معرض الصور" types={['photo', 'album']} base="/news" icon={<ImageIcon />} />;
export const Videos = () => <ListPage title="معرض الفيديو" types={['video', 'reel']} base="/news" icon={<PlayCircle />} />;
export const Documents = () => <ListPage title="المستندات" types={['document']} base="/news" icon={<FileText />} />;

export function ContentDetail() {
  const { id } = useParams();
  const { db } = useApp();
  const c = publicContent(db, ['news', 'announcement', 'article', 'event', 'photo', 'album', 'video', 'press_release', 'initiative', 'reel', 'document']).find((x) => x.id === id);
  if (!c) return <Wrap><Card><Empty title="المحتوى غير متاح" text="قد يكون غير منشور أو لم يُعتمد بعد." /><div className="text-center"><Link className="link" to="/news">العودة للأخبار</Link></div></Card></Wrap>;
  return (
    <Wrap>
      <ContentArticle c={c} />
      <p className="max-w-3xl mx-auto"><Link to="/news" className="link inline-flex items-center gap-1 mt-6 text-sm"><ArrowLeft size={14} /> العودة للأخبار</Link></p>
    </Wrap>
  );
}

export function PodcastPublic() {
  const { db } = useApp();
  const eps = publicEpisodes(db);
  return (
    <Wrap>
      <PageHeader title="بودكاست «صوت الأمانات»" subtitle="حوارات ودّية مع الأمانات النوعية للتعريف بدورها وخططها لخدمة أهالي الحوامدية." />
      {eps.length ? <div className="grid md:grid-cols-2 gap-4">{eps.map((e) => (
        <Tilt key={e.id}><Link to={`/podcast/${e.id}`} className="glass p-5 block hover:shadow-glow transition">
          <div className="flex gap-2 items-center mb-2"><Badge tone="gold">الحلقة {num(e.number)}</Badge><Demo on={e.demoSample} /></div>
          <h2 className="font-bold text-lg">{e.title}</h2><p className="text-sm text-muted mt-1">{e.secretariat}</p>
        </Link></Tilt>))}</div>
        : <Card><Empty icon={<Mic />} title="لا توجد حلقات منشورة بعد" text="تظهر الحلقة هنا بعد اعتماد نشرها وإضافة رابطها الرسمي." /></Card>}
    </Wrap>
  );
}
export function PodcastEpisodePublic() {
  const { id } = useParams();
  const { db } = useApp();
  const e = publicEpisodes(db).find((x) => x.id === id);
  if (!e) return <Wrap><Card><Empty title="الحلقة غير متاحة" /></Card></Wrap>;
  const ep = db.episodes.find((x) => x.id === e.id)!;
  return (
    <Wrap><article className="glass p-5 md:p-8 max-w-3xl mx-auto">
      <div className="flex gap-2 mb-3"><Badge tone="gold">الحلقة {num(e.number)}</Badge><Demo on={e.demoSample} /></div>
      <h1 className="text-3xl font-black mb-2">{e.title}</h1><p className="text-muted mb-4">{e.topic}</p>
      {ep.releaseUrl && <MediaEmbed link={ep.releaseUrl} title={e.title} />}
      {ep.shorts.length > 0 && <><h2 className="font-bold mt-6 mb-2">مقاطع قصيرة</h2><div className="grid sm:grid-cols-2 gap-3">{ep.shorts.map((s) => <MediaEmbed key={s.url} link={s} title={e.title} />)}</div></>}
    </article></Wrap>
  );
}

export function OrgPublic() {
  const { db } = useApp();
  const items = publicKb(db, 'structure');
  return (
    <Wrap>
      <PageHeader title="الهيكل التنظيمي المعتمد للنشر" />
      {items.length ? <div className="space-y-4">{items.map((i) => <Card key={i.id}><h2 className="font-bold text-lg">{i.title}</h2><p className="mt-2 leading-8 whitespace-pre-line">{i.body}</p></Card>)}</div>
        : <Card><Empty icon={<Network />} title="لم يُعتمد الهيكل التنظيمي للنشر العام بعد" text="يمر المحتوى التنظيمي بدورة مراجعة واعتماد قبل ظهوره هنا." /></Card>}
    </Wrap>
  );
}
export function DirectoryPublic() {
  const { db } = useApp();
  const items = publicKb(db, 'secretariats');
  return (
    <Wrap>
      <PageHeader title="دليل الأمانات" />
      {items.length ? <div className="grid md:grid-cols-2 gap-4">{items.map((i) => <Card key={i.id}><h2 className="font-bold">{i.title}</h2><p className="text-sm mt-2 whitespace-pre-line">{i.body}</p></Card>)}</div>
        : <Card><Empty icon={<ListTree />} title="لم يُعتمد دليل الأمانات للنشر العام بعد" /></Card>}
    </Wrap>
  );
}

export function CalendarPublic() {
  const { db } = useApp();
  const events = useMemo(() => publicCalendar(db).map((e) => ({ id: e.id, title: e.title, start: e.startAt, end: e.endAt })), [db]);
  return (
    <Wrap>
      <PageHeader title="التقويم العام" subtitle="الفعاليات والمواعيد العامة المعتمدة فقط." />
      <Card><FullCalendar plugins={[dayGridPlugin, listPlugin]} locale={arLocale} direction="rtl" initialView="dayGridMonth" events={events} height="auto" headerToolbar={{ start: 'title', end: 'dayGridMonth,listMonth prev,next' }} /></Card>
    </Wrap>
  );
}

export function StatsPublic() {
  const { db } = useApp();
  const s = publicStats(db);
  return (
    <Wrap>
      <PageHeader title="الإحصائيات العامة" subtitle="أرقام تُحسب من المحتوى المنشور والمعتمد فقط." />
      <div className="grid sm:grid-cols-3 gap-4">
        {[['محتوى منشور', s.published], ['حلقات منشورة', s.episodes], ['فعاليات عامة معتمدة', s.events]].map(([l, v]) => (
          <div key={l as string} className="glass p-5 text-center"><div className="text-4xl font-black gold-text">{num(v as number)}</div><div className="text-sm text-muted mt-1">{l}</div></div>))}
      </div>
      <p className="text-xs text-muted mt-4">في نسخة Preview تُحسب الأرقام من بيانات صناعية.</p>
    </Wrap>
  );
}
