/**
 * Punktwolken (3D-Scans von Hallen/Bestandsanlagen) als Referenz in einer Anlage – reine Rechenteile ohne three.js.
 *
 * Eine Scan-Datei (E57, LAS, PLY, XYZ/PTS) hat oft hunderte Millionen Punkte. Beim Einfügen wird sie auf dem
 * eigenen Rechner Stück für Stück gelesen und ausgedünnt (höchstens ein Punkt je Würfel mit `spacing` mm Kante).
 * Gespeichert wird nur das Ergebnis (gzip, wie die 3D-Modelle, siehe data/cloud-storage.ts).
 *
 * Koordinaten der gespeicherten Punkte: mm, bezogen auf `base` (erster Punkt der Datei, in Datei-Einheiten),
 * damit auch Scans mit großen Landeskoordinaten genau bleiben.
 * Lage in der Anlage: Welt = Drehung(rot) · (Maßstab · lokal) + (x, y, z).
 */
import { UNIT_MM, type BackdropUnit } from './backdrop';

export type CloudUnit = BackdropUnit;
/** rgb = Farben aus dem Scan, height = nach Höhe eingefärbt, mono = eine Farbe */
export type CloudColorMode = 'rgb' | 'height' | 'mono';

/** Schnitt-Box: nur Punkte innerhalb zeigen (Welt-mm, achsparallel) */
export interface CloudClip {
  on: boolean;
  min: [number, number, number];
  max: [number, number, number];
}

export interface PointCloud {
  id: string;
  /** Dateiname, umbenennbar */
  name: string;
  /** gespeicherte Punkte (backdropFiles) */
  fileId: string;
  visible: boolean;
  /** gläsern (durchscheinend) */
  glass?: boolean;
  colorMode: CloudColorMode;
  /** Farbe für „eine Farbe“ */
  color: string;
  /** hat der Scan eigene Farben (oder Intensität als Grau)? */
  hasColor: boolean;
  /** Punktgröße in Pixeln */
  size: number;
  /** Lage: Verschiebung in mm, Drehung um Z in Grad (um den Bezugspunkt der Wolke) */
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Einheit, in der die Datei gelesen wurde, und die jetzt gewählte (Korrektur ohne neues Einlesen) */
  unitRead: CloudUnit;
  unit: CloudUnit;
  /** Bezugspunkt in Datei-Einheiten (erster Punkt) */
  base: [number, number, number];
  /** Ausdehnung der gespeicherten Punkte (lokal, mm) */
  min: [number, number, number];
  max: [number, number, number];
  /** Höhe des erkannten Bodens (lokal, mm); fehlt = keiner erkannt */
  floor?: number;
  /** gespeicherte Punkte */
  count: number;
  /** Punkte in der Datei */
  srcCount: number;
  /** Abstand beim Ausdünnen (mm) */
  spacing: number;
  /** gespeicherte Größe (komprimiert, Bytes) */
  bytes: number;
  clip?: CloudClip;
  /** Stufe 2: Schnitt durch die Wolke in die Zeichnung (Grundriss in `cutZ`, Schnitt-Ansichten in ihrer Ebene) */
  toDrawing?: boolean;
  /** Höhe des Grundriss-Schnitts (Welt-Z, mm); fehlt = 1 m */
  cutZ?: number;
  /** Linienfarbe in der Zeichnung; fehlt = Blau */
  drawColor?: string;
  /** Stufe 2: Kollisionswarnung Maschine ↔ Scanpunkte; fehlt = an */
  collide?: boolean;
  createdAt: number;
}

export const MAX_CLOUDS = 5;
/** Ausdünnen: Würfelkante am Anfang (mm) */
export const CLOUD_SPACING = 20;
/** höchstens so viele Punkte werden gespeichert/gezeigt */
export const CLOUD_MAX_POINTS = 3_500_000;
/** Dateien, die eingelesen werden können */
export const CLOUD_ACCEPT = '.e57,.las,.ply,.xyz,.pts,.txt,.csv';
export const CLOUD_FORMATS_TEXT = 'E57, LAS, PLY, XYZ/PTS/TXT';
/** Grundriss-Schnitt: Standardhöhe (mm über Z = 0) */
export const CLOUD_CUT_Z = 1000;
/** Linienfarbe des Schnitts in der Zeichnung */
export const CLOUD_DRAW_COLOR = '#0284c7';

/** Maßstab durch Wechsel der Einheit (gespeichert ist in mm nach `unitRead`) */
export const cloudScale = (c: Pick<PointCloud, 'unit' | 'unitRead'>) => (UNIT_MM[c.unit] ?? 1) / (UNIT_MM[c.unitRead] ?? 1);

/** Lokal (mm) → Welt (mm) */
export function cloudToWorld(c: Pick<PointCloud, 'unit' | 'unitRead' | 'rot' | 'x' | 'y' | 'z'>, lx: number, ly: number, lz: number): [number, number, number] {
  const s = cloudScale(c), r = (c.rot * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  return [co * s * lx - si * s * ly + c.x, si * s * lx + co * s * ly + c.y, s * lz + c.z];
}

/** Welt (mm) → lokal (mm) */
export function worldToCloud(c: Pick<PointCloud, 'unit' | 'unitRead' | 'rot' | 'x' | 'y' | 'z'>, wx: number, wy: number, wz: number): [number, number, number] {
  const s = cloudScale(c), r = (c.rot * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  const dx = wx - c.x, dy = wy - c.y;
  return [(co * dx + si * dy) / s, (-si * dx + co * dy) / s, (wz - c.z) / s];
}

/** Verschiebung, damit der lokale Punkt (lx, ly) auf X/Y = 0 („Basis“) liegt; Höhe bleibt */
export function pointToBasis(c: Pick<PointCloud, 'unit' | 'unitRead' | 'rot'>, lx: number, ly: number): { x: number; y: number } {
  const [wx, wy] = cloudToWorld({ ...c, x: 0, y: 0, z: 0 }, lx, ly, 0);
  return { x: round1(-wx), y: round1(-wy) };
}

/**
 * Ausrichten: die Strecke a→b (lokal) soll parallel zur Förderrichtung (+Y) liegen, Punkt a bleibt, wo er ist.
 * Liefert neue Drehung und Verschiebung.
 */
export function alignToY(c: Pick<PointCloud, 'unit' | 'unitRead' | 'rot' | 'x' | 'y' | 'z'>, a: [number, number], b: [number, number]): { rot: number; x: number; y: number } | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (Math.hypot(dx, dy) < 1e-6) return null;
  // Richtung der Strecke im lokalen System; Drehung so, dass sie auf +Y zeigt (oder −Y, je nachdem was näher liegt)
  const local = (Math.atan2(dy, dx) * 180) / Math.PI;
  let rot = 90 - local;
  const cur = ((c.rot % 360) + 360) % 360;
  // nicht unnötig umdrehen: die Variante nehmen, die näher an der jetzigen Drehung liegt
  const alt = rot + 180;
  const dist = (v: number) => { const d = Math.abs((((v - cur) % 360) + 540) % 360 - 180); return d; };
  if (dist(alt) < dist(rot)) rot = alt;
  rot = round3((((rot % 360) + 360) % 360));
  const before = cloudToWorld(c, a[0], a[1], 0);
  const after = cloudToWorld({ ...c, rot, x: 0, y: 0, z: 0 }, a[0], a[1], 0);
  return { rot, x: round1(before[0] - after[0]), y: round1(before[1] - after[1]) };
}

const round1 = (v: number) => Math.round(v * 10) / 10 + 0;
const round3 = (v: number) => Math.round(v * 1000) / 1000 + 0;

/** um den Nullpunkt „Basis“ drehen (Lage dreht mit) */
export function rotateAboutBasis(c: Pick<PointCloud, 'rot' | 'x' | 'y'>, deg: number): { rot: number; x: number; y: number } {
  const r = (deg * Math.PI) / 180;
  return {
    rot: round3((((c.rot + deg) % 360) + 360) % 360),
    x: round1(c.x * Math.cos(r) - c.y * Math.sin(r)),
    y: round1(c.x * Math.sin(r) + c.y * Math.cos(r)),
  };
}

// ---------- Ausdünnen (Würfelraster, beim Lesen) ----------

/**
 * Behält je Würfel (Kante `spacing` mm) den ersten Punkt. Wird der Speicher knapp (`maxKeep`), wird das Raster
 * gröber (×1,5) und neu sortiert – so passt auch eine Datei mit Milliarden Punkten in den Arbeitsspeicher.
 */
export class VoxelThinner {
  spacing: number;
  count = 0;
  /** gelesene Punkte (vor dem Ausdünnen) */
  seen = 0;
  pos: Float32Array;
  rgb: Uint8Array;
  private table: Int32Array;
  private mask: number;
  private readonly maxKeep: number;

  constructor(spacing: number, maxKeep = 5_000_000) {
    this.spacing = spacing;
    this.maxKeep = maxKeep;
    this.pos = new Float32Array(Math.min(maxKeep, 1 << 20) * 3);
    this.rgb = new Uint8Array(Math.min(maxKeep, 1 << 20) * 3);
    let cap = 1;
    while (cap < maxKeep * 2) cap <<= 1;
    this.table = new Int32Array(cap).fill(-1);
    this.mask = cap - 1;
  }

  private slot(fx: number, fy: number, fz: number): number {
    const s = this.spacing;
    const ix = Math.floor(fx / s), iy = Math.floor(fy / s), iz = Math.floor(fz / s);
    let h = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & this.mask;
    const t = this.table, p = this.pos;
    for (;;) {
      const k = t[h];
      if (k < 0) return h;
      const j = k * 3;
      if (Math.floor(p[j] / s) === ix && Math.floor(p[j + 1] / s) === iy && Math.floor(p[j + 2] / s) === iz) return -1 - h;
      h = (h + 1) & this.mask;
    }
  }

  /** Punkt (mm relativ zum Bezugspunkt) dazunehmen */
  add(x: number, y: number, z: number, r: number, g: number, b: number): void {
    this.seen++;
    const fx = Math.fround(x), fy = Math.fround(y), fz = Math.fround(z);
    const h = this.slot(fx, fy, fz);
    if (h < 0) return;
    if (this.count * 3 >= this.pos.length) this.grow();
    const i = this.count++, j = i * 3;
    this.pos[j] = fx; this.pos[j + 1] = fy; this.pos[j + 2] = fz;
    this.rgb[j] = r; this.rgb[j + 1] = g; this.rgb[j + 2] = b;
    this.table[h] = i;
    if (this.count >= this.maxKeep) this.coarsen(this.spacing * 1.5);
  }

  private grow() {
    const n = Math.min(this.maxKeep, Math.max(1 << 20, (this.pos.length / 3) * 2)) * 3;
    const p = new Float32Array(n); p.set(this.pos); this.pos = p;
    const c = new Uint8Array(n); c.set(this.rgb); this.rgb = c;
  }

  /** gröberes Raster: je neuem Würfel bleibt der erste Punkt */
  coarsen(spacing: number): void {
    this.spacing = spacing;
    this.table.fill(-1);
    const n = this.count;
    this.count = 0;
    const p = this.pos, c = this.rgb;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const h = this.slot(p[j], p[j + 1], p[j + 2]);
      if (h < 0) continue;
      const k = this.count++, m = k * 3;
      if (m !== j) { p[m] = p[j]; p[m + 1] = p[j + 1]; p[m + 2] = p[j + 2]; c[m] = c[j]; c[m + 1] = c[j + 1]; c[m + 2] = c[j + 2]; }
      this.table[h] = k;
    }
  }

  /** zum Schluss: höchstens `max` Punkte (Raster passend vergröbern) */
  limit(max: number): void {
    let guard = 0;
    while (this.count > max && guard++ < 20) {
      // Scans sind Flächen: Punktzahl ~ 1 / Kante²
      const f = Math.max(1.05, Math.sqrt(this.count / max) * 1.03);
      this.coarsen(this.spacing * f);
    }
  }
}

// ---------- Boden erkennen ----------

/**
 * Höhe des Hallenbodens (lokal, mm): unterste dichte waagrechte Schicht. Häufigkeit der Höhen in 25-mm-Stufen;
 * genommen wird die unterste Stufe, die mindestens 30 % der dichtesten hat (Decke/Bühnen liegen höher).
 */
export function findFloor(pos: Float32Array, n: number): number | undefined {
  if (n < 100) return undefined;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { const z = pos[i * 3 + 2]; if (z < lo) lo = z; if (z > hi) hi = z; }
  const BIN = 25;
  const bins = Math.min(200_000, Math.floor((hi - lo) / BIN) + 1);
  const h = new Uint32Array(bins);
  for (let i = 0; i < n; i++) h[Math.min(bins - 1, Math.floor((pos[i * 3 + 2] - lo) / BIN))]++;
  let max = 0;
  for (let i = 0; i < bins; i++) if (h[i] > max) max = h[i];
  if (max < Math.max(20, n * 0.02)) return undefined;
  for (let i = 0; i < bins; i++) {
    if (h[i] < max * 0.3) continue;
    // Spitze in der Nähe nehmen (dichteste der nächsten zwei Stufen)
    let k = i;
    for (let j = i + 1; j <= Math.min(bins - 1, i + 2); j++) if (h[j] > h[k]) k = j;
    // Mittelwert der Punkte in dieser Stufe
    let sum = 0, cnt = 0;
    const a = lo + k * BIN, b = a + BIN;
    for (let q = 0; q < n; q++) { const z = pos[q * 3 + 2]; if (z >= a && z < b) { sum += z; cnt++; } }
    return cnt ? Math.round(sum / cnt) : a + BIN / 2;
  }
  return undefined;
}

// ---------- Speicherformat ----------

/**
 * Binärformat „PCL1“ (Little Endian), danach gzip:
 *   0  'PCL1'
 *   4  u32 Anzahl n
 *   8  u32 Kennungen (1 = hat Farben)
 *  12  f64 Stufe (mm je Zählwert)
 *  20  f64×3 min (lokal mm)
 *  44  u16×n dx, u16×n dy, u16×n dz   – Zählwerte, nach z/y/x sortiert, als Differenz zum Vorgänger (mod 65536)
 *  …   u8×n r, u8×n g, u8×n b (nur mit Farben)
 * Sortieren und Differenzen machen die Daten für gzip etwa halb so groß.
 */
const HEAD = 44;

export interface CloudData {
  /** lokale Koordinaten (mm) x,y,z … */
  pos: Float32Array;
  /** Farben r,g,b … (0–255) oder null */
  rgb: Uint8Array | null;
  count: number;
  min: [number, number, number];
  max: [number, number, number];
}

export function encodeCloud(pos: Float32Array, rgb: Uint8Array | null, n: number): { bytes: Uint8Array; min: [number, number, number]; max: [number, number, number]; step: number } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = pos[i * 3 + c]; if (v < min[c]) min[c] = v; if (v > max[c]) max[c] = v; }
  if (!n) { min.fill(0); max.fill(0); }
  const ext = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1);
  // 1 mm genau, bei sehr großen Scans (> 65 m) gröber – bei ausgedünnten 20 mm egal
  const step = Math.max(1, Math.ceil((ext / 65535) * 1000) / 1000);
  const q = new Uint16Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) q[i * 3 + c] = Math.min(65535, Math.max(0, Math.round((pos[i * 3 + c] - min[c]) / step)));
  // sortieren nach z, y, x
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const key = new Float64Array(n);
  for (let i = 0; i < n; i++) key[i] = q[i * 3 + 2] * 4294967296 + q[i * 3 + 1] * 65536 + q[i * 3];
  order.sort((a, b) => key[a] - key[b]);
  const hasRgb = !!rgb;
  const out = new Uint8Array(HEAD + n * 6 + (hasRgb ? n * 3 : 0));
  const dv = new DataView(out.buffer);
  out.set([80, 67, 76, 49], 0);
  dv.setUint32(4, n, true);
  dv.setUint32(8, hasRgb ? 1 : 0, true);
  dv.setFloat64(12, step, true);
  for (let c = 0; c < 3; c++) dv.setFloat64(20 + c * 8, min[c], true);
  for (let c = 0; c < 3; c++) {
    let prev = 0;
    const o = HEAD + c * n * 2;
    for (let k = 0; k < n; k++) {
      const v = q[order[k] * 3 + c];
      dv.setUint16(o + k * 2, (v - prev) & 0xffff, true);
      prev = v;
    }
  }
  if (rgb) {
    const o = HEAD + n * 6;
    for (let c = 0; c < 3; c++) for (let k = 0; k < n; k++) out[o + c * n + k] = rgb[order[k] * 3 + c];
  }
  return { bytes: out, min, max, step };
}

export function decodeCloud(bytes: Uint8Array): CloudData {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] !== 80 || bytes[1] !== 67 || bytes[2] !== 76 || bytes[3] !== 49) throw new Error('Unbekanntes Punktwolken-Format');
  const n = dv.getUint32(4, true), hasRgb = (dv.getUint32(8, true) & 1) === 1;
  const step = dv.getFloat64(12, true);
  const min: [number, number, number] = [dv.getFloat64(20, true), dv.getFloat64(28, true), dv.getFloat64(36, true)];
  const pos = new Float32Array(n * 3);
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let c = 0; c < 3; c++) {
    let v = 0;
    const o = HEAD + c * n * 2;
    for (let k = 0; k < n; k++) {
      v = (v + dv.getUint16(o + k * 2, true)) & 0xffff;
      const w = min[c] + v * step;
      pos[k * 3 + c] = w;
      if (w > max[c]) max[c] = w;
    }
  }
  let rgb: Uint8Array | null = null;
  if (hasRgb) {
    rgb = new Uint8Array(n * 3);
    const o = HEAD + n * 6;
    for (let c = 0; c < 3; c++) for (let k = 0; k < n; k++) rgb[k * 3 + c] = bytes[o + c * n + k];
  }
  if (!n) max.fill(0);
  return { pos, rgb, count: n, min, max };
}

/** Einheit raten, wenn die Datei keine nennt: große Zahlen = mm, sonst m */
export function guessUnit(extent: number): CloudUnit {
  return extent > 3000 ? 'mm' : 'm';
}

// ---------- Stufe 2: Schnitt für die Zeichnung ----------

/**
 * Schnittpunkte (2D in der Zeichnungsebene, mm) → Linien. Die Punkte kommen in ein Raster mit Zellen von `cell` mm,
 * benachbarte belegte Zellen werden verbunden, gerade Läufe zu einer Linie zusammengefasst. Einzelne Zellen ohne
 * Nachbarn (Staub, Personen-Reste) fallen weg, einzelne leere Zellen in einer Reihe werden geschlossen. Liegen zwei Zellreihen dicht nebeneinander (dicke Punktschicht an einer
 * Wand), werden keine Sprossen dazwischen gezeichnet – die Wand bleibt eine (doppelte) Linie.
 * Ergebnis: je 4 Zahlen u1, v1, u2, v2.
 */
export function sliceLines(uv: ArrayLike<number>, n: number, cell: number): number[] {
  const OFF = 2097152, K = 4194304;
  const key = (ix: number, iy: number) => (ix + OFF) * K + (iy + OFF);
  const cells = new Set<number>();
  for (let i = 0; i < n; i++) {
    const ix = Math.floor(uv[i * 2] / cell), iy = Math.floor(uv[i * 2 + 1] / cell);
    if (Math.abs(ix) < OFF - 2 && Math.abs(iy) < OFF - 2) cells.add(key(ix, iy));
  }
  const has = (ix: number, iy: number) => cells.has(key(ix, iy));
  // einzelne leere Zellen in einer Reihe schließen (dünn gescannte Wände)
  const fill: number[] = [];
  for (const k of cells) {
    const ix = Math.floor(k / K) - OFF, iy = (k % K) - OFF;
    for (const [dx, dy] of [[1, 0], [0, 1]]) if (!has(ix + dx, iy + dy) && has(ix + 2 * dx, iy + 2 * dy)) fill.push(key(ix + dx, iy + dy));
  }
  for (const k of fill) cells.add(k);
  const list: [number, number][] = [];
  for (const k of cells) list.push([Math.floor(k / K) - OFF, (k % K) - OFF]);
  // Sprosse zwischen zwei Reihen nur, wo nicht beide Zellen mitten in einer waagrechten Linie liegen (Treppen schräger Wände bleiben verbunden)
  const midH = (ix: number, iy: number) => has(ix - 1, iy) && has(ix + 1, iy);
  const midV = (ix: number, iy: number) => has(ix, iy - 1) && has(ix, iy + 1);
  const linkE = (ix: number, iy: number) => has(ix, iy) && has(ix + 1, iy) && !(midV(ix, iy) && midV(ix + 1, iy));
  const linkN = (ix: number, iy: number) => has(ix, iy) && has(ix, iy + 1) && !(midH(ix, iy) && midH(ix, iy + 1));
  const c = (i: number) => (i + 0.5) * cell;
  const out: number[] = [];
  for (const [ix, iy] of list) {
    // waagrechter Lauf beginnt hier
    if (linkE(ix, iy) && !linkE(ix - 1, iy)) { let j = 1; while (linkE(ix + j, iy)) j++; out.push(c(ix), c(iy), c(ix + j), c(iy)); }
    if (linkN(ix, iy) && !linkN(ix, iy - 1)) { let j = 1; while (linkN(ix, iy + j)) j++; out.push(c(ix), c(iy), c(ix), c(iy + j)); }
    // schräg nur, wenn es keinen Weg über Eck gibt
    if (has(ix + 1, iy + 1) && !has(ix + 1, iy) && !has(ix, iy + 1)) out.push(c(ix), c(iy), c(ix + 1), c(iy + 1));
    if (has(ix + 1, iy - 1) && !has(ix + 1, iy) && !has(ix, iy - 1)) out.push(c(ix), c(iy), c(ix + 1), c(iy - 1));
  }
  return out;
}

// ---------- Stufe 2: Kollisionswarnung ----------

export interface ClashBox { min: [number, number, number]; max: [number, number, number] }
/** Rand, der nicht zählt (Wand direkt an der Maschine, Messrauschen), mm */
export const CLASH_MARGIN = 30;
/** so hoch über der Unterkante zählen Punkte nicht (Hallenboden unter der Maschine), mm */
export const CLASH_FLOOR = 80;
/** ab so vielen Scanpunkten im Quader gilt die Maschine als kollidierend (einzelne Punkte = Rauschen) */
export const CLASH_MIN_POINTS = 25;

/**
 * Wie viele Scanpunkte liegen in den Quadern (Welt-mm) der Maschinen? Boden unter der Maschine und ein schmaler
 * Rand zählen nicht, die Schnitt-Box der Wolke wird beachtet. `hits` = Welt-Koordinaten der Treffer und Quader-Nummer
 * (je 4 Zahlen, höchstens `maxHits`).
 */
export function cloudClashes(c: Pick<PointCloud, 'unit' | 'unitRead' | 'rot' | 'x' | 'y' | 'z' | 'clip'>, pos: ArrayLike<number>, n: number,
  boxes: ClashBox[], maxHits = 200_000): { counts: number[]; hits: number[] } {
  const counts = boxes.map(() => 0);
  const hits: number[] = [];
  if (!boxes.length || !n) return { counts, hits };
  // Quader verkleinert in ein grobes Raster (2 m) – je Punkt nur die Quader seiner Zelle prüfen
  const G = 2000;
  const bx = boxes.map((b) => ({
    x0: b.min[0] + CLASH_MARGIN, y0: b.min[1] + CLASH_MARGIN, z0: b.min[2] + CLASH_FLOOR,
    x1: b.max[0] - CLASH_MARGIN, y1: b.max[1] - CLASH_MARGIN, z1: b.max[2] - CLASH_MARGIN,
  }));
  const grid = new Map<number, number[]>();
  const gk = (gx: number, gy: number) => (gx + 50000) * 100000 + gy + 50000;
  let zLo = Infinity, zHi = -Infinity;
  bx.forEach((b, i) => {
    if (b.x0 >= b.x1 || b.y0 >= b.y1 || b.z0 >= b.z1) return;
    zLo = Math.min(zLo, b.z0); zHi = Math.max(zHi, b.z1);
    for (let gx = Math.floor(b.x0 / G); gx <= Math.floor(b.x1 / G); gx++) for (let gy = Math.floor(b.y0 / G); gy <= Math.floor(b.y1 / G); gy++) {
      const k = gk(gx, gy);
      const l = grid.get(k);
      if (l) l.push(i); else grid.set(k, [i]);
    }
  });
  if (!grid.size) return { counts, hits };
  const s = cloudScale(c), r = (c.rot * Math.PI) / 180, co = Math.cos(r) * s, si = Math.sin(r) * s;
  const cl = c.clip?.on ? c.clip : null;
  for (let i = 0; i < n; i++) {
    const lx = pos[i * 3], ly = pos[i * 3 + 1];
    const z = s * pos[i * 3 + 2] + c.z;
    if (z < zLo || z > zHi) continue;
    const x = co * lx - si * ly + c.x, y = si * lx + co * ly + c.y;
    const l = grid.get(gk(Math.floor(x / G), Math.floor(y / G)));
    if (!l) continue;
    if (cl && (x < cl.min[0] || x > cl.max[0] || y < cl.min[1] || y > cl.max[1] || z < cl.min[2] || z > cl.max[2])) continue;
    let hit = -1;
    for (const j of l) {
      const b = bx[j];
      if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) { counts[j]++; hit = j; }
    }
    if (hit >= 0 && hits.length < maxHits * 4) hits.push(x, y, z, hit);
  }
  return { counts, hits };
}
