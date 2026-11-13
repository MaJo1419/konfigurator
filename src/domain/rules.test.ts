import { describe, expect, it } from 'vitest';
import { cleanRule, family, nameHas, nameMatches, portKey, relationAt, relations, reverseRules, ruleMatches, type Rule } from './rules';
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

describe('automatisch per Name (0.043)', () => {
  const csmkP = { id: '00100', name: 'CSMK 285/266', ports: [{ name: 'VZO' }] };
  const vzo1 = { id: '00145', name: 'VZO 760-760-5' };
  const vzo2 = { id: '00146', name: 'VZO2 760' };
  const hand = (name: string) => ({ name, dir: [0, -1, 0] as [number, number, number], source: 'hand' as const });

  it('Suchwort: DOCK weg, Standardnamen und reine Zahlen zählen nicht', () => {
    expect(portKey('VZO')).toBe('VZO');
    expect(portKey('DOCK_VZO')).toBe('VZO');
    expect(portKey('Punkt 3')).toBeNull();
    expect(portKey('760')).toBeNull();
    expect(portKey('YE')).toBeNull();
  });
  it('eigenes Wort, Groß/Klein egal', () => {
    expect(nameHas('VZO 760-760-5', 'VZO')).toBe(true);
    expect(nameHas('vzo 760', 'VZO')).toBe(true);
    expect(nameHas('VZO2 760', 'VZO')).toBe(false);
    expect(nameHas('XVZO', 'VZO')).toBe(false);
    expect(nameHas('EV50 VZO/2', 'VZO')).toBe(true);
  });
  it('Punkt „VZO“ an A: VZO-Maschinen dürfen mit YE ansetzen, ohne Regel', () => {
    expect(relationAt(csmkP, hand('VZO'), vzo1)).toEqual({ own: 'YE', at: 'VZO', gap: 0, reverse: false, byName: 'VZO', preferred: true });
    expect(relationAt(csmkP, hand('VZO'), vzo2)).toBeNull();
    expect(relationAt(csmkP, { ...hand('VZO'), source: 'auto' }, vzo1)).toBeNull();
  });
  it('umgekehrt: neue Maschine mit Punkt „VZO“ kommt an den YE einer VZO-Maschine', () => {
    const ye = { ...insertPort([0, 0, 0], [100, 100, 100]) };
    expect(relationAt(vzo1, ye, csmkP)).toMatchObject({ own: 'VZO', at: 'YE', reverse: true, byName: 'VZO' });
    expect(relationAt(vzo2, ye, csmkP)).toBeNull();
  });
  it('Regel für genau diesen Punkt geht vor (Abstand aus der Regel)', () => {
    const a = { ...csmkP, rules: [{ dir: 'hinten', target: '00145', port: 'VZO', gap: 40 }] as Rule[] };
    expect(relationAt(a, hand('VZO'), vzo1)).toMatchObject({ gap: 40, preferred: true });
    expect(relationAt(a, hand('VZO'), vzo1)?.byName).toBeUndefined();
  });
  it('Liste der passenden Maschinen', () => {
    expect(nameMatches('DOCK_VZO', [vzo1, vzo2, csmkP]).map((x) => x.id)).toEqual(['00145']);
    expect(nameMatches('VZO', [vzo1, { id: '1', name: 'VZO 460-460-5' }], ['VZO 460-460']).map((x) => x.id)).toEqual(['00145']);
  });
});

describe('genauerer Name gewinnt (0.043)', () => {
  const hand = (name: string) => ({ name, dir: [0, -1, 0] as [number, number, number], source: 'hand' as const });
  const a = { id: '00100', name: 'CSMK 285/266', ports: [{ name: 'VZO' }, { name: 'VZO 460-460' }] };
  const v460 = { id: '00150', name: 'VZO 460-460-5' };
  const v285 = { id: '00151', name: 'VZO 285/235' };
  it('Punkt „VZO 460-460“ nimmt die VZO 460-460…, „VZO“ nur die übrigen VZO', () => {
    expect(relationAt(a, hand('VZO 460-460'), v460)?.byName).toBe('VZO 460-460');
    expect(relationAt(a, hand('VZO'), v460)).toBeNull();
    expect(relationAt(a, hand('VZO'), v285)?.byName).toBe('VZO');
    expect(relationAt(a, hand('VZO 460-460'), v285)).toBeNull();
  });
  it('umgekehrt: genauester eigener Punkt setzt an', () => {
    const ye = insertPort([0, 0, 0], [100, 100, 100]);
    expect(relationAt(v460, ye, a)?.own).toBe('VZO 460-460');
    expect(relationAt(v285, ye, a)?.own).toBe('VZO');
  });
  it('ohne genaueren Punkt passt „VZO“ auch für VZO 460-460…', () => {
    expect(relationAt({ ...a, ports: [{ name: 'VZO' }] }, hand('VZO'), v460)?.byName).toBe('VZO');
  });
});

describe('0.122/0.123 eigene Punkte der neuen Maschine', () => {
  it('ein Treffer, Gleichstand, kein Treffer', async () => {
    const { ownMatches } = await import('./rules');
    const host = { name: 'VZO 760' };
    expect(ownMatches(host, { own: 'YE', reverse: false, byName: 'VZO' }, ['YE', 'Seite'])).toEqual([0]);
    expect(ownMatches(host, { own: 'VZO', reverse: true, byName: 'VZO' }, ['YE', 'VZO', 'VZO', 'Ar'])).toEqual([1, 2]);
    expect(ownMatches(host, { own: 'DOCK_VZO', reverse: true, byName: 'VZO' }, ['YE', 'DOCK_VZO', 'Ar'])).toEqual([1]);
    expect(ownMatches(host, null, ['YE', 'Ar'])).toEqual([]);
  });
});
