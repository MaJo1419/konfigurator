import { describe, expect, it } from 'vitest';
import { cleanExtras, cleanRates, extraLines, extrasTotal } from './offer-extras';

describe('Montage/Elektrik (0.431)', () => {
  it('rechnet pauschal x % vom Mechanik-Angebot', () => {
    const l = extraLines({ montage: 'pct', elektrik: 'calc' }, { montagePct: 8, elektrikPct: 12 }, 100_000);
    expect(l).toEqual([{ key: 'montage', label: 'Montage', pct: 8, amount: 8000 }]);
    expect(extrasTotal(extraLines({ montage: 'pct', elektrik: 'pct' }, { montagePct: 8, elektrikPct: 12.5 }, 1234.56))).toBeCloseTo(98.76 + 154.32, 2);
  });
  it('räumt Eingaben auf', () => {
    expect(cleanRates({ montagePct: '7,5', elektrikPct: -3 })).toEqual({ montagePct: 7.5, elektrikPct: 0 });
    expect(cleanExtras({ montage: 'x', fracht: 'calc' })).toEqual({ montage: 'none', elektrik: 'none', fracht: 'calc' });
  });
});
