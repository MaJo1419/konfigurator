import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { contextAction, pickByBox } from './pick-box';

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

describe('contextAction (0.296 Rechtsklick ins Leere = Radialmenü)', () => {
  const base = { inInput: false, dragging: false, measuring: false, moved: 0, onElement: false, background: true };
  it('Rechtsklick auf den leeren Hintergrund öffnet das Radialmenü', () => expect(contextAction(base)).toBe('menu'));
  it('leichtes Zittern der Maus (bis 10 px) zählt noch als Klick', () => expect(contextAction({ ...base, moved: 8 })).toBe('menu'));
  it('Rechtsklick auf ein Element: nichts (keine Einstellungen mehr)', () => expect(contextAction({ ...base, onElement: true })).toBe('block'));
  it('Ziehen mit rechts verschiebt nur die Ansicht', () => expect(contextAction({ ...base, moved: 30 })).toBe('block'));
  it('beim Messen und beim Ziehen eines Elements: nichts', () => {
    expect(contextAction({ ...base, measuring: true })).toBe('block');
    expect(contextAction({ ...base, dragging: true })).toBe('block');
  });
  it('Eingabefelder und andere Fenster: Browser-Menü', () => {
    expect(contextAction({ ...base, inInput: true })).toBe('browser');
    expect(contextAction({ ...base, background: false })).toBe('browser');
  });
});
