import { describe, expect, it } from 'vitest';
import type { Asset, ProjectItem } from './catalog';
import { itemLabels } from './placement';
import { positionNumbers } from './positions';
import { activeTwinSets, applyTwinShow, dropMirrors, makeTwins, mirrorPlace, replaceOrigins, twinStates, twinViewOverride, wwCounterpart } from './twin';

const asset = (id: string, extra: Partial<Asset> = {}) => ({ id, name: 'Rollgang', kurz: 'Ar', type: 'RG', ngoIds: [], ...extra }) as unknown as Asset;
const byId = new Map([asset('A'), asset('B', { name: 'Vermessung', kurz: 'Vm' }), asset('R', { wwSeite: 'WWR', name: 'Kappsäge', kurz: 'Ks' }), asset('L', { wwSeite: 'WWL', name: 'Kappsäge', kurz: 'Ks' })].map((a) => [a.id, a]));
const item = (uid: string, assetId: string, x: number, y: number, parent: string | null, extra: Partial<ProjectItem> = {}): ProjectItem =>
  ({ uid, assetId, selections: {}, place: { x, y, z: 0, rot: 0 }, parent, ...extra });
let n = 0;
const newUid = () => `m${++n}`;

describe('Teile spiegeln (0.356)', () => {
  it('Spiegeln an der Förderachse: X wird gespiegelt, Drehung bleibt', () => {
    expect(mirrorPlace({ x: 500, y: 2000, z: 10, rot: 0 }, { x: 0, y: 0, z: 0, rot: 0 })).toEqual({ x: -500, y: 2000, z: 10, rot: 0 });
    // Achse um 90° gedreht (Förderrichtung −X): Y wird gespiegelt
    expect(mirrorPlace({ x: 1000, y: 300, z: 0, rot: 90 }, { x: 0, y: 0, z: 0, rot: 90 })).toEqual({ x: 1000, y: -300, z: 0, rot: 90 });
    // quer stehendes Teil: Drehung spiegelt sich mit
    expect(mirrorPlace({ x: 0, y: 0, z: 0, rot: 90 }, { x: 0, y: 0, z: 0, rot: 0 }).rot).toBe(270);
  });

  it('WW-Gegenstück: gleicher Name, andere Seite', () => {
    expect(wwCounterpart(byId.get('R')!, byId.values())?.id).toBe('L');
    expect(wwCounterpart(byId.get('A')!, byId.values())).toBeUndefined();
  });

  it('Spiegelung hinter dem Ursprung, Nummer/Kurzzeichen vom Ursprung, Gegenstück getauscht', () => {
    n = 0;
    const items = [item('a', 'A', 0, 0, null), item('k', 'R', 0, 3000, 'a'), item('b', 'B', 0, 6000, 'k')];
    const r = makeTwins(items, ['k'], { set: 's1', show: 'mirror', byId, newUid })!;
    expect(r.items.map((x) => x.uid)).toEqual(['a', 'k', 'm1', 'b']);
    const m = r.items[2];
    expect(m.assetId).toBe('L');
    expect(m.flip).toBeUndefined();
    expect(m.parent).toBe('a');
    const st = twinStates(r.items);
    expect(st.get('k')).toMatchObject({ mirror: false, mode: 'off' });
    expect(st.get('m1')).toMatchObject({ mirror: true, mode: undefined });
    const nums = positionNumbers(r.items);
    expect([...['a', 'k', 'm1', 'b'].map((u) => nums.get(u)!.pos)]).toEqual(['010', '020', '020', '030']);
    const tags = itemLabels(r.items, byId);
    expect(tags.get('m1')).toBe('Ks1');
    expect(tags.get('b')).toBe('Vm1');
  });

  it('ohne Gegenstück wird das Modell gespiegelt; bei „beide“ Strich an der Spiegelung', () => {
    n = 0;
    const items = [item('a', 'A', 0, 0, null, { tag: 'Ar7' }), item('b', 'A', 0, 3000, 'a')];
    const r = makeTwins(items, ['a'], { set: 's1', show: 'both', byId, newUid })!;
    expect(r.items[1]).toMatchObject({ uid: 'm1', assetId: 'A', flip: true, parent: null });
    expect(positionNumbers(r.items).get('m1')!.pos).toBe('010′');
    expect(itemLabels(r.items, byId).get('m1')).toBe('Ar7′');
    expect(positionNumbers(r.items).get('b')!.pos).toBe('020');
  });

  it('Umschalter: Ursprung / Spiegelung / beide', () => {
    n = 0;
    const r = makeTwins([item('a', 'A', 0, 0, null)], ['a'], { set: 's1', show: 'mirror', byId, newUid })!;
    const o = applyTwinShow(r.items, 's1', 'orig');
    expect(twinStates(o).get('a')!.mode).toBeUndefined();
    expect(twinStates(o).get('m1')!.mode).toBe('off');
    const b = applyTwinShow(r.items, 's1', 'both');
    expect(twinStates(b).get('m1')!.mode).toBe('ghost');
    expect(activeTwinSets(undefined, b)).toEqual([{ id: 's1', show: 'both' }]);
  });

  it('Ursprung ersetzen: Spiegelung übernimmt Nummer, Kurzzeichen, Bereich; Nachfolger hängen an ihr', () => {
    n = 0;
    const items = [item('a', 'A', 0, 0, null), item('k', 'A', 0, 3000, 'a', { pos: '100', tag: 'Ar9', area: 'x' }), item('b', 'B', 0, 6000, 'k', { parentPort: 'Links' })];
    const r = makeTwins(items, ['k'], { set: 's1', show: 'mirror', byId, newUid })!;
    const out = replaceOrigins(r.items, 's1');
    expect(out.map((x) => x.uid)).toEqual(['a', 'm1', 'b']);
    expect(out[1]).toMatchObject({ pos: '100', tag: 'Ar9', area: 'x', flip: true });
    expect(out[1].twin).toBeUndefined();
    expect(out[2]).toMatchObject({ parent: 'm1', parentPort: 'Rechts' });
  });

  it('Spiegelung verwerfen: Ursprung bleibt normal', () => {
    n = 0;
    const r = makeTwins([item('a', 'A', 0, 0, null)], ['a'], { set: 's1', show: 'mirror', byId, newUid })!;
    const out = dropMirrors(r.items, 's1');
    expect(out.map((x) => x.uid)).toEqual(['a']);
    expect(out[0].twin).toBeUndefined();
  });

  it('Zeichnung: Ansicht zeigt andere Seite als das 3D', () => {
    n = 0;
    const r = makeTwins([item('a', 'A', 0, 0, null)], ['a'], { set: 's1', show: 'mirror', byId, newUid })!;
    const sets = activeTwinSets([{ id: 's1', show: 'mirror' }], r.items);
    expect(twinViewOverride(r.items, sets, { s1: 'orig' })).toEqual({ on: ['a'], off: ['m1'] });
    expect(twinViewOverride(r.items, sets, { s1: 'both' })).toEqual({ on: ['a'], off: [] });
    expect(twinViewOverride(r.items, sets, undefined)).toEqual({ on: [], off: [] });
  });
});

describe('Spiegeln einer einzelnen Maschine (0.360)', () => {
  it('Querförderer an der Seite der Rollbahn wechselt auf die andere Seite der Rollbahn', () => {
    n = 0;
    const items = [item('a', 'A', 0, 0, null), item('q', 'B', 1500, 1000, 'a', { parentPort: 'Rechts', place: { x: 1500, y: 1000, z: 0, rot: 90 } })];
    const r = makeTwins(items, ['q'], { set: 's1', show: 'mirror', byId, newUid })!;
    const m = r.items.find((x) => x.twin?.of === 'q')!;
    // Achse = Förderachse der Rollbahn (x = 0), nicht die eigene Achse des Querförderers
    expect(m.place).toEqual({ x: -1500, y: 1000, z: 0, rot: 270 });
    expect(m).toMatchObject({ parent: 'a', parentPort: 'Links' });
  });

  it('erste Maschine ohne Vorgänger: eigene Achse wie bisher', () => {
    n = 0;
    const r = makeTwins([item('a', 'A', 200, 0, null)], ['a'], { set: 's1', show: 'mirror', byId, newUid })!;
    expect(r.items.find((x) => x.twin?.of === 'a')!.place).toMatchObject({ x: 200, y: 0 });
  });
});
