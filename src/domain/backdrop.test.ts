import { describe, expect, it } from 'vitest';
import { applyM, backdropMatrix, flattenDwg, offsetToBasis, type DwgLike } from './backdrop';

const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-3);

describe('flattenDwg', () => {
  it('Linie, Kreis, Halbkreis per bulge, Block eingefügt', () => {
    const db: DwgLike = {
      header: { INSUNITS: 6 },
      entities: [
        { type: 'LINE', startPoint: { x: 0, y: 0 }, endPoint: { x: 10, y: 0 } },
        { type: 'LWPOLYLINE', flag: 0, vertices: [{ x: 0, y: 0, bulge: 1 }, { x: 10, y: 0, bulge: 0 }] },
        { type: 'INSERT', name: 'B', insertionPoint: { x: 100, y: 0 }, rotation: Math.PI / 2, xScale: 2, yScale: 2 },
        { type: 'TEXT', text: 'x' },
        { type: 'LINE', layer: 'AUS', startPoint: { x: 0, y: 0 }, endPoint: { x: 5, y: 5 } },
      ],
      tables: {
        BLOCK_RECORD: { entries: [{ name: 'B', basePoint: { x: 1, y: 0 }, entities: [{ type: 'LINE', startPoint: { x: 1, y: 0 }, endPoint: { x: 2, y: 0 } }] }] },
        LAYER: { entries: [{ name: 'AUS', off: true }] },
      },
    };
    const f = flattenDwg(db);
    expect(f.unit).toBe('m');
    expect(f.skipped).toEqual({ TEXT: 1 });
    // Halbkreis (bulge 1, CCW von 0,0 nach 10,0) geht unter die Linie: tiefster Punkt y = −5
    near(f.min[1], -5);
    // Block: (1,0)-(2,0) um Basis (1,0), ×2, 90° gedreht, bei (100,0) → (100,0)-(100,2)
    const d = f.data, n = d.length;
    near(d[n - 4], 100); near(d[n - 3], 0); near(d[n - 2], 100); near(d[n - 1], 2);
    expect(f.base).toEqual([0, 0]);
  });

  it('Lageplan mit großen Koordinaten wird auf die Mitte bezogen', () => {
    const f = flattenDwg({ entities: [{ type: 'LINE', startPoint: { x: 5e6, y: 3e6 }, endPoint: { x: 5e6 + 100, y: 3e6 + 50 } }], tables: {} });
    expect(f.base).toEqual([5e6 + 50, 3e6 + 25]);
    near(f.data[0], -50);
  });
});

describe('Lage', () => {
  it('Punkt auf Basis setzen', () => {
    const b = { unit: 'm' as const, rot: 90, base: [10, 0] as [number, number] };
    const o = offsetToBasis(b, 1, 0); // Zeichnungspunkt 11 m, 0
    const [x, y] = applyM(backdropMatrix({ ...b, ...o }), 1, 0);
    near(x, 0); near(y, 0);
  });
});

describe('Maßstab', () => {
  it('Strecke kalibrieren: 1:100, Punkt a bleibt stehen', async () => {
    const { calibrate, backdropMatrix: bm, applyM: am } = await import('./backdrop');
    const b = { unit: 'mm' as const, rot: 30, x: 500, y: -200, base: [0, 0] as [number, number] };
    const before = am(bm(b), 10, 10);
    const c = calibrate(b, { x: 10, y: 10 }, { x: 60, y: 10 }, 5000)!; // 50 Einheiten = 5 m → 1:100
    expect(c.scale).toBe(100);
    const after = am(bm({ ...b, ...c }), 10, 10);
    // Lage wird auf 0,1 mm gerundet gespeichert
    expect(Math.abs(after[0] - before[0])).toBeLessThan(0.1); expect(Math.abs(after[1] - before[1])).toBeLessThan(0.1);
  });
});
