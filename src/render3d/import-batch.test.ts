import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { batchImport, PROXY_LAYER } from './import-batch';

function scene(n: number) {
  const root = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xff0000 }), grey = new THREE.MeshStandardMaterial();
  const parts: THREE.Object3D[] = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), i % 3 ? grey : red);
    m.position.set(i * 2, 0, 0);
    m.userData.part = i;
    root.add(m);
    parts.push(m);
  }
  return { root, parts };
}

describe('0.453 Sammelnetze für große Importe', () => {
  it('fasst je Material zusammen, Lage bleibt, Teile werden Stellvertreter', () => {
    const { root, parts } = scene(30);
    const b = batchImport(root, parts);
    expect(b.meshes.length).toBe(2);
    const tris = b.meshes.reduce((s, m) => s + m.geometry.index!.count / 3, 0);
    expect(tris).toBe(30 * 12);
    const box = new THREE.Box3();
    for (const m of b.meshes) box.union(m.geometry.boundingBox!);
    expect(box.min.x).toBeCloseTo(-0.5);
    expect(box.max.x).toBeCloseTo(29 * 2 + 0.5);
    expect(parts.every((p) => p.layers.mask === 1 << PROXY_LAYER)).toBe(true);
  });

  it('ausgeblendete Teile verschwinden aus dem Sammelnetz und kommen wieder', () => {
    const { root, parts } = scene(6);
    const b = batchImport(root, parts);
    const red = b.meshes.find((m) => (m.material as THREE.MeshStandardMaterial).color.r === 1)!;
    expect(red.geometry.index!.count).toBe(2 * 36); // Teile 0 und 3
    b.setOff(new Set([0]));
    expect(red.geometry.index!.count).toBe(36);
    b.setOff(new Set([0, 3]));
    expect(red.visible).toBe(false);
    b.setOff(new Set());
    expect(red.visible).toBe(true);
    expect(red.geometry.index!.count).toBe(72);
  });
});
