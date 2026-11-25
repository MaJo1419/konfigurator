/**
 * Bereiche (0.046): platzierte Maschinen einer Anlage in Bereiche einteilen, z. B. 010–030 „Zuführung“.
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 *
 * Regeln (Basti, 2026-11-10):
 *  - Ein Bereich hat einen Namen (frei, Text) und eine Farbe (frei wählbar, mehrere Bereiche dürfen dieselbe haben).
 *    Ohne Namen heißt er „Bereich 1“, „Bereich 2“ … (nach Reihenfolge in der Liste).
 *  - Eine Maschine wird nur umgehängt: sie bleibt in der Anlage stehen, Positionsnummern ändern sich nicht.
 *    Ein Bereich darf deshalb auch nicht am Stück sein (z. B. 040–080, 100).
 *  - Gibt es keinen Bereich, ist die Positionsliste wie bisher (keine Überschriften).
 *  - Leere Bereiche verschwinden von selbst.
 */
import type { ProjectItem } from './catalog';

export interface Area {
  id: string;
  /** frei eingegebener Name; leer = „Bereich N“ */
  name?: string;
  /** Farbe als #rrggbb */
  color: string;
}

/**
 * Vorschlagsfarben (0.076, Basti): 12 klar unterscheidbare Farben inkl. Schwarz.
 * Reihenfolge = Reihenfolge für neue Bereiche (Schwarz/Grau erst zum Schluss).
 */
export const AREA_COLOR_NAMES: [string, string][] = [
  ['#2563eb', 'Blau'], ['#dc2626', 'Rot'], ['#16a34a', 'Grün'], ['#eab308', 'Gelb'], ['#7c3aed', 'Violett'], ['#ea580c', 'Orange'],
  ['#0891b2', 'Türkis'], ['#db2777', 'Pink'], ['#92400e', 'Braun'], ['#84cc16', 'Hellgrün'], ['#64748b', 'Grau'], ['#111111', 'Schwarz'],
];
export const AREA_COLORS = AREA_COLOR_NAMES.map(([c]) => c);

/** nächste noch nicht benutzte Vorschlagsfarbe (sind alle vergeben, geht es von vorne los) */
export function nextColor(areas: Area[]): string {
  const used = new Set(areas.map((a) => a.color.toLowerCase()));
  return AREA_COLORS.find((c) => !used.has(c)) ?? AREA_COLORS[areas.length % AREA_COLORS.length];
}

export const isColor = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

export interface AreaGroup {
  area: Area;
  /** 1, 2, 3 … in Reihenfolge der Liste */
  index: number;
  /** Name oder „Bereich N“ */
  title: string;
  /** Positionen in Listen-Reihenfolge */
  uids: string[];
  /** zusammenhängende Stücke (in Listen-Reihenfolge), z. B. [[040…080], [100]] */
  runs: string[][];
}

/**
 * Bereich jeder Position: eigener Bereich, sonst der der Position davor, sonst der erste Bereich.
 * Ohne Bereiche: leere Zuordnung.
 */
export function areaOf(items: ProjectItem[], areas: Area[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!areas.length) return out;
  const ids = new Set(areas.map((a) => a.id));
  let last = areas[0].id;
  for (const it of items) {
    const a = it.area && ids.has(it.area) ? it.area : last;
    out.set(it.uid, a);
    last = a;
  }
  return out;
}

/** Bereiche mit ihren Positionen, sortiert nach der ersten Position; leere Bereiche fallen weg */
export function areaGroups(items: ProjectItem[], areas: Area[]): AreaGroup[] {
  const of = areaOf(items, areas);
  if (!of.size) return [];
  const byId = new Map(areas.map((a) => [a.id, a]));
  const groups = new Map<string, AreaGroup>();
  let prev: string | null = null;
  for (const it of items) {
    const id = of.get(it.uid)!;
    let g = groups.get(id);
    if (!g) { g = { area: byId.get(id)!, index: 0, title: '', uids: [], runs: [] }; groups.set(id, g); }
    g.uids.push(it.uid);
    if (prev === id) g.runs[g.runs.length - 1].push(it.uid); else g.runs.push([it.uid]);
    prev = id;
  }
  return [...groups.values()].map((g, i) => ({ ...g, index: i + 1, title: g.area.name?.trim() || `Bereich ${i + 1}` }));
}

/** Positionsspanne, z. B. „040–080, 100“ (aus den Positionsnummern) */
export function rangeText(g: AreaGroup, pos: (uid: string) => string | undefined): string {
  return g.runs.map((r) => {
    const a = pos(r[0]) ?? '?', b = pos(r[r.length - 1]) ?? '?';
    return a === b ? a : `${a}–${b}`;
  }).join(', ');
}

export interface AreaState { items: ProjectItem[]; areas: Area[] }

/** Jede Position bekommt ihren Bereich fest gespeichert, leere Bereiche fallen weg; ohne Bereiche wird alles gelöscht */
export function normalizeAreas(s: AreaState): AreaState {
  if (!s.areas.length) {
    return { items: s.items.map((it) => { if (it.area === undefined) return it; const { area: _, ...rest } = it; return rest; }), areas: [] };
  }
  const of = areaOf(s.items, s.areas);
  const used = new Set(of.values());
  return {
    items: s.items.map((it) => (it.area === of.get(it.uid) ? it : { ...it, area: of.get(it.uid) })),
    areas: s.areas.filter((a) => used.has(a.id)),
  };
}

/**
 * Neuer Bereich ab Position `uid`: diese und alle folgenden Positionen ihres Bereichs kommen in den neuen.
 * Gibt es noch gar keinen Bereich, entstehen zwei: alles davor (Bereich 1) und ab hier (Bereich 2).
 */
export function splitAt(s: AreaState, uid: string, newId: () => string): AreaState {
  const i = s.items.findIndex((x) => x.uid === uid);
  if (i < 0) return s;
  let areas = s.areas;
  if (!areas.length) {
    const first: Area = { id: newId(), color: nextColor([]) };
    areas = [first];
  }
  const of = areaOf(s.items, areas);
  const from = of.get(uid)!;
  const fresh: Area = { id: newId(), color: nextColor(areas) };
  const at = areas.findIndex((a) => a.id === from);
  return normalizeAreas({
    items: s.items.map((it, k) => ({ ...it, area: k >= i && of.get(it.uid) === from ? fresh.id : of.get(it.uid) })),
    areas: [...areas.slice(0, at + 1), fresh, ...areas.slice(at + 1)],
  });
}

/** Position in einen anderen Bereich hängen (sie bleibt in der Anlage stehen); `to` = null legt einen neuen Bereich an */
export function moveToArea(s: AreaState, uid: string, to: string | null, newId: () => string): AreaState {
  const of = areaOf(s.items, s.areas);
  let areas = s.areas;
  let target = to;
  if (!target) {
    if (!areas.length) areas = [{ id: newId(), color: nextColor([]) }];
    const fresh: Area = { id: newId(), color: nextColor(areas) };
    areas = [...areas, fresh];
    target = fresh.id;
  }
  const of2 = areas === s.areas ? of : areaOf(s.items, areas);
  return normalizeAreas({ items: s.items.map((it) => ({ ...it, area: it.uid === uid ? target! : of2.get(it.uid) })), areas });
}

/** 0.298 (Basti): mehrere Positionen auf einmal in einen Bereich (to = null: neuer Bereich nur für diese) */
export function moveManyToArea(s: AreaState, uids: string[], to: string | null, newId: () => string): AreaState {
  const set = new Set(uids);
  let areas = s.areas;
  let target = to;
  if (!target) {
    if (!areas.length) areas = [{ id: newId(), color: nextColor([]) }];
    const fresh: Area = { id: newId(), color: nextColor(areas) };
    areas = [...areas, fresh];
    target = fresh.id;
  }
  const of = areaOf(s.items, areas);
  return normalizeAreas({ items: s.items.map((it) => ({ ...it, area: set.has(it.uid) ? target! : of.get(it.uid) })), areas });
}

/** Bereich auflösen: seine Positionen kommen in den Bereich davor (beim ersten: in den danach) */
export function dissolveArea(s: AreaState, id: string): AreaState {
  const groups = areaGroups(s.items, s.areas);
  const k = groups.findIndex((g) => g.area.id === id);
  if (k < 0) return s;
  if (groups.length <= 1) return normalizeAreas({ items: s.items, areas: [] });
  const into = groups[k > 0 ? k - 1 : 1].area.id;
  const of = areaOf(s.items, s.areas);
  return normalizeAreas({
    items: s.items.map((it) => ({ ...it, area: of.get(it.uid) === id ? into : of.get(it.uid) })),
    areas: s.areas.filter((a) => a.id !== id),
  });
}

/** Name oder Farbe ändern */
export function editArea(s: AreaState, id: string, patch: Partial<Pick<Area, 'name' | 'color'>>): AreaState {
  return {
    items: s.items,
    areas: s.areas.map((a) => {
      if (a.id !== id) return a;
      const next = { ...a, ...patch };
      if (!next.name?.trim()) delete next.name; else next.name = next.name.trim();
      return next;
    }),
  };
}
