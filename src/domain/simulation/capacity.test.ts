import { describe, expect, it } from 'vitest';
import { CAPA_DEFAULTS, capacity, cleanCapa, lineSteps, periods, squareArea } from './capacity';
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
  it('0.180: Späne = Schnittfugen der Sägen, Hackschnitzel = Rest', () => {
    const sq = [{ ...newStep('vorschnitt', 'a', 0), width: 200 }, { ...newStep('nachschnitt', 'b', 1), axis: 'obenunten' as const, width: 200 }];
    const none = capacity(sq, sim, CAPA_DEFAULTS);
    expect(none.dustM3).toBe(0);
    expect(none.chipM3).toBeCloseTo(none.restM3, 9);
    const r = capacity([...sq, { ...newStep('seitenware', 'c', 2), boards: [{ t: 25 }], kerf: 4 }, { ...newStep('nachschnittsaege', 'd', 3), count: 2, kerf: 4 }], sim, CAPA_DEFAULTS);
    // 200 mm hoch: 2 Fugen der Seitenwaresäge + 1 Fuge der Nachschnittsäge, je 4 mm, 4 m lang
    expect(r.dustM3).toBeCloseTo(3 * 4 * 200 * 4000 * 1e-9, 5);
    expect(r.chipM3 + r.dustM3).toBeCloseTo(r.restM3, 9);
  });
  it('0.186: nur kantiges Holz zählt – runde Reste werden Hackschnitzel', () => {
    expect(squareArea([[0, 0], [200, 0], [200, 100], [0, 100]])).toBeCloseTo(20000, 6);
    const circle = Array.from({ length: 72 }, (_, k) => [100 * Math.cos((k * Math.PI) / 36), 100 * Math.sin((k * Math.PI) / 36)] as [number, number]);
    // größtes Rechteck im Kreis r=100 ist das Quadrat 2·r² = 20 000 mm²
    expect(squareArea(circle)).toBeGreaterThan(19000);
    expect(squareArea(circle)).toBeLessThan(20100);
    // nur Vorschnitt: Hauptware hat oben/unten Baumkante → zählt nur das kantige Rechteck
    const only = capacity([{ ...newStep('vorschnitt', 'a', 0), width: 200 }], sim, CAPA_DEFAULTS);
    const full = capacity([{ ...newStep('vorschnitt', 'a', 0), width: 200 }, { ...newStep('nachschnitt', 'b', 1), axis: 'obenunten' as const, width: 200 }], sim, CAPA_DEFAULTS);
    // kantiger Kern 200 × 2·√(200²−100²) mm, 4 m lang
    expect(only.mainM3).toBeCloseTo(200 * 2 * Math.sqrt(200 * 200 - 100 * 100) * 4000 * 1e-9, 2);
    expect(only.mainM3).toBeLessThanOrEqual(200 * 2 * Math.sqrt(200 * 200 - 100 * 100) * 4000 * 1e-9 + 1e-9);
    expect(full.mainM3).toBeCloseTo(0.16, 4);
    expect(only.chipM3).toBeGreaterThan(0);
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

describe('Kapazität – Mix aus Schnittbildern (0.176)', () => {
  it('gewichtet Takt und Mengen nach Anteil', async () => {
    const { capacityMix } = await import('./capacity');
    const a = { name: 'A', share: 75, steps: [], sim: { ...sim, length: 4000 } };
    const b = { name: 'B', share: 25, steps: [], sim: { ...sim, length: 8000 } };
    const r = capacityMix([a, b], { ...CAPA_DEFAULTS, avail: 100 });
    // Takt 5 s bzw. 9 s → 0,75·5 + 0,25·9 = 6 s
    expect(r.period).toBeCloseTo(6, 6);
    expect(r.logsPerHour).toBeCloseTo(600, 6);
    expect(r.logM3).toBeCloseTo(0.75 * capacity([], a.sim, CAPA_DEFAULTS).logM3 + 0.25 * capacity([], b.sim, CAPA_DEFAULTS).logM3, 9);
    expect(r.shareSum).toBe(100);
    // Summe ≠ 100 → Verhältnis zählt
    expect(capacityMix([{ ...a, share: 30 }, { ...b, share: 10 }], { ...CAPA_DEFAULTS, avail: 100 }).period).toBeCloseTo(6, 6);
  });
});
