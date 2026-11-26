import { describe, expect, it } from 'vitest';
import { attachHall, cleanHall, hallClearWidth, hallLayout, hallLength, hallsOf, newCrane, railZOf, HALL_DEFAULT, type Hall } from './hall';

describe('Halle (0.309)', () => {
  it('Länge aus Anzahl Stützen und lichtem Maß', () => {
    expect(hallLength({ posts: 6, clear: 5000 })).toBe(6 * 600 + 5 * 5000);
    expect(hallClearWidth({ left: 6000, right: 5000 })).toBe(11000 - 1600);
  });
  it('Stützen außen bündig, links/rechts getrennt, Raster in Y ab Versatz', () => {
    const l = hallLayout({ posts: 3, clear: 4000, left: 5000, right: 3000, height: 7000, offsetY: -1000 }, { x: 100, y: 0 }, 1200, 50);
    expect(l.posts).toHaveLength(6);
    expect(l.posts[0]).toEqual({ min: [-4900, -1000, 0], max: [-4100, -400, 7000] });
    expect(l.posts[1].min[1]).toBe(-1000 + 4600);
    expect(l.posts[3]).toEqual({ min: [2300, -1000, 0], max: [3100, -400, 7000] });
    expect(l.floor).toEqual({ min: [-4900, -1000, 1150], max: [3100, -1000 + l.length, 1200] });
  });
  it('0.311: Versatz in X verschiebt die ganze Halle quer', () => {
    const l = hallLayout({ posts: 2, clear: 1000, left: 3000, right: 3000, height: 5000, offsetX: 500, offsetY: 200 }, { x: 0, y: 0 }, 1200, 50);
    expect(l.posts[0].min).toEqual([-2500, 200, 0]);
    expect(l.floor!.max[0]).toBe(3500);
    expect(cleanHall({ offsetX: 12.4 }).offsetX).toBe(12);
  });
  it('ohne Oberkante Sägeboden keine Platte', () => {
    expect(hallLayout(cleanHall({}), { x: 0, y: 0 }, 0, 50).floor).toBeNull();
  });
  it('Eingaben werden begrenzt', () => {
    expect(cleanHall({ posts: 1, left: 100, clear: -5 })).toMatchObject({ posts: 2, left: 800, clear: 0 });
  });
});

describe('Nullpunkt erstes Element (0.310)', () => {
  it('Oberkante Sägeboden − Höhe Stahlträger (eigenes Feld) − Höhe Sägeboden', async () => {
    const { machineBaseZ } = await import('./catalog');
    const fields = [{ key: 'hst', label: 'Höhe Stahlträger', type: 'select' as const, options: ['240', '300'], sort: 1 }];
    expect(machineBaseZ({ z: 4000, extra: { hst: '240' } }, fields)).toBe(3710);
    expect(machineBaseZ({ z: 4000, floorT: 60, extra: { hst: '300 mm' } }, fields)).toBe(3640);
    expect(machineBaseZ({ z: 4000 }, fields)).toBe(3710); // nicht gewählt = 240
    expect(machineBaseZ({ z: 0 }, fields)).toBe(0);
  });
});

describe('mehrere Hallen (0.311)', () => {
  it('alte Einzel-Halle wird zur Liste', () => {
    expect(hallsOf({ hall: { posts: 2, clear: 0, left: 900, right: 900, height: 100 } })).toEqual([{ id: 'h1', posts: 2, clear: 0, left: 900, right: 900, height: 100 }]);
    expect(hallsOf({ halls: [], hall: { posts: 2, clear: 0, left: 900, right: 900, height: 100 } })).toEqual([]);
    expect(hallsOf({})).toEqual([]);
  });
});

describe('Kran, Anlegen, Stützen raus (0.312)', () => {
  const base = { ...HALL_DEFAULT, id: 'a' } as Hall;
  it('herausgenommene Stützen fehlen im Grundriss', () => {
    const h = cleanHall({ ...base, gone: ['L0', 'R5', 'L99', 'X1'] });
    expect(h.gone).toEqual(['L0', 'R5']);
    expect(hallLayout(h, { x: 0, y: 0 }, 0, 50).posts).toHaveLength(10);
  });
  it('Halle lückenlos anlegen', () => {
    const b = { ...base, id: 'b', left: 4000, right: 5000 };
    expect(attachHall(b, base, 'back')).toEqual({ offsetX: 0, offsetY: hallLength(base) });
    expect(attachHall(b, base, 'front')).toEqual({ offsetX: 0, offsetY: -hallLength(b) });
    expect(attachHall(b, base, 'right')).toEqual({ offsetX: 6000 + 4000, offsetY: 0 });
    expect(attachHall(b, base, 'left')).toEqual({ offsetX: -6000 - 5000, offsetY: 0 });
  });
  it('Kranbahn mit Kran erzeugt Teile, ohne Kranbahn keine', () => {
    const h = cleanHall({ ...base, craneway: true, cranes: [newCrane(base, 'k1')] });
    const l = hallLayout(h, { x: 0, y: 0 }, 0, 50);
    expect(l.crane.some((c) => c.part === 'rail')).toBe(true);
    expect(l.crane.some((c) => c.part === 'hook')).toBe(true);
    expect(hallLayout({ ...h, craneway: false }, { x: 0, y: 0 }, 0, 50).crane).toHaveLength(0);
    expect(railZOf(h)).toBe(6500);
  });
});

describe('Kran innen, flach (0.313)', () => {
  it('Schienen innen an den Stützen, Kran höchstens 750 mm über Schiene', () => {
    const base = { ...HALL_DEFAULT, id: 'a' } as Hall;
    const h = cleanHall({ ...base, craneway: true, cranes: [newCrane(base, 'k1')] });
    const l = hallLayout(h, { x: 0, y: 0 }, 0, 50);
    const rails = l.crane.filter((c) => c.part === 'rail');
    expect(rails[0].min[0]).toBeGreaterThanOrEqual(-6000 + 800);
    expect(rails[1].max[0]).toBeLessThanOrEqual(6000 - 800);
    const top = Math.max(...l.crane.filter((c) => c.part === 'crane' || c.part === 'trolley').map((c) => c.max[2]));
    const bottom = Math.min(...l.crane.filter((c) => c.part === 'crane' || c.part === 'trolley').map((c) => c.min[2]));
    expect(top - bottom).toBeLessThanOrEqual(750);
    const beams = l.crane.filter((c) => c.part === 'beam');
    expect(beams[0].min[0]).toBe(-6000 + 800);
  });
});
