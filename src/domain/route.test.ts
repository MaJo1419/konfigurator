import { describe, expect, it } from 'vitest';
import { cleanRoute, routePasses, routePath } from './route';

// Bastis Anlage: ar1 → ar2 → s1 → ar5 → ende; Rückweg ar5 → qm1 → ar6 → ar7 → qm4 (↺ ar1); an ar6 rechts raus zu gB1 → gB2
const plant = [
  { uid: 'ar1', parent: null },
  { uid: 'ar2', parent: 'ar1' },
  { uid: 's1', parent: 'ar2' },
  { uid: 'ar5', parent: 's1' },
  { uid: 'ende', parent: 'ar5' },
  { uid: 'qm1', parent: 'ar5' },
  { uid: 'ar6', parent: 'qm1' },
  { uid: 'ar7', parent: 'ar6' },
  { uid: 'qm4', parent: 'ar7', loopTo: 'ar1' },
  { uid: 'gB1', parent: 'ar6' },
  { uid: 'gB2', parent: 'gB1' },
];
const ids = (taps: string[]) => routePath(plant, taps).map((s) => `${s.uid}${s.pass}`);

describe('Fahrweg je Schnittbild', () => {
  it('gerade durch: Lücken füllen sich über die Verbindungen', () => {
    expect(ids(['ar1', 'ende'])).toEqual(['ar11', 'ar21', 's11', 'ar51', 'ende1']);
  });
  it('einmal im Kreis, dann in die Linie', () => {
    expect(ids(['ar1', 'ar1', 'ende'])).toEqual([
      'ar11', 'ar21', 's11', 'ar51', 'qm11', 'ar61', 'ar71', 'qm41',
      'ar12', 'ar22', 's12', 'ar52', 'ende2',
    ]);
    expect(routePasses(routePath(plant, ['ar1', 'ar1', 'ende']))).toBe(2);
  });
  it('zweimal im Kreis = drei Durchgänge', () => {
    expect(routePasses(routePath(plant, ['ar1', 'ar1', 'ar1', 'ende']))).toBe(3);
  });
  it('nach dem Kreis an ar6 rechts raus zur anderen Gruppe', () => {
    expect(ids(['ar1', 'ar1', 'gB2']).slice(8)).toEqual(['ar12', 'ar22', 's12', 'ar52', 'qm12', 'ar62', 'gB12', 'gB22']);
  });
  it('angetippte Punkte sind markiert', () => {
    const r = routePath(plant, ['ar1', 'ar6']);
    expect(r.filter((s) => s.tap).map((s) => s.uid)).toEqual(['ar1', 'ar6']);
  });
  it('rückwärts angedockt geht auch, ohne Verbindung springt der Weg', () => {
    const back = [{ uid: 'b', parent: null }, { uid: 'a', parent: 'b' }, { uid: 'los', parent: null }];
    expect(routePath(back, ['a', 'b']).map((s) => s.uid)).toEqual(['a', 'b']);
    expect(routePath(back, ['a', 'los']).at(-1)).toEqual({ uid: 'los', pass: 1, tap: true, jump: true });
  });
  it('gelöschte Elemente fallen weg, doppelt ohne Kreis zählt nicht', () => {
    expect(ids(['weg', 'ar1', 'ende', 'ende'])).toEqual(['ar11', 'ar21', 's11', 'ar51', 'ende1']);
  });
  it('bereinigen', () => {
    expect(cleanRoute([])).toBeUndefined();
    expect(cleanRoute(['a', 3, '', 'b'])).toEqual(['a', 'b']);
    expect(cleanRoute('x')).toBeUndefined();
  });
});
