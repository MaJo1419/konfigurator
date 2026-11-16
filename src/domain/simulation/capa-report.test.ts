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
