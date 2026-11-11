import { describe, expect, it } from 'vitest';
import type { Asset, AssetType, Ngo } from './catalog';
import { migrateNgosToTypes } from './ngo-migration';

const mot: Ngo = { id: 'mot', name: 'Motoren', kind: 'choice', choices: [
  { id: 'a', label: 'Motor 4 kW', surcharge: 0 },
  { id: 'b', label: 'Motor 5,5 kW', surcharge: 100 },
  { id: 'c', label: 'Motor 7,5 kW', surcharge: 300 },
] };
const lack: Ngo = { id: 'lack', name: 'Sonderlack', kind: 'bool', surcharge: 50 };
const asset = (id: string, type: string, p: Partial<Asset>): Asset => ({
  id, category: 'FT', type, name: id, description: '', price: 0, fields: {}, ngoIds: [], createdAt: 0, updatedAt: 0, ...p,
});
const types: AssetType[] = [
  { id: 'FT-VZO', category: 'FT', code: 'VZO', name: 'Vorzone' },
  { id: 'FT-SE', category: 'FT', code: 'SE', name: 'Seitenführung' },
];

describe('NGO-Umstellung auf Maschinenarten', () => {
  const out = migrateNgosToTypes(types, [
    asset('1', 'VZO', { ngoIds: ['mot'], ngoChoices: { mot: ['a', 'b'] }, ngoDefaults: { mot: 'b' } }),
    asset('2', 'VZO', { ngoIds: ['mot', 'lack'], ngoChoices: { mot: ['b'] } }),
    asset('3', 'SE', { ngoIds: [] }),
  ], [mot, lack]);
  const vzo = out[0].ngos!;
  it('nur benutzte NGO und Einträge kommen in die Vorlage', () => {
    expect(vzo.map((n) => n.id)).toEqual(['mot', 'lack']);
    const m = vzo[0] as Extract<Ngo, { kind: 'choice' }>;
    expect(m.choices.map((c) => c.id)).toEqual(['a', 'b']);
  });
  it('Standard-Haken = häufigster Standard', () => {
    const m = vzo[0] as Extract<Ngo, { kind: 'choice' }>;
    expect(m.choices.find((c) => c.isDefault)?.id).toBe('b');
  });
  it('Maschinenart ohne NGO bekommt leere Vorlage', () => expect(out[1].ngos).toEqual([]));
  it('schon umgestellte Arten bleiben', () => {
    const done = { ...types[0], ngos: [] };
    expect(migrateNgosToTypes([done], [], [mot])[0]).toBe(done);
  });
});
