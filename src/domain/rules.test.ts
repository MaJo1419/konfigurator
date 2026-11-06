import { describe, expect, it } from 'vitest';
import { cleanRule, family, relationAt, relations, reverseRules, ruleMatches, type Rule } from './rules';
import { insertPort } from './ports';

const vzo = { id: '00145', name: 'VZO 760-760-5', rules: [{ dir: 'vorne', target: '00100', prefix: 'CSMK', port: 'DOCK_YA', gap: 250 }] as Rule[] };
const csmk = { id: '00100', name: 'CSMK 285/266' };
const csmk2 = { id: '00101', name: 'CSMK 285/235' };
const other = { id: '00050', name: 'EV50 D3/Z1-N1' };

describe('family', () => {
  it('erstes Wort des Namens', () => {
    expect(family('CSMK 285/266')).toBe('CSMK');
    expect(family('  VZO 760-760-5 ')).toBe('VZO');
  });
});

describe('relations', () => {
  it('Regel bei A: B setzt mit YE an, Abstand aus der Regel', () => {
    expect(relations(vzo, 'vorne', csmk)).toEqual([{ own: 'YE', at: 'DOCK_YA', gap: 250, reverse: false }]);
    expect(relations(vzo, 'vorne', csmk2)).toHaveLength(1); // alle CSMK…
    expect(relations(vzo, 'vorne', other)).toEqual([]);
    expect(relations(vzo, 'links', csmk)).toEqual([]);
  });
  it('Umkehrung: A darf rückwärts hinten (an YE) an B', () => {
    expect(relations(csmk, 'hinten', vzo)).toEqual([{ own: 'DOCK_YA', at: 'YE', gap: 250, reverse: true }]);
    expect(relations(csmk, 'vorne', vzo)).toEqual([]);
  });
  it('nur diese Maschine, wenn kein Namensanfang gesetzt', () => {
    const a = { ...vzo, rules: [{ dir: 'rechts', target: '00100', port: '', gap: 0 }] as Rule[] };
    expect(relations(a, 'rechts', csmk)).toHaveLength(1);
    expect(relations(a, 'rechts', csmk2)).toHaveLength(0);
  });
});

describe('relationAt', () => {
  it('bevorzugt, wenn der Punkt der aus der Regel ist', () => {
    const p = { name: 'DOCK_YA', dir: [0, 1, 0] as [number, number, number] };
    expect(relationAt(vzo, p, csmk)?.preferred).toBe(true);
    expect(relationAt(vzo, { ...p, name: 'Vorne' }, csmk)?.preferred).toBe(false);
    expect(relationAt(vzo, { name: 'Oben', dir: [0, 0, 1] }, csmk)).toBeNull();
  });
  it('Umkehrung am Einfügepunkt YE bevorzugt', () => {
    const ye = insertPort([-400, -1000, 0], [400, 1000, 900]);
    expect(ye).toMatchObject({ name: 'YE', pos: [0, -1000, 0], dir: [0, -1, 0] });
    expect(relationAt(csmk, ye, vzo)).toMatchObject({ own: 'DOCK_YA', gap: 250, preferred: true, reverse: true });
  });
});

describe('reverseRules / cleanRule', () => {
  it('findet Regeln anderer Maschinen', () => {
    expect(reverseRules(csmk2, [vzo, csmk])).toHaveLength(1);
  });
  it('bereinigt Eingaben', () => {
    expect(cleanRule({ dir: 'vorne', target: '00100', prefix: ' ', port: ' YA ', gap: '12,5' })).toEqual({ dir: 'vorne', target: '00100', port: 'YA', gap: 12.5 });
    expect(cleanRule({ dir: 'oben', target: '00100', gap: 0 })).toBeNull();
    expect(cleanRule({ dir: 'vorne', target: '', gap: 0 })).toBeNull();
  });
});

describe('Gilt für: Kurzzeichen und Auswahl-Liste (0.037)', () => {
  const se1 = { id: '00010', name: 'CSMK 285', kurz: 'Se' };
  const se2 = { id: '00011', name: 'NEI 300', kurz: ' Se ' };
  const zv = { id: '00012', name: 'CSMK 400', kurz: 'Zv' };
  it('Kurzzeichen passt genau (Groß/Klein zählt)', () => {
    const r: Rule = { dir: 'vorne', target: '00010', kurz: 'Se', port: '', gap: 0 };
    expect([se1, se2, zv].map((b) => ruleMatches(r, b))).toEqual([true, true, false]);
    expect(ruleMatches(r, { ...se1, kurz: 'SE' })).toBe(false);
  });
  it('Auswahl-Liste geht vor', () => {
    const r: Rule = { dir: 'vorne', target: '00010', prefix: 'CSMK', targets: ['00012'], port: '', gap: 0 };
    expect([se1, se2, zv].map((b) => ruleMatches(r, b))).toEqual([false, false, true]);
  });
  it('cleanRule speichert nur eine Art', () => {
    expect(cleanRule({ dir: 'vorne', target: '1', prefix: 'CSMK', kurz: 'Se', gap: 0 })).toEqual({ dir: 'vorne', target: '1', prefix: 'CSMK', port: '', gap: 0 });
    expect(cleanRule({ dir: 'vorne', target: '1', kurz: 'Se', gap: 0 })).toEqual({ dir: 'vorne', target: '1', kurz: 'Se', port: '', gap: 0 });
    expect(cleanRule({ dir: 'vorne', target: '1', prefix: 'CSMK', targets: ['2', '2', ' '], gap: 0 })).toEqual({ dir: 'vorne', target: '1', targets: ['2'], port: '', gap: 0 });
  });
});
