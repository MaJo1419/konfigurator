import { describe, expect, it } from 'vitest';
import { cleanRoute, passKey, routePasses, routePath, routeStations, splitKey, type RouteGeo } from './route';

// Bastis Anlage: ar1 → ar2 → s1 → ar5 → ende; Rückweg ar5 → qm1 → ar6 → ar7 → qm4 (↺ ar1); an ar6 rechts raus zu gB1 → gB2
const plant = [
  { uid: 'ar1', parent: null },
  { uid: 'ar2', parent: 'ar1' },
  { uid: 's1', parent: 'ar2' },
  { uid: 'ar5', parent: 's1' },
  { uid: 'ende', parent: 'ar5' },
  { uid: 'qm1', parent: 'ar5' },
  { uid: 'ar6', parent: 'qm1' },
  { uid: 'ar7', parent: 'ar6' },
  { uid: 'qm4', parent: 'ar7', loopTo: 'ar1' },
  { uid: 'gB1', parent: 'ar6' },
  { uid: 'gB2', parent: 'gB1' },
];
const ids = (taps: string[]) => routePath(plant, taps).map((s) => `${s.uid}${s.pass}`);

describe('Fahrweg je Schnittbild', () => {
  it('gerade durch: Lücken füllen sich über die Verbindungen', () => {
    expect(ids(['ar1', 'ende'])).toEqual(['ar11', 'ar21', 's11', 'ar51', 'ende1']);
  });
  it('einmal im Kreis, dann in die Linie', () => {
    expect(ids(['ar1', 'ar1', 'ende'])).toEqual([
      'ar11', 'ar21', 's11', 'ar51', 'qm11', 'ar61', 'ar71', 'qm41',
      'ar12', 'ar22', 's12', 'ar52', 'ende2',
    ]);
    expect(routePasses(routePath(plant, ['ar1', 'ar1', 'ende']))).toBe(2);
  });
  it('zweimal im Kreis = drei Durchgänge', () => {
    expect(routePasses(routePath(plant, ['ar1', 'ar1', 'ar1', 'ende']))).toBe(3);
  });
  it('nach dem Kreis an ar6 rechts raus zur anderen Gruppe', () => {
    expect(ids(['ar1', 'ar1', 'gB2']).slice(8)).toEqual(['ar12', 'ar22', 's12', 'ar52', 'qm12', 'ar62', 'gB12', 'gB22']);
  });
  it('nach der letzten Schleife läuft der Stamm den Rest der Linie durch', () => {
    expect(ids(['ar1', 'ar1']).slice(8)).toEqual(['ar12', 'ar22', 's12', 'ar52', 'ende2']);
    expect(ids(['ar1'])).toEqual(['ar11', 'ar21', 's11', 'ar51', 'ende1']);
    expect(ids(['ar1', 'ar6']).slice(-2)).toEqual(['gB11', 'gB21']);
  });
  it('angetippte Punkte sind markiert', () => {
    const r = routePath(plant, ['ar1', 'ar6']);
    expect(r.filter((s) => s.tap).map((s) => s.uid)).toEqual(['ar1', 'ar6']);
  });
  it('rückwärts angedockt geht auch, ohne Verbindung springt der Weg', () => {
    const back = [{ uid: 'b', parent: null }, { uid: 'a', parent: 'b' }, { uid: 'los', parent: null }];
    expect(routePath(back, ['a', 'b']).map((s) => s.uid)).toEqual(['a', 'b']);
    expect(routePath(back, ['a', 'los']).at(-1)).toEqual({ uid: 'los', pass: 1, tap: true, jump: true });
  });
  it('gelöschte Elemente fallen weg, doppelt ohne Kreis zählt nicht', () => {
    expect(ids(['weg', 'ar1', 'ende', 'ende'])).toEqual(['ar11', 'ar21', 's11', 'ar51', 'ende1']);
  });
  it('bereinigen', () => {
    expect(cleanRoute([])).toBeUndefined();
    expect(cleanRoute(['a', 3, '', 'b'])).toEqual(['a', 'b']);
    expect(cleanRoute('x')).toBeUndefined();
  });
});

describe('Fahrweg als Stammweg (Animation)', () => {
  // Querförderer: Förderrichtung (Y) zeigt in Welt +X → Drehung -90°
  const g = (x: number, y: number, hx: number, hy: number, quer = false, ye?: [number, number]): RouteGeo =>
    ({ c: [x, y, 0], hx, hy, rot: quer ? -90 : 0, ye: [ye?.[0] ?? x, ye?.[1] ?? y - hy, 0], quer });
  const geo = new Map<string, RouteGeo>([
    ['a', g(0, 2000, 600, 2000)], ['b', g(0, 6000, 600, 2000)],
    ['q1', g(-3000, 6000, 3000, 300, true)], ['q2', g(-3000, 7000, 3000, 300, true)],
    ['r', g(-6000, 4000, 600, 4000)],
    ['q3', g(-3000, 1500, 3000, 300, true)], ['q4', g(-3000, 2500, 3000, 300, true)],
  ]);
  const st = (uids: string[]) => routeStations(uids.map((uid, i) => ({ uid, pass: i >= 7 ? 2 : 1 })), geo);
  it('geht durch den Kreis mit Ecken an den Querförderern, Stamm bleibt parallel', () => {
    const r = st(['a', 'b', 'q1', 'q2', 'r', 'q3', 'q4', 'a', 'b']);
    const xy = (p: number[]) => `${Math.round(p[0])},${Math.round(p[1])}`;
    expect(r.map((s) => `${s.uid}:${xy(s.from)}>${xy(s.to)}`)).toEqual([
      'a:0,0>0,4000', 'b:0,4000>0,6500',
      'q1:0,6500>-3000,6500', 'q2:-3000,6500>-6000,6500',
      'r:-6000,6500>-6000,2000',
      'q3:-6000,2000>-3000,2000', 'q4:-3000,2000>0,2000',
      'a#2:0,2000>0,4000', 'b#2:0,4000>0,8000',
    ]);
    expect(r.every((s) => Math.round(s.axis[1]) === 1)).toBe(true);
  });
  it('Abzug-Stelle am Querförderer verschieben (Fläche ziehen)', () => {
    const m = new Map(geo);
    m.set('q1', { ...geo.get('q1')!, shift: 1000 });
    const r = routeStations(['a', 'b', 'q1', 'q2', 'r'].map((uid) => ({ uid, pass: 1 })), m);
    expect(r[1].to.map(Math.round)).toEqual([0, 5500, 0]);
    expect(r[2].xfer).toEqual({ uid: 'q1', c: [-3000, 6500, 0], dir: expect.any(Array), shift: 1000 });
    expect(r[3].xfer).toBeUndefined();
  });
  it('Querförderer egal wie gezeichnet (Förderrichtung X oder Y im Modell)', () => {
    const m = new Map([...geo].map(([k, v]) => [k, v.quer ? { ...v, rot: 0 } : v]));
    const a = st(['a', 'b', 'q1', 'q2', 'r', 'q3', 'q4', 'a', 'b']).map((x) => [x.from.map(Math.round), x.to.map(Math.round)]);
    const b = routeStations(['a', 'b', 'q1', 'q2', 'r', 'q3', 'q4', 'a', 'b'].map((uid, i) => ({ uid, pass: i >= 7 ? 2 : 1 })), m).map((x) => [x.from.map(Math.round), x.to.map(Math.round)]);
    expect(b).toEqual(a);
  });
  it('Schlüssel je Durchgang', () => {
    expect(passKey('ps', 1)).toBe('ps');
    expect(splitKey(passKey('ps', 2))).toEqual({ uid: 'ps', pass: 2 });
    expect(splitKey('ps')).toEqual({ uid: 'ps', pass: 1 });
  });
  it('echte Ecke: Längsförderer quer → Stamm dreht mit', () => {
    const m = new Map<string, RouteGeo>([['a', g(0, 2000, 600, 2000)], ['e', { c: [2000, 4600, 0], hx: 2000, hy: 600, rot: -90, ye: [0, 4600, 0] }]]);
    const r = routeStations([{ uid: 'a', pass: 1 }, { uid: 'e', pass: 1 }], m);
    expect(r[1].axis.map(Math.round)).toEqual([1, 0, 0]);
    expect(r[0].to.map(Math.round)).toEqual([0, 4600, 0]);
  });
});

describe('Fahrweg: Maschine mit einseitigem Aufbau', () => {
  it('Stamm läuft durch YE, nicht durch die Box-Mitte', () => {
    const m = new Map<string, RouteGeo>([
      ['a', { c: [0, 2000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 0, 0] }],
      ['m', { c: [800, 5000, 0], hx: 1500, hy: 1000, rot: 0, ye: [0, 4000, 0] }],
      ['b', { c: [0, 8000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 6000, 0] }],
    ]);
    const r = routeStations(['a', 'm', 'b'].map((uid) => ({ uid, pass: 1 })), m);
    expect(r.every((x) => Math.round(x.from[0]) === 0 && Math.round(x.to[0]) === 0)).toBe(true);
  });
});

describe('Fahrweg: zwei Querförderer hintereinander (Modell fördert in Y)', () => {
  it('Stamm fährt gerade quer, ohne Zacken', () => {
    const m = new Map<string, RouteGeo>([
      ['a', { c: [0, 4000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 2000, 0] }],
      ['q1', { c: [-1500, 6000, 0], hx: 1500, hy: 400, rot: 90, ye: [0, 6000, 0], quer: true }],
      ['q2', { c: [-4500, 6000, 0], hx: 1500, hy: 400, rot: 90, ye: [-3000, 6000, 0], quer: true }],
      ['r', { c: [-6600, 3000, 0], hx: 600, hy: 3000, rot: 180, ye: [-6600, 6000, 0] }],
    ]);
    const r = routeStations(['a', 'q1', 'q2', 'r'].map((uid) => ({ uid, pass: 1 })), m);
    const q = r.filter((x) => x.uid.startsWith('q'));
    expect(q.flatMap((x) => [x.from[1], x.to[1]]).map(Math.round)).toEqual([6000, 6000, 6000, 6000]);
    expect(Math.round(r[0].to[1])).toBe(6000);
    expect(r.every((x) => Math.round(x.axis[1]) === 1)).toBe(true);
  });
});

describe('Fahrweg: Höhe (0.366)', () => {
  it('Stamm liegt auf jedem Förderer, Maschine dazwischen nimmt die Nachbarn, Übergänge ohne Sprung', () => {
    const m = new Map<string, RouteGeo>([
      ['a', { c: [0, 2000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 0, 0], z: 900 }],
      ['m', { c: [0, 5000, 0], hx: 600, hy: 1000, rot: 0, ye: [0, 4000, 0], z: 800, zSoft: true }],
      ['b', { c: [0, 8000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 6000, 0], z: 500 }],
    ]);
    const r = routeStations(['a', 'm', 'b'].map((uid) => ({ uid, pass: 1 })), m);
    expect(r.map((s) => [s.from[2], s.to[2]])).toEqual([[900, 800], [800, 600], [600, 500]]);
    for (let i = 1; i < r.length; i++) expect(r[i].from[2]).toBe(r[i - 1].to[2]);
  });
  it('Höhen-Fläche je Förderer, nicht an Maschinen; von Hand versetzt macht die Maschine fest', () => {
    const m = new Map<string, RouteGeo>([
      ['a', { c: [0, 2000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 0, 0], z: 900 }],
      ['m', { c: [0, 5000, 0], hx: 600, hy: 1000, rot: 0, ye: [0, 4000, 0], z: 800, zSoft: true }],
      ['b', { c: [0, 8000, 0], hx: 600, hy: 2000, rot: 0, ye: [0, 6000, 0], z: 700, zShift: 200 }],
    ]);
    const r = routeStations(['a', 'm', 'b'].map((uid) => ({ uid, pass: 1 })), m);
    expect(r.map((s) => s.lvl?.uid)).toEqual(['a', undefined, 'b']);
    expect(r[2].lvl).toMatchObject({ shift: 200, c: [0, 8000, 700] });
    expect(r[1].from[2]).toBe(850);
  });
});
