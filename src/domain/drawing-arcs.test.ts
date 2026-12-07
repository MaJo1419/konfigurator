import { describe, expect, it } from 'vitest';
import { findArcs2d } from './drawing-arcs';

const poly = (cx: number, cy: number, r: number, n: number, a0 = 0, a1 = Math.PI * 2) => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = a0 + ((a1 - a0) * i) / n, t1 = a0 + ((a1 - a0) * (i + 1)) / n;
    out.push(cx + r * Math.cos(t0), cy + r * Math.sin(t0), cx + r * Math.cos(t1), cy + r * Math.sin(t1));
  }
  return out;
};

describe('findArcs2d', () => {
  it('findet einen vollen Kreis', () => {
    const { arcs, segArc } = findArcs2d(poly(100, 50, 20, 32));
    expect(arcs).toHaveLength(1);
    expect(arcs[0].x).toBeCloseTo(100, 1);
    expect(arcs[0].y).toBeCloseTo(50, 1);
    expect(arcs[0].r).toBeCloseTo(20, 1);
    expect(arcs[0].full).toBe(true);
    expect([...segArc].every((k) => k === 0)).toBe(true);
  });
  it('findet einen Bogen zwischen geraden Linien', () => {
    const s = [-100, 0, 0, 0, ...poly(0, 30, 30, 12, -Math.PI / 2, 0), 30, 30, 30, 200];
    const { arcs, segArc } = findArcs2d(s);
    expect(arcs).toHaveLength(1);
    expect(arcs[0].full).toBe(false);
    expect(arcs[0].x).toBeCloseTo(0, 1);
    expect(arcs[0].y).toBeCloseTo(30, 1);
    expect(segArc[0]).toBe(-1);
    expect(segArc[segArc.length - 1]).toBe(-1);
  });
  it('Rechteck ist kein Kreis', () => {
    const { arcs } = findArcs2d([0, 0, 10, 0, 10, 0, 10, 10, 10, 10, 0, 10, 0, 10, 0, 0]);
    expect(arcs).toHaveLength(0);
  });
});
