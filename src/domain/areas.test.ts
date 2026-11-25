import { describe, expect, it } from 'vitest';
import type { ProjectItem } from './catalog';
import { areaGroups, dissolveArea, editArea, moveManyToArea, moveToArea, normalizeAreas, rangeText, splitAt, type AreaState } from './areas';

const items = (n: number): ProjectItem[] => Array.from({ length: n }, (_, i) => ({ uid: `p${i + 1}`, assetId: 'a', selections: {} }));
const ids = () => { let k = 0; return () => `b${++k}`; };
const pos = (uid: string) => String(Number(uid.slice(1)) * 10).padStart(3, '0');
const view = (s: AreaState) => areaGroups(s.items, s.areas).map((g) => `${g.title}:${rangeText(g, pos)}`);

describe('Bereiche', () => {
  it('ohne Bereiche keine Gruppen', () => {
    expect(areaGroups(items(3), [])).toEqual([]);
  });
  it('erster Schnitt macht zwei Bereiche, weitere teilen nur den eigenen Bereich', () => {
    const id = ids();
    let s: AreaState = { items: items(10), areas: [] };
    s = splitAt(s, 'p4', id);
    expect(view(s)).toEqual(['Bereich 1:010–030', 'Bereich 2:040–100']);
    s = splitAt(s, 'p9', id);
    expect(view(s)).toEqual(['Bereich 1:010–030', 'Bereich 2:040–080', 'Bereich 3:090–100']);
    expect(new Set(s.areas.map((a) => a.color)).size).toBe(3);
  });
  it('umhängen lässt die Reihenfolge, Bereich darf Lücken haben', () => {
    const id = ids();
    let s: AreaState = { items: items(10), areas: [] };
    s = splitAt(s, 'p4', id);
    s = splitAt(s, 'p9', id);
    const b2 = s.areas[1].id;
    s = moveToArea(s, 'p10', b2, id);
    expect(s.items.map((x) => x.uid)).toEqual(items(10).map((x) => x.uid));
    expect(view(s)).toEqual(['Bereich 1:010–030', 'Bereich 2:040–080, 100', 'Bereich 3:090']);
  });
  it('0.297 mehrere markierte auf einmal in einen neuen Bereich', () => {
    const id = ids();
    let s: AreaState = { items: items(6), areas: [] };
    s = moveManyToArea(s, ['p3', 'p4'], null, id);
    expect(view(s)).toEqual(['Bereich 1:010–020, 050–060', 'Bereich 2:030–040']);
    s = moveManyToArea(s, ['p5', 'p6'], s.areas[1].id, id);
    expect(view(s)).toEqual(['Bereich 1:010–020', 'Bereich 2:030–060']);
  });
  it('leerer Bereich verschwindet, Nummerierung rückt nach', () => {
    const id = ids();
    let s: AreaState = { items: items(4), areas: [] };
    s = splitAt(s, 'p2', id); // 1: p1 · 2: p2–p4
    s = moveToArea(s, 'p1', s.areas[1].id, id);
    expect(s.areas.length).toBe(1);
    expect(view(s)).toEqual(['Bereich 1:010–040']);
  });
  it('umbenennen, leer = automatisch, Farbe frei und doppelt erlaubt', () => {
    const id = ids();
    let s: AreaState = { items: items(4), areas: [] };
    s = splitAt(s, 'p3', id);
    s = editArea(s, s.areas[0].id, { name: '  Zuführung ' });
    s = editArea(s, s.areas[1].id, { color: s.areas[0].color });
    expect(view(s)).toEqual(['Zuführung:010–020', 'Bereich 2:030–040']);
    expect(s.areas[0].color).toBe(s.areas[1].color);
    s = editArea(s, s.areas[0].id, { name: '' });
    expect(s.areas[0].name).toBeUndefined();
  });
  it('auflösen: Positionen gehen in den Bereich davor, letzter Bereich = keine Einteilung', () => {
    const id = ids();
    let s: AreaState = { items: items(6), areas: [] };
    s = splitAt(s, 'p3', id);
    s = splitAt(s, 'p5', id);
    s = dissolveArea(s, s.areas[1].id);
    expect(view(s)).toEqual(['Bereich 1:010–040', 'Bereich 2:050–060']);
    s = dissolveArea(s, s.areas[0].id);
    expect(view(s)).toEqual(['Bereich 1:010–060']);
    s = dissolveArea(s, s.areas[0].id);
    expect(s.areas).toEqual([]);
    expect(s.items.every((x) => x.area === undefined)).toBe(true);
  });
  it('neue Position ohne Bereich gehört zum Bereich davor', () => {
    const id = ids();
    let s: AreaState = { items: items(4), areas: [] };
    s = splitAt(s, 'p3', id);
    s = normalizeAreas({ items: [...s.items, { uid: 'p5', assetId: 'a', selections: {} }], areas: s.areas });
    expect(view(s)).toEqual(['Bereich 1:010–020', 'Bereich 2:030–050']);
  });
  it('neuer Bereich per Menü', () => {
    const id = ids();
    let s: AreaState = { items: items(3), areas: [] };
    s = moveToArea(s, 'p2', null, id);
    expect(view(s)).toEqual(['Bereich 1:010, 030', 'Bereich 2:020']);
  });
});
