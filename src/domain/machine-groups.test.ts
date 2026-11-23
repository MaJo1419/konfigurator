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
