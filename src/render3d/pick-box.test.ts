import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { pickByBox } from './pick-box';

/** Strahl senkrecht von oben (Grundriss) auf den Punkt x/y */
const down = (x: number, y: number) => new THREE.Ray(new THREE.Vector3(x, y, 10_000), new THREE.Vector3(0, 0, -1));
const at = (x: number, y: number) => new THREE.Matrix4().makeTranslation(x, y, 0);
// Rollentransporteur 1200 × 3000 mm, Nullpunkt unten Mitte Einlauf
const rt = new THREE.Box3(new THREE.Vector3(-600, 0, 0), new THREE.Vector3(600, 3000, 800));

describe('pickByBox (0.254 Rechtsklick in eine Lücke des Modells)', () => {
  it('trifft die Maschine auch zwischen den Rollen (innerhalb des Außenkastens)', () => {
    expect(pickByBox(down(0, 1500), [{ uid: 'rt', box: rt, matrixWorld: at(0, 0) }])).toBe('rt');
  });
  it('daneben trifft nichts', () => {
    expect(pickByBox(down(900, 1500), [{ uid: 'rt', box: rt, matrixWorld: at(0, 0) }])).toBeUndefined();
  });
  it('berücksichtigt die Lage der Maschine in der Anlage', () => {
    const list = [{ uid: 'a', box: rt, matrixWorld: at(0, 0) }, { uid: 'b', box: rt, matrixWorld: at(0, 3000) }];
    expect(pickByBox(down(0, 4000), list)).toBe('b');
  });
  it('bei überlappenden Kästen gewinnt das aktive Element', () => {
    const list = [{ uid: 'a', box: rt, matrixWorld: at(0, 0) }, { uid: 'b', box: rt, matrixWorld: at(0, 500) }];
    expect(pickByBox(down(0, 1000), list, 'b')).toBe('b');
    expect(pickByBox(down(0, 1000), list, 'a')).toBe('a');
  });
  it('ohne Außenmaße (Modell lädt noch) wird übersprungen', () => {
    expect(pickByBox(down(0, 1500), [{ uid: 'x', box: null, matrixWorld: at(0, 0) }])).toBeUndefined();
  });
});
