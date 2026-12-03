import { describe, expect, it } from 'vitest';
import { alignToY, cloudToWorld, decodeCloud, encodeCloud, findFloor, pointToBasis, rotateAboutBasis, VoxelThinner, worldToCloud, type PointCloud } from './cloud';

const pose = (p: Partial<PointCloud> = {}) => ({ unit: 'm' as const, unitRead: 'm' as const, rot: 0, x: 0, y: 0, z: 0, ...p });

describe('Punktwolken – Ausdünnen', () => {
  it('behält je Würfel einen Punkt', () => {
    const t = new VoxelThinner(20);
    for (let i = 0; i < 1000; i++) t.add(i * 0.5, 0, 0, 1, 2, 3); // 0 … 499,5 mm → 25 Würfel
    expect(t.seen).toBe(1000);
    expect(t.count).toBe(25);
    expect([...t.rgb.subarray(0, 3)]).toEqual([1, 2, 3]);
  });
  it('wird gröber, wenn zu viele Punkte', () => {
    const t = new VoxelThinner(10, 1000);
    for (let x = 0; x < 100; x++) for (let y = 0; y < 100; y++) t.add(x * 10, y * 10, 0, 0, 0, 0);
    expect(t.count).toBeLessThan(1000);
    expect(t.spacing).toBeGreaterThan(10);
    t.limit(200);
    expect(t.count).toBeLessThanOrEqual(200);
  });
});

describe('Punktwolken – Speicherformat', () => {
  it('packt und entpackt (1 mm genau, Farben gleich)', () => {
    const n = 5000;
    const pos = new Float32Array(n * 3), rgb = new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = Math.round(Math.random() * 50000) - 20000;
      pos[i * 3 + 1] = Math.round(Math.random() * 30000);
      pos[i * 3 + 2] = Math.round(Math.random() * 8000) - 100;
      rgb.set([i % 256, (i * 7) % 256, (i * 13) % 256], i * 3);
    }
    const { bytes } = encodeCloud(pos, rgb, n);
    const d = decodeCloud(bytes);
    expect(d.count).toBe(n);
    // Reihenfolge ändert sich (sortiert) – Menge vergleichen
    const key = (p: ArrayLike<number>, c: ArrayLike<number>, i: number) => `${Math.round(p[i * 3])},${Math.round(p[i * 3 + 1])},${Math.round(p[i * 3 + 2])},${c[i * 3]},${c[i * 3 + 1]},${c[i * 3 + 2]}`;
    const a = new Set(Array.from({ length: n }, (_, i) => key(pos, rgb, i)));
    for (let i = 0; i < n; i++) expect(a.has(key(d.pos, d.rgb!, i))).toBe(true);
  });
  it('ohne Farben', () => {
    const pos = new Float32Array([0, 0, 0, 1000, 2000, 3000]);
    const d = decodeCloud(encodeCloud(pos, null, 2).bytes);
    expect(d.rgb).toBeNull();
    expect(d.max).toEqual([1000, 2000, 3000]);
  });
});

describe('Punktwolken – Boden', () => {
  it('findet den untersten dichten Boden, nicht die Decke', () => {
    const pts: number[] = [];
    for (let i = 0; i < 4000; i++) pts.push(Math.random() * 1e4, Math.random() * 1e4, 1200 + (Math.random() - 0.5) * 6); // Boden
    for (let i = 0; i < 5000; i++) pts.push(Math.random() * 1e4, Math.random() * 1e4, 9000 + (Math.random() - 0.5) * 6); // Decke (dichter)
    for (let i = 0; i < 300; i++) pts.push(Math.random() * 1e4, 0, 1200 + Math.random() * 7800); // Wand
    for (let i = 0; i < 5; i++) pts.push(0, 0, -800); // Ausreißer unten
    const f = findFloor(new Float32Array(pts), pts.length / 3)!;
    expect(Math.abs(f - 1200)).toBeLessThan(15);
  });
});

describe('Punktwolken – Lage', () => {
  it('Welt ↔ lokal', () => {
    const c = pose({ rot: 30, x: 100, y: -50, z: 7, unit: 'mm', unitRead: 'm' }); // Einheit falsch erkannt → 1/1000
    const w = cloudToWorld(c, 1000, 2000, 3000);
    const l = worldToCloud(c, ...w);
    expect(l[0]).toBeCloseTo(1000); expect(l[1]).toBeCloseTo(2000); expect(l[2]).toBeCloseTo(3000);
    expect(w[2]).toBeCloseTo(10);
  });
  it('Punkt auf Basis', () => {
    const c = pose({ rot: 90 });
    const p = pointToBasis(c, 1000, 0);
    const w = cloudToWorld({ ...c, ...p }, 1000, 0, 0);
    expect(w[0]).toBeCloseTo(0); expect(w[1]).toBeCloseTo(0);
  });
  it('an Wand ausrichten: Strecke parallel zu Y, erster Punkt bleibt', () => {
    const c = pose({ rot: 10, x: 500, y: 300 });
    const a: [number, number] = [1000, 1000], b: [number, number] = [5000, 4000];
    const before = cloudToWorld(c, a[0], a[1], 0);
    const r = alignToY(c, a, b)!;
    const n = { ...c, ...r };
    const wa = cloudToWorld(n, a[0], a[1], 0), wb = cloudToWorld(n, b[0], b[1], 0);
    expect(wa[0]).toBeCloseTo(before[0], 0); expect(wa[1]).toBeCloseTo(before[1], 0);
    expect(Math.abs(wb[0] - wa[0])).toBeLessThan(1);
  });
  it('um Basis drehen', () => {
    const r = rotateAboutBasis({ rot: 0, x: 1000, y: 0 }, 90);
    expect(r.rot).toBe(90); expect(r.x).toBeCloseTo(0); expect(r.y).toBeCloseTo(1000);
  });
});
