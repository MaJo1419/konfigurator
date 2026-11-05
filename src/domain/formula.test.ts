import { describe, expect, it } from 'vitest';
import { evalFormula, parseFormula } from './formula';
import { checkVorlage, evaluateVorlage, exampleVorlage } from './templates';

const calc = (s: string, vars: Record<string, number | string | boolean> = {}) =>
  evalFormula(parseFormula(s), (n) => { if (n in vars) return vars[n]; throw new Error(`unbekannt ${n}`); });

describe('Formeln', () => {
  it('Grundrechnung und Rangfolge wie Excel', () => {
    expect(calc('(6 - 1) * 800 + 150 + 150')).toBe(4300);
    expect(calc('2 + 3 * 4 ^ 2')).toBe(50);
    expect(calc('-2^2')).toBe(4);
    expect(calc('1,5 * 2')).toBe(3);
    expect(calc('=10/4')).toBe(2.5);
  });
  it('deutsche Funktionen', () => {
    expect(calc('WENN(antrieb = "zahn"; AUFRUNDEN(rollen / 3); 1)', { antrieb: 'zahn', rollen: 7 })).toBe(3);
    expect(calc('wenn(Antrieb="ZAHN";1;2)', { antrieb: 'zahn' })).toBe(1);
    expect(calc('RUNDEN(2,345; 2)')).toBe(2.35);
    expect(calc('ABRUNDEN(-2,7)')).toBe(-2);
    expect(calc('REST(-7; 3)')).toBe(2);
    expect(calc('UND(WAHR; 1 > 0; NICHT(FALSCH))')).toBe(true);
    expect(calc('MAX(1; 5; 3) & " mm"')).toBe('5 mm');
    expect(calc('GRAD(PI())')).toBe(180);
  });
  it('verständliche Fehler', () => {
    expect(() => parseFormula('MAX(1, 2)')).toThrow(/Semikolon/);
    expect(() => parseFormula('(1 + 2')).toThrow(/„\)“ erwartet/);
    expect(() => calc('FOO(1)')).toThrow(/Unbekannte Funktion/);
    expect(() => calc('1/0')).toThrow(/Teilen durch 0/);
    expect(() => calc('WENN(1)')).toThrow(/2 bis 3/);
  });
});

describe('Vorlagen', () => {
  it('Beispiel rechnet und ist fehlerfrei', () => {
    const v = { name: 'Test', ...exampleVorlage() };
    expect(checkVorlage(v)).toEqual([]);
    const r = evaluateVorlage(v, { rollen: 7, antrieb: 'zahn' });
    expect(r.vars.laenge).toBe(5100);
    expect(r.vars.antriebe).toBe(3);
    expect(r.price).toBe(7 * 450 + 3 * 1800);
  });
  it('Zirkelbezug und doppelte Namen werden gemeldet', () => {
    const v = { name: 'X', params: [], priceExpr: '', formulas: [{ key: 'a', expr: 'b + 1' }, { key: 'b', expr: 'a * 2' }] };
    expect(checkVorlage(v).join()).toMatch(/Zirkelbezug/);
    expect(checkVorlage({ ...v, formulas: [{ key: 'a', expr: '1' }, { key: 'A', expr: '2' }] }).join()).toMatch(/doppelt/);
  });
});

describe('Bauteile', () => {
  it('Beispiel: Rollen werden wiederholt, Motoren je Antrieb', async () => {
    const { evaluateParts } = await import('./templates');
    const v = { name: 'T', ...exampleVorlage() };
    expect(checkVorlage(v)).toEqual([]);
    const { instances, errors } = evaluateParts(v, { rollen: 7, antrieb: 'zahn' });
    expect(errors).toEqual({});
    const rollen = instances.filter((i) => i.name === 'Rolle');
    expect(rollen).toHaveLength(7);
    expect(rollen[6].pos[1]).toBe(0);
    expect(rollen[0].pos[1]).toBe(-4800);
    expect(instances.filter((i) => i.name === 'Getriebemotor').map((i) => i.pos[1])).toEqual([0, -2400, -4800]);
  });
  it('nur wenn und Fehler je Bauteil', async () => {
    const { evaluateParts, newPart } = await import('./templates');
    const v = { params: [{ key: 'an', label: 'an', kind: 'bool' as const, default: false }], formulas: [], priceExpr: '',
      parts: [{ ...newPart('A'), when: 'an' }, { ...newPart('B'), sx: 'gibtsnicht' }] };
    const r = evaluateParts(v);
    expect(r.instances).toHaveLength(0);
    expect(r.errors[1]).toMatch(/gibt es nicht/);
    expect(evaluateParts(v, { an: true }).instances).toHaveLength(1);
  });
});
