import { describe, expect, it } from 'vitest';
import { extendFence, fenceLayout, fieldColor, insertCorner, joinTarget, removeCorner, removeSegment, setSegLength, type Fence } from './fence';

const f0: Fence = {
  id: 'a', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }],
  inserts: [{ id: 'd', seg: 1, slot: 0, kind: 'door', width: 1000, hinge: 'L' }],
  segColors: { 1: '#ff0000' }, fieldColors: { s0n1: '#00ff00' },
};

describe('0.429 Zaun weiterzeichnen', () => {
  it('am Ende anhängen lässt Strecken und Farben stehen', () => {
    const n = extendFence(f0, [{ x: 0, y: 4000 }], false);
    expect(n.pts).toHaveLength(4);
    expect(n.inserts?.[0].seg).toBe(1);
    expect(n.segColors).toEqual({ 1: '#ff0000' });
  });
  it('am Anfang davor setzen verschiebt Strecken, Einsätze und Farben', () => {
    const n = extendFence(f0, [{ x: -2000, y: 0 }, { x: -2000, y: 2000 }], true);
    expect(n.pts[0]).toEqual({ x: -2000, y: 2000 });
    expect(n.pts[2]).toEqual({ x: 0, y: 0 });
    expect(n.inserts?.[0].seg).toBe(3);
    expect(n.segColors).toEqual({ 3: '#ff0000' });
    expect(n.fieldColors).toEqual({ s2n1: '#00ff00' });
  });
  it('geschlossener Zaun bleibt', () => {
    expect(extendFence({ ...f0, closed: true }, [{ x: 1, y: 1 }], false)).toEqual({ ...f0, closed: true });
  });
  it('erkennt Ansetzen an Ende oder Anfang', () => {
    const w = (f: Fence) => f.pts;
    expect(joinTarget([f0], w, [{ x: 4000, y: 4000 }, { x: 0, y: 4000 }])).toEqual({ id: 'a', atStart: false, add: [{ x: 0, y: 4000 }] });
    expect(joinTarget([f0], w, [{ x: 0, y: 4000 }, { x: 0, y: 0 }])).toEqual({ id: 'a', atStart: true, add: [{ x: 0, y: 4000 }] });
    expect(joinTarget([f0], w, [{ x: 9, y: 9 }, { x: 99, y: 99 }])).toBeNull();
  });
});

describe('0.429 Zaun einfärben', () => {
  it('Einsatz vor Feld vor Strecke vor Zaun', () => {
    const f: Fence = { ...f0, color: '#000000', inserts: [{ ...f0.inserts![0], color: '#0000ff' }] };
    const lay = fenceLayout(f);
    const door = lay.fields.find((x) => x.insert)!;
    expect(fieldColor(f, door)).toBe('#0000ff');
    expect(fieldColor(f, lay.fields.find((x) => x.key === 's0n1')!)).toBe('#00ff00');
    expect(fieldColor(f, lay.fields.find((x) => x.key === 's0n0')!)).toBe('#000000');
    expect(fieldColor(f, lay.fields.find((x) => x.seg === 1 && !x.insert)!)).toBe('#ff0000');
  });
  it('Feldschlüssel sind eindeutig', () => {
    const keys = fenceLayout({ id: 'x', pts: [{ x: 0, y: 0 }, { x: 4100, y: 0 }] }).fields.map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('Eckpunkt einfügen/löschen nimmt Farben mit', () => {
    const a = insertCorner(f0, 0, { x: 2000, y: 0 });
    expect(a.segColors).toEqual({ 2: '#ff0000' });
    const b = removeCorner(a, 1);
    expect(b.segColors).toEqual({ 1: '#ff0000' });
  });
});

describe('0.448 Strecken bearbeiten', () => {
  const f = { id: 'a', pts: [{ x: 0, y: 0 }, { x: 0, y: 5000 }, { x: 1000, y: 5000 }, { x: 1000, y: 9000 }], inserts: [{ id: 'd', seg: 2, slot: 0, kind: 'door' as const, width: 1000 }], segColors: { '0': '#f00', '2': '#0f0' } };
  it('Länge ändern schiebt die Punkte dahinter mit', () => {
    const g = setSegLength(f, 0, 6000);
    expect(g.pts).toEqual([{ x: 0, y: 0 }, { x: 0, y: 6000 }, { x: 1000, y: 6000 }, { x: 1000, y: 10000 }]);
  });
  it('Strecke in der Mitte löschen = zwei Zäune', () => {
    const r = removeSegment(f, 1, 'b');
    expect(r.map((x) => x.id)).toEqual(['a', 'b']);
    expect(r[0].pts.length).toBe(2);
    expect(r[1].pts).toEqual([{ x: 1000, y: 5000 }, { x: 1000, y: 9000 }]);
    expect(r[1].inserts?.[0].seg).toBe(0);
    expect(r[0].segColors).toEqual({ '0': '#f00' });
    expect(r[1].segColors).toEqual({ '0': '#0f0' });
  });
  it('erste/letzte Strecke löschen = kürzer', () => {
    expect(removeSegment(f, 0, 'b').map((x) => x.pts.length)).toEqual([3]);
    expect(removeSegment(f, 0, 'b')[0].id).toBe('a');
    expect(removeSegment(f, 2, 'b')[0].inserts).toBeUndefined();
  });
  it('geschlossen: Strecke löschen öffnet den Zaun', () => {
    const c = { ...f, closed: true };
    const r = removeSegment(c, 3, 'b');
    expect(r.length).toBe(1);
    expect(r[0].closed).toBeUndefined();
    expect(r[0].pts[0]).toEqual({ x: 0, y: 0 });
    expect(r[0].inserts?.[0].seg).toBe(2);
    const r2 = removeSegment(c, 1, 'b');
    expect(r2[0].pts[0]).toEqual({ x: 1000, y: 5000 });
    expect(r2[0].inserts?.[0].seg).toBe(0);
  });
});
