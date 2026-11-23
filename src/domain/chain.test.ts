import { describe, expect, it } from 'vitest';
import { anchorPoint, carry, chainDims, chainParents, followers, prevDistance, refPoint, shiftPlace, withParents } from './chain';
import type { Port } from './ports';

const it3 = (uid: string, parent?: string | null) => ({ uid, ...(parent !== undefined ? { parent } : {}) });

describe('Kette', () => {
  it('ältere Anlagen: Vorgänger ist das Element davor', () => {
    const p = chainParents([it3('a'), it3('b'), it3('c')]);
    expect([...p.entries()]).toEqual([['a', null], ['b', 'a'], ['c', 'b']]);
  });
  it('gespeicherter Vorgänger gilt (Abzweig)', () => {
    const p = chainParents([it3('a'), it3('b', 'a'), it3('c', 'b'), it3('d', 'a')]);
    expect(p.get('d')).toBe('a');
    expect(followers('a', p)).toEqual(['b', 'c', 'd']);
    expect(followers('b', p)).toEqual(['c']);
    expect(followers('c', p)).toEqual([]);
  });
  it('gelöschter Vorgänger: Element davor', () => {
    const p = chainParents([it3('a'), it3('c', 'b')]);
    expect(p.get('c')).toBe('a');
  });
  it('Schleifen werden aufgelöst', () => {
    const p = chainParents([it3('a', 'b'), it3('b', 'a')]);
    expect(p.get('a')).toBeNull();
    expect(p.get('b')).toBe('a');
  });
  it('schreibt die Vorgänger fest', () => {
    expect(withParents([it3('a'), it3('b')]).map((x) => x.parent)).toEqual([null, 'a']);
  });
});

describe('Mitnehmen', () => {
  it('Verschieben: Nachfolger um dasselbe', () => {
    const from = { x: 0, y: 1000, z: 0, rot: 0 }, to = { x: 0, y: 1500, z: 0, rot: 0 };
    expect(carry(from, to, { x: 0, y: 3000, z: 0, rot: 0 })).toEqual({ x: 0, y: 3500, z: 0, rot: 0 });
    expect(shiftPlace(from, [0, 500, 0])).toEqual(to);
  });
  it('Drehen: Nachfolger schwenken um den Nullpunkt mit', () => {
    const from = { x: 0, y: 0, z: 0, rot: 0 }, to = { x: 0, y: 0, z: 0, rot: 90 };
    expect(carry(from, to, { x: 0, y: 2000, z: 0, rot: 0 })).toEqual({ x: -2000, y: 0, z: 0, rot: 90 });
  });
});

describe('Maße zum Vorgänger', () => {
  const ports: Port[] = [
    { name: 'YE', source: 'ins', pos: [0, 0, 0], dir: [0, -1, 0] },
    { name: 'Vorne', source: 'auto', pos: [0, 2000, 0], dir: [0, 1, 0] },
    { name: 'Rechts', source: 'auto', pos: [500, 1000, 0], dir: [1, 0, 0] },
  ];
  it('vom Anschlusspunkt des Vorgängers zum YE', () => {
    const a = anchorPoint(ports, { x: 0, y: 0, z: 0, rot: 0 }, 'Vorne', [0, 0, 0])!;
    const ref = refPoint(ports, { x: 0, y: 2300, z: 0, rot: 0 });
    expect(chainDims(a.wp.pos, ref)).toEqual([0, 300, 0]);
  });
  it('ohne Namen: nächstgelegener Punkt', () => {
    const a = anchorPoint(ports, { x: 0, y: 0, z: 0, rot: 0 }, undefined, [700, 1000, 0])!;
    expect(a.port.name).toBe('Rechts');
  });
});

describe('0.255 Abstand Vorgänger', () => {
  it('in Förderrichtung des Vorgängers', () => {
    expect(prevDistance({ x: 0, y: 0, z: 0, rot: 0 }, { x: 50, y: 750, z: 100, rot: 0 })).toBe(750);
    expect(prevDistance({ x: 1000, y: 0, z: 0, rot: 90 }, { x: 400, y: 0, z: 0, rot: 90 })).toBe(600);
  });
});
