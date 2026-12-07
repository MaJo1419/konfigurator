/**
 * 0.131 Zeichnung (Schritt 1): Blattformate, Maßstäbe, Rahmen und Schriftkopf.
 * Alles in Blatt-Millimetern, Ursprung oben links (wie SVG), Blätter im Querformat.
 * Rahmen nach ISO 5457: links 20 mm Heftrand, sonst 10 mm. Schriftkopf unten rechts, 180 mm breit.
 */
import { cleanDimFmt, dimShape, type DimDraw, type DimFmt, type SheetDim } from './drawing-dims';
import { normalizeBom, type BomCfg, type BomTable } from './drawing-bom';
import { cleanShapes, type SheetShape } from './drawing-shapes';
import { cleanPlacedSymbols, symHeight, symbolInner, symbolTransform, type PlacedSymbol } from './draw-symbols';

export interface SheetFormat { id: string; label: string; w: number; h: number }

const A0 = { w: 1189, h: 841 };
/** Endformate nach DIN EN ISO 216 (A4 hoch, A3–A0 quer) und A0 mit Überlänge im 250-mm-Raster bis +2000 mm */
export const SHEET_FORMATS: SheetFormat[] = [
  { id: 'A4', label: 'A4 (210 × 297)', w: 210, h: 297 },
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
  return SHEET_FORMATS.find((f) => f.id === id) ?? SHEET_FORMATS.find((f) => f.id === 'A3')!;
}

export const FRAME = { left: 20, top: 10, right: 10, bottom: 10 };
export const TITLE_W = 180;
export const TITLE_H = 58;

export interface Rect { x: number; y: number; w: number; h: number }
export function frameRect(f: SheetFormat): Rect {
  return { x: FRAME.left, y: FRAME.top, w: f.w - FRAME.left - FRAME.right, h: f.h - FRAME.top - FRAME.bottom };
}
/** 0.140 Feldeinteilung nach DIN EN ISO 5457: Feldlänge 50 mm, von den Mittenmarken aus nach außen;
 *  Randfelder nehmen den Rest (unter 20 mm wird zusammengelegt). Ziffern 1, 2, … von links, Buchstaben A, B, … (ohne I und O) von oben. */
export const GRID_FIELD = 50;
const GRID_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const gridLetter = (i: number) => (i < GRID_LETTERS.length ? GRID_LETTERS[i] : GRID_LETTERS[Math.floor(i / GRID_LETTERS.length) - 1] + GRID_LETTERS[i % GRID_LETTERS.length]);
function gridTicks(from: number, to: number, mid: number): number[] {
  const t: number[] = [];
  // Randfeld unter 20 mm fällt mit dem Nachbarfeld zusammen (ergibt die Feldanzahl der Norm)
  for (let p = mid; p >= from + 20; p -= GRID_FIELD) t.unshift(p);
  for (let p = mid + GRID_FIELD; p <= to - 20; p += GRID_FIELD) t.push(p);
  return t;
}
export function gridFields(f: SheetFormat): {
  xTicks: number[]; yTicks: number[];
  cols: { a: number; b: number; label: string }[];
  rows: { a: number; b: number; label: string }[];
} {
  const fr = frameRect(f);
  const xTicks = gridTicks(fr.x, fr.x + fr.w, f.w / 2);
  const yTicks = gridTicks(fr.y, fr.y + fr.h, f.h / 2);
  const span = (ticks: number[], a: number, b: number) => [a, ...ticks, b].slice(0, -1).map((p, i, arr) => ({ a: p, b: i + 1 < arr.length ? arr[i + 1] : b }));
  return {
    xTicks, yTicks,
    cols: span(xTicks, fr.x, fr.x + fr.w).map((c, i) => ({ ...c, label: String(i + 1) })),
    rows: span(yTicks, fr.y, fr.y + fr.h).map((r, i) => ({ ...r, label: gridLetter(i) })),
  };
}
export function titleRect(f: SheetFormat): Rect {
  const fr = frameRect(f);
  return { x: fr.x + fr.w - TITLE_W, y: fr.y + fr.h - TITLE_H, w: TITLE_W, h: TITLE_H };
}

// ---------- Ansichten (0.132) ----------
export type ViewKind = 'top' | 'front' | 'back' | 'left' | 'right' | 'section';
export type V3 = [number, number, number];
/** Blickrichtung d (in die Szene) und „oben“ u auf dem Blatt; rechts = u × (−d) */
export const VIEW_DIRS: Record<Exclude<ViewKind, 'section'>, { d: V3; u: V3 }> = {
  top: { d: [0, 0, -1], u: [0, 1, 0] },
  front: { d: [0, 1, 0], u: [0, 0, 1] }, // Blick in Förderrichtung (von −Y)
  back: { d: [0, -1, 0], u: [0, 0, 1] }, // Blick gegen die Förderrichtung (von +Y)
  left: { d: [1, 0, 0], u: [0, 0, 1] }, // von −X
  right: { d: [-1, 0, 0], u: [0, 0, 1] }, // von +X: Förderrichtung zeigt nach rechts
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
export const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const AXES: Record<'x' | 'y' | 'z', V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/**
 * 0.134 Schnitt: senkrecht zu einer Weltachse an Stelle `pos` (mm), Blick in Richtung dir·Achse.
 * Gezeigt wird nur, was hinter der Schnittebene liegt (vom Betrachter aus).
 */
export interface SectionDef {
  axis: 'x' | 'y' | 'z'; pos: number; dir: 1 | -1; letter: string; parent: string;
  /** 0.419 (Basti): Schnitttiefe in mm – nur was bis so weit hinter der Ebene liegt; fehlt = unbegrenzt */
  depth?: number;
}

/** Blickrichtung und „oben“ eines Schnitts; waagrechter Schnitt (Z) wird immer von oben gezeigt */
export function sectionBasis(s: SectionDef): { d: V3; u: V3; clip: number } {
  if (s.axis === 'z') return { d: [0, 0, -1], u: [0, 1, 0], clip: -s.pos };
  const n = AXES[s.axis];
  const d: V3 = [n[0] * s.dir, n[1] * s.dir, n[2] * s.dir];
  return { d, u: [0, 0, 1], clip: s.pos * s.dir };
}
/** 0.419 hintere Grenze eines Schnitts (p·d ≤ far) oder undefined = unbegrenzt */
export function sectionFar(s: SectionDef): number | undefined {
  return s.depth && s.depth > 0 ? sectionBasis(s).clip + s.depth : undefined;
}

/** Weltrichtungen von „rechts“ und „oben“ einer Ansicht auf dem Blatt (mit Drehung der Draufsicht) */
export function sheetAxes(base: { d: V3; u: V3 }, rot: 0 | 90 = 0): { r: V3; u: V3 } {
  const r = cross(base.u, neg(base.d));
  return rot === 90 ? { r: base.u, u: neg(r) } : { r, u: base.u };
}
export function viewBase(kind: ViewKind, section?: SectionDef): { d: V3; u: V3 } {
  if (kind === 'section' && section) return sectionBasis(section);
  return VIEW_DIRS[kind === 'section' ? 'top' : kind];
}

/** Welche Weltachse liegt auf dem Blatt in dieser Richtung (±1 = gleich/entgegengesetzt)? */
export function axisOf(v: V3): { axis: 'x' | 'y' | 'z'; sign: 1 | -1 } {
  const i = [0, 1, 2].reduce((a, b) => (Math.abs(v[b]) > Math.abs(v[a]) ? b : a), 0);
  return { axis: (['x', 'y', 'z'] as const)[i], sign: v[i] < 0 ? -1 : 1 };
}

/**
 * 0.136 Europäische Projektion (Projektionsmethode 1): Ansicht B kommt auf die Seite von A, in die B blickt
 * (Blick von links → rechts daneben, Blick von oben → darunter). Passt nur, wenn die beiden eine Blattrichtung teilen.
 * proper = gleiche Richtung (sauber geklappt); sonst gespiegelt, aber trotzdem ausrichtbar.
 */
export function europeanSide(a: { r: V3; u: V3 }, b: { r: V3; u: V3 }, dB: V3): { side: 'left' | 'right' | 'above' | 'below'; axis: 'x' | 'y'; proper: boolean } | null {
  const sx = dot3(dB, a.r), sy = -dot3(dB, a.u);
  if (Math.abs(sx) > 0.5) {
    const k = dot3(a.u, b.u);
    if (Math.abs(k) < 0.5) return null;
    return { side: sx > 0 ? 'right' : 'left', axis: 'y', proper: k > 0 };
  }
  if (Math.abs(sy) > 0.5) {
    const k = dot3(a.r, b.r);
    if (Math.abs(k) < 0.5) return null;
    return { side: sy > 0 ? 'below' : 'above', axis: 'x', proper: k > 0 };
  }
  return null;
}

/**
 * 0.136 Ausgerichtete Lage: Mitte von B in der gemeinsamen Richtung so, dass derselbe Weltpunkt auf einer Linie liegt.
 * aMid/bMid = Mitte des Kastens in der gemeinsamen Richtung (Welt-mm, Ansichtskoordinaten), s = ±1 (gleich/gespiegelt).
 */
export function alignedCoord(axis: 'x' | 'y', aCenter: number, aMid: number, bMid: number, s: number, bScale: number): number {
  return axis === 'x' ? aCenter - (s * aMid - bMid) / bScale : aCenter + (s * aMid - bMid) / bScale;
}

/** nächster freier Kennbuchstabe für einen Schnitt (A, B, C …) */
export function nextLetter(used: string[]): string {
  for (let i = 0; i < 26; i++) { const l = String.fromCharCode(65 + i); if (!used.includes(l)) return l; }
  return `S${used.length + 1}`;
}
export const VIEW_KINDS: { kind: Exclude<ViewKind, 'section'>; label: string; hint: string }[] = [
  { kind: 'top', label: 'Draufsicht', hint: 'von oben' },
  { kind: 'right', label: 'Seitenansicht rechts', hint: 'von +X, Förderrichtung zeigt nach rechts' },
  { kind: 'left', label: 'Seitenansicht links', hint: 'von −X, Förderrichtung zeigt nach links' },
  { kind: 'front', label: 'Vorderansicht', hint: 'Blick in Förderrichtung' },
  { kind: 'back', label: 'Rückansicht', hint: 'Blick gegen die Förderrichtung' },
];
export const viewLabel = (k: ViewKind, section?: SectionDef) =>
  k === 'section' ? `Schnitt ${section?.letter ?? ''}–${section?.letter ?? ''}` : VIEW_KINDS.find((v) => v.kind === k)?.label ?? k;

export type LineDash = 'solid' | 'dashed' | 'dashdot';
export const LINE_DASHES: { dash: LineDash; label: string }[] = [
  { dash: 'solid', label: 'Volllinie' },
  { dash: 'dashed', label: 'Strichlinie' },
  { dash: 'dashdot', label: 'Strichpunkt' },
];
/** Linienbreiten nach ISO 128 (mm) */
export const LINE_WIDTHS = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7];
export type LabelMode = 'none' | 'tag' | 'pos';
export const LABEL_MODES: { mode: LabelMode; label: string }[] = [
  { mode: 'none', label: 'nichts' },
  { mode: 'tag', label: 'Kurzzeichen' },
  { mode: 'pos', label: 'Pos.-Nr.' },
];

/** 0.133 Einfärben je Ansicht: aus, nach Bereich (Farben der Anlage) oder je Position (Farben der Zeichnung) */
export type ColorMode = 'none' | 'area' | 'pos';
export const COLOR_MODES: { mode: ColorMode; label: string }[] = [
  { mode: 'none', label: 'aus' },
  { mode: 'area', label: 'nach Bereich' },
  { mode: 'pos', label: 'je Position' },
];
/** Farben zum Einfärben (wie bei den Bereichen) */
export const DRAW_COLORS: [string, string][] = [
  ['#2563eb', 'Blau'], ['#dc2626', 'Rot'], ['#16a34a', 'Grün'], ['#ca8a04', 'Gelb'], ['#7c3aed', 'Violett'], ['#ea580c', 'Orange'],
  ['#0891b2', 'Türkis'], ['#db2777', 'Pink'], ['#92400e', 'Braun'], ['#65a30d', 'Hellgrün'], ['#64748b', 'Grau'],
];

export interface SheetView {
  id: string;
  kind: ViewKind;
  /** Mitte auf dem Blatt (mm, oben links = 0/0); null = automatisch */
  x: number | null;
  y: number | null;
  /** nur Draufsicht: 0 = Förderrichtung nach oben, 90 = nach rechts; fehlt = automatisch */
  rot?: 0 | 90;
  /** Beschriftung je Maschine */
  labels: LabelMode;
  /** verdeckte Kanten gestrichelt zeigen */
  hidden: boolean;
  /** sichtbare Kanten */
  line: { w: number; dash: LineDash };
  /** Breite der verdeckten Kanten */
  hiddenW: number;
  /** 0.133 Einfärben (fehlt = aus) */
  color?: ColorMode;
  /** 0.133 Legende unter der Ansicht, wenn eingefärbt (fehlt = an) */
  legend?: boolean;
  /** 0.134 nur bei kind = 'section' */
  section?: SectionDef;
  /** 0.136 eigener Maßstab (fehlt = Maßstab des Blatts) */
  scale?: number;
  /**
   * 0.136 an einer anderen Ansicht ausgerichtet (europäische Projektion): axis = gemeinsame Blattrichtung.
   * 'x' = senkrecht übereinander (x folgt der anderen Ansicht), 'y' = nebeneinander (y folgt).
   */
  align?: { to: string; axis: 'x' | 'y' };
  /** 0.221 in dieser Ansicht ausgeblendete Elemente (uid der Maschine bzw. „bg:…“ für Hintergründe) */
  off?: string[];
  /** 0.320 (Basti): in dieser Ansicht gläserne Elemente – was dahinter liegt, wird gestrichelt sichtbar */
  glass?: string[];
  /** 0.334 (Basti): eigene Farbe je Element in dieser Ansicht (uid → #rrggbb), gilt in jeder Farbeinstellung */
  tint?: Record<string, string>;
  /** 0.356 (Basti): Spiegel-Varianten in dieser Ansicht (id der Variante → was zeigen); fehlt = wie im 3D */
  twins?: Record<string, import('./twin').TwinShow>;
  /** 0.221 Ausschnitt (Welt-mm in der Lage der Ansicht, nach dem Drehen); fehlt = ganze Ansicht */
  crop?: ModelBox;
  /** 0.233 Prozesssymbole in dieser Ansicht ausblenden (alt, wird zu sym = false) */
  noSym?: boolean;
  /** 0.235 Prozesssymbole in dieser Ansicht zeigen; fehlt = Standard (Draufsicht, Seitenansichten, waagrechte Schnitte ja – Vorder-/Rückansicht nein) */
  sym?: boolean;
  /** 0.244 (Basti): Kurzzeichen/Pos.-Nr. von Hand verschoben – Versatz je Maschine (uid) in Blatt-mm ab der automatischen Lage */
  markAt?: Record<string, { x: number; y: number }>;
  /** 0.246 (Basti): bei diesen Maschinen (uid) keine Bezugslinie zum verschobenen Kurzzeichen */
  noLeader?: string[];
  /** 0.262 (Basti): eigener Name der Ansicht (fehlt = automatisch, z. B. „Draufsicht“) */
  name?: string;
  /** 0.262 (Basti): Bezeichnung unter der Ansicht ausblenden (Name + Maßstab) */
  noTitle?: boolean;
  /** 0.262 (Basti): Prozesssymbole von Hand verschoben – Versatz je Maschine (uid) in Blatt-mm */
  symAt?: Record<string, { x: number; y: number }>;
  /** 0.418 (Basti): nur die Außenkontur (Störkante) je Element zeigen statt aller Körperkanten; fehlt = alle Kanten */
  edges?: 'outline';
}
/** 0.235 zeigt diese Ansicht Prozesssymbole? In Vorder-/Rückansicht lägen alle Symbole der Linie übereinander → Standard aus */
export function symShown(v: Pick<SheetView, 'kind' | 'sym' | 'noSym' | 'section'>): boolean {
  if (v.sym !== undefined) return v.sym;
  if (v.noSym) return false;
  if (v.kind === 'front' || v.kind === 'back') return false;
  return v.kind !== 'section' || v.section?.axis !== 'y';
}

/**
 * 0.233/0.234 Prozesssymbol einer Maschine in der Zeichnung. 0.234/0.235 (Basti): Bezug = mittig über der Maschine
 * (Mitte der Maschine auf der Förderlinie in X/Y, Oberkante in Z), Abstand x/y/z in mm (Welt-Achsen: Y = Förderrichtung, Z = oben). size = Größe auf dem Blatt (mm).
 * `at: 'top'` kennzeichnet den Bezug ab 0.234 (ältere Einträge aus 0.233 hatten den Nullpunkt und werden zurückgesetzt).
 */
export interface ProcSymCfg { x: number; y: number; z: number; size: number; color?: string; at?: 'top'; /** 0.235 eigene Lage/Größe/Farbe statt „Für alle“ */ own?: boolean;
  /** 0.243 (Basti): Z ist eine feste Höhe über Boden (Z 0) statt Abstand über der Oberkante – alle Symbole auf einer Höhe */
  zAbs?: boolean }
/** Standard: mittig über der Maschine, 500 mm über der Oberkante (in der Draufsicht genau auf der Mitte) */
export const PROC_SYM_DEFAULT: ProcSymCfg = { x: 0, y: 0, z: 500, size: 12, at: 'top' };
export const PROC_SYM_COLOR = '#ea580c';
export const PROC_SYM_SIZES = [6, 8, 10, 12, 15, 20, 25, 30];
const symNum = (x: unknown, d: number) => (Number.isFinite(Number(x)) && x !== null && x !== '' ? Number(x) : d);
export function cleanProcSym(raw: Partial<ProcSymCfg> | undefined, base: ProcSymCfg = PROC_SYM_DEFAULT): ProcSymCfg {
  const r = raw && raw.at === 'top' ? raw : { ...base, ...(raw?.size ? { size: raw.size } : {}), ...(raw?.color ? { color: raw.color } : {}) };
  const c: ProcSymCfg = { x: symNum(r.x, base.x), y: symNum(r.y, base.y), z: symNum(r.z, base.z), size: Math.min(100, Math.max(3, symNum(r.size, base.size))), at: 'top' };
  if (typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color)) c.color = r.color;
  if (raw?.own === true) c.own = true;
  if (r.zAbs === true) c.zAbs = true;
  return c;
}
function cleanProcSyms(v: unknown): Record<string, ProcSymCfg> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, ProcSymCfg> = {};
  for (const [uid, raw] of Object.entries(v as Record<string, Partial<ProcSymCfg>>)) if (raw && typeof raw === 'object') out[uid] = cleanProcSym(raw);
  return Object.keys(out).length ? out : undefined;
}

export interface FreeText {
  id: string;
  /** Grundlinie der ersten Zeile, linker Rand (Blatt-mm) */
  x: number; y: number;
  text: string;
  /** Schrifthöhe mm */
  size: number;
  bold?: boolean;
}
export const TEXT_SIZES = [2.5, 3.5, 5, 7, 10, 14];

/** 0.136 ein Blatt der Zeichnung (Blatt 1, 2, 3 …) */
export interface DrawingPage {
  id: string;
  format: string;
  scale: number;
  views: SheetView[];
  texts: FreeText[];
  /** 0.135 Stückliste (fehlt = noch nie eingeschaltet) */
  bom?: BomCfg;
  /** 0.227 Maße (an Ansichten oder frei) */
  dims?: SheetDim[];
  /** 0.263 (Basti): eigene Formen – Linie, Polylinie/Rechteck, Kreis, Bogen (an Ansicht in Welt-mm oder frei in Blatt-mm) */
  shapes?: SheetShape[];
  /** 0.265 (Basti): Symbole aus der Bibliothek (Inhalt kopiert) */
  stamps?: PlacedSymbol[];
}

/** Gespeicherter Stand einer Zeichnung (Firestore drawings/<Anlagen-ID>) */
export interface DrawingDoc {
  /** = Anlagen-ID (jede Version ist eine eigene Anlage) */
  id: string;
  /** 0.136 Blätter (mindestens eins) */
  pages: DrawingPage[];
  /** 0.133: Farbe je Position (uid → #rrggbb) für „je Position“ einfärben */
  colors: Record<string, string>;
  /** Schriftkopf: von Hand geänderte Werte (leer/fehlt = automatisch aus den Anlageninfos), gilt für alle Blätter */
  title: Record<string, string>;
  /** 0.233 Prozesssymbole je Maschine (uid); fehlt = keine */
  symbols?: Record<string, ProcSymCfg>;
  /** 0.234 zentrale Einstellung für alle Prozesssymbole (Abstand, Größe, Farbe); neue Symbole bekommen diese Werte */
  symAll?: ProcSymCfg;
  /** 0.245 Standard für alle Maße: Einheit, Nachkommastellen, Einheit im Maßtext (fehlt = mm, automatisch, ohne) */
  dimFmt?: DimFmt;
  /** 0.246 (Basti): Bezugslinien verschobener Kurzzeichen überall ausblenden (fehlt = zeigen) */
  noLeaders?: boolean;
  updatedAt: number;
}

export const defaultLineW = (f: SheetFormat) => (f.w >= 841 ? 0.35 : 0.25);

export function newView(kind: ViewKind, id: string, f: SheetFormat): SheetView {
  const w = defaultLineW(f);
  return { id, kind, x: null, y: null, labels: 'none', hidden: false, line: { w, dash: 'solid' }, hiddenW: w <= 0.25 ? 0.18 : 0.25 };
}

export function newPage(id: string, format = 'A3', scale = 100, views: SheetView[] = []): DrawingPage {
  return { id, format, scale, views, texts: [] };
}
export function newDrawingDoc(id: string): DrawingDoc {
  return { id, pages: [newPage('p1', 'A3', 100, [newView('top', 'v1', sheetFormat('A3'))])], colors: {}, title: {}, updatedAt: Date.now() };
}

/** Ein Blatt lesen; Zeichnungen aus 0.131 (nur Draufsicht: view, rot) werden übernommen */
function normalizePage(raw: Record<string, unknown>, id: string): DrawingPage {
  const f = sheetFormat(raw.format as string);
  const page: DrawingPage = {
    id,
    format: f.id,
    scale: SCALES.includes(raw.scale as never) ? (raw.scale as number) : 100,
    views: [],
    texts: Array.isArray(raw.texts) ? (raw.texts as FreeText[]) : [],
    ...(Array.isArray(raw.dims) ? { dims: (raw.dims as SheetDim[]).filter((d) => d && d.a && d.b && ['h', 'v', 'a'].includes(d.kind)).map((d) => { const { fmt, ...rest } = d; const f = cleanDimFmt(fmt); return f ? { ...rest, fmt: f } : rest; }) } : {}),
    ...(raw.bom ? { bom: normalizeBom(raw.bom) } : {}),
    ...(cleanShapes(raw.shapes) ? { shapes: cleanShapes(raw.shapes) } : {}),
    ...(cleanPlacedSymbols(raw.stamps) ? { stamps: cleanPlacedSymbols(raw.stamps) } : {}),
  };
  if (Array.isArray(raw.views)) {
    page.views = (raw.views as Partial<SheetView>[]).filter((v) => v && (VIEW_KINDS.some((k) => k.kind === v.kind) || (v.kind === 'section' && v.section))).map((v, i) => ({
      ...newView(v.kind!, v.id || `${id}v${i + 1}`, f), ...v,
    } as SheetView));
    if (page.views.some((v) => v.scale !== undefined && !SCALES.includes(v.scale as never))) page.views.forEach((v) => { if (v.scale !== undefined && !SCALES.includes(v.scale as never)) delete v.scale; });
  } else {
    const old = raw.view as { x: number; y: number } | null | undefined;
    const top = newView('top', 'v1', f);
    if (old) { top.x = old.x; top.y = old.y; }
    if (raw.rot === 0 || raw.rot === 90) top.rot = raw.rot;
    page.views = [top];
  }
  return page;
}

/** Gespeicherten Stand lesen; Zeichnungen vor 0.136 (ein Blatt, Felder direkt im Dokument) werden zu Blatt 1 */
export function normalizeDrawing(raw: Record<string, unknown> | null, id: string): DrawingDoc | null {
  if (!raw) return null;
  const pages = Array.isArray(raw.pages) && raw.pages.length
    ? (raw.pages as Record<string, unknown>[]).map((p, i) => normalizePage(p ?? {}, (p?.id as string) || `p${i + 1}`))
    : [normalizePage(raw, 'p1')];
  return {
    id,
    pages,
    colors: raw.colors && typeof raw.colors === 'object' ? (raw.colors as Record<string, string>) : {},
    title: (raw.title as Record<string, string>) ?? {},
    ...(cleanProcSyms(raw.symbols) ? { symbols: cleanProcSyms(raw.symbols) } : {}),
    ...(raw.symAll && typeof raw.symAll === 'object' ? { symAll: cleanProcSym(raw.symAll as Partial<ProcSymCfg>) } : {}),
    ...(cleanDimFmt(raw.dimFmt) ? { dimFmt: cleanDimFmt(raw.dimFmt) } : {}),
    ...(raw.noLeaders === true ? { noLeaders: true } : {}),
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

// ---------- Schriftkopf ----------
export type TitleKey = 'customer' | 'site' | 'plant' | 'layout' | 'version' | 'date' | 'drawnBy' | 'speed' | 'woodMin' | 'woodMax' | 'tsm';
export const TITLE_FIELDS: { key: TitleKey; label: string }[] = [
  { key: 'customer', label: 'Kunde' },
  { key: 'site', label: 'Standort' },
  { key: 'plant', label: 'Anlage' },
  { key: 'layout', label: 'Layoutnummer' },
  { key: 'version', label: 'Version' },
  { key: 'date', label: 'Datum' },
  { key: 'drawnBy', label: 'Gezeichnet' },
  { key: 'speed', label: 'Geschwindigkeit' },
  { key: 'woodMin', label: 'Min Holz' },
  { key: 'woodMax', label: 'Max Holz' },
  { key: 'tsm', label: 'TSM' },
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
    // 0.136 (Basti): Gezeichnet = TSE, dazu Geschwindigkeit, Holz und TSM aus den Verkaufs-Infos
    drawnBy: by((f) => f.key === 'tse' || /^tse$/i.test(f.label.trim())),
    speed: by((f) => f.key === 'speed'),
    woodMin: by((f) => f.key === 'woodMin'),
    woodMax: by((f) => f.key === 'woodMax'),
    tsm: by((f) => f.key === 'tsm' || /^tsm$/i.test(f.label.trim())),
  };
}

// ---------- Ansicht aufs Blatt ----------
export interface ModelBox { minX: number; minY: number; maxX: number; maxY: number }
/** Größe der Draufsicht auf dem Blatt (mm) */
export function viewSize(box: ModelBox, scale: number): { w: number; h: number } {
  return { w: (box.maxX - box.minX) / scale, h: (box.maxY - box.minY) / scale };
}

/** 0.221 Strecke a–b auf einen Kasten zuschneiden (Liang–Barsky); null = liegt ganz außerhalb */
export function clipSeg(ax: number, ay: number, bx: number, by: number, r: ModelBox): [number, number, number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const edges: [number, number][] = [[-dx, ax - r.minX], [dx, r.maxX - ax], [-dy, ay - r.minY], [dy, r.maxY - ay]];
  for (const [p, q] of edges) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [ax + t0 * dx, ay + t0 * dy, ax + t1 * dx, ay + t1 * dy];
}

/** 0.221 Linien einer Ansicht filtern: ausgeblendete Besitzer weg, auf den Ausschnitt zuschneiden */
export function filterSegs(segs: Float32Array, owners: Uint16Array, uids: string[], off: Set<string>, crop?: ModelBox): { segs: Float32Array; owners: Uint16Array } {
  if (!off.size && !crop) return { segs, owners };
  const outS: number[] = [];
  const outO: number[] = [];
  const hide = uids.map((u) => off.has(u));
  for (let i = 0; i < owners.length; i++) {
    if (hide[owners[i]]) continue;
    const a = segs[i * 4], b = segs[i * 4 + 1], c = segs[i * 4 + 2], d = segs[i * 4 + 3];
    const r = crop ? clipSeg(a, b, c, d, crop) : [a, b, c, d];
    if (!r) continue;
    outS.push(...r);
    outO.push(owners[i]);
  }
  return { segs: new Float32Array(outS), owners: new Uint16Array(outO) };
}

/** 0.221 Ausschnitt auf die ganze Ansicht begrenzen; zu klein oder ohne Wirkung = keiner */
export function cropBox(full: ModelBox, crop: ModelBox | undefined): ModelBox | undefined {
  if (!crop) return undefined;
  const r = { minX: Math.max(full.minX, crop.minX), minY: Math.max(full.minY, crop.minY), maxX: Math.min(full.maxX, crop.maxX), maxY: Math.min(full.maxY, crop.maxY) };
  if (r.maxX - r.minX < 1 || r.maxY - r.minY < 1) return undefined;
  if (r.minX <= full.minX && r.minY <= full.minY && r.maxX >= full.maxX && r.maxY >= full.maxY) return undefined;
  return r;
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

/** Punkt der Draufsicht drehen wie rotateTop */
export const rotPoint = (u: number, v: number, rot: 0 | 90): [number, number] => (rot === 90 ? [v, -u] : [u, v]);

const overlap = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
export const rectAt = (c: { x: number; y: number }, s: { w: number; h: number }): Rect => ({ x: c.x - s.w / 2, y: c.y - s.h / 2, w: s.w, h: s.h });

/**
 * 0.132: freier Platz für eine weitere Ansicht: im Rahmen, nicht auf dem Schriftkopf und nicht auf anderen Ansichten
 * (mit Abstand für die Beschriftung). Bevorzugt nah an der ersten Ansicht. Kein Platz: Blattmitte.
 */
/** `avoid`: weitere belegte Flächen (z. B. Stückliste), die nicht als „Nähe“ zählen */
export function freeSpot(f: SheetFormat, size: { w: number; h: number }, taken: Rect[], avoid: Rect[] = []): { x: number; y: number } {
  const fr = frameRect(f);
  const tb = titleRect(f);
  const gap = 12;
  const near = taken[0] ? { x: taken[0].x + taken[0].w / 2, y: taken[0].y + taken[0].h / 2 } : { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 };
  let best: { x: number; y: number } | null = null, bestD = Infinity;
  const x0 = fr.x + MARGIN + size.w / 2, x1 = fr.x + fr.w - MARGIN - size.w / 2;
  const y0 = fr.y + MARGIN + size.h / 2, y1 = fr.y + fr.h - MARGIN - size.h / 2;
  for (let y = y0; y <= y1 + 1e-6; y += 5) for (let x = x0; x <= x1 + 1e-6; x += 5) {
    const r = rectAt({ x, y }, size);
    if (overlap(r, tb, 6) || taken.some((t) => overlap(r, t, gap)) || avoid.some((t) => overlap(r, t, 6))) continue;
    const d = Math.hypot(x - near.x, (y - near.y) * 1.2);
    if (d < bestD) { bestD = d; best = { x: Math.round(x), y: Math.round(y) }; }
  }
  return best ?? { x: fr.x + fr.w / 2, y: fr.y + fr.h / 2 };
}

/** liegt die Ansicht ganz im Rahmen? */
export function insideFrame(f: SheetFormat, r: Rect): boolean {
  const fr = frameRect(f);
  return r.x >= fr.x - 0.01 && r.y >= fr.y - 0.01 && r.x + r.w <= fr.x + fr.w + 0.01 && r.y + r.h <= fr.y + fr.h + 0.01;
}

// ---------- SVG ----------
export interface SheetText {
  x: number; y: number; size: number; text: string;
  bold?: boolean;
  /** Breite des Felds, wenn mittig ausgerichtet (x = linker Rand) */
  center?: number;
  /** 0.135 Breite des Felds, wenn rechtsbündig (x = linker Rand) */
  right?: number;
  /** weißer Hintergrund (Beschriftung in der Ansicht) */
  halo?: boolean;
}
export interface SheetSvg {
  /** komplettes Blatt mit Text (Bildschirm) */
  svg: string;
  /** nur Linien (PDF – Schrift kommt getrennt) */
  lines: string;
  texts: SheetText[];
}

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();

/**
 * Linien einer Ansicht relativ zur Mitte des Kastens, in Blatt-mm (Y nach unten).
 * Gleiche Linien (z. B. Kanten zweier Teile übereinander) kommen nur einmal; kürzer als `minLen` (Blatt-mm) fällt weg.
 */
export function viewPath(segs: Float32Array, box: ModelBox, scale: number, minLen = 0.05): string {
  const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
  const parts: string[] = [];
  const seen = new Set<string>();
  const min2 = minLen * minLen;
  let lx = '', ly = '';
  for (let i = 0; i < segs.length; i += 4) {
    const ax = (segs[i] - cx) / scale, ay = -(segs[i + 1] - cy) / scale;
    const bx = (segs[i + 2] - cx) / scale, by = -(segs[i + 3] - cy) / scale;
    if ((bx - ax) ** 2 + (by - ay) ** 2 < min2) continue;
    const x1 = n2(ax), y1 = n2(ay), x2 = n2(bx), y2 = n2(by);
    if (x1 === x2 && y1 === y2) continue;
    // doppelte Linien (auf 0,1 mm genau, Richtung egal) nur einmal
    const k1 = `${Math.round(ax * 10)},${Math.round(ay * 10)}`, k2 = `${Math.round(bx * 10)},${Math.round(by * 10)}`;
    const key = k1 < k2 ? `${k1};${k2}` : `${k2};${k1}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // an die letzte Linie anschließen, wenn sie hier endet
    if (lx === x1 && ly === y1) parts.push(`L${x2} ${y2}`);
    else parts.push(`M${x1} ${y1}L${x2} ${y2}`);
    lx = x2; ly = y2;
  }
  return parts.join('');
}

/** Strichmuster nach ISO 128 (Vielfache der Linienbreite) */
export function dashArray(dash: LineDash, w: number): string | null {
  const d = Math.max(w, 0.25);
  if (dash === 'dashed') return `${n2(12 * d)} ${n2(3 * d)}`;
  if (dash === 'dashdot') return `${n2(24 * d)} ${n2(3 * d)} ${n2(0.5 * d)} ${n2(3 * d)}`;
  return null;
}

const escXml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Schriftgröße so verkleinern, dass der Text in die Breite passt (grobe Zeichenbreite 0,55 em) */
function fitSize(text: string, size: number, width: number): number {
  const need = text.length * size * 0.55;
  return need <= width ? size : Math.max(1.6, (size * width) / need);
}

/** 0.135 Stückliste: Lage auf dem Blatt (oben links); Standard = rechts über dem Schriftkopf, bündig mit dem Rahmen */
export function bomRect(f: SheetFormat, t: Pick<BomTable, 'w' | 'h'>, cfg: Pick<BomCfg, 'x' | 'y'>): Rect {
  const fr = frameRect(f), tb = titleRect(f);
  const right = cfg.x ?? fr.x + fr.w, bottom = cfg.y ?? tb.y;
  return { x: right - t.w, y: bottom - t.h, w: t.w, h: t.h };
}

/** Schnittverlauf in einer Ansicht: Linie von a nach b, Blickrichtung (Einheitsvektor auf dem Blatt), Buchstabe */
export interface CutMark {
  id: string; a: { x: number; y: number }; b: { x: number; y: number }; dir: { x: number; y: number }; letter: string;
  /** 0.419 hintere Grenze der Schnitttiefe (dünne Strichlinie) */
  lim?: { a: { x: number; y: number }; b: { x: number; y: number } };
}

/** Schnittverlauf nach ISO 128: dünne Strichpunktlinie, breite Enden, Pfeile in Blickrichtung mit Buchstabe */
export function cutMarkSvg(c: CutMark): { lines: string; texts: { x: number; y: number; text: string }[] } {
  const L: string[] = [];
  const dx = c.b.x - c.a.x, dy = c.b.y - c.a.y;
  const len = Math.hypot(dx, dy) || 1;
  const tx = dx / len, ty = dy / len;
  L.push(`<line x1="${n2(c.a.x)}" y1="${n2(c.a.y)}" x2="${n2(c.b.x)}" y2="${n2(c.b.y)}" stroke-width="0.25" stroke-dasharray="${dashArray('dashdot', 0.25)}"/>`);
  if (c.lim) L.push(`<line x1="${n2(c.lim.a.x)}" y1="${n2(c.lim.a.y)}" x2="${n2(c.lim.b.x)}" y2="${n2(c.lim.b.y)}" stroke-width="0.18" stroke-dasharray="${dashArray('dashed', 0.18)}"/>`);
  const texts: { x: number; y: number; text: string }[] = [];
  for (const [p, s] of [[c.a, 1], [c.b, -1]] as const) {
    // breites Endstück
    L.push(`<line x1="${n2(p.x)}" y1="${n2(p.y)}" x2="${n2(p.x + tx * 6 * s)}" y2="${n2(p.y + ty * 6 * s)}" stroke-width="0.7"/>`);
    // Pfeil in Blickrichtung, vom Endpunkt weg
    const bx = p.x + tx * 2 * s, by = p.y + ty * 2 * s;
    const ex = bx + c.dir.x * 7, ey = by + c.dir.y * 7;
    L.push(`<line x1="${n2(bx)}" y1="${n2(by)}" x2="${n2(ex)}" y2="${n2(ey)}" stroke-width="0.35"/>`);
    const hx = ex + c.dir.x * 3, hy = ey + c.dir.y * 3;
    const px = -c.dir.y, py = c.dir.x;
    L.push(`<path d="M${n2(hx)} ${n2(hy)}L${n2(ex + px * 1.2)} ${n2(ey + py * 1.2)}L${n2(ex - px * 1.2)} ${n2(ey - py * 1.2)}Z" fill="#000000" stroke-width="0.1"/>`);
    texts.push({ x: hx + c.dir.x * 3 - tx * 0 , y: hy + c.dir.y * 3 + 1.75, text: c.letter });
  }
  return { lines: L.join(''), texts };
}

/** Beschriftung einer Maschine (relativ zur Mitte der Ansicht). 0.244: uid = verschiebbar, at = automatische Lage (Hinweislinie, wenn verschoben) */
export interface SheetMark { x: number; y: number; text: string; kind: 'tag' | 'pos'; uid?: string; at?: { x: number; y: number }; noLine?: boolean }

/** 0.244 Größe der Beschriftung auf dem Blatt (für Trefferfläche und Hinweislinie) */
export function markBox(m: Pick<SheetMark, 'text' | 'kind'>): { w: number; h: number; r?: number } {
  if (m.kind === 'pos') { const r = Math.max(2.6, m.text.length * 1.05 + 0.9); return { w: 2 * r, h: 2 * r, r }; }
  // 0.262 (Basti): Kurzzeichen mit Zeilenumbruch („Zv4“ / „VS“) – je Zeile 3,6 mm höher
  const lines = m.text.split('\n');
  return { w: Math.max(4, ...lines.map((l) => l.length * 3 * 0.62)) + 1.2, h: 4 + (lines.length - 1) * MARK_LINE };
}
/** 0.262 Zeilenabstand mehrzeiliger Kurzzeichen (Blatt-mm) */
export const MARK_LINE = 3.6;

/** 0.244 Hinweislinie von der automatischen Lage (Maschine) bis an den Rand der verschobenen Beschriftung; null = nicht nötig oder ausgeblendet (0.246 noLine) */
export function markLeader(m: SheetMark): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!m.at || m.noLine) return null;
  return edgeLeader(m.at, m, markBox(m));
}
/** 0.266 Linie von at bis an den Rand eines Kastens (w/h) bzw. Kreises (r) um die Mitte p; null = zu kurz */
export function edgeLeader(at: { x: number; y: number }, p: { x: number; y: number }, b: { w: number; h: number; r?: number }): { x1: number; y1: number; x2: number; y2: number } | null {
  const dx = at.x - p.x, dy = at.y - p.y;
  const len = Math.hypot(dx, dy);
  if (!len) return null;
  // Rand der Beschriftung in Richtung Maschine
  const edge = b.r !== undefined ? b.r : Math.min(dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity) * len;
  if (len < edge + 1.5) return null;
  return { x1: at.x, y1: at.y, x2: p.x + (dx / len) * edge, y2: p.y + (dy / len) * edge };
}
/** 0.266 Bezugslinie eines verschobenen Prozesssymbols (Bildschirm und PDF) */
export function symLeaderSvg(sy: NonNullable<SheetViewDraw['symbols']>[number]): string {
  if (!sy.at || sy.noLine || !sy.box) return '';
  const ld = edgeLeader(sy.at, sy, sy.box);
  if (!ld) return '';
  const c = sy.color ?? '#000000';
  return `<g data-psym-ld="${escXml(sy.uid)}" stroke="${c}"><line x1="${n2(ld.x1)}" y1="${n2(ld.y1)}" x2="${n2(ld.x2)}" y2="${n2(ld.y2)}" stroke-width="0.18"/><circle cx="${n2(ld.x1)}" cy="${n2(ld.y1)}" r="0.5" fill="${c}" stroke="none"/></g>`;
}

/** Eine Ansicht fürs Blatt, fertig umgerechnet */
export interface SheetViewDraw {
  id: string;
  title: string;
  /** 0.136 eigener Maßstab (Beschriftung); fehlt = Blatt */
  scale?: number;
  center: { x: number; y: number };
  size: { w: number; h: number };
  /** sichtbare Linien je Farbe (#000000 = schwarz) */
  paths: { d: string; color: string }[];
  hiddenPaths: { d: string; color: string }[];
  line: { w: number; dash: LineDash };
  hiddenW: number;
  /** 0.133 Legende unter der Beschriftung */
  legend?: { color: string; text: string }[];
  /** 0.134 Schnitt: Schnittkanten (breit) */
  cutPaths?: { d: string; color: string }[];
  cutW?: number;
  /** 0.134 Schnittverläufe, die in dieser Ansicht eingezeichnet werden (relativ zur Mitte) */
  cuts?: CutMark[];
  /** Beschriftung je Maschine, relativ zur Mitte (Blatt-mm) */
  /** 0.262 Bezeichnung unter der Ansicht ausblenden */
  noTitle?: boolean;
  marks: SheetMark[];
  /** 0.227 Maße dieser Ansicht, relativ zur Mitte (Blatt-mm) */
  dims?: DimDraw[];
  /** 0.233 Prozesssymbole: Lage relativ zur Mitte (Blatt-mm) und fertige SVG-Linien (Mitte bei 0/0) */
  symbols?: { uid: string; x: number; y: number; svg: string; at?: { x: number; y: number }; noLine?: boolean; box?: { w: number; h: number }; color?: string }[];
}

/** 0.227 Maß als SVG (Bildschirm mit Trefferfläche) und Linien/Schrift fürs PDF; dx/dy = Lage des Bezugs auf dem Blatt */
function dimParts(d: DimDraw, dx: number, dy: number, sel = true): { screen: string; pdf: string; texts: SheetText[] } {
  const s = dimShape(d);
  // 0.245 mehrere Stücke, wenn ein Quadrat-Zeichen gezeichnet wird
  const texts: SheetText[] = s.parts.map((t) => (t.align === 'center' ? { x: t.x + dx, y: t.y + dy, size: t.size, text: t.text, center: t.w, halo: true }
    : t.align === 'right' ? { x: t.x + dx, y: t.y + dy, size: t.size, text: t.text, right: t.w, halo: true }
    : { x: t.x + dx, y: t.y + dy, size: t.size, text: t.text, halo: true }));
  const hit = sel ? `<rect data-dim-hit="1" x="${n2(s.box.x - 1)}" y="${n2(s.box.y - 1)}" width="${n2(s.box.w + 2)}" height="${n2(s.box.h + 2)}" fill="transparent" stroke="none"/>` : '';
  const pdf = `<g stroke-width="0.18">${s.svg}</g>`;
  return { pdf, texts, screen: `<g data-dim="${escXml(d.id)}" stroke-width="0.18">${hit}${s.svg}</g>` };
}

/** 0.263 eigene Form zum Zeichnen (Blatt-mm) */
export interface ShapeDraw { id: string; d: string; w: number; dash?: LineDash; color?: string }

export function buildSheet(o: {
  format: SheetFormat; scale: number;
  views: SheetViewDraw[];
  texts: FreeText[];
  title: Record<TitleKey, string>;
  appVersion: string;
  /** 0.136 Blattnummer */
  sheet?: { no: number; of: number };
  /** 0.135 Stückliste mit Lage (oben links) */
  bom?: { table: BomTable; at: { x: number; y: number } };
  /** 0.227 Maße frei auf dem Blatt (Blatt-mm) */
  dims?: DimDraw[];
  /** 0.263 eigene Formen, fertig als Pfad in Blatt-mm */
  shapes?: ShapeDraw[];
  /** 0.265 Symbole aus der Bibliothek, Mitte in Blatt-mm */
  stamps?: (PlacedSymbol & { cx: number; cy: number })[];
}): SheetSvg {
  const { format: f, scale } = o;
  const fr = frameRect(f);
  const tb = titleRect(f);
  const L: string[] = [];
  /** Schrift fürs PDF (absolut) */
  const T: SheetText[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, w: number) =>
    L.push(`<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke-width="${w}"/>`);
  const rect = (r: Rect, w: number) => L.push(`<rect x="${n2(r.x)}" y="${n2(r.y)}" width="${n2(r.w)}" height="${n2(r.h)}" fill="none" stroke-width="${w}"/>`);
  const textEl = (x: SheetText, dx = 0, dy = 0) => {
    const anchor = x.center ? ' text-anchor="middle"' : x.right ? ' text-anchor="end"' : '';
    const halo = x.halo ? ' stroke="#ffffff" stroke-width="0.8" paint-order="stroke" stroke-linejoin="round"' : '';
    return `<text x="${n2((x.center ? x.x + x.center / 2 : x.right ? x.x + x.right : x.x) - dx)}" y="${n2(x.y - dy)}" font-size="${n2(x.size)}"${x.bold ? ' font-weight="bold"' : ''}${anchor}${halo}>${escXml(x.text)}</text>`;
  };

  // Blattkante (Beschnitt) dünn, Rahmen breit, Mittenmarken
  rect({ x: 0, y: 0, w: f.w, h: f.h }, 0.18);
  rect(fr, 0.7);
  line(f.w / 2, 0, f.w / 2, fr.y, 0.7); line(f.w / 2, fr.y + fr.h, f.w / 2, f.h, 0.7);
  line(0, f.h / 2, fr.x, f.h / 2, 0.7); line(fr.x + fr.w, f.h / 2, f.w, f.h / 2, 0.7);
  // 0.140 Feldeinteilung nach DIN EN ISO 5457: Felder 50 mm ab Blattmitte, Ziffern oben/unten, Buchstaben links/rechts
  const grid = gridFields(f);
  const gridT: SheetText[] = [];
  for (const x of grid.xTicks) { line(x, fr.y - 5, x, fr.y, 0.35); line(x, fr.y + fr.h, x, fr.y + fr.h + 5, 0.35); }
  for (const y of grid.yTicks) { line(fr.x - 5, y, fr.x, y, 0.35); line(fr.x + fr.w, y, fr.x + fr.w + 5, y, 0.35); }
  for (const c of grid.cols) {
    gridT.push({ x: c.a, y: fr.y - 1.6, size: 3.5, text: c.label, center: c.b - c.a });
    gridT.push({ x: c.a, y: fr.y + fr.h + 5, size: 3.5, text: c.label, center: c.b - c.a });
  }
  for (const r of grid.rows) {
    const ym = (r.a + r.b) / 2 + 1.25;
    gridT.push({ x: fr.x - 5, y: ym, size: 3.5, text: r.label, center: 5 });
    gridT.push({ x: fr.x + fr.w, y: ym, size: 3.5, text: r.label, center: 5 });
  }
  T.push(...gridT);

  // Schriftkopf: 4 Zeilen
  const head: SheetText[] = [];
  rect(tb, 0.7);
  let y = tb.y;
  const cell = (x: number, w: number, h: number, label: string, value: string, size = 3.5, bold = false) => {
    head.push({ x: x + 1.5, y: y + 3, size: 2.2, text: label });
    if (value) head.push({ x: x + 1.5, y: y + h - 2.2, size: fitSize(value, size, w - 3), text: value, bold });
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
  cols(12, [[100, 'Kunde', t.customer], [80, 'Standort', t.site]]);
  cols(14, [[180, 'Anlage', t.plant, 5, true]]);
  cols(10, [[45, 'Geschwindigkeit', t.speed, 3], [45, 'Min Holz', t.woodMin, 3], [45, 'Max Holz', t.woodMax, 3], [45, 'TSM', t.tsm, 3]]);
  cols(12, [[50, 'Layoutnummer', t.layout], [25, 'Version', t.version], [35, 'Datum', t.date], [35, 'Maßstab', scaleText(scale)], [35, 'Format', f.id]]);
  cols(10, [[75, 'Gezeichnet', t.drawnBy], [70, 'Erstellt mit', `Konfigurator ${o.appVersion}`, 3], [35, 'Blatt', `${o.sheet?.no ?? 1} / ${o.sheet?.of ?? 1}`]]);
  T.push(...head);

  // Ansichten: Gruppe je Ansicht (verschiebbar), Inhalt relativ zur Mitte
  const groups: string[] = [];
  const groupsPdf: string[] = [];
  for (const v of o.views) {
    const { x: cx, y: cy } = v.center;
    const own: SheetText[] = [];
    const g: string[] = [];
    const col = (c: string) => (c.toLowerCase() === '#000000' ? '' : ` stroke="${escXml(c)}"`);
    for (const h of v.hiddenPaths) if (h.d) g.push(`<path d="${h.d}"${col(h.color)} stroke-width="${v.hiddenW}" stroke-dasharray="${dashArray('dashed', v.hiddenW)}"/>`);
    const da = dashArray(v.line.dash, v.line.w);
    for (const p of v.paths) if (p.d) g.push(`<path d="${p.d}"${col(p.color)} stroke-width="${v.line.w}"${da ? ` stroke-dasharray="${da}"` : ''}/>`);
    for (const p of v.cutPaths ?? []) if (p.d) g.push(`<path d="${p.d}"${col(p.color)} stroke-width="${v.cutW ?? 0.7}"/>`);
    const cutHits: string[] = [];
    const cutLines: string[] = [];
    for (const c of v.cuts ?? []) {
      const m = cutMarkSvg(c);
      cutLines.push(m.lines);
      for (const t of m.texts) own.push({ x: cx + t.x - 5, y: cy + t.y, size: 5, text: t.text, center: 10, bold: true });
      // Bildschirm: Schnittmarke als Gruppe mit breiter unsichtbarer Trefferlinie (zum Verschieben)
      cutHits.push(`<g data-cut="${escXml(c.id)}">${m.lines}<line x1="${n2(c.a.x)}" y1="${n2(c.a.y)}" x2="${n2(c.b.x)}" y2="${n2(c.b.y)}" stroke="#000000" stroke-opacity="0" stroke-width="4"/></g>`);
    }
    // 0.244 Beschriftung je Maschine: auf dem Bildschirm eigene Gruppe (ziehbar), verschoben mit dünner Hinweislinie
    const markScreen: string[] = [], markPdf: string[] = [], markT: SheetText[] = [];
    for (const m of v.marks) {
      const parts: string[] = [];
      const ld = markLeader(m);
      if (ld) parts.push(`<line x1="${n2(ld.x1)}" y1="${n2(ld.y1)}" x2="${n2(ld.x2)}" y2="${n2(ld.y2)}" stroke-width="0.18"/><circle cx="${n2(ld.x1)}" cy="${n2(ld.y1)}" r="0.5" fill="#000000" stroke="none"/>`);
      const b = markBox(m);
      const ls = m.kind === 'pos' ? [m.text] : m.text.split('\n');
      const ts: SheetText[] = ls.map((line, li) => (m.kind === 'pos'
        ? { x: cx + m.x - 10, y: cy + m.y + 1.05, size: 3, text: line, center: 20 }
        : { x: cx + m.x - 15, y: cy + m.y + 1.05 + (li - (ls.length - 1) / 2) * MARK_LINE, size: 3, text: line, center: 30, bold: true, halo: true }));
      if (b.r !== undefined) parts.push(`<circle cx="${n2(m.x)}" cy="${n2(m.y)}" r="${n2(b.r)}" fill="#ffffff" stroke-width="0.25"/>`);
      markPdf.push(parts.join(''));
      markT.push(...ts);
      const hit = m.uid ? `<rect data-mark-hit="1" x="${n2(m.x - b.w / 2)}" y="${n2(m.y - b.h / 2)}" width="${n2(b.w)}" height="${n2(b.h)}" fill="transparent" stroke="none"/>` : '';
      markScreen.push(`<g${m.uid ? ` data-mark="${escXml(m.uid)}"` : ''}>${parts.join('')}${hit}<g fill="#000000" stroke="none">${ts.map((t) => textEl(t, cx, cy)).join('')}</g></g>`);
    }
    // 0.233 Prozesssymbole (eigene Farbe, auch im PDF)
    // 0.266 (Basti): verschobene Symbole mit Bezugslinie zur Maschine (wie Kurzzeichen)
    for (const sy of v.symbols ?? []) g.push(symLeaderSvg(sy));
    for (const sy of v.symbols ?? []) g.push(`<g data-psym="${escXml(sy.uid)}" transform="translate(${n2(sy.x)} ${n2(sy.y)})">${sy.svg}</g>`);
    // Beschriftung unter der Ansicht; mit Schnittverlauf etwas tiefer (Pfeile ragen heraus)
    const ly = cy + v.size.h / 2 + (v.cuts?.length ? 16 : 8);
    if (!v.noTitle) own.push({ x: cx - 60, y: ly, size: 3.5, text: `${v.title}  ${scaleText(v.scale ?? scale)}`, center: 120 });
    // Legende: Linienstück in der Farbe + Text, mittig unter der Beschriftung, bei Bedarf mehrzeilig
    if (v.legend?.length) {
      const items = v.legend.map((e) => ({ ...e, w: 7 + e.text.length * 2.5 * 0.55 + 5 }));
      const maxW = Math.max(120, v.size.w);
      const rows: (typeof items)[] = [[]];
      let rw = 0;
      for (const it of items) {
        if (rw + it.w > maxW && rows[rows.length - 1].length) { rows.push([]); rw = 0; }
        rows[rows.length - 1].push(it); rw += it.w;
      }
      rows.forEach((row, ri) => {
        const total = row.reduce((a, b) => a + b.w, 0);
        let x = -total / 2;
        const yy = ly - cy + 6 + ri * 5;
        for (const it of row) {
          g.push(`<line x1="${n2(x)}" y1="${n2(yy - 0.9)}" x2="${n2(x + 5)}" y2="${n2(yy - 0.9)}" stroke="${escXml(it.color)}" stroke-width="1"/>`);
          own.push({ x: cx + x + 6.5, y: cy + yy, size: 2.5, text: it.text });
          x += it.w;
        }
      });
    }
    // 0.227 Maße der Ansicht (Linien in der Gruppe, Schrift mit weißem Rand)
    const dimScreen: string[] = [], dimPdf: string[] = [], dimT: SheetText[] = [];
    for (const d of v.dims ?? []) {
      const q = dimParts(d, cx, cy);
      dimScreen.push(q.screen.replace(/<\/g>$/, `<g fill="#000000" stroke="none">${q.texts.map((x) => textEl(x, cx, cy)).join('')}</g></g>`));
      dimPdf.push(q.pdf);
      dimT.push(...q.texts);
    }
    T.push(...own, ...markT, ...dimT);
    const hit = `<rect data-view-hit="1" x="${n2(-v.size.w / 2)}" y="${n2(-v.size.h / 2)}" width="${n2(v.size.w)}" height="${n2(v.size.h)}" fill="transparent" stroke="none"/>`;
    const open = `<g data-view="${escXml(v.id)}" transform="translate(${n2(cx)} ${n2(cy)})">`;
    groupsPdf.push(`${open}${g.join('')}${markPdf.join('')}${cutLines.join('')}${dimPdf.join('')}</g>`);
    groups.push(`${open}${hit}${g.join('')}${cutHits.join('')}<g fill="#000000" stroke="none">${own.map((x) => textEl(x, cx, cy)).join('')}</g>${markScreen.join('')}${dimScreen.join('')}</g>`);
  }

  // 0.135 Stückliste: Überschrift, Kopfzeile fett, Zeilen; Gruppe verschiebbar (relativ zur oberen linken Ecke)
  let bomG = '', bomPdf = '';
  if (o.bom && o.bom.table.cols.length) {
    const { table: b, at } = o.bom;
    const g: string[] = [];
    const own: SheetText[] = [];
    const ln = (x1: number, y1: number, x2: number, y2: number, w: number) =>
      g.push(`<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke-width="${w}"/>`);
    g.push(`<rect x="0" y="0" width="${n2(b.w)}" height="${n2(b.h)}" fill="none" stroke-width="0.5"/>`);
    ln(0, b.headH, b.w, b.headH, 0.35);
    b.lines.forEach((_, i) => { if (i) ln(0, b.headH + i * b.rowH, b.w, b.headH + i * b.rowH, 0.18); });
    const pad = b.size * 0.6;
    let x = 0;
    b.cols.forEach((c, ci) => {
      if (ci) ln(x, 0, x, b.h, 0.25);
      const put = (text: string, yTop: number, h: number, bold: boolean) => {
        if (!text) return;
        const base = yTop + h / 2 + b.size * 0.36;
        own.push(c.right ? { x: x + pad, y: base, size: b.size, text, bold, right: c.w - 2 * pad }
          : { x: x + pad, y: base, size: b.size, text, bold });
      };
      put(c.label, 0, b.headH, true);
      b.lines.forEach((l, i) => put(l.cells[ci], b.headH + i * b.rowH, b.rowH, false));
      x += c.w;
    });
    own.push({ x: 0, y: -1.8, size: b.size * 1.4, text: 'Stückliste', bold: true });
    T.push(...own.map((t) => ({ ...t, x: t.x + at.x, y: t.y + at.y })));
    const open = `<g data-bom="1" transform="translate(${n2(at.x)} ${n2(at.y)})">`;
    const hit = `<rect data-bom-hit="1" x="0" y="${n2(-b.size * 1.4 - 2.5)}" width="${n2(b.w)}" height="${n2(b.h + b.size * 1.4 + 2.5)}" fill="transparent" stroke="none"/>`;
    bomPdf = `${open}${g.join('')}</g>`;
    // 0.136 Bildschirm: unsichtbare Griffe am rechten Rand jeder Spalte zum Ziehen der Breite
    let gx = 0;
    const grips = b.cols.map((c) => { gx += c.w; return `<line data-bom-col="${escXml(c.key)}" x1="${n2(gx)}" y1="0" x2="${n2(gx)}" y2="${n2(b.h)}" stroke="#000000" stroke-opacity="0" stroke-width="2.4"/>`; }).join('');
    bomG = `${open}${hit}${g.join('')}<g fill="#000000" stroke="none">${own.map((t) => textEl(t)).join('')}</g>${grips}</g>`;
  }

  // Freitexte (mehrzeilig)
  const free: string[] = [];
  for (const ft of o.texts) {
    const lines = ft.text.split('\n');
    const items = lines.map((l, i) => ({ x: ft.x, y: ft.y + i * ft.size * 1.4, size: ft.size, text: l, bold: ft.bold }));
    T.push(...items.filter((x) => x.text));
    const wMax = Math.max(4, ...lines.map((l) => l.length * ft.size * 0.55));
    const hit = `<rect data-text-hit="1" x="${n2(ft.x - 1)}" y="${n2(ft.y - ft.size)}" width="${n2(wMax + 2)}" height="${n2(lines.length * ft.size * 1.4 + 0.5)}" fill="transparent" stroke="none"/>`;
    free.push(`<g data-text="${escXml(ft.id)}">${hit}${items.map((x) => textEl(x)).join('')}</g>`);
  }

  // 0.227 freie Maße (Blatt-mm)
  const freeDims: string[] = [], freeDimsPdf: string[] = [];
  for (const d of o.dims ?? []) {
    const q = dimParts(d, 0, 0);
    freeDims.push(q.screen.replace(/<\/g>$/, `<g fill="#000000" stroke="none">${q.texts.map((x) => textEl(x)).join('')}</g></g>`));
    freeDimsPdf.push(q.pdf);
    T.push(...q.texts);
  }

  // 0.263 eigene Formen: Bildschirm mit breiter unsichtbarer Trefferlinie, PDF nur die Linie
  const shp: string[] = [], shpPdf: string[] = [];
  for (const sh of o.shapes ?? []) {
    const da = dashArray(sh.dash ?? 'solid', sh.w);
    const line = `<path d="${sh.d}" stroke-width="${sh.w}"${sh.color && sh.color !== '#000000' ? ` stroke="${escXml(sh.color)}"` : ''}${da ? ` stroke-dasharray="${da}"` : ''}/>`;
    shpPdf.push(line);
    shp.push(`<g data-shape="${escXml(sh.id)}">${line}<path class="drw-shape-hit" d="${sh.d}" stroke="#000000" stroke-opacity="0" stroke-width="9" vector-effect="non-scaling-stroke"/></g>`);
  }

  // 0.265 Symbole: Bildschirm mit Trefferfläche, PDF nur der Inhalt
  const stp: string[] = [], stpPdf: string[] = [];
  for (const st of o.stamps ?? []) {
    const tr = symbolTransform(st.cx, st.cy, st.rot, st.flip);
    const inner = symbolInner(st);
    stpPdf.push(`<g transform="${tr}">${inner}</g>`);
    const h = symHeight(st);
    stp.push(`<g data-stamp="${escXml(st.id)}" transform="${tr}"><rect data-stamp-hit="1" x="${n2(-st.w / 2)}" y="${n2(-h / 2)}" width="${n2(st.w)}" height="${n2(h)}" fill="transparent" stroke="none"/>${inner}</g>`);
  }

  const svgHead = `<svg xmlns="http://www.w3.org/2000/svg" width="${f.w}mm" height="${f.h}mm" viewBox="0 0 ${f.w} ${f.h}">`;
  const paper = `<rect x="0" y="0" width="${f.w}" height="${f.h}" fill="#ffffff" stroke="none"/>`;
  const strokeG = (inner: string) => `<g fill="none" stroke="#000000" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  return {
    svg: `${svgHead}${paper}${strokeG(L.join(''))}<g fill="#000000" font-family="Helvetica, Arial, sans-serif">${[...gridT, ...head].map((x) => textEl(x)).join('')}</g>`
      + `<g font-family="Helvetica, Arial, sans-serif">${strokeG(groups.join('') + bomG + freeDims.join(''))}</g>`
      + strokeG(shp.join(''))
      + `<g>${stp.join('')}</g>`
      + `<g fill="#000000" font-family="Helvetica, Arial, sans-serif">${free.join('')}</g></svg>`,
    lines: `${svgHead}${paper}${strokeG(L.join('') + groupsPdf.join('') + bomPdf + freeDimsPdf.join('') + shpPdf.join(''))}${stpPdf.join('')}</svg>`,
    texts: T,
  };
}
