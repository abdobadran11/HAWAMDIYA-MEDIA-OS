import { describe, expect, it } from 'vitest';
import { effectsEnabled, normalise, parallaxShift, tiltFor } from '@/core/depth';

describe('tiltFor', () => {
  it('is flat at the centre and leans toward the pointer at the edges', () => {
    expect(tiltFor(100, 50, 200, 100, 8)).toEqual({ rx: 0, ry: 0, gx: 50, gy: 50 });
    expect(tiltFor(200, 50, 200, 100, 8)).toMatchObject({ ry: 8, rx: 0, gx: 100 });
    expect(tiltFor(0, 50, 200, 100, 8)).toMatchObject({ ry: -8, gx: 0 });
    expect(tiltFor(100, 0, 200, 100, 8)).toMatchObject({ rx: 8, ry: 0, gy: 0 });
    expect(tiltFor(100, 100, 200, 100, 8)).toMatchObject({ rx: -8, gy: 100 });
  });
  it('never exceeds the maximum, even for a pointer outside the box or a silly maximum', () => {
    const t = tiltFor(5000, -5000, 200, 100, 8); expect(Math.abs(t.rx)).toBeLessThanOrEqual(8); expect(Math.abs(t.ry)).toBeLessThanOrEqual(8);
    expect(tiltFor(200, 100, 200, 100, 999).ry).toBeLessThanOrEqual(20);
    expect(tiltFor(200, 100, 200, 100, -5).ry).toBe(0);
  });
  it('degenerate input gives a flat card, never NaN', () => {
    for (const a of [[0, 0, 0, 0], [10, 10, -5, 5], [Number.NaN, 5, 100, 100], [5, Number.POSITIVE_INFINITY, 100, 100]] as const) {
      const t = tiltFor(a[0], a[1], a[2], a[3]); for (const v of Object.values(t)) expect(Number.isFinite(v)).toBe(true);
    }
    expect(tiltFor(10, 10, 0, 0)).toEqual({ rx: 0, ry: 0, gx: 50, gy: 50 });
  });
  it('is symmetric and has no negative zero', () => {
    const a = tiltFor(150, 25, 200, 100), b = tiltFor(50, 75, 200, 100);
    expect(a.ry).toBe(-b.ry); expect(a.rx).toBe(-b.rx);
    expect(Object.is(tiltFor(100, 50, 200, 100).rx, -0)).toBe(false);
  });
});

describe('parallaxShift / normalise', () => {
  it('layers move against the pointer, deeper layers more, depth 0 not at all', () => {
    expect(parallaxShift(1, 0, 1, 18)).toEqual({ x: -18, y: 0 });
    expect(parallaxShift(-1, 1, 0.5, 20)).toEqual({ x: 10, y: -10 });
    expect(parallaxShift(1, 1, 0, 18)).toEqual({ x: 0, y: 0 });
  });
  it('is bounded: inputs and ranges are clamped', () => {
    expect(parallaxShift(50, -50, 5, 18)).toEqual({ x: -18, y: 18 });
    expect(parallaxShift(1, 1, 1, 9999).x).toBe(-60);
    expect(parallaxShift(Number.NaN, 0, 1)).toEqual({ x: 0, y: 0 });
  });
  it('normalise maps a box position to -1..1 and the centre for a degenerate box', () => {
    expect(normalise(0, 0, 100, 50)).toEqual({ nx: -1, ny: -1 }); expect(normalise(50, 25, 100, 50)).toEqual({ nx: 0, ny: 0 }); expect(normalise(999, 999, 100, 50)).toEqual({ nx: 1, ny: 1 });
    expect(normalise(5, 5, 0, 0)).toEqual({ nx: 0, ny: 0 });
  });
});

describe('effectsEnabled: reduced motion always wins', () => {
  it('truth table', () => {
    expect(effectsEnabled(true, null)).toBe(false); expect(effectsEnabled(true, 'on')).toBe(false); expect(effectsEnabled(true, 'off')).toBe(false);
    expect(effectsEnabled(false, null)).toBe(true); expect(effectsEnabled(false, 'on')).toBe(true); expect(effectsEnabled(false, 'off')).toBe(false);
  });
});
