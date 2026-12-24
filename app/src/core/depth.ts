/** Pure maths for the 3D interface: tilt angles and parallax offsets from a pointer position. No DOM, no clock, no random. */
export interface Tilt { rx: number; ry: number; gx: number; gy: number }
const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 0);

/**
 * Tilt of a card whose centre is the origin. `x`,`y` are the pointer position inside the box (0..w, 0..h).
 * The card leans toward the pointer: pointer at the right edge turns the right side away (positive ry), at the top tilts the top away.
 * `gx`,`gy` (0..100) place the highlight under the pointer. Angles never exceed `max` degrees, and a degenerate box gives a flat card.
 */
export function tiltFor(x: number, y: number, w: number, h: number, max = 8): Tilt {
  if (!(w > 0) || !(h > 0)) return { rx: 0, ry: 0, gx: 50, gy: 50 };
  const nx = clamp(x / w, 0, 1) * 2 - 1;     // -1 (left) .. 1 (right)
  const ny = clamp(y / h, 0, 1) * 2 - 1;     // -1 (top) .. 1 (bottom)
  const m = clamp(max, 0, 20);
  return { rx: round(-ny * m), ry: round(nx * m), gx: round((nx + 1) * 50), gy: round((ny + 1) * 50) };
}

/** Offset in px of a layer `depth` (0 = fixed, 1 = full) for a pointer at normalised -1..1 coordinates; `range` is the largest shift in px. */
export function parallaxShift(nx: number, ny: number, depth: number, range = 18): { x: number; y: number } {
  const d = clamp(depth, 0, 1), r = clamp(range, 0, 60);
  return { x: round(-clamp(nx, -1, 1) * r * d), y: round(-clamp(ny, -1, 1) * r * d) };
}

/** Normalised pointer position (-1..1) inside a box; centre when the box is degenerate. */
export function normalise(x: number, y: number, w: number, h: number): { nx: number; ny: number } {
  if (!(w > 0) || !(h > 0)) return { nx: 0, ny: 0 };
  return { nx: round(clamp(x / w, 0, 1) * 2 - 1), ny: round(clamp(y / h, 0, 1) * 2 - 1) };
}
const round = (n: number) => Math.round(n * 100) / 100 + 0;   // + 0 turns -0 into 0

/** Whether the 3D effects may run. Reduced-motion always wins; an explicit "off" from the visitor wins over the default; "on" never overrides reduced motion. */
export function effectsEnabled(prefersReducedMotion: boolean, choice: 'on' | 'off' | null): boolean {
  if (prefersReducedMotion) return false;
  return choice !== 'off';
}
