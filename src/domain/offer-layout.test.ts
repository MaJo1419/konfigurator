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

describe('0.405 mehrere Vorlagen', async () => {
  const { cleanOfferTemplates, templatesFromLayout, findTemplate, templateParts, templateFiles } = await import('./offer-layout');
  it('altes Layout wird Vorlage „Standard“ und übersteht das Säubern', () => {
    const t = templatesFromLayout(defaultOfferLayout());
    expect(cleanOfferTemplates(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });
  it('Standard fällt auf die erste zurück, doppelte Ids fliegen raus', () => {
    const d = defaultOfferLayout();
    const t = cleanOfferTemplates({ items: [{ ...d, id: 'a', name: 'A' }, { ...d, id: 'a', name: 'B' }, { ...d, id: 'k', name: '' }], def: 'weg' })!;
    expect(t.items.map((x) => x.name)).toEqual(['A', 'Vorlage']);
    expect(t.def).toBe('a');
    expect(findTemplate(t, 'k')?.id).toBe('k');
    expect(findTemplate(t, 'gibtsnicht')?.id).toBe('a');
  });
  it('Haken nach Vorlage', () => {
    const d = defaultOfferLayout();
    d.pages = d.pages.filter((p) => p.kind !== 'table');
    d.pages.find((p) => p.kind === 'capa')!.off = true;
    expect(templateParts(d)).toEqual({ cover: true, summary: true, table: false, picture: true, details: true, capa: false });
  });
  it('Dateien einer Vorlage', () => {
    const d = defaultOfferLayout();
    d.logo = { path: 'offer_logo', fileName: 'l', sizeBytes: 1 };
    d.pages[0].blocks.push({ id: 'i', kind: 'image', x: 0, y: 0, w: 1, h: 1, file: 'offer_bild' });
    expect([...templateFiles(d)].sort()).toEqual(['offer_bild', 'offer_logo']);
  });
});

describe('0.406 Positions-Kachel', async () => {
  const { defaultTile, growTile, textHeight, cleanOfferLayout: clean } = await import('./offer-layout');
  it('Optionen wachsen, darunter rutscht nach, Rahmen wächst mit', () => {
    const t = defaultTile(176);
    const g = growTile(t, (b) => (b.kind === 'options' ? 35 : null)); // 0.444: Optionen 25 hoch (ohne Maschinen-/Optionenpreis)
    const by = (id: string) => g.blocks.find((b) => b.id === id)!;
    expect(g.h).toBe(72);
    expect(by('t-opt').h).toBe(35);
    expect(by('t-p3').y).toBeCloseTo(61.5);
    expect(by('t-frame').h).toBe(72);
    expect(by('t-pos').y).toBe(1.6);
  });
  it('ohne Mehrbedarf bleibt alles', () => {
    const t = defaultTile();
    expect(growTile(t, () => 1).h).toBe(t.h);
  });
  it('Texthöhe wächst mit Länge', () => {
    expect(textHeight('a'.repeat(400), 100, 9)).toBeGreaterThan(textHeight('a', 100, 9) * 3);
  });
  it('Kachel und Tabelle überstehen das Säubern', async () => {
    const { defaultOfferLayout: d, defaultTable } = await import('./offer-layout');
    const l = { ...d(), tile: defaultTile(), table: defaultTable() };
    expect(clean(JSON.parse(JSON.stringify(l)))).toEqual(l);
  });
});

describe('0.408 selbst gestaltete Seiten', () => {
  it('own nur bei Inhaltsseiten, Kachel-Schalter bleiben', () => {
    const l = cleanOfferLayout({ ...defaultOfferLayout(), pages: [
      { id: 'a', kind: 'summary', title: 'Z', paper: 'follow', blocks: [], own: true },
      { id: 'b', kind: 'cover', title: 'D', paper: 'first', blocks: [], own: true },
    ], tile: { h: 50, gap: 4, blocks: [], noTitle: true, noSum: true } })!;
    expect(l.pages[0].own).toBe(true);
    expect(l.pages[1].own).toBeUndefined();
    expect(l.tile?.noTitle).toBe(true);
    expect(l.tile?.noSum).toBe(true);
  });
  it('Bereichs- und Listensummen gelten nicht als unbekannt', () => {
    const v = buildVars({ system: {}, line: [], globals: [] });
    expect(unknownLayoutVars('{Summe Halle 1} {Leistung gesamt} {Quatsch}', v)).toEqual(['Quatsch']);
  });
});

describe('0.446 alte Kachel: nur Gesamtpreis', async () => {
  const { cleanOfferLayout: clean, defaultOfferLayout: d, defaultTile } = await import('./offer-layout');
  it('unveränderte Zeilen Maschinenpreis/Optionen fallen weg, geänderte bleiben', () => {
    const base = defaultTile(176);
    const old = { ...base, blocks: [...base.blocks.map((b) => (b.id === 't-opt' ? { ...b, h: 14 } : b)),
      { id: 't-p1', kind: 'text', x: 50, y: 40, w: 60, h: 4.5, text: 'Maschinenpreis' }, { id: 't-p1v', kind: 'text', x: 124, y: 40, w: 50, h: 4.5, text: '{Maschinenpreis}' },
      { id: 't-p2', kind: 'text', x: 50, y: 45, w: 60, h: 4.5, text: 'Optionen' }, { id: 't-p2v', kind: 'text', x: 124, y: 45, w: 50, h: 4.5, text: '{Optionenpreis}' }] };
    const t = clean({ ...d(), tile: old })?.tile;
    expect(t?.blocks.some((b) => b.id.startsWith('t-p1') || b.id.startsWith('t-p2'))).toBe(false);
    expect(t?.blocks.find((b) => b.id === 't-opt')?.h).toBe(25);
    const own = { ...old, blocks: old.blocks.map((b) => (b.id === 't-p1' ? { ...b, text: 'Preis Maschine' } : b)) };
    expect(clean({ ...d(), tile: own })?.tile?.blocks.some((b) => b.id === 't-p1')).toBe(true);
  });
});
