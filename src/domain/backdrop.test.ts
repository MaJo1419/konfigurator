import { describe, expect, it } from 'vitest';
import { applyM, backdropMatrix, flattenDwg, offsetToBasis, type DwgLike } from './backdrop';
import { mtextLines } from './backdrop-text';
import { snapIndex, snapPlace } from './backdrop-snap';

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

describe('0.225 Texte, Teile, Fangen', () => {
  const font = { cap: 1000, glyphs: { A: [800, 'm 0 0 l 400 1000 l 800 0'] as [number, string], ' ': [300, ''] as [number, string] } };
  it('zeichnet TEXT als Linien und teilt nach Blöcken', () => {
    const db = {
      entities: [
        { type: 'LINE', startPoint: { x: 0, y: 0 }, endPoint: { x: 10, y: 0 } },
        { type: 'TEXT', text: 'AA', startPoint: { x: 100, y: 0 }, endPoint: { x: 0, y: 0 }, textHeight: 10, rotation: 0, xScale: 1, halign: 0, valign: 0 },
        { type: 'MTEXT', text: 'A\\PA', insertionPoint: { x: 0, y: 100 }, textHeight: 10, attachmentPoint: 1 },
        { type: 'INSERT', name: 'Baum', insertionPoint: { x: 50, y: 50 }, attribs: [] },
        { type: 'INSERT', name: 'Baum', insertionPoint: { x: 80, y: 50 }, attribs: [] },
      ],
      tables: { BLOCK_RECORD: { entries: [{ name: 'Baum', entities: [{ type: 'LINE', startPoint: { x: 0, y: 0 }, endPoint: { x: 1, y: 1 } }] }] } },
    };
    const r = flattenDwg(db as never, font);
    expect(r.groups.map((g) => [g.key, g.segs, g.n])).toEqual([['l', 1, 1], ['t', 8, 2], ['b:Baum', 2, 2]]);
    // erstes A des TEXT: Spitze bei x = 100 + 4, y = 10 (Großbuchstaben-Höhe)
    const d = r.data;
    expect(d[4]).toBeCloseTo(100); expect(d[6]).toBeCloseTo(104); expect(d[7]).toBeCloseTo(10);
    // MTEXT oben links: erste Zeile hängt unter dem Einfügepunkt
    let maxY = -Infinity;
    for (let i = 4 * 5; i < 4 * 9; i += 2) maxY = Math.max(maxY, d[i + 1]);
    expect(maxY).toBeCloseTo(100);
  });
  it('MTEXT-Formatierung', () => {
    expect(mtextLines('Zeile {\\fArial|b1;zwei}\\P%%c50 \\S1^2;')).toEqual(['Zeile zwei', 'Ø50 1/2']);
  });
  it('fängt den nächsten Linienpunkt', () => {
    const idx = snapIndex([0, 0, 1000, 0, 1000, 500], 100);
    const s = snapPlace(idx, { x: 990, y: 30 }, [{ x: 0, y: 0 }, { x: 200, y: 0 }], 50);
    expect(s).toEqual({ x: 1000, y: 0, hit: { x: 1000, y: 0 } });
    expect(snapPlace(idx, { x: 500, y: 300 }, [{ x: 0, y: 0 }], 50)).toBeNull();
  });
});
