import { describe, expect, it } from 'vitest';
import { errorText } from './errors';

describe('errorText', () => {
  it('übersetzt fehlende Verbindung', () => {
    expect(errorText(new TypeError('Failed to fetch'))).toMatch(/Keine Verbindung/);
    expect(errorText(new TypeError('Load failed'))).toMatch(/Keine Verbindung/);
  });
  it('lässt eigene Meldungen und API-Meldungen stehen', () => {
    expect(errorText(new Error('Bitte einen Namen eingeben.'))).toBe('Bitte einen Namen eingeben.');
    expect(errorText(new Error('Kein Zugriff: Katalog schreiben'))).toBe('Kein Zugriff: Katalog schreiben');
  });
});
