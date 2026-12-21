import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cloudStride, vrClouds } from './vr-cloud';

describe('vrClouds (0.493)', () => {
  it('Ausdünnen erst über dem Budget', () => {
    expect(cloudStride(1000, 3000)).toBe(1);
    expect(cloudStride(9000, 3000)).toBe(3);
    expect(cloudStride(9001, 3000)).toBe(4);
  });
  it('kopiert Wolken mit Lage, teilt die Daten – 0.506 auch ausgeblendete, Kollisionspunkte nicht', () => {
    const root = new THREE.Group();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 1]), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 2 }));
    p.position.set(100, 0, 0);
    const hidden = new THREE.Points(g, new THREE.PointsMaterial());
    hidden.visible = false;
    const clash = new THREE.Group(); clash.name = 'cloud-clash';
    clash.add(new THREE.Points(g, new THREE.PointsMaterial()));
    root.add(p, hidden, clash);
    const r = vrClouds(root);
    expect(r.group.children).toHaveLength(2);
    expect(r.points).toBe(4);
    expect(r.shown).toBe(1);
    const q = r.group.children[0] as THREE.Points;
    expect(q.geometry).toBe(g);
    expect(new THREE.Vector3().setFromMatrixPosition(q.matrix).x).toBe(100);
  });
});
