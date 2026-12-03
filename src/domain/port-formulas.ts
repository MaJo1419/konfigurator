import { evalFormula } from './generators/pa';
import type { Port, PortDef, V3 } from './ports';

/**
 * 0.391 (Basti): grüne Punkte mit Formeln aus Punktnamen, z. B. Y = „Vorne + 500“ statt 3900.
 * Ein Name steht in jedem Feld für den Wert DIESER Achse des Punkts: im Y-Feld ist „Vorne“ das Y von Vorne,
 * im X-Feld das X von Vorne. Erlaubt: + − × ÷ und Klammern (wie bei den PA-Formeln).
 * Namen: die automatischen Punkte (Vorne, Links, Rechts, Oben, Unten), YE (auch „Hinten“), Solid-Edge-Punkte
 * und die grünen Punkte darüber in der Liste. Ungültige Formel oder unbekannter Name = die gespeicherte Zahl bleibt.
 */
export function resolvePortFormulas(defs: PortDef[] | undefined, base: Port[]): PortDef[] | undefined {
  if (!defs?.some((p) => p.f?.some(Boolean))) return defs;
  const known = new Map<string, V3>();
  const add = (name: string, pos: V3) => { const k = name.trim().toLowerCase(); if (k && !known.has(k)) known.set(k, pos); };
  for (const p of base) {
    add(p.name, p.pos);
    if (p.source === 'ins') add('hinten', p.pos); // YE ersetzt den automatischen Punkt „Hinten“
  }
  return defs.map((p) => {
    let out = p;
    if (p.f?.some(Boolean)) {
      const pos = p.pos.map((n, k) => {
        const t = p.f![k];
        if (!t) return n;
        const names = Object.fromEntries([...known].map(([name, v]) => [name, v[k]]));
        const v = evalFormula(t, names);
        return Number.isFinite(v) ? Math.round(v * 10) / 10 + 0 : n;
      }) as V3;
      out = { ...p, pos };
    }
    add(out.name, out.pos); // spätere Punkte dürfen sich auf diesen beziehen
    return out;
  });
}

