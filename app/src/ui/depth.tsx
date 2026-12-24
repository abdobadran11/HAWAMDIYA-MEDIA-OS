import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Box } from 'lucide-react';
import { effectsEnabled, normalise, parallaxShift, tiltFor } from '@/core/depth';

/**
 * 3D interface layer (CSS transforms only: no WebGL, no library, no network).
 * Purely decorative: text stays real text with the same contrast, nothing is hidden behind a transform, and every effect is off for
 * visitors who ask for reduced motion or switch it off here. Pointer tilt only runs for a fine mouse (never touch), at most once per frame.
 */
const KEY = 'hmos.fx3d';
const listeners = new Set<() => void>();
const readChoice = (): 'on' | 'off' | null => { try { const v = localStorage.getItem(KEY); return v === 'on' || v === 'off' ? v : null; } catch { return null; } };
let choice = readChoice();
export function setEffectsChoice(c: 'on' | 'off') { choice = c; try { localStorage.setItem(KEY, c); } catch { /* storage unavailable: the choice lasts for this visit */ } listeners.forEach((l) => l()); }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const mql = (q: string) => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q) : null);
function useMedia(q: string): boolean {
  const [m, setM] = useState(() => !!mql(q)?.matches);
  useEffect(() => { const x = mql(q); if (!x) return; const f = () => setM(x.matches); x.addEventListener('change', f); f(); return () => x.removeEventListener('change', f); }, [q]);
  return m;
}
/** true when decorative 3D motion may run */
export function useEffects3d(): boolean {
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const c = useSyncExternalStore(subscribe, () => choice, () => null);
  return effectsEnabled(reduced, c);
}
/** true for a precise hovering pointer (a mouse), the only input for which pointer tilt makes sense */
const useFinePointer = () => useMedia('(hover: hover) and (pointer: fine)');

/** A card that leans toward the mouse, with a light that follows it. Children render unchanged; focus and clicks pass straight through. */
export function Tilt({ children, max = 7, className = '' }: { children: ReactNode; max?: number; className?: string }) {
  const on = useEffects3d(), fine = useFinePointer();
  const ref = useRef<HTMLDivElement>(null); const raf = useRef(0);
  const active = on && fine;
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const move = (e: React.PointerEvent) => {
    if (!active || e.pointerType !== 'mouse') return;
    const el = ref.current; if (!el) return;
    const { clientX, clientY } = e; cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect(); const t = tiltFor(clientX - r.left, clientY - r.top, r.width, r.height, max);
      el.style.setProperty('--d3-rx', `${t.rx}deg`); el.style.setProperty('--d3-ry', `${t.ry}deg`); el.style.setProperty('--d3-gx', `${t.gx}%`); el.style.setProperty('--d3-gy', `${t.gy}%`);
      el.dataset.d3Live = 'true';
    });
  };
  const leave = () => { cancelAnimationFrame(raf.current); const el = ref.current; if (!el) return; for (const p of ['rx', 'ry']) el.style.setProperty(`--d3-${p}`, '0deg'); el.dataset.d3Live = 'false'; };
  return <div ref={ref} className={`d3-tilt ${className}`} data-d3={active ? 'on' : 'off'} onPointerMove={move} onPointerLeave={leave}>{children}</div>;
}

/** Moves each layer by its own depth (set as CSS variables, so React does not re-render on every pointer move). */
function shift(stage: HTMLElement, nx: number, ny: number) {
  stage.querySelectorAll<HTMLElement>(':scope > .d3-layer').forEach((l) => { const o = parallaxShift(nx, ny, Number(l.dataset.depth ?? 0)); l.style.setProperty('--d3-tx', `${o.x}px`); l.style.setProperty('--d3-ty', `${o.y}px`); });
}

/** Hero stage: layers sit at different depths and shift against the pointer (parallax); on touch screens and for mouse-less visitors it floats gently instead. */
export function DepthStage({ layers, children, className = '', contentClassName = '' }: { layers: { node: ReactNode; depth: number; className?: string; /** false keeps the layer in the accessibility tree (e.g. an image that has a real alt text) */ decorative?: boolean }[]; children: ReactNode; className?: string; contentClassName?: string }) {
  const on = useEffects3d(), fine = useFinePointer();
  const ref = useRef<HTMLDivElement>(null); const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const move = (e: React.PointerEvent) => {
    if (!on || !fine || e.pointerType !== 'mouse') return;
    const el = ref.current; if (!el) return; const { clientX, clientY } = e; cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect(); const n = normalise(clientX - r.left, clientY - r.top, r.width, r.height);
      shift(el, n.nx, n.ny); el.dataset.d3Live = 'true';
    });
  };
  const leave = () => { cancelAnimationFrame(raf.current); const el = ref.current; if (!el) return; shift(el, 0, 0); el.dataset.d3Live = 'false'; };
  return (
    <div ref={ref} className={`d3-stage ${className}`} data-d3={on ? (fine ? 'pointer' : 'float') : 'off'} onPointerMove={move} onPointerLeave={leave}>
      {layers.map((l, i) => <div key={i} className={`d3-layer ${l.className ?? ''}`} data-depth={l.depth} style={{ '--d3-z': `${Math.round(l.depth * 60 - 30)}px` } as CSSProperties} aria-hidden={l.decorative === false ? undefined : true}>{l.node}</div>)}
      <div className={`d3-content ${contentClassName || 'relative'}`}>{children}</div>
    </div>
  );
}

/** A real 3D coin: front and back faces plus a stack of gold slices for the rim, turning slowly. Decorative, hidden from assistive technology. */
export function Coin3D({ src }: { src: string }) {
  const slices = 14; const half = 9;     // faces sit at ±half; the rim slices stay strictly between them so they never paint over a face
  return (
    <div className="d3-coin" aria-hidden="true" data-testid="coin3d">
      <div className="d3-coin-body">
        <img className="d3-coin-face" src={src} alt="" style={{ transform: `translateZ(${half}px)` }} />
        {Array.from({ length: slices }, (_, i) => <span key={i} className="d3-coin-slice" style={{ transform: `translateZ(${((-half + 1) + (i / (slices - 1)) * 2 * (half - 1)).toFixed(2)}px)` }} />)}
        <img className="d3-coin-face" src={src} alt="" style={{ transform: `rotateY(180deg) translateZ(${half}px)` }} />
      </div>
    </div>
  );
}

/** Rises into place when scrolled into view (transform only, content is never transparent, so nothing depends on the observer firing). */
export function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const on = useEffects3d(); const ref = useRef<HTMLDivElement>(null); const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el || !on) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(el); return () => io.disconnect();
  }, [on]);
  return <div ref={ref} className={`d3-reveal ${className}`} data-d3={on ? (seen ? 'in' : 'wait') : 'off'}>{children}</div>;
}

/** Visitor switch. Reduced motion in the system overrides it (the button then says so and is disabled). */
export function Effects3dToggle() {
  const reduced = useMedia('(prefers-reduced-motion: reduce)'); const on = useEffects3d();
  return (
    <button className="btn btn-ghost !min-h-0 !p-2" aria-pressed={on} disabled={reduced} onClick={() => setEffectsChoice(on ? 'off' : 'on')}
      aria-label={reduced ? 'المؤثرات ثلاثية الأبعاد متوقفة لأن جهازك يطلب تقليل الحركة' : on ? 'إيقاف المؤثرات ثلاثية الأبعاد' : 'تشغيل المؤثرات ثلاثية الأبعاد'} title="مؤثرات ثلاثية الأبعاد">
      <Box size={18} />
    </button>
  );
}
