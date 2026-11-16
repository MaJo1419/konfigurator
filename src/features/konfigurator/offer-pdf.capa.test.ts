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
