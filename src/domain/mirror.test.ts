import { describe, expect, it } from 'vitest';
import { cleanMirror, defaultOffset, mirrorMatrix, mirrorName, mirrorPoint, parseMirrorUid, mirrorUid } from './mirror';

describe('Linie spiegeln (0.338)', () => {
  it('über Y: X wird −X, dann Verschiebung in X', () => {
    expect(mirrorPoint({ axis: 'y', offset: 8000 }, 1000, 5000)).toEqual([7000, 5000]);
  });
  it('über X: Y wird −Y, dann Verschiebung in Y', () => {
    expect(mirrorPoint({ axis: 'x', offset: 30000 }, 1000, 5000)).toEqual([1000, 25000]);
  });
  it('Matrix passt zum Punkt', () => {
    const e = mirrorMatrix({ axis: 'y', offset: 500 });
    const x = 200, y = 300, z = 10;
    expect([e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13]]).toEqual([300, 300]);
  });
  it('Namen und Kennungen', () => {
    const list = [cleanMirror({ id: 'a', axis: 'y', offset: 0 }), cleanMirror({ id: 'b', axis: 'x', offset: 0, name: ' Linie 2 ' })];
    expect(mirrorName(list, 'a')).toBe('Spiegelung 1');
    expect(mirrorName(list, 'b')).toBe('Linie 2');
    expect(parseMirrorUid(mirrorUid('b', 'sub:u1:fund'))).toEqual({ mid: 'b', uid: 'sub:u1:fund' });
    expect(parseMirrorUid('walk:1')).toBeNull();
  });
  it('Vorschlag: gleich neben der Linie, ohne Überlappung', () => {
    const box = { minX: -1500, maxX: 1500, minY: 0, maxY: 40000 };
    const off = defaultOffset('y', box);
    expect(-box.maxX + off).toBeGreaterThan(box.maxX);
    expect(defaultOffset('x', box)).toBe(82000);
  });
});
