import { describe, expect, it } from 'vitest';
import { autoPorts, autoSide, cleanAutoOffsets, cleanPortDef, handPorts, insertPort, isDockFrame, mergeHandPorts, movedPort, nearestDir, portLabel, type PortDef, type V3 } from './ports';

describe('Anschlusspunkte', () => {
  it('automatisch: Mitte jeder Seite, seitlich auf dem Boden', () => {
    const p = autoPorts([-500, -3000, 0], [500, 0, 1000]);
    const by = Object.fromEntries(p.map((x) => [x.name, x]));
    expect(by.Vorne.pos).toEqual([0, 0, 0]);
    expect(by.Vorne.dir).toEqual([0, 1, 0]);
    expect(by.Hinten.pos).toEqual([0, -3000, 0]);
    expect(by.Rechts.pos).toEqual([500, -1500, 0]);
    expect(by.Links.dir).toEqual([-1, 0, 0]);
    expect(by.Oben.pos).toEqual([0, -1500, 1000]);
    expect(p).toHaveLength(6);
  });
  it('erkennt DOCK-Koordinatensysteme', () => {
    expect(isDockFrame('DOCK_VORNE_1')).toBe(true);
    expect(isDockFrame('dock_links')).toBe(true);
    expect(isDockFrame('Basis')).toBe(false);
  });
  it('nächste Richtung', () => {
    expect(nearestDir([0.1, -0.9, 0.2])).toBe('hinten');
    expect(nearestDir([0, 0, 1])).toBe('oben');
  });
  it('von Hand gesetzte Punkte', () => {
    const d = cleanPortDef({ name: ' ', pos: [1.26, Number.NaN, 3], dir: 'quatsch' }, 1);
    expect(d).toEqual({ name: 'Punkt 2', pos: [1.3, 0, 3], dir: 'vorne' });
    expect(handPorts([{ name: 'A', pos: [1, 2, 3], dir: 'links' }])[0].dir).toEqual([-1, 0, 0]);
  });
});

describe('Info am Anschlusspunkt (0.045)', () => {
  it('wird bereinigt und mitgegeben, leer entfällt', () => {
    const p = cleanPortDef({ name: 'VZO', pos: [0, 0, 0], dir: 'links', info: '  baut   nach links ' }, 0);
    expect(p.info).toBe('baut nach links');
    expect(handPorts([p])[0].info).toBe('baut nach links');
    expect(cleanPortDef({ name: 'VZO', pos: [0, 0, 0], dir: 'links', info: '  ' }, 0)).not.toHaveProperty('info');
  });
  it('Beschriftung mit Info', () => {
    expect(portLabel({ name: 'VZO', info: 'unten' })).toBe('VZO (unten)');
    expect(portLabel({ name: 'VZO' })).toBe('VZO');
  });
});

describe('Eigene PA: YE am Nullpunkt (0.112)', () => {
  it('YE sitzt am Nullpunkt, seitliche Punkte auf seiner Höhe', () => {
    const ye = insertPort([-320, -50, -50], [320, 3050, 50], undefined, undefined, [0, 0, 0]);
    expect(ye.pos).toEqual([0, 0, 0]);
    const p = autoPorts([-320, -50, -50], [320, 3050, 50], 0);
    expect(p.find((x) => x.name === 'Vorne')!.pos).toEqual([0, 3050, 0]);
    expect(p.find((x) => x.name === 'Unten')!.pos[2]).toBe(-50);
    // ohne Angabe wie bisher
    expect(insertPort([-320, -50, -50], [320, 3050, 50]).pos).toEqual([0, -50, -50]);
  });
});

describe('mergeHandPorts (0.238)', () => {
  const p = (name: string, x: number, extra: Partial<PortDef> = {}): PortDef => ({ name, pos: [x, 0, 0], dir: 'vorne', ...extra });
  it('ersetzt gleichnamige, behält andere, hängt neue an', () => {
    const r = mergeHandPorts([p('VZO', 1), p('Abzweig', 2)], [p('vzo', 10), p('Neu', 20)]);
    expect(r.map((x) => [x.name, x.pos[0]])).toEqual([['vzo', 10], ['Abzweig', 2], ['Neu', 20]]);
  });
  it('mehrere gleichnamige der Reihe nach', () => {
    const r = mergeHandPorts([p('VZO', 1), p('VZO', 2)], [p('VZO', 10), p('VZO', 20), p('VZO', 30)]);
    expect(r.map((x) => x.pos[0])).toEqual([10, 20, 30]);
  });
  it('Formeln nur, wenn das Ziel eine eigene PA ist', () => {
    const f: [string, string, string] = ['Länge', '', ''];
    expect(mergeHandPorts([], [p('A', 5, { f })], false)[0].f).toBeUndefined();
    expect(mergeHandPorts([], [p('A', 5, { f })], true)[0].f).toEqual(f);
  });
  it('ohne Punkte am Ziel', () => {
    expect(mergeHandPorts(undefined, [p('A', 1, { info: 'unten', where: ['links'] })])).toEqual([p('A', 1, { info: 'unten', where: ['links'] })]);
  });
});

describe('0.254 Punkte im 3D verschieben', () => {
  const min: V3 = [-750, -750, 0], max: V3 = [750, 750, 1600];
  it('automatische Punkte: Verschiebung je Seite ab der Seitenmitte', () => {
    const p = autoPorts(min, max, undefined, { vorne: [750, 0, 0] });
    expect(p.find((x) => x.name === 'Vorne')!.pos).toEqual([750, 750, 0]);
    expect(p.find((x) => x.name === 'Rechts')!.pos).toEqual([750, 0, 0]);
  });
  it('Verschiebung passt bei anderer Baulänge (bleibt an der Seite)', () => {
    const p = autoPorts([-750, -1500, 0], [750, 1500, 1600], undefined, { vorne: [750, 0, 0] });
    expect(p.find((x) => x.name === 'Vorne')!.pos).toEqual([750, 1500, 0]);
  });
  it('YE automatisch → Verschiebung, YE von Hand → neue Lage', () => {
    expect(movedPort({ source: 'ins', name: 'YE' }, [0, -750, 0], [-750, -750, 0], { insertAuto: true, insertOffset: [0, 0, 100] }))
      .toEqual({ insertOffset: [-750, 0, 100] });
    expect(movedPort({ source: 'ins', name: 'YE' }, [0, -750, 0], [-750, -750, 0], { insertAuto: false })).toEqual({ insert: [-750, -750, 0] });
  });
  it('automatischer Punkt: Verschiebung kommt zur bisherigen dazu, andere Seiten bleiben', () => {
    expect(movedPort({ source: 'auto', name: 'Vorne' }, [750, 750, 0], [750, 750, 800], { insertAuto: true, autoOffsets: { vorne: [750, 0, 0], links: [0, 100, 0] } }))
      .toEqual({ autoOffsets: { vorne: [750, 0, 800], links: [0, 100, 0] } });
  });
  it('zurück in die Mitte gezogen = keine Verschiebung mehr', () => {
    expect(movedPort({ source: 'auto', name: 'Vorne' }, [750, 750, 0], [0, 750, 0], { insertAuto: true, autoOffsets: { vorne: [750, 0, 0] } }))
      .toEqual({ autoOffsets: {} });
  });
  it('grüner Punkt → neue Lage, Solid Edge bleibt fest', () => {
    expect(movedPort({ source: 'hand', name: 'VZO' }, [600, 1000, 0], [600, 1000, 800.04], { insertAuto: true })).toEqual({ hand: [600, 1000, 800] });
    expect(movedPort({ source: 'cad', name: 'DOCK_1' }, [0, 0, 0], [1, 1, 1], { insertAuto: true })).toBeNull();
  });
  it('cleanAutoOffsets: unbekannte Seiten und Nullen fallen weg', () => {
    expect(cleanAutoOffsets({ vorne: [1.04, 0, 0], quer: [1, 1, 1], links: [0, 0, 0] })).toEqual({ vorne: [1, 0, 0] });
    expect(cleanAutoOffsets({})).toBeUndefined();
    expect(autoSide('Vorne')).toBe('vorne');
  });
});
