import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildVars, defaultOfferLayout } from '@/domain/offer-layout';
import { designedOfferPdf } from './offer-layout-pdf';

(globalThis as any).__APP_VERSION__ = 'test';

async function render(doc: unknown): Promise<Uint8Array> {
  const pdfMake = (await import('pdfmake/build/pdfmake')).default as any;
  const vfs = (await import('pdfmake/build/vfs_fonts')).default;
  pdfMake.addVirtualFileSystem(vfs);
  return new Uint8Array(await pdfMake.createPdf(doc).getBuffer());
}

const head = { title: 'Holz AG', layout: 'L1', rows: [{ label: 'Kunde', value: 'Holz AG' }] };
const pos = (i: number) => ({
  uid: `u${i}`, pos: String(i * 10).padStart(3, '0'), label: 'ZD', asset: { id: '0000' + i, name: `Maschine ${i}`, kurz: 'ZD', category: 'HM', type: 'PS' },
  accessories: [], info: 'Text '.repeat(40), specs: '', machinePrice: 1000, accessoryPrice: 0, total: 1000,
});

describe('0.404 Angebot nach Layout', () => {
  it('setzt Deckblatt, Textseite und mehrseitige Positionen mit Briefpapier zusammen', async () => {
    const layout = defaultOfferLayout();
    layout.pages.push({ id: 'agb', kind: 'text', title: 'AGB', paper: 'follow', blocks: [{ id: 't', kind: 'text', x: 20, y: 40, w: 170, h: 20, text: 'Es gelten unsere AGB, {Firma}.' }] });
    const letter = await PDFDocument.create();
    for (const c of ['ERSTSEITE', 'FOLGESEITE']) letter.addPage([595.28, 841.89]).drawText(c, { x: 400, y: 800, size: 14 });
    const positions = Array.from({ length: 12 }, (_, i) => pos(i + 1));
    const bytes = await designedOfferPdf({
      plantName: 'Anlage', head: head as never, offer: { positions, total: 12000, missing: 0 } as never,
      parts: { cover: true, summary: true, table: true, picture: false, details: true, capa: false },
      drawing: null, overview: null, images: new Map(), lists: [],
    }, {
      layout, vars: buildVars({ system: { Datum: '07.12.2026', Anlage: 'Anlage' }, line: [{ key: 'customer', label: 'Kunde', value: 'Holz AG' }], globals: [{ name: 'Firma', value: 'Muster GmbH' }] }),
      logo: null, files: new Map(), drawing: null, overview: null, letter: { first: await letter.save(), follow: null },
    }, render);
    const doc = await PDFDocument.load(bytes);
    // Deckblatt + Zusammenfassung + Übersicht + mind. 2 Blätter Positionen + AGB
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(6);
    expect(doc.getTitle()).toBe('Angebot Holz AG');
  }, 30000);
});
