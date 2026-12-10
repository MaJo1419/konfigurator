import { describe, expect, it } from 'vitest';
import { accessories, offerLabel } from './offer';
import type { Asset, Ngo } from './catalog';

describe('0.444 Angebotstext je Baustein', () => {
  it('Angebotstext ersetzt die Bezeichnung, leer = Bezeichnung', () => {
    expect(offerLabel({ label: 'Gestell 4 WP', offerText: 'Gestell für 4 Walzenpaare\nverstärkt' })).toBe('Gestell für 4 Walzenpaare\nverstärkt');
    expect(offerLabel({ label: 'Gestell 4 WP', offerText: '  ' })).toBe('Gestell 4 WP');
  });
  it('accessories nutzt den Angebotstext', () => {
    const n: Ngo = { id: 'g', name: 'Gestell', kind: 'choice', choices: [{ id: 'a', label: 'intern', offerText: 'fürs Angebot', surcharge: 100, isDefault: true }] };
    const owner = { ngoIds: ['g'] } as Pick<Asset, 'ngoIds'>;
    const acc = accessories({}, { ngos: new Map([['g', n]]), owner });
    expect(acc.map((a) => a.text)).toEqual(['fürs Angebot']);
  });
});
