import { describe, expect, it } from 'vitest';
import { dockPlace, dockRotation, isPortFree, matchingPorts, portBlocker, rotZ, toWorld, type WBox } from './docking';
import { autoPorts, type Port } from './ports';

// Rollengang 800 breit (X), 3000 lang (Y), 850 hoch, Nullpunkt unten Mitte
const rg = autoPorts([-400, -1500, 0], [400, 1500, 850]);
const by = (n: string) => rg.find((p) => p.name === n)!;

describe('rotZ', () => {
  it('dreht in 90°-Schritten genau', () => {
    expect(rotZ([0, 1, 0], 90)).toEqual([-1, 0, 0]);
    expect(rotZ([1, 2, 3], 180)).toEqual([-1, -2, 3]);
    expect(rotZ([1, 0, 0], -90)).toEqual([0, -1, 0]);
  });
});

describe('dockPlace', () => {
  it('hängt in Förderrichtung bündig an (ohne Drehung)', () => {
    const t = toWorld(by('Vorne'), { x: 0, y: 0, z: 0, rot: 0 });
    expect(dockPlace(by('Hinten'), t)).toEqual({ x: 0, y: 3000, z: 0, rot: 0 });
  });
  it('rechts angesetzt mit dem Einlauf: um −90° gedreht, läuft nach +X weiter', () => {
    const t = toWorld(by('Rechts'), { x: 0, y: 0, z: 0, rot: 0 });
    expect(dockPlace(by('Hinten'), t)).toEqual({ x: 1900, y: 0, z: 0, rot: 270 });
  });
  it('oben: stapelt, Drehung bleibt', () => {
    const t = toWorld(by('Oben'), { x: 0, y: 0, z: 0, rot: 0 });
    expect(dockPlace(by('Unten'), t, 90)).toEqual({ x: 0, y: 0, z: 850, rot: 90 });
    expect(dockRotation(by('Vorne').dir, t.dir)).toBeNull();
  });
  it('berücksichtigt die Drehung des Ziels', () => {
    const t = toWorld(by('Vorne'), { x: 100, y: 0, z: 0, rot: 90 }); // zeigt nach −X
    expect(t.dir).toEqual([-1, 0, 0]);
    expect(dockPlace(by('Hinten'), t)).toEqual({ x: 100 - 1500 - 1500, y: 0, z: 0, rot: 90 });
  });
});

describe('matchingPorts', () => {
  it('bevorzugt Punkte aus Solid Edge, dann den Einlauf', () => {
    const cad: Port = { name: 'DOCK_EIN', source: 'cad', pos: [0, -1500, 700], dir: [0, -1, 0] };
    const list = [...rg, cad];
    const t = { pos: [0, 0, 0] as [number, number, number], dir: [1, 0, 0] as [number, number, number] };
    const m = matchingPorts(list, t);
    expect(list[m[0]].name).toBe('DOCK_EIN');
    expect(list[m[1]].name).toBe('Hinten');
    expect(m.map((i) => list[i].name)).not.toContain('Oben');
  });
});

describe('isPortFree', () => {
  it('belegt, wenn davor ein anderes Element steht', () => {
    const t = toWorld(by('Vorne'), { x: 0, y: 0, z: 0, rot: 0 });
    expect(isPortFree(t, [])).toBe(true);
    expect(isPortFree(t, [{ min: [-400, 1500, 0], max: [400, 4500, 850] }])).toBe(false);
  });
  it('unten auf dem Boden ist nie frei', () => {
    expect(isPortFree(toWorld(by('Unten'), { x: 0, y: 0, z: 0, rot: 0 }), [])).toBe(false);
  });
});

describe('portBlocker (0.482)', () => {
  it('nennt den Nachbarn, der den Punkt belegt', () => {
    const t = toWorld(by('Vorne'), { x: 0, y: 0, z: 0, rot: 0 });
    const far: WBox = { min: [5000, 5000, 0], max: [6000, 6000, 850] };
    const near: WBox = { min: [-400, 1500, 0], max: [400, 4500, 850] };
    expect(portBlocker(t, [])).toBe(-1);
    expect(portBlocker(t, [far, near])).toBe(1);
  });
  it('Boden zählt nicht als Maschine', () => {
    expect(portBlocker(toWorld(by('Unten'), { x: 0, y: 0, z: 0, rot: 0 }), [])).toBe(-1);
  });
});
