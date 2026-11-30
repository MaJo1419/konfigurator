/**
 * 0.335 (Basti, 2026-11-30): eine Farbauswahl für das ganze Programm – wie bei den Bereichen.
 *  - Standardfarben legt der Admin fest (mit Namen, Reiter „Farben“); ohne Eintrag gelten die 12 Bereichsfarben.
 *  - Eigene Farben einer Anlage gelten nur in dieser Anlage (überall dort), ändern die Standardfarben nicht.
 */
import { AREA_COLOR_NAMES } from './areas';

export interface NamedColor {
  /** #rrggbb (klein geschrieben) */
  c: string;
  name: string;
}

export const DEFAULT_COLORS: NamedColor[] = AREA_COLOR_NAMES.map(([c, name]) => ({ c, name }));

export const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

/** Liste säubern: nur gültige Farben, ohne doppelte, Name höchstens 40 Zeichen */
export function cleanColors(list: unknown): NamedColor[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: NamedColor[] = [];
  for (const x of list as { c?: unknown; name?: unknown }[]) {
    if (!x || !isHex(x.c)) continue;
    const c = x.c.toLowerCase();
    if (seen.has(c)) continue;
    seen.add(c);
    out.push({ c, name: typeof x.name === 'string' ? x.name.trim().slice(0, 40) : '' });
  }
  return out;
}

/** Name einer Farbe aus den Listen (sonst der Farbwert) */
export function colorName(c: string, ...lists: NamedColor[][]): string {
  const k = c.toLowerCase();
  for (const l of lists) { const f = l.find((x) => x.c === k); if (f?.name) return f.name; }
  return c;
}
