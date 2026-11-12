import { describe, expect, it } from 'vitest';
import { autoPorts, cleanPortDef, handPorts, insertPort, isDockFrame, nearestDir, portLabel } from './ports';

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
