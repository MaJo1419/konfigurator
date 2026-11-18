import { describe, expect, it } from 'vitest';
import { itemLabels, kurzPrefix, normalizeKurz, normalizeTag, normRot, snapTo } from './placement';
import type { Asset, ProjectItem } from './catalog';

const asset = (id: string, type: string, kurz?: string) => ({ id, type, kurz } as Asset);
const item = (uid: string, assetId: string): ProjectItem => ({ uid, assetId, selections: {} });

describe('Kurzzeichen', () => {
  const byId = new Map([
    ['FT-RG-0001', asset('FT-RG-0001', 'RG', 'RT')],
    ['FT-RG-0002', asset('FT-RG-0002', 'RG', 'RT')],
    ['ZV-0001', asset('ZV-0001', 'EZ', 'Zv')],
    ['MA-ZD-0001', asset('MA-ZD-0001', 'ZD')],
  ]);
  it('zählt je Vorsilbe in Reihenfolge', () => {
    const l = itemLabels([item('a', 'FT-RG-0001'), item('b', 'MA-ZD-0001'), item('c', 'FT-RG-0002')], byId);
    expect([...l.values()]).toEqual(['RT1', 'ZD1', 'RT2']);
  });
  it('behält die Schreibweise genormter Kurzzeichen', () => {
    const l = itemLabels([item('a', 'ZV-0001'), item('b', 'ZV-0001')], byId);
    expect([...l.values()]).toEqual(['Zv1', 'Zv2']);
  });
  it('nummeriert nach dem Löschen neu', () => {
    const l = itemLabels([item('a', 'FT-RG-0001'), item('c', 'FT-RG-0001')], byId);
    expect(l.get('c')).toBe('RT2');
    const l2 = itemLabels([item('c', 'FT-RG-0001')], byId);
    expect(l2.get('c')).toBe('RT1');
  });
  it('0.120: Kurzzeichen von Hand bleibt, Automatik überspringt vergebene Nummern', () => {
    const l = itemLabels([item('a', 'FT-RG-0001'), item('b', 'FT-RG-0001'), item('c', 'FT-RG-0001'), { ...item('d', 'FT-RG-0001'), tag: 'RT2' }, item('e', 'FT-RG-0001')], byId);
    expect([...l.values()]).toEqual(['RT1', 'RT3', 'RT4', 'RT2', 'RT5']);
  });
  it('0.228: nach einer Nummer von Hand zählen die folgenden ab dort weiter', () => {
    const rt = (uid: string, tag?: string) => ({ ...item(uid, 'FT-RG-0001'), ...(tag ? { tag } : {}) });
    const l = itemLabels([rt('a'), rt('b', 'RT5'), item('m', 'MA-ZD-0001'), rt('c'), rt('d')], byId);
    expect([...l.values()]).toEqual(['RT1', 'RT5', 'ZD1', 'RT6', 'RT7']);
    // andere Vorsilbe von Hand: deren Zählung läuft weiter, RT bleibt unberührt
    const l2 = itemLabels([rt('a'), rt('b', 'Ar7'), rt('c')], byId);
    expect([...l2.values()]).toEqual(['RT1', 'Ar7', 'RT2']);
    // Groß-/Kleinschreibung egal, nie doppelt
    const l3 = itemLabels([rt('a'), rt('b'), rt('c', 'rt1'), rt('d')], byId);
    expect([...l3.values()]).toEqual(['RT2', 'RT3', 'rt1', 'RT4']);
  });
  it('0.120: Kurzzeichen von Hand bereinigen', () => {
    expect(normalizeTag(' Ar 7 ')).toBe('Ar7');
    expect(normalizeTag('Ar#7!')).toBe('Ar7');
    expect(normalizeTag('')).toBe('');
  });
  it('nimmt das Typ-Kürzel, wenn kein Kurzzeichen gesetzt ist', () => {
    expect(kurzPrefix(asset('X', 'QF'))).toBe('QF');
    expect(kurzPrefix(undefined)).toBe('E');
  });
  it('bereinigt die Eingabe', () => {
    expect(normalizeKurz(' rt-1 ')).toBe('rt');
    expect(normalizeKurz('Zv')).toBe('Zv');
  });
});

describe('Raster', () => {
  it('rundet auf das Raster', () => {
    expect(snapTo(1260, 100)).toBe(1300);
    expect(snapTo(-74, 50)).toBe(-50);
    expect(snapTo(12.4, 0)).toBe(12);
  });
  it('Drehung bleibt zwischen 0 und 359', () => {
    expect(normRot(450)).toBe(90);
    expect(normRot(-90)).toBe(270);
  });
});
