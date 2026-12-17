import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

const KEY = 'hmos.intro.seen';
/** Skippable opening. Never blocks the page: it is an overlay that unmounts after the video or on Skip/Escape. */
export function IntroVideo() {
  const [show, setShow] = useState(() => { try { return !sessionStorage.getItem(KEY) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } });
  const ref = useRef<HTMLVideoElement>(null);
  const close = () => { try { sessionStorage.setItem(KEY, '1'); } catch { /* ignore */ } setShow(false); };
  useEffect(() => {
    if (!show) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    const t = setTimeout(close, 9000); // hard stop: never stay on screen longer than 9s
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(t); };
  }, [show]);
  if (!show) return null;
  return (
    <div className="fixed inset-0 z-[95] bg-black flex items-center justify-center" role="dialog" aria-label="فيديو الافتتاح">
      <video ref={ref} src="brand/intro.mp4" poster="brand/logo.jpg" autoPlay muted playsInline preload="auto" onEnded={close} onError={close} className="max-h-full max-w-full" />
      <button className="btn btn-gold absolute top-4 end-4" onClick={close} aria-label="تخطي الافتتاح"><X size={16} /> تخطي</button>
    </div>
  );
}
