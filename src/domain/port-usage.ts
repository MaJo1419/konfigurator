import type { Project } from './catalog';
import { chainParents } from './chain';

/**
 * 0.232 (Basti): „Welche Maschine hängt wie oft an welchem Anschlusspunkt?“ – ausgezählt über ALLE gespeicherten Anlagen.
 * Quelle: jede Position einer Anlage merkt sich ihren Vorgänger (`parent`) und dessen Punkt (`parentPort`, z. B. „VZO“).
 * Daraus zählen wir je Punktname (über alle Maschinen) und je Maschine + Punkt. Keine eigenen Firestore-Lesevorgänge:
 * die Anlagen-Liste lädt die Seite ohnehin (Verkaufs-Infos), die offene Anlage zählt live mit.
 * Positionen ohne gespeicherten Punkt (sehr alte Anlagen) zählen nicht. Ausgeschaltete Positionen zählen mit.
 */
export interface PortUse { n: number; last: number }
export interface PortUsage {
  /** Punktname (klein) → Asset → Nutzung */
  byPort: Map<string, Map<string, PortUse>>;
  /** Vorgänger-Asset + Punktname → Asset → Nutzung */
  byHost: Map<string, Map<string, PortUse>>;
}

export const portUseKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const hostKey = (hostAssetId: string, port: string) => `${hostAssetId}\u0000${portUseKey(port)}`;

const bump = (m: Map<string, Map<string, PortUse>>, k: string, assetId: string, at: number) => {
  let inner = m.get(k);
  if (!inner) m.set(k, (inner = new Map()));
  const u = inner.get(assetId);
  if (u) { u.n++; u.last = Math.max(u.last, at); } else inner.set(assetId, { n: 1, last: at });
};

export const emptyUsage = (): PortUsage => ({ byPort: new Map(), byHost: new Map() });

/** Alle Anlagen auszählen (jede Anlage höchstens einmal, auch wenn sie doppelt in der Liste steht) */
export function countPortUsage(projects: Pick<Project, 'id' | 'items' | 'updatedAt'>[]): PortUsage {
  const out = emptyUsage();
  const seen = new Set<string>();
  for (const p of projects) {
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const items = p.items ?? [];
    const parents = chainParents(items);
    const byUid = new Map(items.map((i) => [i.uid, i]));
    for (const it of items) {
      const port = it.parentPort?.trim();
      const par = parents.get(it.uid);
      const host = par ? byUid.get(par) : undefined;
      if (!port || !host || !it.assetId) continue;
      bump(out.byPort, portUseKey(port), it.assetId, p.updatedAt ?? 0);
      bump(out.byHost, hostKey(host.assetId, port), it.assetId, p.updatedAt ?? 0);
    }
  }
  return out;
}

export interface UseScore { host: number; port: number; last: number }
const NONE: UseScore = { host: 0, port: 0, last: 0 };

export function useScore(u: PortUsage, hostAssetId: string | undefined, port: string, assetId: string): UseScore {
  const p = u.byPort.get(portUseKey(port))?.get(assetId);
  if (!p) return NONE;
  const h = hostAssetId ? u.byHost.get(hostKey(hostAssetId, port))?.get(assetId) : undefined;
  return { host: h?.n ?? 0, port: p.n, last: p.last };
}

/**
 * Sortierung „meistgenutzt zuerst“: erst wie oft genau an dieser Maschine + Punkt, dann wie oft an Punkten mit diesem Namen
 * (alle Maschinen), bei Gleichstand die zuletzt genutzte. Keine Daten → 0 (die bisherige Reihenfolge bleibt).
 */
export const byUse = (x: UseScore, y: UseScore): number => y.host - x.host || y.port - x.port || y.last - x.last;
