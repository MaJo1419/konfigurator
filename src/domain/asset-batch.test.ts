import { describe, expect, it } from 'vitest';
import { assignCodeTemplates, batchSampleRows, fileKey, planBatch, readNumber, type BatchCtx } from './asset-batch';
import type { Asset, FieldDef } from './catalog';

const fields: FieldDef[] = [
  { key: 'gewicht', label: 'Gewicht', type: 'number', unit: 'kg', sort: 1 },
  { key: 'farbe', label: 'Farbe', type: 'text', sort: 2 },
];
const asset = (id: string, name: string, wwSeite?: 'WWR' | 'WWL'): Asset => ({
  id, name, category: 'HM', type: 'ZD', description: '', price: 0, fields: {}, ngoIds: [], createdAt: 0, updatedAt: 0, ...(wwSeite ? { wwSeite } : {}),
});
const ctx = (o: Partial<BatchCtx> = {}): BatchCtx => ({
  assets: [asset('00001', 'VM10', 'WWR')],
  categories: [{ code: 'HM' }, { code: 'TR' }],
  types: [{ category: 'HM', code: 'ZD' }, { category: 'TR', code: 'RT' }],
  groupCategory: 'GR',
  ngoTemplates: [{ id: 'n1', name: 'VZO', ngos: [] }],
  codeTemplates: [{ id: 'c1', name: 'Zerspaner', parts: [], assets: ['00009'] }],
  fields,
  files: ['VM10_WWL.stp', 'Rollengang 3m.STEP', 'rest.stp'],
  category: 'HM', type: 'ZD', updateModels: false,
  ...o,
});

describe('Sammel-Import', () => {
  it('Zahlen wie aus Excel', () => {
    expect(readNumber('1.234,50')).toBe(1234.5);
    expect(readNumber('12 €')).toBe(12);
    expect(readNumber('1.500')).toBe(1500);
    expect(readNumber('2.5')).toBe(2.5);
    expect(readNumber('')).toBeUndefined();
    expect(readNumber('abc')).toBeNaN();
  });
  it('Dateiname vergleichen ohne Endung und Schreibweise', () => {
    expect(fileKey('C:\\x\\VM10_WWL.stp')).toBe(fileKey('vm10 wwl.STEP'));
  });
  it('plant neu, Datei aus Spalte oder per Name, Infofelder, Vorlagen', () => {
    const p = planBatch([
      ['Datei', 'Name', 'WW-Seite', 'Kurzzeichen', 'Kategorie', 'Maschinenart', 'Preis', 'NGO-Vorlage', 'Code-Vorlage', 'Gewicht (kg)', 'Farbe', 'Unbekannt'],
      ['vm10_wwl', 'VM10', 'L', 'ZD', '', '', '12.500,00', 'vzo', 'Zerspaner', '1.200', 'grün', 'x'],
      ['', 'Rollengang 3m', '', 'RT', 'TR', 'RT', '', '', '', '', '', ''],
      ['', 'Ohne Modell', '', 'XY', '', '', '', '', '', '', '', ''],
    ], ctx());
    expect(p.fileError).toBeUndefined();
    expect(p.count).toEqual({ neu: 3, ergaenzt: 0, skipped: 0, errors: 0, models: 2 });
    const [a, b, c] = p.rows;
    expect(a).toMatchObject({ name: 'VM10', ww: 'WWL', file: 'VM10_WWL.stp', price: 12500, ngoTemplate: 'n1', codeTemplate: 'c1', fields: { gewicht: 1200, farbe: 'grün' } });
    expect(b).toMatchObject({ file: 'Rollengang 3m.STEP', category: 'TR', type: 'RT' });
    expect(c.file).toBeUndefined();
    expect(p.unusedFiles).toEqual(['rest.stp']);
    expect(p.ignored).toEqual(['Unbekannt']);
  });
  it('vorhandene: übersprungen oder nur neues Modell', () => {
    const rows = [['Name', 'WW', 'Kurzzeichen', 'Datei'], ['VM10', 'WWR', 'ZD', 'rest.stp']];
    expect(planBatch(rows, ctx()).rows[0].status).toBe('übersprungen');
    const p = planBatch(rows, ctx({ updateModels: true }));
    expect(p.rows[0]).toMatchObject({ status: 'ergänzt', existingId: '00001', file: 'rest.stp' });
  });
  it('Fehler: Datei fehlt, Vorlage unbekannt, Zahl falsch, Kopfzeile', () => {
    const p = planBatch([
      ['Name', 'Kurzzeichen', 'Datei', 'NGO-Vorlage', 'Gewicht'],
      ['A', 'ZD', 'gibtsnicht.stp', '', ''],
      ['B', 'ZD', '', 'Quatsch', ''],
      ['C', 'ZD', '', '', 'schwer'],
    ], ctx());
    expect(p.count.errors).toBe(3);
    expect(planBatch([['Name'], ['A']], ctx()).fileError).toContain('Kurzzeichen');
  });
  it('Muster hat Infofelder als Spalten', () => {
    expect(batchSampleRows(fields)[0]).toContain('Gewicht (kg)');
  });
  it('Code-Vorlage zuordnen: Asset nur in einer Vorlage', () => {
    const r = assignCodeTemplates([{ id: 'c1', name: 'A', parts: [], assets: ['1'] }, { id: 'c2', name: 'B', parts: [], assets: [] }], [{ assetId: '1', templateId: 'c2' }]);
    expect(r.map((t) => t.assets)).toEqual([[], ['1']]);
  });
});
