import { describe, expect, it } from 'vitest';
import { cleanStair, cleanWalk, laufArtOf, newStair, parseLandingAt, splitFlights, stairStart, stairSteps, walkBom, walkLayout, walkTags, type Walkway } from './walkway';

const steg = (p: Partial<Walkway> = {}): Walkway => cleanWalk({ id: 'w1', pts: [{ x: 0, y: 0 }, { x: 0, y: 6000 }], ...p });

describe('Laufwege (0.315)', () => {
  it('Normwerte vorbelegt (ISO 14122)', () => {
    const w = steg();
    expect(w).toMatchObject({ width: 800, height: 2500, railH: 1100, knee: true, toe: true, supports: true, stairRailH: 1000 });
    const s = newStair(w, 'L', 's1');
    expect(s).toMatchObject({ rise: 200, tread: 250, maxSteps: 15, landing: 800, turn: 'straight', seg: 0, at: 3000 });
  });
  it('Zwischenpodest nach X Stufen, Läufe gleichmäßig', () => {
    expect(splitFlights(15, 15)).toEqual([15]);
    expect(splitFlights(16, 15)).toEqual([8, 8]);
    expect(splitFlights(31, 15)).toEqual([11, 10, 10]);
    const r = stairSteps(4000, { rise: 200, maxSteps: 12 });
    expect(r.risers).toBe(20);
    expect(r.rise).toBe(200);
    expect(r.flights).toEqual([10, 10]);
    expect(stairSteps(2510, { rise: 200, maxSteps: 15 }).risers).toBe(13);
  });
  it('Podest erzwingen nach X Stufen (0.319)', () => {
    expect(stairSteps(4000, { rise: 200, maxSteps: 15, landingAt: [5] }).flights).toEqual([5, 15]);
    expect(stairSteps(4000, { rise: 200, maxSteps: 12, landingAt: [5] }).flights).toEqual([5, 8, 7]);
    expect(stairSteps(4000, { rise: 200, maxSteps: 15, landingAt: [5, 12, 40, 0] }).flights).toEqual([5, 7, 8]);
    expect(parseLandingAt('12, 5 ;5 x')).toEqual([5, 12]);
    const w = steg({ height: 4000 });
    const st = cleanStair({ ...newStair(w, 'E', 's1'), landingAt: [5] }, w);
    expect(st.landingAt).toEqual([5]);
    w.stairs = [st];
    expect(walkLayout(w, { x: 0, y: 0 }, 0).stairs[0]).toMatchObject({ flights: [5, 15], landings: 1 });
  });
  it('Name und gläsern je Treppe (0.321)', () => {
    const w = steg({ height: 3000, name: '  Brücke  ' });
    expect(w.name).toBe('Brücke');
    const st = cleanStair({ ...newStair(w, 'E', 's1'), name: 'Abgang Süd', glass: true }, w);
    expect(st).toMatchObject({ name: 'Abgang Süd', glass: true });
    w.stairs = [st];
    const l = walkLayout(w, { x: 0, y: 0 }, 0);
    expect(l.bars.some((b) => b.stair === 's1')).toBe(true);
    expect(l.bars.filter((b) => b.kind === 'tread').every((b) => b.stair === 's1')).toBe(true);
  });
  it('Treppe setzt seitlich, am Anfang und am Ende an', () => {
    const line: [number, number][] = [[0, 0], [0, 6000]];
    expect(stairStart(line, 800, { side: 'L', seg: 0, at: 2000 })).toEqual({ p: [-400, 2000], d: [-1, 0] });
    expect(stairStart(line, 800, { side: 'R', seg: 0, at: 2000 })!.p).toEqual([400, 2000]);
    expect(stairStart(line, 800, { side: 'E', seg: 0, at: 0 })!.d).toEqual([0, 1]);
    expect(stairStart(line, 800, { side: 'S', seg: 0, at: 0 })!.d[1]).toBe(-1);
  });
  it('Steg mit Treppe: Höhe ab OKS, Podeste, Stückliste', () => {
    const w = steg({ height: 4000 });
    w.stairs = [{ ...newStair(w, 'R', 's1'), maxSteps: 12 }];
    const l = walkLayout(w, { x: 1000, y: 0 }, 3710);
    expect(l.top).toBe(7710);
    expect(l.length).toBe(6000);
    expect(l.stairs[0]).toMatchObject({ risers: 20, landings: 1, flights: [10, 10] });
    expect(l.posts).toBeGreaterThan(0);
    const bom = walkBom(l, {});
    expect(bom.find((b) => b.key === 'steg')!.count).toBe(6);
    expect(bom.find((b) => b.key === 'stufe')!.count).toBe(18); // 20 Steigungen − 2 Läufe (letzte Steigung = Podest/Steg)
    expect(bom.find((b) => b.key === 'podest')!.count).toBe(1);
  });
  it('alle Wendungen am Podest bauen ohne Fehler', () => {
    for (const turn of ['straight', 'left', 'right', 'uLeft', 'uRight'] as const) {
      const w = steg({ height: 6000 });
      w.stairs = [{ ...newStair(w, 'E', 's1'), turn }];
      const l = walkLayout(w, { x: 0, y: 0 }, 0);
      expect(l.stairs[0].landings).toBe(1);
      expect(l.bars.every((b) => b.a.concat(b.b).every(Number.isFinite))).toBe(true);
    }
  });
  it('Treppe teilt sich am Podest (0.317): gerade und links, oder in drei Richtungen', () => {
    const w = steg({ height: 6000 });
    w.stairs = [cleanStair({ ...newStair(w, 'E', 's1'), branches: ['left'] }, w)];
    const one = walkLayout({ ...w, stairs: [{ ...w.stairs[0], branches: undefined }] }, { x: 0, y: 0 }, 0).stairs[0];
    const l = walkLayout(w, { x: 0, y: 0 }, 0);
    const s = l.stairs[0];
    expect(s.branches).toBe(1);
    expect(s.treads).toBe(one.treads * 2 - (s.flights[0] - 1));
    expect(s.landings).toBe(1);
    expect(l.bars.every((b) => b.a.concat(b.b).every(Number.isFinite))).toBe(true);
    w.stairs = [cleanStair({ ...w.stairs[0], branches: ['left', 'right', 'straight'] }, w)];
    expect(w.stairs[0].branches).toEqual(['left', 'right']);
    expect(walkLayout(w, { x: 0, y: 0 }, 0).stairs[0].branches).toBe(2);
    // 180°: keine Abzweige
    w.stairs = [cleanStair({ ...w.stairs[0], turn: 'uLeft' }, w)];
    expect(walkLayout(w, { x: 0, y: 0 }, 0).stairs[0].branches).toBe(0);
  });
  it('Geländer aus = kein Geländer, Lücke wo die Treppe ansetzt', () => {
    const none = walkLayout(steg({ railL: false, railR: false, railS: false, railE: false }), { x: 0, y: 0 }, 0);
    expect(none.railLen).toBe(0);
    const w = steg({ railR: false, railS: false, railE: false });
    const full = walkLayout(w, { x: 0, y: 0 }, 0).railLen;
    w.stairs = [{ ...newStair(w, 'L', 's1'), railL: false, railR: false }];
    expect(walkLayout(w, { x: 0, y: 0 }, 0).railLen).toBeCloseTo(full - 800, 0);
  });
  it('Warnung, wenn der Steg in einer Maschine liegt', () => {
    const l = walkLayout(steg({ height: 1000 }), { x: 0, y: 0 }, 0, [{ min: [-500, 2000, 0], max: [500, 3000, 1500], name: 'ZD1' }]);
    expect(l.warnings.join()).toMatch(/ZD1/);
    expect(walkLayout(steg({ height: 3000 }), { x: 0, y: 0 }, 0, [{ min: [-500, 2000, 0], max: [500, 3000, 1500] }]).warnings).toEqual([]);
  });
  it('Kurzzeichen LS1, LS2 – eigene überspringen', () => {
    expect([...walkTags([steg({ id: 'a' }), steg({ id: 'b', tag: 'LS1' }), steg({ id: 'c' })]).values()]).toEqual(['LS2', 'LS1', 'LS3']);
  });
  it('Katalog-Teile am Namen oder an der Laufweg-Art', () => {
    expect(laufArtOf({ name: 'Laufsteg Gitterrost je m' })).toBe('steg');
    expect(laufArtOf({ name: 'Geländer je m' })).toBe('gelaender');
    expect(laufArtOf({ name: 'Irgendwas', laufArt: 'stufe' })).toBe('stufe');
    expect(laufArtOf({ name: 'Laufsteg', laufArt: 'none' })).toBeNull();
  });
});
