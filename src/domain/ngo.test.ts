import { describe, expect, it } from 'vitest';
import { assetNgos, bestTemplate, nameMatches, catalogNgoSet, defaultChoice, defaultNgoValue, firstLine, itemNgoSet, itemPrice, ngoSurcharge, snapshotNgos, type Ngo } from './catalog';

const motoren: Extract<Ngo, { kind: 'choice' }> = {
  id: 'ngo-mot', name: 'Motoren', kind: 'choice',
  choices: [
    { id: 'a', label: 'Motor 4 kW\nIE3', surcharge: 0 },
    { id: 'b', label: 'Motor 5,5 kW', surcharge: 100, info: 'Maschine A' },
    { id: 'c', label: 'Motor 5,5 kW', surcharge: 250, info: 'Maschine B, mit Anbauteilen' },
  ],
};

describe('NGO mit globaler Liste', () => {
  it('Standard ohne Wahl bei der Maschine = erster angebotener', () => {
    expect(defaultChoice(motoren, { ngoChoices: { 'ngo-mot': ['c'] } })?.id).toBe('c');
  });
  it('Standard wird bei der Maschine gewählt', () => {
    expect(defaultNgoValue(motoren, { ngoChoices: { 'ngo-mot': ['a', 'b'] }, ngoDefaults: { 'ngo-mot': 'b' } })).toBe('b');
  });
  it('gleiche Bezeichnung, eigener Preis je Eintrag', () => {
    expect(ngoSurcharge(motoren, 'b', { ngoChoices: { 'ngo-mot': ['b'] } })).toBe(100);
    expect(ngoSurcharge(motoren, 'c', { ngoChoices: { 'ngo-mot': ['c'] } })).toBe(250);
  });
  it('nicht angebotener Eintrag zählt wie der Standard', () => {
    expect(ngoSurcharge(motoren, 'c', { ngoChoices: { 'ngo-mot': ['a', 'b'] } })).toBe(0);
  });
  it('neue Einträge erscheinen nicht automatisch bei der Maschine', () => {
    expect(defaultChoice(motoren, { ngoChoices: { 'ngo-mot': [] } })).toBeUndefined();
  });
  it('erste Zeile', () => expect(firstLine('\nMotor 4 kW\nIE3')).toBe('Motor 4 kW'));
});

describe('NGO-Vorlage je Maschinenart (0.087)', () => {
  const a = { id: '1', category: 'FT', type: 'VZO', name: 'x', description: '', price: 1000, fields: {}, ngoIds: ['ngo-mot'],
    ngoChoices: { 'ngo-mot': ['a', 'b'] }, createdAt: 0, updatedAt: 0 };
  const tpl = { ...motoren, choices: motoren.choices.map((c) => ({ ...c, isDefault: c.id === 'b' })) };
  const c = { types: [{ id: 'FT-VZO', category: 'FT', code: 'VZO', name: 'Vorzone', ngos: [tpl] }] };
  it('Standard-Haken der Vorlage gilt ohne eigenen Standard', () => {
    expect(defaultChoice(tpl, a)?.id).toBe('b');
  });
  it('Kopie beim Platzieren: nur angebotene Einträge, Preise eingefroren', () => {
    const snap = snapshotNgos(a, c);
    const n = snap.ngos[0] as Extract<Ngo, { kind: 'choice' }>;
    expect(n.choices.map((x) => x.id)).toEqual(['a', 'b']);
    expect(snap.defaults['ngo-mot']).toBe('b');
    tpl.choices[1].surcharge = 999; // spätere Änderung im Katalog
    const set = itemNgoSet({ ngo: snap }, a, c);
    expect(itemPrice(a, {}, new Map(), set)).toBe(1100);
    expect(itemPrice(a, {}, new Map(), catalogNgoSet(a, c))).toBe(1999);
  });
});

describe('NGO-Vorlage mit eigenem Namen (0.090)', () => {
  const tpls = [{ id: 't1', name: 'VZO', ngos: [motoren] }, { id: 't2', name: 'VZO-L', ngos: [] }];
  it('passt über den Maschinennamen, längster Name gewinnt', () => {
    expect(nameMatches('vzo', 'CSMK VZO 2000')).toBe(true);
    expect(bestTemplate('VZO-L 3000', tpls)?.id).toBe('t2');
    expect(bestTemplate('Se 1500', tpls)).toBeUndefined();
  });
  it('NGO kommen aus der zugeordneten Vorlage', () => {
    const a = { category: 'FT', type: 'X', ngoTemplate: 't1' };
    expect(assetNgos(a, { types: [], ngoTemplates: tpls })[0].id).toBe('ngo-mot');
  });
});
