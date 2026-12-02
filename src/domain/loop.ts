/**
 * Rundlaufanlagen (Basti, 01.12.2026) – Schritt A: der Kreis im 3D.
 *
 * Der Stamm geht an einer frei gewählten Stelle seitlich aus der Linie (Abzweig = ein Element mit einem zweiten Nachfolger),
 * fährt über beliebige Elemente zurück (Querförderer, Rückführband …) und kommt an einer frei gewählten Stelle wieder rein.
 * Das letzte Element des Rückwegs („Schließer“) merkt sich, wo der Stamm wieder reinkommt (`ProjectItem.loopTo`).
 *
 * Die Kette (domain/chain.ts) bleibt dabei ein Baum ohne Kreis: Die Verbindung zurück ist nur eine Angabe, kein Vorgänger.
 * So wandern beim Verschieben weiter nur die Nachfolger mit, und nichts dreht sich im Kreis.
 *
 * Rückweg = der Schließer und seine Vorgänger bis zum Abzweig (erstes Element nach oben mit mehr als einem Nachfolger).
 * Reine Rechenregeln, keine Grafik.
 */
import type { Asset, ProjectItem } from './catalog';
import { chainParents } from './chain';

type LoopItem = Pick<ProjectItem, 'uid' | 'parent' | 'loopTo' | 'loopFrom'>;

export interface Loop {
  /** letztes Element des Rückwegs – hier ist „Schleife schließen“ eingestellt */
  closer: string;
  /** hier kommt der Stamm wieder in die Linie */
  target: string;
  /** hier geht der Stamm raus (Element mit dem zweiten Nachfolger); null = kein Abzweig gefunden */
  branch: string | null;
  /** Rückweg vom ersten Element nach dem Abzweig bis zum Schließer (in Fahrtrichtung) */
  members: string[];
}

/**
 * Rückweg eines Schließers: er selbst und seine Vorgänger bis (ohne) zum Abzweig, in Fahrtrichtung.
 * Abzweig = `from` (von Hand gewählt, muss ein Vorgänger sein), sonst das erste Element nach oben mit mehr als einem Nachfolger.
 */
export function loopPath(items: LoopItem[], closer: string, parents = chainParents(items), from?: string): { branch: string | null; members: string[] } {
  const kids = new Map<string, number>();
  for (const p of parents.values()) if (p) kids.set(p, (kids.get(p) ?? 0) + 1);
  const useFrom = !!from && loopAncestors(items, closer, parents).includes(from);
  const members: string[] = [];
  const seen = new Set<string>();
  let cur: string | null = closer;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    members.unshift(cur);
    const p: string | null = parents.get(cur) ?? null;
    if (!p) return { branch: null, members };
    if (useFrom ? p === from : (kids.get(p) ?? 0) > 1) return { branch: p, members };
    cur = p;
  }
  return { branch: null, members };
}

/**
 * Basti 02.12.: Vorgänger des Schließers (nächster zuerst) – zur Wahl „wo geht der Stamm raus?“, wenn kein Abzweig
 * zu erkennen ist (z. B. Linie hinter dem Abzweig noch nicht angedockt).
 */
export function loopAncestors(items: LoopItem[], closer: string, parents = chainParents(items)): string[] {
  const out: string[] = [];
  const seen = new Set<string>([closer]);
  for (let p = parents.get(closer) ?? null; p && !seen.has(p); p = parents.get(p) ?? null) { seen.add(p); out.push(p); }
  return out;
}

/**
 * Alle gültigen Kreise der Anlage. Ungültig (wird ignoriert): Ziel gelöscht, Ziel = Schließer selbst oder liegt auf dem
 * eigenen Rückweg, oder kein Abzweig (dann wäre der ganze Anfang der Linie „Rückweg“).
 */
export function loops(items: LoopItem[]): Loop[] {
  const uids = new Set(items.map((i) => i.uid));
  const parents = chainParents(items);
  const out: Loop[] = [];
  for (const it of items) {
    const t = it.loopTo;
    if (!t || t === it.uid || !uids.has(t)) continue;
    const { branch, members } = loopPath(items, it.uid, parents, it.loopFrom);
    if (!branch || members.includes(t)) continue;
    out.push({ closer: it.uid, target: t, branch, members });
  }
  return out;
}

/** Alle Elemente, die zu einem Rückweg gehören – der gerade Stammweg (Animation) läuft an ihnen vorbei */
export function loopUids(items: LoopItem[]): Set<string> {
  return new Set(loops(items).flatMap((l) => l.members));
}

/** Kann `target` Ziel für den Schließer `closer` sein? (nicht er selbst, nicht auf dem eigenen Rückweg) */
export function loopTargets(items: LoopItem[], closer: string, from?: string): string[] {
  const { branch, members } = loopPath(items, closer, undefined, from);
  if (!branch) return [];
  const own = new Set(members);
  return items.map((i) => i.uid).filter((u) => !own.has(u));
}

// ---------- Förderart und Tempo ----------

export type ConveyMode = 'laengs' | 'quer';
export const CONVEY_MODES: { id: ConveyMode; label: string; hint: string }[] = [
  { id: 'laengs', label: 'längs', hint: 'Stamm fährt in seiner Längsrichtung (Rollen, Band)' },
  { id: 'quer', label: 'quer', hint: 'Stamm wird seitlich geschoben und bleibt parallel zur Linie (Querförderer)' },
];

/** Förderer-Angaben – im Katalog als Vorschlag (Asset.conveyor), je Anlage überschreibbar (ProjectItem.conveyor) */
export interface Conveyor {
  mode?: ConveyMode;
  /** Tempo in m/min; fehlt = Vorschub der Linie */
  speed?: number;
}

export const asConveyMode = (v: unknown): ConveyMode | undefined => (v === 'laengs' || v === 'quer' ? v : undefined);

/** Tempo aus einem Eingabefeld: 0,1 … 1000 m/min, leer/ungültig = undefined */
export function readSpeed(raw: unknown): number | undefined {
  const s = String(raw ?? '').replace(',', '.').trim();
  const v = Number(s);
  return s && Number.isFinite(v) && v > 0 ? Math.min(1000, Math.round(v * 10) / 10) : undefined;
}

/** Bereinigt; leer = undefined (damit nichts Leeres gespeichert wird) */
export function cleanConveyor(v: Partial<Conveyor> | undefined | null): Conveyor | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const mode = asConveyMode(v.mode), speed = readSpeed(v.speed);
  return mode || speed ? { ...(mode ? { mode } : {}), ...(speed ? { speed } : {}) } : undefined;
}

/** Was gilt für diese Position: Anlage vor Katalog, Feld für Feld */
export function itemConveyor(it: Pick<ProjectItem, 'conveyor'>, a: Pick<Asset, 'conveyor'> | undefined): Conveyor {
  return { mode: it.conveyor?.mode ?? a?.conveyor?.mode, speed: it.conveyor?.speed ?? a?.conveyor?.speed };
}
