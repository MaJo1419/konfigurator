import { describe, expect, it } from 'vitest';
import { bomColumns, bomLines, bomTable, newBomCfg, normalizeBom, posRange, type BomRow } from './drawing-bom';
import { bomRect, buildSheet, normalizeDrawing, sheetFormat, titleRect } from './drawing-sheet';

const row = (i: number, name: string, extra: Partial<BomRow> = {}): BomRow => ({
  uid: `u${i}`, pos: String(i * 10).padStart(3, '0'), tag: `RT${i}`, name, type: 'Fördertechnik · Rollgang', specs: '', acc: '',
  area: '', price: 1000, fields: {}, same: name, ...extra,
});

describe('Stückliste', () => {
  it('fasst Positionsnummern zusammen', () => {
    expect(posRange(['010', '020', '030', '050'])).toBe('010–030, 050');
    expect(posRange(['010', '030'])).toBe('010, 030');
  });

  it('Zeilen einzeln oder zusammengefasst mit Menge', () => {
    const rows = [row(1, 'Rollgang'), row(2, 'Rollgang'), row(3, 'Hubtisch'), row(4, 'Rollgang')];
    const cfg = { ...newBomCfg(), notes: { u1: 'Bestand' } };
    expect(bomLines(rows, cfg)).toHaveLength(4);
    const m = bomLines(rows, { ...cfg, merge: true });
    expect(m).toHaveLength(2);
    expect(m[0].cells).toMatchObject({ pos: '010, 020, 040', qty: '3', tag: 'RT1, RT2, RT4', note: 'Bestand', price: '3.000 €' });
    expect(m[1].cells.qty).toBe('1');
  });

  it('Infofelder als Spalten vor Preis und Info', () => {
    const keys = bomColumns([{ key: 'kw', label: 'Motorleistung' }]).map((c) => c.key);
    expect(keys.indexOf('f:kw')).toBeGreaterThan(keys.indexOf('area'));
    expect(keys.indexOf('f:kw')).toBeLessThan(keys.indexOf('price'));
  });

  it('Tabelle: nur gewählte Spalten, freie Spalte breit genug, lange Namen gekürzt', () => {
    const rows = [row(1, 'Rollgang', { fields: { kw: '5,5 kW' } }), row(2, 'X'.repeat(200))];
    const t = bomTable(rows, [{ key: 'kw', label: 'Motorleistung' }], { ...newBomCfg(), cols: ['pos', 'name', 'f:kw', 'note'], noteTitle: 'Bemerkung' });
    expect(t.cols.map((c) => c.key)).toEqual(['pos', 'name', 'f:kw', 'note']);
    expect(t.cols[3].label).toBe('Bemerkung');
    expect(t.cols[3].w).toBeGreaterThanOrEqual(35);
    expect(t.cols[1].w).toBeLessThanOrEqual(75);
    expect(t.lines[1].cells[1].endsWith('…')).toBe(true);
    expect(t.cols[2].right).toBe(true);
    expect(t.h).toBeCloseTo(t.headH + 2 * t.rowH);
  });

  it('liegt standardmäßig rechts über dem Schriftkopf und erscheint im SVG', () => {
    const f = sheetFormat('A3');
    const t = bomTable([row(1, 'Rollgang')], [], newBomCfg());
    const r = bomRect(f, t, { x: null, y: null });
    const tb = titleRect(f);
    expect(r.x + r.w).toBeCloseTo(tb.x + tb.w);
    expect(r.y + r.h).toBeCloseTo(tb.y);
    const s = buildSheet({ format: f, scale: 100, views: [], texts: [], title: {} as never, appVersion: '0.135', bom: { table: t, at: { x: r.x, y: r.y } } });
    expect(s.svg).toContain('data-bom="1"');
    expect(s.lines).toContain('data-bom="1"');
    expect(s.texts.some((x) => x.text === 'Stückliste')).toBe(true);
    expect(s.texts.some((x) => x.text === 'Rollgang')).toBe(true);
    expect(s.texts.filter((x) => x.text === '1').some((x) => (x.right ?? 0) > 0)).toBe(true);
  });

  it('ausgeschlossene Maschinen fehlen, gezogene Breite gilt', () => {
    const rows = [row(1, 'Rollgang'), row(2, 'Hubtisch')];
    const t = bomTable(rows, [], { ...newBomCfg(), exclude: ['u1'], widths: { name: 50, tag: 2 } });
    expect(t.lines).toHaveLength(1);
    expect(t.lines[0].cells).toContain('Hubtisch');
    expect(t.cols.find((c) => c.key === 'name')!.w).toBe(50);
    expect(t.cols.find((c) => c.key === 'tag')!.w).toBe(5);
  });

  it('wird mitgespeichert und gelesen', () => {
    expect(normalizeBom(null)).toBeUndefined();
    expect(normalizeBom({ cols: ['pos'], size: 99 })).toMatchObject({ on: true, cols: ['pos'], size: 2.5, x: null });
    const d = normalizeDrawing({ format: 'A3', scale: 100, views: [], bom: { on: false, cols: ['name'] } }, 'p1');
    expect(d?.pages[0].bom).toMatchObject({ on: false, cols: ['name'], widths: {}, exclude: [] });
    expect(normalizeDrawing({ format: 'A3', scale: 100, views: [] }, 'p1')?.pages[0].bom).toBeUndefined();
  });
});
