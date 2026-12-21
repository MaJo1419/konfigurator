import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bakeForVr } from './vr-bake';

const box = (color: number, x: number, opts: { visible?: boolean } = {}) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshStandardMaterial({ color }));
  m.position.x = x;
  if (opts.visible === false) m.visible = false;
  return m;
};

describe('bakeForVr (0.483 VR)', () => {
  it('fasst gleiche Farben zu einem Netz zusammen, Unsichtbares und Linien fallen weg', async () => {
    const root = new THREE.Group();
    root.add(box(0xff0000, 0), box(0xff0000, 500), box(0x00ff00, 1000), box(0x0000ff, 2000, { visible: false }));
    root.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)])));
    const r = await bakeForVr([root]);
    expect(r.draws).toBe(2);
    expect(r.tris).toBe(36);
    const red = r.group.children.find((c) => ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex() === 0xff0000) as THREE.Mesh;
    red.geometry.computeBoundingBox();
    // Lage ist eingebacken: zweiter Würfel bei x = 500 ± 50
    expect(red.geometry.boundingBox!.max.x).toBeCloseTo(550);
  });
  it('gespiegelte Teile behalten die Flächen außen (Normale zeigt nach außen)', async () => {
    const g = new THREE.Group();
    g.scale.x = -1;
    g.add(box(0xffffff, 0));
    const r = await bakeForVr([g]);
    const geo = (r.group.children[0] as THREE.Mesh).geometry;
    const pos = geo.getAttribute('position');
    const idx = geo.getIndex()!;
    // jede Dreiecksnormale (aus der Reihenfolge) zeigt vom Mittelpunkt weg
    for (let i = 0; i < idx.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(i));
      const b = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(i + 1));
      const c = new THREE.Vector3().fromBufferAttribute(pos, idx.getX(i + 2));
      const n = b.clone().sub(a).cross(c.clone().sub(a));
      const mid = a.clone().add(b).add(c).divideScalar(3);
      expect(n.dot(mid)).toBeGreaterThan(0);
    }
  });
  it('verkleinert auf das Dreiecks-Budget', async () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.SphereGeometry(1000, 128, 64), new THREE.MeshStandardMaterial({ color: 0x888888 })));
    const r = await bakeForVr([root], { maxTris: 2000 });
    expect(r.trisIn).toBeGreaterThan(10000);
    expect(r.tris).toBeLessThan(3000);
  });
});
