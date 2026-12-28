import { Link } from 'react-router-dom';
import { FileText, Pin, Siren } from 'lucide-react';
import { Badge } from '@/ui/kit';
import { MediaEmbed } from '@/ui/Embed';
import { fmtDate, fmtDateTime } from '@/ui/format';
import { unitName } from '@/core/units';
import { ATTACHMENT_LABELS, mediaSrc, type Attachment } from '@/core/media';
import { CONTENT_CATEGORY_LABELS, CONTENT_TYPE_LABELS, type PublicContent } from '@/core/content';

const Demo = ({ on }: { on: boolean }) => (on ? <Badge tone="red">نموذج تجريبي</Badge> : null);

function AttachedFile({ file }: { file: Attachment }) {
  const src = mediaSrc(file.path);
  if (file.kind === 'video') return <video src={src} controls preload="metadata" playsInline className="w-full rounded-xl bg-black" aria-label={file.name} />;
  if (file.kind === 'audio') return <audio src={src} controls preload="metadata" className="w-full" aria-label={file.name} />;
  return <a className="btn btn-ghost" href={src} target="_blank" rel="noopener noreferrer"><FileText size={16} /> {file.name} <span className="text-xs text-muted">{ATTACHMENT_LABELS.document}</span></a>;
}

/** The public article. Used by the public detail route AND by the internal "preview before publishing" panel, so the two can never drift apart. */
export function ContentArticle({ c, preview = false }: { c: PublicContent; preview?: boolean }) {
  const hero = c.cover ?? c.images[0]; const others = c.images.filter((s) => s !== hero);
  return (
    <article className="glass p-5 md:p-8 max-w-3xl mx-auto" aria-label={preview ? 'معاينة العرض العام' : undefined}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Badge tone="gold">{CONTENT_TYPE_LABELS[c.type]}</Badge>
        <Badge tone="blue">{unitName(c.unit)}</Badge>
        {c.category !== 'general' && <Badge tone="blue">{CONTENT_CATEGORY_LABELS[c.category]}</Badge>}
        {c.breaking && <Badge tone="red"><Siren size={12} className="inline" /> عاجل</Badge>}
        {c.pinned && <Badge tone="green"><Pin size={12} className="inline" /> مثبّت</Badge>}
        <Demo on={c.demoSample} />
      </div>
      <h1 className="text-3xl font-black mb-2">{c.title}</h1>
      <p className="text-xs text-muted mb-4">{c.publishedAt ? fmtDate(c.publishedAt) : 'لم يُنشر بعد'}</p>
      {hero && <img src={mediaSrc(hero)} alt="" className="w-full rounded-xl mb-4" loading="lazy" />}
      <p className="leading-8 whitespace-pre-line">{c.body}</p>
      {others.length > 0 && <div className="mt-6 grid grid-cols-2 gap-3">{others.map((src, i) => <a key={src} href={mediaSrc(src)} target="_blank" rel="noopener noreferrer" aria-label={`صورة ${i + 2}`}><img src={mediaSrc(src)} alt="" className="aspect-square w-full rounded-xl object-cover" loading="lazy" /></a>)}</div>}
      {(c.files ?? []).length > 0 && <div className="mt-6 space-y-4">{c.files!.map((f) => <AttachedFile key={f.path} file={f} />)}</div>}
      <div className="space-y-4 mt-6">{c.media.map((m) => <MediaEmbed key={m.url} link={m} title={c.title} />)}</div>
      {c.tags.length > 0 && <ul className="flex flex-wrap gap-2 mt-6" aria-label="الوسوم">{c.tags.map((t) => <li key={t}><Badge>{t}</Badge></li>)}</ul>}
      {c.relatedEvents.length > 0 && (
        <section className="mt-6" aria-label="فعاليات ذات صلة">
          <h2 className="font-bold mb-2">فعاليات ذات صلة</h2>
          <ul className="space-y-1 text-sm">{c.relatedEvents.map((e) => <li key={e.id}><Link className="link" to="/calendar">{e.title}</Link> <span className="text-muted">— {fmtDateTime(e.startAt)}</span></li>)}</ul>
        </section>
      )}
    </article>
  );
}

/** Breaking items strip for the home page (public, flagged, news-like). */
export function BreakingStrip({ items }: { items: PublicContent[] }) {
  if (!items.length) return null;
  return (
    <div role="region" aria-label="أخبار عاجلة" className="bg-red-700/90 text-white">
      <ul className="max-w-6xl mx-auto px-4 py-2 flex flex-wrap gap-x-6 gap-y-1 text-sm font-semibold">
        {items.map((c) => <li key={c.id}><Siren size={14} className="inline ml-1" /> <Link to={`/news/${c.id}`} className="underline underline-offset-2">{c.title}</Link></li>)}
      </ul>
    </div>
  );
}
