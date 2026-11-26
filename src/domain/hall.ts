/**
 * 0.309 (Basti, 2026-11-26): Halle um die Linie – Stützenraster und Sägeboden, kein Dach, keine Wände.
 * Eingegeben in einem eigenen Fenster (wie der Sicherheitszaun), daraus wird die Halle im 3D und in der Zeichnung gebaut.
 *
 *  - Stützen 800 (X) × 600 (Y), zwei Reihen (links und rechts außen), Außenkante Stütze = Breite links/rechts ab Linienmitte.
 *  - Raster in Förderrichtung (Y): Anzahl Stützen je Reihe + lichtes Maß zwischen zwei Stützen; Länge = Anzahl × 600 + (Anzahl − 1) × licht.
 *  - Stützen vom Hallenboden (Z 0) bis zur Gesamthöhe; der Sägeboden liegt dazwischen.
 *  - Sägeboden: Platte über die ganze Halle, Oberkante = „Oberkante Sägeboden“, Dicke = „Höhe Sägeboden“ (Verkaufs-Infos).
 *  - Mitte (X) und Beginn (Y) = Nullpunkt des ersten Elements (+ Versatz in Y) – verschiebt man die Anlage, wandert die Halle mit.
 *  - Ausblendbar im 3D und in der Zeichnung (je ein Haken).
 *
 * Reine Rechenregeln, keine Grafik. Welt in mm, Z oben, Y = Förderrichtung.
 */
export interface Hall {
  /** 0.311 (Basti): mehrere Hallen je Anlage */
  id: string;
  /** Stützen je Reihe (mind. 2) */
  posts: number;
  /** lichtes Maß zwischen zwei Stützen in Y (Innenkante bis Innenkante) */
  clear: number;
  /** Breite links / rechts ab Linienmitte (bis Außenkante Stütze) */
  left: number;
  right: number;
  /** Gesamthöhe der Stützen ab Hallenboden (Z 0) */
  height: number;
  /** Beginn der Halle ab Nullpunkt des ersten Elements in Y (+ = in Förderrichtung) */
  offsetY?: number;
  /** 0.311 (Basti): Versatz quer ab Linienmitte (+ = nach rechts, Blick in Förderrichtung) */
  offsetX?: number;
  /** im 3D ausgeblendet */
  hide3d?: boolean;
  /** in der Zeichnung ausgeblendet */
  hideDrawing?: boolean;
  /** 0.310 (Basti): im 3D gläsern (durchsichtig) */
  glass?: boolean;
}

export const HALL = { postX: 800, postY: 600, minPosts: 2, maxPosts: 200 };

export const HALL_DEFAULT: Omit<Hall, 'id'> = { posts: 6, clear: 5000, left: 6000, right: 6000, height: 8000 };

/** Hallenlänge in Y (Außenkante erste bis Außenkante letzte Stütze) */
export function hallLength(h: Pick<Hall, 'posts' | 'clear'>): number {
  const n = Math.max(HALL.minPosts, Math.round(h.posts));
  return n * HALL.postY + (n - 1) * Math.max(0, h.clear);
}

/** lichtes Maß quer (zwischen den Stützenreihen) */
export function hallClearWidth(h: Pick<Hall, 'left' | 'right'>): number {
  return Math.max(0, h.left + h.right - 2 * HALL.postX);
}

export interface HallBox { min: [number, number, number]; max: [number, number, number] }
export interface HallLayout {
  /** Stützen als Quader (Welt-mm) */
  posts: HallBox[];
  /** Sägeboden-Platte (null = Oberkante Sägeboden fehlt oder liegt über der Gesamthöhe) */
  floor: HallBox | null;
  length: number;
}

/**
 * Bauteile der Halle. `origin` = Nullpunkt des ersten Elements (X = Linienmitte, Y = Beginn), `floorTop` = Oberkante Sägeboden,
 * `floorT` = Höhe (Dicke) Sägeboden.
 */
/** 0.311: Hallen einer Anlage (alte Anlagen aus 0.309/0.310 hatten genau eine unter `hall`) */
export function hallsOf(p: { halls?: Hall[]; hall?: Omit<Hall, 'id'> & { id?: string } }): Hall[] {
  if (p.halls) return p.halls;
  return p.hall ? [{ ...p.hall, id: p.hall.id || 'h1' }] : [];
}

/** Name zur Anzeige: Halle 1, Halle 2 … */
export const hallName = (halls: Hall[], id: string) => `Halle ${halls.findIndex((h) => h.id === id) + 1}`;

export function hallLayout(h: Omit<Hall, 'id'>, origin: { x: number; y: number }, floorTop: number, floorT: number): HallLayout {
  const n = Math.min(HALL.maxPosts, Math.max(HALL.minPosts, Math.round(h.posts)));
  const clear = Math.max(0, h.clear);
  const left = Math.max(HALL.postX, h.left), right = Math.max(HALL.postX, h.right);
  const height = Math.max(1, h.height);
  const y0 = origin.y + (h.offsetY ?? 0);
  const length = n * HALL.postY + (n - 1) * clear;
  const cx = origin.x + (h.offsetX ?? 0);
  const xL = cx - left, xR = cx + right;
  const posts: HallBox[] = [];
  for (const [a, b] of [[xL, xL + HALL.postX], [xR - HALL.postX, xR]] as const) {
    for (let i = 0; i < n; i++) {
      const ys = y0 + i * (HALL.postY + clear);
      posts.push({ min: [a, ys, 0], max: [b, ys + HALL.postY, height] });
    }
  }
  const t = Math.max(1, floorT);
  const floor = floorTop > 0 ? { min: [xL, y0, floorTop - t], max: [xR, y0 + length, floorTop] } as HallBox : null;
  return { posts, floor, length };
}

/** Eingabe säubern (Zahlen, Grenzen) */
export function cleanHall(h: Partial<Hall>): Hall {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const out: Hall = {
    id: h.id || 'h1',
    posts: Math.min(HALL.maxPosts, Math.max(HALL.minPosts, Math.round(num(h.posts, HALL_DEFAULT.posts)))),
    clear: Math.max(0, Math.round(num(h.clear, HALL_DEFAULT.clear))),
    left: Math.max(HALL.postX, Math.round(num(h.left, HALL_DEFAULT.left))),
    right: Math.max(HALL.postX, Math.round(num(h.right, HALL_DEFAULT.right))),
    height: Math.max(1, Math.round(num(h.height, HALL_DEFAULT.height))),
  };
  const off = Math.round(num(h.offsetY, 0));
  if (off) out.offsetY = off;
  const offX = Math.round(num(h.offsetX, 0));
  if (offX) out.offsetX = offX;
  if (h.hide3d) out.hide3d = true;
  if (h.hideDrawing) out.hideDrawing = true;
  if (h.glass) out.glass = true;
  return out;
}
