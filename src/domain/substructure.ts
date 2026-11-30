/**
 * 0.330 (Basti, 2026-11-30): Fundament & Stahlunterbau („Unterbau“) – per Skizze wie der Zaun.
 *
 * Ein Unterbau ist ein Linienzug A → B → C … in der Draufsicht. Die Linie ist die Mitte eines Scheibenpaars.
 * Jeder Abschnitt ist entweder
 *  - Fundament: zwei parallele Wandscheiben (Beton), je nach Länge geschlossen, mit einer oder mit zwei Öffnungen
 *    (Mittelpfeiler), oder
 *  - Stahlträger: zwei Träger bündig mit der Scheiben-Oberkante, darunter Stützen (automatisch, verschieb-, lösch- und ergänzbar), oder
 *  - Lücke: nichts (Fundament „herausgenommen“).
 * Querlage (HEB 240) quer über Träger und Scheiben, automatisch verteilt, verschieb-, lösch- und ergänzbar.
 *
 * Vorgaben Basti: Scheiben 400 dick, lichte Weite 2800 (außen 3600), Pfeiler 1000, Öffnung 2710 hoch, bis 2400 Länge geschlossen,
 * bis 7000 eine Öffnung, darüber zwei Öffnungen mit Mittelpfeiler. Oberkante Scheiben/Träger = Unterkante Maschine
 * (machineBaseZ, z. B. 3710), Querlage liegt darauf, darunter alles bis Hallenboden (Z 0).
 *
 * Lage relativ zum Nullpunkt des ersten Elements – wandert mit der Anlage. Welt in mm, Z oben, Y = Förderrichtung.
 * Reine Rechenregeln, keine Grafik.
 */

export interface SXY { x: number; y: number }
export type SubKind = 'fund' | 'steel' | 'none';

export interface SubSeg {
  kind: SubKind;
  /** Stützen (nur Stahlträger): Mitte ab Anfang des Abschnitts in mm; fehlt = automatisch */
  posts?: number[];
}

export interface Substructure {
  id: string;
  /** eigener Name (leer = „Unterbau 1“ …) */
  name?: string;
  /** Mittellinie des Scheibenpaars, relativ zum Nullpunkt des ersten Elements (mind. 2 Punkte) */
  pts: SXY[];
  /** je Abschnitt (pts.length − 1) */
  segs: SubSeg[];
  /** lichte Weite zwischen den Scheiben (Basti: 2800) */
  clear: number;
  /** Scheibendicke */
  wall: number;
  /** Pfeilerbreite */
  pier: number;
  /** Öffnungshöhe ab Boden */
  openH: number;
  /** bis zu dieser Länge geschlossen */
  closedMax: number;
  /** bis zu dieser Länge eine Öffnung, darüber zwei mit Mittelpfeiler */
  oneOpenMax: number;
  /** Profil der Längsträger (Stahlträger-Abschnitte) */
  beam: string;
  /** Profil der Stützen */
  post: string;
  /** Stützenabstand höchstens */
  postSpan: number;
  /** Profil der Querlage */
  cross: string;
  /** Länge Querlage (mittig auf der Linie) */
  crossLen: number;
  /** Abstand Querlage höchstens (automatisch verteilt) */
  crossGap: number;
  /** Querlage: Mitte als Station entlang des ganzen Linienzugs (mm ab Punkt A); fehlt = automatisch */
  crossAt?: number[];
  /** Oberkante Scheiben/Träger (Welt-Z); fehlt = Unterkante Maschine aus den Verkaufs-Infos */
  top?: number;
  hide3d?: boolean;
  hideDrawing?: boolean;
  glass?: boolean;
}

/** Profil: Höhe h, Breite b, Steg tw, Flansch tf (mm), Gewicht kg/m */
export interface Profile { name: string; h: number; b: number; tw: number; tf: number; kg: number }
export const PROFILES: Profile[] = [
  { name: 'HEB 160', h: 160, b: 160, tw: 8, tf: 13, kg: 42.6 },
  { name: 'HEB 180', h: 180, b: 180, tw: 8.5, tf: 14, kg: 51.2 },
  { name: 'HEB 200', h: 200, b: 200, tw: 9, tf: 15, kg: 61.3 },
  { name: 'HEB 220', h: 220, b: 220, tw: 9.5, tf: 16, kg: 71.5 },
  { name: 'HEB 240', h: 240, b: 240, tw: 10, tf: 17, kg: 83.2 },
  { name: 'HEB 260', h: 260, b: 260, tw: 10, tf: 17.5, kg: 93.0 },
  { name: 'HEB 280', h: 280, b: 280, tw: 10.5, tf: 18, kg: 103 },
  { name: 'HEB 300', h: 300, b: 300, tw: 11, tf: 19, kg: 117 },
  { name: 'HEA 240', h: 230, b: 240, tw: 7.5, tf: 12, kg: 60.3 },
  { name: 'IPE 240', h: 240, b: 120, tw: 6.2, tf: 9.8, kg: 30.7 },
  { name: 'IPE 300', h: 300, b: 150, tw: 7.1, tf: 10.7, kg: 42.2 },
];
export const profileOf = (name: string | undefined, fallback = 'HEB 240'): Profile =>
  PROFILES.find((p) => p.name === name) ?? PROFILES.find((p) => p.name === fallback)!;

export const SUB = {
  /** Oberkante, wenn die Anlage keine Oberkante Sägeboden hat */
  topDefault: 3710,
  snap: 250,
  minSeg: 200,
  /** Beton kg/m³ (nur für die Übersicht) */
  concrete: 2500,
};

export const SUB_DEFAULT: Omit<Substructure, 'id' | 'pts' | 'segs'> = {
  clear: 2800, wall: 400, pier: 1000, openH: 2710, closedMax: 2400, oneOpenMax: 7000,
  beam: 'HEB 240', post: 'HEB 220', postSpan: 5000, cross: 'HEB 240', crossLen: 3600, crossGap: 1500,
};

export const KIND_TEXT: Record<SubKind, string> = { fund: 'Fundament', steel: 'Stahlträger', none: 'Lücke' };

const num = (v: unknown, d: number, min = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= min ? v : d);

/** Werte prüfen und auffüllen (alte/kaputte Daten, Eingaben im Fenster) */
export function cleanSub(s: Partial<Substructure> & { id: string; pts: SXY[] }): Substructure {
  const d = SUB_DEFAULT;
  const pts = (s.pts ?? []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const n = Math.max(0, pts.length - 1);
  const segs: SubSeg[] = Array.from({ length: n }, (_, i) => {
    const g = s.segs?.[i];
    const kind: SubKind = g?.kind === 'steel' || g?.kind === 'none' ? g.kind : 'fund';
    const out: SubSeg = { kind };
    if (kind === 'steel' && Array.isArray(g?.posts)) out.posts = g!.posts.filter((x) => Number.isFinite(x)).map((x) => Math.round(x)).sort((a, b) => a - b);
    return out;
  });
  const wall = Math.max(50, num(s.wall, d.wall, 1));
  const out: Substructure = {
    id: s.id,
    pts,
    segs,
    clear: Math.max(100, num(s.clear, d.clear, 1)),
    wall,
    pier: Math.max(100, num(s.pier, d.pier, 1)),
    openH: num(s.openH, d.openH),
    closedMax: num(s.closedMax, d.closedMax),
    oneOpenMax: num(s.oneOpenMax, d.oneOpenMax),
    beam: profileOf(s.beam, d.beam).name,
    post: profileOf(s.post, d.post).name,
    postSpan: Math.max(500, num(s.postSpan, d.postSpan, 1)),
    cross: profileOf(s.cross, d.cross).name,
    crossLen: Math.max(100, num(s.crossLen, d.crossLen, 1)),
    crossGap: Math.max(200, num(s.crossGap, d.crossGap, 1)),
  };
  if (s.name?.trim()) out.name = s.name.trim().slice(0, 60);
  if (Array.isArray(s.crossAt)) out.crossAt = s.crossAt.filter((x) => Number.isFinite(x)).map((x) => Math.round(x)).sort((a, b) => a - b);
  if (typeof s.top === 'number' && Number.isFinite(s.top) && s.top > 0) out.top = Math.round(s.top);
  if (s.hide3d) out.hide3d = true;
  if (s.hideDrawing) out.hideDrawing = true;
  if (s.glass) out.glass = true;
  return out;
}

export const subName = (list: Substructure[], id: string): string => {
  const i = list.findIndex((s) => s.id === id);
  const s = list[i];
  return s?.name?.trim() || `Unterbau ${i + 1}`;
};

// ---------- Vektoren ----------
export type V2 = [number, number];
const sub2 = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const add2 = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const mul2 = (a: V2, k: number): V2 => [a[0] * k, a[1] * k];
const len2 = (a: V2) => Math.hypot(a[0], a[1]);
const unit2 = (a: V2): V2 => { const l = len2(a) || 1; return [a[0] / l, a[1] / l]; };
/** links von a (Z oben) */
const left2 = (a: V2): V2 => [-a[1], a[0]];
const dot2 = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];
const cross2 = (a: V2, b: V2) => a[0] * b[1] - a[1] * b[0];

/** Schnittpunkt der Geraden p + t·d und q + u·e (null = parallel) */
function meet(p: V2, d: V2, q: V2, e: V2): V2 | null {
  const c = cross2(d, e);
  if (Math.abs(c) < 1e-9) return null;
  const t = cross2(sub2(q, p), e) / c;
  return add2(p, mul2(d, t));
}

/** konvexes Vieleck an der Halbebene dot(x − o, n) ≥ 0 abschneiden */
function clipHalf(poly: V2[], o: V2, n: V2): V2[] {
  const out: V2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = dot2(sub2(a, o), n), db = dot2(sub2(b, o), n);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(add2(a, mul2(sub2(b, a), t))); }
  }
  return out;
}
const area = (p: V2[]) => Math.abs(p.reduce((s, a, i) => s + cross2(a, p[(i + 1) % p.length]), 0)) / 2;

// ---------- Teile ----------
/** Betonteil: Grundriss-Vieleck zwischen z0 und z1 */
export interface SubSolid { pts: V2[]; z0: number; z1: number; seg: number }
/**
 * Stahlprofil von a nach b (Achse = Mitte des Querschnitts). `up` = Richtung des Stegs (Profilhöhe), waagrecht liegende
 * Träger: Z; Stützen: quer zur Linie (Flansche längs).
 */
export interface SubBar { a: [number, number, number]; b: [number, number, number]; prof: Profile; up: [number, number, number]; part: 'beam' | 'post' | 'cross'; seg: number; /** Stütze: Index im Abschnitt; Querlage: Index */ idx: number }

export type FundShape = 'closed' | 'one' | 'two';
export interface SegInfo { kind: SubKind; length: number; shape?: FundShape; posts: number[]; auto: boolean }

export interface SubLayout {
  top: number;
  /** Länge je Abschnitt (Mittellinie) */
  lengths: number[];
  /** Station (ab A) am Anfang jedes Abschnitts, letzte = Gesamtlänge */
  stations: number[];
  segs: SegInfo[];
  solids: SubSolid[];
  bars: SubBar[];
  /** Querlage-Stationen (ab A) */
  cross: number[];
  crossAuto: boolean;
  /** Welt-Punkte der Mittellinie */
  world: V2[];
  /** Mengen für die Übersicht */
  concreteM3: number;
  steelKg: { beam: number; post: number; cross: number };
}

/** Form der Scheibe nach Länge (Bastis Regel) */
export function fundShape(s: Pick<Substructure, 'closedMax' | 'oneOpenMax' | 'pier'>, length: number): FundShape {
  if (length <= s.closedMax || length < 2 * s.pier + 200) return 'closed';
  if (length <= s.oneOpenMax || length < 3 * s.pier + 400) return 'one';
  return 'two';
}

/** Pfeiler als Stationsbereiche [von, bis] entlang der Mittellinie (−∞/∞ = bis zum Gehrungsende) */
function piers(shape: FundShape, L: number, pier: number): [number, number][] {
  if (shape === 'closed') return [[-Infinity, Infinity]];
  const p: [number, number][] = [[-Infinity, pier], [L - pier, Infinity]];
  if (shape === 'two') p.splice(1, 0, [L / 2 - pier / 2, L / 2 + pier / 2]);
  return p;
}

/** Stützen eines Stahlträger-Abschnitts automatisch: an freien Enden, dazwischen gleichmäßig ≤ postSpan */
export function autoPosts(L: number, prevKind: SubKind | null, nextKind: SubKind | null, s: Pick<Substructure, 'postSpan' | 'post'>): number[] {
  const half = profileOf(s.post).b / 2;
  // am Anfang: liegt auf dem Fundament auf; nach einem Stahlträger-Abschnitt steht dort dessen Endstütze → hier eine an der Fuge
  const startPost = prevKind !== 'fund';
  const endPost = nextKind !== 'fund' && nextKind !== 'steel';
  const a = startPost ? (prevKind === 'steel' ? 0 : half) : 0;
  const b = endPost ? L - half : L;
  const out: number[] = [];
  if (startPost) out.push(a);
  const n = Math.max(1, Math.ceil((b - a) / s.postSpan - 1e-6));
  for (let k = 1; k < n; k++) out.push(a + ((b - a) * k) / n);
  if (endPost && b - a > half) out.push(b);
  return out.map((x) => Math.round(x));
}

/** Querlage automatisch: je zusammenhängendem Stück (ohne Lücken) von Ende zu Ende gleichmäßig ≤ crossGap */
export function autoCross(s: Substructure, lengths: number[]): number[] {
  const half = profileOf(s.cross).b / 2;
  const out: number[] = [];
  let st = 0, runStart: number | null = null;
  const flush = (end: number) => {
    if (runStart === null) return;
    const a = runStart + half, b = end - half;
    if (b > a) {
      const n = Math.max(1, Math.ceil((b - a) / s.crossGap - 1e-6));
      for (let k = 0; k <= n; k++) out.push(Math.round(a + ((b - a) * k) / n));
    } else out.push(Math.round((runStart + end) / 2));
    runStart = null;
  };
  s.segs.forEach((g, i) => {
    if (g.kind === 'none') flush(st);
    else if (runStart === null) runStart = st;
    st += lengths[i];
  });
  flush(st);
  return out;
}

/** Station (ab A) → Abschnitt und Stelle im Abschnitt */
export function segAt(stations: number[], s: number): { seg: number; t: number } {
  const n = stations.length - 1;
  for (let i = 0; i < n; i++) if (s <= stations[i + 1] || i === n - 1) return { seg: i, t: s - stations[i] };
  return { seg: 0, t: s };
}

/**
 * Bauteile eines Unterbaus. `origin` = Nullpunkt des ersten Elements, `top` = Oberkante Scheiben/Träger (Welt-Z;
 * Unterkante Maschine), Boden = Z 0.
 */
export function subLayout(s: Substructure, origin: { x: number; y: number }, topDefault: number): SubLayout {
  const top = s.top ?? (topDefault > 0 ? topDefault : SUB.topDefault);
  const world: V2[] = s.pts.map((p) => [origin.x + p.x, origin.y + p.y]);
  const n = world.length - 1;
  const lengths: number[] = [];
  const dirs: V2[] = [];
  for (let i = 0; i < n; i++) { const d = sub2(world[i + 1], world[i]); lengths.push(len2(d)); dirs.push(unit2(d)); }
  const stations = [0];
  for (const l of lengths) stations.push(stations[stations.length - 1] + l);
  const kind = (i: number): SubKind | null => (i >= 0 && i < n ? s.segs[i]?.kind ?? 'fund' : null);
  const axis = (s.clear + s.wall) / 2;

  /** Punkt an Fuge j (0…n) mit seitlichem Versatz `off` (links +) für Abschnitt i – Gehrung, wenn beide Nachbarn gebaut sind */
  const jointPt = (j: number, i: number, off: number): V2 => {
    const own = add2(world[j], mul2(left2(dirs[i]), off));
    const other = j === i ? i - 1 : i + 1; // Nachbarabschnitt an dieser Fuge
    if (other < 0 || other >= n || kind(other) === 'none' || kind(i) === 'none') return own;
    const q = add2(world[j], mul2(left2(dirs[other]), off));
    const m = meet(own, dirs[i], q, dirs[other]);
    if (!m || len2(sub2(m, own)) > Math.abs(off) * 4 + 1) return own; // fast parallel oder zu spitz
    return m;
  };

  const solids: SubSolid[] = [];
  const bars: SubBar[] = [];
  const segInfos: SegInfo[] = [];
  const beamP = profileOf(s.beam), postP = profileOf(s.post), crossP = profileOf(s.cross);
  let concrete = 0;
  const kg = { beam: 0, post: 0, cross: 0 };

  for (let i = 0; i < n; i++) {
    const k = kind(i)!;
    const L = lengths[i];
    const d = dirs[i];
    const nn = left2(d);
    if (k === 'fund') {
      const shape = fundShape(s, L);
      segInfos.push({ kind: k, length: L, shape, posts: [], auto: true });
      for (const side of [1, -1]) {
        const o1 = side * (axis - s.wall / 2), o2 = side * (axis + s.wall / 2);
        const quad: V2[] = [jointPt(i, i, o1), jointPt(i + 1, i, o1), jointPt(i + 1, i, o2), jointPt(i, i, o2)];
        const clip = (from: number, to: number): V2[] => {
          let p = quad;
          if (Number.isFinite(from)) p = clipHalf(p, add2(world[i], mul2(d, from)), d);
          if (Number.isFinite(to)) p = clipHalf(p, add2(world[i], mul2(d, to)), mul2(d, -1));
          return p;
        };
        const lintel = top - s.openH;
        if (shape === 'closed' || lintel <= 0 || s.openH <= 0) {
          solids.push({ pts: quad, z0: 0, z1: top, seg: i });
          concrete += area(quad) * top;
        } else {
          for (const [a, b] of piers(shape, L, s.pier)) {
            const p = clip(a, b);
            if (p.length >= 3) { solids.push({ pts: p, z0: 0, z1: s.openH, seg: i }); concrete += area(p) * s.openH; }
          }
          solids.push({ pts: quad, z0: s.openH, z1: top, seg: i });
          concrete += area(quad) * lintel;
        }
      }
    } else if (k === 'steel') {
      const auto = !s.segs[i].posts;
      const posts = s.segs[i].posts ?? autoPosts(L, kind(i - 1), kind(i + 1), s);
      segInfos.push({ kind: k, length: L, posts, auto });
      for (const side of [1, -1]) {
        const off = side * axis;
        const a = jointPt(i, i, off), b = jointPt(i + 1, i, off);
        const zc = top - beamP.h / 2;
        bars.push({ a: [a[0], a[1], zc], b: [b[0], b[1], zc], prof: beamP, up: [0, 0, 1], part: 'beam', seg: i, idx: side });
        kg.beam += len2(sub2(b, a)) / 1000 * beamP.kg;
        const pTop = top - beamP.h;
        posts.forEach((t, idx) => {
          const c = add2(add2(world[i], mul2(d, t)), mul2(nn, off));
          bars.push({ a: [c[0], c[1], 0], b: [c[0], c[1], pTop], prof: postP, up: [nn[0], nn[1], 0], part: 'post', seg: i, idx });
          kg.post += pTop / 1000 * postP.kg;
        });
      }
    } else segInfos.push({ kind: k, length: L, posts: [], auto: true });
  }

  const crossAuto = !s.crossAt;
  const cross = n ? (s.crossAt ?? autoCross(s, lengths)) : [];
  cross.forEach((st, idx) => {
    const { seg, t } = segAt(stations, Math.min(Math.max(st, 0), stations[n]));
    const d = dirs[seg], nn = left2(d);
    const c = add2(world[seg], mul2(d, t));
    const a = add2(c, mul2(nn, s.crossLen / 2)), b = add2(c, mul2(nn, -s.crossLen / 2));
    const zc = top + crossP.h / 2;
    bars.push({ a: [a[0], a[1], zc], b: [b[0], b[1], zc], prof: crossP, up: [0, 0, 1], part: 'cross', seg, idx });
    kg.cross += s.crossLen / 1000 * crossP.kg;
  });

  return { top, lengths, stations, segs: segInfos, solids, bars, cross, crossAuto, world, concreteM3: concrete / 1e9, steelKg: kg };
}

/** Kurzinfo eines Abschnitts, z. B. „Fundament 5400 mm · 1 Öffnung“ */
export function segText(g: SegInfo): string {
  const l = Math.round(g.length).toLocaleString('de-DE');
  if (g.kind === 'fund') return `Fundament ${l} mm · ${g.shape === 'closed' ? 'geschlossen' : g.shape === 'one' ? '1 Öffnung' : '2 Öffnungen'}`;
  if (g.kind === 'steel') return `Stahlträger ${l} mm · ${g.posts.length * 2} Stützen`;
  return `Lücke ${l} mm`;
}

// ---------- Bearbeiten (reine Funktionen) ----------

/** Abschnitt i an Stelle t (mm ab Anfang) teilen – beide Hälften behalten die Art, Stützen werden neu gesetzt */
export function splitSeg(s: Substructure, i: number, t: number): Substructure {
  const a = s.pts[i], b = s.pts[i + 1];
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (!a || !b || t <= SUB.minSeg / 2 || t >= L - SUB.minSeg / 2) return s;
  const p = { x: a.x + ((b.x - a.x) * t) / L, y: a.y + ((b.y - a.y) * t) / L };
  const g = s.segs[i];
  const pts = [...s.pts.slice(0, i + 1), p, ...s.pts.slice(i + 1)];
  const segs = [...s.segs.slice(0, i), { kind: g.kind }, { kind: g.kind }, ...s.segs.slice(i + 1)];
  return cleanSub({ ...s, pts, segs });
}

/** Punkt j entfernen (die beiden Abschnitte werden einer; Art des ersten) */
export function removePoint(s: Substructure, j: number): Substructure {
  if (s.pts.length <= 2) return s;
  const pts = s.pts.filter((_, k) => k !== j);
  const segs = j === 0 ? s.segs.slice(1) : j === s.pts.length - 1 ? s.segs.slice(0, -1)
    : [...s.segs.slice(0, j - 1), { kind: s.segs[j - 1].kind }, ...s.segs.slice(j + 1)];
  return cleanSub({ ...s, pts, segs });
}

/**
 * Länge von Abschnitt i setzen: der Endpunkt wandert entlang der Richtung, alle folgenden Punkte wandern mit
 * (der Rest des Linienzugs bleibt gleich).
 */
export function setSegLength(s: Substructure, i: number, L: number): Substructure {
  const a = s.pts[i], b = s.pts[i + 1];
  if (!a || !b || !(L >= SUB.minSeg)) return s;
  const l0 = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const dx = ((b.x - a.x) / l0) * (L - l0), dy = ((b.y - a.y) / l0) * (L - l0);
  return cleanSub({ ...s, pts: s.pts.map((p, k) => (k > i ? { x: p.x + dx, y: p.y + dy } : p)) });
}
