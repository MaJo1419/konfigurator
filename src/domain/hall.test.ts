import { describe, expect, it } from 'vitest';
import { cleanHall, hallClearWidth, hallLayout, hallLength } from './hall';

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
  it('ohne Oberkante Sägeboden keine Platte', () => {
    expect(hallLayout(cleanHall({}), { x: 0, y: 0 }, 0, 50).floor).toBeNull();
  });
  it('Eingaben werden begrenzt', () => {
    expect(cleanHall({ posts: 1, left: 100, clear: -5 })).toMatchObject({ posts: 2, left: 800, clear: 0 });
  });
});
