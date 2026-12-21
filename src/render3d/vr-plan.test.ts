import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { planMatrix, snapGrid } from './vr-plan';
import { carry } from '@/domain/chain';

describe('planMatrix (0.496)', () => {
  it('passt zu carry(): Nachfolger dreht um den Nullpunkt des Vorgängers', () => {
    const from = { x: 1000, y: 2000, z: 0, rot: 0 };
    const to = { x: 1500, y: 2000, z: 0, rot: 90 };
    const f = { x: 3000, y: 2000, z: 0, rot: 0 };
    const c = carry(from, to, f);
    const m = planMatrix(500, 0, 90, from);
    const p = new THREE.Vector3(f.x, f.y, 0).applyMatrix4(m);
    expect(p.x).toBeCloseTo(c.x);
    expect(p.y).toBeCloseTo(c.y);
  });
  it('Raster 10 mm', () => { expect(snapGrid(1234)).toBe(1230); expect(snapGrid(-6)).toBe(-10); });
});
