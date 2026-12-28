import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { IntroConfig } from '@/core/site';

const SEEN = 'hmos.intro.seen';
const TITLE_AT = 5;
const ENDS_AT = 7.4;
const GIVE_UP_MS = 14_000;
const STILL_MS = 2600;

const wanted = () => { try { return !sessionStorage.getItem(SEEN) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export function IntroPlayer({ intro, onClose }: { intro: IntroConfig; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null); const close = useRef(onClose); close.current = onClose;
  const [titled, setTitled] = useState(false); const [still, setStill] = useState(false);
  useEffect(() => {
    if (intro.scene === 'off') { close.current(); return; }
    let live = true, stop = () => {};
    const timers = [setTimeout(() => close.current(), GIVE_UP_MS)];
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    const { scene } = intro;
    document.addEventListener('keydown', onKey);
    import('./introStage')
      .then(({ mountScene }) => mountScene(host.current!, scene, (t) => { if (t > TITLE_AT) setTitled(true); if (t > ENDS_AT) close.current(); }))
      .then((stage) => { if (live) stop = stage.stop; else stage.stop(); })
      .catch(() => { if (!live) return; setStill(true); setTitled(true); timers.push(setTimeout(() => close.current(), STILL_MS)); });
    return () => { live = false; timers.forEach(clearTimeout); document.removeEventListener('keydown', onKey); stop(); };
  }, [intro]);
  return (
    <div ref={host} className="intro fixed inset-0 z-[95] overflow-hidden" role="dialog" aria-modal="true" aria-label="الافتتاحية">
      {still && <img src="brand/emblem.jpg" alt="" className="absolute left-1/2 top-[34%] w-52 -translate-x-1/2 -translate-y-1/2 rounded-full" />}
      <div className={`intro-title ${titled ? 'is-on' : ''}`}><p className="gold-text text-2xl font-black md:text-5xl">{intro.title}</p>{intro.subtitle && <p className="mt-2 text-sm font-semibold text-white md:text-xl">{intro.subtitle}</p>}</div>
      <button autoFocus className="btn btn-gold absolute top-4 end-4" onClick={() => close.current()} aria-label="تخطي الافتتاح"><X size={16} /> تخطي</button>
    </div>
  );
}

export function Intro({ intro }: { intro: IntroConfig }) {
  const [open, setOpen] = useState(wanted);
  if (!open || intro.scene === 'off') return null;
  return <IntroPlayer intro={intro} onClose={() => { try { sessionStorage.setItem(SEEN, '1'); } catch { /* private mode */ } setOpen(false); }} />;
}
