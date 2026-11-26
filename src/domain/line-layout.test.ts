import { describe, expect, it } from 'vitest';
import type { LineFieldDef } from './catalog';
import { cleanLineLayout, defaultLineLayout, layoutFields, resolveLineLayout, unusedLineFields } from './line-layout';

const own: LineFieldDef[] = [
  { key: 'tsm', label: 'TSM', type: 'select', options: ['A'], sort: 10 },
  { key: 'tpm', label: 'TPM', type: 'select', options: [], sort: 20 },
];

describe('Linien-Layout', () => {
  it('Standard: feste Felder, eigene Felder vor der Höhe', () => {
    const keys = layoutFields(null, own).map((f) => f.key);
    expect(keys).toEqual(['name', 'ww', 'layout', 'customer', 'speed', 'kind', 'woodMax', 'woodMin', 'diaMax', 'tsm', 'tpm', 'z', 'floorT', 'beamH']);
    expect(defaultLineLayout(own).items.find((i) => i.ref === 'name')?.wide).toBe(true);
  });

  it('Reihenfolge, Überschrift, Trennlinie, umbenanntes festes Feld', () => {
    const e = resolveLineLayout({ items: [
      { id: 'h', kind: 'heading', label: 'Kunde' },
      { id: 'a', kind: 'field', ref: 'customer', label: 'Endkunde' },
      { id: 'd', kind: 'divider' },
      { id: 'b', kind: 'field', ref: 'name' },
      { id: 'c', kind: 'field', ref: 'tsm' },
    ], heights: true }, own);
    expect(e.map((x) => x.kind)).toEqual(['heading', 'field', 'divider', 'field', 'field']);
    const c = e[1];
    expect(c.kind === 'field' && c.field.label).toBe('Endkunde');
    expect(c.kind === 'field' && c.field.base).toBe('Kunde');
  });

  it('Name fehlt nie, gelöschte Felder und doppelte fallen weg', () => {
    const keys = layoutFields({ items: [
      { id: 'a', kind: 'field', ref: 'gibtsnicht' },
      { id: 'b', kind: 'field', ref: 'tsm' },
      { id: 'c', kind: 'field', ref: 'tsm' },
    ], heights: true }, own).map((f) => f.key);
    expect(keys).toEqual(['name', 'tsm']);
  });

  it('nicht verwendete Felder', () => {
    const u = unusedLineFields({ items: [{ id: 'a', kind: 'field', ref: 'name' }, { id: 'b', kind: 'field', ref: 'tsm' }] }, own).map((f) => f.key);
    expect(u).toContain('tpm');
    expect(u).toContain('z');
    expect(u).not.toContain('name');
    expect(u).not.toContain('tsm');
  });

  it('säubern: leere Bezeichnung weg, tote Verweise weg', () => {
    const l = cleanLineLayout([
      { id: 'a', kind: 'field', ref: 'name', label: '  ', wide: true },
      { id: 'b', kind: 'field', ref: 'weg' },
      { id: 'c', kind: 'heading', label: ' Maße ' },
    ], own);
    expect(l.items).toEqual([{ id: 'a', kind: 'field', ref: 'name', wide: true }, { id: 'c', kind: 'heading', label: 'Maße' }]);
  });

  it('0.309: Oberkante Sägeboden, Höhe Sägeboden und Höhe Stahlträger kommen in alte Layouts hinter z', () => {
    const f = layoutFields({ items: [{ id: 'a', kind: 'field', ref: 'name' }, { id: 'z', kind: 'field', ref: 'z', label: 'Höhe Sägeboden' }, { id: 'b', kind: 'field', ref: 'tsm' }] }, own);
    expect(f.map((x) => x.key)).toEqual(['name', 'z', 'floorT', 'beamH', 'tsm']);
    expect(f.map((x) => x.label)).toEqual(['Name der Anlage', 'Oberkante Sägeboden', 'Höhe Sägeboden', 'Höhe Stahlträger', 'TSM']);
    // im Designer entfernt → bleibt weg
    expect(layoutFields(cleanLineLayout([{ id: 'a', kind: 'field', ref: 'name' }], own), own).map((x) => x.key)).toEqual(['name']);
  });
});
