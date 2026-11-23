import { describe, expect, it } from 'vitest';
import { arcFrom3, geoBox, mapGeo, mirrorAbout, offsetGeo, rectGeo, rotateAbout, scaleAbout, trimGeo, primsOf, sweepOf, type ShapeGeo } from './drawing-shapes';

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-6);

describe('Matrizen', () => {
  it('dreht um einen Punkt', () => {
    const g = mapGeo({ kind: 'line', a: { x: 1, y: 0 }, b: { x: 2, y: 0 } }, rotateAbout({ x: 0, y: 0 }, Math.PI / 2));
    close(g.a.x, 0); close(g.a.y, 1); close(g.b.y, 2);
  });
  it('spiegelt an einer Achse und dreht Bögen um', () => {
    const m = mirrorAbout({ x: 0, y: 0 }, { x: 0, y: 1 });
    const l = mapGeo({ kind: 'line', a: { x: 3, y: 1 }, b: { x: 5, y: 2 } }, m);
    close(l.a.x, -3); close(l.a.y, 1);
    const arc = mapGeo({ kind: 'arc', c: { x: 0, y: 0 }, r: 1, a0: 0, a1: Math.PI / 2 } as ShapeGeo, m) as Extract<ShapeGeo, { kind: 'arc' }>;
    close(arc.a0, Math.PI / 2); close(arc.a1, Math.PI); close(sweepOf(arc.a0, arc.a1), Math.PI / 2);
  });
  it('skaliert Kreise', () => {
    const c = mapGeo({ kind: 'circle', c: { x: 2, y: 0 }, r: 1 }, scaleAbout({ x: 0, y: 0 }, 3));
    close(c.c.x, 6); close(c.r, 3);
  });
});

describe('Trimmen', () => {
  const cross: ShapeGeo = { kind: 'line', a: { x: 5, y: -5 }, b: { x: 5, y: 5 } };
  it('kürzt eine Linie am Schnittpunkt', () => {
    const out = trimGeo({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }, { x: 8, y: 0 }, primsOf(cross));
    expect(out).toHaveLength(1);
    const l = out[0] as Extract<ShapeGeo, { kind: 'line' }>;
    close(l.b.x, 5);
  });
  it('schneidet ein Mittelstück heraus', () => {
    const cut2: ShapeGeo = { kind: 'line', a: { x: 7, y: -5 }, b: { x: 7, y: 5 } };
    const out = trimGeo({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }, { x: 6, y: 0 }, [...primsOf(cross), ...primsOf(cut2)]);
    expect(out).toHaveLength(2);
  });
  it('löscht ohne Schnittpunkt', () => {
    expect(trimGeo({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }, { x: 0.5, y: 0 }, primsOf(cross))).toHaveLength(0);
  });
  it('macht aus einem Kreis einen Bogen', () => {
    const out = trimGeo({ kind: 'circle', c: { x: 5, y: 0 }, r: 2 }, { x: 7, y: 0 }, primsOf(cross));
    expect(out).toHaveLength(1);
    const a = out[0] as Extract<ShapeGeo, { kind: 'arc' }>;
    expect(a.kind).toBe('arc');
    close(sweepOf(a.a0, a.a1), Math.PI); // linke Hälfte bleibt
    expect(geoBox(a).maxX).toBeLessThan(5 + 1e-6);
  });
  it('öffnet ein Rechteck', () => {
    const r = rectGeo({ x: 0, y: -2 }, { x: 10, y: 2 });
    const out = trimGeo(r, { x: 10, y: 0 }, primsOf(cross));
    expect(out).toHaveLength(1);
    const p = out[0] as Extract<ShapeGeo, { kind: 'poly' }>;
    expect(p.closed).toBeFalsy();
    expect(geoBox(p).maxX).toBeLessThan(5 + 1e-6);
  });
});

describe('Versatz', () => {
  it('verschiebt eine Linie zur Seite', () => {
    const l = offsetGeo({ kind: 'line', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }, 2, { x: 3, y: 5 }) as Extract<ShapeGeo, { kind: 'line' }>;
    close(l.a.y, 2); close(l.b.y, 2);
  });
  it('vergrößert ein Rechteck nach außen', () => {
    const p = offsetGeo(rectGeo({ x: 0, y: 0 }, { x: 10, y: 4 }), 1, { x: 12, y: 2 })!;
    const b = geoBox(p);
    close(b.minX, -1); close(b.maxX, 11); close(b.minY, -1); close(b.maxY, 5);
  });
  it('Kreis nach innen', () => {
    const c = offsetGeo({ kind: 'circle', c: { x: 0, y: 0 }, r: 5 }, 2, { x: 1, y: 0 }) as Extract<ShapeGeo, { kind: 'circle' }>;
    close(c.r, 3);
  });
});

describe('Bogen aus 3 Punkten', () => {
  it('liegt über den dritten Punkt', () => {
    const a = arcFrom3({ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 })!;
    close(a.r, 1);
    expect(geoBox(a).maxY).toBeGreaterThan(0.99);
    expect(geoBox(a).minY).toBeGreaterThan(-1e-6);
  });
});
