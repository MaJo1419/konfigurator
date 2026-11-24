import { describe, expect, it } from 'vitest';
import type { Asset } from './catalog';
import { doorGeo, slideGeo, slideWidths, doorWidths, fenceRoleOf, fenceNameUnknown, missingFenceParts, zaunArtValue, fenceAssets, fenceBom, fenceLayout, fencePoints, fencePrice, fenceTags, insertTags, insertCorner, nearestField, rebaseFence, removeCorner, slotAt, snapNext, type Fence } from './fence';

const A = (id: string, name: string, price: number) => ({ id, name, price } as unknown as Asset);
const cat = [
  A('1', 'Zaunelement Standart', 100),
  A('2', 'Zaun Tür 1000 Anschlag links', 300),
  A('3', 'Zaun Tür 1000 Anschlag rechts', 310),
  A('4', 'Zaun Tür 1200 Anschlag links', 400),
  A('5', 'Zaun Tür 1200 Anschlag rechts', 410),
  A('6', 'Hydraulikelement Standart', 200),
  A('7', 'Rollentransporteur', 999),
  A('8', 'Zaun Portal', 700),
  A('9', 'Schiebetür links', 800),
  A('10', 'Schiebetür rechts', 810),
];

describe('Sicherheitszaun', () => {
  it('erkennt die Zaun-Assets am Namen (auch „Standart“)', () => {
    const fa = fenceAssets(cat);
    expect(fa.std?.id).toBe('1');
    expect(fa.hyd?.id).toBe('6');
    expect(fa.doors.get('1200|R')?.id).toBe('5');
    expect(fa.doors.size).toBe(4);
  });

  it('reiht Standardfelder auf, der Rest wird ein Passfeld am Ende', () => {
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 7300, y: 0 }] };
    const lay = fenceLayout(f);
    expect(lay.fields.map((x) => x.kind)).toEqual(['std', 'std', 'std', 'pass']);
    expect(lay.fields[3].width).toBeCloseTo(1300);
    expect(lay.posts.length).toBe(5); // 4 Elemente + Endpfosten
    expect(lay.endPost).toBe(true);
  });

  it('Passfeld am Anfang, wenn so eingestellt', () => {
    const lay = fenceLayout({ id: 'f', pts: [{ x: 0, y: 0 }, { x: 5000, y: 0 }], passStart: [0] });
    expect(lay.fields.map((x) => x.kind)).toEqual(['pass', 'std', 'std']);
    expect(lay.fields[0].b[0]).toBeCloseTo(1000);
  });

  it('zu kleiner Rest: zwei Passfelder teilen sich Standard + Rest', () => {
    const lay = fenceLayout({ id: 'f', pts: [{ x: 0, y: 0 }, { x: 6100, y: 0 }] });
    expect(lay.fields.map((x) => x.kind)).toEqual(['std', 'std', 'pass', 'pass']);
    expect(lay.fields[2].width).toBeCloseTo(1050);
  });

  it('geht genau auf: kein Passfeld; geschlossen: kein Endpfosten', () => {
    const lay = fenceLayout({ id: 'f', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 0, y: 2000 }], closed: true });
    expect(lay.fields.every((x) => x.kind === 'std')).toBe(true);
    expect(lay.fields.length).toBe(6);
    expect(lay.posts.length).toBe(6);
    expect(lay.endPost).toBe(false);
  });

  it('Tür ersetzt ein Feld, die anderen ordnen sich neu', () => {
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 8000, y: 0 }], inserts: [{ id: 't', seg: 0, slot: 1, kind: 'door', width: 1200, hinge: 'L', swing: 'in' }] };
    const lay = fenceLayout(f);
    expect(lay.fields.map((x) => x.kind)).toEqual(['std', 'door', 'std', 'std', 'pass']);
    expect(lay.fields[1].a[0]).toBe(2000);
    expect(lay.fields[4].width).toBeCloseTo(800);
    // Hydraulik 2000 an Stelle 0
    const h = fenceLayout({ ...f, inserts: [{ id: 'h', seg: 0, slot: 0, kind: 'hyd', width: 2000 }] });
    expect(h.fields.map((x) => x.kind)).toEqual(['hyd', 'std', 'std', 'std']);
  });

  it('Portal: Länge frei, Nachbarn rücken nach, Preis pauschal je Portal', () => {
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 8000, y: 0 }], inserts: [{ id: 'p', seg: 0, slot: 1, kind: 'portal', width: 2600 }] };
    const lay = fenceLayout(f);
    expect(lay.fields.map((x) => x.kind)).toEqual(['std', 'portal', 'std', 'pass']);
    expect(lay.fields[1].width).toBe(2600);
    expect(lay.fields[3].width).toBeCloseTo(1400);
    const fa = fenceAssets(cat);
    expect(fa.portal?.id).toBe('8');
    const bom = fenceBom(f, fa);
    expect(bom.find((l) => l.key === 'portal|2600')).toMatchObject({ name: 'Zaun Portal 2.600 mm', count: 1, each: 700 });
  });

  it('Schiebetür: Breite 1000/1200, schiebt von innen gesehen nach links/rechts, Preis je Richtung', () => {
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }, { x: 0, y: 4000 }], closed: true, inserts: [{ id: 's', seg: 0, slot: 0, kind: 'slide', width: 1200, hinge: 'L' }] };
    const fa = fenceAssets(cat);
    expect(fa.slides.get('R')?.id).toBe('10');
    expect(fa.doors.size).toBe(4);
    const lay = fenceLayout(f);
    const s = lay.fields[0];
    expect(s.kind).toBe('slide');
    const g = slideGeo(f, s);
    // innen = +Y, Flügel außen (−Y), von innen nach außen geschaut ist links = +X
    expect(g.closed[0][1]).toBeCloseTo(-70);
    expect(g.open[0][0]).toBeGreaterThan(g.closed[0][0]);
    expect(fenceBom(f, fa).find((l) => l.key === 'slide|1200|L')).toMatchObject({ name: 'Schiebetür links 1200', each: 800 });
  });

  it('Einsatz ohne Platz fällt weg (bleibt gespeichert)', () => {
    const lay = fenceLayout({ id: 'f', pts: [{ x: 0, y: 0 }, { x: 1500, y: 0 }], inserts: [{ id: 'x', seg: 0, slot: 0, kind: 'hyd', width: 2000 }] });
    expect(lay.dropped.length).toBe(1);
    expect(lay.fields.map((x) => x.kind)).toEqual(['pass']);
  });

  it('Stückliste und Preis: Passfeld kostet wie Standard', () => {
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 8000, y: 0 }], inserts: [{ id: 't', seg: 0, slot: 1, kind: 'door', width: 1200, hinge: 'R', swing: 'in' }] };
    const bom = fenceBom(f, fenceAssets(cat));
    expect(bom.map((l) => [l.name, l.count, l.each])).toEqual([
      ['Zaunelement Standart', 3, 100],
      ['Zaun Tür 1200 Anschlag rechts', 1, 410],
      ['Passfeld 800 mm (wie Zaunelement Standart)', 1, 100],
      ['Endpfosten 50 × 50 mit Grundplatte', 1, 0],
    ]);
    expect(fencePrice(bom)).toBe(810);
  });

  it('Tür: Anschlag und Aufgehseite', () => {
    // Zaun gegen den Uhrzeigersinn → innen = links der Laufrichtung (+Y an der unteren Kante)
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }, { x: 0, y: 4000 }], closed: true, inserts: [{ id: 't', seg: 0, slot: 0, kind: 'door', width: 1000, hinge: 'L', swing: 'in' }] };
    const door = fenceLayout(f).fields[0];
    const g = doorGeo(f, door);
    expect(g.side).toEqual([-0, 1]);
    // von innen (+Y) auf die Tür geschaut (Blick −Y): links ist +X
    expect(g.hinge).toEqual([1000, 0]);
    expect(g.openEnd[1]).toBeCloseTo(950);
    const out = doorGeo(f, { ...door, insert: { ...door.insert!, swing: 'out' } });
    expect(out.side[1]).toBeCloseTo(-1);
    expect(out.hinge).toEqual([0, 0]);
  });

  it('wandert mit, wenn das erste Element verschoben/gedreht wird', () => {
    const f: Fence = { id: 'f', pts: [{ x: 1000, y: 0 }], anchor: { uid: 'm', place: { x: 0, y: 0, z: 0, rot: 0 } } };
    const p = fencePoints(f, { x: 500, y: 0, z: 0, rot: 90 })[0];
    expect(p.x).toBeCloseTo(500);
    expect(p.y).toBeCloseTo(1000);
    const r = rebaseFence(f, { uid: 'm', place: { x: 500, y: 0, z: 0, rot: 90 } });
    expect(r.pts[0].y).toBeCloseTo(1000);
    expect(fencePoints(r, { x: 500, y: 0, z: 0, rot: 90 })).toEqual(r.pts);
    // Anker gelöscht: bleibt stehen
    expect(fencePoints(f, undefined)).toEqual(f.pts);
  });

  it('Eckpunkt einfügen/löschen hält Einsätze auf ihrer Strecke', () => {
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }], inserts: [{ id: 'h', seg: 1, slot: 0, kind: 'hyd', width: 2000 }] };
    const g = insertCorner(f, 0, { x: 2000, y: 0 });
    expect(g.pts.length).toBe(4);
    expect(g.inserts![0].seg).toBe(2);
    const h = removeCorner(g, 1);
    expect(h.pts).toEqual(f.pts);
    expect(h.inserts![0].seg).toBe(1);
  });

  it('Feld unter dem Zeiger und Stelle zum Einsetzen', () => {
    const lay = fenceLayout({ id: 'f', pts: [{ x: 0, y: 0 }, { x: 7300, y: 0 }] });
    const n = nearestField(lay, [4500, 300])!;
    expect(n.index).toBe(2);
    expect(Math.round(n.dist)).toBe(300);
    expect(slotAt(lay, 2)).toEqual({ seg: 0, slot: 2 });
    expect(slotAt(lay, 3)).toEqual({ seg: 0, slot: 3 });
  });

  it('Kurzzeichen SZ1, SZ2 – von Hand vergebene werden übersprungen', () => {
    const t = fenceTags([{ id: 'a', pts: [] }, { id: 'b', pts: [], tag: 'SZ1' }, { id: 'c', pts: [] }]);
    expect([...t.values()]).toEqual(['SZ2', 'SZ1', 'SZ3']);
  });

  it('Einrasten: Raster und 45°-Winkel', () => {
    expect(snapNext(null, [1234, 5678], 100)).toEqual([1200, 5700]);
    const p = snapNext([0, 0], [3010, 140], 100);
    expect(p[0]).toBeCloseTo(3000);
    expect(p[1]).toBeCloseTo(0);
  });
});

describe('weitere Maße aus dem Katalog (0.283)', () => {
  it('Tür 900 und Schiebetür 1500 erscheinen als eigene Breiten', () => {
    const fa = fenceAssets([...cat, A('11', 'Zaun Tür 900 Anschlag links', 280), A('12', 'Schiebetür 1500 rechts', 900)]);
    expect(doorWidths(fa)).toEqual([900, 1000, 1200]);
    expect(slideWidths(fa)).toEqual([1000, 1200, 1500]);
    expect(fa.slides.get('1500|R')?.id).toBe('12');
    const f: Fence = { id: 'f', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }], inserts: [{ id: 's', seg: 0, slot: 0, kind: 'slide', width: 1500, hinge: 'R' }] };
    expect(fenceBom(f, fa)[0]).toMatchObject({ name: 'Schiebetür 1500 rechts', each: 900 });
  });
});

describe('Sägeboden (0.282)', () => {
  it('Zaun steht auf „Höhe Sägeboden“ (= Höhe erstes Element), sonst 0', async () => {
    const { sawFloorZ } = await import('./catalog');
    expect(sawFloorZ({ z: 4000 })).toBe(4000);
    expect(sawFloorZ({})).toBe(0);
    expect(sawFloorZ(undefined)).toBe(0);
  });
});

describe('Zaun-Art je Asset (0.284)', () => {
  it('gewählt geht vor dem Namen, Breite aus dem Namen, „–“ = kein Zaunteil', () => {
    expect(fenceRoleOf({ name: 'Zaun Tür 1000 Anschlag links' })).toMatchObject({ kind: 'door', width: 1000, hinge: 'L', auto: true });
    expect(fenceRoleOf({ name: 'Tor 1500', zaunArt: 'door|R' })).toEqual({ kind: 'door', width: 1500, hinge: 'R' });
    expect(fenceRoleOf({ name: 'Zaunelement Standart', zaunArt: 'none' })).toBeNull();
    expect(fenceNameUnknown({ name: 'Tor groß', zaunArt: 'door|L' })).toBe(true);
    expect(zaunArtValue({ name: 'Schiebetür rechts' })).toBe('slide|R');
    expect(zaunArtValue({ name: 'Rollentransporteur' })).toBe('');
    const fa = fenceAssets([...cat, { ...A('x', 'Tor 1500', 5), zaunArt: 'door|R' } as Asset]);
    expect(fa.doors.get('1500|R')?.id).toBe('x');
  });
  it('Standardteile: nur fehlende anlegen', () => {
    expect(missingFenceParts([]).length).toBe(9);
    expect(missingFenceParts(cat.filter((a) => !/schiebe/i.test(a.name))).map((p) => p.name)).toEqual(['Schiebetür links', 'Schiebetür rechts']);
    expect(missingFenceParts(cat)).toEqual([]);
  });
});

describe('Schiebetür innen/außen + Kurzzeichen je Teil (0.285)', () => {
  const sq = (inserts: Fence['inserts']): Fence => ({ id: 'f', pts: [{ x: 0, y: 0 }, { x: 8000, y: 0 }, { x: 8000, y: 4000 }, { x: 0, y: 4000 }], closed: true, inserts });
  it('Flügel innen läuft auf der Innenseite', () => {
    const f = sq([{ id: 's', seg: 0, slot: 0, kind: 'slide', width: 1200, hinge: 'L', swing: 'in' }]);
    const g = slideGeo(f, fenceLayout(f).fields[0]);
    expect(g.closed[0][1]).toBeCloseTo(70);
  });
  it('SHy1, SHy2 … durchnummeriert aus dem Katalog-Kurzzeichen; leer oder SZ = kein Kurzzeichen (0.286)', () => {
    const fa = fenceAssets(cat.map((a) => (a.id === '6' ? { ...a, kurz: 'SHy' } : a.id === '8' ? { ...a, kurz: 'Po' } : a.id === '2' ? { ...a, kurz: 'SZ' } : a) as Asset));
    const f = sq([
      { id: 'h1', seg: 0, slot: 0, kind: 'hyd', width: 2000 },
      { id: 'd1', seg: 0, slot: 2, kind: 'door', width: 1000, hinge: 'L' },
      { id: 'h2', seg: 1, slot: 0, kind: 'hyd', width: 2000 },
      { id: 'p1', seg: 2, slot: 0, kind: 'portal', width: 1500 },
    ]);
    const t = insertTags([f], fa);
    expect(t.get('h1')).toBe('SHy1');
    expect(t.get('h2')).toBe('SHy2');
    expect(t.has('d1')).toBe(false);
    expect(t.get('p1')).toBe('Po1');
    expect(fenceBom(f, fa, t).find((l) => l.key === 'hyd')?.tags).toEqual(['SHy1', 'SHy2']);
  });
});

describe('Zaun im Angebot als eine Position (0.286)', () => {
  it('alle Zäune zusammen, ganz am Schluss, ohne Pos.-Nr., gleiche Teile zusammengezählt', async () => {
    const { withFences } = await import('./fence-offer');
    const fa = fenceAssets(cat.map((a) => (a.id === '6' ? { ...a, kurz: 'SHy' } : a) as Asset));
    const f1: Fence = { id: 'a', pts: [{ x: 0, y: 0 }, { x: 4000, y: 0 }], inserts: [{ id: 'h1', seg: 0, slot: 0, kind: 'hyd', width: 2000 }] };
    const f2: Fence = { id: 'b', pts: [{ x: 0, y: 5000 }, { x: 4000, y: 5000 }], inserts: [{ id: 'h2', seg: 0, slot: 0, kind: 'hyd', width: 2000 }] };
    const offer = { positions: [{ uid: 'm', pos: '010', total: 1000 }], total: 1000 } as unknown as Parameters<typeof withFences>[0];
    const one = withFences(offer, [f1, f2], fa, true);
    expect(one.positions.length).toBe(2);
    const z = one.positions[1];
    expect(z.pos).toBe('');
    expect(z.asset.name).toBe('Schutzzaun komplett');
    expect(z.accessories.map((a) => a.text.replace(/\s/g, ' '))).toEqual(['2× Zaunelemente (inkl. Passfelder) à 100,00 € = 200,00 €', '2× Hydraulikschaltwände à 200,00 € = 400,00 €']);
    expect(z.total).toBe(2 * 200 + 2 * 100);
    expect(one.total).toBe(1000 + z.total);
    expect(withFences(offer, [f1, f2], fa).positions.map((p) => p.pos)).toEqual(['010', '020', '030']);
  });
});

describe('Zaun in der Stückliste der Zeichnung (0.286)', () => {
  it('nur Zählzeilen, leere fallen weg', async () => {
    const { fenceDrawingCounts } = await import('./fence-offer');
    const fa = fenceAssets(cat);
    const f: Fence = { id: 'a', pts: [{ x: 0, y: 0 }, { x: 9000, y: 0 }], inserts: [
      { id: 'd', seg: 0, slot: 0, kind: 'door', width: 1000, hinge: 'L' },
      { id: 'd2', seg: 0, slot: 2, kind: 'door', width: 1200, hinge: 'R' },
    ] };
    const c = fenceDrawingCounts([f], fa);
    expect(c.map((x) => x.name)).toEqual(['Zaun-Türen', 'Zaunelemente']);
    expect(c[0].count).toBe(2);
  });
});

describe('Zaun-Sammelposition aufgeschlüsselt (0.289)', () => {
  it('Türen je Preis eine Zeile, egal welches Maß', async () => {
    const { fenceOfferSummary } = await import('./fence-offer');
    const fa = fenceAssets(cat);
    const f: Fence = { id: 'a', pts: [{ x: 0, y: 0 }, { x: 12000, y: 0 }], inserts: [
      { id: 'd1', seg: 0, slot: 0, kind: 'door', width: 1000, hinge: 'L' },
      { id: 'd2', seg: 0, slot: 2, kind: 'door', width: 1200, hinge: 'L' },
      { id: 'd3', seg: 0, slot: 4, kind: 'door', width: 1200, hinge: 'L' },
    ] };
    const s = fenceOfferSummary([f], fa).filter((x) => x.name === 'Türen');
    expect(s).toEqual([{ name: 'Türen', count: 1, each: 300 }, { name: 'Türen', count: 2, each: 400 }]);
  });
});
