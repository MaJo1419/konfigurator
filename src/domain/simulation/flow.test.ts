import { describe, expect, it } from 'vitest';
import type { Port } from '../ports';
import { straightLine, buildPath, cleanSim, lineByOrder, logPeriod, logsAt, mainLine, pointAt, simLine, simDefaults, type FlowItem } from './flow';

const ye: Port = { name: 'YE', source: 'ins', pos: [0, 0, 0], dir: [0, -1, 0] };
const front = (len: number): Port => ({ name: 'Vorne', source: 'auto', pos: [0, len, 0], dir: [0, 1, 0] });
const left = (len: number): Port => ({ name: 'Links', source: 'auto', pos: [-500, len / 2, 0], dir: [-1, 0, 0] });
const item = (uid: string, parent: string | null, y: number, len = 2000, parentPort?: string, x = 0): FlowItem => ({
  uid, parent, parentPort, ports: [ye, front(len), left(len)], place: { x, y, z: 0, rot: 0 }, length: len,
});

describe('Stammweg', () => {
  it('folgt der Kette vom Einlauf zum Anschlusspunkt des Nachfolgers', () => {
    const st = mainLine([item('a', null, 0), item('b', 'a', 2000, 3000, 'Vorne')]);
    expect(st).toEqual([
      { uid: 'a', from: [0, 0, 0], to: [0, 2000, 0] },
      { uid: 'b', from: [0, 2000, 0], to: [0, 5000, 0] },
    ]);
    const p = buildPath(st);
    expect(p.length).toBe(5000);
    expect(p.stations).toEqual([{ uid: 'a', s0: 0, s1: 2000 }, { uid: 'b', s0: 2000, s1: 5000 }]);
  });
  it('Stamm läuft mittig auf der Maschine (cx), auch gedreht', () => {
    const st = mainLine([{ ...item('a', null, 0), cx: 300 }, { ...item('b', 'a', 2000, 3000, 'Vorne'), place: { x: 0, y: 2000, z: 0, rot: 90 }, cx: 100 }]);
    expect(st[0]).toEqual({ uid: 'a', from: [300, 0, 0], to: [300, 2000, 0] });
    expect(Math.abs(st[1].from[0])).toBe(0);
    expect(st[1].from[1]).toBe(2100);
  });
  it('0.342: Höhenausgleich je Maschine (cz)', () => {
    const st = mainLine([item('a', null, 0), { ...item('b', 'a', 2000, 3000, 'Vorne'), cz: -120, ownZ: true }]);
    expect(st[0].from[2]).toBe(0);
    expect(st[1].from[2]).toBe(-120);
    expect(st[1].to[2]).toBe(-120);
  });
  it('0.344: erstes Element gibt die Lage vor, gerade durch bis nach hinten', () => {
    const st = mainLine([{ ...item('a', null, 0), cx: 50 }, { ...item('b', 'a', 2000, 3000, 'Vorne'), cx: 400 }, { ...item('c', 'b', 5000, 1000, 'Vorne'), cx: -200, cz: 80 }]);
    expect(st.map((s) => [s.from[0], s.to[0], s.from[2]])).toEqual([[50, 50, 0], [50, 50, 0], [50, 50, 0]]);
    expect(st[2].to[1]).toBe(6000);
  });
  it('0.344: eigene Stammlage im Admin gibt die Lage neu vor', () => {
    const st = mainLine([{ ...item('a', null, 0), cx: 50 }, { ...item('b', 'a', 2000, 3000, 'Vorne'), cx: 0, ownX: true }, item('c', 'b', 5000, 1000, 'Vorne')]);
    expect(st.map((s) => s.from[0])).toEqual([50, 0, 0]);
  });
  it('0.349: verschobener Punkt „Vorne“ (unsymmetrische Maschine) – Stamm läuft trotzdem gerade', () => {
    const shifted: Port = { name: 'Vorne', source: 'auto', pos: [695, 2000, 0], dir: [0, 1, 0] };
    const a = { ...item('a', null, 0), ports: [ye, shifted] };
    const st = mainLine([a, { ...item('b', 'a', 2000, 3000, 'Vorne'), place: { x: 695, y: 2000, z: 0, rot: 0 } }]);
    expect(st.map((s) => [s.from[0], s.to[0]])).toEqual([[0, 0], [0, 0]]);
    expect(st[1].to[1]).toBe(5000);
  });
  it('bei Abzweig geht es geradeaus weiter', () => {
    const st = mainLine([item('a', null, 0), item('s', 'a', 1000, 2000, 'Links', -2500), item('b', 'a', 2000, 2000, 'Vorne')]);
    expect(st.map((s) => s.uid)).toEqual(['a', 'b']);
  });
  it('0.347: Abzweig endet sofort – Linie geht über den anderen Nachfolger weiter', () => {
    const st = mainLine([item('a', null, 0), item('s', 'a', 2000, 500, 'Vorne'), item('b', 'a', 1000, 2000, 'Links', -2500), item('c', 'b', 3000, 2000, 'Vorne', -2500)]);
    expect(st.map((s) => s.uid)).toEqual(['a', 'b', 'c']);
  });
  it('0.347: Anfang = Element mit der längsten Kette, fehlender Vorgänger zählt als Anfang', () => {
    const st = mainLine([item('x', null, 50000), item('a', 'weg', 0), item('b', 'a', 2000, 2000, 'Vorne'), item('c', 'b', 4000, 2000, 'Vorne')]);
    expect(st.map((s) => s.uid)).toEqual(['a', 'b', 'c']);
  });
  it('0.347: lose Maschine direkt am Ende wird angehängt', () => {
    const st = mainLine([item('a', null, 0), item('b', 'a', 2000, 2000, 'Vorne'), item('c', null, 4300, 2000), item('far', null, 20000)]);
    expect(st.map((s) => s.uid)).toEqual(['a', 'b', 'c']);
  });
  it('0.348: Stammweg nach Positionsnummer – egal wie verbunden', () => {
    const items = [item('a', null, 0), item('b', 'a', 2000, 2000, 'Vorne'), item('d', null, 4000), item('c', 'a', 1000, 2000, 'Links', -2500)];
    expect(mainLine(items).map((s) => s.uid)).toEqual(['a', 'b', 'd']);
    expect(lineByOrder(items, ['a', 'b', 'c', 'd']).map((s) => s.uid)).toEqual(['a', 'b', 'c', 'd']);
    expect(simLine(items, { byPos: true }, ['a', 'b', 'c', 'd']).map((s) => s.uid)).toEqual(['a', 'c', 'b', 'd']); // 0.354: alle Maschinen, nach Lage in Förderrichtung
    expect(cleanSim({ byPos: true }).byPos).toBe(true);
    expect(cleanSim({}).byPos).toBeUndefined();
  });
  it('0.354: ein gerader Stammweg durch alle Maschinen – Nummern, Andocken, Anschlusspunkte und Seitenlage egal', () => {
    const shifted: Port = { name: 'Vorne', source: 'auto', pos: [695, 2000, 0], dir: [0, 1, 0] };
    const items = [
      item('c', null, 5000),
      { ...item('a', null, 0), ports: [ye, shifted] },
      { ...item('b', 'zzz', 2000), place: { x: 300, y: 2000, z: 120, rot: 0 } },
      item('weit', null, 4000, 2000, undefined, 10000),
    ];
    const st = straightLine(items, ['c', 'weit', 'b', 'a']);
    expect(st.map((s) => s.uid)).toEqual(['a', 'b', 'weit', 'c']);
    expect(st.every((s) => s.from[0] === 0 && s.to[0] === 0 && s.from[2] === 0 && s.to[2] === 0)).toBe(true);
    expect(st.map((s) => [s.from[1], s.to[1]])).toEqual([[0, 2000], [2000, 4000], [4000, 5000], [5000, 7000]]);
    expect(simLine(items, {}, []).length).toBe(4);
  });
  it('0.354: gleiche Lage in Förderrichtung → Positionsnummer entscheidet', () => {
    const st = straightLine([item('x', null, 0), item('y', null, 0, 2000, undefined, 500)], ['y', 'x']);
    expect(st.map((s) => s.uid)).toEqual(['y', 'x']);
  });
  it('Punkt und Richtung auf dem Weg', () => {
    const p = buildPath([{ uid: 'a', from: [0, 0, 0], to: [0, 1000, 0] }, { uid: 'b', from: [0, 1000, 0], to: [1000, 1000, 0] }]);
    expect(pointAt(p, 500)).toEqual({ pos: [0, 500, 0], dir: [0, 1, 0] });
    expect(pointAt(p, 1500)).toEqual({ pos: [500, 1000, 0], dir: [1, 0, 0] });
  });
});

describe('Stämme', () => {
  const s = { feed: 60, length: 4000, diaButt: 400, diaTop: 300, gap: 1000 };
  it('Takt = (Länge + Lücke) / Vorschub', () => {
    expect(logPeriod(s)).toBe(5); // 5 m bei 1 m/s
  });
  it('neue Stämme kommen im Takt, alte verlassen den Weg', () => {
    expect(logsAt(s, 10000, 0)).toEqual([]);
    expect(logsAt(s, 10000, 2)).toEqual([{ n: 0, head: 2000 }]);
    expect(logsAt(s, 10000, 7)).toEqual([{ n: 0, head: 7000 }, { n: 1, head: 2000 }]);
    // Stamm 0 ist bei t = 14 s ganz durch (Spitze 14 m, Ende 10 m)
    expect(logsAt(s, 10000, 14.5).map((l) => l.n)).toEqual([1, 2]);
  });
  it('Standardwerte aus den Verkaufs-Infos, kaputte Werte bereinigt', () => {
    expect(simDefaults({ speed: 120, diaMax: 600, woodMin: 200 })).toMatchObject({ feed: 120, diaButt: 600, diaTop: 200 });
    expect(cleanSim({ feed: -5, diaTop: 900, diaButt: 500, height: 750 })).toMatchObject({ feed: 1, diaButt: 500, diaTop: 500, height: 750 });
    expect(cleanSim(undefined).height).toBeUndefined();
    // 0.166: Flächen ausblenden bleibt gespeichert, fehlt = an
    expect(cleanSim({ planes: false }).planes).toBe(false);
    expect(cleanSim({}).planes).toBeUndefined();
  });
});

describe('Schnittbilder in den Einstellungen (0.176)', () => {
  it('altes einzelnes Schnittbild wird zum ersten Eintrag, gezeigt und mit Stamm', async () => {
    const { cleanSim } = await import('./flow');
    const s = cleanSim({ length: 5000, diaButt: 400, diaTop: 300, pattern: { w: 120, h: 120, nu: 1, nv: 1, lr: [], tb: [], kerf: 4 } });
    expect(s.pattern).toBeUndefined();
    expect(s.patterns?.length).toBe(1);
    expect(s.shown).toBe(s.patterns![0].id);
    expect(s.patterns![0]).toMatchObject({ length: 5000, diaButt: 400, diaTop: 300, on: true, share: 100 });
    expect(s.patterns![0].pattern.w).toBe(120);
    const many = cleanSim({ patterns: Array.from({ length: 10 }, (_, i) => ({ id: 'x', name: `N${i}` })) as never, shown: 'nix' });
    expect(many.patterns!.length).toBe(8);
    expect(new Set(many.patterns!.map((e) => e.id)).size).toBe(8);
    expect(many.shown).toBe(many.patterns![0].id);
  });
});
