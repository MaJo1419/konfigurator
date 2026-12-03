import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findCollisions } from './import-collide';

const box = (w: number, d: number, h: number, x: number, y: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, h));
  m.position.set(x, y, z);
  return m;
};
/** Import mit zwei Teilen: Stütze bei x = 0 und Stütze bei x = 5000 */
function hall() {
  const g = new THREE.Group();
  [0, 5000].forEach((x, i) => { const p = box(300, 300, 6000, x, 0, 3000); p.userData.part = i; g.add(p); });
  return g;
}

describe('findCollisions', () => {
  it('findet die Stütze, die in der Maschine steht', () => {
    const m = new THREE.Group(); m.add(box(2000, 1000, 900, 0, 0, 450));
    const hits = findCollisions([{ uid: 'a', obj: m }], [{ id: 'i1', obj: hall() }]);
    expect(hits.map((h) => [h.uid, h.impId, h.part])).toEqual([['a', 'i1', 0]]);
  });
  it('Berühren (Maschine steht auf dem Boden) zählt nicht', () => {
    const imp = new THREE.Group(); const floor = box(20000, 20000, 200, 0, 0, -100); floor.userData.part = 0; imp.add(floor);
    const m = new THREE.Group(); m.add(box(2000, 1000, 900, 0, 0, 450));
    expect(findCollisions([{ uid: 'a', obj: m }], [{ id: 'i', obj: imp }])).toEqual([]);
  });
  it('ausgeblendete Teile und freie Maschinen ohne Treffer', () => {
    const h = hall(); h.children[0].visible = false;
    const m = new THREE.Group(); m.add(box(2000, 1000, 900, 0, 0, 450));
    expect(findCollisions([{ uid: 'a', obj: m }], [{ id: 'i', obj: h }])).toEqual([]);
    const far = new THREE.Group(); far.add(box(1000, 1000, 900, 2500, 0, 450));
    expect(findCollisions([{ uid: 'b', obj: far }], [{ id: 'i', obj: hall() }])).toEqual([]);
  });
});
