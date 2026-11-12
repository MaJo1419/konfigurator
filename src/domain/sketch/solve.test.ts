import { describe, expect, it } from 'vitest';
import { addRect, emptyGeo, filletAt, ptAt, skId, ORIGIN, type SkGeo } from './geo';
import { addRule, freedom, measure, solveSketch } from './solve';

const rect = () => { const g = emptyGeo(); const ids = addRect(g, [0, 0], [200, 100]); return { g, ids }; };
const P = (g: SkGeo, x: number, y: number) => g.pts.find((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)!;

describe('0.119 Löser', () => {
  it('freies Rechteck hat 8 Freiheitsgrade, mit h/v 4', () => {
    const { g, ids } = rect();
    expect(freedom(g)).toBe(8);
    for (const [i, k] of [[0, 'h'], [1, 'v'], [2, 'h'], [3, 'v']] as const) expect(addRule(g, { cons: { id: skId('c'), k, e: [ids[i]] } })).toBeNull();
    expect(freedom(g)).toBe(4);
    // überflüssig
    expect(addRule(g, { cons: { id: skId('c'), k: 'par', e: [ids[0], ids[2]] } })).toMatch(/schon festgelegt/);
  });
  it('Maß ändern zieht das Rechteck mit, voll bestimmt mit Nullpunkt', () => {
    const { g, ids } = rect();
    for (const [i, k] of [[0, 'h'], [1, 'v'], [2, 'h'], [3, 'v']] as const) addRule(g, { cons: { id: skId('c'), k, e: [ids[i]] } });
    const corner = P(g, 0, 0);
    expect(addRule(g, { cons: { id: skId('c'), k: 'fix', p: [corner.id], x: 0, y: 0 } })).toBeNull();
    const d = { id: skId('d'), k: 'len' as const, e: [ids[0]], v: 200 };
    expect(addRule(g, { dim: d })).toBeNull();
    expect(addRule(g, { dim: { id: skId('d'), k: 'len', e: [ids[1]], v: 100 } })).toBeNull();
    expect(freedom(g)).toBe(0);
    d.v = 350;
    expect(solveSketch(g)).toBe(true);
    const xs = g.pts.map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(350, 4);
    expect(Math.min(...xs)).toBeCloseTo(0, 4);
    // Widerspruch
    expect(addRule(g, { dim: { id: skId('d'), k: 'dx', p: [ORIGIN, P(g, 350, 0).id], v: 100, s: 1 } })).toMatch(/schon festgelegt|passt nicht/);
  });
  it('Ziehen mit festgehaltenem Punkt: senkrechte Linie bleibt senkrecht', () => {
    const g = emptyGeo();
    const a = ptAt(g, [0, 0]), b = ptAt(g, [0, 100]);
    const id = skId('e'); g.ents.push({ id, t: 'line', a, b });
    addRule(g, { cons: { id: skId('c'), k: 'v', e: [id] } });
    const pb = g.pts.find((p) => p.id === b)!; pb.x = 40; pb.y = 150;
    expect(solveSketch(g, new Set([b]))).toBe(true);
    expect(g.pts.find((p) => p.id === a)!.x).toBeCloseTo(40, 6);
    expect(g.pts.find((p) => p.id === a)!.y).toBeCloseTo(0, 6);
  });
  it('Winkel, Radius, tangential', () => {
    const g = emptyGeo();
    const o = ptAt(g, [0, 0]);
    const l1 = skId('e'), l2 = skId('e');
    g.ents.push({ id: l1, t: 'line', a: o, b: ptAt(g, [100, 0]) }, { id: l2, t: 'line', a: o, b: ptAt(g, [80, 60]) });
    const d = { id: skId('d'), k: 'ang' as const, e: [l1, l2], v: 0, s: 1 };
    const m = measure(g, d); d.v = 45; d.s = m.s;
    expect(addRule(g, { dim: d })).toBeNull();
    expect(measure(g, d).v).toBeCloseTo(45, 5);
    const k = skId('e');
    g.ents.push({ id: k, t: 'circle', c: ptAt(g, [50, 30]), r: 10 });
    expect(addRule(g, { cons: { id: skId('c'), k: 'tan', e: [l1, k] } })).toBeNull();
    const c = g.ents.find((e) => e.id === k)!;
    if (c.t !== 'circle') throw new Error();
    const cp = g.pts.find((p) => p.id === c.c)!;
    const L = g.ents.find((e) => e.id === l1)!;
    if (L.t !== 'line') throw new Error();
    const A = g.pts.find((p) => p.id === L.a)!, B = g.pts.find((p) => p.id === L.b)!;
    const dist = Math.abs((B.x - A.x) * (cp.y - A.y) - (B.y - A.y) * (cp.x - A.x)) / Math.hypot(B.x - A.x, B.y - A.y);
    expect(dist).toBeCloseTo(c.r, 5);
    expect(addRule(g, { dim: { id: skId('d'), k: 'dia', e: [k], v: 40 } })).toBeNull();
    expect(c.r).toBeCloseTo(20, 5);
  });
  it('Rundung bleibt tangential an beiden Linien', () => {
    const { g, ids } = rect();
    ids.forEach((id, i) => addRule(g, { cons: { id: skId('c'), k: i % 2 ? 'v' : 'h', e: [id] } }));
    filletAt(g, [200, 100], 20);
    const arc = g.ents[g.ents.length - 1];
    const f0 = freedom(g);
    expect(addRule(g, { cons: { id: skId('c'), k: 'tan', e: [ids[1], arc.id] } })).toBeNull();
    expect(addRule(g, { cons: { id: skId('c'), k: 'tan', e: [ids[2], arc.id] } })).toBeNull();
    expect(freedom(g)).toBe(f0 - 2);
  });
  it('keine Lösung, bei der eine Linie auf einen Punkt schrumpft', () => {
    const g = emptyGeo();
    const A = ptAt(g, [0, 0]), B = ptAt(g, [100, 0]), C = ptAt(g, [100, 100]);
    const l1 = skId('e'), l2 = skId('e'), l3 = skId('e');
    g.ents.push({ id: l1, t: 'line', a: A, b: B }, { id: l2, t: 'line', a: B, b: C }, { id: l3, t: 'line', a: C, b: A });
    expect(addRule(g, { cons: { id: skId('c'), k: 'perp', e: [l1, l2] } })).toBeNull();
    // gleich lang wie die Hypotenuse geht nur, wenn eine Kathete 0 wird
    expect(addRule(g, { cons: { id: skId('c'), k: 'eq', e: [l1, l3] } })).toMatch(/passt nicht|schon/);
  });
});
