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
    expect(sch.hold).toBe(1000); // vor der Landestelle des Rückkehrers (L/2 + Lücke)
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
      for (const l of logs) if (sch.admit[l.n] > t) expect(l.head).toBeLessThanOrEqual(1000 + 1e-6);
    }
  });
});

describe('Eintakten: Rückkehrer landet seitlich mitten im Element (0.370)', () => {
  it('Abstand gilt am Ende des Elements, wartender Stamm bleibt vor der Landestelle', () => {
    // Durchgang 2 kommt bei 2000 mm in arIn an (seitlich vom Querförderer), Durchgang 1 fährt arIn ganz
    const st2 = [['arIn', 0, 4000], ['hm', 4000, 8000], ['q1', 8000, 11000], ['band', 11000, 22000], ['q2', 22000, 25000],
      ['arIn#2', 25000, 27000], ['hm#2', 27000, 31000], ['weiter#2', 31000, 35000]].map(([uid, s0, s1]) => ({ uid: uid as string, s0: s0 as number, s1: s1 as number }));
    const sch = loopSchedule(st2, 35000, sim)!;
    // Landestelle in Durchgang-1-Maß: 4000 − 2000 = 2000; Stamm mittig → frei ab 2000 − 2000 − 1000 = −1000
    expect(sch.hold).toBe(-1000);
    // am Ende von arIn: Durchgang 1 bei 4000, Durchgang 2 bei 27000 – alle Zeiten dort mind. tau auseinander
    const times = sch.admit.flatMap((t) => [t + (4000 - sch.hold) / sch.v, t + (27000 - sch.hold) / sch.v]).sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(sch.tau - 1e-6);
  });
});

describe('Vorfahrt-Regeln (0.371)', () => {
  // hinterer Querförderer q2: 3000 mm, Ø 400 + 50 → 6 Plätze
  const st3 = [['arIn', 0, 4000], ['hm', 4000, 8000], ['q1', 8000, 11000], ['band', 11000, 22000], ['q2', 22000, 25000],
    ['arIn#2', 25000, 29000], ['hm#2', 29000, 33000], ['weiter#2', 33000, 37000]].map(([uid, s0, s1]) => ({ uid: uid as string, s0: s0 as number, s1: s1 as number }));
  const spaced = (sch: ReturnType<typeof loopSchedule>) => {
    const all = sch!.x!.flat().filter(Number.isFinite).sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) expect(all[i] - all[i - 1]).toBeGreaterThanOrEqual(sch!.tau - 1e-6);
  };
  it('Linie hat Vorfahrt: Rückkehrer warten, nie mehr als Plätze im Kreis, Abstand an der Einschleus-Stelle', () => {
    const sch = loopSchedule(st3, 37000, sim, 60, { rule: 'line' })!;
    expect(sch.cap).toBe(6);
    expect(sch.admit.length).toBe(60);
    spaced(sch);
    // im Kreis (über q1 hinaus, noch nicht wieder eingeschleust) höchstens 6 Stämme
    for (let t = 0; t < 2000; t += 3) expect(sch.x!.filter((x) => x[0] <= t && x[1] > t).length).toBeLessThanOrEqual(6);
    expect(sch.loopWait).toBeGreaterThan(0);
  });
  it('Füllen: ohne Knopf steht alles, sobald der Querförderer voll ist; Knopf fährt leer, dann wieder füllen', () => {
    const stalled = loopSchedule(st3, 37000, sim, 60, { rule: 'fill' })!;
    expect(stalled.stall).toBeDefined();
    expect(stalled.admit.length).toBe(6);
    expect(stalled.x!.every((x) => !Number.isFinite(x[1]))).toBe(true);
    const go = stalled.stall! + 10;
    const sch = loopSchedule(st3, 37000, sim, 60, { rule: 'fill', go: [go] })!;
    spaced(sch);
    // alle 6 aus dem Kreis raus, bevor der 7. neue Stamm losfährt
    const lastOut = Math.max(...sch.x!.slice(0, 6).map((x) => x[1]));
    expect(lastOut).toBeGreaterThan(go);
    expect(sch.admit[6] + (4000 - sch.hold) / sch.v).toBeGreaterThanOrEqual(lastOut + sch.tau - 1e-6);
    expect(sch.stall).toBeGreaterThan(go); // füllt danach wieder bis voll
    // Stämme auf dem Querförderer halten Ø + 5 cm Abstand
    for (let t = 0; t < go + 200; t += 1.3) {
      const heads = logsBySchedule(sch, sim, 37000, t).filter((l) => l.head > 11000 && l.head <= 25000).map((l) => l.head).sort((a, b) => a - b);
      for (let i = 1; i < heads.length; i++) expect(heads[i] - heads[i - 1]).toBeGreaterThanOrEqual(450 - 1e-6);
    }
    // Kapa: Takt als würde sofort leer gefahren – positiv und langsamer als ohne Kreis
    expect(sch.period).toBeGreaterThan(sch.tau);
  });
});

describe('Füllen, wenn der Rückkehrer an einem anderen Element einschleust (0.372)', () => {
  it('Durchgang 2 beginnt an einem Element, das Durchgang 1 nicht hat', () => {
    const st4 = [['ar1', 0, 4000], ['hm', 4000, 8000], ['q1', 8000, 11000], ['band', 11000, 22000], ['q2', 22000, 25000],
      ['ar0#2', 25000, 27000], ['hm#2', 27000, 31000], ['weiter#2', 31000, 35000]].map(([uid, s0, s1]) => ({ uid: uid as string, s0: s0 as number, s1: s1 as number }));
    const sch = loopSchedule(st4, 35000, sim, 40, { rule: 'fill' })!;
    expect(sch.x).toBeDefined();
    expect(sch.cap).toBe(6);
    expect(sch.stall).toBeDefined();
  });
});
