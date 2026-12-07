import { describe, expect, it } from 'vitest';
import { applyMoves, ngoMoves, textMove, type LangDict } from './offer-i18n';

describe('Übersetzung mitnehmen (0.415)', () => {
  it('textMove nur bei echter Änderung', () => {
    expect(textMove('A', 'A ')).toEqual([]);
    expect(textMove('', 'B')).toEqual([]);
    expect(textMove('A\r\nB', 'A\nC')).toEqual([{ from: 'A\nB', to: 'A\nC' }]);
  });
  it('applyMoves übernimmt und markiert, überschreibt nichts', () => {
    const d: LangDict = { sys: {}, cat: { Alt: 'Old', X: 'x', Y: 'y' } };
    expect(applyMoves(d, [{ from: 'Alt', to: 'Neu' }, { from: 'X', to: 'Y' }, { from: 'fehlt', to: 'Z' }])).toBe(true);
    expect(d.cat).toEqual({ Alt: 'Old', Neu: 'Old', X: 'x', Y: 'y' });
    expect(d.check).toEqual({ Neu: 'Alt' });
    // zweite Änderung: ursprünglicher Text bleibt als „vorher“
    applyMoves(d, [{ from: 'Neu', to: 'Neuer' }]);
    expect(d.check).toEqual({ Neu: 'Alt', Neuer: 'Alt' });
    expect(applyMoves({ sys: {}, cat: {} }, [{ from: 'a', to: 'b' }])).toBe(false);
  });
  it('ngoMoves erkennt Namen und Einträge', () => {
    const before = [{ id: 'm', name: 'Motoren', choices: [{ label: 'Elektro' }, { id: 'c2', label: 'Hydraulik' }] }];
    const after = [{ id: 'm', name: 'Antrieb', choices: [{ label: 'Elektrisch' }, { id: 'c2', label: 'Hydraulik' }] }, { id: 'neu', name: 'Neu' }];
    expect(ngoMoves(before, after)).toEqual([{ from: 'Motoren', to: 'Antrieb' }, { from: 'Elektro', to: 'Elektrisch' }]);
  });
});
