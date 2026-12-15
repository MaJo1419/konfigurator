/**
 * 0.383 (Basti): EINE Liste aller Funktionen der Anlage. Obere Knopfleiste, Funktionszentrale und Radialmenü bauen
 * sich daraus – kommt eine Funktion dazu, ist sie überall da und kann nicht mehr an einer Stelle „verloren gehen“.
 * Das Radialmenü stellt sich jeder selbst aus dieser Liste zusammen (gemerkt je Browser).
 */

export type FnGroup = 'fenster' | 'werkzeug' | 'ausgabe';

export const GROUP_LABEL: Record<FnGroup, string> = {
  fenster: 'Fenster',
  werkzeug: 'Werkzeuge',
  ausgabe: 'Ausgabe',
};
export const GROUP_ORDER: FnGroup[] = ['fenster', 'werkzeug', 'ausgabe'];

export interface PlantFn {
  /** stabil, wird im Radialmenü gemerkt – nie umbenennen */
  id: string;
  label: string;
  icon: string;
  group: FnGroup;
  /** Fenster mit Karte (schwebt über dem 3D, Reiter in der Funktionszentrale) – sonst nur Knopf, der `run` ausführt */
  card?: boolean;
  /** Modus/Fenster gerade an */
  on?(): boolean;
  disabled?(): boolean;
  run(): void;
}

/** Standard = die 8 Knöpfe bis 0.382 */
export const RADIAL_DEFAULT = ['pos', 'anim', 'measure', 'view', 'backdrops', 'fence', 'hall', 'walk'];
export const RADIAL_MIN = 2;
export const RADIAL_MAX = 10;
const RADIAL_KEY = 'konfigurator.radialmenue';

/** gemerkte Auswahl (nur bekannte Funktionen, ohne doppelte); nichts gemerkt = Standard */
export function loadRadial(known: string[]): string[] {
  let raw: unknown = null;
  try { raw = JSON.parse(localStorage.getItem(RADIAL_KEY) ?? 'null'); } catch { /* egal */ }
  const ok = new Set(known);
  const pick = (l: unknown[]) => [...new Set(l.filter((x): x is string => typeof x === 'string' && ok.has(x)))].slice(0, RADIAL_MAX);
  const list = Array.isArray(raw) ? pick(raw) : [];
  return list.length >= RADIAL_MIN ? list : pick(RADIAL_DEFAULT);
}

export function saveRadial(ids: string[] | null): void {
  try {
    if (ids) localStorage.setItem(RADIAL_KEY, JSON.stringify(ids));
    else localStorage.removeItem(RADIAL_KEY);
  } catch { /* egal */ }
}
