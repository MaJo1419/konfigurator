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
  let last = 0;
  for (const it of items) {
    if (!counts(it)) continue;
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
  for (const p of out.values()) p.dup = (seen.get(p.pos) ?? 0) > 1;
  return out;
}

/**
 * 0.096 (Basti): welches Element nach dem Löschen aktiv wird – das davor in der Positionsliste
 * (090 gelöscht → 080, 040 gelöscht → 030); ausgeschaltete werden übersprungen.
 * War es das erste, wird das nächste aktiv; null = nichts mehr übrig.
 */
export function neighbourAfterDelete(items: ProjectItem[], uid: string): string | null {
  const i = items.findIndex((x) => x.uid === uid);
  if (i < 0) return null;
  for (let k = i - 1; k >= 0; k--) if (!items[k].off) return items[k].uid;
  for (let k = i + 1; k < items.length; k++) if (!items[k].off) return items[k].uid;
  return null;
}
