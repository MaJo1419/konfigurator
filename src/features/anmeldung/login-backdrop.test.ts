import { describe, expect, it } from 'vitest';
import { _test } from './login-backdrop';

const { circle, clipY, applyOp, turn } = _test;
const maxY = (p: { pts: [number, number][] }) => Math.max(...p.pts.map((q) => q[0]));

describe('Willkommen-Stamm: Querschnitte', () => {
  it('Spanen schneidet beide Seiten flach, Schnittkante ist Holz', () => {
    const [p] = applyOp([circle(1)], { chip: 0.8 });
    expect(maxY(p)).toBeCloseTo(0.8, 6);
    expect(p.bark.some((b) => !b)).toBe(true);
    expect(p.bark.some((b) => b)).toBe(true);
  });
  it('Sägen trennt in Stücke', () => {
    expect(applyOp([circle(1)], { chip: 0.8, saw: [-0.52, 0.52] })).toHaveLength(3);
    expect(clipY(circle(1), 2, 1)).toBeNull();
  });
  it('Profilieren: Seitenbretter außen auf Höhe gefräst, Hauptware bleibt', () => {
    const cant = applyOp(applyOp([circle(1)], { chip: 0.8 }).map(turn), { chip: 0.8 });
    const res = applyOp(cant, { profile: { c: 0.52, h: 0.55 } });
    expect(res).toHaveLength(3);
    const boards = res.filter((p) => Math.abs(p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length) > 0.52);
    expect(boards).toHaveLength(2);
    for (const b of boards) expect(Math.max(...b.pts.map((q) => Math.abs(q[1])))).toBeCloseTo(0.55, 6);
  });
  it('Drehen 90° tauscht Y und Z', () => {
    const p = turn({ pts: [[1, 0], [0, 1], [-1, 0]], bark: [true, true, true] });
    expect(p.pts[0][0]).toBeCloseTo(0); expect(p.pts[0][1]).toBeCloseTo(1);
  });
});
