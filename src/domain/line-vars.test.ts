import { describe, expect, it } from 'vitest';
import type { LineFieldDef } from './catalog';
import { layoutFields } from './line-layout';
import { bumpVersion, computeAutoValues, lineVersion, unknownVars, versionField } from './line-vars';

const own: LineFieldDef[] = [
  { key: 'version', label: 'Version', type: 'number', sort: 10 },
  { key: 'bez', label: 'Bezeichnung', type: 'auto', template: '{Layoutnummer}-V{Version}', sort: 20 },
  { key: 'voll', label: 'Komplett', type: 'auto', template: '{Bezeichnung} · {kunde}', sort: 30 },
];

describe('Variablen in den Verkaufs-Infos', () => {
  const fields = layoutFields({ items: [
    { id: 'n', kind: 'field', ref: 'name', template: '{Kunde} {Bezeichnung}' },
    { id: 'l', kind: 'field', ref: 'layout' },
    { id: 'c', kind: 'field', ref: 'customer' },
    { id: 'v', kind: 'field', ref: 'version' },
    { id: 'b', kind: 'field', ref: 'bez' },
    { id: 'k', kind: 'field', ref: 'voll' },
  ] }, own);

  it('setzt Werte ein, auch über mehrere Stufen und für feste Felder', () => {
    const v = computeAutoValues(fields, { layout: 'L4711', customer: 'Muster', version: 2 });
    expect(v.bez).toBe('L4711-V2');
    expect(v.voll).toBe('L4711-V2 · Muster');
    expect(v.name).toBe('Muster L4711-V2');
  });

  it('leere Werte bleiben leer, unbekannte Variablen bleiben sichtbar', () => {
    expect(computeAutoValues(fields, {}).bez).toBe('-V');
    expect(unknownVars('{Layoutnummer}-{Versoin}', fields)).toEqual(['Versoin']);
  });

  it('Kreise brechen ab', () => {
    const loop: LineFieldDef[] = [
      { key: 'a', label: 'A', type: 'auto', template: 'x{B}', sort: 1 },
      { key: 'b', label: 'B', type: 'auto', template: 'y{A}', sort: 2 },
    ];
    const v = computeAutoValues(layoutFields(null, loop), {});
    expect(v.a).toBe('xy{?}');
  });

  it('Version weiterzählen', () => {
    expect(bumpVersion(2)).toBe(3);
    expect(bumpVersion('V01')).toBe('V02');
    expect(bumpVersion('A.9')).toBe('A.10');
    expect(bumpVersion('neu')).toBe('neu');
    expect(versionField(fields)?.key).toBe('version');
  });

  it('Version für die Knopfleiste oben (0.326)', () => {
    const layout = { items: [{ id: 'l', kind: 'field' as const, ref: 'layout' }, { id: 'v', kind: 'field' as const, ref: 'version' }] };
    expect(lineVersion({ layout: 'L1', extra: { version: 3 } }, own, layout)).toBe('3');
    expect(lineVersion({ layout: 'L1' }, own, layout)).toBe('');
    expect(lineVersion(undefined, own, layout)).toBe('');
  });
});
