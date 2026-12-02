import { describe, expect, it } from 'vitest';
import { cleanConveyor, itemConveyor, loopAncestors, loopPath, loops, loopTargets, loopUids, readSpeed } from './loop';
import { placeGroupItems } from './machine-groups';
import { simLine, type FlowItem } from './simulation/flow';

// Linie: zu → arIn → hm → arOut → weiter; Rückweg: arOut → q1 → band → q2 (schließt bei arIn)
const line = [
  { uid: 'zu', parent: null },
  { uid: 'arIn', parent: 'zu' },
  { uid: 'hm', parent: 'arIn' },
  { uid: 'arOut', parent: 'hm' },
  { uid: 'weiter', parent: 'arOut' },
  { uid: 'q1', parent: 'arOut' },
  { uid: 'band', parent: 'q1' },
  { uid: 'q2', parent: 'band', loopTo: 'arIn' },
];

describe('Rundlauf – Kreis', () => {
  it('Rückweg geht vom Schließer bis zum Abzweig', () => {
    expect(loopPath(line, 'q2')).toEqual({ branch: 'arOut', members: ['q1', 'band', 'q2'] });
  });
  it('findet den geschlossenen Kreis', () => {
    expect(loops(line)).toEqual([{ closer: 'q2', target: 'arIn', branch: 'arOut', members: ['q1', 'band', 'q2'] }]);
    expect([...loopUids(line)].sort()).toEqual(['band', 'q1', 'q2']);
  });
  it('ignoriert ungültige Ziele: gelöscht, sich selbst, auf dem eigenen Rückweg', () => {
    expect(loops(line.map((x) => (x.uid === 'q2' ? { ...x, loopTo: 'weg' } : x)))).toEqual([]);
    expect(loops(line.map((x) => (x.uid === 'q2' ? { ...x, loopTo: 'q2' } : x)))).toEqual([]);
    expect(loops(line.map((x) => (x.uid === 'q2' ? { ...x, loopTo: 'q1' } : x)))).toEqual([]);
  });
  it('ohne Abzweig gibt es keinen Kreis (gerade Linie)', () => {
    const straight = [{ uid: 'a', parent: null }, { uid: 'b', parent: 'a' }, { uid: 'c', parent: 'b', loopTo: 'a' }];
    expect(loops(straight)).toEqual([]);
    expect(loopTargets(straight, 'c')).toEqual([]);
  });
  it('Ziele: alles außer dem eigenen Rückweg – frei wählbar', () => {
    expect(loopTargets(line, 'q2')).toEqual(['zu', 'arIn', 'hm', 'arOut', 'weiter']);
  });
  it('gerader Stammweg läuft am Rückweg vorbei', () => {
    const fi = (uid: string, y: number, x = 0): FlowItem => ({ uid, parent: null, ports: [], place: { x, y, z: 0, rot: 0 }, length: 1000 });
    const items = [fi('arIn', 0), fi('hm', 1000), fi('arOut', 2000), fi('q1', 2500, -2000), fi('band', 1500, -3000), fi('q2', 500, -2000)];
    expect(simLine(items, [], loopUids(line)).map((s) => s.uid)).toEqual(['arIn', 'hm', 'arOut']);
  });
  it('Maschinengruppe: Schleife zeigt auf die neue Kopie, Ziel außerhalb fällt weg', () => {
    let n = 0;
    const out = placeGroupItems({ items: [
      { uid: 'a', assetId: 'x', selections: {}, parent: null, place: { x: 0, y: 0, z: 0, rot: 0 } },
      { uid: 'b', assetId: 'x', selections: {}, parent: 'a', loopTo: 'a' },
      { uid: 'c', assetId: 'x', selections: {}, parent: 'b', loopTo: 'fremd' },
    ] }, { x: 0, y: 0, z: 0, rot: 0 }, () => `n${++n}`);
    expect(out[1].loopTo).toBe('n1');
    expect(out[2].loopTo).toBeUndefined();
  });
});

describe('Rundlauf – Förderart und Tempo', () => {
  it('Tempo lesen', () => {
    expect(readSpeed('30')).toBe(30);
    expect(readSpeed('12,5')).toBe(12.5);
    expect(readSpeed('')).toBeUndefined();
    expect(readSpeed('-3')).toBeUndefined();
    expect(readSpeed('5000')).toBe(1000);
  });
  it('bereinigen: leer = nichts speichern', () => {
    expect(cleanConveyor({})).toBeUndefined();
    expect(cleanConveyor({ mode: 'quer' })).toEqual({ mode: 'quer' });
    expect(cleanConveyor({ mode: 'schräg' as never, speed: 20 })).toEqual({ speed: 20 });
  });
  it('Anlage vor Katalog, Feld für Feld', () => {
    expect(itemConveyor({ conveyor: { speed: 40 } }, { conveyor: { mode: 'quer', speed: 20 } })).toEqual({ mode: 'quer', speed: 40 });
    expect(itemConveyor({}, undefined)).toEqual({ mode: undefined, speed: undefined });
  });
});

describe('Rundlauf – Raus von Hand (0.359)', () => {
  // Basti 02.12.: Linie hinter dem Abzweig nicht angedockt → kein Abzweig erkennbar
  const noBranch = [
    { uid: 'arIn', parent: null },
    { uid: 'hm', parent: 'arIn' },
    { uid: 'arOut', parent: 'hm' },
    { uid: 'q1', parent: 'arOut' },
    { uid: 'band', parent: 'q1' },
    { uid: 'q2', parent: 'band', loopTo: 'arIn' },
  ];
  it('ohne Abzweig: kein Kreis, aber Vorgänger zur Wahl (nächster zuerst)', () => {
    expect(loops(noBranch)).toEqual([]);
    expect(loopAncestors(noBranch, 'q2')).toEqual(['band', 'q1', 'arOut', 'hm', 'arIn']);
  });
  it('mit gewähltem „raus bei“ gilt der Kreis', () => {
    const items = noBranch.map((x) => (x.uid === 'q2' ? { ...x, loopFrom: 'arOut' } : x));
    expect(loops(items)).toEqual([{ closer: 'q2', target: 'arIn', branch: 'arOut', members: ['q1', 'band', 'q2'] }]);
    expect(loopTargets(items, 'q2', 'arOut')).toEqual(['arIn', 'hm', 'arOut']);
  });
  it('„raus bei“, das kein Vorgänger ist, wird ignoriert', () => {
    const items = noBranch.map((x) => (x.uid === 'q2' ? { ...x, loopFrom: 'fremd' } : x));
    expect(loops(items)).toEqual([]);
  });
});
