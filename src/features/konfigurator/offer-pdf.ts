/**
 * Angebot als PDF (0.040, neu gestaltet 0.129). Wird erst beim Klick nachgeladen und komplett im Browser erzeugt
 * (kostenlos, kein Server).
 *
 * Aufbau 0.129 (Basti, 2026-11-13), jeder Teil im Auswahlfenster an/aus:
 *  1. Deckblatt: Anlage als Zeichnung (ohne Kurzzeichen und Overlays), Überschrift Kunde + Standort, darunter Layoutnummer
 *  2. Zusammenfassung + Positionsübersicht auf einer Seite; passt die Übersicht nicht mehr drauf, beginnt sie auf einer neuen Seite
 *  3. Gesamtansicht mit Positionsnummern (eigene Seite)
 *  4. Positionen im Detail; nach Bereichen gegliedert beginnt jeder Bereich auf einer neuen Seite
 *  5. Technische Listen (je Infofeld eine Seite): einzeln, je Bereich und gesamt
 */
import type { Content, ContentTable, TDocumentDefinitions } from 'pdfmake/interfaces';
import { kennung } from '@/domain/catalog';
import { L, T, dateText, euro, missingTexts, num, offerLang, setOfferLang, type Lang, type LangDict } from '@/domain/offer-i18n';
import type { Offer, OfferAccessory, OfferHead, OfferPosition, OfferSection } from '@/domain/offer';
import type { InfoList, InfoListRow } from '@/domain/offer-lists';
import { extrasTotal } from '@/domain/offer-extras';
import { CAPA_FIELDS, fmtN, type CapaCut, type CapaReport } from '@/domain/simulation/capa-report';
import { MM, TILE_VARS, growTile, textHeight, fillVars, type PageKind, type TableDesign, type TileDesign, type VarMap } from '@/domain/offer-layout';
import { blockText, blocksContent, optionLines, optionsHeight } from './offer-blocks';
import type { DesignAssets } from './offer-layout-pdf';

/** 0.404: Akzentfarbe kommt im Layout-Modus aus dem Angebots-Layout */
let ACCENT = '#2563eb';
const INK = '#1f2328';
const MUTED = '#57606a';
const LINE = '#d0d7de';
const SOFT = '#f6f8fa';
const HEAD_BG = '#eef2f7';

/** Welche Teile ins Angebot kommen (0.129) */
export interface OfferParts {
  cover: boolean;
  summary: boolean;
  table: boolean;
  picture: boolean;
  details: boolean;
  /** 0.190: Kapazität (eigene Seite, nach den Positionen) */
  capa?: boolean;
}

export interface OfferPdfInput {
  /** 0.408: alle technischen Listen (auch nicht angehakte) für {<Liste> gesamt} */
  sumLists?: InfoList[];
  plantName: string;
  head: OfferHead;
  offer: Offer;
  parts: OfferParts;
  /** Deckblatt: Anlage als Zeichnung (Daten-URL) */
  drawing: string | null;
  /** Gesamtbild der Linie mit Positionsnummern (JPEG/PNG-Daten-URL) */
  overview: string | null;
  /** Vorschaubild je Position (uid → Daten-URL) */
  images: Map<string, string>;
  /** Positionen (uid), bei denen ein Bild stehen soll (0.052); ohne geladenes Bild kommt ein Platzhalter */
  pictures?: Set<string>;
  /** Bereiche mit Zwischensumme (0.046, beim Angebot eingeschaltet); fehlt = eine Liste */
  sections?: OfferSection[];
  /** technische Listen (schon nach Auswahl gefiltert) */
  lists: InfoList[];
  /** 0.190: Kapazität der Linie (Reiter 📊) */
  capa?: CapaReport | null;
  /** 0.190: nur die Kapazität als eigenes PDF (Kopf/Fuß „Kapazität“ statt „Angebot“) */
  only?: 'capa';
  /** 0.404: Angebots-Layout aus dem Admin (fehlt = bisheriges Angebot) */
  design?: DesignAssets;
  /** 0.413: Sprache des Dokuments (fehlt = Deutsch) und ihr Wörterbuch */
  lang?: Lang;
  dict?: LangDict | null;
  /** 0.413: hier landen fehlende Übersetzungen (deutscher Text blieb stehen) */
  missing?: string[];
}

async function loadPdfMake() {
  const pdfMake = (await import('pdfmake/build/pdfmake')).default;
  const vfs = (await import('pdfmake/build/vfs_fonts')).default;
  pdfMake.addVirtualFileSystem(vfs);
  return pdfMake;
}

/** 0.409: Angebot als PDF-Bytes (für Live-Vorschau und Herunterladen) */
export async function offerPdfBytes(input0: OfferPdfInput): Promise<Uint8Array> {
  const pdfMake = await loadPdfMake();
  // 0.413: Sprache fürs Erzeugen; Katalogtexte der Positionen vorab übersetzen
  setOfferLang(input0.lang ?? 'de', input0.dict);
  try {
    const input = localizeInput(input0);
    const out = await offerPdfBytesIn(input, pdfMake);
    input0.missing?.push(...missingTexts());
    return out;
  } finally { setOfferLang('de'); }
}

/** 0.413: Katalogtexte (Maschinenname, Infotext, Optionen, Verkaufs-Info-Namen) in die Angebotssprache */
function localizeInput(input: OfferPdfInput): OfferPdfInput {
  if (offerLang() === 'de') return input;
  const pos = (p: OfferPosition): OfferPosition => ({
    ...p,
    asset: { ...p.asset, name: L(p.asset.name) },
    info: L(p.info),
    accessories: p.accessories.map((a) => ({ ...a, art: L(a.art), text: a.text === a.art ? L(a.text) : L(a.text) })),
  });
  const offer = { ...input.offer, positions: input.offer.positions.map(pos) };
  const byUid = new Map(offer.positions.map((p) => [p.uid, p]));
  return {
    ...input,
    offer,
    head: { ...input.head, rows: input.head.rows.map((r) => ({ ...r, label: L(r.label) })) },
    sections: input.sections?.map((s) => ({ ...s, title: L(s.title), positions: s.positions.map((p) => byUid.get(p.uid) ?? pos(p)) })),
  };
}

async function offerPdfBytesIn(input: OfferPdfInput, pdfMake: Awaited<ReturnType<typeof loadPdfMake>>): Promise<Uint8Array> {
  const render = async (doc: TDocumentDefinitions) => new Uint8Array(await pdfMake.createPdf(doc).getBuffer());
  if (input.design) {
    const { designedOfferPdf } = await import('./offer-layout-pdf');
    return designedOfferPdf(input, input.design, render);
  }
  return render(offerDocument(input));
}

/** 0.409: fertige PDF-Bytes herunterladen */
export function saveBytes(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadOfferPdf(input: OfferPdfInput, fileName: string): Promise<void> {
  const pdfMake = await loadPdfMake();
  if (input.design) {
    // 0.404: Seiten nach dem Angebots-Layout (Admin) – einzeln erzeugt und mit Briefpapier zusammengesetzt
    const { designedOfferPdf } = await import('./offer-layout-pdf');
    const bytes = await designedOfferPdf(input, input.design, async (doc) => new Uint8Array(await pdfMake.createPdf(doc).getBuffer()));
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  await pdfMake.createPdf(offerDocument(input)).download(fileName);
}

/**
 * 0.404: Inhalt je Seitenart für das Angebots-Layout (gleiche Bausteine wie das bisherige Angebot).
 * Fehlt etwas (z. B. keine Kapazität), kommt die Seitenart nicht vor.
 */
export function offerSectionsContent(input: OfferPdfInput): Partial<Record<PageKind, Content[]>> {
  const { head, offer, parts, overview, images, pictures, sections, lists } = input;
  const grouped = sections?.length ? sections : null;
  const out: Partial<Record<PageKind, Content[]>> = {};
  const brk = (c: Content): Content => ({ stack: [c], pageBreak: 'before' } as Content);
  if (parts.summary) out.summary = [summary(head, offer, grouped, lists)];
  const d = input.design;
  if (parts.table) out.table = [d?.layout.table ? designedTable(offer, grouped, d.layout.table, images, d.fields ?? []) : overviewTable(offer, grouped, false)];
  if (parts.picture && overview) out.picture = [title('Gesamtansicht', 'Anlage mit Positionsnummern'), { image: overview, fit: [WIDTH, 640], alignment: 'center', margin: [0, 6, 0, 0] }];
  if (parts.details) {
    // 0.406: selbst gestaltete Kachel statt des bisherigen Kastens
    const tile = d?.layout.tile;
    const box = (p: OfferPosition) => (tile && d ? tileContent(p, tile, d.vars, d, images.get(p.uid) ?? null, d.fields ?? [])
      : positionBox(p, images.get(p.uid), !!pictures?.has(p.uid) || images.has(p.uid)));
    const c: Content[] = [];
    if (grouped) {
      grouped.forEach((sec, i) => {
        const part: Content[] = [...(i === 0 && !tile?.noTitle ? [title(T('Positionen im Detail'), plural(offer.positions.length, 'Position', 'Positionen'))] : []), areaHead(sec), ...sec.positions.map(box), subLine(sec)];
        if (i > 0) part[0] = brk(part[0]);
        c.push(...part);
      });
    } else c.push(...(tile?.noTitle ? [] : [title(T('Positionen im Detail'), plural(offer.positions.length, 'Position', 'Positionen'))]), ...offer.positions.map(box));
    if (!tile?.noSum) c.push(sumLine(offer));
    if (!c.length) c.push({ text: ' ' });
    out.details = c;
  }
  if (parts.capa && input.capa) out.capa = capaContent(input.capa);
  if (lists.length) {
    const c: Content[] = [];
    lists.forEach((l, i) => { const part = infoListContent(l); if (i > 0) part[0] = brk(part[0]); c.push(...part); });
    out.lists = c;
  }
  return out;
}

/** 0.404: Grundeinstellungen (Schrift, Stile) – gleich für bisheriges Angebot und Layout */
export function offerStyles(): Pick<TDocumentDefinitions, 'defaultStyle' | 'styles'> {
  return {
    defaultStyle: { font: 'Roboto', fontSize: 9.5, color: INK, lineHeight: 1.18 },
    styles: {
      kicker: { fontSize: 8.5, bold: true, color: ACCENT, characterSpacing: 2 },
      h1: { fontSize: 18, bold: true, color: INK },
      sub: { fontSize: 9.5, color: MUTED },
      th: { bold: true, color: MUTED, fontSize: 8 },
      caption: { fontSize: 7.5, color: MUTED },
      muted: { color: MUTED },
      label: { fontSize: 8, color: MUTED },
    },
  };
}

/** 0.404: Akzentfarbe und Breite für die Dauer einer Erzeugung setzen */
export function withLayoutFrame<T>(accent: string, width: number, fn: () => T): T {
  const a = ACCENT, w = WIDTH;
  ACCENT = accent; WIDTH = width;
  try { return fn(); } finally { ACCENT = a; WIDTH = w; }
}

/** 0.190 (Basti): Kapazität als eigenes PDF – gleicher Kopf/Fuß wie das Angebot */
export async function downloadCapaPdf(o: { plantName: string; head: OfferHead; capa: CapaReport }, fileName: string): Promise<void> {
  const offer = { positions: [] } as unknown as Offer;
  await downloadOfferPdf({ plantName: o.plantName, head: o.head, offer, parts: { cover: false, summary: false, table: false, picture: false, details: false, capa: true },
    drawing: null, overview: null, images: new Map(), lists: [], capa: o.capa, only: 'capa' }, fileName);
}

// 0.413: Zahlen, Euro und Datum im Format der Angebotssprache
const date = () => dateText();
const fmt = (n: number) => num(n);
const formatEuro = (n: number) => euro(n);
const withUnit = (n: number, unit?: string) => `${fmt(n)}${unit ? ` ${unit}` : ''}`;
/** 0.413: Zeilen wie „Hauptware (5 Stück)“ der Kapazität übersetzen */
const capaLabel = (s: string) => { const m = /^(Hauptware|Seitenware) \((.+) Stück\)$/.exec(s); return m ? T(`${m[1]} ({0} Stück)`, m[2]) : T(s); };
const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? T(one) : T(many)}`;

/** Seitenbreite A4 minus Ränder */
/** 0.404: im Layout-Modus aus den Rändern des Layouts */
let WIDTH = 595.28 - 2 * 48;

export function offerDocument(input: OfferPdfInput): TDocumentDefinitions {
  const { plantName, head, offer, parts, drawing, overview, images, pictures, sections, lists } = input;
  const grouped = sections?.length ? sections : null;
  const content: Content[] = [];
  /** neuer Teil; `page` = beginnt auf einer neuen Seite (außer ganz vorne) */
  const part = (page: boolean, ...c: Content[]) => {
    if (page && content.length) c[0] = { stack: [c[0]], pageBreak: 'before' } as Content;
    content.push(...c);
  };

  if (parts.cover) part(false, cover(head, plantName, drawing));
  if (parts.summary) part(true, summary(head, offer, grouped, lists));
  if (parts.table) part(!parts.summary, overviewTable(offer, grouped, parts.summary));
  if (parts.picture && overview) {
    part(true, title(T('Gesamtansicht'), T('Anlage mit Positionsnummern')), { image: overview, fit: [WIDTH, 640], alignment: 'center', margin: [0, 6, 0, 0] });
  }
  if (parts.details) {
    const box = (p: OfferPosition) => positionBox(p, images.get(p.uid), !!pictures?.has(p.uid) || images.has(p.uid));
    if (grouped) {
      grouped.forEach((sec, i) => {
        part(true, ...(i === 0 ? [title(T('Positionen im Detail'), plural(offer.positions.length, 'Position', 'Positionen'))] : []), areaHead(sec), ...sec.positions.map(box), subLine(sec));
      });
    } else part(true, title(T('Positionen im Detail'), plural(offer.positions.length, 'Position', 'Positionen')), ...offer.positions.map(box));
    content.push(sumLine(offer));
  }
  if (parts.capa && input.capa) part(true, ...capaContent(input.capa));
  for (const l of lists) part(true, ...infoListContent(l));
  if (!content.length) content.push({ text: T('Keine Abschnitte gewählt.'), style: 'muted' });

  return {
    pageSize: 'A4',
    pageMargins: [48, 58, 48, 56],
    info: { title: `${T(input.only === 'capa' ? 'Kapazität' : 'Angebot')} ${head.title}`, subject: plantName },
    ...offerStyles(),
    pageBreakBefore: (node, q) =>
      // Positionsübersicht passt nicht mehr unter die Zusammenfassung → auf eine neue Seite
      node.id === 'pos-overview' && node.pageNumbers.length > 1 && q.getPreviousNodesOnPage().length > 0,
    header: (page: number) => (parts.cover && page === 1 ? null : {
      margin: [48, 24, 48, 0],
      columns: [
        { text: head.title, style: 'caption', bold: true },
        { text: head.layout ? `${T('Layout')} ${head.layout}` : plantName, style: 'caption', alignment: 'right' },
      ],
    }),
    footer: (page: number, pages: number) => (parts.cover && page === 1 ? {
      margin: [48, 4, 48, 0],
      columns: [
        { stack: [{ text: T('Datum'), style: 'label' }, { text: date(), bold: true, fontSize: 9.5 }] },
        { stack: [{ text: T('Erstellt mit'), style: 'label' }, { text: `${T('Konfigurator')} ${__APP_VERSION__}`, fontSize: 9.5 }], alignment: 'right' },
      ],
    } : {
      margin: [48, 22, 48, 0],
      columns: [
        { text: `${T(input.only === 'capa' ? 'Kapazität' : 'Angebot')} · ${plantName}`, style: 'caption' },
        { text: `${date()} · ${T('Konfigurator')} ${__APP_VERSION__}`, style: 'caption', alignment: 'center' },
        { text: T('Seite {0} von {1}', page, pages), style: 'caption', alignment: 'right' },
      ],
    }),
    background: (page: number) => (parts.cover && page === 1
      ? { canvas: [{ type: 'rect', x: 0, y: 0, w: 595.28, h: 10, color: ACCENT }, { type: 'rect', x: 0, y: 831.89, w: 595.28, h: 10, color: HEAD_BG }] }
      : { canvas: [{ type: 'rect', x: 0, y: 0, w: 595.28, h: 4, color: ACCENT }] }) as Content,
    content,
  };
}

/** Überschrift eines Teils: kleine Kennzeile, großer Titel, dünne Linie */
function title(text: string, sub?: string): Content {
  return {
    margin: [0, 0, 0, 12],
    stack: [
      { text: text.toUpperCase(), style: 'kicker' },
      ...(sub ? [{ text: sub, style: 'sub', margin: [0, 2, 0, 0] }] : []),
      { canvas: [{ type: 'line', x1: 0, y1: 6, x2: WIDTH, y2: 6, lineWidth: 0.8, lineColor: LINE }] },
    ],
  } as Content;
}

// ---------- Deckblatt ----------

function cover(head: OfferHead, plantName: string, drawing: string | null): Content {
  const lines: Content[] = [
    { text: T('Angebot').toUpperCase(), style: 'kicker', fontSize: 10, margin: [0, 18, 0, 10] },
    { text: head.title, fontSize: 28, bold: true, lineHeight: 1.05 },
  ];
  if (head.layout) lines.push({ text: [{ text: `${T('Layout')}  `, color: MUTED }, { text: head.layout, bold: true }], fontSize: 15, margin: [0, 8, 0, 0] });
  if (plantName && plantName !== head.title) lines.push({ text: plantName, fontSize: 11, color: MUTED, margin: [0, 6, 0, 0] });
  const pic: Content = drawing
    ? { image: drawing, fit: [WIDTH, 520], alignment: 'center', margin: [0, 60, 0, 0] }
    : { text: T('Keine Zeichnung (Anlage ohne 3D-Modelle)'), style: 'muted', alignment: 'center', margin: [0, 200, 0, 0] };
  return {
    stack: [
      ...lines,
      pic,
    ],
  } as Content;
}

// ---------- Summen (0.431 mit Montage/Elektrik) ----------

/** Gesamtsumme netto: Mechanik (alle Positionen) + Montage/Elektrik pauschal */
export const grossOf = (offer: Offer) => offer.total + extrasTotal(offer.extras);
const extraLabel = (e: NonNullable<Offer['extras']>[number]) => T('{0} ({1} % vom Mechanik-Angebot)', T(e.label), num(e.pct));
/** Summenzeilen: ohne Zuschläge „Summe netto (n Positionen)“, sonst Summe Mechanik, Montage, Elektrik, Gesamtsumme netto */
function totalRows(offer: Offer): { label: string; value: number; total: boolean }[] {
  const n = plural(offer.positions.length, 'Position', 'Positionen');
  if (!offer.extras?.length) return [{ label: T('Summe netto ({0})', n), value: offer.total, total: true }];
  return [
    { label: T('Summe Mechanik ({0})', n), value: offer.total, total: false },
    ...offer.extras.map((e) => ({ label: extraLabel(e), value: e.amount, total: false })),
    { label: T('Gesamtsumme netto'), value: grossOf(offer), total: true },
  ];
}

// ---------- Zusammenfassung ----------

function summary(head: OfferHead, offer: Offer, grouped: OfferSection[] | null, lists: InfoList[]): Content {
  const machines = offer.positions.reduce((s, p) => s + p.machinePrice, 0);
  const options = offer.positions.reduce((s, p) => s + p.accessoryPrice, 0);
  const tile = (label: string, value: string, accent = false): Content => ({
    table: { widths: ['*'], body: [[{ stack: [{ text: label, style: 'label' }, { text: value, fontSize: accent ? 14 : 13, bold: true, color: accent ? ACCENT : INK, margin: [0, 2, 0, 0] }], margin: [8, 6, 8, 6] }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => (accent ? '#eaf1ff' : SOFT), paddingLeft: () => 0, paddingRight: () => 0 },
  } as Content);
  const tiles: Content[] = [
    tile(T('Positionen').replace(/^./, (x) => x.toUpperCase()), num(offer.positions.length)),
    ...(grouped ? [tile(T('Bereiche'), num(grouped.length))] : []),
    tile(T('Gesamtpreis netto'), formatEuro(grossOf(offer)), true),
  ];
  const kv = (rows: [string, string, boolean?][]): Content => ({
    table: { widths: ['auto', '*'], body: rows.map(([k, v, b]) => [{ text: k, style: 'muted' }, { text: v, bold: !!b, alignment: 'right' }]) },
    layout: { hLineWidth: (i: number, node: ContentTable) => (i > 0 && i < node.table.body.length ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 3.5, paddingBottom: () => 3.5 },
  } as Content);
  const prices: [string, string, boolean?][] = [
    [T('Maschinen'), formatEuro(machines)],
    [T('Optionen'), formatEuro(options)],
    ...(grouped ? grouped.map((s) => [s.title, formatEuro(s.total)] as [string, string]) : []),
    ...(offer.extras?.length ? [[T('Summe Mechanik'), formatEuro(offer.total), true] as [string, string, boolean], ...offer.extras.map((e) => [extraLabel(e), formatEuro(e.amount)] as [string, string])] : []),
  ];
  const left: Content[] = [{ text: T('Anlage'), bold: true, margin: [0, 0, 0, 4] }];
  left.push(head.rows.length ? kv(head.rows.map((r) => [r.label, r.value])) : { text: T('Keine Verkaufs-Infos eingetragen.'), style: 'muted' });
  const right: Content[] = [{ text: T('Preise'), bold: true, margin: [0, 0, 0, 4] }, kv(prices), {
    margin: [0, 4, 0, 0],
    table: { widths: ['*', 'auto'], body: [[{ text: T('Summe netto'), bold: true }, { text: formatEuro(grossOf(offer)), bold: true, alignment: 'right' }]] },
    layout: { hLineWidth: (i: number) => (i === 0 ? 1.2 : 0), vLineWidth: () => 0, hLineColor: () => INK, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 4 },
  } as Content];
  const sums = lists.filter((l) => l.numeric);
  if (sums.length) {
    right.push({ text: T('Technik gesamt'), bold: true, margin: [0, 14, 0, 4] });
    right.push(kv(sums.map((l) => [L(l.label), withUnit(l.total, l.unit)])));
  }
  if (offer.missing) right.push({ text: T('{0} Position(en) ohne Maschine im Katalog wurden weggelassen.', offer.missing), style: 'caption', margin: [0, 6, 0, 0] });
  return {
    stack: [
      title(T('Zusammenfassung'), head.layout ? `${head.title} · ${T('Layout')} ${head.layout}` : head.title),
      { columns: tiles.map((t) => ({ width: '*', stack: [t] })), columnGap: 8, margin: [0, 0, 0, 16] },
      { columns: [{ width: '*', stack: left }, { width: '*', stack: right }], columnGap: 24, margin: [0, 0, 0, 22] },
    ],
  } as Content;
}

// ---------- Positionsübersicht ----------

/** 0.296 (Basti): mehrzeiliges Kurzzeichen („Zv4“ / „VS“) mittig */
const tagCell = (t: string): Content => (t.includes('\n') ? { text: t, alignment: 'center' } : t);

function overviewTable(offer: Offer, grouped: OfferSection[] | null, afterSummary: boolean): Content {
  const row = (p: OfferPosition) => [
    { text: p.pos, bold: true }, tagCell(p.label), p.uid === 'fence:all' ? p.asset.name : kennung(p.asset), // 0.289: Zaun komplett ohne Kennung
    { text: formatEuro(p.machinePrice), alignment: 'right' },
    { text: formatEuro(p.accessoryPrice), alignment: 'right' },
    { text: formatEuro(p.total), alignment: 'right', bold: true },
  ];
  const kinds: string[] = ['head'];
  const body: unknown[][] = [];
  if (grouped) {
    for (const sec of grouped) {
      body.push([{ text: [{ text: '■ ', color: sec.color }, { text: sec.title }, { text: `   ${T('Pos. {0}', sec.range)}`, color: MUTED, bold: false, fontSize: 8 }], colSpan: 6, bold: true, fontSize: 9.5, margin: [0, 3, 0, 0] }, '', '', '', '', '']);
      kinds.push('area');
      for (const p of sec.positions) { body.push(row(p)); kinds.push('row'); }
      body.push([{ text: T('Zwischensumme {0}', sec.title), colSpan: 5, bold: true, alignment: 'right' }, '', '', '', '', { text: formatEuro(sec.total), bold: true, alignment: 'right' }]);
      kinds.push('sub');
    }
  } else for (const p of offer.positions) { body.push(row(p)); kinds.push('row'); }
  for (const r of totalRows(offer)) {
    body.push([{ text: r.label, colSpan: 5, bold: true, fontSize: r.total ? 10.5 : 9 }, '', '', '', '', { text: formatEuro(r.value), bold: true, fontSize: r.total ? 10.5 : 9, alignment: 'right' }]);
    kinds.push(r.total ? 'total' : 'sum');
  }
  const th = (t: string, right = false) => ({ text: t, style: 'th', alignment: right ? 'right' : 'left' });
  const last = kinds.length - 1;
  return {
    id: 'pos-overview',
    stack: [
      title(T('Positionsübersicht'), afterSummary ? undefined : plural(offer.positions.length, 'Position', 'Positionen')),
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [26, 34, '*', 66, 60, 70],
          body: [[th(T('Pos.')), th(T('Kurzz.')), th(T('Maschine')), th(T('Maschine'), true), th(T('Optionen'), true), th(T('Gesamt'), true)], ...body],
        },
        layout: {
          hLineWidth: (i: number) => (i === last ? 1.2 : i === 0 ? 0 : 0.5),
          vLineWidth: () => 0,
          hLineColor: (i: number) => (i === last ? INK : LINE),
          paddingTop: () => 4, paddingBottom: () => 4,
          fillColor: (r: number) => (kinds[r] === 'head' ? HEAD_BG : kinds[r] === 'sub' ? SOFT : null),
        },
        fontSize: 8.5,
      },
    ],
  } as Content;
}

// ---------- Positionen im Detail ----------

function areaHead(sec: OfferSection): Content {
  return {
    margin: [0, 0, 0, 10],
    table: { widths: [4, '*', 'auto'], body: [[{ text: '', fillColor: sec.color }, { text: sec.title, bold: true, fontSize: 14, margin: [6, 1, 0, 1] }, { text: T('Pos. {0}', sec.range), style: 'muted', fontSize: 9, margin: [0, 5, 0, 0] }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0 },
  } as Content;
}

function subLine(sec: OfferSection): Content {
  return {
    margin: [0, 0, 0, 14],
    table: { widths: ['*', 'auto'], body: [[{ text: T('Zwischensumme {0}', sec.title), bold: true }, { text: formatEuro(sec.total), bold: true, alignment: 'right' }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => HEAD_BG, paddingTop: () => 5, paddingBottom: () => 5 },
  } as Content;
}

function sumLine(offer: Offer): Content {
  return {
    margin: [0, 8, 0, 0],
    table: {
      widths: ['*', 'auto'],
      body: totalRows(offer).map((r) => [
        { text: r.label, bold: true, fontSize: r.total ? 12 : 10 },
        { text: formatEuro(r.value), bold: true, fontSize: r.total ? 12 : 10, alignment: 'right' },
      ]),
    },
    layout: { hLineWidth: (i: number, node: ContentTable) => (i === 0 ? 1.5 : i === node.table.body.length - 1 && i > 0 ? 0.8 : 0), vLineWidth: () => 0, paddingTop: () => 6 },
  } as Content;
}

/** `withPicture`: Bildspalte zeigen – mit Bild oder, wenn keins da ist, mit Platzhalter */
function positionBox(p: OfferPosition, image: string | undefined, withPicture: boolean): Content {
  // 0.249 (Basti): je gewählter Option (GO oder NGO) eine Zeile, dahinter ihr Preis – rechtsbündig wie die Preise darunter
  const optionRow = (a: OfferAccessory) => {
    const lines = a.text.split('\n').map((l) => l.trim()).filter(Boolean);
    const head = a.go || a.text === a.art ? lines[0] ?? a.art : `${a.art}: ${lines[0] ?? ''}`;
    return [
      // 0.250: Kurzzeichen der Option (z. B. Me1) vorne, fett in der Kurzzeichen-Farbe
      { stack: [{ text: a.tag ? [{ text: `${a.tag}  `, bold: true, color: ACCENT }, head] : head }, ...lines.slice(1).map((l) => ({ text: l, color: MUTED, margin: [8, 0, 0, 0] }))] },
      { text: formatEuro(a.price ?? 0), alignment: 'right', noWrap: true },
    ];
  };
  const options = p.accessories.map(optionRow);
  const rows: unknown[][] = [
    [{ text: T('Optionen'), bold: true, fontSize: 9.5, color: ACCENT, colSpan: 2 }, ''],
    ...(options.length ? options : [[{ text: T('keine Optionen gewählt'), style: 'muted', colSpan: 2 }, '']]),
    [T('Maschinenpreis'), { text: formatEuro(p.machinePrice), alignment: 'right', noWrap: true }],
    [T('Optionen'), { text: formatEuro(p.accessoryPrice), alignment: 'right', noWrap: true }],
    [{ text: p.pos ? T('Gesamtpreis Pos. {0}', p.pos) : T('Gesamtpreis'), bold: true }, { text: formatEuro(p.total), bold: true, alignment: 'right', noWrap: true }],
  ];
  const firstPrice = 1 + Math.max(options.length, 1);
  const last = rows.length - 1;
  const fontOf = (r: number) => (r > 0 && r < firstPrice ? 9 : 10);
  const table: Content = {
    table: {
      widths: ['*', 'auto'],
      body: rows.map((r, i) => r.map((c) => (typeof c === 'string' ? { text: c, fontSize: fontOf(i) } : { fontSize: fontOf(i), ...(c as object) }))),
    },
    layout: {
      hLineWidth: (i: number) => (i === last ? 0.8 : 0),
      vLineWidth: () => 0,
      paddingLeft: () => 0,
      paddingRight: () => 0,
      paddingTop: (i: number) => (i === firstPrice ? 10 : i === 0 ? 0 : 2),
      paddingBottom: (i: number) => (i === 0 ? 3 : 2),
    },
  } as Content;

  const picture: Content = image
    ? { image, fit: [142, 142], alignment: 'center' } // 0.293 (Basti): quadratisch 5 × 5 cm
    : {
      table: { widths: [138], heights: [138], body: [[{ text: T('kein Vorschaubild\n(kein 3D-Modell)'), alignment: 'center', style: 'caption', margin: [0, 58, 0, 0] }]] },
      layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => LINE, vLineColor: () => LINE, fillColor: () => SOFT, hLineStyle: () => ({ dash: { length: 3, space: 2 } }), vLineStyle: () => ({ dash: { length: 3, space: 2 } }) },
    } as Content;

  // 0.249 (Basti): Kurzzeichen und Name fluchten mit der Textspalte darunter (rechts neben dem Bild)
  const PIC = 142, GAP = 12, INSET = 2;
  const badge: Content = { table: { body: [[{ text: p.pos ? T('Pos. {0}', p.pos) : T('Schutzzaun'), color: '#ffffff', bold: true, fillColor: ACCENT, margin: [3, 0, 3, 0] }]] }, layout: 'noBorders' } as Content;
  return {
    unbreakable: true,
    margin: [0, 0, 0, 12],
    table: {
      widths: ['*'],
      body: [
        [{
          fillColor: HEAD_BG,
          columns: [
            withPicture ? { width: INSET + PIC + GAP, stack: [badge] } : { width: 'auto', stack: [badge], margin: [0, 0, 6, 0] },
            { width: 'auto', text: p.label, bold: true, margin: [0, 2, 0, 0], ...(p.label.includes('\n') ? { alignment: 'center' as const } : {}) },
            { width: '*', text: p.uid === 'fence:all' ? p.asset.name : kennung(p.asset), margin: [8, 2, 0, 0] },
          ],
          columnGap: 0,
        }],
        [{
          columns: [
            ...(withPicture ? [{ width: PIC, stack: [picture] }] : []),
            {
              width: '*',
              stack: [
                ...(p.info ? [{ text: p.info, fontSize: 9, margin: [0, 0, 0, p.specs ? 2 : 5] }] : []),
                ...(p.specs ? [{ text: p.specs, fontSize: 9, style: 'muted', margin: [0, 0, 0, p.code ? 2 : 5] }] : []),
                ...(p.code ? [{ text: [{ text: `${L('Maschinencode')}: `, style: 'muted' }, { text: p.code, bold: true }], fontSize: 9, margin: [0, 0, 0, 5] }] : []),
                table,
              ],
            },
          ],
          columnGap: GAP,
          margin: [INSET, 4, 2, 4],
        }],
      ],
    },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => LINE, vLineColor: () => LINE, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 5, paddingBottom: () => 5 },
  } as Content;
}

// ---------- Technische Listen ----------

function infoListContent(l0: InfoList): Content[] {
  // 0.413: Listen-, Feld- und Optionsnamen in der Angebotssprache
  const optL = (o: string) => o.split(': ').map((x) => L(x)).join(': ');
  const l: InfoList = { ...l0, label: L(l0.label), ...(l0.perLabel ? { perLabel: L(l0.perLabel) } : {}),
    rows: l0.rows.map((r) => ({ ...r, option: r.option ? optL(r.option) : r.option, value: typeof r.value === 'string' ? L(r.value) : r.value })),
    ...(l0.sections ? { sections: l0.sections.map((x) => ({ ...x, title: L(x.title), rows: x.rows.map((r) => ({ ...r, option: r.option ? optL(r.option) : r.option, value: typeof r.value === 'string' ? L(r.value) : r.value })) })) } : {}) };
  const unit = l.unit ? ` (${l.unit})` : '';
  const rows = l.rows.length;
  const sub = l.numeric
    ? `${plural(rows, 'Eintrag', 'Einträge')}${l.perLabel ? ` · ${l.perLabel} ${fmt(l.rows.reduce((x, r) => x + (r.qty ?? 1), 0))}` : ''} · ${T('gesamt')} ${withUnit(l.total, l.unit)}`
    : plural(rows, 'Eintrag', 'Einträge');
  const kinds: string[] = ['head'];
  const body: unknown[][] = [];
  // 0.130 je Stück: zusätzliche Spalten Anzahl und je Stück
  const per = !!l.perLabel;
  const n = per ? 7 : 5;
  const pad = (k: number) => Array.from({ length: k }, () => '');
  const line = (r: InfoListRow) => [
    { text: r.pos, bold: true }, tagCell(r.label),
    r.option ? { stack: [{ text: r.machine, color: MUTED, fontSize: 7.5 }, { text: r.option }] } : r.machine,
    { text: T(r.option ? 'Option' : 'Maschine'), color: r.option ? ACCENT : MUTED, fontSize: 7.5 },
    ...(per ? [{ text: fmt(r.qty ?? 1), alignment: 'right' }, { text: fmt(r.each ?? Number(r.value)), alignment: 'right' }] : []),
    { text: typeof r.value === 'number' ? fmt(r.value) : r.value, alignment: l.numeric ? 'right' : 'left', bold: l.numeric },
  ];
  const sumRow = (label: string, value: number, kind: string, qty: number) => {
    body.push([{ text: label, colSpan: per ? 4 : n - 1, bold: true, alignment: 'right' }, ...pad((per ? 4 : n - 1) - 1),
      ...(per ? [{ text: fmt(qty), bold: true, alignment: 'right' }, ''] : []),
      { text: withUnit(value, l.unit), bold: true, alignment: 'right', noWrap: true }]);
    kinds.push(kind);
  };
  const qtyOf = (rs: InfoListRow[]) => rs.reduce((x, r) => x + (r.qty ?? 1), 0);
  if (l.sections?.length) {
    for (const s of l.sections) {
      body.push([{ text: [{ text: '■ ', color: s.color }, { text: s.title }], colSpan: n, bold: true, margin: [0, 3, 0, 0] }, ...pad(n - 1)]);
      kinds.push('area');
      for (const r of s.rows) { body.push(line(r)); kinds.push('row'); }
      if (l.numeric) sumRow(T('Summe {0}', s.title), s.total, 'sub', qtyOf(s.rows));
    }
  } else for (const r of l.rows) { body.push(line(r)); kinds.push('row'); }
  if (l.numeric) sumRow(T('Gesamt {0}', l.label), l.total, 'total', qtyOf(l.rows));
  const th = (t: string, right = false) => ({ text: t, style: 'th', alignment: right ? 'right' : 'left' });
  const last = kinds.length - 1;
  const out: Content[] = [
    title(T('Technische Liste · {0}', `${l.label}${unit}`), sub),
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: per ? [26, 34, '*', 40, 44, 56, 64] : [26, 34, '*', 44, l.numeric ? 70 : 150],
        body: [[th(T('Pos.')), th(T('Kurzz.')), th(T('Maschine / Option')), th(T('Herkunft')),
          ...(per ? [th(l.perLabel!, true), th(`${T('je Stück')}${unit}`, true), th(`${T('gesamt')}${unit}`, true)] : [th(`${l.label}${unit}`, l.numeric)])], ...body],
      },
      layout: {
        hLineWidth: (i: number) => (l.numeric && i === last ? 1.2 : i === 0 ? 0 : 0.5),
        vLineWidth: () => 0,
        hLineColor: (i: number) => (l.numeric && i === last ? INK : LINE),
        paddingTop: () => 3.5, paddingBottom: () => 3.5,
        fillColor: (r: number) => (kinds[r] === 'head' ? HEAD_BG : kinds[r] === 'sub' ? SOFT : null),
      },
      fontSize: 8.5,
    } as Content,
  ];
  // Zahlen je Bereich zusätzlich als kurze Übersicht
  if (l.numeric && l.sections && l.sections.length > 1) {
    out.push({ unbreakable: true, stack: [{ text: T('Je Bereich'), bold: true, margin: [0, 16, 0, 4] }, {
      table: { widths: ['*', 'auto', 80], body: l.sections.map((s) => [{ text: [{ text: '■ ', color: s.color }, s.title] }, { text: plural(s.rows.length, 'Eintrag', 'Einträge'), style: 'muted' }, { text: withUnit(s.total, l.unit), alignment: 'right', bold: true }]) },
      layout: { hLineWidth: (i: number, node: ContentTable) => (i > 0 && i < node.table.body.length ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0, paddingTop: () => 3, paddingBottom: () => 3 },
      fontSize: 9,
    }] } as Content);
  }
  return out;
}

// ---------- 0.190: Kapazität ----------

function capaContent(c: CapaReport): Content[] {
  const { r, mix, act, tm, per } = c;
  const many = !!mix && mix.parts.length > 1;
  const th = (t: string, right = false) => ({ text: t, style: 'th', alignment: right ? 'right' : 'left' });
  const plainLayout = {
    hLineWidth: (i: number) => (i === 0 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => LINE,
    paddingTop: () => 3.5, paddingBottom: () => 3.5, fillColor: (row: number) => (row === 0 ? HEAD_BG : null),
  };
  const out: Content[] = [title(T('Kapazität'), `${T('Leistung und Mengen der Linie')}${many ? ` · ${T('{0} Schnittbilder nach Anteil', act.length)}` : ''}`)];
  // Kennzahlen als Kacheln
  out.push({
    columns: c.kpis.map((k) => ({
      table: { widths: ['*'], body: [[{ stack: [{ text: T(k.label), style: 'label' }, { text: k.value, fontSize: 15, bold: true, color: k.hl ? ACCENT : INK, margin: [0, 2, 0, 0] }] }]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => SOFT, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 6, paddingBottom: () => 6 },
    })),
    columnGap: 8, margin: [0, 0, 0, 12],
  } as Content);
  if (r.round) out.push({ text: T('Die Linie macht noch kein Schnittholz (keine Spaner/Sägen mit Funktionen). Stämme und Rundholz stimmen trotzdem.'), style: 'muted', margin: [0, 0, 0, 10] });
  // Arbeitszeit
  out.push({ text: T('Arbeitszeit'), bold: true, margin: [0, 0, 0, 4] }, {
    table: { widths: CAPA_FIELDS.map(() => '*'), body: [CAPA_FIELDS.map(([, label]) => th(T(label))), CAPA_FIELDS.map(([k, , unit]) => ({ text: `${fmtN(tm[k], tm[k] % 1 ? 1 : 0)}${unit ? ` ${unit}` : ''}`, bold: true }))] },
    layout: plainLayout, fontSize: 9, margin: [0, 0, 0, 12],
  } as Content);
  // je Stamm
  out.push({ text: T(many ? 'Je Stamm (Durchschnitt)' : 'Je Stamm'), bold: true, margin: [0, 0, 0, 4] }, {
    table: { widths: ['*', 90], body: c.perLog.map((x) => [capaLabel(x.label), { text: x.value, alignment: 'right', bold: true }]) },
    layout: { hLineWidth: (i: number, node: ContentTable) => (i > 0 && i < node.table.body.length ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0, paddingTop: () => 3, paddingBottom: () => 3 },
    fontSize: 9, margin: [0, 0, 0, 12],
  } as Content);
  // Mengen je Zeitraum
  out.push({ unbreakable: true, stack: [{ text: T('Mengen je Zeitraum'), bold: true, margin: [0, 0, 0, 4] }, {
    table: {
      headerRows: 1, widths: ['*', ...per.map(() => 62)],
      body: [[th(''), ...per.map((p) => ({ stack: [th(T(p.label), true), { text: `${fmtN(p.h, p.h % 1 ? 1 : 0)} h`, fontSize: 7, color: MUTED, alignment: 'right' }] }))],
        ...c.rows.map((x) => [{ text: [{ text: T(x.label), bold: true }, { text: `  ${x.unit === 'Stück' ? T('Stück') : x.unit}`, color: MUTED, fontSize: 7.5 }] }, ...x.values.map((v) => ({ text: v, alignment: 'right' }))])],
    },
    layout: plainLayout, fontSize: 9, margin: [0, 0, 0, 10],
  }] } as Content);
  out.push({ text: L(c.note), style: 'caption' });
  // 0.196 (Basti): Schnittbilder mit Bild, Anteil und Ausbeute je Schnittbild, darunter alle zusammen
  // 0.196 (Basti): am Ende, untereinander – Bild links, Daten geordnet daneben
  out.push({ text: T('Schnittbilder'), bold: true, fontSize: 11, pageBreak: 'before', margin: [0, 0, 0, 8] });
  // alle im gleichen Maßstab, damit man die Stämme vergleichen kann
  const scale = Math.max(...c.cuts.map(cutRadius));
  c.cuts.forEach((x, i) => out.push(cutRow(x, i + 1, many, scale)));
  const t = c.total;
  const right = (v: string, bold = false) => ({ text: v, alignment: 'right', bold });
  const m3 = (v: number) => `${fmtN(v, 3)} m³`;
  out.push({ unbreakable: true, stack: [{ text: T(many ? 'Alle Schnittbilder im Vergleich' : 'Übersicht'), bold: true, margin: [0, 6, 0, 4] }, {
    table: {
      headerRows: 1, widths: ['*', 42, 96, 46, 52, 52, 58],
      body: [[th(T('Schnittbild')), th(T('Anteil'), true), th(T('Stamm')), th(T('Ausbeute'), true), th(T('Hauptware'), true), th(T('Seitenware'), true), th(T('Schnittholz je Stamm'), true)],
        ...c.cuts.map((x) => [{ text: L(x.name), bold: true }, right(`${fmtN(x.sharePct, 1)} %`),
          `${fmtN(x.length / 1000, 1)} m · Ø ${fmtN(x.diaButt)}/${fmtN(x.diaTop)} mm`,
          right(x.r.round ? '–' : `${fmtN(x.r.yieldPct, 1)} %`, true), right(m3(x.r.mainM3)), right(m3(x.r.sideM3)), right(m3(x.r.mainM3 + x.r.sideM3))]),
        ...(t ? [[{ text: T('Alle zusammen'), bold: true, color: ACCENT }, right(`${num(100, 1, 1)} %`, true), { text: `Ø ${m3(t.logM3).replace(' m³', ' fm')} ${T('je Stamm')}`, color: MUTED },
          { text: r.round ? '–' : `${fmtN(t.yieldPct, 1)} %`, alignment: 'right', bold: true, color: ACCENT }, right(m3(t.mainM3), true), right(m3(t.sideM3), true), right(m3(t.mainM3 + t.sideM3), true)]] : []),
      ],
    },
    layout: { ...plainLayout, hLineWidth: (i: number, node: ContentTable) => (i === 0 ? 0 : t && i === node.table.body.length - 1 ? 1 : 0.5),
      hLineColor: (i: number, node: ContentTable) => (t && i === node.table.body.length - 1 ? INK : LINE) },
    fontSize: 8.5, margin: [0, 0, 0, 4],
  }, { text: T(many ? 'Anteil = Anteil an den Stämmen. „Alle zusammen“ = Mengen je Stamm nach Anteil gemittelt, Ausbeute = Schnittholz aller Schnittbilder / Rundholz aller Schnittbilder.' : 'Ausbeute = Schnittholz / Rundholz.'), style: 'caption', margin: [0, 0, 0, 12] }] } as Content);
  return out;
}

/** 0.196: ein Schnittbild als Zeile – Querschnitt links (wie im Reiter ✂), Daten geordnet rechts */
function cutRow(x: CapaCut, no: number, many: boolean, scale: number): Content {
  const r = x.r;
  const pic: Content = x.pieces.length ? { svg: cutSvg(x, scale), width: 150 } as Content
    : { text: T('noch rund – keine Bearbeitung'), style: 'muted', fontSize: 8, alignment: 'center', margin: [0, 60, 0, 60] };
  const sizes = (side: boolean) => {
    const m = new Map<string, number>();
    for (const p of x.pieces.filter((q) => (q.kind === 'side') === side)) {
      const us = p.pts.map((q) => q[0]), vs = p.pts.map((q) => q[1]);
      const k = `${fmtN(Math.max(...us) - Math.min(...us))} × ${fmtN(Math.max(...vs) - Math.min(...vs))} mm`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return [...m].map(([k, n]) => `${n} ${T('Stück')} ${k}`).join('\n');
  };
  const m3 = (v: number) => `${fmtN(v, 3)} m³`;
  const row = (label: string, value: string, hint = '', hl = false) => [
    { text: T(label), color: MUTED },
    { text: hint, fontSize: 7.5, color: MUTED },
    { text: value, alignment: 'right', bold: true, color: hl ? ACCENT : INK },
  ];
  const body = [
    ...(many ? [row('Anteil an den Stämmen', `${fmtN(x.sharePct, 1)} %`)] : []),
    row('Ausbeute', r.round ? '–' : `${fmtN(r.yieldPct, 1)} %`, T('Schnittholz / Rundholz'), true),
    row('Stamm', `${fmtN(x.length / 1000, 1)} m`, `Ø ${fmtN(x.diaButt)} / ${fmtN(x.diaTop)} mm ${T('(Stockende / Zopf)')}`),
    row('Rundholz', `${fmtN(r.logM3, 3)} fm`),
    row('Hauptware', m3(r.mainM3), sizes(false)),
    row('Seitenware', m3(r.sideM3), sizes(true)),
    row('Schnittholz gesamt', m3(r.mainM3 + r.sideM3)),
    row('Hackschnitzel', m3(r.chipM3)),
    row('Späne (Schnittfugen)', m3(r.dustM3)),
  ];
  return {
    unbreakable: true, margin: [0, 0, 0, 10],
    table: { widths: ['*'], body: [[{ stack: [
      { text: [{ text: `${no}  `, color: MUTED }, L(x.name)], bold: true, fontSize: 10.5, margin: [0, 0, 0, 6] },
      { columns: [
        { width: 160, stack: [pic, { text: [{ text: '■ ', color: '#e9c27d' }, `${T('Hauptware')}   `, { text: '■ ', color: '#f6e2b8' }, `${T('Seitenware')}   `, { text: '- - ', color: '#8c959f' }, T('Zopf')], fontSize: 7, color: MUTED, margin: [0, 4, 0, 0] }] },
        { width: '*', table: { widths: [92, '*', 62], body },
          layout: { hLineWidth: (i: number, node: ContentTable) => (i > 0 && i < node.table.body.length ? 0.5 : 0), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 2, paddingRight: () => 2, paddingTop: () => 3.5, paddingBottom: () => 3.5 },
          fontSize: 8.5 },
      ], columnGap: 14 },
    ] }]] },
    layout: { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => LINE, vLineColor: () => LINE, paddingLeft: () => 10, paddingRight: () => 10, paddingTop: () => 8, paddingBottom: () => 8 },
  } as Content;
}

/** halbe Bildgröße in mm (Stamm oder Teile, was größer ist, plus Rand) */
function cutRadius(x: CapaCut): number {
  let R = Math.max(x.diaButt, x.dMid) / 2;
  for (const p of x.pieces) for (const [u, v] of p.pts) R = Math.max(R, Math.hypot(u, v));
  return R * 1.04;
}

/** Querschnitt als eigenständiges SVG (feste Farben, keine Schrift) – Maße in mm, v nach oben */
export function cutSvg(x: CapaCut, scale = cutRadius(x)): string {
  const R = scale;
  const sw = R / 90;
  const poly = (pts: [number, number][]) => pts.map(([u, v]) => `${u.toFixed(1)},${(-v).toFixed(1)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="${(-R).toFixed(1)} ${(-R).toFixed(1)} ${(2 * R).toFixed(1)} ${(2 * R).toFixed(1)}">
<circle cx="0" cy="0" r="${(x.dMid / 2).toFixed(1)}" fill="#efe4d6" stroke="#8b5a2b" stroke-width="${(sw * 3).toFixed(2)}"/>
<circle cx="0" cy="0" r="${(x.diaTop / 2).toFixed(1)}" fill="none" stroke="#8c959f" stroke-width="${sw.toFixed(2)}" stroke-dasharray="${(sw * 5).toFixed(1)} ${(sw * 4).toFixed(1)}"/>
${x.pieces.map((p) => `<polygon points="${poly(p.pts)}" fill="${p.kind === 'side' ? '#f6e2b8' : '#e9c27d'}" stroke="${p.kind === 'side' ? '#b45309' : '#92400e'}" stroke-width="${sw.toFixed(2)}"/>`).join('\n')}
</svg>`;
}

// ---------- 0.406 selbst gestaltete Inhalte (Angebots-Layout) ----------

type FieldInfo = { key: string; label: string; unit?: string };
const fieldText = (p: OfferPosition, f: FieldInfo) => {
  const v = p.asset.fields?.[f.key];
  if (v === undefined || v === null || v === '') return '';
  return typeof v === 'number' ? `${fmt(v)}${f.unit ? ` ${f.unit}` : ''}` : String(v);
};

/** Variablen einer Position (Kachel): {Pos}, {Name}, {Gesamtpreis} … und je Infofeld {Bezeichnung} */
export function positionVars(base: VarMap, p: OfferPosition, fields: FieldInfo[]): VarMap {
  const m: VarMap = new Map(base);
  const set = (k: string, v: string) => m.set(k.trim().toLowerCase().replace(/\s+/g, ' '), v);
  for (const f of fields) set(f.label, fieldText(p, f));
  const name = p.uid === 'fence:all' ? p.asset.name : kennung(p.asset);
  const vals: Record<string, string> = {
    Pos: p.pos, Kurzzeichen: p.label.replace(/\n/g, ' '), Name: p.asset.name, Kennung: name, Maschinencode: p.code ?? '', Info: p.info ?? '', 'Maße': p.specs ?? '',
    Maschinenpreis: formatEuro(p.machinePrice), Optionenpreis: formatEuro(p.accessoryPrice), Gesamtpreis: formatEuro(p.total),
    'Anzahl Optionen': String(p.accessories.length),
  };
  for (const v of TILE_VARS) set(v.name, vals[v.name] ?? '');
  return m;
}

/** eine Position als Kachel (wird nicht über Seiten getrennt) */
function tileContent(p: OfferPosition, tile: TileDesign, base: VarMap, d: DesignAssets, pic: string | null, fields: FieldInfo[]): Content {
  const vars = positionVars(base, p, fields);
  const g = growTile(tile, (b) => {
    if (b.kind === 'options') return optionsHeight(b, p.accessories);
    if (b.kind === 'text' && (b.text?.includes('{') || offerLang() !== 'de')) return textHeight(fillVars(blockText(b), vars), b.w, b.size ?? 9.5, 1.15);
    return null;
  });
  return {
    unbreakable: true,
    stack: [
      ...blocksContent(g.blocks, vars, { ...d, pic, options: p.accessories }, 'relative', ACCENT),
      // Platz der Kachel im Fluss (unsichtbare Linie) + Abstand
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 0, y2: g.h * MM, lineWidth: 0.01, lineColor: '#ffffff' }], margin: [0, 0, 0, tile.gap * MM] },
    ],
  } as Content;
}

/** Positionsübersicht nach eigenem Aufbau (Spalten, Breiten, Farben) */
function designedTable(offer: Offer, grouped: OfferSection[] | null, t: TableDesign, images: Map<string, string>, fields: FieldInfo[]): Content {
  const n = t.cols.length;
  const priceCol = (k: string) => k === 'machine' || k === 'optprice' || k === 'total';
  const cell = (p: OfferPosition, key: string, align: string | undefined, w: number): Content => {
    const a = { alignment: (align ?? (priceCol(key) ? 'right' : 'left')) as 'left' | 'center' | 'right' };
    switch (key) {
      case 'pic': { const img = images.get(p.uid); return img ? { image: img, fit: [Math.max(10, w - 4), t.picH * MM], alignment: 'center' } as Content : ''; }
      case 'pos': return { text: p.pos, bold: true, ...a };
      case 'label': return { text: p.label, ...a };
      case 'name': return { text: p.asset.name, ...a };
      case 'kennung': return { text: p.uid === 'fence:all' ? p.asset.name : kennung(p.asset), ...a };
      case 'code': return { text: p.code ?? '', ...a };
      case 'info': return { text: p.info ?? '', ...a };
      case 'options': return { text: p.accessories.map((o) => optionLines(o).head).join('\n'), ...a };
      case 'machine': return { text: formatEuro(p.machinePrice), noWrap: true, ...a };
      case 'optprice': return { text: formatEuro(p.accessoryPrice), noWrap: true, ...a };
      case 'total': return { text: formatEuro(p.total), noWrap: true, bold: true, ...a };
      default: { const f = fields.find((x) => `field:${x.key}` === key); return { text: f ? fieldText(p, f) : '', ...a }; }
    }
  };
  const widths = t.cols.map((c) => (c.w > 0 ? c.w * MM : '*'));
  const colW = (i: number) => (t.cols[i].w > 0 ? t.cols[i].w * MM : 60);
  const body: unknown[][] = [t.cols.map((c) => ({ text: L(c.label), bold: true, color: t.headColor, fillColor: t.headFill, alignment: c.align ?? (priceCol(c.key) ? 'right' : 'left') }))];
  const kinds: ('head' | 'row' | 'sec' | 'sub' | 'sum')[] = ['head'];
  const row = (p: OfferPosition) => { body.push(t.cols.map((c, i) => cell(p, c.key, c.align, colW(i)))); kinds.push('row'); };
  const pad = (k: number) => Array.from({ length: k }, () => '');
  if (grouped) {
    for (const sec of grouped) {
      body.push([{ text: [{ text: '■ ', color: sec.color }, { text: sec.title }, { text: `   ${T('Pos. {0}', sec.range)}`, color: MUTED, bold: false, fontSize: t.size - 1 }], colSpan: n, bold: true, margin: [0, 3, 0, 0] }, ...pad(n - 1)]);
      kinds.push('sec');
      sec.positions.forEach(row);
      if (n > 1) body.push([{ text: T('Zwischensumme {0}', sec.title), colSpan: n - 1, bold: true, alignment: 'right' }, ...pad(n - 2), { text: formatEuro(sec.total), bold: true, alignment: 'right', noWrap: true }]);
      else body.push([{ text: `${T('Zwischensumme {0}', sec.title)}: ${formatEuro(sec.total)}`, bold: true, alignment: 'right' }]);
      kinds.push('sub');
    }
  } else offer.positions.forEach(row);
  if (t.sum) {
    for (const r of totalRows(offer)) {
      body.push(n > 1 ? [{ text: r.label, colSpan: n - 1, bold: true }, ...pad(n - 2), { text: formatEuro(r.value), bold: true, alignment: 'right', noWrap: true }]
        : [{ text: `${r.label}: ${formatEuro(r.value)}`, bold: true }]);
      kinds.push(r.total ? 'sum' : 'sub');
    }
  }
  const last = body.length - 1;
  let zebra = 0;
  const zebraOf = kinds.map((k) => (k === 'row' ? zebra++ % 2 === 1 : (zebra = k === 'sec' ? 0 : zebra, false)));
  return {
    stack: [
      title(T('Positionsübersicht'), plural(offer.positions.length, 'Position', 'Positionen')),
      {
        table: { headerRows: 1, widths, body, dontBreakRows: true },
        layout: {
          hLineWidth: (i: number) => (t.sum && i === last ? 1.2 : i === 0 ? 0 : 0.5),
          vLineWidth: () => 0,
          hLineColor: (i: number) => (t.sum && i === last ? INK : LINE),
          paddingTop: () => 4, paddingBottom: () => 4,
          fillColor: (r: number) => (kinds[r] === 'head' ? t.headFill : kinds[r] === 'sub' ? SOFT : t.zebra && zebraOf[r] ? SOFT : null),
        },
        fontSize: t.size,
      },
    ],
  } as Content;
}

/**
 * 0.408: Summen als Variablen für alle Seiten: {Summe Maschinen}, {Summe Optionen}, {Bereiche},
 * je Bereich {Summe <Bereich>} und je technischer Liste mit Zahlen {<Liste> gesamt}.
 */
export function sumVars(offer: Offer, sections: OfferSection[] | undefined, lists: InfoList[]): Record<string, string> {
  const out: Record<string, string> = {
    'Summe netto': formatEuro(grossOf(offer)),
    // 0.431: Mechanik = alle Positionen, dazu Montage/Elektrik pauschal (leer, wenn nicht gewählt)
    'Summe Mechanik': formatEuro(offer.total),
    Montage: formatEuro(offer.extras?.find((e) => e.key === 'montage')?.amount ?? 0),
    Elektrik: formatEuro(offer.extras?.find((e) => e.key === 'elektrik')?.amount ?? 0),
    'Summe Maschinen': formatEuro(offer.positions.reduce((s, p) => s + p.machinePrice, 0)),
    'Summe Optionen': formatEuro(offer.positions.reduce((s, p) => s + p.accessoryPrice, 0)),
    Positionen: String(offer.positions.length),
    Bereiche: String(sections?.length ?? 0),
  };
  for (const sec of sections ?? []) out[`Summe ${sec.title}`] = formatEuro(sec.total);
  for (const l of lists) if (l.numeric) out[`${l.label} gesamt`] = withUnit(l.total, l.unit);
  return out;
}
