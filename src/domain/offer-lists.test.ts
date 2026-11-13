import { describe, expect, it } from 'vitest';
import type { Asset, FieldDef, Ngo, NgoTemplate, ProjectItem } from './catalog';
import { buildOffer, offerHead } from './offer';
import { infoLists } from './offer-lists';

const fields: FieldDef[] = [
  { key: 'kw', label: 'Motorleistung', type: 'number', unit: 'kW', sort: 10 },
  { key: 'schmier', label: 'Schmierstellen', type: 'number', sort: 20 },
  { key: 'farbe', label: 'Farbe', type: 'text', sort: 30 },
  { key: 'leer', label: 'Leer', type: 'number', sort: 40 },
];
const motoren: Ngo = {
  id: 'mot', name: 'Motoren', kind: 'choice',
  choices: [
    { id: 'a', label: 'Motor 4 kW\nIE3', surcharge: 0, fields: { kw: 4 } },
    { id: 'b', label: 'Motor 5,5 kW', surcharge: 300, fields: { kw: 5.5 } },
  ],
};
const zentral: Ngo = { id: 'zs', name: 'Zentralschmierung', kind: 'bool', surcharge: 100, fields: { schmier: -6 } };
const tpl: NgoTemplate = { id: 't', name: 'M', ngos: [motoren, zentral] };
const asset = (id: string, f: Asset['fields'], extra: Partial<Asset> = {}): Asset => ({
  id, category: 'HM', type: 'PS', name: `M${id}`, kurz: 'ZD', description: '', price: 1000, fields: f,
  ngoIds: ['mot', 'zs'], ngoDefaults: { mot: 'a' }, ngoTemplate: 't', createdAt: 0, updatedAt: 0, ...extra,
});
const cat = {
  assets: [
    asset('00001', { kw: 11, schmier: 8, farbe: 'RAL 7035' }),
    asset('00002', { schmier: 4 }),
    asset('00003', {}, { kurz: 'GR', ngoIds: [], ngoTemplate: undefined, components: [{ assetId: '00002', qty: 2 }] }),
  ],
  fields,
  ngoTemplates: [tpl],
  categories: [{ code: 'HM', name: 'Hauptmaschinen', sort: 1 }],
  types: [{ id: 'HM-PS', category: 'HM', code: 'PS', name: 'Profilspaner' }],
};
const items: ProjectItem[] = [
  { uid: 'p1', assetId: '00001', selections: { mot: 'b', zs: true } },
  { uid: 'p2', assetId: '00002', selections: {} },
  { uid: 'p3', assetId: '00003', selections: {} },
];

describe('Technische Listen (0.129)', () => {
  const offer = buildOffer(items, cat);
  it('je Infofeld mit Werten eine Liste, leere fallen weg', () => {
    expect(infoLists(offer, items, cat).map((l) => l.key)).toEqual(['kw', 'schmier', 'farbe']);
  });
  it('Maschine und gewählte Optionen zählen gleichwertig, Gruppen summieren ihre Bestandteile', () => {
    const [kw, schmier] = infoLists(offer, items, cat);
    expect(kw.rows.map((r) => [r.pos, r.option, r.value])).toEqual([
      ['010', '', 11], ['010', 'Motoren: Motor 5,5 kW', 5.5], ['020', 'Motoren: Motor 4 kW', 4],
    ]);
    expect(kw.total).toBe(20.5);
    expect(schmier.rows.map((r) => r.value)).toEqual([8, -6, 4, 8]);
    expect(schmier.total).toBe(14);
  });
  it('Werte, die der Admin nach dem Platzieren einträgt, kommen aus dem Katalog', () => {
    const snap: ProjectItem = { uid: 'p1', assetId: '00001', selections: { mot: 'b' },
      ngo: { ngos: [{ ...motoren, choices: motoren.choices.map(({ fields: _f, ...c }) => c) }], defaults: {}, at: 0 } };
    const o = buildOffer([snap], cat);
    expect(infoLists(o, [snap], cat)[0].rows.map((r) => r.value)).toEqual([11, 5.5]);
  });
  it('Zwischensummen je Bereich', () => {
    const areas = [{ id: 'a1', name: 'Zuführung', color: '#ff0000' }, { id: 'a2', color: '#00ff00' }];
    const its = items.map((it, i) => ({ ...it, area: i === 0 ? 'a1' : 'a2' }));
    const kw = infoLists(offer, its, cat, areas)[0];
    expect(kw.sections?.map((s) => [s.title, s.total])).toEqual([['Zuführung', 16.5], ['Bereich 2', 4]]);
  });
});

describe('Kopfdaten (0.129)', () => {
  it('Kunde + Standort, Layoutnummer, Zeilen mit Wert', () => {
    const h = offerHead('Linie 1', { customer: 'Holz AG', layout: 'L-4711', speed: 120, extra: { ort: 'Wien' } },
      [{ key: 'ort', label: 'Standort', type: 'text', sort: 1 }], null);
    expect(h.title).toBe('Holz AG · Wien');
    expect(h.layout).toBe('L-4711');
    expect(h.rows).toContainEqual({ label: 'Geschwindigkeit', value: '120 m/min' });
    expect(offerHead('Linie 1', undefined, [], null).title).toBe('Linie 1');
  });
});

describe('je Stück (0.130)', () => {
  it('Anzahl × kW je Motor = gesamt, ohne Anzahl 1 Stück', () => {
    const f: FieldDef[] = [
      { key: 'anz', label: 'Anzahl Motoren', type: 'number', sort: 10 },
      { key: 'kw', label: 'Motorleistung', type: 'number', unit: 'kW', sort: 20, per: 'anz' },
    ];
    const m: Ngo = { id: 'mot', name: 'Motoren', kind: 'choice', choices: [{ id: 'a', label: '2 x 200 kW', surcharge: 0, fields: { anz: 2, kw: 200 } }] };
    const c = { ...cat, fields: f, ngoTemplates: [{ id: 't', name: 'M', ngos: [m] }],
      assets: [asset('00001', { kw: 11 }), asset('00002', {}, { ngoIds: [], ngoTemplate: undefined, components: [{ assetId: '00001', qty: 3 }] })] };
    const its: ProjectItem[] = [{ uid: 'p1', assetId: '00001', selections: {} }, { uid: 'p2', assetId: '00002', selections: {} }];
    const kw = infoLists(buildOffer(its, c), its, c).find((l) => l.key === 'kw')!;
    expect(kw.perLabel).toBe('Anzahl Motoren');
    expect(kw.rows.map((r) => [r.option, r.qty, r.each, r.value])).toEqual([
      ['', 1, 11, 11], ['Motoren: 2 x 200 kW', 2, 200, 400], ['', 3, 11, 33],
    ]);
    expect(kw.total).toBe(444);
  });
});
