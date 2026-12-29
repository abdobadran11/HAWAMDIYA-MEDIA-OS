import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, FileText, Image as ImageIcon, ListTree, Mic, Network, Newspaper, PlayCircle } from 'lucide-react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import arLocale from '@fullcalendar/core/locales/ar';
import { useApp } from '@/app/context';
import { Badge, Card, Empty, PageHeader } from '@/ui/kit';
import { MediaEmbed } from '@/ui/Embed';
import { num } from '@/ui/format';
import { publicCalendar, publicContent, publicEpisodes, publicFacets, publicKb, publicStats, publicUnit } from '@/data/selectors';
import { CONTENT_CATEGORY_LABELS } from '@/core/content';
import { PRIVACY_INTRO, PRIVACY_SECTIONS, PRIVACY_UPDATED } from '@/core/privacy';
import { UNITS } from '@/core/units';
import type { ContentType } from '@/core/types';
import { ContentCard, Demo, EpisodeCard, EventCard, Grid, Shelf, useUnitFilter, Wrap } from './cards';
import { ContentArticle } from './ContentView';
import { Socials } from './Unit';

export function About() {
  const { db } = useApp();
  return (
    <Wrap>
      <PageHeader title="عن المنظومة" />
      <Card><p className="leading-8">منظومة إعلامية واحدة لأمانتي الحوامدية وأبو النمرس بحزب حماة الوطن. تنشر أخبار الأمانتين وفعالياتهما وصورهما، وبودكاست «صوت الأمانات» الذي يعرّف بدور الأمانات وخططها لخدمة الأهالي.</p></Card>
      <div className="mt-4 grid gap-4 md:grid-cols-2">{UNITS.map((u) => { const page = publicUnit(db, u.id); return (
        <Card key={u.id}><h2 className="card-title">{u.name}</h2><p className="my-2 line-clamp-4 whitespace-pre-line text-sm leading-7 text-muted">{page.about}</p><div className="flex flex-wrap gap-3"><Link className="link text-sm" to={`/unit/${u.id}`}>صفحة الأمانة</Link><Socials page={page} /></div></Card>); })}</div>
    </Wrap>
  );
}

export function Privacy() {
  return (
    <Wrap>
      <PageHeader title="سياسة الخصوصية" subtitle={`آخر تحديث: ${PRIVACY_UPDATED}`} />
      <Card className="space-y-6">
        <p className="leading-8">{PRIVACY_INTRO}</p>
        {PRIVACY_SECTIONS.map((s) => <section key={s.title}><h2 className="card-title mb-2">{s.title}</h2><ul className="list-disc space-y-1 ps-5 text-sm leading-7">{s.points.map((p) => <li key={p}>{p}</li>)}</ul></section>)}
      </Card>
    </Wrap>
  );
}

function ListPage({ title, types, icon, lead }: { title: string; types: ContentType[]; icon: ReactNode; lead?: (keep: (x: { unit: string }) => boolean) => ReactNode }) {
  const { db } = useApp(); const { filter, keep } = useUnitFilter();
  const all = publicContent(db, types).filter(keep);
  const { cats, tags } = publicFacets(all);
  const [cat, setCat] = useState(''); const [tag, setTag] = useState('');
  const items = all.filter((c) => (!cat || c.category === cat) && (!tag || c.tags.includes(tag)));
  const first = lead?.(keep);
  return (
    <Wrap>
      <PageHeader title={title} />
      {filter}
      {(cats.length > 1 || tags.length > 0) && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="تصفية المحتوى">
          <select aria-label="التصنيف" className="input !w-44" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">كل التصنيفات</option>{cats.map((k) => <option key={k} value={k}>{CONTENT_CATEGORY_LABELS[k]}</option>)}</select>
          <select aria-label="الوسم" className="input !w-44" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">كل الوسوم</option>{tags.map((t) => <option key={t} value={t}>{t}</option>)}</select>
        </div>
      )}
      {first}
      {items.length ? <Grid>{items.map((c) => <ContentCard key={c.id} c={c} />)}</Grid> : !first && <Card><Empty icon={icon} title="لا يوجد محتوى منشور بعد" /></Card>}
    </Wrap>
  );
}
function UpcomingEvents({ keep }: { keep: (x: { unit: string }) => boolean }) {
  const { db } = useApp(); const items = publicCalendar(db).filter((e) => keep(e) && new Date(e.endAt) >= new Date());
  return items.length ? <div className="mb-10"><Shelf title="مواعيد قادمة" to="/calendar"><Grid>{items.map((e) => <EventCard key={e.id} e={e} />)}</Grid></Shelf></div> : null;
}
export const News = () => <ListPage title="الأخبار والإعلانات" types={['news', 'announcement', 'article', 'press_release', 'initiative']} icon={<Newspaper />} />;
export const Events = () => <ListPage title="الفعاليات" types={['event']} icon={<CalendarDays />} lead={(keep) => <UpcomingEvents keep={keep} />} />;
export const Gallery = () => <ListPage title="معرض الصور" types={['photo', 'album']} icon={<ImageIcon />} />;
export const Videos = () => <ListPage title="معرض الفيديو" types={['video', 'reel']} icon={<PlayCircle />} />;
export const Documents = () => <ListPage title="المستندات" types={['document']} icon={<FileText />} />;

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
      <PageHeader title="بودكاست «صوت الأمانات»" subtitle="حوارات مع الأمانات للتعريف بدورها وخططها لخدمة الأهالي." />
      {eps.length ? <Grid>{eps.map((e) => <EpisodeCard key={e.id} e={e} />)}</Grid> : <Card><Empty icon={<Mic />} title="لا توجد حلقات منشورة بعد" /></Card>}
    </Wrap>
  );
}
export function PodcastEpisodePublic() {
  const { id } = useParams();
  const { db } = useApp();
  const e = publicEpisodes(db).find((x) => x.id === id);
  if (!e) return <Wrap><Card><Empty title="الحلقة غير متاحة" /></Card></Wrap>;
  return (
    <Wrap><article className="glass p-5 md:p-8 max-w-3xl mx-auto">
      <div className="flex gap-2 mb-3"><Badge tone="gold">الحلقة {num(e.number)}</Badge><Demo on={e.demoSample} /></div>
      <h1 className="text-3xl font-black mb-2">{e.title}</h1><p className="text-muted mb-4">{e.topic}</p>
      <MediaEmbed link={e.release} title={e.title} />
      {e.shorts.length > 0 && <><h2 className="font-bold mt-6 mb-2">مقاطع قصيرة</h2><div className="grid sm:grid-cols-2 gap-3">{e.shorts.map((s) => <MediaEmbed key={s.url} link={s} title={e.title} />)}</div></>}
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
        : <Card><Empty icon={<Network />} title="لم يُعتمد الهيكل التنظيمي للنشر العام بعد" /></Card>}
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
