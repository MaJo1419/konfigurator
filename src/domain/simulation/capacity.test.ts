import { describe, expect, it } from 'vitest';
import { CAPA_DEFAULTS, capacity, cleanCapa, lineSteps, periods } from './capacity';
import { newStep } from './process';

const sim = { feed: 60, length: 4000, diaButt: 400, diaTop: 400, gap: 1000 };

describe('Kapazität', () => {
  it('Takt und Stämme je Stunde mit Verfügbarkeit', () => {
    const r = capacity([], sim, { ...CAPA_DEFAULTS, avail: 100 });
    expect(r.period).toBe(5); // 5 m bei 60 m/min
    expect(r.logsPerHour).toBe(720);
    expect(r.round).toBe(true);
    expect(r.logM3).toBeCloseTo(Math.PI * 0.2 * 0.2 * 4, 4);
    expect(capacity([], sim, { ...CAPA_DEFAULTS, avail: 50 }).logsPerHour).toBe(360);
  });
  it('Hauptware, Seitenware und Ausbeute aus dem Schnittbild', () => {
    const steps = [{ ...newStep('vorschnitt', 'a', 0), width: 200 }, { ...newStep('nachschnitt', 'b', 1), axis: 'obenunten' as const, width: 200 },
      { ...newStep('seitenware', 'c', 2), boards: [{ t: 25 }], kerf: 0 }];
    const r = capacity(steps, sim, CAPA_DEFAULTS);
    expect(r.round).toBe(false);
    expect(r.mainN).toBe(1);
    expect(r.sideN).toBe(2); // je Seite ein 25er Brett
    expect(r.mainM3 + r.sideM3).toBeCloseTo(0.2 * 0.2 * 4, 3);
    expect(r.yieldPct).toBeGreaterThan(30);
    expect(r.restM3).toBeCloseTo(r.logM3 - r.mainM3 - r.sideM3, 6);
  });
  it('Zeiträume', () => {
    const p = periods(cleanCapa({ hours: 8, shifts: 2, days: 5, weeks: 48 }));
    expect(p.map((x) => x.h)).toEqual([8, 16, 80, 320, 3840]);
    expect(cleanCapa({ avail: 500 }).avail).toBe(100);
  });
  it('Funktionen der Linie in Reihenfolge', () => {
    const proc = new Map([['a', { steps: [newStep('entrinden', 'x', 500)] }], ['b', { steps: [newStep('messung', 'y', 100)] }]]);
    expect(lineSteps([{ uid: 'b', s0: 4000 }, { uid: 'a', s0: 0 }], proc).map((s) => s.kind)).toEqual(['entrinden', 'messung']);
  });
});
