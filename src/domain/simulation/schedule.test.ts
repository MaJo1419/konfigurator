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
  // Kreuzungen am Ende von arIn (4000) bzw. arIn#2 (29000, Warte-Stelle 25000)
  const crossT = (sch: NonNullable<ReturnType<typeof loopSchedule>>) => sch.rel!.flatMap((r) => [r[0] + (4000 - sch.hold) / sch.v, r[1] + 4000 / sch.v]);
  const spaced = (sch: ReturnType<typeof loopSchedule>) => {
    const all = crossT(sch!).filter(Number.isFinite).sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) expect(all[i] - all[i - 1]).toBeGreaterThanOrEqual(sch!.tau - 1e-6);
  };
  it('Linie hat Vorfahrt: Rückkehrer warten, nie mehr als Plätze im Kreis, Abstand an der Einschleus-Stelle', () => {
    const sch = loopSchedule(st3, 37000, sim, 60, { rule: 'line' })!;
    expect(sch.cap).toBe(6);
    expect(sch.admit.length).toBe(60);
    spaced(sch);
    // im Kreis (über q1 hinaus, noch nicht wieder eingeschleust) höchstens 6 Stämme
    for (let t = 0; t < 2000; t += 3) expect(sch.rel!.filter((r) => r[0] <= t && r[1] > t).length).toBeLessThanOrEqual(6);
    expect(sch.loopWait).toBeGreaterThan(0);
  });
  it('Füllen: ohne Knopf steht alles, sobald der Querförderer voll ist; Knopf fährt leer, dann wieder füllen', () => {
    const stalled = loopSchedule(st3, 37000, sim, 60, { rule: 'fill' })!;
    expect(stalled.stall).toBeDefined();
    expect(stalled.admit.length).toBe(6);
    expect(stalled.rel!.every((r) => !Number.isFinite(r[1]))).toBe(true);
    const go = stalled.stall! + 10;
    const sch = loopSchedule(st3, 37000, sim, 60, { rule: 'fill', go: [go] })!;
    spaced(sch);
    // alle 6 aus dem Kreis raus, bevor der 7. neue Stamm losfährt
    const lastOut = Math.max(...sch.rel!.slice(0, 6).map((r) => r[1] + 4000 / sch.v));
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
    expect(sch.rel).toBeDefined();
    expect(sch.cap).toBe(6);
    expect(sch.stall).toBeDefined();
  });
});

describe('Mehrere Durchgänge und eine 2. Schleife (0.373)', () => {
  const mk = (rows: [string, number, number][]) => rows.map(([uid, s0, s1]) => ({ uid, s0, s1 }));
  // 3 Durchgänge durch denselben Kreis: q2 ist ein gemeinsamer Warte-Platz (6 Plätze)
  const same = mk([['arIn', 0, 4000], ['hm', 4000, 8000], ['q1', 8000, 11000], ['band', 11000, 22000], ['q2', 22000, 25000],
    ['arIn#2', 25000, 29000], ['hm#2', 29000, 33000], ['q1#2', 33000, 36000], ['band#2', 36000, 47000], ['q2#2', 47000, 50000],
    ['arIn#3', 50000, 54000], ['hm#3', 54000, 58000], ['weiter#3', 58000, 62000]]);
  // 2 verschiedene Kreise: Kreis A (qa1, ba, qa2) zurück auf arIn, Kreis B (qb1, bb, qb2) zurück auf hm2
  const two = mk([['arIn', 0, 4000], ['hm', 4000, 8000], ['qa1', 8000, 11000], ['ba', 11000, 22000], ['qa2', 22000, 25000],
    ['arIn#2', 25000, 29000], ['hm#2', 29000, 33000], ['hm2#2', 33000, 37000], ['qb1#2', 37000, 40000], ['bb#2', 40000, 51000], ['qb2#2', 51000, 53000],
    ['hm2#3', 53000, 57000], ['weiter#3', 57000, 61000]]);
  const ends = (st: { uid: string; s1: number }[]) => {
    const m = new Map<string, number[]>();
    for (const x of st) { const b = x.uid.replace(/#\d+$/, ''); m.set(b, [...(m.get(b) ?? []), x.s1]); }
    return [...m].filter(([, l]) => l.length > 1);
  };
  for (const [name, st, len] of [['gleicher Kreis', same, 62000], ['zwei Kreise', two, 61000]] as const) {
    for (const rule of ['line', 'fill'] as const) {
      it(`${name}, ${rule}: an jedem gemeinsamen Element Abstand, Warte-Plätze nie überfüllt`, () => {
        const sch = loopSchedule(st, len, sim, 60, { rule, autoGo: true })!;
        expect(sch.rel).toBeDefined();
        expect(sch.admit.length).toBe(60);
        const wa = sch.waitAt!;
        // Lage einer Kreuzung (mm) → Abfahrt an der Warte-Stelle davor + Fahrzeit
        for (const [, list] of ends(st)) {
          const times: number[] = [];
          for (const r of sch.rel!) for (const at of list) {
            const w = wa.filter((x) => x < at).length - 1;
            if (Number.isFinite(r[w])) times.push(r[w] + (at - wa[w]) / sch.v);
          }
          times.sort((a, b) => a - b);
          for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(sch.tau - 1e-6);
        }
        const keys = [...new Set(sch.bufKey!.slice(1))];
        for (let t = 0; t < 3000; t += 2.5) for (const k of keys) {
          const n = sch.rel!.filter((r) => sch.bufKey!.some((kk, w) => w > 0 && kk === k && r[w - 1] + sch.loopIn![w] <= t + 1e-9 && r[w] > t)).length;
          expect(n).toBeLessThanOrEqual(sch.caps![sch.bufKey!.indexOf(k)]);
        }
      });
    }
  }
});

describe('Abstand und max. Stämme im Rundlauf einstellbar (0.374)', () => {
  const st3 = [['arIn', 0, 4000], ['hm', 4000, 8000], ['q1', 8000, 11000], ['band', 11000, 22000], ['q2', 22000, 25000],
    ['arIn#2', 25000, 29000], ['hm#2', 29000, 33000], ['weiter#2', 33000, 37000]].map(([uid, s0, s1]) => ({ uid: uid as string, s0: s0 as number, s1: s1 as number }));
  const members = new Set(['q1', 'band', 'q2']);
  it('Abstand Mitte zu Mitte ergibt die Plätze auf dem letzten Förderer', () => {
    const sch = loopSchedule(st3, 37000, { ...sim, loopPitch: 600 }, 30, { rule: 'line', loopMembers: members })!;
    expect(sch.places![1]).toBe(5);
    expect(sch.caps![1]).toBe(5);
    expect(sch.sp).toBe(600);
  });
  it('max. 15 im Rundlauf: gezählt ab Anfang Rückweg (q1) bis zum Warte-Platz, nie mehr als 15', () => {
    const sch = loopSchedule(st3, 37000, { ...sim, loopPitch: 600, loopMax: { q2: 15 } }, 80, { rule: 'fill', loopMembers: members })!;
    expect(sch.caps![1]).toBe(15);
    expect(sch.loopIn![1]).toBeCloseTo((8000 - sch.hold) / sch.v);
    let most = 0;
    for (let t = 0; t < 3000; t += 0.5) {
      const n = sch.rel!.filter((r) => r[0] + sch.loopIn![1] <= t + 1e-9 && r[1] > t).length;
      expect(n).toBeLessThanOrEqual(15);
      most = Math.max(most, n);
    }
    expect(most).toBe(15);
    expect(sch.stall).toBeDefined();
  });
});
