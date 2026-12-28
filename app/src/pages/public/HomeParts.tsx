import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pause, Play } from 'lucide-react';
import type { PublicCounter } from '@/data/selectors';
import type { PublicBanner } from '@/core/site';
import { mediaSrc } from '@/core/media';
import { Badge } from '@/ui/kit';
import { MediaEmbed } from '@/ui/Embed';
import { num } from '@/ui/format';

const useReducedMotion = () => {
  const [r, setR] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { const m = window.matchMedia?.('(prefers-reduced-motion: reduce)'); if (!m) return; const f = () => setR(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return r;
};
const useIsMobile = () => {
  const [m, setM] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 767px)').matches);
  useEffect(() => { const q = window.matchMedia?.('(max-width: 767px)'); if (!q) return; const f = () => setM(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  return m;
};

/** Banner carousel: pausable, no autoplay under reduced-motion or when the site disables it, per-device filtering, video never autoplays and never plays sound by itself. */
export function BannerCarousel({ banners, autoplay }: { banners: PublicBanner[]; autoplay: boolean }) {
  const mobile = useIsMobile(); const reduced = useReducedMotion();
  const items = banners.filter((b) => b.showOn === 'all' || (b.showOn === 'mobile') === mobile);
  const [i, setI] = useState(0); const [paused, setPaused] = useState(false);
  const cur = items[i % Math.max(items.length, 1)];
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const running = autoplay && !reduced && !paused && items.length > 1 && cur?.kind !== 'video';
  useEffect(() => { clearTimeout(timer.current); if (running && cur) timer.current = setTimeout(() => setI((x) => (x + 1) % items.length), cur.durationMs); return () => clearTimeout(timer.current); }, [running, cur, items.length, i]);
  if (!items.length || !cur) return null;
  const body = (
    <div className={`relative overflow-hidden rounded-2xl glass min-h-[180px] md:min-h-[260px] flex items-end ${reduced ? '' : cur.transition === 'slide' ? 'hm-slide' : 'hm-fade'}`} key={cur.id}>
      {cur.kind === 'video' && cur.embedUrl ? <div className="w-full aspect-video"><MediaEmbed link={{ ok: true, kind: cur.embedUrl.includes('facebook') ? 'facebook_video' : cur.embedUrl.includes('drive.google') ? 'google_drive_file' : 'youtube_video', url: cur.sourceUrl ?? '', embedUrl: cur.embedUrl, embeddable: true, label: cur.title }} title={cur.title} /></div>
        : <>
          {cur.image && <img src={mediaSrc(cur.image)} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" loading="lazy" />}
          <div className="absolute inset-0 bg-gradient-to-t from-navy-950/95 to-transparent" aria-hidden="true" />
          <div className="on-dark relative p-5 md:p-8"><h2 className="text-xl md:text-3xl font-black gold-text">{cur.title}</h2>{cur.text && <p className="mt-2 text-sm md:text-base">{cur.text}</p>}</div>
        </>}
    </div>
  );
  return (
    <section aria-roledescription="carousel" aria-label="البنرات الإعلامية" className="max-w-6xl mx-auto px-4 mt-6">
      {cur.linkTo ? <Link to={cur.linkTo} className="block focus-visible:outline outline-2 outline-gold rounded-2xl">{body}</Link> : body}
      {items.length > 1 && (
        <div className="flex items-center gap-2 mt-2 justify-center" role="group" aria-label="التحكم في البنرات">
          <button className="btn btn-ghost !min-h-0 !p-2" aria-label={paused || !autoplay || reduced ? 'تشغيل التقليب التلقائي' : 'إيقاف التقليب التلقائي'} disabled={!autoplay || reduced} onClick={() => setPaused((p) => !p)}>{paused || !autoplay || reduced ? <Play size={14} /> : <Pause size={14} />}</button>
          {items.map((b, k) => <button key={b.id} aria-label={`البنر ${num(k + 1)}: ${b.title}`} aria-current={k === i % items.length} onClick={() => setI(k)} className={`w-2.5 h-2.5 rounded-full ${k === i % items.length ? 'bg-gold' : 'bg-gold/30'}`} />)}
        </div>
      )}
    </section>
  );
}

/** Breaking-news strip: static list (no marquee) so it is readable, pausable by nature and motion-safe. */
export function Ticker({ items }: { items: PublicBanner[] }) {
  if (!items.length) return null;
  return (
    <div role="region" aria-label="شريط الأخبار العاجلة" className="on-dark bg-red-950 border-y border-red-400/40 text-sm">
      <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-3 overflow-x-auto">
        <Badge tone="red">عاجل</Badge>
        <ul className="flex gap-6 whitespace-nowrap">{items.map((t) => <li key={t.id}>{t.linkTo ? <Link className="link" to={t.linkTo}>{t.title}</Link> : t.title}</li>)}</ul>
      </div>
    </div>
  );
}

export function CounterStrip({ counters, demo }: { counters: PublicCounter[]; demo: boolean }) {
  if (!counters.length) return null;
  return (
    <section aria-label="العدادات العامة" className="mb-10">
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">{counters.map((c) => <div key={c.key} className="glass p-4 text-center"><dd className="text-2xl font-black gold-text">{num(c.value)}</dd><dt className="text-xs text-muted mt-1">{c.label}{c.synthetic && ' — تجريبي'}</dt></div>)}</dl>
      {demo && counters.some((c) => c.synthetic) && <p className="text-xs text-muted mt-2">أرقام الزيارات والزوار في هذه النسخة التجريبية بيانات صناعية ثابتة وليست قياسًا حقيقيًا.</p>}
    </section>
  );
}
