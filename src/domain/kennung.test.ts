import { describe, expect, it } from 'vitest';
import { formatAssetNr, kennung, type Asset } from './catalog';

const a = (p: Partial<Asset>) => ({ id: '00001', type: 'PS', name: '', description: '', ...p } as Asset);

describe('kennung', () => {
  it('Nummer, Kurzzeichen, Name, Werkzeugwechselseite – ohne Info', () => {
    expect(kennung(a({ kurz: 'ZD', name: 'VM10', wwSeite: 'WWR' }))).toBe('00001-ZD-VM10-WWR');
    expect(kennung(a({ id: '00145', kurz: 'Zv', name: 'VZO 760-760-5', wwSeite: 'WWL', description: 'vor CSMK 285/266' })))
      .toBe('00145-Zv-VZO 760-760-5-WWL');
  });
  it('lässt leere Teile weg', () => {
    expect(kennung(a({ id: '00050', kurz: 'SE', name: 'SEA' }))).toBe('00050-SE-SEA');
  });
  it('Nummer 5-stellig', () => {
    expect(formatAssetNr(1)).toBe('00001');
    expect(formatAssetNr(146)).toBe('00146');
  });
});
