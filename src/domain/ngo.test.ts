import { describe, expect, it } from 'vitest';
import { defaultChoice, defaultNgoValue, firstLine, ngoSurcharge, type Ngo } from './catalog';

const motoren: Extract<Ngo, { kind: 'choice' }> = {
  id: 'ngo-mot', name: 'Motoren', kind: 'choice',
  choices: [
    { id: 'a', label: 'Motor 4 kW\nIE3', surcharge: 0, isDefault: true },
    { id: 'b', label: 'Motor 5,5 kW', surcharge: 100, info: 'Maschine A' },
    { id: 'c', label: 'Motor 5,5 kW', surcharge: 250, info: 'Maschine B, mit Anbauteilen' },
  ],
};

describe('NGO mit globaler Liste', () => {
  it('Standard = Haken, wenn er der Maschine zugewiesen ist', () => {
    expect(defaultChoice(motoren, { ngoChoices: { 'ngo-mot': ['a', 'b'] } })?.id).toBe('a');
  });
  it('Standard ohne Haken bei der Maschine = erster angebotener', () => {
    expect(defaultChoice(motoren, { ngoChoices: { 'ngo-mot': ['c'] } })?.id).toBe('c');
  });
  it('Standard bei der Maschine überschreibt den Haken', () => {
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
