/**
 * Positionsnummern (0.044): 010, 020, 030 … in der Reihenfolge der Positionsliste.
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 *
 * Regeln (Basti, 2026-11-10):
 *  - Automatisch: die erste Position bekommt 010, jede weitere 10 mehr als die Nummer davor.
 *  - Von Hand: eine Nummer kann überschrieben werden (gespeichert in `ProjectItem.pos`) und
 *    wird von der Automatik nie verändert – auch nicht beim Löschen, Einfügen oder Tauschen.
 *  - Nach einer Nummer von Hand zählt die Automatik von dort weiter (in 10er-Schritten):
 *    010, 020, [von Hand 100], 110, 120 … – eine Nummer wie 015 führt zur nächsten vollen 10 (020).
 *  - Gelöscht wird nichts verschoben, was von Hand ist; die automatischen Nummern dahinter rücken nach.
 *  - Doppelte Nummern sind erlaubt, werden aber markiert.
 *  - Positionen, deren Maschine es im Katalog nicht mehr gibt, bekommen keine Nummer.
 */
import type { ProjectItem } from './catalog';
import { withParents } from './chain';
import { TWIN_MARK, twinStates } from './twin';

export interface PosNumber {
  /** angezeigte Nummer, z. B. „010“ */
  pos: string;
  /** von Hand vergeben */
  manual: boolean;
  /** dieselbe Nummer gibt es mehrfach */
  dup: boolean;
}

/** Positionsnummer-Schreibweise: mindestens 3 Stellen (10 → „010“, 1000 → „1000“) */
export const fmtPos = (n: number): string => String(n).padStart(3, '0');

/**
 * Eingabe von Hand bereinigen: Leerzeichen weg, höchstens 10 Zeichen;
 * reine Ziffern werden auf 3 Stellen ergänzt („25“ → „025“). Leer = wieder automatisch.
 */
export function normalizePos(raw: string): string {
  const s = raw.replace(/\s+/g, '').slice(0, 10);
  return /^\d+$/.test(s) ? fmtPos(Number(s)) : s;
}

/** Zahl am Anfang einer Nummer („120“ → 120, „120.1“ → 120, „A5“ → null) */
const lead = (s: string): number | null => {
  const m = /^\d+/.exec(s);
  return m ? Number(m[0]) : null;
};

/** Nummern aller Positionen; `counts` sagt, ob eine Position mitgezählt wird (Standard: alle) */
export function positionNumbers(items: ProjectItem[], counts: (it: ProjectItem) => boolean = () => true): Map<string, PosNumber> {
  const out = new Map<string, PosNumber>();
  // 0.356 (Basti): Spiegelung einer Spiegel-Variante bekommt die Nummer ihres Ursprungs (bei „beide“ mit Strich: 030′)
  const twins = twinStates(items);
  let last = 0;
  for (const it of items) {
    if (!counts(it) || twins.get(it.uid)?.mirror) continue;
    const own = it.pos?.trim();
    if (own) {
      out.set(it.uid, { pos: own, manual: true, dup: false });
      const n = lead(own);
      if (n !== null) last = n;
    } else {
      const n = Math.floor(last / 10) * 10 + 10;
      out.set(it.uid, { pos: fmtPos(n), manual: false, dup: false });
      last = n;
    }
  }
  const seen = new Map<string, number>();
  for (const p of out.values()) seen.set(p.pos, (seen.get(p.pos) ?? 0) + 1);
  for (const it of items) {
    const st = twins.get(it.uid);
    const o = st?.mirror ? out.get(st.partner) : undefined;
    if (o && counts(it)) out.set(it.uid, { pos: o.pos + (st!.mode === 'ghost' ? TWIN_MARK : ''), manual: o.manual, dup: false });
  }
  for (const p of out.values()) p.dup = (seen.get(p.pos) ?? 0) > 1;
  return out;
}

/**
 * 0.343 (Basti): Position in der Liste verschieben – `uid` kommt vor (oder mit `after` hinter) `target`.
 * Nur die Reihenfolge ändert sich: die automatischen Positionsnummern werden danach neu vergeben,
 * Nummern von Hand bleiben. Die Lage in der Anlage bleibt – dafür wird der Vorgänger jeder Position
 * vorher fest gespeichert (sonst würde eine Position ohne gespeicherten Vorgänger an die neue Nachbarin rücken).
 * `area`: Bereich, in den die Position dabei kommt (undefined = unverändert).
 * Gibt dieselbe Liste zurück, wenn sich nichts ändert.
 */
export function moveItem(items: ProjectItem[], uid: string, target: string, after: boolean, area?: string): ProjectItem[] {
  const from = items.findIndex((x) => x.uid === uid);
  if (from < 0 || !items.some((x) => x.uid === target)) return items;
  const moved = items[from];
  const newArea = area !== undefined && area !== moved.area;
  if (uid === target && !newArea) return items;
  const rest = items.filter((x) => x.uid !== uid);
  const at = uid === target ? from : rest.findIndex((x) => x.uid === target) + (after ? 1 : 0);
  const same = at === from;
  if (same && !newArea) return items;
  const fixed = withParents(items);
  const byUid = new Map(fixed.map((x) => [x.uid, x]));
  const out = rest.map((x) => byUid.get(x.uid)!);
  const m = byUid.get(uid)!;
  out.splice(at, 0, newArea ? { ...m, area } : m);
  return out;
}

/**
 * 0.343 (Basti): Positionsnummer eintippen = Position wandert an die Stelle, an die diese Nummer gehört,
 * danach laufen alle automatischen Nummern (und Kurzzeichen) neu. Die eingetippte Nummer selbst wird nicht
 * als Nummer von Hand gespeichert. Beispiel 010 A, 020 B, 030 C, 040 D: bei D „020“ → A, D, B, C (010–040);
 * „025“ landet vor C. Steht keine Nummer höher, kommt die Position ans Ende.
 * Gibt das Ziel zurück (vor welcher Position, oder hinter welcher am Ende) – null, wenn es keine andere gibt.
 */
export function targetForNumber(items: ProjectItem[], uid: string, n: number, counts: (it: ProjectItem) => boolean = () => true): { target: string; after: boolean } | null {
  const others = items.filter((x) => x.uid !== uid);
  if (!others.length) return null;
  const nums = positionNumbers(others, counts);
  for (const it of others) {
    const p = nums.get(it.uid);
    const v = p ? lead(p.pos) : null;
    if (v !== null && v >= n) return { target: it.uid, after: false };
  }
  return { target: others[others.length - 1].uid, after: true };
}
