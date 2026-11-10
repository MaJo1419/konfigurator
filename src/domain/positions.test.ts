import { describe, expect, it } from 'vitest';
import type { ProjectItem } from './catalog';
import { normalizePos, positionNumbers } from './positions';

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
