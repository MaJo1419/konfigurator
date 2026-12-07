import { describe, expect, it } from 'vitest';
import { activePages, buildVars, cleanGlobalVars, cleanOfferLayout, defaultOfferLayout, fillVars, fitBox, layoutNeeds, unknownLayoutVars } from './offer-layout';

const vars = buildVars({
  system: { Datum: '07.12.2026', Seite: '2' },
  line: [{ key: 'customer', label: 'Kunde', short: 'Kunde', value: 'Holz AG' }, { key: 'x1', label: 'Standort', value: '' }, { key: 'layout', label: 'Layoutnummer', short: 'Layoutnr.', value: 'L-17' }],
  globals: [{ name: 'Firma', value: 'Muster GmbH\nHauptstr. 1' }, { name: 'Kunde', value: 'darf nicht gewinnen' }],
});

describe('offer-layout Variablen', () => {
  it('ersetzt Variablen (Groß/klein egal, auch Kurzname)', () => {
    expect(fillVars('Angebot für {kunde}, {Layoutnr.} am {Datum}', vars)).toBe('Angebot für Holz AG, L-17 am 07.12.2026');
  });
  it('Verkaufs-Infos haben Vorrang vor globalen Variablen', () => {
    expect(fillVars('{Kunde}', vars)).toBe('Holz AG');
  });
  it('leere Variable nimmt den Trenner mit', () => {
    expect(fillVars('{Kunde} · {Standort}', vars)).toBe('Holz AG');
    expect(fillVars('{Standort} · {Kunde}', vars)).toBe('Holz AG');
  });
  it('Zeile nur aus leeren Variablen fällt weg, mehrzeilige Werte bleiben', () => {
    expect(fillVars('{Firma}\n{Standort}\nEnde', vars)).toBe('Muster GmbH\nHauptstr. 1\nEnde');
  });
  it('unbekannte Variablen bleiben stehen und werden gemeldet', () => {
    expect(fillVars('{Gibtsnicht}', vars)).toBe('{Gibtsnicht}');
    expect(unknownLayoutVars('{Kunde} {Gibtsnicht}', vars)).toEqual(['Gibtsnicht']);
  });
});

describe('offer-layout Daten', () => {
  it('Standard-Layout übersteht das Säubern unverändert', () => {
    const d = defaultOfferLayout();
    expect(cleanOfferLayout(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
  it('Müll ergibt null, doppelte Inhaltsseiten fliegen raus', () => {
    expect(cleanOfferLayout(null)).toBeNull();
    expect(cleanOfferLayout({ pages: 3 })).toBeNull();
    const d = defaultOfferLayout();
    const c = cleanOfferLayout({ ...d, pages: [...d.pages, { ...d.pages[1], id: 'x' }, { id: 't', kind: 'text', blocks: [{ id: 'q', kind: 'kaputt' }] }] })!;
    expect(c.pages.filter((p) => p.kind === 'summary')).toHaveLength(1);
    expect(c.pages.at(-1)).toMatchObject({ kind: 'text', title: 'Textseite', blocks: [] });
  });
  it('globale Variablen: ohne Klammern, ohne doppelte Namen', () => {
    expect(cleanGlobalVars([{ name: '{Firma}', value: 'A' }, { name: 'firma ', value: 'B' }, { name: '', value: 'C' }])).toEqual([{ name: 'Firma', value: 'A' }]);
  });
  it('aktive Seiten folgen den Haken, Textseiten immer', () => {
    const d = defaultOfferLayout();
    d.pages.push({ id: 't', kind: 'text', title: 'AGB', paper: 'follow', blocks: [] });
    d.pages[2].off = true;
    const kinds = activePages(d, { cover: false, details: true }).map((p) => p.kind);
    expect(kinds).toEqual(['summary', 'picture', 'details', 'capa', 'lists', 'text']);
  });
  it('braucht Zeichnung und Logo im Standard', () => {
    expect(layoutNeeds(defaultOfferLayout())).toMatchObject({ drawing: true, overview: false, logo: true, files: [] });
  });
  it('Bild einpassen und ausrichten', () => {
    expect(fitBox({ x: 0, y: 0, w: 100, h: 50 }, { w: 200, h: 200 }, 'right')).toEqual({ x: 50, y: 0, w: 50, h: 50 });
    expect(fitBox({ x: 0, y: 0, w: 100, h: 50 }, { w: 200, h: 200 }, 'center')).toEqual({ x: 25, y: 0, w: 50, h: 50 });
  });
});
