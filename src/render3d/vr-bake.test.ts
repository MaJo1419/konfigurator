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
  it('fasst gleiche Farben zu einem Netz zusammen, Unsichtbares fällt weg', async () => {
    const root = new THREE.Group();
    root.add(box(0xff0000, 0), box(0xff0000, 500), box(0x00ff00, 1000), box(0x0000ff, 2000, { visible: false }));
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

describe('bakeForVr je Maschine (0.485)', () => {
  it('Maschinen bekommen je ein Netz mit Farben je Ecke, der Rest bleibt je Farbe', async () => {
    const root = new THREE.Group();
    const m1 = new THREE.Group(); m1.userData.uid = 'a';
    m1.add(box(0xff0000, 0), box(0x00ff00, 300));
    const m2 = new THREE.Group(); m2.userData.uid = 'b';
    m2.add(box(0xff0000, 1000));
    const hall = box(0xff0000, 3000);
    root.add(m1, m2, hall);
    m1.traverse((c) => { c.userData.uid = 'a'; });
    m2.traverse((c) => { c.userData.uid = 'b'; });
    const r = await bakeForVr([root], { owner: (o) => (o.userData.uid as string | undefined) ?? null });
    expect(r.draws).toBe(3);
    expect(r.owners.get('a')?.length).toBe(1);
    const a = r.owners.get('a')![0];
    expect(a.geometry.getAttribute('color')).toBeTruthy();
    expect((a.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
    // eigenes Material je Maschine (Schnittebene nur dort)
    expect(a.material).not.toBe(r.owners.get('b')![0].material);
  });
});

describe('bakeForVr erzeugte Teile (0.487)', () => {
  it('leichte Teile bleiben exakt, auch wenn schwere Modelle verkleinert werden', async () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.SphereGeometry(1000, 128, 64), new THREE.MeshStandardMaterial({ color: 0x888888 })));
    for (let i = 0; i < 50; i++) root.add(box(0x5b7fa6, 3000 + i * 200));
    const r = await bakeForVr([root], { maxTris: 4000 });
    const steel = r.group.children.find((c) => ((c as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHex() === 0x5b7fa6) as THREE.Mesh;
    expect(steel.geometry.getIndex()!.count / 3).toBe(50 * 12);
    const ball = r.group.children.find((c) => c !== steel) as THREE.Mesh;
    expect(ball.geometry.getIndex()!.count / 3).toBeLessThan(5000);
  });
  it('Kanten-Linien werden je Farbe zu einem Liniennetz', async () => {
    const root = new THREE.Group();
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(100, 0, 0)]);
    const mat = new THREE.LineBasicMaterial({ color: 0x4b5563 });
    const a = new THREE.LineSegments(geo, mat);
    const b = new THREE.LineSegments(geo, mat); b.position.y = 500;
    root.add(a, b);
    const r = await bakeForVr([root]);
    expect(r.draws).toBe(1);
    const l = r.group.children[0] as THREE.LineSegments;
    expect(l.isLineSegments).toBe(true);
    expect(l.geometry.getAttribute('position').count).toBe(4);
  });
  it('fast deckende Flächen werden deckend, Metall/Rauheit und Bild bleiben', async () => {
    const tex = new THREE.Texture();
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshStandardMaterial({ color: 0x8b95a5, transparent: true, opacity: 0.82 })));
    const grate = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, metalness: 0.45 }));
    grate.position.x = 100;
    root.add(grate);
    const r = await bakeForVr([root]);
    const mats = r.group.children.map((c) => (c as THREE.Mesh).material as THREE.MeshStandardMaterial);
    const floor = mats.find((m) => m.color.getHex() === 0x8b95a5)!;
    expect(floor.transparent).toBe(false);
    const g = mats.find((m) => m.map)!;
    expect(g.map).toBe(tex);
    expect(g.metalness).toBeCloseTo(0.45);
    expect(g.userData.sharedMap).toBe(true);
    const gm = r.group.children.find((c) => (c as THREE.Mesh).material === g) as THREE.Mesh;
    expect(gm.geometry.getAttribute('uv')).toBeTruthy();
  });
});
