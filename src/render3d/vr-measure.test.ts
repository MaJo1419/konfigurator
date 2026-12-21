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

describe('VrMeasure gespeichert (0.501)', () => {
  it('neues Maß wird gespeichert, ausgeblendet, gelöscht; sync übernimmt fremde Änderungen', async () => {
    const g = globalThis as unknown as { document?: unknown };
    const orig = g.document;
    const noop = () => undefined;
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : noop), set: () => true });
    g.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
    try {
      const { VrMeasure } = await import('./vr-measure');
      // Boden 20 × 20 m bei Z = 0
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000));
      floor.updateMatrixWorld(true);
      let saved: import('@/domain/vr-measures').VrMeasureRec[] = [];
      const m = new VrMeasure([floor], [], (l) => { saved = l; });
      const head = new THREE.Vector3(0, 0, 1700);
      const down = (x: number, y: number) => new THREE.Vector3(x, y, -1700).normalize();
      m.active = true;
      m.aim(head, down(1000, 0), head); expect(m.click()).toBe(true);
      m.aim(head, down(3000, 0), head); expect(m.click()).toBe(true);
      expect(saved).toHaveLength(1);
      expect(Math.round(Math.hypot(saved[0]!.b[0] - saved[0]!.a[0], saved[0]!.b[1] - saved[0]!.a[1]))).toBe(2000);
      // Messen aus: Maß bleibt (gespeichert und sichtbar)
      m.active = false;
      expect(m.count).toBe(1);
      // per sync (z. B. am PC ausgeblendet) – bleibt in der Liste
      m.sync([{ ...saved[0]!, hidden: true }]);
      expect(m.count).toBe(1);
      // am PC gelöscht
      m.sync([]);
      expect(m.count).toBe(0);
      // letztes Maß weg (↩) speichert die leere Liste
      m.sync(saved);
      m.active = true;
      m.undo();
      expect(saved).toHaveLength(0);
      m.dispose();
    } finally { g.document = orig; }
  });
});
