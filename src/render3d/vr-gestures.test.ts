import { describe, expect, it } from 'vitest';
import { StickTurn, SwipeDetector } from './vr-gestures';

/** Hand bewegt sich gleichmäßig von a nach b in `dur` s (60 Bilder/s) */
function run(d: SwipeDetector, from: [number, number, number], to: [number, number, number], dur: number, t0 = 0, pinching = false) {
  const n = Math.round(dur * 60);
  const hits: number[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const r = d.push({ t: t0 + k * dur, x: from[0] + (to[0] - from[0]) * k, y: from[1] + (to[1] - from[1]) * k, z: from[2] + (to[2] - from[2]) * k }, 1, 0, pinching);
    if (r) hits.push(r);
  }
  return hits;
}

describe('SwipeDetector (0.483 VR)', () => {
  it('schneller Wisch nach rechts → +1, nach links → -1', () => {
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [0.3, 1.2, -0.4], 0.2)).toEqual([1]);
    expect(run(new SwipeDetector(), [0.3, 1.2, -0.4], [0, 1.2, -0.4], 0.2)).toEqual([-1]);
  });
  it('langsame Bewegung, Pinch oder hoch/runter drehen nicht', () => {
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [0.3, 1.2, -0.4], 1.5)).toEqual([]);
    expect(run(new SwipeDetector(), [0, 1.2, -0.4], [0.3, 1.2, -0.4], 0.2, 0, true)).toEqual([]);
    expect(run(new SwipeDetector(), [0, 1.0, -0.4], [0.2, 1.4, -0.4], 0.2)).toEqual([]);
  });
  it('Zurückführen der Hand direkt danach löst nicht gleich die Gegendrehung aus', () => {
    const d = new SwipeDetector();
    expect(run(d, [0, 1.2, -0.4], [0.3, 1.2, -0.4], 0.2)).toEqual([1]);
    expect(run(d, [0.3, 1.2, -0.4], [0, 1.2, -0.4], 0.25, 0.25)).toEqual([]);
  });
  it('Rechts folgt der Blickrichtung', () => {
    const d = new SwipeDetector();
    // Blick nach links gedreht: Rechts = -Z
    let hit = 0;
    for (let i = 0; i <= 12; i++) { const r = d.push({ t: i / 60, x: 0, y: 1.2, z: -i * 0.025 }, 0, -1, false); if (r) hit = r; }
    expect(hit).toBe(1);
  });
});

describe('StickTurn', () => {
  it('einmal kippen = eine Drehung, erst nach Loslassen wieder', () => {
    const s = new StickTurn();
    expect([s.push(0.9), s.push(0.95), s.push(0.1), s.push(-0.9)]).toEqual([1, 0, 0, -1]);
  });
});
