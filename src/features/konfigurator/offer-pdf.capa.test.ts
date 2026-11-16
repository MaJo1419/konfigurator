import { describe, expect, it } from 'vitest';
import { offerDocument } from './offer-pdf';
import { capaReport } from '@/domain/simulation/capa-report';
import { cleanSim } from '@/domain/simulation/flow';

(globalThis as any).__APP_VERSION__ = 'test';
describe('0.190: Kapazität im PDF', () => {
  it('Kapazität als eigene Seite, Fuß „Kapazität“ beim eigenen PDF', () => {
    const capa = capaReport([{ uid: 'a' }], new Map(), cleanSim({}))!;
    const head = { title: 'Kunde', layout: 'L1', rows: [] } as never;
    const doc = offerDocument({ plantName: 'A', head, offer: { positions: [] } as never, parts: { cover: false, summary: false, table: false, picture: false, details: false, capa: true },
      drawing: null, overview: null, images: new Map(), lists: [], capa, only: 'capa' });
    const txt = JSON.stringify(doc.content);
    expect(txt).toContain('KAPAZITÄT');
    expect(txt).toContain('Mengen je Zeitraum');
    expect(doc.info?.title).toBe('Kapazität Kunde');
    const off = offerDocument({ plantName: 'A', head, offer: { positions: [] } as never, parts: { cover: false, summary: false, table: false, picture: false, details: false, capa: false },
      drawing: null, overview: null, images: new Map(), lists: [], capa });
    expect(JSON.stringify(off.content)).not.toContain('Mengen je Zeitraum');
  });
});

describe('0.196: Schnittbilder im Kapazitäts-PDF', () => {
  it('je Schnittbild Bild, Anteil, Ausbeute und alle zusammen', async () => {
    const { cleanPattern, patternSteps } = await import('@/domain/simulation/cut-pattern');
    const p1 = cleanPattern({ w: 150, h: 200, nu: 2, nv: 1, lr: [{ t: 25, w: 150 }], tb: [], kerf: 4 });
    const p2 = cleanPattern({ w: 100, h: 100, nu: 1, nv: 1, lr: [], tb: [], kerf: 4 });
    const e = (id: string, name: string, share: number, pattern: typeof p1, dia: number) =>
      ({ id, name, on: true, share, length: 4000, diaButt: dia, diaTop: dia, pattern, procs: { a: { steps: patternSteps(pattern) } } });
    const s = cleanSim({ length: 4000, diaButt: 300, diaTop: 300 });
    const sim = { ...s, patterns: [e('1', 'Groß', 60, p1, 320), e('2', 'Klein', 40, p2, 180)], shown: 'x' } as never;
    const capa = capaReport([{ uid: 'a', s0: 0 } as never], new Map(), sim)!;
    expect(capa.cuts.map((c) => c.name)).toEqual(['Groß', 'Klein']);
    expect(capa.cuts.map((c) => Math.round(c.sharePct))).toEqual([60, 40]);
    expect(capa.cuts[0].pieces.some((p) => p.kind === 'side')).toBe(true);
    // alle zusammen = Schnittholz / Rundholz nach Anteil
    const t = capa.total!;
    const w = capa.cuts.map((c) => c.sharePct / 100);
    const sum = (f: (c: (typeof capa.cuts)[number]) => number) => capa.cuts.reduce((a, c, i) => a + w[i] * f(c), 0);
    expect(t.yieldPct).toBeCloseTo((sum((c) => c.r.mainM3 + c.r.sideM3) / sum((c) => c.r.logM3)) * 100, 6);
    const head = { title: 'Kunde', layout: 'L1', rows: [] } as never;
    const doc = offerDocument({ plantName: 'A', head, offer: { positions: [] } as never, parts: { cover: false, summary: false, table: false, picture: false, details: false, capa: true },
      drawing: null, overview: null, images: new Map(), lists: [], capa, only: 'capa' });
    const txt = JSON.stringify(doc.content);
    expect(txt).toContain('Alle zusammen');
    expect(txt).toContain('<svg');
    expect(txt).toContain('Anteil an den Stämmen');
    expect(txt).toContain('60,0 %');
  });
});
