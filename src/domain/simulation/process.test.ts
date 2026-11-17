import { describe, expect, it } from 'vitest';
import { area, centroid, cleanProcess, ejected, itemProcess, moveTime, newStep, poseAfter, sections, type ProcessStep } from './process';

const ext = (pts: [number, number][], i: number) => [Math.min(...pts.map((p) => p[i])), Math.max(...pts.map((p) => p[i]))].map((v) => Math.round(v));

describe('Bearbeitung', () => {
  const steps: ProcessStep[] = [
    newStep('vorschnitt', 'a', 500),            // Flächen links/rechts, 200 breit
    newStep('eindrehen', 'b', 800),
    { ...newStep('nachschnitt', 'c', 1200), width: 160 },
    newStep('seitenware', 'd', 2000),           // je Seite ein 25-mm-Brett
    newStep('nachschnittsaege', 'e', 2500),     // Hauptware in 2 Teile
  ];
  const s = sections(steps, 400);
  it('roh ist rund mit Rinde, ein Stück', () => {
    expect(s[0]).toMatchObject({ round: true, bark: true, chips: 0 });
    expect(s[0].pieces).toHaveLength(1);
  });
  it('Vorschnittspaner: zwei parallele Flächen, Rest = Späne', () => {
    expect(ext(s[1].pieces[0].pts, 0)).toEqual([-100, 100]);
    expect(s[1].round).toBe(false);
    expect(s[1].chips).toBeGreaterThan(0);
  });
  it('Eindrehen 90° + Nachschnittspaner → Kantholz 160 breit × 200 hoch', () => {
    const p = s[3].pieces[0].pts;
    expect(ext(p, 0)).toEqual([-80, 80]);
    expect(ext(p, 1)).toEqual([-100, 100]);
  });
  it('Seitenwaresäge trennt je Seite ein Brett ab, Nachschnittsäge teilt die Hauptware', () => {
    expect(s[4].pieces.filter((p) => p.kind === 'side')).toHaveLength(2);
    expect(s[5].pieces.filter((p) => p.kind === 'board')).toHaveLength(2);
    // 0.161: Schnittfugen (Standard 4 mm) werden zu Spänen
    const total = s[5].pieces.reduce((t, p) => t + area(p.pts), 0);
    expect(total).toBeLessThan(s[3].pieces.reduce((t, p) => t + area(p.pts), 0));
    expect(s[5].chips).toBeGreaterThan(s[3].chips);
  });
  it('Profilieren lässt in der Brett-Zone nur die Brettbreite stehen', () => {
    const r = sections([newStep('vorschnitt', 'a', 0), { ...newStep('profilieren', 'b', 1), boards: [{ t: 25, w: 80 }] }], 400)[2];
    const outer = r.pieces.filter((p) => ext(p.pts, 0)[1] > 75 || ext(p.pts, 0)[0] < -75);
    expect(outer).toHaveLength(2);
    for (const p of outer) expect(ext(p.pts, 1)).toEqual([-40, 40]);
  });
  it('mehrere Seitenbretter mit eigener Dicke und Höhe (außen → innen)', () => {
    const r = sections([newStep('vorschnitt', 'a', 0),
      { ...newStep('profilieren', 'b', 1), boards: [{ t: 20, w: 60 }, { t: 30, w: 120 }] },
      { ...newStep('seitenware', 'c', 2), boards: [{ t: 20 }, { t: 30 }] }], 400);
    const right = r[3].pieces.filter((p) => p.kind === 'side' && ext(p.pts, 0)[0] >= 0)
      .map((p) => [ext(p.pts, 0), ext(p.pts, 1)]).sort((a, b) => b[0][0] - a[0][0]);
    expect(right).toEqual([[[80, 100], [-30, 30]], [[46, 76], [-60, 60]]]); // 4 mm Fuge dazwischen
    expect(r[3].pieces.filter((p) => p.kind === 'side')).toHaveLength(4);
  });
  it('ältere Einträge (count × thick) gelten weiter', () => {
    const r = sections([newStep('vorschnitt', 'a', 0), { id: 'c', kind: 'seitenware', at: 1, count: 2, thick: 25 }], 400);
    expect(r[2].pieces.filter((p) => p.kind === 'side')).toHaveLength(4);
  });
  it('Reihenfolge nach Lage der Werkzeugebene', () => {
    const r = sections([{ ...newStep('nachschnitt', 'b', 900), width: 100 }, newStep('entrinden', 'a', 100)], 400);
    expect(r[1].round).toBe(true);
    expect(r[1].bark).toBe(false);
  });
  it('bereinigt gespeicherte Werte', () => {
    expect(cleanProcess({ steps: [{ id: 'x', kind: 'unbekannt', at: 1 }, { id: 'y', kind: 'eindrehen', at: '300', angle: 900 }] }))
      .toEqual({ steps: [{ id: 'y', kind: 'eindrehen', at: 300, angle: 360 }] });
    expect(cleanProcess(undefined)).toBeUndefined();
    // je Position: leere Liste = bewusst keine Bearbeitung
    expect(cleanProcess({ steps: [] })).toBeUndefined();
    expect(cleanProcess({ steps: [] }, true)).toEqual({ steps: [] });
  });
  it('Position: eigene Werte vor Katalog', () => {
    const cat = { steps: [newStep('entrinden', 'a', 100)] };
    expect(itemProcess(undefined, cat)).toBe(cat);
    expect(itemProcess({ steps: [] }, cat)).toEqual({ steps: [] });
  });
  it('Abtransport wirft gewählte Seitenbretter ab (von außen gezählt), Rest läuft mit', () => {
    const base = [newStep('vorschnitt', 'a', 0), { ...newStep('seitenware', 'b', 1), boards: [{ t: 20 }, { t: 30 }] }];
    const all = sections([...base, newStep('abtransport', 'c', 2)], 400);
    expect(all[3].pieces.filter((p) => p.kind === 'side')).toHaveLength(0);
    expect(all[3].chips).toBe(all[2].chips);
    const right1 = sections([...base, { ...newStep('abtransport', 'c', 2), pick: 'rechts' as const, nr: 1 }], 400);
    const sides = right1[3].pieces.filter((p) => p.kind === 'side');
    expect(sides).toHaveLength(3);
    // das äußerste rechte Brett (80…100) ist weg
    expect(sides.some((p) => ext(p.pts, 0)[1] === 100)).toBe(false);
  });
  it('Bewegungen: Dauer und Lage', () => {
    expect(moveTime({ kind: 'quer', d: 1000, v: 60 })).toBeCloseTo(1);
    const ms = [{ kind: 'fallen' as const, d: 300, v: 18 }, { kind: 'kippen' as const, d: 90, v: 2 }, { kind: 'laengs' as const, d: -6000, v: 60 }];
    expect(poseAfter(ms, 0.5)).toMatchObject({ up: -150, tilt: 0 });
    expect(poseAfter(ms, 2)).toMatchObject({ up: -300, tilt: 45 });
    expect(poseAfter(ms, 100)).toMatchObject({ up: -300, tilt: 90, ahead: -6000 });
    expect(poseAfter([{ kind: 'quer', d: 1000, dir: 'links' }], 100)).toMatchObject({ out: 0, right: -1000 });
  });
  it('bereinigt Abtransport', () => {
    const c = cleanProcess({ steps: [{ id: 'x', kind: 'abtransport', at: 5, pick: 'quatsch', moves: [{ kind: 'fallen', d: '200' }, { kind: 'fliegen', d: 1 }] }] });
    expect(c?.steps[0]).toEqual({ id: 'x', kind: 'abtransport', at: 5, pick: 'alle', moves: [{ kind: 'fallen', d: 200 }] });
  });
  it('Schnittfuge je Säge (0.161)', () => {
    const base = [{ ...newStep('vorschnitt', 'a', 0), width: 300 }, { ...newStep('nachschnitt', 'b', 1), axis: 'obenunten' as const, width: 200 }];
    const xs = (kerf: number) => sections([...base, { ...newStep('nachschnittsaege', 'c', 2), count: 2, kerf }], 600)[3]
      .pieces.filter((p) => p.kind === 'board').map((p) => ext(p.pts, 0)).sort((x, y) => x[0] - y[0]);
    expect(xs(0).flat().map((v) => v + 0)).toEqual([-150, 0, 0, 150]);
    expect(xs(10)).toEqual([[-150, -5], [5, 150]]);
    expect(cleanProcess({ steps: [{ id: 'x', kind: 'seitenware', at: 0, kerf: 3.5 }] })?.steps[0].kerf).toBe(3.5);
    expect(newStep('horizontal', 'h', 0).kerf).toBe(4);
  });
  it('Nachschnittsäge: Maß je Stück und Tiefe', () => {
    const base = [{ ...newStep('vorschnitt', 'a', 0), width: 300 }, { ...newStep('nachschnitt', 'b', 1), axis: 'obenunten' as const, width: 200 }];
    // senkrecht: 100 + 80 + Rest 120
    const a = sections([...base, { ...newStep('nachschnittsaege', 'c', 2), sizes: [100, 80] }], 600);
    expect(a[3].pieces.filter((p) => p.kind === 'board').map((p) => ext(p.pts, 0)).sort((x, y) => x[0] - y[0])).toEqual([[-150, -50], [-46, 34], [38, 150]]); // je 4 mm Fuge
    // erst senkrecht in 3, dann waagrecht in 2 – aber nur die äußeren Stiele (je Seite 1)
    const b = sections([...base, { ...newStep('nachschnittsaege', 'c', 2), count: 3 }, { ...newStep('horizontal', 'd', 3), count: 2, depthN: 1 }], 600);
    expect(b[4].pieces.filter((p) => p.kind === 'board')).toHaveLength(5);
    // Tiefe in mm: 60 mm von jeder Seite erreicht nur die äußeren Stiele (Mitte bei ±100)
    const c = sections([...base, { ...newStep('nachschnittsaege', 'c', 2), count: 3 }, { ...newStep('horizontal', 'd', 3), count: 2, depth: 60 }], 600);
    expect(c[4].pieces.filter((p) => p.kind === 'board')).toHaveLength(5);
  });
  it('0.185: Fallen je Teil / auf eine Höhe bleibt beim Bereinigen', () => {
    const c = cleanProcess({ steps: [{ id: 'x', kind: 'abtransport', at: 0, moves: [
      { kind: 'fallen', d: 300, fall: 'je', ds: [500, '200', 'x'] }, { kind: 'fallen', d: 100, fall: 'ebene' }, { kind: 'quer', d: 5, fall: 'je' }] }] } as never)!;
    const ms = c.steps[0].moves!;
    expect(ms[0]).toMatchObject({ fall: 'je', ds: [500, 200, 300] });
    expect(ms[1].fall).toBe('ebene');
    expect(ms[2].fall).toBeUndefined();
  });
  it('0.188: schräg fördern – Neigung bei Quer/Längs', () => {
    const up = poseAfter([{ kind: 'quer', d: 1000, a: 45 }], Infinity);
    expect(up.out).toBeCloseTo(1000, 6);
    expect(up.up).toBeCloseTo(1000, 6);
    const down = poseAfter([{ kind: 'laengs', d: 2000, a: -30 }], Infinity);
    expect(down.ahead).toBeCloseTo(2000, 6);
    expect(down.up).toBeCloseTo(-2000 * Math.tan(Math.PI / 6), 6);
    // Tempo entlang der Bahn: 45° braucht √2-mal so lang
    expect(moveTime({ kind: 'quer', d: 1000, a: 45, v: 60 })).toBeCloseTo(Math.SQRT2, 6);
    const c = cleanProcess({ steps: [{ id: 'x', kind: 'abtransport', at: 0, moves: [{ kind: 'quer', d: 5, a: 200 }, { kind: 'fallen', d: 5, a: 20 }, { kind: 'laengs', d: 5, a: 0 }] }] } as never)!;
    const ms = c.steps[0].moves!;
    expect(ms[0].a).toBe(80);
    expect(ms[1].a).toBeUndefined();
    expect(ms[2].a).toBeUndefined();
  });
  it('0.192: Abtransport auch für die Hauptware', () => {
    const base = [{ ...newStep('vorschnitt', 'v', 0), width: 200 }, { ...newStep('nachschnitt', 'n', 1), axis: 'obenunten' as const, width: 200 },
      { ...newStep('seitenware', 's', 2), boards: [{ t: 25 }], kerf: 0 }, { ...newStep('nachschnittsaege', 'z', 3), count: 2, kerf: 0 }];
    const st = sections(base, 400);
    const last = st[st.length - 1];
    const mainIdx = last.pieces.map((p, j) => (p.kind === 'side' ? -1 : j)).filter((j) => j >= 0);
    expect(mainIdx).toHaveLength(2);
    const tr = (pick: string, nr?: number) => ejected(last, { ...newStep('abtransport', 't', 4), pick, ...(nr ? { nr } : {}) } as ProcessStep);
    expect(tr('haupt')).toEqual(mainIdx);
    expect(tr('haupt', 1)).toHaveLength(1);
    expect(tr('gesamt')).toHaveLength(last.pieces.length);
    expect(tr('alle').every((j) => last.pieces[j].kind === 'side')).toBe(true);
    // nach dem Abtransport der Hauptware bleiben nur die Seitenbretter im Stamm
    const after = sections([...base, { ...newStep('abtransport', 't', 4), pick: 'haupt' as const }], 400);
    expect(after[after.length - 1].pieces.every((p) => p.kind === 'side')).toBe(true);
  });
  it('0.193: mehrere Teile auswählen (z. B. beide äußeren von drei Stielen)', () => {
    const base = [{ ...newStep('vorschnitt', 'v', 0), width: 240 }, { ...newStep('nachschnitt', 'n', 1), axis: 'obenunten' as const, width: 200 },
      { ...newStep('nachschnittsaege', 'z', 3), count: 3, kerf: 0 }];
    const last = sections(base, 400).at(-1)!;
    const main = last.pieces.map((p, j) => [j, p] as const).filter(([, p]) => p.kind !== 'side');
    expect(main).toHaveLength(3);
    const tr = (nrs: number[]) => ejected(last, { ...newStep('abtransport', 't', 4), pick: 'haupt', nrs } as ProcessStep);
    const out = tr([1, 3]);
    expect(out).toHaveLength(2);
    const xs = out.map((j) => centroid(last.pieces[j].pts)[0]).sort((a, b) => a - b);
    expect(xs[0]).toBeLessThan(-50);
    expect(xs[1]).toBeGreaterThan(50);
    const c = cleanProcess({ steps: [{ id: 't', kind: 'abtransport', at: 0, nr: 2, nrs: [3, '1', 3, 99, 'x'] }] } as never)!;
    expect(c.steps[0].nrs).toEqual([1, 3]);
    expect(c.steps[0].nr).toBeUndefined();
  });
});

describe('0.197: Grenze je Funktion', () => {
  it('cleanProcess behält max nur bei Sägen, overMax meldet zu viel', async () => {
    const { overMax } = await import('./process');
    const c = cleanProcess({ steps: [{ ...newStep('seitenware', 's', 0), max: 1, boards: [{ t: 25 }, { t: 20 }] }, { ...newStep('vorschnitt', 'v', 0), max: 3 } as ProcessStep] })!;
    expect(c.steps[0].max).toBe(1);
    expect(c.steps[1].max).toBeUndefined();
    expect(overMax(c.steps[0])).toContain('2 Bretter je Seite');
    expect(overMax({ ...c.steps[0], max: 2 })).toBeNull();
  });
});

describe('0.199: Grenze kommt immer aus dem Katalog', () => {
  it('eigene Werte der Anlage bekommen max der Katalog-Funktion (id, sonst Art+Seite), eigenes max zählt nicht', () => {
    const cat = { steps: [{ ...newStep('seitenware', 'c1', 0), max: 2 }, { ...newStep('nachschnittsaege', 'c2', 100), max: 3 }] };
    const own = { steps: [{ ...newStep('seitenware', 'c1', 0), max: 5 }, { ...newStep('nachschnittsaege', 'x', 100) }, { ...newStep('profilieren', 'p', 50), max: 4 }] };
    const r = itemProcess(own, cat)!;
    expect(r.steps.map((s) => s.max)).toEqual([2, 3, undefined]);
    expect(itemProcess(undefined, cat)).toBe(cat);
  });
});
