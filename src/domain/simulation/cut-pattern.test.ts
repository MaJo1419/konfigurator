import { describe, expect, it } from 'vitest';
import { assignPattern, cleanPattern, minDiameter, patternSteps, spanWidth, type CutPattern } from './cut-pattern';
import { area, newStep, sections, type ProcessDef } from './process';

const pat: CutPattern = { w: 150, h: 200, nu: 2, nv: 1, lr: [{ t: 25, w: 150 }], tb: [], kerf: 4 };

describe('Schnittbild', () => {
  it('bereinigt Eingaben', () => {
    expect(cleanPattern(undefined).kerf).toBe(4);
    const c = cleanPattern({ w: -5, nu: 3.6, lr: [{ t: 1000, w: 5 }] as never });
    expect(c.w).toBe(10);
    expect(c.nu).toBe(4);
    expect(c.lr[0]).toEqual({ t: 300, w: 10 });
  });
  it('Spanerbreite = Hauptware + Bretter + Fugen', () => {
    expect(spanWidth(150, [{ t: 25, w: 1 }, { t: 20, w: 1 }], 4)).toBe(150 + 2 * (29 + 24));
  });
  it('Vorschau-Schritte ergeben genau das Schnittbild', () => {
    const last = sections(patternSteps(pat), 600).at(-1)!;
    const main = last.pieces.filter((p) => p.kind !== 'side'), side = last.pieces.filter((p) => p.kind === 'side');
    expect(main.length).toBe(2);
    expect(side.length).toBe(2);
    const w = (150 - 4) / 2;
    main.forEach((p) => expect(area(p.pts)).toBeCloseTo(w * 200, 0));
    side.forEach((p) => expect(area(p.pts)).toBeCloseTo(25 * 150, 0));
    expect(minDiameter(pat)).toBeCloseTo(2 * Math.hypot(75 + 4 + 25, 75), 5);
  });
  it('überträgt auf eine Linie mit Eindrehen und meldet Fehlendes/Überflüssiges', () => {
    const proc = new Map<string, ProcessDef>([
      ['a', { steps: [newStep('eindrehen', 'e0', 0), newStep('vorschnitt', 'v1', 500)] }],
      ['b', { steps: [newStep('profilieren', 'p1', 0), newStep('seitenware', 's1', 800)] }],
      ['c', { steps: [newStep('eindrehen', 'e1', 0), newStep('nachschnitt', 'n1', 500), newStep('profilieren', 'p2', 900), newStep('seitenware', 's2', 1200)] }],
      ['d', { steps: [newStep('nachschnittsaege', 'x', 0), { ...newStep('messung', 'm', 10) }] }],
    ]);
    const st = ['a', 'b', 'c', 'd'].map((uid) => ({ uid }));
    const r = assignPattern(pat, st, proc);
    expect(r.turn).toBe(true);
    expect(r.missing).toEqual([]);
    // tb leer → zweites Profilieraggregat und Seitenwaresäge werden nicht gebraucht
    expect(r.removed.map((x) => x.kind)).toEqual(['profilieren', 'seitenware']);
    expect(r.procs.get('a')!.steps.find((s) => s.id === 'v1')!.width).toBe(150 + 2 * 29);
    expect(r.procs.get('a')!.steps.find((s) => s.id === 'e0')!.angle).toBe(0);
    const c = r.procs.get('c')!.steps;
    expect(c.find((s) => s.id === 'e1')!.angle).toBe(90);
    expect(c.find((s) => s.id === 'n1')).toMatchObject({ axis: 'seiten', width: 200 });
    expect(c.length).toBe(2);
    // nach 90° liegt die Breite senkrecht → Nachschnittsäge trennt oben/unten
    expect(r.procs.get('d')!.steps[0]).toMatchObject({ count: 2, axis: 'obenunten', kerf: 4 });
    expect(r.procs.get('d')!.steps[1].kind).toBe('messung');
    // Ergebnis der Linie = Schnittbild (gleiche Flächen)
    const all = st.flatMap(({ uid }) => (r.procs.get(uid) ?? proc.get(uid))!.steps).map((s, i) => ({ ...s, at: i }));
    const last = sections(all, 600).at(-1)!;
    expect(last.pieces.filter((p) => p.kind !== 'side').length).toBe(2);
    expect(last.pieces.filter((p) => p.kind === 'side').length).toBe(2);
  });
  it('ohne Drehvorrichtung arbeitet die zweite Seite oben/unten, fehlende Säge wird gemeldet', () => {
    const proc = new Map<string, ProcessDef>([['a', { steps: [newStep('vorschnitt', 'v', 0), newStep('seitenware', 's', 100), newStep('nachschnitt', 'n', 200)] }]]);
    const r = assignPattern(pat, [{ uid: 'a' }], proc);
    expect(r.turn).toBe(false);
    expect(r.procs.get('a')!.steps.find((s) => s.id === 'n')!.axis).toBe('obenunten');
    expect(r.missing).toEqual(['Profilieraggregat links/rechts', 'Hauptware in 2 Teile (Breite)']);
  });
});
