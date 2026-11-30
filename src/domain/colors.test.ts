import { describe, expect, it } from 'vitest';
import { cleanColors, colorName, DEFAULT_COLORS } from './colors';

describe('0.335 Farben', () => {
  it('säubert Listen', () => {
    expect(cleanColors([{ c: '#AABBCC', name: ' Hallo ' }, { c: '#aabbcc', name: 'doppelt' }, { c: 'rot' }, null])).toEqual([{ c: '#aabbcc', name: 'Hallo' }]);
    expect(cleanColors('x')).toEqual([]);
  });
  it('findet Namen', () => {
    expect(colorName('#2563EB', DEFAULT_COLORS)).toBe('Blau');
    expect(colorName('#123456', DEFAULT_COLORS)).toBe('#123456');
  });
});
