import { describe, expect, it } from 'vitest';
import { newStep, type ProcessDef } from './process';
import { processSymbols, procSymbolSvg } from './process-symbol';

describe('Prozesssymbol (0.233)', () => {
  // Linie: Spaner → Profilieren+Seitenware → Abwurf → Eindrehen
  const stations = [{ uid: 'a', s0: 0 }, { uid: 'b', s0: 3000 }, { uid: 'c', s0: 6000 }, { uid: 'd', s0: 9000 }, { uid: 'e', s0: 12000 }];
  const proc = new Map<string, ProcessDef | undefined>([
    ['a', { steps: [{ ...newStep('vorschnitt', 'x', 500), width: 300 }] }],
    ['b', { steps: [{ ...newStep('profilieren', 'p', 200), boards: [{ t: 25, w: 120 }] }, newStep('seitenware', 's', 1500)] }],
    ['c', { steps: [{ ...newStep('abtransport', 't', 500), pick: 'alle' }] }],
    ['d', { steps: [{ ...newStep('eindrehen', 'r', 500), angle: 90 }] }],
  ]);
  const m = processSymbols(stations, proc, 400);
  it('je Maschine der Linie ein Symbol', () => expect([...m.keys()]).toEqual(['a', 'b', 'c', 'd', 'e']));
  it('nach dem Spaner: eine Hauptware, nicht mehr rund', () => {
    expect(m.get('a')!.round).toBe(false);
    expect(m.get('a')!.pieces).toHaveLength(1);
  });
  it('Seitenwaresäge: Seitenbretter laufen mit', () => expect(m.get('b')!.pieces.filter((p) => p.side)).toHaveLength(2));
  it('Abtransport: Bretter sind weg und werden als Abwurf gezeigt', () => {
    const c = m.get('c')!;
    expect(c.pieces.filter((p) => p.side)).toHaveLength(0);
    expect(c.drops).toHaveLength(2);
  });
  it('Eindrehen: Drehpfeil, ohne Funktion = Zustand davor', () => {
    expect(m.get('d')!.turn).toBe(90);
    expect(m.get('e')!.turn).toBe(0);
    expect(m.get('e')!.pieces).toHaveLength(m.get('d')!.pieces.length);
  });
  it('SVG mit Farbe und Pfeilen', () => {
    const svg = procSymbolSvg(m.get('c')!, 12, '#ea580c');
    expect(svg).toContain('stroke="#ea580c"');
    expect(svg.match(/fill="#ea580c"/g)).toHaveLength(2);
    expect(procSymbolSvg(m.get('d')!, 12, '#000')).toMatch(/\dA\d/);
  });
});
