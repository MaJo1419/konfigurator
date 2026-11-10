import { describe, expect, it } from 'vitest';
import type { Asset, Ngo, ProjectItem } from './catalog';
import { buildOffer, posNumber } from './offer';

const motoren: Ngo = {
  id: 'mot', name: 'Motoren', kind: 'choice',
  choices: [
    { id: 'a', label: 'Motor 4 kW\r\nIE3', surcharge: 0, info: 'intern' },
    { id: 'b', label: 'Motor 5,5 kW', surcharge: 300, info: 'GEHEIM' },
  ],
};
const asset = (id: string, price: number, extra: Partial<Asset> = {}): Asset => ({
  id, category: 'HM', type: 'PS', name: `M${id}`, kurz: 'ZD', description: '', price, fields: {},
  ngoIds: ['mot'], ngoDefaults: { mot: 'a' }, createdAt: 0, updatedAt: 0, ...extra,
});
const cat = {
  assets: [asset('00001', 1000, { wwSeite: 'WWR' }), asset('00002', 500)],
  ngos: [motoren],
  categories: [{ code: 'HM', name: 'Hauptmaschinen', sort: 1 }],
  types: [{ id: 'HM-PS', category: 'HM', code: 'PS', name: 'Profilspaner' }],
};

describe('Angebot', () => {
  it('Positionsnummern 010, 020 …', () => {
    expect([0, 1, 9, 99].map(posNumber)).toEqual(['010', '020', '100', '1000']);
  });
  it('Preise je Position und Summe, Zubehör ohne Info', () => {
    const items: ProjectItem[] = [
      { uid: 'p1', assetId: '00001', selections: { mot: 'b' } },
      { uid: 'x', assetId: '99999', selections: {} },
      { uid: 'p2', assetId: '00002', selections: {} },
    ];
    const o = buildOffer(items, cat);
    expect(o.missing).toBe(1);
    expect(o.positions.map((p) => [p.pos, p.label, p.machinePrice, p.accessoryPrice, p.total])).toEqual([
      ['010', 'ZD1', 1000, 300, 1300],
      ['020', 'ZD2', 500, 0, 500],
    ]);
    expect(o.total).toBe(1800);
    expect(o.positions[0].subtitle).toBe('Hauptmaschinen · Profilspaner · Werkzeugwechsel rechts');
    expect(o.positions[1].accessories).toEqual([{ art: 'Motoren', text: 'Motor 4 kW\nIE3' }]);
    expect(JSON.stringify(o.positions.map((p) => p.accessories))).not.toMatch(/GEHEIM|intern/);
  });
  it('Positionsnummer von Hand kommt ins Angebot', () => {
    const items: ProjectItem[] = [
      { uid: 'p1', assetId: '00001', selections: {}, pos: '100' },
      { uid: 'p2', assetId: '00002', selections: {} },
    ];
    expect(buildOffer(items, cat).positions.map((p) => p.pos)).toEqual(['100', '110']);
  });
});

describe('Angebot nach Bereichen', () => {
  it('Überschrift, Spanne und Zwischensumme je Bereich', async () => {
    const { offerSections } = await import('./offer');
    const items: ProjectItem[] = [
      { uid: 'p1', assetId: '00002', selections: {}, area: 'a' },
      { uid: 'p2', assetId: '00002', selections: {}, area: 'b' },
      { uid: 'p3', assetId: '00002', selections: {}, area: 'a' },
    ];
    const areas = [{ id: 'a', name: 'Zuführung', color: '#0891b2' }, { id: 'b', color: '#7c3aed' }];
    const offer = buildOffer(items, cat);
    const s = offerSections(offer, items, areas);
    expect(s.map((x) => [x.title, x.range, x.positions.length])).toEqual([['Bereich 1 · Zuführung', '010, 030', 2], ['Bereich 2', '020', 1]]);
    expect(s[0].total + s[1].total).toBe(offer.total);
  });
});
