/**
 * 0.356 (Basti, 2026-12-01): Teile spiegeln („Spiegel-Variante“).
 *
 * Anders als „Linie spiegeln“ (0.338, nur ein Abbild der ganzen Linie) werden hier einzelne Maschinen gespiegelt,
 * und die Spiegelung ist eine ECHTE Position der Anlage:
 *  - Gespiegelt wird an Ort und Stelle: Spiegelachse = Förderachse (Y) der ersten markierten Maschine
 *    durch ihren Nullpunkt. Der Aufbau wechselt die Seite, die Maschine bleibt in der Linie.
 *  - Gibt es im Katalog das Gegenstück (gleicher Name, andere WW-Seite WWR ↔ WWL), wird es genommen –
 *    dann stimmen Angebot und Preis. Sonst wird nur das 3D-Modell gespiegelt (`ProjectItem.flip`).
 *  - Jede gespiegelte Position steht in der Positionsliste direkt hinter ihrem Ursprung (`twin.of`).
 *  - Umschalter je Variante: nur Ursprung / nur Spiegelung / beide. Die nicht gezeigte Seite zählt nirgends
 *    (3D, Angebot, Summe). Nummer und Kurzzeichen kommen immer vom Ursprung; bei „beide“ bekommt die
 *    Spiegelung dieselbe Nummer mit Strich (030′), im Angebot zählt dann nur der Ursprung.
 *  - „Ursprung ersetzen“: Ursprung wird gelöscht, die Spiegelung übernimmt Nummer, Kurzzeichen, Bereich.
 *  - Animation/Stammweg bleibt unberührt (Bearbeitung, Drehung, Abtransport stellt man von Hand um).
 *
 * Reine Rechenregeln, keine Grafik. Welt in mm, Z oben, Y = Förderrichtung.
 */
import type { Asset, Placement, ProjectItem } from './catalog';
import { withParents } from './chain';

export type TwinShow = 'orig' | 'mirror' | 'both';
export const TWIN_SHOWS: { id: TwinShow; label: string; title: string }[] = [
  { id: 'orig', label: 'Ursprung', title: 'Nur den Ursprung zeigen – die Spiegelung zählt nicht' },
  { id: 'mirror', label: 'Spiegelung', title: 'Nur die Spiegelung zeigen – sie bekommt Nummer und Kurzzeichen des Ursprungs' },
  { id: 'both', label: 'Beide', title: 'Beide zeigen (zum Vergleichen) – im Angebot zählt nur der Ursprung' },
];

/** eine Spiegel-Variante (Project.twins) */
export interface TwinSet {
  id: string;
  /** eigener Name (leer = Spiegel-Variante N) */
  name?: string;
  show: TwinShow;
}

/** an einer Position: gehört zu einer Spiegel-Variante */
export interface ItemTwin {
  /** id der Variante (Project.twins) */
  set: string;
  /** nur an der Spiegelung: uid des Ursprungs */
  of?: string;
  /**
   * aus dem Umschalter abgeleitet (damit Liste, 3D und Angebot ohne die Variante auskommen):
   * fehlt = zählt normal, 'ghost' = sichtbar, zählt aber nicht (Spiegelung bei „beide“), 'off' = nicht gezeigt, zählt nicht
   */
  mode?: 'ghost' | 'off';
}

/** Strich hinter Nummer/Kurzzeichen der Spiegelung bei „beide“ */
export const TWIN_MARK = '′';

export const twinSetName = (list: TwinSet[], id: string): string =>
  list.find((s) => s.id === id)?.name?.trim() || `Spiegel-Variante ${Math.max(1, list.findIndex((s) => s.id === id) + 1)}`;

/** gültige Paare: Spiegelung → Ursprung (beide da, gleiche Variante) */
export function twinOrigins(items: Pick<ProjectItem, 'uid' | 'twin'>[]): Map<string, string> {
  const byUid = new Map(items.map((x) => [x.uid, x]));
  const out = new Map<string, string>();
  for (const it of items) {
    const t = it.twin;
    if (!t?.of || t.of === it.uid) continue;
    const o = byUid.get(t.of);
    if (o?.twin?.set === t.set && !o.twin.of) out.set(it.uid, t.of);
  }
  return out;
}

/** Zustand je Position einer gültigen Variante (fehlt = normale Position) */
export interface TwinState { set: string; mirror: boolean; partner: string; mode?: 'ghost' | 'off' }
export function twinStates(items: Pick<ProjectItem, 'uid' | 'twin'>[]): Map<string, TwinState> {
  const byUid = new Map(items.map((x) => [x.uid, x]));
  const out = new Map<string, TwinState>();
  for (const [m, o] of twinOrigins(items)) {
    const mi = byUid.get(m)!, oi = byUid.get(o)!;
    out.set(m, { set: mi.twin!.set, mirror: true, partner: o, mode: mi.twin!.mode });
    // ein Ursprung hat genau eine Spiegelung je Variante; der erste Treffer zählt
    if (!out.has(o)) out.set(o, { set: oi.twin!.set, mirror: false, partner: m, mode: oi.twin!.mode });
  }
  return out;
}

/** zählt die Position (Angebot, Summe, Stückliste)? */
export const twinCounts = (st: TwinState | undefined) => !st?.mode;
/** im 3D gezeigt? (ohne den eigenen Haken „in 3D zeigen“) */
export const twinShown = (st: TwinState | undefined) => st?.mode !== 'off';

/** Modus einer Seite für den Umschalter */
export function modeFor(show: TwinShow, mirror: boolean): ItemTwin['mode'] {
  if (show === 'orig') return mirror ? 'off' : undefined;
  if (show === 'mirror') return mirror ? undefined : 'off';
  return mirror ? 'ghost' : undefined;
}

/** Umschalter setzen: Modus an allen Positionen der Variante nachziehen */
export function applyTwinShow<T extends Pick<ProjectItem, 'twin'>>(items: T[], set: string, show: TwinShow): T[] {
  return items.map((it) => {
    if (it.twin?.set !== set) return it;
    const mode = modeFor(show, !!it.twin.of);
    if (it.twin.mode === mode) return it;
    const twin: ItemTwin = { set, ...(it.twin.of ? { of: it.twin.of } : {}), ...(mode ? { mode } : {}) };
    return { ...it, twin };
  });
}

/** Gegenstück im Katalog: gleicher Name (ohne Groß/klein), gleiches Kurzzeichen/Typ, andere WW-Seite */
export function wwCounterpart(a: Pick<Asset, 'id' | 'name' | 'kurz' | 'type' | 'wwSeite'>, assets: Iterable<Asset>): Asset | undefined {
  if (!a.wwSeite) return undefined;
  const other = a.wwSeite === 'WWR' ? 'WWL' : 'WWR';
  const norm = (s?: string) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const b of assets) {
    if (b.id === a.id || b.wwSeite !== other || norm(b.name) !== norm(a.name)) continue;
    if (norm(b.kurz) !== norm(a.kurz) || norm(b.type) !== norm(a.type)) continue;
    return b;
  }
  return undefined;
}

const r1 = (v: number) => Math.round(v * 10) / 10 + 0;
const nRot = (r: number) => ((Math.round(r) % 360) + 360) % 360;

/**
 * Lage gespiegelt an der Förderachse einer Maschine (`axis` = deren Lage: Achse durch ihren Nullpunkt in ihrer Y-Richtung).
 * Die Drehung wird so gewählt, dass zusammen mit einem in X gespiegelten Modell genau das Spiegelbild entsteht.
 */
export function mirrorPlace(p: Placement, axis: Placement): Placement {
  const a = ((nRot(axis.rot) + 90) * Math.PI) / 180;
  const d = [Math.cos(a), Math.sin(a)];
  const v = [p.x - axis.x, p.y - axis.y];
  const s = 2 * (v[0] * d[0] + v[1] * d[1]);
  return { x: r1(axis.x + s * d[0] - v[0]), y: r1(axis.y + s * d[1] - v[1]), z: p.z, rot: nRot(2 * axis.rot - p.rot) };
}

/** automatische Punkte „Links“/„Rechts“ tauschen (bei gespiegelten Maschinen liegen sie auf der anderen Seite) */
export const swapLR = (name: string | undefined): string | undefined =>
  name === 'Links' ? 'Rechts' : name === 'Rechts' ? 'Links' : name;

/**
 * Markierte Positionen spiegeln: hinter jeden Ursprung kommt seine Spiegelung (neue Position).
 * Ursprünge, die schon gespiegelt sind (oder selbst Spiegelungen), werden übergangen.
 * Ergebnis null = nichts zu spiegeln.
 */
export function makeTwins(
  items: ProjectItem[],
  uids: string[],
  o: {
    set: string; show: TwinShow; byId: Map<string, Asset>; newUid(): string;
    /** NGO/Generator-Kopie für das Gegenstück (wie beim Tauschen), Maße des Ursprungs bleiben */
    copyFor?(other: Asset): Pick<ProjectItem, 'ngo' | 'gen'>;
  },
): { items: ProjectItem[]; count: number; swapped: number } | null {
  const states = twinStates(items);
  const pick = new Set(uids.filter((u) => !states.has(u)));
  const list = withParents(items).filter((x) => pick.has(x.uid) && x.place && o.byId.has(x.assetId));
  if (!list.length) return null;
  // Fix 0.360 (Basti): Spiegelachse = Förderachse der Maschine, an der die erste markierte hängt (z. B. Querförderer
  // an der Rollbahn → wechselt auf die andere Seite der Rollbahn). Hängt sie an nichts, ihre eigene Achse.
  const byUid = new Map(withParents(items).map((x) => [x.uid, x]));
  const host = list[0].parent && !pick.has(list[0].parent) ? byUid.get(list[0].parent) : undefined;
  const axis = host?.place ?? list[0].place!;
  const map = new Map<string, string>(list.map((x) => [x.uid, o.newUid()]));
  let swapped = 0;
  const out: ProjectItem[] = [];
  for (const it of withParents(items)) {
    const nu = map.get(it.uid);
    if (!nu) { out.push(it); continue; }
    out.push({ ...it, twin: { set: o.set, ...(modeFor(o.show, false) ? { mode: modeFor(o.show, false) } : {}) } });
    const a = o.byId.get(it.assetId)!;
    // Geometrie des Ursprungs = Asset (gespiegelt, wenn flip). Spiegelbild: Gegenstück ungespiegelt, sonst das eigene gespiegelt.
    const other = !it.flip ? wwCounterpart(a, o.byId.values()) : undefined;
    const mode = modeFor(o.show, true);
    const parent = it.parent && map.has(it.parent) ? map.get(it.parent)! : it.parent;
    const m: ProjectItem = {
      uid: nu,
      assetId: other ? other.id : it.assetId,
      selections: { ...it.selections },
      place: mirrorPlace(it.place!, axis),
      parent: parent ?? null,
      twin: { set: o.set, of: it.uid, ...(mode ? { mode } : {}) },
    };
    // gespiegelt hängt sie am anderen seitlichen Punkt (Links ↔ Rechts) – am Spiegel-Vorgänger wie am gemeinsamen Vorgänger
    if (it.parentPort) m.parentPort = swapLR(it.parentPort);
    if (other) {
      swapped++;
      const c = o.copyFor?.(other) ?? {};
      if (c.ngo) m.ngo = c.ngo;
      if (c.gen) m.gen = it.gen ? { ...structuredClone(it.gen), cfg: c.gen.cfg, at: c.gen.at } : c.gen;
    } else {
      if (it.ngo) m.ngo = structuredClone(it.ngo);
      if (it.gen) m.gen = structuredClone(it.gen);
      if (!it.flip) m.flip = true;
    }
    if (it.area) m.area = it.area;
    if (it.glass) m.glass = true;
    if (it.fixed) m.fixed = true;
    if (it.free) m.free = true;
    out.push(m);
  }
  return { items: out, count: map.size, swapped };
}

/**
 * „Ursprung ersetzen“: die Ursprünge der Variante werden gelöscht, ihre Spiegelungen übernehmen Nummer,
 * Kurzzeichen, Bereich, Fixierung und Maschinengruppe. Wer am Ursprung hing, hängt jetzt an der Spiegelung.
 */
export function replaceOrigins(items: ProjectItem[], set: string): ProjectItem[] {
  const base = withParents(items);
  const pairs = [...twinOrigins(base)].filter(([m]) => base.find((x) => x.uid === m)?.twin?.set === set);
  const toMirror = new Map(pairs.map(([m, o]) => [o, m]));
  const byUid = new Map(base.map((x) => [x.uid, x]));
  const out: ProjectItem[] = [];
  for (const it of base) {
    if (toMirror.has(it.uid)) continue;
    let x = it;
    if (x.twin?.set === set) {
      const o = x.twin.of ? byUid.get(x.twin.of) : undefined;
      const { twin: _t, pos: _p, tag: _g, optTags: _o, area: _a, groupRun: _r, fixed: _f, free: _fr, ...rest } = x;
      x = { ...rest } as ProjectItem;
      if (o) {
        if (o.pos) x.pos = o.pos;
        if (o.tag) x.tag = o.tag;
        if (o.optTags) x.optTags = { ...o.optTags };
        if (o.area) x.area = o.area;
        if (o.groupRun) x.groupRun = o.groupRun;
        if (o.fixed) x.fixed = true;
        if (o.free) x.free = true;
      }
    }
    if (x.parent && toMirror.has(x.parent)) {
      x = { ...x, parent: toMirror.get(x.parent)!, ...(x.parentPort ? { parentPort: swapLR(x.parentPort) } : {}) };
    }
    out.push(x);
  }
  return out;
}

/** „Spiegelung verwerfen“: Spiegelungen der Variante löschen, die Ursprünge bleiben als normale Positionen */
export function dropMirrors(items: ProjectItem[], set: string): ProjectItem[] {
  const base = withParents(items);
  const back = new Map<string, string>();
  for (const it of base) if (it.twin?.set === set && it.twin.of) back.set(it.uid, it.twin.of);
  return base.filter((x) => !back.has(x.uid)).map((x) => {
    let y = x;
    if (y.twin?.set === set) { const { twin: _t, ...rest } = y; y = rest as ProjectItem; }
    if (y.parent && back.has(y.parent)) y = { ...y, parent: back.get(y.parent)!, ...(y.parentPort ? { parentPort: swapLR(y.parentPort) } : {}) };
    return y;
  });
}

/** Varianten ohne Positionen entfernen, Namen säubern */
export function cleanTwinSets(sets: TwinSet[] | undefined, items: Pick<ProjectItem, 'uid' | 'twin'>[]): TwinSet[] {
  const used = new Set([...twinStates(items).values()].map((x) => x.set));
  return (sets ?? []).filter((s) => used.has(s.id)).map((s) => {
    const out: TwinSet = { id: s.id, show: s.show === 'mirror' || s.show === 'both' ? s.show : 'orig' };
    if (s.name?.trim()) out.name = s.name.trim();
    return out;
  });
}

/**
 * Sichtbarkeit je Variante in einer Zeichnungsansicht: welche Positionen zusätzlich zeigen (`on`, im 3D gerade
 * nicht gezeigt) und welche ausblenden (`off`). `choice` = Wahl der Ansicht je Variante (fehlt = wie im 3D).
 */
export function twinViewOverride(items: Pick<ProjectItem, 'uid' | 'twin'>[], sets: TwinSet[], choice: Record<string, TwinShow> | undefined): { on: string[]; off: string[] } {
  const on: string[] = [], off: string[] = [];
  if (!choice) return { on, off };
  const states = twinStates(items);
  for (const [uid, st] of states) {
    const set = sets.find((s) => s.id === st.set);
    const want = choice[st.set];
    if (!set || !want || want === set.show) continue;
    const now = modeFor(set.show, st.mirror) !== 'off';
    const then = modeFor(want, st.mirror) !== 'off';
    if (then && !now) on.push(uid);
    if (!then && now) off.push(uid);
  }
  return { on, off };
}

/**
 * Varianten mit gültigen Paaren, in Reihenfolge der Positionsliste. Name/Umschalter aus `sets`; fehlt der Eintrag
 * (z. B. nach Rückgängig), wird der Umschalter aus den Positionen abgeleitet.
 */
export function activeTwinSets(sets: TwinSet[] | undefined, items: Pick<ProjectItem, 'uid' | 'twin'>[]): TwinSet[] {
  const out: TwinSet[] = [];
  const seen = new Set<string>();
  const states = twinStates(items);
  for (const it of items) {
    const st = states.get(it.uid);
    if (!st || seen.has(st.set)) continue;
    seen.add(st.set);
    const own = sets?.find((s) => s.id === st.set);
    if (own) { out.push(own); continue; }
    const mir = [...states.values()].find((x) => x.set === st.set && x.mirror);
    out.push({ id: st.set, show: mir?.mode === 'ghost' ? 'both' : mir?.mode === 'off' ? 'orig' : 'mirror' });
  }
  return out;
}
