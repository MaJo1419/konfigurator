import { describe, expect, it } from 'vitest';
import type { ProjectItem } from './catalog';
import { moveItem, normalizePos, positionNumbers, targetForNumber } from './positions';

const items = (...pos: (string | undefined)[]): ProjectItem[] =>
  pos.map((p, i) => ({ uid: `u${i}`, assetId: 'a', selections: {}, ...(p !== undefined ? { pos: p } : {}) }));
const nums = (list: ProjectItem[], counts?: (it: ProjectItem) => boolean) => [...positionNumbers(list, counts).values()].map((p) => p.pos);

describe('Positionsnummern', () => {
  it('beginnen mit 010, dann 10er-Schritte', () => {
    expect(nums(items(undefined, undefined, undefined))).toEqual(['010', '020', '030']);
    expect(nums(items(...Array(12).fill(undefined))).slice(-2)).toEqual(['110', '120']);
  });
  it('von Hand bleibt stehen, danach zählt die Automatik weiter', () => {
    expect(nums(items(undefined, '100', undefined, undefined))).toEqual(['010', '100', '110', '120']);
    expect(nums(items(undefined, '015', undefined))).toEqual(['010', '015', '020']);
    expect(nums(items(undefined, 'A5', undefined))).toEqual(['010', 'A5', '020']);
  });
  it('Löschen: automatische rücken nach, von Hand bleibt', () => {
    const list = items(undefined, undefined, '500', undefined);
    expect(nums(list)).toEqual(['010', '020', '500', '510']);
    expect(nums(list.filter((x) => x.uid !== 'u1'))).toEqual(['010', '500', '510']);
  });
  it('doppelte werden markiert', () => {
    const m = positionNumbers(items(undefined, undefined, '020'));
    expect([...m.values()].map((p) => [p.pos, p.manual, p.dup])).toEqual([['010', false, false], ['020', false, true], ['020', true, true]]);
  });
  it('fehlende Maschinen bekommen keine Nummer', () => {
    const list = items(undefined, undefined, undefined);
    expect(nums(list, (it) => it.uid !== 'u1')).toEqual(['010', '020']);
  });
  it('Eingabe bereinigen', () => {
    expect(normalizePos(' 25 ')).toBe('025');
    expect(normalizePos('1000')).toBe('1000');
    expect(normalizePos('120.1')).toBe('120.1');
    expect(normalizePos('')).toBe('');
  });
});

describe('Positionen verschieben (0.343)', () => {
  const list = (): ProjectItem[] => ['a', 'b', 'c', 'd'].map((u) => ({ uid: u, assetId: 'x', selections: {} }));
  const order = (l: ProjectItem[]) => l.map((x) => x.uid).join('');
  it('vor / hinter eine andere Position', () => {
    expect(order(moveItem(list(), 'd', 'a', false))).toBe('dabc');
    expect(order(moveItem(list(), 'a', 'c', true))).toBe('bcad');
    expect(order(moveItem(list(), 'a', 'd', true))).toBe('bcda');
    expect(order(moveItem(list(), 'c', 'b', false))).toBe('acbd');
  });
  it('Nummern laufen nach der neuen Reihenfolge, von Hand bleibt', () => {
    const l = list();
    l[1].pos = '500';
    const m = moveItem(l, 'd', 'a', false);
    expect(nums(m)).toEqual(['010', '020', '500', '510']);
  });
  it('Lage bleibt: Vorgänger werden vorher fest gespeichert', () => {
    const m = moveItem(list(), 'a', 'c', true);
    expect(m.map((x) => x.parent)).toEqual(['a', 'b', null, 'c']);
  });
  it('ohne Änderung dieselbe Liste', () => {
    const l = list();
    expect(moveItem(l, 'b', 'b', false)).toBe(l);
    expect(moveItem(l, 'b', 'c', false)).toBe(l);
    expect(moveItem(l, 'b', 'a', true)).toBe(l);
    expect(moveItem(l, 'zz', 'a', true)).toBe(l);
  });
  it('Bereich wechselt mit', () => {
    const m = moveItem(list(), 'a', 'd', false, 'B2');
    expect(order(m)).toBe('bcad');
    expect(m[2].area).toBe('B2');
  });
});

describe('Positionsnummer eintippen sortiert um (0.343)', () => {
  const list = (): ProjectItem[] => ['a', 'b', 'c', 'd', 'e'].map((u) => ({ uid: u, assetId: 'x', selections: {} }));
  const go = (l: ProjectItem[], uid: string, n: number) => {
    const t = targetForNumber(l, uid, n)!;
    return moveItem(l, uid, t.target, t.after).map((x) => x.uid).join('');
  };
  it('genaue Nummer: nimmt diesen Platz ein, die anderen rücken nach', () => {
    expect(go(list(), 'e', 20)).toBe('aebcd');
    expect(go(list(), 'a', 40)).toBe('bcdae');
    expect(go(list(), 'e', 10)).toBe('eabcd');
  });
  it('Zwischennummer und zu große Nummer', () => {
    expect(go(list(), 'e', 25)).toBe('abecd');
    expect(go(list(), 'b', 999)).toBe('acdeb');
  });
  it('eigene Nummer: bleibt', () => {
    expect(go(list(), 'c', 30)).toBe('abcde');
  });
});
