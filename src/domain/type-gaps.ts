/**
 * 0.392 (Basti): Typ-Abstände – „hinter VZO darf DV stehen, Abstand 800 mm“.
 * - Typ = Namensanfang (erstes Wort des Maschinennamens, siehe family()).
 * - Das Maß gilt immer von „Vorne“ der vorhandenen Maschine bis zum Einfügepunkt YE der neuen, nur in Y.
 * - Angelegt wird nur vorwärts; rückwärts (DV aktiv → VZO davor) rechnet das Programm selbst.
 * - Pro Paar genau ein Maß. Ergänzt das Regelwerk und die Anschlusspunkt-Logik, ersetzt sie nicht.
 * Gespeichert für alle Maschinen gemeinsam in settings/typeGaps.
 */
import { family, INSERT_NAME, type Relation } from './rules';

export interface TypeGap {
  /** Typ der vorhandenen Maschine (vorne), z. B. „VZO“ */
  from: string;
  /** Typ der Maschine dahinter, z. B. „DV“ */
  to: string;
  /** Abstand in mm (Y): Vorne der vorderen bis YE der hinteren */
  gap: number;
}

/** Name des automatischen Punkts vorne (Mitte der Auslaufseite) */
export const FRONT_NAME = 'Vorne';

const key = (g: Pick<TypeGap, 'from' | 'to'>) => `${g.from}\u0000${g.to}`;

/** Eingaben bereinigen: leere Typen weg, Maß auf 0,1 mm, doppelte Paare nur einmal (das erste zählt) */
export function cleanTypeGaps(list: unknown): TypeGap[] {
  const out: TypeGap[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(list) ? list : []) {
    const r = x as Partial<TypeGap>;
    const from = String(r?.from ?? '').trim(), to = String(r?.to ?? '').trim();
    const n = Number(String(r?.gap ?? '').replace(',', '.'));
    if (!from || !to || !Number.isFinite(n)) continue;
    const g = { from, to, gap: Math.round(n * 10) / 10 + 0 };
    if (seen.has(key(g))) continue;
    seen.add(key(g));
    out.push(g);
  }
  return out;
}

/** Doppelte Paare (für den Hinweis im Admin): Nummern der Zeilen, die ein Paar wiederholen */
export function duplicateRows(list: Pick<TypeGap, 'from' | 'to'>[]): number[] {
  const seen = new Set<string>();
  const dup: number[] = [];
  list.forEach((g, i) => {
    if (!g.from.trim() || !g.to.trim()) return;
    const k = key({ from: g.from.trim(), to: g.to.trim() });
    if (seen.has(k)) dup.push(i); else seen.add(k);
  });
  return dup;
}

/** Alle Typen (Namensanfänge) im Katalog, A–Z */
export function typeNames(assets: { name: string }[]): string[] {
  const set = new Set(assets.map((a) => family(a.name)).filter(Boolean));
  return [...set].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
}

export type TypeRelation = Relation & { preferred: boolean; byType: string };

/**
 * Typ-Abstand, wenn B am Punkt `port` von A angesetzt wird:
 *  - am automatischen Punkt „Vorne“ von A: Regel A-Typ → B-Typ, B setzt mit YE im Abstand an (vorwärts)
 *  - am Einfügepunkt YE von A: Regel B-Typ → A-Typ, B setzt mit seinem „Vorne“ im Abstand an (rückwärts)
 * null = kein Typ-Abstand für diesen Punkt.
 */
export function typeRelation(a: { name: string }, port: { name: string; source?: string }, b: { name: string }, gaps: TypeGap[] | undefined): TypeRelation | null {
  if (!gaps?.length) return null;
  const fa = family(a.name), fb = family(b.name);
  if (port.source === 'auto' && port.name === FRONT_NAME) {
    const g = gaps.find((x) => x.from === fa && x.to === fb);
    return g ? { own: INSERT_NAME, at: FRONT_NAME, gap: g.gap, reverse: false, preferred: true, byType: `${g.from} → ${g.to}` } : null;
  }
  if (port.source === 'ins' || port.name === INSERT_NAME) {
    const g = gaps.find((x) => x.from === fb && x.to === fa);
    return g ? { own: FRONT_NAME, at: INSERT_NAME, gap: g.gap, reverse: true, preferred: true, byType: `${g.from} → ${g.to}` } : null;
  }
  return null;
}

/** Was darf hinter / vor einen Typ? (für die Auswahl im Konfigurator und den Kasten im Admin) */
export function typeOffers(type: string, gaps: TypeGap[] | undefined): { behind: TypeGap[]; before: TypeGap[] } {
  const list = gaps ?? [];
  return { behind: list.filter((g) => g.from === type), before: list.filter((g) => g.to === type) };
}
