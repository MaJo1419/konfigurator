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
}

/** Maß fertig fürs Blatt: Punkte in Blatt-mm (relativ zur Mitte der Ansicht bzw. absolut) */
export interface DimDraw { id: string; kind: DimKind; a: P2; b: P2; off: number; value: number; text?: string; size?: number }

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

/** Maßzahl: ganze mm (ab 0,1 mm Rest eine Nachkommastelle), ohne Tausenderpunkt wie in Zeichnungen üblich */
export function dimValueText(v: number): string {
  const r = Math.round(v * 10) / 10;
  return Math.abs(r - Math.round(r)) < 1e-6 ? String(Math.round(r)) : r.toFixed(1).replace('.', ',');
}
export function dimLabel(d: Pick<DimDraw, 'value' | 'text'>): string {
  const num = dimValueText(d.value);
  const t = d.text?.trim();
  return t ? t.replace(/<>/g, num) : num;
}

const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
const ARROW = 2.5;
const ARROW_W = 0.75;
const GAP = 1;
const OVER = 2;

export interface DimShape {
  /** SVG (Linien und Pfeile, ohne Schrift) */
  svg: string;
  /** Schrift: Grundlinie, x = linker Rand eines Felds der Breite w (mittig) bzw. rechtsbündig */
  text: { x: number; y: number; size: number; text: string; w: number; align: 'center' | 'right' | 'left' };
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
  const xs = [p1.x, p2.x, d.a.x, d.b.x, text.x, text.x + w], ys = [p1.y, p2.y, d.a.y, d.b.y, text.y - size, text.y + 0.5];
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  return { svg: L.join(''), text, box, p1, p2 };
}
