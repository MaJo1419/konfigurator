import { describe, expect, it } from 'vitest';
import { resolvePortFormulas } from './port-formulas';
import type { Port, PortDef } from './ports';

const base: Port[] = [
  { name: 'YE', source: 'ins', pos: [0, 0, 0], dir: [0, -1, 0] },
  { name: 'Vorne', source: 'auto', pos: [10, 3400, 0], dir: [0, 1, 0] },
  { name: 'Oben', source: 'auto', pos: [10, 1700, 800], dir: [0, 0, 1] },
];
const def = (name: string, f: [string, string, string], pos: [number, number, number] = [0, 0, 0]): PortDef => ({ name, pos, dir: 'vorne', f });

describe('0.391 Formeln mit Punktnamen', () => {
  it('Vorne + 500 im Y-Feld = Y von Vorne + 500, im X-Feld das X', () => {
    const [p] = resolvePortFormulas([def('A', ['vorne', 'Vorne + 500', '(Oben - 100) / 2'])], base)!;
    expect(p.pos).toEqual([10, 3900, 350]);
  });
  it('Hinten = YE, späterer Punkt rechnet mit früherem, * und /', () => {
    const r = resolvePortFormulas([def('A', ['', 'Hinten - 200', '']), def('B', ['', 'A * 2', ''])], base)!;
    expect(r[0].pos[1]).toBe(-200);
    expect(r[1].pos[1]).toBe(-400);
  });
  it('ungültig oder unbekannter Name: Zahl bleibt', () => {
    const [p] = resolvePortFormulas([def('A', ['', 'Länge / 2', 'Vorne +'], [1, 2, 3])], base)!;
    expect(p.pos).toEqual([1, 2, 3]);
  });
  it('ohne Formeln unverändert', () => {
    const defs: PortDef[] = [{ name: 'A', pos: [1, 2, 3], dir: 'vorne' }];
    expect(resolvePortFormulas(defs, base)).toBe(defs);
  });
});
