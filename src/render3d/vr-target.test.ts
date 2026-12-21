import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findTarget, groundBelow, prepareTargets } from './vr-target';

/** Boden Z = 0 und Sägeboden-Platte 3800–4000 mm (x 0…10 m), dazu eine Wand */
function world() {
  const mk = (sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), new THREE.MeshBasicMaterial());
    m.position.set(x, y, z);
    m.updateMatrixWorld(true);
    return m;
  };
  const ground = mk(100000, 100000, 10, 0, 0, -5);
  const slab = mk(10000, 10000, 200, 5000, 0, 3900);
  const wall = mk(100, 10000, 6000, -3000, 0, 3000);
  const list = [ground, slab, wall];
  prepareTargets(list);
  return list;
}

describe('VR-Teleportziel (0.484)', () => {
  const objs = world();
  const dirTo = (from: THREE.Vector3, to: THREE.Vector3) => to.clone().sub(from).normalize();

  it('auf dem Sägeboden landet man oben auf der Platte', () => {
    const eye = new THREE.Vector3(2000, 0, 5600); // steht auf dem Sägeboden
    const t = findTarget(objs, eye, dirTo(eye, new THREE.Vector3(6000, 0, 4000)), eye, 40000);
    expect(t?.at.z).toBeCloseTo(4000);
    expect(t?.up).toBe(false);
  });
  it('aus dem Keller an die Unterseite zeigen = hoch auf den Sägeboden', () => {
    const eye = new THREE.Vector3(3000, 0, 1600);
    const t = findTarget(objs, eye, dirTo(eye, new THREE.Vector3(6000, 0, 3800)), eye, 40000);
    expect(t?.up).toBe(true);
    expect(t?.at.z).toBeCloseTo(4000);
  });
  it('Boden neben dem Sägeboden geht, Wand nicht', () => {
    const eye = new THREE.Vector3(-1000, 0, 1600);
    expect(findTarget(objs, eye, dirTo(eye, new THREE.Vector3(-2000, 2000, 0)), eye, 40000)?.at.z).toBeCloseTo(0);
    expect(findTarget(objs, eye, new THREE.Vector3(-1, 0, 0), eye, 40000)).toBeNull();
  });
  it('Standhöhe unter einem Punkt', () => {
    expect(groundBelow(objs, new THREE.Vector3(5000, 0, 20000))).toBeCloseTo(4000);
    expect(groundBelow(objs, new THREE.Vector3(-1000, 0, 20000))).toBeCloseTo(0);
  });
});
