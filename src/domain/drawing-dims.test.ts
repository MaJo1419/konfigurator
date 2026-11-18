import { describe, expect, it } from 'vitest';
import { autoKind, cleanDimFmt, dimLabel, dimOffAt, dimShape, dimSheetLen, dimValueText, mergeDimFmt } from './drawing-dims';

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

describe('Einheit und Vorzeichen (0.245)', () => {
  it('rechnet in cm und m um', () => {
    expect(dimValueText(12500, { unit: 'm' })).toBe('12,5');
    expect(dimValueText(12000, { unit: 'm' })).toBe('12');
    expect(dimValueText(1234, { unit: 'cm' })).toBe('123,4');
    expect(dimValueText(800, { unit: 'm', dec: 2 })).toBe('0,80');
    expect(dimValueText(800, { dec: 1 })).toBe('800,0');
  });
  it('setzt Vor-/Nachzeichen, Einheit und Klammern', () => {
    expect(dimLabel({ value: 50, fmt: { pre: 'Ø' } })).toBe('Ø50');
    expect(dimLabel({ value: 1200, fmt: { showUnit: true, suf: ' ±5' } })).toBe('1200 mm ±5');
    expect(dimLabel({ value: 1200, fmt: { paren: true, unit: 'm' } })).toBe('(1,2)');
    expect(dimLabel({ value: 30, text: 'ca. <>', fmt: { pre: 'R' } })).toBe('ca. R30');
  });
  it('Standard + eigene Werte', () => {
    expect(mergeDimFmt({ unit: 'm', showUnit: true }, { unit: 'cm', pre: 'Ø' })).toEqual({ unit: 'cm', showUnit: true, pre: 'Ø' });
    expect(cleanDimFmt({ unit: 'km', dec: 7, pre: '' })).toBeUndefined();
  });
  it('zeichnet das Quadrat-Zeichen als Linien', () => {
    const s = dimShape({ id: 'd1', kind: 'h', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, off: 10, value: 40, fmt: { pre: '□' } });
    expect(s.svg).toContain('<rect');
    expect(s.parts.map((p) => p.text)).toEqual(['40']);
  });
});
