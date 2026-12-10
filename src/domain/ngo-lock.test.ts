import { describe, expect, it } from 'vitest';
import { defaultChoices, itemNgoSet, ngoIsLocked, ngoSurcharge, selectedChoice, selectedChoices, snapshotNgos, type Asset, type Ngo } from './catalog';

const multi: Extract<Ngo, { kind: 'choice' }> = {
  id: 'n1', name: 'Vertikale Walzen', kind: 'choice', multi: true, choices: [
    { id: 'v', label: 'V', surcharge: 100, isDefault: true },
    { id: 'va', label: 'VA', surcharge: 200 },
    { id: '2v', label: '2V', surcharge: 300 },
  ],
};
const single: Extract<Ngo, { kind: 'choice' }> = {
  id: 'n2', name: 'Motor', kind: 'choice', choices: [
    { id: 'm4', label: '4 kW', surcharge: 0, isDefault: true },
    { id: 'm5', label: '5,5 kW', surcharge: 50 },
  ],
};
const base: Asset = { id: '00100', category: 'HM', type: 'PS', name: 'VZO 460-460-4', description: '', price: 0, fields: {}, ngoIds: ['n1', 'n2'], ngoTemplate: 't', createdAt: 0, updatedAt: 0 };
const src = { types: [], ngoTemplates: [{ id: 't', name: 'VZO', ngos: [multi, single] }] };

describe('0.440 mehrere Standards + Sperre je Maschine', () => {
  it('eigene Standards (mehrere) ersetzen die der Vorlage', () => {
    const a = { ...base, ngoDefaultSets: { n1: ['va', '2v'] } };
    expect(defaultChoices(multi, a).map((c) => c.id)).toEqual(['va', '2v']);
    expect(defaultChoices(multi, { ...base, ngoDefaultSets: { n1: [] } })).toEqual([]);
    expect(defaultChoices(multi, base).map((c) => c.id)).toEqual(['v']);
  });
  it('gesperrt: Auswahl der Position zählt nicht, Standard gilt fest', () => {
    const a = { ...base, ngoDefaultSets: { n1: ['va', '2v'] }, ngoDefaults: { n2: 'm5' }, ngoLocked: ['n1', 'n2'] };
    expect(ngoIsLocked(multi, a)).toBe(true);
    expect(selectedChoices(multi, ['v'], a).map((c) => c.id)).toEqual(['va', '2v']);
    expect(ngoSurcharge(multi, ['v'], a)).toBe(500);
    expect(selectedChoice(single, 'm4', a)?.id).toBe('m5');
    expect(selectedChoices(multi, ['v'], base).map((c) => c.id)).toEqual(['v']); // offen = frei
  });
  it('Kopie in der Anlage merkt sich Sperre und Standards', () => {
    const a = { ...base, ngoDefaultSets: { n1: ['va', '2v'] }, ngoLocked: ['n1'] };
    const copy = snapshotNgos(a, src);
    const set = itemNgoSet({ ngo: copy }, a, src);
    const n1 = set.ngos.get('n1')!; const n2 = set.ngos.get('n2')!;
    expect(ngoIsLocked(n1, set.owner)).toBe(true);
    expect(ngoIsLocked(n2, set.owner)).toBe(false);
    expect(n1.kind === 'choice' && selectedChoices(n1, ['v'], set.owner).map((c) => c.id)).toEqual(['va', '2v']);
    // entsperrt und neu aus Katalog → Sperre fällt weg
    const again = snapshotNgos({ ...a, ngoLocked: [] }, { ...src, ngoTemplates: [{ id: 't', name: 'VZO', ngos: copy.ngos }] });
    expect(again.ngos.some((n) => n.kind === 'choice' && n.locked)).toBe(false);
  });
});

describe('0.445 Reihenfolge wie in der Vorlage', () => {
  it('Überschriften und Bausteine folgen der Vorlage, nicht dem Zuordnen', async () => {
    const { ngoOrder } = await import('./catalog');
    expect(ngoOrder(['n2', 'x', 'n1'], [{ id: 'n1' }, { id: 'n2' }])).toEqual(['n1', 'n2', 'x']);
    const a = { ...base, ngoIds: ['n2', 'n1'] };
    expect(catalogSetIds(a)).toEqual(['n1', 'n2']);
    const copy = snapshotNgos(a, src);
    expect(copy.ngos.map((n) => n.id)).toEqual(['n1', 'n2']);
    // alte Kopie in falscher Reihenfolge, Bausteine vertauscht
    const old = { ...copy, ngos: [...copy.ngos].reverse().map((n) => (n.kind === 'choice' ? { ...n, choices: [...n.choices].reverse() } : n)) };
    const set = itemNgoSet({ ngo: old }, a, src);
    expect(set.owner.ngoIds).toEqual(['n1', 'n2']);
    const n1 = set.ngos.get('n1')!;
    expect(n1.kind === 'choice' && n1.choices.map((ch) => ch.id)).toEqual(['v', 'va', '2v']);
  });
});
function catalogSetIds(a: Asset): string[] { return itemNgoSet({}, a, src).owner.ngoIds; }
