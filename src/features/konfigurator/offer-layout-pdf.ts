/**
 * 0.404 Angebot nach dem Angebots-Layout (Admin).
 *
 * Zusammenbau je Blatt (unten → oben): Briefpapier (PDF), gestaltete Bausteine (Rahmen + Seite), erzeugter Inhalt.
 *  - Jede Inhaltsseite (Zusammenfassung, Positionen …) wird als eigenes kleines PDF erzeugt – so weiß man,
 *    wie viele Blätter sie braucht und welches Blatt ihr erstes ist.
 *  - Ein zweites PDF trägt je Blatt die Bausteine (mit {Seite}/{Seiten} erst jetzt bekannt).
 *  - pdf-lib legt alles übereinander; Text bleibt Text (durchsuchbar, scharf).
 */
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import {
  A4, MM, activePages, fillVars, fitBox, type LayoutBlock, type LayoutPage, type OfferLayout, type PageKind, type PaperKind, type VarMap,
} from '@/domain/offer-layout';
import { offerSectionsContent, offerStyles, withLayoutFrame, type OfferPdfInput } from './offer-pdf';

export interface Img { data: string; w: number; h: number }

export interface DesignAssets {
  layout: OfferLayout;
  /** Variablen ohne Seite/Seiten (die setzt der Zusammenbau je Blatt) */
  vars: VarMap;
  logo: Img | null;
  /** Bilder der Bild-Bausteine (Datei-Id → Bild) */
  files: Map<string, Img>;
  drawing: Img | null;
  overview: Img | null;
  /** Briefpapier; null = ohne Briefpapier */
  letter: { first: Uint8Array | null; follow: Uint8Array | null } | null;
}

type Render = (doc: TDocumentDefinitions) => Promise<Uint8Array>;

/** ein Blatt des fertigen Angebots */
interface Sheet { page: LayoutPage; first: boolean; paper: PaperKind; content?: { doc: number; index: number } }

/** Bausteine eines Blatts als pdfmake-Inhalt (absolut auf der Seite) */
export function blocksContent(blocks: LayoutBlock[], vars: VarMap, a: Pick<DesignAssets, 'logo' | 'files' | 'drawing' | 'overview'>): Content[] {
  const out: Content[] = [];
  for (const b of blocks) {
    const x = b.x * MM, y = b.y * MM, w = b.w * MM, h = b.h * MM;
    if (b.fill && (b.kind === 'rect' || b.kind === 'text')) {
      out.push({ absolutePosition: { x: 0, y: 0 }, canvas: [{ type: 'rect', x, y, w, h, color: b.fill }] } as Content);
    }
    if (b.kind === 'rect' && b.color) {
      out.push({ absolutePosition: { x: 0, y: 0 }, canvas: [{ type: 'rect', x, y, w, h, lineColor: b.color, lineWidth: b.lw ?? 0.75 }] } as Content);
    }
    if (b.kind === 'line') {
      const hor = b.w >= b.h;
      const line = hor ? { x1: x, y1: y + h / 2, x2: x + w, y2: y + h / 2 } : { x1: x + w / 2, y1: y, x2: x + w / 2, y2: y + h };
      out.push({ absolutePosition: { x: 0, y: 0 }, canvas: [{ type: 'line', ...line, lineWidth: b.lw ?? 0.75, lineColor: b.color ?? '#1f2328' }] } as Content);
    }
    if (b.kind === 'text') {
      const text = fillVars(b.text ?? '', vars);
      if (!text.trim()) continue;
      out.push({
        absolutePosition: { x, y },
        columns: [{ width: w, text, fontSize: b.size ?? 9.5, bold: !!b.bold, italics: !!b.italic, color: b.color ?? '#1f2328', alignment: b.align ?? 'left', lineHeight: 1.15 }],
      } as Content);
    }
    const img = b.kind === 'logo' ? a.logo : b.kind === 'image' ? (b.file ? a.files.get(b.file) : undefined) : b.kind === 'drawing' ? a.drawing : b.kind === 'overview' ? a.overview : undefined;
    if (img) {
      const f = fitBox({ x, y, w, h }, img, b.align ?? (b.kind === 'logo' ? 'left' : 'center'));
      out.push({ image: img.data, width: f.w, height: f.h, absolutePosition: { x: f.x, y: f.y } } as Content);
    }
  }
  return out;
}

/** Blätter planen: welche Seite, welches Blatt davon, welches Briefpapier */
function plan(pages: LayoutPage[], counts: Map<string, number>): Sheet[] {
  const out: Sheet[] = [];
  let doc = 0;
  for (const p of pages) {
    const n = counts.get(p.id);
    if (n === undefined) { out.push({ page: p, first: true, paper: p.paper }); continue; }
    for (let i = 0; i < n; i++) out.push({ page: p, first: i === 0, paper: i === 0 ? p.paper : p.paper === 'none' ? 'none' : 'follow', content: { doc, index: i } });
    doc++;
  }
  return out;
}

export async function designedOfferPdf(input: OfferPdfInput, d: DesignAssets, render: Render): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const { layout } = d;
  const m = layout.margins;
  const width = (A4.w - m.left - m.right) * MM;
  const pages = activePages(layout, input.parts as Partial<Record<PageKind, boolean>>).filter((p) => p.kind !== 'cover' || input.parts.cover);
  const contents = withLayoutFrame(layout.accent, width, () => offerSectionsContent(input));
  // Inhaltsseiten ohne Inhalt (z. B. keine Kapazität) fallen weg
  const used = pages.filter((p) => p.kind === 'cover' || p.kind === 'text' || contents[p.kind]?.length);

  // 1. Inhalt je Inhaltsseite als eigenes PDF
  const docs: Uint8Array[] = [];
  const counts = new Map<string, number>();
  for (const p of used) {
    const c = contents[p.kind];
    if (p.kind === 'cover' || p.kind === 'text' || !c) continue;
    const top = p.top !== undefined && p.top > m.top ? (p.top - m.top) * MM : 0;
    const body = withLayoutFrame(layout.accent, width, () => ({
      pageSize: 'A4', pageMargins: [m.left * MM, m.top * MM, m.right * MM, m.bottom * MM],
      ...offerStyles(),
      content: [...(top ? [{ text: ' ', fontSize: 1, lineHeight: 1, margin: [0, Math.max(0, top - 1), 0, 0] } as Content] : []), ...c],
    } as TDocumentDefinitions));
    const bytes = await render(body);
    docs.push(bytes);
    counts.set(p.id, (await PDFDocument.load(bytes)).getPageCount());
  }
  const sheets = plan(used, counts);
  if (!sheets.length) throw new Error('Im Angebots-Layout ist keine Seite ausgewählt.');

  // 2. Bausteine je Blatt (Rahmen nach Briefpapier-Art + Bausteine der Seite auf ihrem ersten Blatt)
  const total = String(sheets.length);
  const overlay: Content[] = sheets.map((s, i) => {
    const vars = new Map(d.vars);
    vars.set('seite', String(i + 1));
    vars.set('seiten', total);
    const frame = s.paper === 'first' ? layout.first : s.paper === 'follow' ? layout.follow : [];
    const blocks = [...frame, ...(s.first ? s.page.blocks : [])];
    return { stack: [{ text: ' ', fontSize: 1 }, ...blocksContent(blocks, vars, d)], ...(i ? { pageBreak: 'before' } : {}) } as Content;
  });
  const overBytes = await render({ pageSize: 'A4', pageMargins: [0, 0, 0, 0], ...offerStyles(), content: overlay });

  // 3. zusammensetzen
  const out = await PDFDocument.create();
  out.setTitle(`Angebot ${input.head.title}`);
  out.setSubject(input.plantName);
  out.setCreator(`Konfigurator ${__APP_VERSION__}`);
  const W = A4.w * MM, H = A4.h * MM;
  const over = await out.embedPdf(overBytes, sheets.map((_, i) => i));
  const contentPages = await Promise.all(docs.map(async (b, i) => {
    const n = [...counts.values()][i];
    return out.embedPdf(b, Array.from({ length: n }, (_, k) => k));
  }));
  let letterFirst = null, letterFollow = null;
  if (d.letter?.first || d.letter?.follow) {
    try {
      if (d.letter.first) {
        const src = await PDFDocument.load(d.letter.first, { ignoreEncryption: true });
        const n = src.getPageCount();
        [letterFirst] = await out.embedPdf(d.letter.first, [0]);
        if (!d.letter.follow && n > 1) [letterFollow] = await out.embedPdf(d.letter.first, [1]);
      }
      if (d.letter.follow) [letterFollow] = await out.embedPdf(d.letter.follow, [0]);
      letterFollow ??= letterFirst;
    } catch {
      throw new Error('Das Briefpapier (PDF) konnte nicht gelesen werden. Bitte im Admin ein anderes PDF hochladen oder ohne Briefpapier erzeugen.');
    }
  }
  sheets.forEach((s, i) => {
    const pg = out.addPage([W, H]);
    const letter = s.paper === 'first' ? letterFirst : s.paper === 'follow' ? letterFollow : null;
    if (letter) {
      // auf A4-Breite einpassen (Seitenverhältnis bleibt)
      const k = Math.min(W / letter.width, H / letter.height);
      pg.drawPage(letter, { x: 0, y: H - letter.height * k, width: letter.width * k, height: letter.height * k });
    }
    pg.drawPage(over[i], { x: 0, y: 0, width: W, height: H });
    if (s.content) pg.drawPage(contentPages[s.content.doc][s.content.index], { x: 0, y: 0, width: W, height: H });
  });
  return out.save();
}
