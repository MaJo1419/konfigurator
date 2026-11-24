import { describe, expect, it } from 'vitest';
import { catKey, glassGroups, inKind, setGlass, typeKey } from './glass';

const assets: Record<string, { category: string; type: string }> = {
  z1: { category: 'SI', type: 'SZ' },
  z2: { category: 'SI', type: 'TU' },
  rt: { category: 'FT', type: 'RT' },
};
const cats = [{ code: 'FT', name: 'Fördertechnik', sort: 1 }, { code: 'SI', name: 'Sicherheit', sort: 2 }];
const types = [{ id: 'SI-SZ', name: 'Schutzzaun' }, { id: 'SI-TU', name: 'Tür' }, { id: 'FT-RT', name: 'Rollentransporteur' }];
const items = [
  { uid: 'a', assetId: 'z1' }, { uid: 'b', assetId: 'z1', glass: true }, { uid: 'c', assetId: 'z2' },
  { uid: 'd', assetId: 'rt' }, { uid: 'e', assetId: 'weg' },
];

describe('gläserne Elemente', () => {
  it('zählt je Kategorie und Maschinenart, sortiert wie im Katalog', () => {
    const g = glassGroups(items, (id) => assets[id], cats, types);
    expect(g.map((x) => x.name)).toEqual(['Fördertechnik', 'Sicherheit']);
    expect(g[1]).toMatchObject({ key: 'cat:SI', count: 3, glass: 1 });
    expect(g[1].types).toEqual([
      { key: 'type:SI-SZ', name: 'Schutzzaun', count: 2, glass: 1 },
      { key: 'type:SI-TU', name: 'Tür', count: 1, glass: 0 },
    ]);
  });
  it('Art erkennen', () => {
    expect(inKind(assets.z1, catKey('SI'))).toBe(true);
    expect(inKind(assets.z1, typeKey('SI', 'SZ'))).toBe(true);
    expect(inKind(assets.z2, typeKey('SI', 'SZ'))).toBe(false);
    expect(inKind(undefined, catKey('SI'))).toBe(false);
  });
  it('schaltet gezielt und alle wieder normal', () => {
    const on = setGlass(items, (it) => inKind(assets[it.assetId], typeKey('SI', 'SZ')), true);
    expect(on.filter((x) => x.glass).map((x) => x.uid)).toEqual(['a', 'b']);
    expect(on[1]).toBe(items[1]); // unverändert = gleiches Objekt
    const off = setGlass(on, null, false);
    expect(off.some((x) => 'glass' in x)).toBe(false);
  });
});
