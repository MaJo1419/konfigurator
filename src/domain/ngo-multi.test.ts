import { describe, expect, it } from 'vitest';
import { defaultNgoValue, ngoSurcharge, selectedChoices, snapshotNgos, type Asset, type Ngo } from './catalog';
import { accessories } from './offer';
import { buildCode, itemInput } from './machine-code';

const ngo: Extract<Ngo, { kind: 'choice' }> = {
  id: 'n1', name: 'Überwachung', kind: 'choice', multi: true, choices: [
    { id: 'std', label: 'Standard', surcharge: 0, isDefault: true },
    { id: 'me', label: 'Höhenüberwachung', surcharge: 500, kurz: 'Me' },
    { id: 'ls', label: 'Lichtschranke', surcharge: 200, kurz: 'Ls' },
  ],
};
const asset: Asset = { id: '00001', category: 'HM', type: 'PS', name: 'VZO', kurz: 'VZO', description: '', price: 1000, fields: {}, ngoIds: ['n1'], ngoTemplate: 't', createdAt: 0, updatedAt: 0 };
const src = { types: [], ngoTemplates: [{ id: 't', name: 'VZO', ngos: [ngo] }] };

describe('0.435 NGO mehrere wählbar', () => {
  it('Standard = alle mit Std.-Haken, Auswahl als Liste', () => {
    expect(defaultNgoValue(ngo)).toEqual(['std']);
    expect(selectedChoices(ngo, ['ls', 'me']).map((c) => c.id)).toEqual(['me', 'ls']); // Reihenfolge der Vorlage
    expect(selectedChoices(ngo, [])).toEqual([]);
    expect(selectedChoices(ngo, 'me').map((c) => c.id)).toEqual(['me']); // alter Einzelwert
    expect(ngoSurcharge(ngo, ['me', 'ls'])).toBe(700);
  });
  it('Angebot: eine Zeile je Baustein', () => {
    const set = { ngos: new Map([[ngo.id, ngo]]), owner: asset };
    const acc = accessories({ n1: ['std', 'me', 'ls'] }, set);
    expect(acc.map((a) => [a.text, a.price])).toEqual([['Standard', 0], ['Höhenüberwachung', 500], ['Lichtschranke', 200]]);
  });
  it('Kopie in der Anlage behält Standard, Maschinencode reiht Kürzel hintereinander', () => {
    const copy = snapshotNgos(asset, src);
    const c = copy.ngos[0];
    expect(c.kind === 'choice' && c.choices.filter((x) => x.isDefault).map((x) => x.id)).toEqual(['std']);
    const it0 = { uid: 'u', assetId: '00001', selections: { n1: ['me', 'ls'] }, ngo: copy } as never;
    const tpl = { parts: [{ id: 's', kind: 'sep' as const, text: '-' }, { id: 'p', kind: 'ngo' as const, name: 'Überwachung' }] };
    expect(buildCode(tpl, itemInput(it0, asset, src))).toBe('VZO-MeLs');
    const it1 = { ...(it0 as object), selections: {} } as never;
    expect(buildCode(tpl, itemInput(it1, asset, src))).toBe('VZO');
  });
});
