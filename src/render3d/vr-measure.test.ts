import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { fmtMm, snapOnTriangle } from './vr-measure';

const a = new THREE.Vector3(0, 0, 0), b = new THREE.Vector3(1000, 0, 0), c = new THREE.Vector3(0, 1000, 0);

describe('snapOnTriangle (0.490)', () => {
  it('rastet auf die nächste Ecke', () => {
    const r = snapOnTriangle(new THREE.Vector3(990, 12, 0), a, b, c, 40, 25);
    expect(r.kind).toBe('corner');
    expect(r.at.equals(b)).toBe(true);
  });
  it('rastet auf die Kante', () => {
    const r = snapOnTriangle(new THREE.Vector3(500, 10, 0), a, b, c, 40, 25);
    expect(r.kind).toBe('edge');
    expect(r.at.y).toBeCloseTo(0);
    expect(r.at.x).toBeCloseTo(500);
  });
  it('mitten auf der Fläche bleibt der Punkt', () => {
    const r = snapOnTriangle(new THREE.Vector3(300, 300, 0), a, b, c, 40, 25);
    expect(r.kind).toBe('face');
    expect(r.at.x).toBe(300);
  });
});

describe('fmtMm', () => {
  it('Tausenderpunkt, gerundet', () => { expect(fmtMm(12345.6)).toMatch(/^12.346 mm$/); });
});

import { farScale } from './vr-measure';
describe('farScale (0.500)', () => {
  it('nah normal, weit größer, gedeckelt', () => {
    expect(farScale(800)).toBe(1);
    expect(farScale(6000)).toBe(4);
    expect(farScale(50_000)).toBe(8);
  });
});
