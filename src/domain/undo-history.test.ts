import { describe, expect, it } from 'vitest';
import type { Project, ProjectItem } from './catalog';
import { applyUndoData, describeChange, sameData, undoData } from './undo-history';

const item = (uid: string, x = 0): ProjectItem => ({ uid, assetId: 'a' + uid, selections: {}, place: { x, y: 0, z: 0, rot: 0 } });
const proj = (items: ProjectItem[], extra: Partial<Project> = {}): Project => ({ id: 'p', name: 'P', items, createdAt: 0, updatedAt: 0, ...extra });
const nameOf = (it: ProjectItem) => `M${it.uid}`;

describe('0.417 Verlauf Rückgängig/Wiederholen', () => {
  it('beschreibt Einfügen, Löschen, Verschieben und Ändern', () => {
    const a = proj([item('1'), item('2')]);
    expect(describeChange(undoData(a), undoData(proj([...a.items, item('3')])), nameOf)).toBe('M3 eingefügt');
    expect(describeChange(undoData(a), undoData(proj([a.items[0]])), nameOf)).toBe('M2 gelöscht');
    expect(describeChange(undoData(a), undoData(proj([item('1', 500), item('2', 500)])), nameOf)).toBe('2 Maschinen verschoben');
    expect(describeChange(undoData(a), undoData(proj([{ ...a.items[0], pos: '100' }, a.items[1]])), nameOf)).toBe('M1 geändert');
    expect(describeChange(undoData(a), undoData(proj([a.items[1], a.items[0]])), nameOf)).toBe('Reihenfolge geändert');
  });
  it('kennt Halle, Laufwege, Zaun und Verkaufs-Infos', () => {
    const a = proj([]);
    expect(describeChange(undoData(a), undoData(proj([], { halls: [] as never })), nameOf)).toBe('Halle geändert');
    expect(describeChange(undoData(a), undoData(proj([], { walkways: [{ id: 'w' }] as never })), nameOf)).toBe('Laufwege geändert');
    expect(describeChange(undoData(a), undoData(proj([], { name: 'Neu' })), nameOf)).toBe('Verkaufs-Infos geändert');
  });
  it('holt fehlende Felder beim Zurückspringen wieder weg und erkennt gleiche Stände', () => {
    const before = proj([item('1')]);
    const after = proj([item('1')], { walkways: [{ id: 'w' }] as never, sim: { speed: 1 } as never });
    const back = applyUndoData(after, undoData(before));
    expect(back.walkways).toBeUndefined();
    expect(back.sim).toEqual({ speed: 1 }); // Animation bleibt
    expect(sameData(undoData(before), undoData(proj([item('1')])))).toBe(true);
  });
});
