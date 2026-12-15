import { describe, expect, it } from 'vitest';
import { taggedTitle } from './env-badge';

describe('Test-Kennzeichnung', () => {
  it('lässt den Titel ohne Umgebungsnamen unverändert', () => {
    expect(taggedTitle('Anlagen-Konfigurator')).toBe('Anlagen-Konfigurator');
  });
  it('setzt den Namen vor den Titel', () => {
    expect(taggedTitle('Anlagen-Konfigurator', 'TEST')).toBe('[TEST] Anlagen-Konfigurator');
  });
});
