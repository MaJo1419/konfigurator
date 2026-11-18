import { describe, expect, it } from 'vitest';
import { cleanProcSym, PROC_SYM_DEFAULT, symShown, alignedCoord, clipSeg, filterSegs, cropBox, gridFields, europeanSide, sheetAxes, VIEW_DIRS, dashArray, freeSpot, normalizeDrawing, rectAt, autoRot, rotateTop, autoTitle, autoViewCenter, bestScale, buildSheet, sheetFormat, SHEET_FORMATS, suggestSheet, titleRect, titleValues, viewFits, viewPath } from './drawing-sheet';

describe('Blattformate', () => {
  it('A4 bis A0 und A0 mit Überlänge bis +2000 in 250er Schritten', () => {
    expect(SHEET_FORMATS.map((f) => f.id)).toEqual(['A4', 'A3', 'A2', 'A1', 'A0', 'A0+250', 'A0+500', 'A0+750', 'A0+1000', 'A0+1250', 'A0+1500', 'A0+1750', 'A0+2000']);
    expect(sheetFormat('A0+2000')).toMatchObject({ w: 3189, h: 841 });
    expect(sheetFormat('unbekannt').id).toBe('A3');
  });
  it('Schriftkopf unten rechts im Rahmen', () => {
    expect(titleRect(sheetFormat('A3'))).toEqual({ x: 230, y: 229, w: 180, h: 58 });
  });
});

describe('Maßstab', () => {
  const line = { minX: -1000, minY: 0, maxX: 1000, maxY: 20000 }; // 2 × 20 m
  it('größter Maßstab, der passt', () => {
    expect(bestScale(sheetFormat('A3'), line)).toBe(100);
    expect(viewFits(sheetFormat('A3'), line, 50)).toBe(false);
    expect(bestScale(sheetFormat('A3'), { minX: 0, minY: 0, maxX: 300, maxY: 190 })).toBe(1);
  });
  it('Vorschlag: kleinstes Blatt mit mindestens 1:100', () => {
    expect(suggestSheet(line)).toEqual({ format: 'A3', scale: 100 });
    expect(suggestSheet({ minX: 0, minY: 0, maxX: 60000, maxY: 3000 })).toEqual({ format: 'A1', scale: 100 });
  });
  it('Ansicht mittig über dem Schriftkopf', () => {
    const c = autoViewCenter(sheetFormat('A3'), { w: 100, h: 50 });
    expect(c.x).toBe(215);
    expect(c.y + 25).toBeLessThan(titleRect(sheetFormat('A3')).y);
  });
});

describe('Schriftkopf', () => {
  it('automatisch aus den Verkaufs-Infos, von Hand geändert gewinnt', () => {
    const auto = autoTitle('Linie 1', [
      { key: 'customer', label: 'Kunde', value: 'Holz AG' },
      { key: 'ort', label: 'Standort', value: 'Ulm' },
      { key: 'layout', label: 'Layoutnummer', value: 'L-77' },
      { key: 'ver', label: 'Version', value: '3' },
      { key: 'tse', label: 'TSE', value: 'Basti' },
      { key: 'tsm', label: 'TSM', value: 'Max' },
      { key: 'speed', label: 'Geschwindigkeit', value: '120 m/min' },
      { key: 'woodMin', label: 'Min Holz', value: '1.000 mm' },
      { key: 'woodMax', label: 'Max Holz', value: '6.000 mm' },
    ], new Date(2026, 10, 13));
    expect(auto).toMatchObject({ customer: 'Holz AG', site: 'Ulm', plant: 'Linie 1', layout: 'L-77', version: '3', date: '13.11.2026',
      drawnBy: 'Basti', tsm: 'Max', speed: '120 m/min', woodMin: '1.000 mm', woodMax: '6.000 mm' });
    const v = titleValues(auto, { customer: 'Holz GmbH', site: '  ' });
    expect(v.customer).toBe('Holz GmbH');
    expect(v.site).toBe('Ulm');
    expect(v.drawnBy).toBe('Basti');
  });
});

describe('SVG', () => {
  it('Draufsicht: Y nach oben, Maßstab, Linien zusammenhängend', () => {
    const segs = new Float32Array([0, 0, 1000, 0, 1000, 0, 1000, 500]);
    const p = viewPath(segs, { minX: 0, minY: 0, maxX: 1000, maxY: 500 }, 100);
    expect(p).toBe('M-5 2.5L5 2.5L5 -2.5');
  });
  it('Blatt mit Rahmen, Schriftkopf, Ansichten, Beschriftung und Freitext', () => {
    const f = sheetFormat('A3');
    const s = buildSheet({ format: f, scale: 100,
      views: [{ id: 'v1', title: 'Draufsicht', center: { x: 200, y: 120 }, size: { w: 10, h: 5 }, paths: [{ d: 'M0 0L1 1', color: '#000000' }, { d: 'M2 2L3 3', color: '#dc2626' }], hiddenPaths: [{ d: 'M0 1L1 0', color: '#000000' }],
        legend: [{ color: '#dc2626', text: 'Zuführung' }],
        line: { w: 0.35, dash: 'dashdot' }, hiddenW: 0.18, marks: [{ x: 0, y: 0, text: 'RT1', kind: 'tag' }, { x: 2, y: 0, text: '3', kind: 'pos' }] }],
      texts: [{ id: 't1', x: 30, y: 30, text: 'Hallo\nWelt', size: 5 }],
      title: { customer: 'A & B', site: '', plant: 'Linie', layout: '', version: '', date: '', drawnBy: '', speed: '120 m/min', woodMin: '', woodMax: '', tsm: 'Max' }, appVersion: '0.132', sheet: { no: 2, of: 3 } });
    expect(s.svg).toContain('viewBox="0 0 420 297"');
    expect(s.svg).toContain('A &amp; B');
    expect(s.lines).not.toContain('<text');
    expect(s.lines).toContain('stroke-dasharray="3 0.75"'); // verdeckt: 12d 3d, mindestens wie 0,25
    expect(s.lines).toContain('<circle');
    expect(s.lines).toContain('<path d="M2 2L3 3" stroke="#dc2626"');
    expect(s.texts.some((t) => t.text === 'Zuführung')).toBe(true);
    expect(s.texts.some((t) => t.text === '1:100')).toBe(true);
    expect(s.texts.some((t) => t.text === 'Draufsicht  1:100')).toBe(true);
    expect(s.texts.find((t) => t.text === 'RT1')).toMatchObject({ halo: true, bold: true });
    expect(s.texts.some((t) => t.text === '2 / 3')).toBe(true);
    expect(s.texts.some((t) => t.text === '120 m/min')).toBe(true);
    expect(s.texts.some((t) => t.text === 'TSM')).toBe(true);
    expect(s.texts.filter((t) => t.text === 'Hallo' || t.text === 'Welt').map((t) => t.y)).toEqual([30, 37]);
  });
  it('0.244 verschobenes Kurzzeichen: Schrift an neuer Lage, Hinweislinie zur Maschine, im PDF und ziehbar am Bildschirm', () => {
    const s = buildSheet({ format: sheetFormat('A3'), scale: 100,
      views: [{ id: 'v1', title: 'Draufsicht', center: { x: 200, y: 120 }, size: { w: 10, h: 5 }, paths: [], hiddenPaths: [],
        line: { w: 0.35, dash: 'solid' }, hiddenW: 0.18,
        marks: [{ x: 0, y: -20, text: 'RT1', kind: 'tag', uid: 'a', at: { x: 0, y: 0 } }, { x: 5, y: 0, text: 'SE1', kind: 'tag', uid: 'b' }] }],
      texts: [], title: {} as never, appVersion: 'x' });
    expect(s.texts.find((t) => t.text === 'RT1')!.y).toBeCloseTo(120 - 20 + 1.05);
    expect(s.lines).toContain('<line x1="0" y1="0" x2="0" y2="-18"');
    expect(s.svg).toContain('data-mark="a"');
    expect(s.svg).toContain('data-mark="b"');
    // nicht verschoben: keine Hinweislinie
    expect(s.lines.match(/stroke-width="0.18"\/><circle/g)?.length).toBe(1);
  });
});

describe('Ausrichtung', () => {
  it('Förderrichtung nach rechts: (X, Y) → (Y, −X), lange Seite waagrecht', () => {
    const r = rotateTop(new Float32Array([1, 2, 3, 4]), { minX: 0, minY: 0, maxX: 10, maxY: 100 }, 90);
    expect([...r.segs]).toEqual([2, -1, 4, -3]);
    expect(r.box).toEqual({ minX: 0, minY: -10, maxX: 100, maxY: -0 });
    expect(autoRot({ minX: 0, minY: 0, maxX: 10, maxY: 100 })).toBe(90);
    expect(autoRot({ minX: 0, minY: 0, maxX: 100, maxY: 10 })).toBe(0);
  });
});

describe('Ansichten (0.132)', () => {
  it('alte Zeichnung (0.131) wird übernommen', () => {
    const d = normalizeDrawing({ format: 'A2', scale: 50, view: { x: 100, y: 80 }, rot: 90, title: { customer: 'X' } }, 'anl1')!;
    expect(d.pages).toHaveLength(1);
    expect(d.pages[0]).toMatchObject({ format: 'A2', scale: 50 });
    expect(d.pages[0].views).toHaveLength(1);
    expect(d.pages[0].views[0]).toMatchObject({ kind: 'top', x: 100, y: 80, rot: 90, labels: 'none', hidden: false });
    expect(d.pages[0].texts).toEqual([]);
    expect(normalizeDrawing(null, 'x')).toBeNull();
  });
  it('freier Platz neben der ersten Ansicht, nicht auf dem Schriftkopf', () => {
    const f = sheetFormat('A3');
    const first = rectAt({ x: 215, y: 100 }, { w: 300, h: 80 });
    const c = freeSpot(f, { w: 300, h: 40 }, [first]);
    const r = rectAt(c, { w: 300, h: 40 });
    expect(r.y >= first.y + first.h + 12 || r.y + r.h <= first.y - 12).toBe(true);
  });
  it('Strichmuster', () => {
    expect(dashArray('solid', 0.35)).toBeNull();
    expect(dashArray('dashed', 0.25)).toBe('3 0.75');
  });
});

describe('Schnitte (0.134)', () => {
  it('Blickrichtung, Ebene und Achsen', async () => {
    const m = await import('./drawing-sheet');
    expect(m.sectionBasis({ axis: 'y', pos: 3000, dir: 1, letter: 'A', parent: 'v1' })).toEqual({ d: [0, 1, 0], u: [0, 0, 1], clip: 3000 });
    expect(m.sectionBasis({ axis: 'x', pos: 500, dir: -1, letter: 'A', parent: 'v1' }).clip).toBe(-500);
    expect(m.sectionBasis({ axis: 'z', pos: 1000, dir: 1, letter: 'A', parent: 'v1' })).toEqual({ d: [0, 0, -1], u: [0, 1, 0], clip: -1000 });
    // Draufsicht gedreht (Förderrichtung nach rechts): rechts = +Y, oben = −X
    const a = m.sheetAxes(m.VIEW_DIRS.top, 90);
    expect(a.r).toEqual([0, 1, 0]);
    expect(a.u.map((x) => x + 0)).toEqual([-1, 0, 0]);
    expect(m.axisOf([0, -1, 0])).toEqual({ axis: 'y', sign: -1 });
    expect(m.nextLetter(['A', 'B'])).toBe('C');
    expect(m.viewLabel('section', { axis: 'y', pos: 0, dir: 1, letter: 'B', parent: 'v1' })).toBe('Schnitt B–B');
  });
  it('Schnittmarke mit Pfeilen und Buchstaben an beiden Enden', async () => {
    const { cutMarkSvg } = await import('./drawing-sheet');
    const r = cutMarkSvg({ id: 's', a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, dir: { x: 1, y: 0 }, letter: 'A' });
    expect(r.texts.map((t) => t.text)).toEqual(['A', 'A']);
    expect(r.texts.every((t) => t.x > 0)).toBe(true);
    expect(r.lines).toContain('stroke-dasharray');
  });
});

describe('Europäische Projektion (0.136)', () => {
  const ax = (k: keyof typeof VIEW_DIRS, rot: 0 | 90 = 0) => sheetAxes(VIEW_DIRS[k], rot);
  it('Draufsicht unter der Vorderansicht, Seitenansicht von links rechts daneben', () => {
    expect(europeanSide(ax('front'), ax('top'), VIEW_DIRS.top.d)).toEqual({ side: 'below', axis: 'x', proper: true });
    expect(europeanSide(ax('front'), ax('left'), VIEW_DIRS.left.d)).toEqual({ side: 'right', axis: 'y', proper: true });
    expect(europeanSide(ax('front'), ax('right'), VIEW_DIRS.right.d)).toEqual({ side: 'left', axis: 'y', proper: true });
    // gegenüberliegende Ansicht ist kein Nachbar
    expect(europeanSide(ax('front'), ax('back'), VIEW_DIRS.back.d)).toBeNull();
  });
  it('Draufsicht mit Förderrichtung nach rechts: Seitenansicht rechts darüber', () => {
    expect(europeanSide(ax('top', 90), ax('right'), VIEW_DIRS.right.d)).toEqual({ side: 'above', axis: 'x', proper: true });
    expect(europeanSide(ax('top', 90), ax('front'), VIEW_DIRS.front.d)).toBeNull();
  });
  it('gleicher Weltpunkt liegt auf einer Linie (auch bei anderem Maßstab)', () => {
    // A: Mitte x=100, Kastenmitte 5000 mm; B (1:50) Kastenmitte 4000 mm → B-Mitte so, dass Welt 5000 bei x=100 liegt
    const xB = alignedCoord('x', 100, 5000, 4000, 1, 50);
    expect(xB + (5000 - 4000) / 50).toBeCloseTo(100);
    const yB = alignedCoord('y', 80, 1000, 1500, 1, 100);
    expect(yB - (1000 - 1500) / 100).toBeCloseTo(80);
  });
});

describe('0.140 Formate und Feldeinteilung (DIN EN ISO 216 / 5457)', () => {
  it('Endformate stimmen', () => {
    const d = Object.fromEntries(SHEET_FORMATS.map((f) => [f.id, [f.w, f.h]]));
    expect(d.A4).toEqual([210, 297]);
    expect(d.A3).toEqual([420, 297]);
    expect(d.A2).toEqual([594, 420]);
    expect(d.A1).toEqual([841, 594]);
    expect(d.A0).toEqual([1189, 841]);
    expect(d['A0+2000']).toEqual([3189, 841]);
  });
  it('Felder 50 mm ab Blattmitte, Anzahl wie in der Norm', () => {
    const n = (id: string) => { const g = gridFields(sheetFormat(id)); return [g.cols.length, g.rows.length]; };
    expect(n('A4')).toEqual([4, 6]);
    expect(n('A3')).toEqual([8, 6]);
    expect(n('A2')).toEqual([12, 8]);
    expect(n('A1')).toEqual([16, 12]);
    expect(n('A0')).toEqual([24, 16]);
    const g = gridFields(sheetFormat('A3'));
    expect(g.xTicks).toContain(210);
    expect(g.yTicks).toContain(148.5);
    expect(g.rows.map((r) => r.label).join('')).toBe('ABCDEF');
    // Überlänge: Felder laufen weiter
    expect(gridFields(sheetFormat('A0+2000')).cols.length).toBeGreaterThan(60);
  });
});

describe('0.221 Ausblenden und Ausschnitt', () => {
  const box = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  it('schneidet Strecken auf den Kasten zu', () => {
    expect(clipSeg(-50, 50, 150, 50, box)).toEqual([0, 50, 100, 50]);
    expect(clipSeg(10, 10, 20, 20, box)).toEqual([10, 10, 20, 20]);
    expect(clipSeg(-10, -10, -5, -5, box)).toBeNull();
  });
  it('blendet Besitzer aus und schneidet zu', () => {
    const segs = new Float32Array([0, 0, 200, 0, 10, 10, 20, 10, -50, 50, 50, 50]);
    const owners = new Uint16Array([0, 1, 2]);
    const r = filterSegs(segs, owners, ['a', 'b', 'bg:x'], new Set(['b']), box);
    expect([...r.owners]).toEqual([0, 2]);
    expect([...r.segs]).toEqual([0, 0, 100, 0, 0, 50, 50, 50]);
  });
  it('Ausschnitt nur innerhalb der Ansicht, ganze Ansicht = keiner', () => {
    expect(cropBox(box, { minX: -10, minY: 20, maxX: 50, maxY: 200 })).toEqual({ minX: 0, minY: 20, maxX: 50, maxY: 100 });
    expect(cropBox(box, { minX: -10, minY: -10, maxX: 200, maxY: 200 })).toBeUndefined();
    expect(cropBox(box, undefined)).toBeUndefined();
  });
});

describe('Prozesssymbol-Einstellung (0.234)', () => {
  it('alte Einträge (0.233, ab Nullpunkt) werden auf „mittig über der Maschine“ gesetzt, Größe/Farbe bleiben', () => {
    expect(cleanProcSym({ x: -1500, y: 0, z: 0, size: 20, color: '#000000' })).toEqual({ ...PROC_SYM_DEFAULT, size: 20, color: '#000000' });
  });
  it('neue Einträge bleiben', () => {
    expect(cleanProcSym({ x: 10, y: 20, z: 300, size: 8, at: 'top' })).toEqual({ x: 10, y: 20, z: 300, size: 8, at: 'top' });
  });
});

describe('Prozesssymbole je Ansicht (0.235)', () => {
  it('Standard: Draufsicht/Seiten ja, Vorder-/Rückansicht nein, eigene Wahl gewinnt, altes noSym = aus', () => {
    expect(symShown({ kind: 'top' })).toBe(true);
    expect(symShown({ kind: 'right' })).toBe(true);
    expect(symShown({ kind: 'front' })).toBe(false);
    expect(symShown({ kind: 'front', sym: true })).toBe(true);
    expect(symShown({ kind: 'top', noSym: true })).toBe(false);
  });
});
