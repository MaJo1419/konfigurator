import { describe, expect, it } from 'vitest';
import { capaReport } from './capa-report';
import { cleanSim } from './flow';
import { newStep, type ProcessDef } from './process';

describe('0.190: Kapazitäts-Bericht', () => {
  it('ohne Linie nichts, mit Linie Kennzahlen, Tabelle und Hinweis', () => {
    const s = cleanSim({ length: 4000, diaButt: 400, diaTop: 400 });
    expect(capaReport([], new Map(), s)).toBeNull();
    const proc = new Map<string, ProcessDef | undefined>([['a', { steps: [{ ...newStep('vorschnitt', 'v', 0), width: 200 }, { ...newStep('nachschnitt', 'n', 100), axis: 'obenunten', width: 200 }] }]]);
    const rep = capaReport([{ uid: 'a' }], proc, s)!;
    expect(rep.kpis.map((k) => k.label)).toEqual(['Takt', 'Stämme / h', 'Rundholz/h', 'Ausbeute']);
    expect(rep.rows).toHaveLength(7);
    expect(rep.rows[0].values).toHaveLength(rep.per.length);
    expect(rep.r.round).toBe(false);
    expect(rep.note).toContain('Vorschub');
  });
});

describe('0.196: Durchschnitt ohne Stückzahlen', () => {
  it('mehrere Schnittbilder: Hauptware/Seitenware ohne „Stück“', async () => {
    const { cleanPattern, patternSteps } = await import('./cut-pattern');
    const p = cleanPattern({ w: 150, h: 200, nu: 2, nv: 1, lr: [{ t: 25, w: 150 }], tb: [], kerf: 4 });
    const e = (id: string, share: number) => ({ id, name: id, on: true, share, length: 4000, diaButt: 320, diaTop: 320, pattern: p, procs: { a: { steps: patternSteps(p) } } });
    const s = { ...cleanSim({}), patterns: [e('1', 50), e('2', 50)], shown: 'x' } as never;
    const rep = capaReport([{ uid: 'a', s0: 0 } as never], new Map(), s)!;
    expect(rep.perLog.map((x) => x.label).slice(1, 3)).toEqual(['Hauptware', 'Seitenware']);
  });
});
