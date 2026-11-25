import { describe, expect, it } from 'vitest';
import { FAQ, FEATURES, SHORTCUTS } from './registry';
import { norm, searchFaq, searchFeatures, searchShortcuts } from './search';

describe('Hilfe-Suche', () => {
  it('Umlaute und Groß/klein egal', () => {
    expect(norm('Gläsern ÜBER Maß')).toBe('glasern uber mass');
    expect(searchFeatures('glasern')[0]?.id).toBe('glaesern');
    expect(searchFeatures('Gläsern')[0]?.id).toBe('glaesern');
  });
  it('findet die Beispiele von Basti', () => {
    expect(searchFeatures('zaun')[0]?.id).toBe('zaun');
    expect(searchFeatures('drucken')[0]?.id).toBe('drucken');
    expect(searchFeatures('durchsichtig').map((f) => f.id)).toContain('glaesern');
  });
  it('mehrere Wörter müssen alle passen', () => {
    expect(searchFeatures('kapazität pdf')[0]?.id).toBe('kapa-pdf');
    expect(searchFeatures('zaun xyzzy')).toEqual([]);
  });
  it('Tasten nach Taste oder Text', () => {
    expect(searchShortcuts('strg+p')[0]?.what).toMatch(/drucken/);
    expect(searchShortcuts('radial').some((s) => s.keys.includes('Q'))).toBe(true);
  });
  it('FAQ', () => {
    expect(searchFaq('zaun')[0]?.id).toBe('faq-zaun');
  });
  it('Registry sauber: eindeutige ids, Verweise gültig', () => {
    const ids = new Set(FEATURES.map((f) => f.id));
    expect(ids.size).toBe(FEATURES.length);
    for (const s of SHORTCUTS) if (s.feature) expect(ids.has(s.feature), s.feature).toBe(true);
    for (const f of FAQ) if (f.feature) expect(ids.has(f.feature), f.feature).toBe(true);
    for (const f of FEATURES) expect(f.steps.length, f.id).toBeGreaterThan(0);
  });
});
