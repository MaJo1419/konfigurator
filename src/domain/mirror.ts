/**
 * 0.338 (Basti, 2026-12-01): Linie spiegeln – die ganze Linie (Maschinen, Zaun, Laufwege, Unterbau) als
 * gespiegelte Kopie zeigen, z. B. eine zweite Linie mit anderer WW-Seite.
 *
 *  - „über Y“ = an der Y-Achse (Förderrichtung) durch den Anlagen-Nullpunkt spiegeln (X wird −X),
 *    danach frei in X verschiebbar (`offset` = Verschiebung in X).
 *  - „über X“ = an der X-Achse durch den Nullpunkt spiegeln (Y wird −Y, Förderrichtung dreht sich um),
 *    danach frei in Y verschiebbar (`offset` = Verschiebung in Y).
 *  - Jede Spiegelung hat einen Namen – in der Zeichnung wählt man je Ansicht, welche Spiegelungen man sieht.
 *  - Die Kopie folgt der Linie: ändert man die Linie, ändert sich die Spiegelung mit (keine eigenen Teile).
 *
 * Reine Rechenregeln, keine Grafik. Welt in mm, Z oben, Y = Förderrichtung.
 */
export type MirrorAxis = 'x' | 'y';

export interface Mirror {
  id: string;
  /** eigener Name (leer = Spiegelung N) */
  name?: string;
  /** Spiegelachse: 'y' = an der Y-Achse (Kopie links/rechts), 'x' = an der X-Achse (Kopie vorne/hinten) */
  axis: MirrorAxis;
  /** Verschiebung nach dem Spiegeln quer zur Achse (bei 'y' in X, bei 'x' in Y), mm */
  offset: number;
  /** im 3D ausgeblendet */
  hide3d?: boolean;
  /** in der Zeichnung ausgeblendet (in keiner Ansicht) */
  hideDrawing?: boolean;
  /** im 3D gläsern */
  glass?: boolean;
  /** Teile, die NICHT mitgespiegelt werden (Standard: alles) */
  skip?: MirrorPart[];
}

export type MirrorPart = 'mach' | 'fence' | 'walk' | 'sub';
export const MIRROR_PARTS: { key: MirrorPart; label: string }[] = [
  { key: 'mach', label: 'Maschinen' },
  { key: 'fence', label: 'Sicherheitszaun' },
  { key: 'walk', label: 'Laufwege' },
  { key: 'sub', label: 'Unterbau' },
];

export const mirrorName = (list: Mirror[], id: string): string =>
  list.find((m) => m.id === id)?.name?.trim() || `Spiegelung ${list.findIndex((m) => m.id === id) + 1}`;

/** Kennung eines gespiegelten Elements (Zeichnung): mir:<Spiegelung>:<Original-uid> */
export const mirrorUid = (mid: string, uid: string) => `mir:${mid}:${uid}`;
/** Spiegelung und Original-uid aus einer Kennung; null = keine Spiegelung */
export function parseMirrorUid(u: string): { mid: string; uid: string } | null {
  if (!u.startsWith('mir:')) return null;
  const i = u.indexOf(':', 4);
  return i < 0 ? null : { mid: u.slice(4, i), uid: u.slice(i + 1) };
}

/** Punkt (x, y) gespiegelt und verschoben */
export function mirrorPoint(m: Pick<Mirror, 'axis' | 'offset'>, x: number, y: number): [number, number] {
  return m.axis === 'y' ? [-x + m.offset, y] : [x, -y + m.offset];
}

/**
 * Spaltenweise 4×4-Matrix (wie THREE.Matrix4.elements): Spiegeln an der Achse durch den Nullpunkt, dann verschieben.
 */
export function mirrorMatrix(m: Pick<Mirror, 'axis' | 'offset'>): number[] {
  return m.axis === 'y'
    ? [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, m.offset, 0, 0, 1]
    : [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, m.offset, 0, 1];
}

/**
 * Vorschlag für die Verschiebung einer neuen Spiegelung: gleich neben der Linie mit `gap` Abstand
 * (über Y: rechts daneben, über X: hinter dem Ende). `box` = Außenmaße der Linie (Welt-mm), null = 0.
 */
export function defaultOffset(axis: MirrorAxis, box: { minX: number; maxX: number; minY: number; maxY: number } | null, gap = 2000): number {
  if (!box) return 0;
  const raw = axis === 'y' ? 2 * box.maxX + gap : 2 * box.maxY + gap;
  return Math.round(raw / 100) * 100;
}

export function cleanMirror(m: Mirror): Mirror {
  const out: Mirror = { id: m.id, axis: m.axis === 'x' ? 'x' : 'y', offset: Number.isFinite(m.offset) ? Math.round(m.offset) : 0 };
  if (m.name?.trim()) out.name = m.name.trim();
  if (m.hide3d) out.hide3d = true;
  if (m.hideDrawing) out.hideDrawing = true;
  if (m.glass) out.glass = true;
  const skip = (m.skip ?? []).filter((k) => MIRROR_PARTS.some((p) => p.key === k));
  if (skip.length) out.skip = [...new Set(skip)];
  return out;
}

/** Welcher Teil der Linie ist eine uid? (Maschine, Zaun, Laufweg, Unterbau) */
export const partOf = (uid: string): MirrorPart =>
  uid.startsWith('fence:') ? 'fence' : uid.startsWith('walk:') ? 'walk' : uid.startsWith('sub:') ? 'sub' : 'mach';
