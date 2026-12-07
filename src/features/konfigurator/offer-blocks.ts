/**
 * 0.404/0.406 Bausteine des Angebots-Layouts als pdfmake-Inhalt.
 * Auf Blättern absolut zur Seite (absolutePosition), in der Positions-Kachel relativ zur Kachel (relativePosition).
 */
import type { Content } from 'pdfmake/interfaces';
import { L, T, euro as formatEuro, offerLang } from '@/domain/offer-i18n';
import type { OfferAccessory } from '@/domain/offer';
import { MM, fillVars, fitBox, textHeight, type LayoutBlock, type VarMap } from '@/domain/offer-layout';

export interface Img { data: string; w: number; h: number }

export interface BlockAssets {
  logo: Img | null;
  files: Map<string, Img>;
  drawing: Img | null;
  overview: Img | null;
  /** nur Kachel: Bild der Maschine (Daten-URL) und gewählte Optionen */
  pic?: string | null;
  options?: OfferAccessory[];
}

const INK = '#1f2328';
const MUTED = '#57606a';

/** Kopfzeile einer Option wie im bisherigen Angebot: „Art: Bezeichnung“, Folgezeilen eingerückt */
export function optionLines(a: OfferAccessory): { head: string; rest: string[] } {
  const lines = a.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const head = a.go || a.text === a.art ? lines[0] ?? a.art : `${a.art}: ${lines[0] ?? ''}`;
  return { head: a.tag ? `${a.tag}  ${head}` : head, rest: lines.slice(1) };
}

/** geschätzte Höhe der Optionsliste in mm */
export function optionsHeight(b: LayoutBlock, opts: OfferAccessory[]): number {
  const size = b.size ?? 9;
  const w = Math.max(10, b.w - (b.prices ? 24 : 0));
  if (!opts.length) return textHeight(T('keine Optionen gewählt'), w, size);
  return opts.reduce((s, a) => { const o = optionLines(a); return s + textHeight([o.head, ...o.rest].join('\n'), w, size) + 0.7; }, 0);
}

/** 0.413: Text eines Bausteins in der Angebotssprache – eigene Übersetzung am Baustein, sonst Wörterbuch, sonst deutsch */
export function blockText(b: LayoutBlock): string {
  const de = b.text ?? '';
  const lang = offerLang();
  if (lang === 'de') return de;
  const own = b.tr?.[lang];
  return own?.trim() ? own : L(de);
}

export function blocksContent(blocks: LayoutBlock[], vars: VarMap, a: BlockAssets, mode: 'absolute' | 'relative' = 'absolute', accent = '#2563eb'): Content[] {
  const out: Content[] = [];
  const at = (x: number, y: number) => (mode === 'absolute' ? { absolutePosition: { x, y } } : { relativePosition: { x, y } });
  for (const b of blocks) {
    const x = b.x * MM, y = b.y * MM, w = b.w * MM, h = b.h * MM;
    if (b.fill && (b.kind === 'rect' || b.kind === 'text')) out.push({ ...at(0, 0), canvas: [{ type: 'rect', x, y, w, h, color: b.fill }] } as Content);
    if (b.kind === 'rect' && b.color) out.push({ ...at(0, 0), canvas: [{ type: 'rect', x, y, w, h, lineColor: b.color, lineWidth: b.lw ?? 0.75 }] } as Content);
    if (b.kind === 'line') {
      const hor = b.w >= b.h;
      const line = hor ? { x1: x, y1: y + h / 2, x2: x + w, y2: y + h / 2 } : { x1: x + w / 2, y1: y, x2: x + w / 2, y2: y + h };
      out.push({ ...at(0, 0), canvas: [{ type: 'line', ...line, lineWidth: b.lw ?? 0.75, lineColor: b.color ?? INK }] } as Content);
    }
    if (b.kind === 'text') {
      const text = fillVars(blockText(b), vars);
      if (!text.trim()) continue;
      out.push({ ...at(x, y), columns: [{ width: w, text, fontSize: b.size ?? 9.5, bold: !!b.bold, italics: !!b.italic, color: b.color ?? INK, alignment: b.align ?? 'left', lineHeight: 1.15 }] } as Content);
    }
    if (b.kind === 'pic' && a.pic) {
      out.push({ ...at(x, y), columns: [{ width: w, stack: [{ image: a.pic, fit: [w, h], alignment: b.align ?? 'center' }] }] } as Content);
    }
    if (b.kind === 'options' && a.options) {
      const size = b.size ?? 9;
      const color = b.color ?? INK;
      const rows = a.options.length ? a.options.map((o) => {
        const l = optionLines(o);
        const cell = { stack: [{ text: o.tag ? [{ text: `${o.tag}  `, bold: true, color: accent }, l.head.slice(o.tag.length + 2)] : l.head }, ...l.rest.map((r) => ({ text: r, color: MUTED, margin: [8, 0, 0, 0] }))], fontSize: size, color };
        return b.prices ? [cell, { text: formatEuro(o.price ?? 0), alignment: 'right', noWrap: true, fontSize: size, color }] : [cell];
      }) : [b.prices ? [{ text: T('keine Optionen gewählt'), color: MUTED, fontSize: size, colSpan: 2 }, ''] : [{ text: T('keine Optionen gewählt'), color: MUTED, fontSize: size }]];
      out.push({
        ...at(x, y),
        columns: [{ width: w, table: { widths: b.prices ? ['*', 'auto'] : ['*'], body: rows },
          layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: (i: number) => (b.prices && i === 0 ? 6 : 0), paddingTop: () => 1, paddingBottom: () => 1 } }],
      } as Content);
    }
    const img = b.kind === 'logo' ? a.logo : b.kind === 'image' ? (b.file ? a.files.get(b.file) : undefined) : b.kind === 'drawing' ? a.drawing : b.kind === 'overview' ? a.overview : undefined;
    if (img) {
      const f = fitBox({ x, y, w, h }, img, b.align ?? (b.kind === 'logo' ? 'left' : 'center'));
      out.push({ image: img.data, width: f.w, height: f.h, ...at(f.x, f.y) } as Content);
    }
  }
  return out;
}
