import { describe, expect, it } from 'vitest';
import { assignPattern, cleanEntries, cleanPattern, cleanTransport, groupOf, minDiameter, patternRects, patternSteps, spanWidth, transportOf, withTransport, type CutPattern } from './cut-pattern';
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
  it('0.174: Seitenbretter schlitzen, eigene Maße je Teil, waagrecht nur außen – auch über Eindrehen gleich', () => {
    const p: CutPattern = { w: 200, h: 160, nu: 4, nv: 2, su: [40, 50, 60], hN: 1, lr: [{ t: 25, w: 120, n: 2 }], tb: [{ t: 20, w: 150, n: 3 }], kerf: 4 };
    const want = patternRects(p).map(({ r }) => (r[2] - r[0]) * (r[3] - r[1])).sort((a, b) => a - b);
    // Hauptware: Spalten 40, 50, 60, Rest; nur die äußeren je Seite waagrecht geteilt → 2 + 1 + 1 + 2 = 6 Teile; Seiten: 2×2 + 2×3
    expect(patternRects(p).filter((x) => x.kind === 'main').length).toBe(6);
    expect(patternRects(p).filter((x) => x.kind === 'side').length).toBe(10);
    const areasOf = (steps: ReturnType<typeof patternSteps>) =>
      sections(steps, 900).at(-1)!.pieces.map((q) => area(q.pts)).filter((a) => a > 1).sort((a, b) => a - b);
    const ideal = areasOf(patternSteps(p));
    expect(ideal.length).toBe(want.length);
    ideal.forEach((a, i) => expect(a).toBeCloseTo(want[i], 0));
    // über eine Linie mit Eindrehen
    const proc = new Map<string, ProcessDef>([['a', { steps: [newStep('vorschnitt', 'v1', 0), newStep('profilieren', 'p1', 1), newStep('seitenware', 's1', 2),
      newStep('eindrehen', 'e', 3), newStep('nachschnitt', 'n1', 4), newStep('profilieren', 'p2', 5), newStep('seitenware', 's2', 6),
      newStep('nachschnittsaege', 'x', 7), newStep('horizontal', 'y', 8)] }]]);
    const r = assignPattern(p, [{ uid: 'a' }], proc);
    expect(r.turn).toBe(true);
    expect(r.missing).toEqual([]);
    const line = areasOf(r.procs.get('a')!.steps);
    expect(line.length).toBe(want.length);
    line.forEach((a, i) => expect(a).toBeCloseTo(want[i], 0));
  });
  it('0.177: geschlitzte Seitenbretter mit eigener Breite je Teil – Lage stimmt, auch über Eindrehen', () => {
    const p: CutPattern = { w: 200, h: 160, nu: 3, nv: 1, su: [40, 70], lr: [{ t: 25, w: 120, n: 3, ns: [30, 50] }], tb: [{ t: 20, w: 150, n: 2, ns: [100] }], kerf: 4 };
    expect(cleanPattern(p).lr[0].ns).toEqual([30, 50]);
    const box = (pts: [number, number][]) => [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))].map((v) => Math.round(v));
    const key = (b: number[]) => b.join(',');
    const want = patternRects(p).map(({ r }) => key(r.map((v) => Math.round(v)))).sort();
    // Teile der Seitenbretter: links/rechts 30, 50, Rest 32; oben/unten 100, Rest 46
    const sides = patternRects(p).filter((x) => x.kind === 'side').map(({ r }) => Math.round(r[3] - r[1] > r[2] - r[0] && r[2] - r[0] < 26 ? r[3] - r[1] : r[2] - r[0]));
    expect(sides.filter((z) => z === 30).length).toBe(2);
    expect(sides.filter((z) => z === 100).length).toBe(2);
    const ideal = sections(patternSteps(p), 900).at(-1)!.pieces.filter((q) => area(q.pts) > 1).map((q) => key(box(q.pts))).sort();
    expect(ideal).toEqual(want);
    const proc = new Map<string, ProcessDef>([['a', { steps: [newStep('vorschnitt', 'v1', 0), newStep('profilieren', 'p1', 1), newStep('seitenware', 's1', 2),
      newStep('eindrehen', 'e', 3), newStep('nachschnitt', 'n1', 4), newStep('profilieren', 'p2', 5), newStep('seitenware', 's2', 6),
      newStep('nachschnittsaege', 'x', 7)] }]]);
    const r = assignPattern(p, [{ uid: 'a' }], proc);
    expect(r.turn).toBe(true);
    expect(r.missing).toEqual([]);
    // Linie mit Eindrehen: Querschnitt um 90° gedreht → (u, v) = (−y, x)
    const line = sections(r.procs.get('a')!.steps, 900).at(-1)!.pieces.filter((q) => area(q.pts) > 1)
      .map((q) => key(box(q.pts.map(([x, y]) => [-y, x] as [number, number])))).sort();
    expect(line).toEqual(want);
  });
  it('0.179: Abtransport als Master auf eine Linie legen – andere Funktionen bleiben', () => {
    const ab = { ...newStep('abtransport', 't1', 2000) };
    const line = new Map<string, ProcessDef | undefined>([
      ['a', { steps: [newStep('vorschnitt', 'v', 0), newStep('abtransport', 'alt', 500)] }],
      ['b', undefined],
    ]);
    expect(Object.keys(transportOf(line))).toEqual(['a']);
    const out = withTransport(line, ['a', 'b'], { b: [ab] });
    expect(out.get('a')!.steps.map((x) => x.kind)).toEqual(['vorschnitt']);
    expect(out.get('b')!.steps.map((x) => x.id)).toEqual(['t1']);
    expect(cleanTransport({ b: [ab, newStep('vorschnitt', 'x', 0)] })!.b.map((x) => x.kind)).toEqual(['abtransport']);
    const log = { length: 4000, diaButt: 400, diaTop: 300 };
    expect(cleanEntries([{ id: 'a', ownTransport: true }, { id: 'b', ownTransport: 'x' }], log).map((e) => e.ownTransport)).toEqual([true, undefined]);
  });
});

describe('0.197: Grenze der Maschine', () => {
  it('Schnittbild braucht mehr Bretter/Teile als die Maschine kann → gemeldet, Grenze bleibt', () => {
    const p: CutPattern = { w: 150, h: 200, nu: 3, nv: 1, lr: [{ t: 25, w: 150 }, { t: 22, w: 150 }], tb: [], kerf: 4 };
    const proc = new Map<string, ProcessDef>([['a', { steps: [newStep('vorschnitt', 'v', 0), { ...newStep('profilieren', 'p', 50), max: 2 }, { ...newStep('seitenware', 's', 100), max: 1 }, { ...newStep('nachschnittsaege', 'n', 200), max: 2 }] }]]);
    const r = assignPattern(p, [{ uid: 'a' }], proc);
    expect(r.over.map((x) => x.kind)).toEqual(['seitenware', 'nachschnittsaege']);
    expect(r.over[0].text).toContain('höchstens 1');
    const steps = r.procs.get('a')!.steps;
    expect(steps.find((s) => s.id === 's')!.max).toBe(1);
    expect(steps.find((s) => s.id === 's')!.boards).toHaveLength(2);
  });
});

describe('0.307: Block fest an eine Maschine (erzeugt an)', () => {
  it('legt fehlende Funktion an der gewählten Maschine an und stellt sie ein', () => {
    const proc = new Map<string, ProcessDef>([
      ['a', { steps: [newStep('vorschnitt', 'v', 0), newStep('profilieren', 'p', 100), newStep('seitenware', 's', 200)] }],
    ]);
    const st = [{ uid: 'a' }, { uid: 'b' }];
    const auto = assignPattern(pat, st, proc);
    expect(auto.missing).toContain('Hauptware in 2 Teile (Breite)');
    const r = assignPattern({ ...pat, to: { sU: 'b' } }, st, proc);
    expect(r.missing).not.toContain('Hauptware in 2 Teile (Breite)');
    expect(r.procs.get('b')!.steps).toHaveLength(1);
    expect(r.procs.get('b')!.steps[0]).toMatchObject({ kind: 'nachschnittsaege', count: 2, kerf: 4 });
  });
  it('fest gewählte Maschine schlägt die automatische Zuordnung', () => {
    const proc = new Map<string, ProcessDef>([
      ['a', { steps: [newStep('vorschnitt', 'v', 0)] }],
      ['b', { steps: [newStep('vorschnitt', 'w', 0), newStep('profilieren', 'p', 100), newStep('seitenware', 's', 200)] }],
    ]);
    const r = assignPattern({ ...pat, nu: 1, to: { spLR: 'b' } }, [{ uid: 'a' }, { uid: 'b' }], proc);
    expect(r.done.find((d) => d.label === 'Spaner links/rechts')!.uid).toBe('b');
    expect(r.removed).toEqual([{ uid: 'a', kind: 'vorschnitt' }]);
  });
  it('Zuweisung an Maschine, die nicht (mehr) in der Linie ist, wird ignoriert; cleanPattern behält gültige Schlüssel', () => {
    const proc = new Map<string, ProcessDef>([['a', { steps: [newStep('vorschnitt', 'v', 0)] }]]);
    const r = assignPattern({ ...pat, nu: 1, lr: [], to: { spLR: 'weg' } }, [{ uid: 'a' }], proc);
    expect(r.done[0].uid).toBe('a');
    expect(cleanPattern({ ...pat, to: { spLR: 'a', xx: 'b' } as never }).to).toEqual({ spLR: 'a' });
  });
});

describe('0.308: Seitenbretter je Brett profilieren, je Seite abtrennen', () => {
  const p2: CutPattern = { w: 150, h: 200, nu: 1, nv: 1, lr: [{ t: 16, w: 80, pr: 'p1' }, { t: 24, w: 150, pr: 'p2' }], tb: [], kerf: 4, to: { swLR: 's' } };
  it('Brett 1 an Profilierer 1, Brett 2 an Profilierer 2, beide an einer Säge abgetrennt – Ergebnis = Schnittbild', () => {
    const proc = new Map<string, ProcessDef>([
      ['v', { steps: [newStep('vorschnitt', 'v', 0)] }],
      ['p1', { steps: [newStep('profilieren', 'a', 0)] }],
      ['p2', { steps: [] }],
      ['s', { steps: [newStep('seitenware', 'x', 0)] }],
    ]);
    const st = ['v', 'p1', 'p2', 's'].map((uid) => ({ uid }));
    const r = assignPattern(p2, st, proc);
    expect(r.procs.get('p1')!.steps[0]).toMatchObject({ boards: [{ t: 16, w: 80 }] });
    expect(r.procs.get('p1')!.steps[0].off).toBeUndefined();
    expect(r.procs.get('p2')!.steps[0]).toMatchObject({ kind: 'profilieren', boards: [{ t: 24, w: 150 }], off: 20 });
    expect(r.procs.get('s')!.steps[0].boards).toEqual([{ t: 16 }, { t: 24 }]);
    const all = st.flatMap(({ uid }) => (r.procs.get(uid) ?? proc.get(uid))!.steps).map((x, i) => ({ ...x, at: i }));
    const got = sections(all, 800).at(-1)!.pieces.filter((x) => x.kind === 'side').map((x) => Math.round(area(x.pts))).sort((a, b) => a - b);
    const want = sections(patternSteps(p2), 800).at(-1)!.pieces.filter((x) => x.kind === 'side').map((x) => Math.round(area(x.pts))).sort((a, b) => a - b);
    expect(got).toEqual(want);
    expect(got).toEqual([16 * 80, 16 * 80, 24 * 150, 24 * 150]);
  });
  it('alte Wahl „Profilieren“ für die ganze Seite geht auf die Bretter über', () => {
    const c = cleanPattern({ ...pat, lr: [{ t: 20, w: 100 }, { t: 25, w: 100, pr: 'x' }], to: { prLR: 'b' } });
    expect(c.lr.map((b) => b.pr)).toEqual(['b', 'x']);
    expect(c.to).toBeUndefined();
  });
});

describe('Rundlauf: Spaner im 2. Durchgang, dazwischen gedreht', () => {
  it('Breite an PS1, Höhe an PS1 im 2. Durchgang, 90° gedreht an Qm3', () => {
    const p = cleanPattern({ w: 150, h: 200, nu: 1, nv: 1, lr: [], tb: [], kerf: 4, to: { spLR: 'ps', spTB: 'ps#2', turn: 'qm3' } });
    const stations = [{ uid: 'ps' }, { uid: 'qm3' }, { uid: 'ps#2' }];
    const r = assignPattern(p, stations, new Map([['ps', { steps: [newStep('vorschnitt', 'v', 0)] }]]));
    expect(r.turn).toBe(true);
    expect(r.missing).toEqual([]);
    expect(r.procs.get('qm3')?.steps.map((x) => [x.kind, x.angle])).toEqual([['eindrehen', 90]]);
    expect(r.procs.get('ps')?.steps.map((x) => [x.kind, x.axis, x.width])).toEqual([['vorschnitt', 'seiten', 150]]);
    expect(r.procs.get('ps#2')?.steps.map((x) => [groupOf(x.kind), x.axis, x.width])).toEqual([['spaner', 'seiten', 200]]);
  });
  it('weitere Drehung im 2. Durchgang (0.365)', () => {
    const p = cleanPattern({ w: 150, h: 200, nu: 1, nv: 1, lr: [], tb: [], kerf: 4, to: { spLR: 'ps', spTB: 'ps#2', turn: 'qm3' }, turns: ['qm3#2', ''] });
    expect(p.turns).toEqual(['qm3#2']);
    const r = assignPattern(p, [{ uid: 'ps' }, { uid: 'qm3' }, { uid: 'ps#2' }, { uid: 'qm3#2' }], new Map([['ps', { steps: [newStep('vorschnitt', 'v', 0)] }]]));
    expect(r.missing).toEqual([]);
    expect(r.procs.get('qm3')?.steps.map((x) => [x.kind, x.angle])).toEqual([['eindrehen', 90]]);
    expect(r.procs.get('qm3#2')?.steps.map((x) => [x.kind, x.angle])).toEqual([['eindrehen', 90]]);
    expect(r.procs.get('ps#2')?.steps.map((x) => [groupOf(x.kind), x.width])).toEqual([['spaner', 200]]);
  });
});
