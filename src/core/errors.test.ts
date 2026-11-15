import { describe, expect, it } from 'vitest';
import { errorText } from './errors';

describe('errorText', () => {
  it('übersetzt Quota exceeded', () => {
    expect(errorText(Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' }))).toMatch(/Kontingent/);
    expect(errorText(new Error('Quota exceeded.'))).toMatch(/Kontingent/);
  });
  it('lässt eigene Meldungen stehen', () => {
    expect(errorText(new Error('Bitte einen Namen eingeben.'))).toBe('Bitte einen Namen eingeben.');
  });
});
