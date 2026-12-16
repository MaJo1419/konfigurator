/**
 * 0.328 (Basti): eigene, noch nicht gespeicherte Änderungen mit einem neueren Stand vom Server zusammenführen,
 * statt diesen beim Speichern zu überschreiben (z. B. Anlage in zwei Fenstern offen, Stand aus dem Offline-Speicher).
 *
 * Dreiwege-Vergleich: `base` = letzter Stand, den diese Seite vom Server kannte, `local` = eigener Stand,
 * `remote` = neuer Stand vom Server. Je Position (uid) und je übrigem Feld der Anlage gilt:
 * selbst geändert → eigener Wert, sonst der Wert vom Server.
 */
import type { Project } from './catalog';

/** JSON mit sortierten Schlüsseln (Firestore liefert die Felder nicht in der geschriebenen Reihenfolge) */
export const stableJson = (v: unknown): string => JSON.stringify(v ?? null, (_k, x: unknown) =>
  (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : x));

const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);

type Item = Project['items'][number];

function mergeItems(base: Item[], local: Item[], remote: Item[]): Item[] {
  const b = new Map(base.map((x) => [x.uid, x]));
  const r = new Map(remote.map((x) => [x.uid, x]));
  const l = new Set(local.map((x) => x.uid));
  const out: Item[] = [];
  for (const it of local) {
    const was = b.get(it.uid), now = r.get(it.uid);
    if (!was) { out.push(it); continue; } // selbst neu angelegt
    const mine = !same(it, was);
    if (!now) { if (mine) out.push(it); continue; } // anderswo gelöscht – nur behalten, wenn hier geändert
    out.push(mine ? it : now);
  }
  // anderswo neu angelegt (hier nie gesehen) → dazu; hier gelöscht → bleibt weg
  for (const it of remote) if (!l.has(it.uid) && !b.has(it.uid)) out.push(it);
  return out;
}

export function mergeProject(base: Project, local: Project, remote: Project): Project {
  const out: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);
  const B = base as unknown as Record<string, unknown>, L = local as unknown as Record<string, unknown>, R = remote as unknown as Record<string, unknown>;
  for (const k of keys) {
    if (k === 'items' || k === 'frozen' || k === 'frozenParts' || k === 'reviewed') continue;
    const v = same(L[k], B[k]) ? R[k] : L[k];
    if (v !== undefined) out[k] = v;
  }
  // 0.400: eingefrorene Katalog-Stände je Asset zusammenführen
  // 0.465: ebenso die eingefrorenen Bausteine
  for (const k of ['frozen', 'frozenParts', 'reviewed'] as const) {
    const bm = (base[k] ?? {}) as Record<string, unknown>, lm = (local[k] ?? {}) as Record<string, unknown>, rm = (remote[k] ?? {}) as Record<string, unknown>;
    const fk = new Set([...Object.keys(bm), ...Object.keys(lm), ...Object.keys(rm)]);
    if (!fk.size) continue;
    const fr: Record<string, unknown> = {};
    for (const id of fk) {
      const v = same(lm[id], bm[id]) ? rm[id] : lm[id];
      if (v !== undefined) fr[id] = v;
    }
    out[k] = fr;
  }
  out.items = mergeItems(base.items ?? [], local.items ?? [], remote.items ?? []);
  return out as unknown as Project;
}
