import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boxHits, isCrossing, rectFrom } from './box-select';

// Kamera von oben auf 10 × 10 m (Welt-mm), Leinwand 1000 × 1000 px → 1 px = 10 mm
const cam = new THREE.OrthographicCamera(-5000, 5000, 5000, -5000, 1, 1e6);
cam.position.set(0, 0, 10_000);
cam.up.set(0, 1, 0);
cam.lookAt(0, 0, 0);
cam.updateMatrixWorld();
const at = (x: number, y: number) => new THREE.Matrix4().makeTranslation(x, y, 0);
// 1000 × 1000 mm Kasten = 100 × 100 px
const box = new THREE.Box3(new THREE.Vector3(-500, -500, 0), new THREE.Vector3(500, 500, 800));
// a liegt bei 400–500 px (x), b bei 600–700 px
const items = [{ uid: 'a', box, matrixWorld: at(-500, 0) }, { uid: 'b', box, matrixWorld: at(1500, 0) }];

describe('Rahmenauswahl (0.297, wie AutoCAD)', () => {
  it('links nach rechts = nur was ganz drin liegt', () => {
    const r = rectFrom({ x: 380, y: 380 }, { x: 650, y: 620 });
    expect(isCrossing({ x: 380 }, { x: 650 })).toBe(false);
    expect(boxHits(items, r, false, cam, 1000, 1000)).toEqual(['a']);
  });
  it('rechts nach links = alles was berührt wird', () => {
    const r = rectFrom({ x: 650, y: 380 }, { x: 380, y: 620 });
    expect(isCrossing({ x: 650 }, { x: 380 })).toBe(true);
    expect(boxHits(items, r, true, cam, 1000, 1000)).toEqual(['a', 'b']);
  });
  it('Rahmen daneben trifft nichts', () => {
    const r = rectFrom({ x: 0, y: 0 }, { x: 100, y: 100 });
    expect(boxHits(items, r, true, cam, 1000, 1000)).toEqual([]);
  });
});
