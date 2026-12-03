import { describe, expect, it } from 'vitest';
import { cleanTypeGaps, duplicateRows, typeNames, typeOffers, typeRelation } from './type-gaps';

const gaps = cleanTypeGaps([{ from: 'VZO', to: 'DV', gap: '800' }, { from: 'ZD', to: 'VZO', gap: 500 }, { from: 'VZO', to: 'DV', gap: 1 }, { from: '', to: 'X', gap: 1 }]);
const vorne = { name: 'Vorne', source: 'auto' };
const ye = { name: 'YE', source: 'ins' };

describe('0.392 Typ-Abstände', () => {
  it('bereinigt: leere weg, doppeltes Paar nur einmal', () => {
    expect(gaps).toEqual([{ from: 'VZO', to: 'DV', gap: 800 }, { from: 'ZD', to: 'VZO', gap: 500 }]);
    expect(duplicateRows([{ from: 'A', to: 'B' }, { from: 'A', to: 'C' }, { from: 'A ', to: 'B' }])).toEqual([2]);
  });
  it('vorwärts an Vorne: YE der neuen im Abstand', () => {
    expect(typeRelation({ name: 'VZO 460-460' }, vorne, { name: 'DV 1' }, gaps)).toMatchObject({ own: 'YE', gap: 800, reverse: false });
    expect(typeRelation({ name: 'VZO 460' }, vorne, { name: 'Ar 2' }, gaps)).toBeNull();
    expect(typeRelation({ name: 'VZO 460' }, { name: 'Vorne', source: 'hand' }, { name: 'DV' }, gaps)).toBeNull();
  });
  it('rückwärts an YE: Vorne der neuen im Abstand', () => {
    expect(typeRelation({ name: 'DV 1' }, ye, { name: 'VZO 460' }, gaps)).toMatchObject({ own: 'Vorne', gap: 800, reverse: true });
    expect(typeRelation({ name: 'VZO 460' }, ye, { name: 'ZD 3' }, gaps)).toMatchObject({ own: 'Vorne', gap: 500 });
  });
  it('Typen und Angebote', () => {
    expect(typeNames([{ name: 'VZO 1' }, { name: 'DV' }, { name: 'VZO 2' }])).toEqual(['DV', 'VZO']);
    expect(typeOffers('VZO', gaps)).toEqual({ behind: [gaps[0]], before: [gaps[1]] });
  });
});
