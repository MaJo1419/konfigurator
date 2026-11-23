import { describe, expect, it } from 'vitest';
import type { ProjectItem } from './catalog';
import { groupItemsFromProject, lenText, placeGroupItems, readLen } from './machine-groups';

const item = (uid: string, x: number, y: number, rot = 0, parent?: string | null): ProjectItem =>
  ({ uid, assetId: 'A' + uid, selections: {}, place: { x, y, z: 0, rot }, ...(parent !== undefined ? { parent } : {}) });

describe('Maschinengruppen', () => {
  it('Vorlage: Kette fest, Anlagen-Angaben weg', () => {
    const out = groupItemsFromProject([{ ...item('a', 0, 0), tag: 'X1', pos: '010', area: 'b1', fixed: true }, item('b', 0, 1000)]);
    expect(out[0]).toEqual({ uid: 'a', assetId: 'Aa', selections: {}, place: { x: 0, y: 0, z: 0, rot: 0 }, parent: null });
    expect(out[1].parent).toBe('a');
  });
  it('Einfügen: starr mitgenommen, neue uids, erste hängt am Punkt', () => {
    let n = 0;
    const g = { items: [item('a', 100, 0, 0, null), item('b', 100, 2000, 0, 'a'), item('c', 600, 2000, 90, 'b')] };
    const out = placeGroupItems(g, { x: 5000, y: 0, z: 800, rot: 90 }, () => `n${++n}`, { parent: 'host', parentPort: 'Vorne' });
    expect(out.map((x) => x.uid)).toEqual(['n1', 'n2', 'n3']);
    expect(out[0]).toMatchObject({ parent: 'host', parentPort: 'Vorne', place: { x: 5000, y: 0, z: 800, rot: 90 } });
    // (0,2000) um 90° gedreht = (−2000, 0)
    expect(out[1]).toMatchObject({ parent: 'n1', place: { x: 3000, y: 0, z: 800, rot: 90 } });
    expect(out[2]).toMatchObject({ parent: 'n2', place: { x: 3000, y: 500, z: 800, rot: 180 } });
    expect(g.items[1].uid).toBe('b'); // Vorlage unverändert
  });
  it('Holzlänge', () => {
    expect(readLen('')).toBeUndefined();
    expect(readLen('2500,4')).toBe(2500);
    expect(lenText({ minLen: 2000, maxLen: 6000 })).toBe('Holzlänge 2.000–6.000 mm');
    expect(lenText({})).toBe('');
  });
});

import { removeRun, replaceRun, runNeighbours } from './machine-groups';
describe('Gruppe in der Anlage', () => {
  const r = (it: ProjectItem): ProjectItem => ({ ...it, groupRun: { run: 'r1', group: 'g', name: 'G' } });
  const items = [item('a', 0, 0, 0, null), { ...r(item('b', 0, 1000, 0, 'a')), parentPort: 'Vorne' }, r(item('c', 0, 2000, 0, 'b')), { ...item('d', 0, 3000, 0, 'c'), parentPort: 'Vorne' }];
  it('Nachbarn', () => {
    const nb = runNeighbours(items, 'r1')!;
    expect([nb.first.uid, nb.last.uid, nb.pred, nb.succ.map((x) => x.uid)]).toEqual(['b', 'c', 'a', ['d']]);
  });
  it('löschen: Nachfolger bleibt stehen, hängt am Vorgänger', () => {
    const out = removeRun(items, 'r1');
    expect(out.map((x) => x.uid)).toEqual(['a', 'd']);
    expect(out[1]).toMatchObject({ parent: 'a', parentPort: 'Vorne', place: { y: 3000 } });
  });
  it('tauschen: neue an gleicher Stelle, Nachfolger hängt an der letzten neuen', () => {
    const out = replaceRun(items, 'r1', [item('x', 0, 1000, 0, 'a'), item('y', 0, 3000, 0, 'x')]);
    expect(out.map((x) => x.uid)).toEqual(['a', 'x', 'y', 'd']);
    expect(out[3].parent).toBe('y');
  });
});
