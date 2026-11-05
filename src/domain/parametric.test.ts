import { describe, expect, it } from 'vitest';
import { defaultParametric, paramPrice, paramValues, rtDriveRolls, rtLength } from './parametric';
import { basePrice, type Asset } from './catalog';

describe('Rollentransporteur', () => {
  it('Länge = (n−1) × Teilung + Anfang + Ende', () => {
    expect(rtLength({ rollen: 6, teilung: 800, anfang: 150, ende: 150 })).toBe(4300);
  });
  it('Antriebe: Kette 1, Zahnriemen 1 je 3 Rollen ab letzter Rolle', () => {
    expect(rtDriveRolls(13, 'kette')).toEqual([12]);
    expect(rtDriveRolls(7, 'zahn')).toEqual([6, 3, 0]);
    expect(rtDriveRolls(6, 'zahn')).toEqual([5, 2]);
  });
  it('Konfigurator-Werte nur freigegeben und im Bereich', () => {
    const def = defaultParametric('rollentransporteur');
    def.ranges.rollen = { min: 3, max: 8 };
    def.free = ['rollen'];
    const v = paramValues(def, { rollen: 20, teilung: 50 });
    expect(v.rollen).toBe(8);
    expect(v.teilung).toBe(800);
  });
  it('Höhe mindestens Rollen-Ø + 150', () => {
    const def = defaultParametric('rollentransporteur');
    def.values.hoehe = 200;
    expect(paramValues(def).hoehe).toBe(415);
  });
  it('Preis = Grundpreis + je Rolle + je Antrieb', () => {
    const def = defaultParametric('rollentransporteur');
    def.prices = { rolle: 100, antrieb: 1000 };
    expect(paramPrice(def, paramValues(def, { rollen: 6, antrieb: 'zahn' }))).toBe(600 + 2000);
    const a = { id: 'X', price: 5000, parametric: def, components: [] } as unknown as Asset;
    expect(basePrice(a, new Map())).toBe(5000 + 600 + 1000);
    expect(basePrice(a, new Map(), new Set(), { rollen: 9, antrieb: 'zahn' })).toBe(5000 + 900 + 3000);
  });
});

describe('Ausstattung Anfang', () => {
  it('Preise nur, wenn eingeschaltet; Anlaufbleche je Stück, höchstens n−1', () => {
    const def = defaultParametric('rollentransporteur');
    def.prices = { hue: 100, bleche: 10, tisch: 1000 };
    expect(paramPrice(def, paramValues(def))).toBe(0);
    const v = paramValues(def, { hue: true, bleche: true, blecheAnz: 12, rollen: 4, tisch: true });
    expect(v.blecheAnz).toBe(3);
    expect(paramPrice(def, v)).toBe(100 + 30 + 1000);
  });
});

describe('Ausstattung Ende', () => {
  it('Preise je Paar nur wenn eingeschaltet; Öffnung höchstens Rollenlänge', () => {
    const def = defaultParametric('rollentransporteur');
    def.prices = { rv: 500, leitplanken: 300, leitkeile: 200 };
    const v = paramValues(def, { rv: true, leitkeile: true, trichterOeffnung: 5000, breite: 1000 });
    expect(paramPrice(def, v)).toBe(700);
    expect(v.trichterOeffnung).toBe(1000);
  });
});
