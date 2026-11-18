/**
 * 0.227 Bemaßung in der Zeichnung (nach DIN EN ISO 129-1, Maßzahl immer waagrecht lesbar – „unidirektional“).
 * Ein Maß hängt an einer Ansicht: seine zwei Punkte sind Welt-mm in der Lage der Ansicht (wie die Linien nach dem
 * Drehen), damit es beim Verschieben, Zuschneiden und Ändern des Maßstabs an der richtigen Stelle bleibt.
 * Ohne Ansicht (frei auf dem Blatt) sind die Punkte Blatt-mm und es gilt der Maßstab des Blatts.
 */
export type DimKind = 'h' | 'v' | 'a';
export const DIM_KINDS: { kind: DimKind; label: string; title: string }[] = [
  { kind: 'h', label: '↔ waagrecht', title: 'Abstand in Blatt-Richtung links–rechts' },
  { kind: 'v', label: '↕ senkrecht', title: 'Abstand in Blatt-Richtung oben–unten' },
  { kind: 'a', label: '⤢ schräg', title: 'Direkter Abstand der beiden Punkte' },
];
export const DIM_SIZES = [2.5, 3.5, 5, 7];

export interface P2 { x: number; y: number }
export interface SheetDim {
  id: string;
  /** Ansicht, an der das Maß hängt (fehlt = frei auf dem Blatt) */
  view?: string;
  kind: DimKind;
  /** Punkte: Welt-mm der Ansicht (y nach oben) bzw. Blatt-mm (y nach unten), siehe oben */
  a: P2; b: P2;
  /** Abstand der Maßlinie von Punkt a (Blatt-mm, senkrecht zur Messrichtung, Vorzeichen = Seite) */
  off: number;
  /** eigener Text statt der Maßzahl; „<>“ steht für die Maßzahl (z. B. „ca. <>“) */
  text?: string;
  /** Schrifthöhe (mm), fehlt = 3,5 */
  size?: number;
  /** 0.245 Einheit, Nachkommastellen, Vor-/Nachzeichen dieses Maßes (fehlende Werte = Standard der Zeichnung) */
  fmt?: DimFmt;
}

/** 0.245 Einheit der Maßzahl */
export type DimUnit = 'mm' | 'cm' | 'm';
export const DIM_UNITS: { unit: DimUnit; f: number; auto: number }[] = [
  { unit: 'mm', f: 1, auto: 1 }, { unit: 'cm', f: 10, auto: 2 }, { unit: 'm', f: 1000, auto: 3 },
];
/** 0.245 Nachkommastellen (-1 = automatisch: so viele wie nötig) */
export const DIM_DECS = [-1, 0, 1, 2, 3];
/** 0.245 übliche Vorzeichen nach DIN EN ISO 129-1 bzw. 1101 */
export const DIM_PREFIXES: { v: string; title: string }[] = [
  { v: 'Ø', title: 'Durchmesser' }, { v: 'R', title: 'Radius' }, { v: '□', title: 'Quadrat (Vierkant)' },
  { v: 'M', title: 'Gewinde (metrisch)' }, { v: 'SØ', title: 'Kugeldurchmesser' }, { v: 'SR', title: 'Kugelradius' },
  { v: 't=', title: 'Dicke' }, { v: '≈', title: 'ungefähr' },
];
export const DIM_SUFFIXES: { v: string; title: string }[] = [
  { v: ' ±', title: 'Toleranz ± (Wert dahinter eintippen)' }, { v: '°', title: 'Grad' }, { v: ' max.', title: 'höchstens' },
  { v: ' min.', title: 'mindestens' }, { v: ' ×45°', title: 'Fase' }, { v: ' tief', title: 'Tiefe' },
];
/**
 * 0.245 Darstellung der Maßzahl. Zentral (DrawingDoc.dimFmt) als Standard für alle Maße,
 * je Maß (SheetDim.fmt) überschreibbar; fehlende Werte = Standard.
 */
export interface DimFmt {
  unit?: DimUnit;
  /** Nachkommastellen; -1/fehlt = automatisch */
  dec?: number;
  /** Einheit hinter der Zahl schreiben („1200 mm“) */
  showUnit?: boolean;
  /** Vorzeichen (z. B. Ø, R, □, M) */
  pre?: string;
  /** Nachzeichen (z. B. ±0,5, °, H7) */
  suf?: string;
  /** Hilfsmaß: in Klammern */
  paren?: boolean;
}
/** Standard + eigene Werte eines Maßes zusammenführen */
export function mergeDimFmt(base?: DimFmt, own?: DimFmt): DimFmt {
  const out: DimFmt = { ...(base ?? {}) };
  for (const [k, v] of Object.entries(own ?? {})) if (v !== undefined && v !== null) (out as Record<string, unknown>)[k] = v;
  return out;
}
/** gespeicherte Einstellung säubern (nur bekannte Felder, leere weg) */
export function cleanDimFmt(raw: unknown): DimFmt | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: DimFmt = {};
  if (DIM_UNITS.some((u) => u.unit === r.unit)) out.unit = r.unit as DimUnit;
  if (typeof r.dec === 'number' && DIM_DECS.includes(r.dec)) out.dec = r.dec;
  if (typeof r.showUnit === 'boolean') out.showUnit = r.showUnit;
  if (typeof r.pre === 'string' && r.pre) out.pre = r.pre.slice(0, 20);
  if (typeof r.suf === 'string' && r.suf) out.suf = r.suf.slice(0, 30);
  if (typeof r.paren === 'boolean') out.paren = r.paren;
  return Object.keys(out).length ? out : undefined;
}

/** Maß fertig fürs Blatt: Punkte in Blatt-mm (relativ zur Mitte der Ansicht bzw. absolut) */
export interface DimDraw { id: string; kind: DimKind; a: P2; b: P2; off: number; value: number; text?: string; size?: number; fmt?: DimFmt }

/** Messrichtung auf dem Blatt (Einheitsvektor) */
export function dimDir(kind: DimKind, a: P2, b: P2): P2 {
  if (kind === 'h') return { x: 1, y: 0 };
  if (kind === 'v') return { x: 0, y: 1 };
  const dx = b.x - a.x, dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  if (l < 1e-9) return { x: 1, y: 0 };
  // immer von links nach rechts bzw. von oben nach unten lesen
  const s = dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0) ? -1 : 1;
  return { x: (dx / l) * s, y: (dy / l) * s };
}
/** Normale (Seite, auf der die Maßlinie bei off > 0 liegt): bei waagrecht nach oben, bei senkrecht nach rechts */
export function dimNormal(d: P2): P2 { return { x: d.y, y: -d.x }; }

/** Länge in Blatt-mm zwischen a und b in Messrichtung */
export function dimSheetLen(kind: DimKind, a: P2, b: P2): number {
  const d = dimDir(kind, a, b);
  return Math.abs((b.x - a.x) * d.x + (b.y - a.y) * d.y);
}

/** Abstand der Maßlinie (off) so, dass sie durch den Punkt p geht */
export function dimOffAt(kind: DimKind, a: P2, b: P2, p: P2): number {
  const n = dimNormal(dimDir(kind, a, b));
  return (p.x - a.x) * n.x + (p.y - a.y) * n.y;
}

/** waagrecht oder senkrecht – je nachdem, wohin man die Maßlinie zieht (wie „Smart-Maß“ im CAD) */
export function autoKind(a: P2, b: P2, p: P2): 'h' | 'v' {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  const outX = p.x < minX ? minX - p.x : p.x > maxX ? p.x - maxX : 0;
  const outY = p.y < minY ? minY - p.y : p.y > maxY ? p.y - maxY : 0;
  if (outY > outX) return 'h';
  if (outX > outY) return 'v';
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'h' : 'v';
}

/**
 * Maßzahl ohne Tausenderpunkt wie in Zeichnungen üblich. v in mm.
 * Automatisch: mm ganze Zahl (ab 0,1 mm Rest eine Nachkommastelle), cm bis 2, m bis 3 Stellen, Nullen hinten weg.
 * 0.245: Einheit und feste Nachkommastellen über f.
 */
export function dimValueText(v: number, f?: Pick<DimFmt, 'unit' | 'dec'>): string {
  const u = DIM_UNITS.find((x) => x.unit === f?.unit) ?? DIM_UNITS[0];
  const x = v / u.f;
  const dec = f?.dec !== undefined && f.dec >= 0 ? f.dec : undefined;
  if (dec !== undefined) return x.toFixed(dec).replace('.', ',');
  const p = 10 ** u.auto;
  const r = Math.round(x * p) / p;
  if (Math.abs(r - Math.round(r)) < 1e-9) return String(Math.round(r));
  return r.toFixed(u.auto).replace(/0+$/, '').replace('.', ',');
}
/** 0.245 Maßzahl mit Vor-/Nachzeichen, Einheit und Klammern (ohne eigenen Text) */
export function dimNumText(value: number, f: DimFmt = {}): string {
  const u = f.unit ?? 'mm';
  const core = `${f.pre ?? ''}${dimValueText(value, f)}${f.showUnit ? ` ${u}` : ''}${f.suf ?? ''}`;
  return f.paren ? `(${core})` : core;
}
export function dimLabel(d: Pick<DimDraw, 'value' | 'text' | 'fmt'>): string {
  const num = dimNumText(d.value, d.fmt);
  const t = d.text?.trim();
  return t ? t.replace(/<>/g, num) : num;
}

/** 0.245 ungefähre Schriftbreite (Helvetica/Roboto, em) – fürs Platzieren des gezeichneten Quadrat-Zeichens */
const CW: Record<string, number> = { ' ': 0.25, ',': 0.25, '.': 0.25, '(': 0.33, ')': 0.33, Ø: 0.72, '±': 0.56, '°': 0.4, M: 0.83, R: 0.62, S: 0.6, '=': 0.56, '≈': 0.56, '×': 0.56, i: 0.24, l: 0.24, t: 0.3, f: 0.3, j: 0.24, r: 0.35, m: 0.84, w: 0.74 };
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const c of s) w += CW[c] ?? (/[0-9]/.test(c) ? 0.56 : /[A-ZÄÖÜ]/.test(c) ? 0.66 : /[a-zäöüß]/.test(c) ? 0.52 : 0.6);
  return w * size;
}
/** Quadrat-Zeichen: wird gezeichnet (Linien), weil die PDF-Schrift „□“ nicht kennt */
export const SQUARE = '□';

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
const ARROW = 2.5;
const ARROW_W = 0.75;
const GAP = 1;
const OVER = 2;

export interface DimText { x: number; y: number; size: number; text: string; w: number; align: 'center' | 'right' | 'left' }
export interface DimShape {
  /** SVG (Linien und Pfeile, ohne Schrift) */
  svg: string;
  /** Schrift: Grundlinie, x = linker Rand eines Felds der Breite w (mittig) bzw. rechtsbündig */
  text: DimText;
  /** 0.245 Schrift in Stücken (zwischen gezeichneten Quadrat-Zeichen); ohne □ = [text] */
  parts: DimText[];
  /** Umriss zum Markieren (Blatt-mm) */
  box: { x: number; y: number; w: number; h: number };
  /** Fußpunkte der Maßlinie */
  p1: P2; p2: P2;
}

/** Maßlinie, Maßhilfslinien, Pfeile und Lage der Maßzahl */
export function dimShape(d: DimDraw): DimShape {
  const size = d.size ?? 3.5;
  const dir = dimDir(d.kind, d.a, d.b);
  const n = dimNormal(dir);
  const da = 0, db = (d.b.x - d.a.x) * n.x + (d.b.y - d.a.y) * n.y;
  const p1 = { x: d.a.x + n.x * (d.off - da), y: d.a.y + n.y * (d.off - da) };
  const p2 = { x: d.b.x + n.x * (d.off - db), y: d.b.y + n.y * (d.off - db) };
  const L: string[] = [];
  const ln = (x1: number, y1: number, x2: number, y2: number) => L.push(`<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}"/>`);
  // Maßhilfslinien: kleiner Abstand zum Körper, 2 mm über die Maßlinie hinaus
  for (const [p, f, dd] of [[d.a, p1, d.off - da], [d.b, p2, d.off - db]] as const) {
    const len = Math.abs(dd);
    if (len < GAP + 0.3) continue;
    const s = Math.sign(dd);
    ln(p.x + n.x * s * GAP, p.y + n.y * s * GAP, f.x + n.x * s * OVER, f.y + n.y * s * OVER);
  }
  const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const u = len > 1e-9 ? { x: (p2.x - p1.x) / len, y: (p2.y - p1.y) / len } : dir;
  // zu kurz für Pfeile innen: Pfeile außen, Maßlinie verlängert
  const outside = len < ARROW * 2.6;
  const ext = outside ? ARROW * 2.2 : 0;
  ln(p1.x - u.x * ext, p1.y - u.y * ext, p2.x + u.x * ext, p2.y + u.y * ext);
  const arrow = (tip: P2, s: number) => {
    const bx = tip.x + u.x * ARROW * s, by = tip.y + u.y * ARROW * s;
    L.push(`<path d="M${n2(tip.x)} ${n2(tip.y)}L${n2(bx - u.y * ARROW_W)} ${n2(by + u.x * ARROW_W)}L${n2(bx + u.y * ARROW_W)} ${n2(by - u.x * ARROW_W)}Z" fill="#000000" stroke="none"/>`);
  };
  arrow(p1, outside ? -1 : 1);
  arrow(p2, outside ? 1 : -1);

  // Maßzahl waagrecht: bei waagrechter Maßlinie mittig darüber, sonst links neben der Mitte (bzw. auf der Seite der Normalen)
  const label = dimLabel(d);
  const w = Math.max(size, label.length * size * 0.6);
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  let text: DimShape['text'];
  // Seite, die vom Körper weg zeigt
  const sg = d.off >= 0 ? 1 : -1;
  const away = { x: n.x * sg, y: n.y * sg };
  if (Math.abs(u.y) < 0.2) {
    const up = away.y <= 0;
    text = { x: mid.x - w / 2, y: up ? mid.y - 1 : mid.y + size + 0.6, size, text: label, w, align: 'center' };
  } else if (away.x >= 0) {
    text = { x: mid.x + 1.2, y: mid.y + size * 0.36, size, text: label, w, align: 'left' };
  } else {
    text = { x: mid.x - 1.2 - w, y: mid.y + size * 0.36, size, text: label, w, align: 'right' };
  }
  // 0.245 Quadrat-Zeichen als Linien, Schrift links davon/danach als einzelne Stücke
  let parts: DimText[] = [text];
  if (label.includes(SQUARE)) {
    const segs = label.split(SQUARE);
    const sq = size * 0.72, gap = size * 0.12;
    const total = segs.reduce((a, t) => a + textWidth(t, size), 0) + (segs.length - 1) * (sq + gap * 2);
    let x = text.align === 'center' ? text.x + w / 2 - total / 2 : text.align === 'right' ? text.x + w - total : text.x;
    parts = [];
    segs.forEach((t, i) => {
      if (t) parts.push({ x, y: text.y, size, text: t, w: textWidth(t, size), align: 'left' });
      x += textWidth(t, size);
      if (i < segs.length - 1) {
        L.push(`<rect x="${n2(x + gap)}" y="${n2(text.y - sq)}" width="${n2(sq)}" height="${n2(sq)}" fill="none" stroke-width="${n2(size / 14)}"/>`);
        x += sq + gap * 2;
      }
    });
  }
  const xs = [p1.x, p2.x, d.a.x, d.b.x, text.x, text.x + w], ys = [p1.y, p2.y, d.a.y, d.b.y, text.y - size, text.y + 0.5];
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  return { svg: L.join(''), text, parts, box, p1, p2 };
}
