import { describe, expect, it } from 'vitest';
import { PalmUpDetector, radialLayout } from './vr-radial';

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

describe('PalmUpDetector (0.489)', () => {
  it('öffnet erst nach kurzem Halten, schließt nach dem Wegdrehen mit Verzögerung', () => {
    const d = new PalmUpDetector();
    expect(d.push(0, 0.9)).toBe(false);
    expect(d.push(0.2, 0.9)).toBe(false);
    expect(d.push(0.4, 0.9)).toBe(true);
    expect(d.push(0.5, 0.6)).toBe(true); // Abstand gegen Flackern
    expect(d.push(0.6, -0.5)).toBe(true); // noch kurz offen
    expect(d.push(2, -0.5)).toBe(false);
  });
  it('bleibt offen, solange man darauf zeigt', () => {
    const d = new PalmUpDetector();
    d.push(0, 1); d.push(0.5, 1);
    expect(d.push(1, null, true)).toBe(true);
    expect(d.push(3, null, true)).toBe(true);
    expect(d.push(5, null)).toBe(false);
  });
  it('nach dem Wählen zu, bis die Hand einmal unten war', () => {
    const d = new PalmUpDetector();
    d.push(0, 1); d.push(0.5, 1);
    d.close();
    expect(d.push(1, 1)).toBe(false);
    expect(d.push(2, 1)).toBe(false);
    d.push(3, -1);
    d.push(4, 1);
    expect(d.push(4.5, 1)).toBe(true);
  });
});
