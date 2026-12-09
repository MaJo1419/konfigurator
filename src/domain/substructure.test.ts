import { describe, expect, it } from 'vitest';
import { autoPosts, canRemovePoint, cleanSub, deleteSeg, SUB_DEFAULT, fundShape, removePoint, setSegLength, splitSeg, subLayout, type Substructure } from './substructure';

const mk = (p: Partial<Substructure> = {}): Substructure =>
  cleanSub({ id: 'u1', pts: [{ x: 0, y: 0 }, { x: 0, y: 5000 }], ...p });

describe('Unterbau (0.330)', () => {
  it('Vorgaben Basti: lichte Weite 2800, Scheiben 400, Pfeiler 1000, Öffnung 2710', () => {
    const s = mk();
    expect([s.clear, s.wall, s.pier, s.openH, s.closedMax, s.oneOpenMax]).toEqual([2800, 400, 1000, 2710, 2400, 7000]);
    expect(s.segs).toEqual([{ kind: 'fund' }]);
  });
  it('Öffnungsregel nach Länge', () => {
    const s = mk();
    expect(fundShape(s, 2400)).toBe('closed');
    expect(fundShape(s, 2401)).toBe('one');
    expect(fundShape(s, 7000)).toBe('one');
    expect(fundShape(s, 7001)).toBe('two');
  });
  it('Scheiben stehen außen 3600 auseinander, von Z 0 bis Oberkante', () => {
    const l = subLayout(mk({ pts: [{ x: 0, y: 0 }, { x: 0, y: 2000 }] }), { x: 0, y: 0 }, 3710);
    expect(l.solids).toHaveLength(2);
    const xs = l.solids.flatMap((s) => s.pts.map((p) => p[0]));
    expect(Math.min(...xs)).toBeCloseTo(-1800);
    expect(Math.max(...xs)).toBeCloseTo(1800);
    expect(l.solids[0].z0).toBe(0);
    expect(l.solids[0].z1).toBe(3710);
  });
  it('eine Öffnung: zwei Pfeiler + Sturz je Scheibe', () => {
    const l = subLayout(mk(), { x: 0, y: 0 }, 3710);
    expect(l.segs[0].shape).toBe('one');
    expect(l.solids).toHaveLength(6);
    const lintel = l.solids.find((s) => s.z0 === 2710);
    expect(lintel?.z1).toBe(3710);
  });
  it('zwei Öffnungen: drei Pfeiler + Sturz je Scheibe', () => {
    const l = subLayout(mk({ pts: [{ x: 0, y: 0 }, { x: 0, y: 9000 }] }), { x: 0, y: 0 }, 3710);
    expect(l.solids).toHaveLength(8);
  });
  it('Stahlträger: zwei Träger, Stützen an freien Enden, Abstand ≤ 5000', () => {
    const s = mk({ pts: [{ x: 0, y: 0 }, { x: 0, y: 12000 }], segs: [{ kind: 'steel' }] });
    const l = subLayout(s, { x: 0, y: 0 }, 3710);
    expect(l.bars.filter((b) => b.part === 'beam')).toHaveLength(2);
    const ys = [...new Set(l.posts.map((q) => q.y))].sort((a, b) => a - b);
    expect(l.posts.length).toBe(8); // 4 je Träger
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeLessThanOrEqual(5000);
    expect(l.posts[0].top).toBe(3710 - 240);
    const beam = l.bars.find((b) => b.part === 'beam')!;
    expect(beam.a[2] + beam.prof.h / 2).toBeCloseTo(3710); // bündig Oberkante
  });
  it('Stahlträger zwischen zwei Fundamenten: keine Endstützen', () => {
    expect(autoPosts(4000, 'fund', 'fund', { postSpan: 5000, post: 'HEB 220' })).toEqual([]);
    expect(autoPosts(8000, 'fund', 'fund', { postSpan: 5000, post: 'HEB 220' })).toEqual([4000]);
  });
  it('Querlage automatisch nur über Stahlträgern (Basti 0.331)', () => {
    const s = mk({ pts: [{ x: 0, y: 0 }, { x: 0, y: 3000 }, { x: 0, y: 6000 }, { x: 0, y: 9000 }], segs: [{ kind: 'fund' }, { kind: 'none' }, { kind: 'steel' }] });
    const l = subLayout(s, { x: 0, y: 0 }, 3710);
    expect(l.cross.length).toBeGreaterThan(0);
    expect(l.cross.every((c) => c.st > 6000)).toBe(true);
    const c = l.bars.filter((b) => b.part === 'cross');
    expect(c.length).toBe(l.cross.length);
    expect(c[0].a[2] - c[0].prof.h / 2).toBeCloseTo(3710); // liegt auf
    expect(Math.abs(c[0].a[0] - c[0].b[0])).toBeCloseTo(3600);
  });
  it('Gehrung an der Ecke: Scheiben treffen sich', () => {
    const s = mk({ pts: [{ x: 0, y: 0 }, { x: 0, y: 4000 }, { x: 4000, y: 4000 }], segs: [{ kind: 'fund' }, { kind: 'fund' }] });
    const l = subLayout(s, { x: 0, y: 0 }, 3710);
    const all = l.solids.flatMap((x) => x.pts);
    // Außenecke links oben bei (-1800, 5800)
    expect(all.some((p) => Math.abs(p[0] + 1800) < 1 && Math.abs(p[1] - 5800) < 1)).toBe(true);
  });
  it('eigene Stütze/Querlage an Asset-Kante: Aufbau nach unten', () => {
    const s = mk({ segs: [{ kind: 'steel' }], posts: [{ x: 500, y: 2000, top: 3000 }], crosses: [{ st: 2500, top: 3500 }] });
    const l = subLayout(s, { x: 0, y: 0 }, 3710);
    const p = l.bars.find((b) => b.part === 'post')!;
    expect(p.a[2]).toBe(0);
    expect(p.b[2]).toBe(3000);
    const c = l.bars.find((b) => b.part === 'cross')!;
    expect(c.a[2] + c.prof.h / 2).toBeCloseTo(3500);
  });
  it('alte Querlage-Stationen (0.330) werden übernommen', () => {
    const s = cleanSub({ id: 'x', pts: [{ x: 0, y: 0 }, { x: 0, y: 3000 }], crossAt: [100, 900] } as never);
    expect(s.crosses).toEqual([{ st: 100 }, { st: 900 }]);
  });
  it('Teilen, Punkt entfernen, Länge setzen', () => {
    const s = mk({ segs: [{ kind: 'steel' }] });
    const t = splitSeg(s, 0, 2000);
    expect(t.pts).toHaveLength(3);
    expect(t.segs.map((g) => g.kind)).toEqual(['steel', 'steel']);
    expect(removePoint(t, 1).pts).toHaveLength(2);
    const u = setSegLength(t, 0, 2500);
    expect(u.pts[1].y).toBe(2500);
    expect(u.pts[2].y).toBe(5500);
  });
  it('Oberkante ohne Verkaufs-Infos = 3710', () => {
    expect(subLayout(mk(), { x: 0, y: 0 }, 0).top).toBe(3710);
  });
});

describe('0.334 Punkte und Strecken löschen', () => {
  const base = cleanSub({ ...SUB_DEFAULT, id: 'u', pts: [{ x: 0, y: 0 }, { x: 0, y: 5000 }, { x: 0, y: 9000 }, { x: 3000, y: 9000 }, { x: 3000, y: 14000 }], segs: [{ kind: 'fund' }, { kind: 'steel' }, { kind: 'fund' }, { kind: 'fund' }] });
  it('Punkt auf gerader Linie und Endpunkte löschbar, Ecken nicht', () => {
    expect(canRemovePoint(base, 0)).toBe(true);
    expect(canRemovePoint(base, 1)).toBe(true);
    expect(canRemovePoint(base, 2)).toBe(false);
    expect(canRemovePoint(base, 4)).toBe(true);
  });
  it('Strecke in der Mitte löschen teilt den Unterbau', () => {
    const r = deleteSeg(base, 2, 'u2');
    expect(r.length).toBe(2);
    expect(r[0].pts.length).toBe(3);
    expect(r[1].id).toBe('u2');
    expect(r[1].pts).toEqual([{ x: 3000, y: 9000 }, { x: 3000, y: 14000 }]);
    expect(deleteSeg(base, 0, 'x')[0].pts.length).toBe(4);
  });
});

describe('0.430 Stahlträger absenken/anheben', () => {
  it('verschiebt nur den Stahlträger-Abschnitt, Nachbarn bleiben', () => {
    const s = cleanSub({ id: 'z', pts: [{ x: 0, y: 0 }, { x: 0, y: 3000 }, { x: 0, y: 9000 }, { x: 0, y: 12000 }], segs: [{ kind: 'fund' }, { kind: 'steel', dz: -150 }, { kind: 'fund' }] });
    expect(s.segs[1].dz).toBe(-150);
    const l = subLayout(s, { x: 0, y: 0 }, 3710);
    const beams = l.bars.filter((b) => b.part === 'beam');
    expect(beams.every((b) => Math.abs(b.a[2] + b.prof.h / 2 - 3560) < 1e-6)).toBe(true);
    expect(l.solids.filter((x) => x.seg !== 1).every((x) => x.z1 <= 3710)).toBe(true);
    expect(Math.max(...l.solids.map((x) => x.z1))).toBe(3710);
    expect(l.cross.every((c) => c.top < 3710 + 240)).toBe(true);
  });
  it('Höhe fällt weg, wenn der Abschnitt kein Stahlträger ist', () => {
    const s = cleanSub({ id: 'z', pts: [{ x: 0, y: 0 }, { x: 0, y: 3000 }], segs: [{ kind: 'fund', dz: 150 }] });
    expect(s.segs[0].dz).toBeUndefined();
  });
});
