import { describe, expect, it } from 'vitest';
import {
  addRect, arcFrom3, chamferAt, extendAt, mirrorEnts, offsetAt, ptMap, splitAt, arcTangent, cleanGeoForSave, emptyGeo, filletAt, filletCorners, legacyToGeo, profileArea, profileOf, ptAt, skId, trimAt, trimPiece,
  type SkGeo, type SkLine,
} from './geo';
import { extrusionBox, newExtrusion, num, paBounds, rectGeo, type PaDef } from '../generators/pa';

const line = (g: SkGeo, a: [number, number], b: [number, number]) => { const id = skId('e'); g.ents.push({ id, t: 'line', a: ptAt(g, a), b: ptAt(g, b) }); return id; };

describe('0.118 Skizzierer: Bereiche', () => {
  it('Rechteck mit Kreis innen = eine Fläche mit einem Loch', () => {
    const g = emptyGeo();
    addRect(g, [0, 0], [200, 100]);
    g.ents.push({ id: 'k', t: 'circle', c: ptAt(g, [100, 50]), r: 20 });
    const p = profileOf(g);
    expect(p.regions).toHaveLength(1);
    expect(p.regions[0].holes).toHaveLength(1);
    expect(p.crossing).toBe(false);
    expect(profileArea(p)).toBeCloseTo(200 * 100 - Math.PI * 400, -1);
  });
  it('Insel im Loch wird wieder eine Fläche', () => {
    const g = emptyGeo();
    addRect(g, [0, 0], [300, 300]);
    addRect(g, [50, 50], [250, 250]);
    addRect(g, [100, 100], [200, 200]);
    const p = profileOf(g);
    expect(p.regions).toHaveLength(2);
    expect(p.regions.map((r) => r.holes.length).sort()).toEqual([0, 1]);
  });
  it('offener Linienzug meldet die offenen Enden, Hilfslinien zählen nicht', () => {
    const g = emptyGeo();
    line(g, [0, 0], [100, 0]); line(g, [100, 0], [100, 100]);
    const p = profileOf(g);
    expect(p.regions).toHaveLength(0);
    expect(p.bad).toHaveLength(2);
    g.ents.forEach((e) => { e.aux = true; });
    expect(profileOf(g).bad).toHaveLength(0);
  });
  it('sich kreuzende Linien werden erkannt', () => {
    const g = emptyGeo();
    addRect(g, [0, 0], [100, 100]);
    addRect(g, [50, 50], [150, 150]);
    expect(profileOf(g).crossing).toBe(true);
  });
  it('alte Skizze (Punkte + Rundung) wird umgewandelt', () => {
    const g = legacyToGeo([[-50, -50], [50, -50], [50, 50], [-50, 50]], [10, 10, 10, 10]);
    expect(g.ents.filter((e) => e.t === 'arc')).toHaveLength(4);
    expect(g.ents.filter((e) => e.t === 'line')).toHaveLength(4);
    const p = profileOf(g);
    expect(p.regions).toHaveLength(1);
    expect(profileArea(p)).toBeCloseTo(100 * 100 - (4 - Math.PI) * 100, -1);
    // Kreis aus Quadrat mit Radius = halbe Seite: nur Bögen
    const k = legacyToGeo([[-50, -50], [50, -50], [50, 50], [-50, 50]], [50, 50, 50, 50]);
    expect(k.ents.every((e) => e.t === 'arc')).toBe(true);
    expect(profileArea(profileOf(k)) / (Math.PI * 2500)).toBeCloseTo(1, 2);
  });
});

describe('0.118 Skizzierer: Trimmen und Rundung', () => {
  it('Kreuz trimmen: Überstand weg, Rest geschlossen', () => {
    // Rechteck, dessen rechte Kante oben übersteht
    const g = emptyGeo();
    line(g, [0, 0], [100, 0]);
    const right = line(g, [100, 0], [100, 150]);
    line(g, [100, 100], [0, 100]);
    line(g, [0, 100], [0, 0]);
    expect(profileOf(g).regions).toHaveLength(0);
    // Stück der Linie über y = 100 hinaus anklicken
    expect(trimPiece(g, right, [100, 130])).toEqual([[100, 100], [100, 150]]);
    trimAt(g, right, [100, 130]);
    const p = profileOf(g);
    expect(p.bad).toHaveLength(0);
    expect(p.regions).toHaveLength(1);
    expect(profileArea(p)).toBeCloseTo(10000, 3);
  });
  it('Mittelstück trimmen teilt die Linie', () => {
    const g = emptyGeo();
    const h = line(g, [0, 0], [300, 0]);
    line(g, [100, -50], [100, 50]); line(g, [200, -50], [200, 50]);
    trimAt(g, h, [150, 0]);
    const lines = g.ents.filter((e) => e.t === 'line');
    expect(lines).toHaveLength(4);
  });
  it('Kreis trimmen wird zum Bogen', () => {
    const g = emptyGeo();
    const k = skId('e');
    g.ents.push({ id: k, t: 'circle', c: ptAt(g, [0, 0]), r: 50 });
    line(g, [-100, 0], [100, 0]);
    trimAt(g, k, [0, 50]);
    const arc = g.ents.find((e) => e.id === k)!;
    expect(arc.t).toBe('arc');
  });
  it('Rundung an einer Rechteckecke', () => {
    const g = emptyGeo();
    addRect(g, [0, 0], [200, 100]);
    expect(filletCorners(g)).toHaveLength(4);
    expect(filletAt(g, [200, 100], 20)).toBeNull();
    expect(g.ents.filter((e) => e.t === 'arc')).toHaveLength(1);
    const p = profileOf(g);
    expect(p.regions).toHaveLength(1);
    expect(profileArea(p)).toBeCloseTo(20000 - (400 - Math.PI * 100), -1);
    expect(filletAt(g, [0, 0], 500)).toMatch(/zu groß/);
  });
});

describe('0.118 Skizzierer: Bögen', () => {
  it('Bogen aus 3 Punkten und tangential', () => {
    const f = arcFrom3([100, 0], [-100, 0], [0, 100])!;
    expect(f.c[0]).toBeCloseTo(0); expect(f.c[1]).toBeCloseTo(0); expect(f.ccw).toBe(true);
    expect(arcFrom3([100, 0], [-100, 0], [0, -100])!.ccw).toBe(false);
    expect(arcFrom3([0, 0], [1, 1], [2, 2])).toBeNull();
    const t = arcTangent([0, 0], [1, 0], [0, 100])!;
    expect(t.c).toEqual([0, 50]); expect(t.ccw).toBe(true);
  });
  it('Speichern ohne verschachtelte Listen', () => {
    const g = rectGeo(400, 200);
    const s = cleanGeoForSave(g);
    const nested = (o: unknown): boolean => Array.isArray(o) ? o.some((x) => Array.isArray(x) || nested(x)) : !!o && typeof o === 'object' && Object.values(o).some(nested);
    expect(nested(s)).toBe(false);
  });
});

describe('0.118 Extrusion beidseitig', () => {
  it('zwei Tiefen: size.z in Achsrichtung, size.y dagegen', () => {
    const el = { ...newExtrusion('X'), size: { x: num(0), y: num(30), z: num(100) }, sketch: { plane: 'xy' as const, dir: 'both' as const, geo: rectGeo(400, 200) } };
    const b = paBounds({ vars: [], elements: [el] } as PaDef, {})!;
    expect(b.min).toEqual([-200, -100, -30]);
    expect(b.max).toEqual([200, 100, 100]);
    expect(extrusionBox(el.sketch, 100, 30).size).toEqual([400, 200, 130]);
  });
});

describe('0.219 Verlängern, Teilen, Versatz, Spiegeln, Fase', () => {
  const lineGeo = (): SkGeo => ({
    pts: [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 50, y: 0 }, { id: 'c', x: 100, y: -50 }, { id: 'd', x: 100, y: 50 }],
    ents: [{ id: 'l', t: 'line', a: 'a', b: 'b' }, { id: 'w', t: 'line', a: 'c', b: 'd' }],
  });
  it('verlängert bis zur nächsten Linie', () => {
    const g = lineGeo();
    expect(extendAt(g, 'l', [45, 0])).toBeNull();
    const m = ptMap(g); const l = g.ents.find((e) => e.id === 'l') as SkLine;
    expect(m.get(l.b)!.x).toBeCloseTo(100);
  });
  it('teilt eine Linie in zwei', () => {
    const g = lineGeo();
    expect(splitAt(g, 'l', [20, 0])).toBeNull();
    expect(g.ents.filter((e) => e.t === 'line').length).toBe(3);
  });
  it('Versatz zur Klickseite', () => {
    const g = lineGeo();
    expect(offsetAt(g, 'l', [10, 5], 10)).toBeNull();
    const m = ptMap(g); const n = g.ents[g.ents.length - 1] as SkLine;
    expect(m.get(n.a)!.y).toBeCloseTo(10);
  });
  it('spiegelt an einer Linie', () => {
    const g = lineGeo();
    expect(mirrorEnts(g, ['l'], 'w')).toBeNull();
    const m = ptMap(g); const n = g.ents[g.ents.length - 1] as SkLine;
    expect([m.get(n.a)!.x, m.get(n.b)!.x].sort((x, y) => x - y)).toEqual([150, 200]);
  });
  it('Fase an einer Ecke', () => {
    const g: SkGeo = { pts: [{ id: 'a', x: 100, y: 0 }, { id: 'o', x: 0, y: 0 }, { id: 'b', x: 0, y: 100 }], ents: [{ id: 'l1', t: 'line', a: 'a', b: 'o' }, { id: 'l2', t: 'line', a: 'o', b: 'b' }] };
    expect(chamferAt(g, [0, 0], 10)).toBeNull();
    expect(g.ents.length).toBe(3);
  });
});
