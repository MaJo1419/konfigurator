/**
 * 0.131 Zeichnung (Schritt 1): Blattformate, Maßstäbe, Rahmen und Schriftkopf.
 * Alles in Blatt-Millimetern, Ursprung oben links (wie SVG), Blätter im Querformat.
 * Rahmen nach ISO 5457: links 20 mm Heftrand, sonst 10 mm. Schriftkopf unten rechts, 180 mm breit.
 */

export interface SheetFormat { id: string; label: string; w: number; h: number }

const A0 = { w: 1189, h: 841 };
/** A3, A2, A1, A0 und A0 mit Überlänge im 250-mm-Raster bis +2000 mm */
export const SHEET_FORMATS: SheetFormat[] = [
  { id: 'A3', label: 'A3 (420 × 297)', w: 420, h: 297 },
  { id: 'A2', label: 'A2 (594 × 420)', w: 594, h: 420 },
  { id: 'A1', label: 'A1 (841 × 594)', w: 841, h: 594 },
  { id: 'A0', label: 'A0 (1189 × 841)', w: A0.w, h: A0.h },
  ...Array.from({ length: 8 }, (_, i) => {
    const plus = (i + 1) * 250;
    return { id: `A0+${plus}`, label: `A0 + ${plus} (${A0.w + plus} × ${A0.h})`, w: A0.w + plus, h: A0.h };
  }),
];
export const SCALES = [1, 10, 50, 100, 200] as const;
export const scaleText = (s: number) => `1:${s}`;

export function sheetFormat(id: string | undefined): SheetFormat {
  return SHEET_FORMATS.find((f) => f.id === id) ?? SHEET_FORMATS[0];
}

export const FRAME = { left: 20, top: 10, right: 10, bottom: 10 };
export const TITLE_W = 180;
export const TITLE_H = 48;

export interface Rect { x: number; y: number; w: number; h: number }
export function frameRect(f: SheetFormat): Rect {
  return { x: FRAME.left, y: FRAME.top, w: f.w - FRAME.left - FRAME.right, h: f.h - FRAME.top - FRAME.bottom };
}
export function titleRect(f: SheetFormat): Rect {
  const fr = frameRect(f);
  return { x: fr.x + fr.w - TITLE_W, y: fr.y + fr.h - TITLE_H, w: TITLE_W, h: TITLE_H };
}

/** Gespeicherter Stand einer Zeichnung (Firestore drawings/<Anlagen-ID>) */
export interface DrawingDoc {
  /** = Anlagen-ID (jede Version ist eine eigene Anlage) */
  id: string;
  format: string;
  scale: number;
  /** Mitte der Draufsicht auf dem Blatt (mm, oben links = 0/0); null = automatisch mittig */
  view: { x: number; y: number } | null;
  /** Ausrichtung: 0 = Förderrichtung (Y) nach oben, 90 = nach rechts; fehlt = automatisch (lange Seite waagrecht) */
  rot?: 0 | 90;
  /** Schriftkopf: von Hand geänderte Werte (leer/fehlt = automatisch aus den Anlageninfos) */
  title: Record<string, string>;
  updatedAt: number;
}

export function newDrawingDoc(id: string): DrawingDoc {
  return { id, format: 'A3', scale: 100, view: null, title: {}, updatedAt: Date.now() };
}

// ---------- Schriftkopf ----------
export type TitleKey = 'customer' | 'site' | 'plant' | 'layout' | 'version' | 'date' | 'drawnBy';
export const TITLE_FIELDS: { key: TitleKey; label: string }[] = [
  { key: 'customer', label: 'Kunde' },
  { key: 'site', label: 'Standort' },
  { key: 'plant', label: 'Anlage' },
  { key: 'layout', label: 'Layoutnummer' },
  { key: 'version', label: 'Version' },
  { key: 'date', label: 'Datum' },
  { key: 'drawnBy', label: 'Gezeichnet' },
];

/** Werte für den Schriftkopf: von Hand geändert vor automatisch */
export function titleValues(auto: Partial<Record<TitleKey, string>>, own: Record<string, string>): Record<TitleKey, string> {
  const out = {} as Record<TitleKey, string>;
  for (const f of TITLE_FIELDS) out[f.key] = (own[f.key]?.trim() || auto[f.key] || '').trim();
  return out;
}

/** Automatische Werte aus den Verkaufs-Infos (Text je Feld) */
export function autoTitle(name: string, line: { key: string; label: string; value: string }[], today = new Date()): Partial<Record<TitleKey, string>> {
  const by = (test: (f: { key: string; label: string }) => boolean) => line.find((f) => test(f) && f.value)?.value ?? '';
  return {
    customer: by((f) => f.key === 'customer'),
    site: by((f) => /standort/i.test(f.label)),
    plant: name,
    layout: by((f) => f.key === 'layout'),
    version: by((f) => /version/i.test(f.label)),
    date: today.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
  };
}

// ---------- Ansicht aufs Blatt ----------
export interface ModelBox { minX: number; minY: number; maxX: number; maxY: number }
/** Größe der Draufsicht auf dem Blatt (mm) */
export function viewSize(box: ModelBox, scale: number): { w: number; h: number } {
  return { w: (box.maxX - box.minX) / scale, h: (box.maxY - box.minY) / scale };
}

/** Ausrichtung automatisch: lange Seite der Anlage waagrecht aufs Blatt (Querformat) */
export function autoRot(box: ModelBox): 0 | 90 {
  return box.maxY - box.minY > box.maxX - box.minX ? 90 : 0;
}

/** Draufsicht drehen: 90 = Förderrichtung (+Y) zeigt nach rechts, +X nach unten (Blick bleibt von oben) */
export function rotateTop(segs: Float32Array, box: ModelBox, rot: 0 | 90): { segs: Float32Array; box: ModelBox } {
  if (rot === 0) return { segs, box };
  const out = new Float32Array(segs.length);
  for (let i = 0; i < segs.length; i += 2) { out[i] = segs[i + 1]; out[i + 1] = -segs[i]; }
  return { segs: out, box: { minX: box.minY, minY: -box.maxX, maxX: box.maxY, maxY: -box.minX } };
}

const MARGIN = 10;
/** Platz für die Ansicht: im Rahmen, mit Abstand, über dem Schriftkopf (oder links daneben) */
function fits(f: SheetFormat, v: { w: number; h: number }): boolean {
  const fr = frameRect(f);
  const iw = fr.w - 2 * MARGIN, ih = fr.h - 2 * MARGIN;
  return (v.w <= iw && v.h <= ih - TITLE_H - 8) || (v.w <= iw - TITLE_W - 8 && v.h <= ih);
}
export const viewFits = (f: SheetFormat, box: ModelBox, scale: number) => fits(f, viewSize(box, scale));

/** Größter Maßstab (feinste Darstellung), bei dem die Ansicht aufs Blatt passt; passt keiner: 1:200 */
export function bestScale(f: SheetFormat, box: ModelBox): number {
  return SCALES.find((s) => viewFits(f, box, s)) ?? SCALES[SCALES.length - 1];
}

/** Vorschlag für eine neue Zeichnung: kleinstes Blatt, auf das die Anlage mindestens 1:100 passt, sonst größtes mit 1:200 */
export function suggestSheet(box: ModelBox): { format: string; scale: number } {
  for (const f of SHEET_FORMATS) {
    const s = bestScale(f, box);
    if (s <= 100 && viewFits(f, box, s)) return { format: f.id, scale: s };
  }
  for (const f of SHEET_FORMATS) if (viewFits(f, box, 200)) return { format: f.id, scale: 200 };
  return { format: SHEET_FORMATS[SHEET_FORMATS.length - 1].id, scale: 200 };
}

/** Mitte der Ansicht, wenn nicht von Hand verschoben: mittig im Rahmen, über dem Schriftkopf, wenn dort Platz ist */
export function autoViewCenter(f: SheetFormat, v: { w: number; h: number }): { x: number; y: number } {
  const fr = frameRect(f);
  const tb = titleRect(f);
  const above = tb.y - fr.y - 2 * MARGIN;
  if (v.h <= above) return { x: fr.x + fr.w / 2, y: fr.y + MARGIN + above / 2 };
  const left = tb.x - fr.x - 2 * MARGIN;
  if (v.w <= left) return { x: fr.x + MARGIN + left / 2, y: fr.y + fr.h / 2 };
  return { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 };
}

// ---------- SVG ----------
export interface SheetText {
  x: number; y: number; size: number; text: string;
  bold?: boolean;
  /** Breite des Felds, wenn mittig ausgerichtet (x = linker Rand) */
  center?: number;
}
export interface SheetSvg {
  /** komplettes Blatt mit Text (Bildschirm) */
  svg: string;
  /** nur Linien (PDF – Schrift kommt getrennt) */
  lines: string;
  texts: SheetText[];
}

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

/** Linien der Draufsicht relativ zur Mitte, in Blatt-mm (Y nach unten) */
export function viewPath(segs: Float32Array, box: ModelBox, scale: number): string {
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
  const parts: string[] = [];
  let lx = NaN, ly = NaN;
  for (let i = 0; i < segs.length; i += 4) {
    const x1 = n2((segs[i] - cx) / scale), y1 = n2(-(segs[i + 1] - cy) / scale);
    const x2 = n2((segs[i + 2] - cx) / scale), y2 = n2(-(segs[i + 3] - cy) / scale);
    if (x1 === x2 && y1 === y2) continue;
    // an die letzte Linie anschließen, wenn sie hier endet
    if (String(lx) === x1 && String(ly) === y1) parts.push(`L${x2} ${y2}`);
    else parts.push(`M${x1} ${y1}L${x2} ${y2}`);
    lx = Number(x2); ly = Number(y2);
  }
  return parts.join('');
}

const escXml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Schriftgröße so verkleinern, dass der Text in die Breite passt (grobe Zeichenbreite 0,55 em) */
function fitSize(text: string, size: number, width: number): number {
  const need = text.length * size * 0.55;
  return need <= width ? size : Math.max(1.6, (size * width) / need);
}

export function buildSheet(o: {
  format: SheetFormat; scale: number;
  /** Mitte der Ansicht auf dem Blatt */
  center: { x: number; y: number };
  /** Pfad aus viewPath (leer = keine Ansicht) */
  path: string;
  view: { w: number; h: number } | null;
  title: Record<TitleKey, string>;
  appVersion: string;
}): SheetSvg {
  const { format: f, scale } = o;
  const fr = frameRect(f);
  const tb = titleRect(f);
  const big = f.w >= 841;
  const edge = big ? 0.35 : 0.25;
  const L: string[] = [];
  const T: SheetText[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, w: number) =>
    L.push(`<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke-width="${w}"/>`);
  const rect = (r: Rect, w: number) => L.push(`<rect x="${n2(r.x)}" y="${n2(r.y)}" width="${n2(r.w)}" height="${n2(r.h)}" fill="none" stroke-width="${w}"/>`);

  // Blattkante (Beschnitt) dünn, Rahmen breit, Mittenmarken
  rect({ x: 0, y: 0, w: f.w, h: f.h }, 0.18);
  rect(fr, 0.7);
  line(f.w / 2, 0, f.w / 2, fr.y, 0.7); line(f.w / 2, fr.y + fr.h, f.w / 2, f.h, 0.7);
  line(0, f.h / 2, fr.x, f.h / 2, 0.7); line(fr.x + fr.w, f.h / 2, f.w, f.h / 2, 0.7);

  // Schriftkopf: 4 Zeilen
  rect(tb, 0.7);
  const rows = [12, 14, 12, 10];
  let y = tb.y;
  const cell = (x: number, w: number, h: number, label: string, value: string, size = 3.5, bold = false) => {
    T.push({ x: x + 1.5, y: y + 3, size: 2.2, text: label });
    if (value) {
      const s = fitSize(value, size, w - 3);
      T.push({ x: x + 1.5, y: y + h - 2.2, size: s, text: value, bold });
    }
  };
  const cols = (h: number, list: [number, string, string, number?, boolean?][]) => {
    let x = tb.x;
    list.forEach(([w, label, value, size, bold], i) => {
      cell(x, w, h, label, value, size, bold);
      x += w;
      if (i < list.length - 1) line(x, y, x, y + h, 0.35);
    });
    y += h;
    if (y < tb.y + tb.h - 0.01) line(tb.x, y, tb.x + tb.w, y, 0.35);
  };
  const t = o.title;
  cols(rows[0], [[100, 'Kunde', t.customer], [80, 'Standort', t.site]]);
  cols(rows[1], [[180, 'Anlage', t.plant, 5, true]]);
  cols(rows[2], [[50, 'Layoutnummer', t.layout], [25, 'Version', t.version], [35, 'Datum', t.date], [35, 'Maßstab', scaleText(scale)], [35, 'Format', f.id]]);
  cols(rows[3], [[75, 'Gezeichnet', t.drawnBy], [70, 'Erstellt mit', `Konfigurator ${o.appVersion}`, 3], [35, 'Blatt', '1 / 1']]);

  // Ansicht + Beschriftung darunter
  let viewEl = '';
  if (o.path && o.view) {
    viewEl = `<g data-view="1" transform="translate(${n2(o.center.x)} ${n2(o.center.y)})"><path d="${o.path}" stroke-width="${edge}"/>`
      + `<rect data-view-hit="1" x="${n2(-o.view.w / 2)}" y="${n2(-o.view.h / 2)}" width="${n2(o.view.w)}" height="${n2(o.view.h)}" fill="transparent" stroke="none"/></g>`;
    const label = `Draufsicht  ${scaleText(scale)}`;
    T.push({ x: o.center.x - 60, y: o.center.y + o.view.h / 2 + 8, size: 3.5, text: label, center: 120 });
  }

  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${f.w}mm" height="${f.h}mm" viewBox="0 0 ${f.w} ${f.h}">`;
  const body = `<rect x="0" y="0" width="${f.w}" height="${f.h}" fill="#ffffff" stroke="none"/>`
    + `<g fill="none" stroke="#000000" stroke-linecap="round" stroke-linejoin="round">${L.join('')}${viewEl}</g>`;
  const text = T.map((x) => {
    const anchor = x.center ? ` text-anchor="middle"` : '';
    return `<text x="${n2(x.center ? x.x + x.center / 2 : x.x)}" y="${n2(x.y)}" font-size="${n2(x.size)}"${x.bold ? ' font-weight="bold"' : ''}${anchor}>${escXml(x.text)}</text>`;
  }).join('');
  return {
    svg: `${head}${body}<g fill="#000000" font-family="Helvetica, Arial, sans-serif">${text}</g></svg>`,
    lines: `${head}${body}</svg>`,
    texts: T,
  };
}
