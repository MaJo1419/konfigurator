import { describe, expect, it } from 'vitest';
import { loopSchedule, logsBySchedule } from './schedule';
import type { SimSettings } from './flow';

const sim = { feed: 20, length: 4000, gap: 1000, diaButt: 400, diaTop: 300 } as SimSettings;
const st = [['zu', 0], ['arIn', 4000], ['hm', 8000], ['arOut', 12000], ['q1', 16000], ['band', 20000], ['q2', 31000],
  ['arIn#2', 35000], ['hm#2', 39000], ['arOut#2', 43000], ['weiter#2', 47000]].map(([uid, s0]) => ({ uid: uid as string, s0: s0 as number }));

describe('Eintakten im Rundlauf', () => {
  it('ohne Kreis kein Zeitplan', () => {
    expect(loopSchedule(st.slice(0, 4), 16000, sim)).toBeNull();
  });
  it('Rückkehrer und neue Stämme kommen sich an der Einschleus-Stelle nie zu nah', () => {
    const sch = loopSchedule(st, 51000, sim)!;
    expect(sch.hold).toBe(4000);
    expect(sch.tau).toBeCloseTo(15);
    const times = sch.admit.flatMap((t) => [t, t + 31000 / sch.v]).sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(sch.tau - 1e-6);
    // zwei Durchgänge belegen die Maschine doppelt: Takt zwischen 2 × und 3 × (Länge + Lücke) / Vorschub
    expect(sch.period).toBeGreaterThanOrEqual(30 - 1e-6);
    expect(sch.period).toBeLessThanOrEqual(45);
  });
  it('Stämme in der Zuführung halten Abstand und warten vor der Einschleus-Stelle', () => {
    const sch = loopSchedule(st, 51000, sim)!;
    for (let t = 0; t < 600; t += 0.7) {
      const logs = logsBySchedule(sch, sim, 51000, t);
      for (const l of logs) if (l.n >= 1) {
        const prev = logs.find((x) => x.n === l.n - 1);
        if (prev && prev.head < 4000 + 31000) expect(prev.head - l.head).toBeGreaterThanOrEqual(5000 - 1e-6);
      }
      // nicht losgefahrene Stämme stehen höchstens an der Halte-Stelle
      for (const l of logs) if (sch.admit[l.n] > t) expect(l.head).toBeLessThanOrEqual(4000 + 1e-6);
    }
  });
});
