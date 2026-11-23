/**
 * Anschlusspunkte eines Assets: hier docken andere Elemente an.
 * Drei Quellen, alle gleichzeitig:
 *  - auto: Mitte jeder Seite der Außenmaße (vorne, hinten, links, rechts, oben, unten)
 *  - cad:  Koordinatensysteme aus Solid Edge, deren Name mit DOCK beginnt (Z-Achse zeigt nach außen)
 *  - hand: im Admin gesetzt (Lage in mm, Richtung)
 * Koordinaten wie überall: Asset-Koordinaten (Nullpunkt = Ursprung), mm, Y = Förderrichtung, Z oben.
 */
export type V3 = [number, number, number];
export type PortDir = 'vorne' | 'hinten' | 'links' | 'rechts' | 'oben' | 'unten';

export const PORT_DIRS: { id: PortDir; label: string; v: V3 }[] = [
  { id: 'vorne', label: 'Vorne (+Y, in Förderrichtung)', v: [0, 1, 0] },
  { id: 'hinten', label: 'Hinten (−Y)', v: [0, -1, 0] },
  { id: 'rechts', label: 'Rechts (+X)', v: [1, 0, 0] },
  { id: 'links', label: 'Links (−X)', v: [-1, 0, 0] },
  { id: 'oben', label: 'Oben (+Z)', v: [0, 0, 1] },
  { id: 'unten', label: 'Unten (−Z)', v: [0, 0, -1] },
];
const NAMES: Record<PortDir, string> = { vorne: 'Vorne', hinten: 'Hinten', rechts: 'Rechts', links: 'Links', oben: 'Oben', unten: 'Unten' };

/** Im Admin gesetzter Anschlusspunkt (gespeichert am Asset) */
export interface PortDef {
  name: string; pos: V3; dir: PortDir;
  /** freie Info (0.045), z. B. „unten“ oder „baut nach links“ – hilft bei gleichnamigen Punkten */
  info?: string;
  /** 0.124: feste Richtungsangaben zur Info (beliebig viele der sechs), z. B. [„links“, „unten“] */
  where?: PortDir[];
  /**
   * 0.109 (eigene PA): Formel je Achse X/Y/Z mit den Variablen der PA, z. B. „Länge“ oder „Länge / 2 + 50“.
   * Leer = die feste Zahl in `pos` gilt. Ausgerechnet wird je Position mit ihren Maßen.
   */
  f?: [string, string, string];
}

/** Anschlusspunkt, wie er gilt (aus einer der drei Quellen) */
export interface Port {
  name: string;
  /** ins = Einfügepunkt YE (orange) */
  source: 'auto' | 'cad' | 'hand' | 'ins';
  pos: V3;
  /** Richtung nach außen (Länge 1) */
  dir: V3;
  /** freie Info aus dem Admin (0.045), z. B. „unten“ */
  info?: string;
  /** 0.124: feste Richtungsangaben aus dem Admin */
  where?: PortDir[];
}

/** 0.124: Bezeichnungen der sechs festen Richtungen (wie im Admin) */
export const WHERE_LABEL: Record<PortDir, string> = { vorne: 'Vorne', hinten: 'Hinten', links: 'Links', rechts: 'Rechts', oben: 'Oben', unten: 'Unten' };
const WHERE_ORDER: PortDir[] = ['vorne', 'hinten', 'links', 'rechts', 'oben', 'unten'];

/** 0.124: ganze Info eines Punkts: feste Richtungen + Freitext, z. B. „Links, Unten · baut nach links“ */
export const portInfoText = (p: Pick<Port, 'info' | 'where'>): string =>
  [(p.where ?? []).map((d) => WHERE_LABEL[d]).join(', '), p.info ?? ''].filter(Boolean).join(' · ');

/** Richtungen bereinigen: nur die sechs bekannten, ohne doppelte, in fester Reihenfolge */
export const cleanWhere = (v: unknown): PortDir[] => {
  const list = Array.isArray(v) ? v.map(String) : String(v ?? '').split(',');
  return WHERE_ORDER.filter((d) => list.includes(d));
};

/** Punkt mit Info, z. B. „VZO (unten)“ */
export const portLabel = (p: Pick<Port, 'name' | 'info' | 'where'>) => { const i = portInfoText(p); return i ? `${p.name} (${i})` : p.name; };

/** Info bereinigen: eine Zeile, ohne Leerzeichen am Rand, höchstens 80 Zeichen */
export const cleanInfo = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

export const dirVector = (d: PortDir): V3 => PORT_DIRS.find((x) => x.id === d)?.v ?? [0, 1, 0];

/** Nächste der 6 Richtungen zu einem Vektor */
export function nearestDir(v: V3): PortDir {
  let best: PortDir = 'vorne', score = -Infinity;
  for (const d of PORT_DIRS) {
    const s = d.v[0] * v[0] + d.v[1] * v[1] + d.v[2] * v[2];
    if (s > score) { score = s; best = d.id; }
  }
  return best;
}

/**
 * Automatische Punkte: Mitte jeder Seite der Außenmaße.
 * Seitliche Punkte liegen auf dem Boden (Unterkante), damit angedockte Maschinen auf dem Boden stehen.
 * 0.112 eigene PA: zLevel = Höhe des Nullpunkts (z. B. Mitte Umlenkung eines Bands), passend zum YE.
 */
export function autoPorts(min: V3, max: V3, zLevel?: number, offsets?: AutoOffsets): Port[] {
  const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const z0 = zLevel !== undefined && Number.isFinite(zLevel) ? Math.min(max[2], Math.max(min[2], zLevel)) : min[2];
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  // 0.254: je Seite verschoben (im Admin gezogen) – ab der Seitenmitte, passt so bei jeder Baulänge
  const at = (d: PortDir, p: V3): Port => {
    const o = offsets?.[d] ?? [0, 0, 0];
    return { name: NAMES[d], source: 'auto', pos: p.map((v, k) => r(v + o[k])) as V3, dir: dirVector(d) };
  };
  return [
    at('vorne', [c[0], max[1], z0]),
    at('hinten', [c[0], min[1], z0]),
    at('rechts', [max[0], c[1], z0]),
    at('links', [min[0], c[1], z0]),
    at('oben', [c[0], c[1], max[2]]),
    at('unten', [c[0], c[1], min[2]]),
  ];
}

/** 0.254: Verschiebung der automatischen Punkte je Seite (mm, Asset-Koordinaten) */
export type AutoOffsets = Partial<Record<PortDir, V3>>;

/** Name eines automatischen Punkts → Seite („Vorne“ → vorne) */
export const autoSide = (name: string): PortDir | undefined => (Object.keys(NAMES) as PortDir[]).find((d) => NAMES[d] === name);

/** Verschiebungen bereinigen: nur bekannte Seiten, Zahlen auf 0,1 mm, ohne Nullen (leer = undefined) */
export function cleanAutoOffsets(v: unknown): AutoOffsets | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: AutoOffsets = {};
  for (const d of WHERE_ORDER) {
    const o = (v as Record<string, unknown>)[d];
    if (!Array.isArray(o) || o.length !== 3) continue;
    const p = o.map((x) => { const n = Number(x); return Number.isFinite(n) ? Math.round(n * 10) / 10 + 0 : 0; }) as V3;
    if (p.some((x) => x !== 0)) out[d] = p;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * 0.254 (Basti): Punkt im 3D des Admins auf eine neue Lage gezogen – was sich am Asset ändert.
 * Einfügepunkt YE: automatisch → Verschiebung ab der Mitte der Einlaufkante, von Hand → neue Lage.
 * Automatischer Punkt: Verschiebung ab seiner Seitenmitte. `old` = bisherige Lage, `to` = neue Lage.
 */
export function movedPort(p: Pick<Port, 'source' | 'name'>, old: V3, to: V3, cur: { insertAuto: boolean; insertOffset?: V3; autoOffsets?: AutoOffsets }):
  { insertOffset: V3 } | { insert: V3 } | { autoOffsets: AutoOffsets } | { hand: V3 } | null {
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  const shift = (base: V3 | undefined): V3 => [0, 1, 2].map((k) => r((base?.[k] ?? 0) + to[k] - old[k])) as V3;
  if (p.source === 'ins') return cur.insertAuto ? { insertOffset: shift(cur.insertOffset) } : { insert: to.map(r) as V3 };
  if (p.source === 'hand') return { hand: to.map(r) as V3 };
  if (p.source === 'auto') {
    const d = autoSide(p.name);
    if (!d) return null;
    return { autoOffsets: cleanAutoOffsets({ ...cur.autoOffsets, [d]: shift(cur.autoOffsets?.[d]) }) ?? {} };
  }
  return null; // Solid Edge: Lage kommt aus dem Modell
}

/** Koordinatensystem aus Solid Edge, das ein Anschlusspunkt ist (Name beginnt mit DOCK, Groß-/Kleinschreibung egal) */
export const isDockFrame = (name: string) => /^\s*dock/i.test(name);

export function handPorts(defs: PortDef[] | undefined): Port[] {
  return (defs ?? []).map((d) => ({ name: d.name, source: 'hand', pos: [...d.pos] as V3, dir: dirVector(d.dir), ...(d.info ? { info: d.info } : {}), ...(d.where?.length ? { where: [...d.where] } : {}) }));
}

/** Eingabe bereinigen: Name ohne Leerzeichen am Rand, Zahlen auf 0,1 mm */
export function cleanPortDef(p: { name: string; pos: number[]; dir: string; info?: unknown; where?: unknown; f?: unknown[] }, i: number): PortDef {
  const dir = PORT_DIRS.some((d) => d.id === p.dir) ? (p.dir as PortDir) : 'vorne';
  const pos = [0, 1, 2].map((k) => { const n = Number(p.pos[k]); return Number.isFinite(n) ? Math.round(n * 10) / 10 + 0 : 0; }) as V3;
  const info = cleanInfo(p.info);
  const where = cleanWhere(p.where);
  const f = [0, 1, 2].map((k) => String(p.f?.[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)) as [string, string, string];
  return { name: p.name.trim() || `Punkt ${i + 1}`, pos, dir, ...(info ? { info } : {}), ...(where.length ? { where } : {}), ...(f.some(Boolean) ? { f } : {}) };
}

/** Liegen zwei Punkte an derselben Stelle (auf 1 mm genau)? */
export const samePos = (a: V3, b: V3) => Math.abs(a[0] - b[0]) < 1 && Math.abs(a[1] - b[1]) < 1 && Math.abs(a[2] - b[2]) < 1;

/** Was sonst noch genau an diesem Punkt liegt: Nullpunkt und andere Punkte (für die Anzeige „= Nullpunkt“) */
export function overlaps(p: Pick<Port, 'pos'>, all: Pick<Port, 'pos' | 'name'>[]): string[] {
  const out: string[] = [];
  if (samePos(p.pos, [0, 0, 0])) out.push('Nullpunkt');
  for (const o of all) if (o !== p && samePos(o.pos, p.pos)) out.push(o.name);
  return out;
}

/**
 * Einfügepunkt YE: genau einer je Maschine, auf der Einlaufseite, zeigt nach −Y.
 * Ohne Angabe: Mitte der Einlaufseite (hinten) auf dem Boden.
 */
export function insertPort(min: V3, max: V3, pos?: V3, offset?: V3, base?: V3): Port {
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  const o = offset ?? [0, 0, 0];
  // 0.112 eigene PA: automatisch am Nullpunkt der PA (base), sonst Mitte der Einlaufkante unten
  const b: V3 = base ?? [(min[0] + max[0]) / 2, min[1], min[2]];
  const p: V3 = pos ? [...pos] as V3 : [b[0] + o[0], b[1] + o[1], b[2] + o[2]];
  return { name: 'YE', source: 'ins', pos: p.map(r) as V3, dir: [0, -1, 0] };
}

/** 0.075: Richtung eines Punkts als Achse (größter Anteil): rechts/links = x, vorne/hinten = y, oben/unten = z */
export type PortAxis = 'x' | 'y' | 'z';
export function portAxis(p: Pick<Port, 'dir'>): PortAxis {
  const [x, y, z] = p.dir.map(Math.abs);
  return z >= x && z >= y ? 'z' : x >= y ? 'x' : 'y';
}
/** CSS-Klassen eines Punkts, z. B. „auto ax-x“ (automatische Punkte je Richtung eigene Farbe) */
export const portClass = (p: Pick<Port, 'dir' | 'source'>) => (p.source === 'auto' ? `auto ax-${portAxis(p)}` : p.source);

/**
 * 0.238 Grüne Punkte (von Hand) auf eine andere Maschine übertragen:
 * gleichnamige werden ersetzt (bei mehreren gleichnamigen der Reihe nach: 1. VZO → 1. VZO, 2. → 2.),
 * alle anderen Punkte der Zielmaschine bleiben, neue kommen hinten dazu.
 * `keepFormulas` = false (Ziel ist keine eigene PA): nur die ausgerechneten Zahlen, keine Formeln.
 */
export function mergeHandPorts(target: PortDef[] | undefined, add: PortDef[], keepFormulas = true): PortDef[] {
  const key = (n: string) => n.trim().toLowerCase();
  const out = (target ?? []).map((p) => ({ ...p }));
  const used = new Set<number>();
  for (const p of add) {
    const copy: PortDef = { ...p, pos: [...p.pos] as V3, ...(p.where ? { where: [...p.where] } : {}) };
    if (!keepFormulas || !copy.f?.some(Boolean)) delete copy.f;
    else copy.f = [...copy.f] as [string, string, string];
    const i = out.findIndex((o, k) => !used.has(k) && key(o.name) === key(p.name));
    if (i >= 0) { out[i] = copy; used.add(i); } else { out.push(copy); used.add(out.length - 1); }
  }
  return out;
}
