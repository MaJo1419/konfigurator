import { describe, expect, it } from 'vitest';
import { radialLayout } from './vr-radial';

describe('radialLayout (0.489)', () => {
  it('erster Knopf oben mittig, alle im Bild', () => {
    const p = radialLayout(8, 700, 150);
    expect(p).toHaveLength(8);
    expect(p[0]!.x + 75).toBeCloseTo(350);
    expect(p[0]!.y).toBeLessThan(20);
    for (const q of p) { expect(q.x).toBeGreaterThanOrEqual(0); expect(q.y).toBeGreaterThanOrEqual(0); expect(q.x + 150).toBeLessThanOrEqual(700); expect(q.y + 150).toBeLessThanOrEqual(700); }
    // zweiter Knopf rechts oben (Uhrzeigersinn)
    expect(p[1]!.x).toBeGreaterThan(p[0]!.x);
  });
});

import { FoldDetector } from './vr-radial';
describe('FoldDetector (0.499)', () => {
  it('zusammen halten, dann auseinander = auf; wieder zusammen = zu', () => {
    const f = new FoldDetector();
    expect(f.push(0, 0.05)).toBeNull();
    expect(f.push(0.2, 0.05)).toBeNull();
    expect(f.push(0.5, 0.2)).toBeNull();
    expect(f.push(0.7, 0.4)).toBe('open');
    expect(f.push(1.5, 0.5)).toBeNull();
    expect(f.push(2, 0.08)).toBe('close');
    // gleich danach nicht wieder auf
    expect(f.push(2.2, 0.05)).toBeNull();
    expect(f.push(2.6, 0.4)).toBeNull();
  });
  it('nur auseinander ohne vorher zusammen = nichts', () => {
    const f = new FoldDetector();
    expect(f.push(0, 0.5)).toBeNull();
    expect(f.push(1, 0.6)).toBeNull();
  });
  it('zu langsam aufgefaltet = nichts', () => {
    const f = new FoldDetector();
    f.push(0, 0.05); f.push(0.3, 0.05);
    expect(f.push(3, 0.4)).toBeNull();
  });
});

import { BookDetector } from './vr-radial';
describe('BookDetector (0.503)', () => {
  const praying = { dist: 0.04, upA: 0, upB: 0 };
  const book = { dist: 0.2, upA: 0.8, upB: 0.8 };
  it('Hände zusammen, dann wie ein Buch aufklappen = auf; wieder zuklappen = zu', () => {
    const b = new BookDetector();
    expect(b.push(0, praying)).toBeNull();
    expect(b.push(0.3, praying)).toBeNull();
    expect(b.push(0.6, { dist: 0.12, upA: 0.4, upB: 0.4 })).toBeNull(); // halb auf
    expect(b.push(0.8, book)).toBe('open');
    expect(b.push(1.5, book)).toBeNull(); // bleibt offen
    expect(b.push(2.0, praying)).toBe('close');
    expect(b.push(2.2, book)).toBeNull(); // Pause nach dem Schließen
  });
  it('Handflächen nach oben ohne vorher zusammen = nichts', () => {
    const b = new BookDetector();
    expect(b.push(0, book)).toBeNull();
    expect(b.push(1, book)).toBeNull();
  });
  it('Hände weit auseinander (kein Buchrücken) = nichts', () => {
    const b = new BookDetector();
    b.push(0, praying); b.push(0.3, praying);
    expect(b.push(0.6, { dist: 0.6, upA: 0.9, upB: 0.9 })).toBeNull();
  });
  it('mit ☰ geöffnet: zuklappen schließt erst, wenn die Hände vorher auseinander waren', () => {
    const b = new BookDetector();
    b.setOpen(true);
    expect(b.push(0, praying)).toBeNull();
    expect(b.push(0.5, book)).toBeNull();
    expect(b.push(1, praying)).toBe('close');
  });
});
