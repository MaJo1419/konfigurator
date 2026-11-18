/**
 * Platzieren in der Anlage: Kurzzeichen, Raster.
 * Reine Rechenregeln, keine Grafik.
 */
import type { Asset, ProjectItem } from './catalog';

/** Raster beim Ziehen (mm) */
export const GRID_STEPS = [10, 25, 50, 100, 250, 500, 1000] as const;

/** Kurzzeichen-Vorsilbe eines Assets: eigenes Kurzzeichen, sonst das Typ-Kürzel */
export function kurzPrefix(a: Pick<Asset, 'kurz' | 'type'> | undefined): string {
  return a?.kurz?.trim() || a?.type || 'E';
}

/**
 * Erlaubte Schreibweise für Kurzzeichen: 1–6 Buchstaben, Groß-/Kleinschreibung bleibt genau wie eingegeben
 * (genormte Kurzzeichen wie Se, Zv). Keine Ziffern, die Nummer in der Anlage kommt automatisch.
 */
export function normalizeKurz(raw: string): string {
  return raw.replace(/[^A-Za-zÄÖÜäöüß]/g, '').slice(0, 6);
}

/**
 * Kurzzeichen aller Positionen, z. B. RT1, RT2, MA1.
 * Gezählt wird je Vorsilbe in der Reihenfolge der Positionen; wird eine gelöscht, rücken die folgenden nach.
 * 0.120: Kurzzeichen von Hand (`ProjectItem.tag`, z. B. „Ar7“) bleibt stehen; die Automatik überspringt
 * Nummern, die schon vergeben sind.
 * 0.228 (Basti): die folgenden automatischen Kurzzeichen derselben Vorsilbe zählen ab der Nummer von Hand weiter
 * (RT1, [RT5 von Hand], RT6, RT7 …) – wie bei den Positionsnummern. Kleinere Nummer von Hand (z. B. RT4 → RT2):
 * die anderen rücken aus, es gibt kein Kurzzeichen doppelt.
 */
export function itemLabels(items: ProjectItem[], byId: Map<string, Asset>): Map<string, string> {
  const used = new Set(items.map((it) => it.tag?.trim()).filter((t): t is string => !!t).map((t) => t.toLowerCase()));
  const count = new Map<string, number>();
  const out = new Map<string, string>();
  for (const it of items) {
    const own = it.tag?.trim();
    if (own) {
      out.set(it.uid, own);
      const m = /^(.*?)(\d+)$/.exec(own);
      if (m) { const k = m[1].toLowerCase(); count.set(k, Math.max(count.get(k) ?? 0, Number(m[2]))); }
      continue;
    }
    const p = kurzPrefix(byId.get(it.assetId));
    const k = p.toLowerCase();
    let n = (count.get(k) ?? 0) + 1;
    while (used.has(`${k}${n}`)) n++;
    count.set(k, n);
    used.add(`${k}${n}`);
    out.set(it.uid, `${p}${n}`);
  }
  return out;
}

/** 0.120: Kurzzeichen von Hand bereinigen: Buchstaben, Ziffern, „-“ „_“ „.“, höchstens 12 Zeichen. Leer = automatisch */
export function normalizeTag(raw: string): string {
  return raw.replace(/\s+/g, '').replace(/[^A-Za-z0-9ÄÖÜäöüß\-_.]/g, '').slice(0, 12);
}

/** Wert auf das Raster runden (Raster ≤ 0 = auf 1 mm) */
export function snapTo(v: number, step: number): number {
  const s = step > 0 ? step : 1;
  return Math.round(v / s) * s;
}

/** Drehung auf 0 … 359 bringen */
export const normRot = (r: number) => ((Math.round(r) % 360) + 360) % 360;
