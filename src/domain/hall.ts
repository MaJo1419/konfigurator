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
  /** 0.312 (Basti): herausgenommene Stützen, z. B. „L2“ = linke Reihe, dritte Stütze (ab 0), „R0“ = rechte Reihe, erste */
  gone?: string[];
  /** 0.312 (Basti): Kranbahn links und rechts auf den Stützen */
  craneway?: boolean;
  /** 0.312: Schienenoberkante der Kranbahn ab Hallenboden (fehlt = Gesamthöhe − 1500) */
  railZ?: number;
  /** 0.313: eigener Name (leer = Halle N) */
  name?: string;
  /** 0.312: Brückenkrane auf der Kranbahn */
  cranes?: Crane[];
}

/** 0.312 (Basti): Brückenkran über die ganze Hallenbreite, mit Laufkatze und Haken – frei verschiebbar */
export interface Crane {
  id: string;
  /** Mitte der Kranbrücke ab Hallenbeginn in Y */
  y: number;
  /** Laufkatze quer ab Hallenmitte (+ = rechts) */
  trolley: number;
  /** Unterkante Haken ab Hallenboden */
  hook: number;
}

/** 0.312 Kran-Maße (typische Werte, Basti kann später feste Maße geben) */
export const CRANE = {
  /** Kranbahnträger (unter der Schiene): Breite × Höhe */
  beamW: 300, beamH: 500,
  /** Schiene auf dem Träger */
  railW: 60, railH: 100,
  /** Kopfträger (Endwagen) auf der Schiene: Breite (X) × Länge (Y) × Höhe */
  endW: 300, endL: 2600, endH: 450,
  /** zwei Brückenträger: Breite (Y) × Höhe, Abstand Mitte–Mitte */
  girderW: 300, girderH: 400, girderGap: 1400,
  /** Laufkatze: X × Y × Höhe */
  trolleyX: 1800, trolleyY: 2000, trolleyH: 300,
  /** 0.313 (Basti): Kran gesamt (Oberkante Schiene bis Oberkante Laufkatze) höchstens 750 mm */
  height: 750,
  /** Unterflasche (Hakenblock) X × Y × Höhe, Seil */
  blockX: 500, blockY: 350, blockH: 600, rope: 40,
  /** Abstand der Schiene unter der Gesamthöhe (Vorschlag) */
  railBelowTop: 1500,
};

export const railZOf = (h: Pick<Hall, 'railZ' | 'height'>) => Math.round(h.railZ ?? Math.max(1000, h.height - CRANE.railBelowTop));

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
export type HallPart = 'rail' | 'beam' | 'crane' | 'trolley' | 'rope' | 'hook';
export interface HallLayout {
  /** Stützen als Quader (Welt-mm) */
  posts: HallBox[];
  /** 0.312: Kranbahn und Krane (Art für die Farbe) */
  crane: (HallBox & { part: HallPart })[];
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
/** Name der Halle: eigener Name (0.313, in der Positionsliste änderbar) oder „Halle N“ */
export const hallName = (halls: Hall[], id: string) => halls.find((h) => h.id === id)?.name?.trim() || `Halle ${halls.findIndex((h) => h.id === id) + 1}`;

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
  const gone = new Set(h.gone ?? []);
  for (const [side, a, b] of [['L', xL, xL + HALL.postX], ['R', xR - HALL.postX, xR]] as const) {
    for (let i = 0; i < n; i++) {
      if (gone.has(`${side}${i}`)) continue;
      const ys = y0 + i * (HALL.postY + clear);
      posts.push({ min: [a, ys, 0], max: [b, ys + HALL.postY, height] });
    }
  }
  const t = Math.max(1, floorT);
  const floor = floorTop > 0 ? { min: [xL, y0, floorTop - t], max: [xR, y0 + length, floorTop] } as HallBox : null;
  const crane: HallLayout['crane'] = [];
  if (h.craneway) {
    const C = CRANE;
    const rz = railZOf(h);
    const box = (part: HallPart, x0: number, x1: number, yA: number, yB: number, z0: number, z1: number) =>
      crane.push({ part, min: [Math.min(x0, x1), Math.min(yA, yB), z0], max: [Math.max(x0, x1), Math.max(yA, yB), z1] });
    // Kranbahn: Träger + Schiene über die ganze Länge, innen an den Stützen (0.313)
    const railL = xL + HALL.postX + C.beamW / 2, railR = xR - HALL.postX - C.beamW / 2;
    for (const rx of [railL, railR]) {
      box('beam', rx - C.beamW / 2, rx + C.beamW / 2, y0, y0 + length, rz - C.railH - C.beamH, rz - C.railH);
      box('rail', rx - C.railW / 2, rx + C.railW / 2, y0, y0 + length, rz - C.railH, rz);
    }
    const span = railR - railL;
    for (const k of h.cranes ?? []) {
      const yc = y0 + clampCraneY(k.y, length);
      // Kopfträger auf den Schienen
      for (const rx of [railL, railR]) box('crane', rx - C.endW / 2, rx + C.endW / 2, yc - C.endL / 2, yc + C.endL / 2, rz, rz + C.endH);
      // zwei Brückenträger quer von Kopfträger zu Kopfträger
      const gz0 = rz + C.endH - C.girderH, gz1 = rz + C.endH;
      for (const s of [-1, 1]) {
        const gy = yc + (s * C.girderGap) / 2;
        box('crane', railL - C.endW / 2, railR + C.endW / 2, gy - C.girderW / 2, gy + C.girderW / 2, gz0, gz1);
      }
      // Laufkatze oben auf den Brückenträgern
      const tx = cx + clampTrolley(k.trolley, span);
      box('trolley', tx - C.trolleyX / 2, tx + C.trolleyX / 2, yc - C.trolleyY / 2, yc + C.trolleyY / 2, gz1, rz + C.height);
      // Seil zwischen den Trägern nach unten, Unterflasche, Haken
      const hz = clampHook(k.hook, rz);
      const blockTop = hz + 400 + C.blockH;
      for (const s of [-1, 1]) box('rope', tx + s * 120 - C.rope / 2, tx + s * 120 + C.rope / 2, yc - C.rope / 2, yc + C.rope / 2, blockTop, gz0);
      box('hook', tx - C.blockX / 2, tx + C.blockX / 2, yc - C.blockY / 2, yc + C.blockY / 2, hz + 400, blockTop);
      // Haken als „J“: Schaft, Bogen unten, Spitze
      box('hook', tx - 40, tx + 40, yc - 40, yc + 40, hz + 80, hz + 400);
      box('hook', tx - 40, tx + 220, yc - 40, yc + 40, hz, hz + 80);
      box('hook', tx + 140, tx + 220, yc - 40, yc + 40, hz + 80, hz + 220);
    }
  }
  return { posts, floor, length, crane };
}

/** Kranposition in Y innerhalb der Halle halten (Kopfträger ganz drin) */
export const clampCraneY = (y: number, length: number) => Math.min(Math.max(y, CRANE.endL / 2), Math.max(CRANE.endL / 2, length - CRANE.endL / 2));
/** Laufkatze quer innerhalb der Spur halten */
export const clampTrolley = (x: number, span: number) => { const m = Math.max(0, span / 2 - CRANE.trolleyX / 2 - CRANE.endW / 2); return Math.min(Math.max(x, -m), m); };
/** Haken zwischen Boden und knapp unter der Schiene */
export const clampHook = (z: number, railZ: number) => Math.min(Math.max(z, 0), railZ - 1200);

/** Spurweite (Schienenmitte links bis rechts; Schienen innen an den Stützen) */
export const craneSpan = (h: Pick<Hall, 'left' | 'right'>) => Math.max(0, h.left + h.right - 2 * HALL.postX - CRANE.beamW);

/** neuer Kran: Mitte der Halle, Laufkatze mittig, Haken 3 m unter der Schiene */
export function newCrane(h: Hall, id: string): Crane {
  const len = hallLength(h);
  const rz = railZOf(h);
  const others = (h.cranes ?? []).map((c) => c.y);
  let y = len / 2;
  if (others.length) y = Math.min(len - CRANE.endL / 2, Math.max(...others) + CRANE.endL + 500);
  return { id, y: Math.round(y), trolley: 0, hook: Math.max(0, rz - 3000) };
}

/**
 * 0.312 (Basti): Halle `h` lückenlos an Halle `to` anlegen (Versatz X/Y wird gesetzt).
 * hinten = in Förderrichtung dahinter, vorne = davor (gleiche Linienmitte); links/rechts = Außenkante an Außenkante, gleicher Beginn.
 */
export function attachHall(h: Hall, to: Hall, side: 'front' | 'back' | 'left' | 'right'): Pick<Hall, 'offsetX' | 'offsetY'> {
  const tx = to.offsetX ?? 0, ty = to.offsetY ?? 0;
  if (side === 'back') return { offsetX: tx, offsetY: ty + hallLength(to) };
  if (side === 'front') return { offsetX: tx, offsetY: ty - hallLength(h) };
  if (side === 'right') return { offsetX: tx + to.right + h.left, offsetY: ty };
  return { offsetX: tx - to.left - h.right, offsetY: ty };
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
  if (typeof h.name === 'string' && h.name.trim()) out.name = h.name.trim().slice(0, 60);
  // 0.312: herausgenommene Stützen (nur die, die es im Raster gibt)
  const gone = [...new Set(h.gone ?? [])].filter((k) => /^[LR]\d+$/.test(k) && Number(k.slice(1)) < out.posts).sort();
  if (gone.length) out.gone = gone;
  if (h.craneway) {
    out.craneway = true;
    if (typeof h.railZ === 'number' && Number.isFinite(h.railZ)) out.railZ = Math.max(1000, Math.round(h.railZ));
    const len = hallLength(out), span = craneSpan(out), rz = railZOf(out);
    out.cranes = (h.cranes ?? []).map((c) => ({ id: c.id, y: Math.round(clampCraneY(num(c.y, len / 2), len)), trolley: Math.round(clampTrolley(num(c.trolley, 0), span)), hook: Math.round(clampHook(num(c.hook, rz - 3000), rz)) }));
  } else if (h.cranes?.length) out.cranes = h.cranes; // Kran bleibt gemerkt, auch wenn die Kranbahn aus ist
  if (typeof h.railZ === 'number' && !out.craneway) out.railZ = Math.round(h.railZ);
  return out;
}
