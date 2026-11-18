import { describe, expect, it } from 'vitest';
import { autoKind, dimLabel, dimOffAt, dimShape, dimSheetLen, dimValueText } from './drawing-dims';

describe('Bemaßung (0.227)', () => {
  it('misst waagrecht, senkrecht und schräg', () => {
    const a = { x: 0, y: 0 }, b = { x: 30, y: 40 };
    expect(dimSheetLen('h', a, b)).toBe(30);
    expect(dimSheetLen('v', a, b)).toBe(40);
    expect(dimSheetLen('a', a, b)).toBeCloseTo(50);
  });
  it('wählt waagrecht/senkrecht je nach Lage der Maßlinie', () => {
    const a = { x: 0, y: 0 }, b = { x: 100, y: 10 };
    expect(autoKind(a, b, { x: 50, y: -20 })).toBe('h');
    expect(autoKind(a, b, { x: 130, y: 5 })).toBe('v');
  });
  it('Maßlinie geht durch den gezogenen Punkt', () => {
    const a = { x: 0, y: 0 }, b = { x: 100, y: 0 };
    const off = dimOffAt('h', a, b, { x: 50, y: -12 });
    expect(off).toBe(12);
    const s = dimShape({ id: 'd1', kind: 'h', a, b, off, value: 5000 });
    expect(s.p1).toEqual({ x: 0, y: -12 });
    expect(s.p2).toEqual({ x: 100, y: -12 });
    // Maßzahl über der Linie, mittig
    expect(s.text.y).toBeLessThan(-12);
    expect(s.text.x + s.text.w / 2).toBeCloseTo(50);
  });
  it('Maßzahl und eigener Text', () => {
    expect(dimValueText(12500)).toBe('12500');
    expect(dimValueText(12.34)).toBe('12,3');
    expect(dimLabel({ value: 800, text: 'ca. <>' })).toBe('ca. 800');
  });
});
