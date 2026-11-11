/**
 * Angebot als PDF (0.040). Wird erst beim Klick nachgeladen und komplett im Browser erzeugt (kostenlos, kein Server).
 * Aufbau: Titel, Gesamtbild der Linie, Zusammenfassung, danach je Maschine ein Kasten, am Ende die Summe.
 */
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { formatEuro, kennung } from '@/domain/catalog';
import type { Offer, OfferPosition, OfferSection } from '@/domain/offer';

const ACCENT = '#2563eb';
const MUTED = '#57606a';
const LINE = '#d0d7de';

export interface OfferPdfInput {
  plantName: string;
  offer: Offer;
  /** Gesamtbild der Linie (JPEG/PNG-Daten-URL) */
  overview: string | null;
  /** Vorschaubild je Position (uid → Daten-URL) */
  images: Map<string, string>;
  /** Positionen (uid), bei denen ein Bild stehen soll (0.052); ohne geladenes Bild kommt ein Platzhalter */
  pictures?: Set<string>;
  /** Bereiche mit Zwischensumme (0.046, beim Angebot eingeschaltet); fehlt = eine Liste wie bisher */
  sections?: OfferSection[];
}

export async function downloadOfferPdf(input: OfferPdfInput, fileName: string): Promise<void> {
  const pdfMake = (await import('pdfmake/build/pdfmake')).default;
  const vfs = (await import('pdfmake/build/vfs_fonts')).default;
  pdfMake.addVirtualFileSystem(vfs);
  await pdfMake.createPdf(offerDocument(input)).download(fileName);
}

const date = () => new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

export function offerDocument({ plantName, offer, overview, images, pictures, sections }: OfferPdfInput): TDocumentDefinitions {
  const box = (p: OfferPosition) => positionBox(p, images.get(p.uid), !!pictures?.has(p.uid) || images.has(p.uid));
  const thin = { hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => LINE, paddingTop: () => 4, paddingBottom: () => 4 };

  const row = (p: OfferPosition) => [
    p.pos, p.label, kennung(p.asset),
    { text: formatEuro(p.machinePrice), alignment: 'right' },
    { text: formatEuro(p.accessoryPrice), alignment: 'right' },
    { text: formatEuro(p.total), alignment: 'right' },
  ];
  const grouped = sections?.length ? sections : null;
  /** Zeilen-Art für die Hintergrundfarbe: Kopf, Bereichs-Überschrift, Zwischensumme */
  const kinds: string[] = ['head'];
  const summaryRows: unknown[][] = [];
  if (grouped) {
    for (const sec of grouped) {
      summaryRows.push([{ text: `${sec.title}   ·   Pos. ${sec.range}`, colSpan: 6, bold: true, color: sec.color, fontSize: 9.5, margin: [0, 4, 0, 0] }, '', '', '', '', '']);
      kinds.push('area');
      for (const p of sec.positions) { summaryRows.push(row(p)); kinds.push('row'); }
      summaryRows.push([{ text: `Zwischensumme ${sec.title}`, colSpan: 5, bold: true, alignment: 'right' }, '', '', '', '', { text: formatEuro(sec.total), bold: true, alignment: 'right' }]);
      kinds.push('sub');
    }
  } else for (const p of offer.positions) { summaryRows.push(row(p)); kinds.push('row'); }
  const head = (t: string, right = false) => ({ text: t, style: 'th', alignment: right ? 'right' : 'left' });

  const content: Content[] = [
    { text: 'Angebot', style: 'h1' },
    { text: plantName, style: 'plant', margin: [0, 0, 0, 10] },
  ];
  if (overview) {
    content.push({ image: overview, width: 475, margin: [0, 0, 0, 4] });
    content.push({ text: 'Gesamtansicht der Linie mit Positionsnummern', style: 'caption', margin: [0, 0, 0, 14] });
  }
  content.push({ text: 'ZUSAMMENFASSUNG', style: 'h2' });
  content.push({
    table: {
      headerRows: 1,
      widths: [30, 34, '*', 70, 64, 72],
      body: [
        [head('Pos.'), head('Kurzz.'), head('Maschine'), head('Maschine', true), head('Optionen', true), head('Gesamt', true)],
        ...summaryRows,
      ],
    },
    layout: { ...thin, fillColor: (r: number) => (kinds[r] === 'head' ? '#f1f3f5' : kinds[r] === 'sub' ? '#f6f8fa' : null) },
    fontSize: 9,
  } as Content);
  content.push(sumLine(offer));
  if (offer.missing) content.push({ text: `${offer.missing} Position(en) ohne Maschine im Katalog wurden weggelassen.`, style: 'caption', margin: [0, 6, 0, 0] });

  content.push({ text: 'POSITIONEN', style: 'h2', pageBreak: 'before' });
  if (grouped) {
    for (const sec of grouped) {
      content.push(areaHead(sec));
      for (const p of sec.positions) content.push(box(p));
      content.push(subLine(sec));
    }
  } else for (const p of offer.positions) content.push(box(p));
  content.push(sumLine(offer));

  return {
    pageSize: 'A4',
    pageMargins: [50, 50, 50, 55],
    info: { title: `Angebot ${plantName}` },
    defaultStyle: { font: 'Roboto', fontSize: 10, color: '#1f2328', lineHeight: 1.15 },
    styles: {
      h1: { fontSize: 22, bold: true },
      plant: { fontSize: 13, color: MUTED },
      h2: { fontSize: 11, bold: true, color: ACCENT, characterSpacing: 1, margin: [0, 6, 0, 6] },
      th: { bold: true, color: MUTED, fontSize: 8.5 },
      caption: { fontSize: 8, color: MUTED },
      muted: { color: MUTED },
    },
    footer: (page: number, pages: number) => ({
      margin: [50, 20, 50, 0],
      columns: [
        { text: `Angebot · ${plantName}`, style: 'caption' },
        { text: `${date()} · Konfigurator ${__APP_VERSION__}`, style: 'caption', alignment: 'center' },
        { text: `Seite ${page} von ${pages}`, style: 'caption', alignment: 'right' },
      ],
    }),
    content,
  };
}

function areaHead(sec: OfferSection): Content {
  return {
    margin: [0, 6, 0, 8],
    table: { widths: ['*', 'auto'], body: [[{ text: sec.title, bold: true, fontSize: 13, color: sec.color }, { text: `Pos. ${sec.range}`, style: 'muted', fontSize: 9, margin: [0, 3, 0, 0] }]] },
    layout: { hLineWidth: (i: number) => (i === 1 ? 1.5 : 0), vLineWidth: () => 0, hLineColor: () => sec.color, paddingLeft: () => 0, paddingRight: () => 0 },
  } as Content;
}

function subLine(sec: OfferSection): Content {
  return {
    margin: [0, 0, 0, 14],
    table: { widths: ['*', 'auto'], body: [[{ text: `Zwischensumme ${sec.title}`, bold: true }, { text: formatEuro(sec.total), bold: true, alignment: 'right' }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => '#f1f3f5', paddingTop: () => 5, paddingBottom: () => 5 },
  } as Content;
}

function sumLine(offer: Offer): Content {
  return {
    margin: [0, 8, 0, 0],
    table: {
      widths: ['*', 'auto'],
      body: [[
        { text: `Summe Linie (netto, ${offer.positions.length} Position${offer.positions.length === 1 ? '' : 'en'})`, bold: true, fontSize: 12 },
        { text: formatEuro(offer.total), bold: true, fontSize: 12, alignment: 'right' },
      ]],
    },
    layout: { hLineWidth: (i: number) => (i === 0 ? 1.5 : 0), vLineWidth: () => 0, paddingTop: () => 6 },
  } as Content;
}

/** `withPicture`: Bildspalte zeigen – mit Bild oder, wenn keins da ist, mit Platzhalter */
function positionBox(p: OfferPosition, image: string | undefined, withPicture: boolean): Content {
  // 0.094: je Options-Überschrift eine Zeile (ohne Umbruch), darunter die Einträge der Gruppe je Zeile
  const groups: { art: string; lines: string[] }[] = [];
  for (const a of p.accessories) {
    let g = groups.find((x) => x.art === a.art);
    if (!g) groups.push((g = { art: a.art, lines: [] }));
    for (const line of a.text.split('\n')) if (line.trim()) g.lines.push(line.trim());
  }
  const acc: Content = groups.length
    ? {
      stack: groups.map((g, i) => ({
        margin: [0, i ? 4 : 0, 0, 0],
        stack: [
          { text: g.art, bold: true, noWrap: true },
          ...g.lines.map((l) => ({ text: l, margin: [8, 1, 0, 0] })),
        ],
      })),
      fontSize: 9,
    } as Content
    : { text: 'keine Optionen gewählt', style: 'muted', fontSize: 9 };

  const prices: Content = {
    margin: [0, 8, 0, 0],
    table: {
      widths: ['*', 'auto'],
      body: [
        ['Maschinenpreis', { text: formatEuro(p.machinePrice), alignment: 'right' }],
        ['Optionen', { text: formatEuro(p.accessoryPrice), alignment: 'right' }],
        [{ text: `Gesamtpreis Pos. ${p.pos}`, bold: true }, { text: formatEuro(p.total), bold: true, alignment: 'right' }],
      ],
    },
    layout: { hLineWidth: (i: number) => (i === 2 ? 0.8 : 0), vLineWidth: () => 0, paddingLeft: () => 0, paddingTop: () => 2, paddingBottom: () => 2 },
  } as Content;

  const picture: Content = image
    ? { image, fit: [130, 110] }
    : {
      table: { widths: [126], heights: [96], body: [[{ text: 'kein Vorschaubild\n(kein 3D-Modell)', alignment: 'center', style: 'caption', margin: [0, 36, 0, 0] }]] },
      layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => LINE, vLineColor: () => LINE, fillColor: () => '#f6f8fa', hLineStyle: () => ({ dash: { length: 3, space: 2 } }), vLineStyle: () => ({ dash: { length: 3, space: 2 } }) },
    } as Content;

  return {
    unbreakable: true,
    margin: [0, 0, 0, 12],
    table: {
      widths: ['*'],
      body: [
        [{
          fillColor: '#f6f8fa',
          columns: [
            { width: 'auto', table: { body: [[{ text: `Pos. ${p.pos}`, color: '#ffffff', bold: true, fillColor: ACCENT }]] }, layout: 'noBorders' },
            { width: 'auto', text: p.label, bold: true, margin: [4, 2, 0, 0] },
            { width: '*', text: kennung(p.asset), margin: [4, 2, 0, 0] },
          ],
          columnGap: 6,
        }],
        [{
          columns: [
            ...(withPicture ? [{ width: 135, stack: [picture] }] : []),
            {
              width: '*',
              stack: [
                ...(p.subtitle ? [{ text: p.subtitle, style: 'muted', fontSize: 9, margin: [0, 0, 0, p.specs ? 2 : 5] }] : []),
                ...(p.specs ? [{ text: p.specs, fontSize: 9, margin: [0, 0, 0, 5] }] : []),
                { text: 'Optionen', bold: true, fontSize: 9.5, color: ACCENT, margin: [0, 0, 0, 3] },
                acc,
                prices,
              ],
            },
          ],
          columnGap: 12,
          margin: [2, 4, 2, 4],
        }],
      ],
    },
    layout: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => LINE, vLineColor: () => LINE, paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 5, paddingBottom: () => 5 },
  } as Content;
}
