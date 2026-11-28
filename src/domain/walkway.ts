/**
 * 0.315 (Basti, 2026-11-26): Übergänge und Laufwege – Laufstege aus Gitterrost auf Stützen, frei im 3D gezeichnet
 * (gerade oder mit Ecken, längs oder quer über die Linie), Treppen frei an jeder Seite/jedem Ende anhängbar,
 * Zwischenpodeste automatisch nach X Stufen (gerade weiter, 90° links/rechts oder 180° gewendelt), Geländer je Seite an/aus.
 *
 * Vorbelegt nach DIN EN ISO 14122-2/-3 (alles im Fenster „Laufwege“ überschreibbar):
 *  - Steg 800 breit, Geländer 1100 hoch mit Knieleiste (halbe Höhe) und Fußleiste 100, Pfosten höchstens 1500 auseinander
 *  - Treppe: Stufenhöhe höchstens 200, Auftritt 250 (g + 2h = 650), höchstens 15 Stufen je Lauf (≈ 3 m), Podest 800 lang,
 *    Handlauf 1000 über der Stufenvorderkante
 *
 * Höhen ab Oberkante Sägeboden (OKS). Lage relativ zum Nullpunkt des ersten Elements – wandert mit der Anlage.
 * Reine Rechenregeln, keine Grafik. Welt in mm, Z oben, Y = Förderrichtung.
 */
import type { Asset } from './catalog';

export interface WXY { x: number; y: number }
/** Treppe an Seite links/rechts (Blick in Zeichenrichtung), am Anfang (S) oder Ende (E) */
export type StairSide = 'L' | 'R' | 'S' | 'E';
/** Laufrichtung am Zwischenpodest */
export type StairTurn = 'straight' | 'left' | 'right' | 'uLeft' | 'uRight';
/** 0.317: Abgang am Podest, vom ankommenden Lauf aus gesehen */
export type StairExit = 'straight' | 'left' | 'right';

export interface Stair {
  id: string;
  side: StairSide;
  /** Abschnitt des Stegs (nur L/R), ab 0 */
  seg: number;
  /** Mitte der Treppe ab Anfang des Abschnitts (nur L/R) */
  at: number;
  /** Laufbreite (fehlt = Stegbreite) */
  width?: number;
  /** Stufenhöhe höchstens (die echte ergibt sich aus der Höhe) */
  rise: number;
  /** Auftritt (Tiefe je Stufe) */
  tread: number;
  /** höchstens so viele Stufen je Lauf, dann kommt ein Zwischenpodest */
  maxSteps: number;
  /** 0.319: Podest erzwingen – nach so vielen Stufen von oben (z. B. [5] oder [5, 12]); dazwischen gilt „Stufen je Lauf“ */
  landingAt?: number[];
  /** Podestlänge (gerade / 180°) */
  landing: number;
  turn: StairTurn;
  /** 0.317: zusätzliche Abgänge am Podest (Treppe teilt sich, z. B. gerade und nach links) – nicht bei 180° */
  branches?: StairExit[];
  /** an welchem Podest (1 = erstes von oben) die zusätzlichen Abgänge sind */
  branchAt?: number;
  /** Treppenfuß ab Oberkante Sägeboden (0 = auf dem Sägeboden, negativ = tiefer, z. B. Hallenboden) */
  bottom: number;
  /** 0.321: eigener Name (leer = „Treppe 1“ …) */
  name?: string;
  /** 0.321: im 3D gläsern */
  glass?: boolean;
  /** Handlauf links / rechts (Blick die Treppe hinunter) */
  railL: boolean;
  railR: boolean;
}

export interface Walkway {
  id: string;
  /** eigenes Kurzzeichen (leer = LS1, LS2 … nach Reihenfolge) */
  tag?: string;
  /** 0.321: eigener Name (leer = „Übergang“ bzw. „Laufsteg“) */
  name?: string;
  /** Mittellinie, relativ zum Nullpunkt des ersten Elements (mind. 2 Punkte) */
  pts: WXY[];
  width: number;
  /** Oberkante Gitterrost ab Oberkante Sägeboden */
  height: number;
  /** Geländer links / rechts (Blick in Zeichenrichtung), am Anfang / am Ende */
  railL: boolean;
  railR: boolean;
  railS: boolean;
  railE: boolean;
  railH: number;
  knee: boolean;
  toe: boolean;
  /** eigene Stützen (aus = hängt z. B. an der Halle) */
  supports: boolean;
  /** Stützenabstand höchstens */
  span: number;
  /** Handlauf Treppe über Stufenvorderkante */
  stairRailH: number;
  stairs: Stair[];
  /** nicht im Angebot (nur zeichnerisch) */
  noOffer?: boolean;
  hide3d?: boolean;
  hideDrawing?: boolean;
  glass?: boolean;
}

export const WALK = {
  grate: 30, // Gitterrost-Dicke
  beamW: 60, beamH: 140, // Randträger unter dem Rost
  post: 100, // Stütze 100 × 100
  railR: 21, // Rohr Ø 42
  railPostMax: 1500,
  toeH: 100, toeT: 8,
  stringerW: 12, stringerH: 220,
  stairGap: 100, // Treppenauge bei 180°
  snap: 250,
  minSeg: 200,
};

export const WALK_DEFAULT: Omit<Walkway, 'id' | 'pts' | 'stairs'> = {
  width: 800, height: 2500, railL: true, railR: true, railS: true, railE: true, railH: 1100, knee: true, toe: true,
  supports: true, span: 3000, stairRailH: 1000,
};
export const STAIR_DEFAULT: Omit<Stair, 'id' | 'side' | 'seg' | 'at'> = {
  rise: 200, tread: 250, maxSteps: 15, landing: 800, turn: 'straight', bottom: 0, railL: true, railR: true,
};

export const TURN_TEXT: Record<StairTurn, string> = {
  straight: 'gerade weiter', left: '90° nach links', right: '90° nach rechts', uLeft: '180° gewendelt (links)', uRight: '180° gewendelt (rechts)',
};
export const EXIT_TEXT: Record<StairExit, string> = { straight: 'geradeaus', left: 'nach links', right: 'nach rechts' };
export const SIDE_TEXT: Record<StairSide, string> = { L: 'links', R: 'rechts', S: 'am Anfang', E: 'am Ende' };

// ---------- Vektoren ----------
type V2 = [number, number];
const sub = (a: V2, b: V2): V2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: V2, b: V2): V2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: V2, k: number): V2 => [a[0] * k, a[1] * k];
const len = (a: V2) => Math.hypot(a[0], a[1]);
const unit = (a: V2): V2 => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
/** links von a (Z oben) */
const left = (a: V2): V2 => [-a[1], a[0]];
const dot = (a: V2, b: V2) => a[0] * b[0] + a[1] * b[1];

// ---------- Teile ----------
export type WalkPart = 'grate' | 'beam' | 'post' | 'rail' | 'toe' | 'tread' | 'stringer';
/** Gitterrost-Fläche (Vieleck) zwischen z0 und z1 */
export interface WalkPoly { kind: 'grate'; pts: V2[]; z0: number; z1: number; stair?: string }
/** Stab zwischen zwei Punkten (Achse = Mitte des Querschnitts): Querschnitt w (waagrecht quer) × h (senkrecht), rund = Rohr */
export interface WalkBar { kind: WalkPart; a: [number, number, number]; b: [number, number, number]; w: number; h: number; round?: boolean; stair?: string }

export interface StairInfo {
  id: string;
  /** Stufen (Steigungen) gesamt, echte Stufenhöhe */
  risers: number;
  rise: number;
  /** Läufe mit ihren Steigungen, z. B. [14, 13] */
  flights: number[];
  /** Zwischenpodeste gesamt (auch in Abzweigen) */
  landings: number;
  /** Stufen (Gitterroststufen) gesamt, auch in Abzweigen */
  treads: number;
  /** zusätzliche Abgänge (Abzweige) */
  branches: number;
  /** Grundriss-Länge aller Läufe + Podeste (grob) */
  run: number;
  height: number;
}

export interface WalkLayout {
  polys: WalkPoly[];
  bars: WalkBar[];
  /** Mittellinie in Welt-mm */
  line: V2[];
  /** Länge der Mittellinie */
  length: number;
  /** Höhe Oberkante Rost in Welt-mm */
  top: number;
  stairs: StairInfo[];
  /** Geländer (Obergurt) gesamt in mm – Steg + Treppen + Podeste */
  railLen: number;
  /** Anzahl Stützen (Steg + Podeste) */
  posts: number;
  /** Punkt fürs Kurzzeichen (Mitte des Stegs über dem Geländer) */
  tagAt: [number, number, number];
  warnings: string[];
}

/** Abschnitte (Richtung, Länge) der Mittellinie */
function segs(line: V2[]) {
  const out: { a: V2; b: V2; d: V2; n: V2; l: number }[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], l = len(sub(b, a));
    const d = unit(sub(b, a));
    out.push({ a, b, d, n: left(d), l });
  }
  return out;
}

/** versetzte Linie (Gehrung an den Ecken), off > 0 = links */
function offsetLine(line: V2[], off: number): V2[] {
  const s = segs(line);
  return line.map((p, i) => {
    if (i === 0) return add(p, mul(s[0].n, off));
    if (i === line.length - 1) return add(p, mul(s[s.length - 1].n, off));
    const n0 = s[i - 1].n, n1 = s[i].n;
    const m = unit(add(n0, n1));
    const k = Math.min(3, 1 / Math.max(0.2, dot(m, n1)));
    return add(p, mul(m, off * k));
  });
}

/** Intervalle [u0,u1] ohne die Lücken */
function cut(u0: number, u1: number, gaps: [number, number][]): [number, number][] {
  let parts: [number, number][] = [[u0, u1]];
  for (const [g0, g1] of gaps) {
    parts = parts.flatMap(([a, b]) => {
      if (g1 <= a || g0 >= b) return [[a, b] as [number, number]];
      const r: [number, number][] = [];
      if (g0 > a) r.push([a, g0]);
      if (g1 < b) r.push([g1, b]);
      return r;
    });
  }
  return parts.filter(([a, b]) => b - a > 30);
}

/** Läufe aufteilen: höchstens `max` Steigungen je Lauf, möglichst gleich lang (vorne die längeren) */
export function splitFlights(risers: number, max: number): number[] {
  const m = Math.max(1, Math.round(max));
  if (risers <= 0) return [];
  const f = Math.ceil(risers / m);
  const base = Math.floor(risers / f), rem = risers - base * f;
  return Array.from({ length: f }, (_, i) => base + (i < rem ? 1 : 0));
}

/** Treppe rechnen: Steigungen, echte Stufenhöhe, Läufe (erzwungene Podeste `landingAt` = nach so vielen Stufen von oben) */
export function stairSteps(height: number, s: Pick<Stair, 'rise' | 'maxSteps'> & { landingAt?: number[] }): { risers: number; rise: number; flights: number[] } {
  if (height <= 1) return { risers: 0, rise: 0, flights: [] };
  const risers = Math.max(1, Math.ceil(height / Math.max(50, s.rise) - 1e-9));
  const cuts = [...new Set((s.landingAt ?? []).map((n) => Math.round(n)).filter((n) => n > 0 && n < risers))].sort((a, b) => a - b);
  const flights: number[] = [];
  let last = 0;
  for (const c of [...cuts, risers]) { flights.push(...splitFlights(c - last, s.maxSteps)); last = c; }
  return { risers, rise: height / risers, flights };
}

/** „5, 12“ → [5, 12] */
export function parseLandingAt(t: string): number[] {
  return [...new Set(t.split(/[^0-9]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b).slice(0, 20);
}

/** Ansatzpunkt (Mitte Oberkante der Treppe am Stegrand) und Richtung nach außen */
export function stairStart(line: V2[], w: number, s: Pick<Stair, 'side' | 'seg' | 'at'>): { p: V2; d: V2 } | null {
  const sg = segs(line);
  if (!sg.length) return null;
  if (s.side === 'S') return { p: line[0], d: mul(sg[0].d, -1) };
  if (s.side === 'E') return { p: line[line.length - 1], d: sg[sg.length - 1].d };
  const g = sg[Math.min(Math.max(0, s.seg), sg.length - 1)];
  const at = Math.min(Math.max(0, s.at), g.l);
  const base = add(g.a, mul(g.d, at));
  const n = s.side === 'L' ? g.n : mul(g.n, -1);
  return { p: add(base, mul(n, w / 2)), d: n };
}

/** Laufbreite einer Treppe */
export const stairWidth = (w: Walkway, s: Stair) => Math.max(400, s.width ?? w.width);

export interface Box2 { min: [number, number, number]; max: [number, number, number]; name?: string }

/**
 * Bauteile eines Laufwegs. `origin` = Nullpunkt des ersten Elements, `floorTop` = Oberkante Sägeboden (Welt-Z),
 * `machines` = Quader der Maschinen (für die Kollisionswarnung).
 */
export function walkLayout(w: Walkway, origin: { x: number; y: number }, floorTop: number, machines: Box2[] = []): WalkLayout {
  const polys: WalkPoly[] = [];
  const bars: WalkBar[] = [];
  const warnings: string[] = [];
  const line: V2[] = w.pts.map((p) => [origin.x + p.x, origin.y + p.y]);
  const top = floorTop + w.height;
  const G = WALK.grate;
  const hw = w.width / 2;
  let railLen = 0, posts = 0;
  const sg = segs(line);
  const length = sg.reduce((s, x) => s + x.l, 0);
  const bar = (kind: WalkPart, a: [number, number, number], b: [number, number, number], bw: number, bh: number, round = false) => {
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1) return;
    bars.push({ kind, a, b, w: bw, h: bh, ...(round ? { round } : {}) });
  };
  const xyz = (p: V2, z: number): [number, number, number] => [p[0], p[1], z];
  /** Boden unter einem Punkt: Sägeboden, liegt der Steg tiefer, der Hallenboden */
  const groundUnder = (z: number) => (z > floorTop + 1 ? floorTop : 0);

  /** Geländer entlang einer Strecke a→b (Höhe z der Lauffläche), Pfosten an den Enden und höchstens alle 1500 */
  function railRun(a: V2, b: V2, za: number, zb: number, h: number, knee: boolean, toe: boolean, endPosts = true) {
    const l = len(sub(b, a));
    if (l < 30) return;
    const top0 = za + h, top1 = zb + h;
    bar('rail', xyz(a, top0), xyz(b, top1), WALK.railR * 2, WALK.railR * 2, true);
    railLen += l;
    if (knee) bar('rail', xyz(a, za + h / 2), xyz(b, zb + h / 2), WALK.railR * 1.6, WALK.railR * 1.6, true);
    if (toe && Math.abs(za - zb) < 1) bar('toe', xyz(a, za + WALK.toeH / 2), xyz(b, za + WALK.toeH / 2), WALK.toeT, WALK.toeH);
    const n = Math.max(1, Math.ceil(l / WALK.railPostMax));
    for (let i = endPosts ? 0 : 1; i <= (endPosts ? n : n - 1); i++) {
      const t = i / n;
      const p = add(a, mul(sub(b, a), t));
      const z = za + (zb - za) * t;
      bar('rail', xyz(p, z), xyz(p, z + h + WALK.railR), WALK.railR * 2, WALK.railR * 2, true);
    }
  }

  // ---------- Steg ----------
  if (sg.length) {
    const L = offsetLine(line, hw), R = offsetLine(line, -hw);
    for (let i = 0; i < sg.length; i++) polys.push({ kind: 'grate', pts: [L[i], L[i + 1], R[i + 1], R[i]], z0: top - G, z1: top });
    // Randträger
    const bz1 = top - G, bz0 = bz1 - WALK.beamH, bzc = bz1 - WALK.beamH / 2;
    const Lb = offsetLine(line, hw - WALK.beamW / 2), Rb = offsetLine(line, -(hw - WALK.beamW / 2));
    for (const side of [Lb, Rb]) for (let i = 0; i < sg.length; i++) bar('beam', xyz(side[i], bzc), xyz(side[i + 1], bzc), WALK.beamW, WALK.beamH);
    // Stützen an den Ecken und höchstens alle `span`
    const ground = groundUnder(top);
    const stations: { p: V2; n: V2 }[] = [];
    sg.forEach((g, i) => {
      const k = Math.max(1, Math.ceil(g.l / Math.max(500, w.span)));
      for (let j = i === 0 ? 0 : 1; j <= k; j++) stations.push({ p: add(g.a, mul(g.d, (g.l * j) / k)), n: j === k && i + 1 < sg.length ? unit(add(g.n, sg[i + 1].n)) : g.n });
    });
    for (const st of stations) {
      const pl = add(st.p, mul(st.n, hw - WALK.post / 2)), pr = add(st.p, mul(st.n, -(hw - WALK.post / 2)));
      bar('beam', xyz(add(st.p, mul(st.n, hw - WALK.beamW)), bzc), xyz(add(st.p, mul(st.n, -(hw - WALK.beamW))), bzc), WALK.beamW, WALK.beamH);
      if (w.supports && bz0 - ground > 50) {
        for (const p of [pl, pr]) { bar('post', xyz(p, ground), xyz(p, bz0), WALK.post, WALK.post); posts++; }
      }
    }
    // Geländer an den Seiten (Lücken, wo Treppen ansetzen)
    const gaps = (side: 'L' | 'R', i: number): [number, number][] => w.stairs
      .filter((s) => s.side === side && Math.min(Math.max(0, s.seg), sg.length - 1) === i)
      .map((s) => { const sw = stairWidth(w, s); const at = Math.min(Math.max(0, s.at), sg[i].l); return [at - sw / 2, at + sw / 2] as [number, number]; });
    const inset = WALK.railR + 10;
    for (const [side, on, sgn] of [['L', w.railL, 1], ['R', w.railR, -1]] as const) {
      if (!on) continue;
      const P = offsetLine(line, sgn * (hw - inset));
      for (let i = 0; i < sg.length; i++) {
        const g = sg[i];
        const u0 = dot(sub(P[i], g.a), g.d), u1 = dot(sub(P[i + 1], g.a), g.d);
        for (const [a, b] of cut(u0, u1, gaps(side, i))) {
          const pa = add(add(g.a, mul(g.d, a)), mul(g.n, sgn * (hw - inset)));
          const pb = add(add(g.a, mul(g.d, b)), mul(g.n, sgn * (hw - inset)));
          railRun(pa, pb, top, top, w.railH, w.knee, w.toe);
        }
      }
    }
    // Stirnseiten
    for (const [end, on] of [['S', w.railS], ['E', w.railE]] as const) {
      if (!on) continue;
      const i = end === 'S' ? 0 : line.length - 1;
      const g = end === 'S' ? sg[0] : sg[sg.length - 1];
      const st = w.stairs.filter((s) => s.side === end).map((s) => { const h = stairWidth(w, s) / 2; return [-h, h] as [number, number]; });
      const back = end === 'S' ? inset : -inset;
      for (const [a, b] of cut(-(hw - inset), hw - inset, st)) {
        const base = add(line[i], mul(g.d, back));
        railRun(add(base, mul(g.n, a)), add(base, mul(g.n, b)), top, top, w.railH, w.knee, w.toe);
      }
    }
    // Kollision mit Maschinen
    const under = bz0;
    for (const m of machines) {
      if (m.max[2] <= under || m.min[2] >= top + 2000) continue;
      if (sg.some((g) => rectHitsBox(g.a, g.b, hw, m))) warnings.push(`Steg liegt in ${m.name ?? 'einer Maschine'} (Maschine bis ${Math.round(m.max[2] - floorTop).toLocaleString('de-DE')} mm über OKS, Steg-Unterkante ${Math.round(under - floorTop).toLocaleString('de-DE')} mm)`);
    }
  }

  // ---------- Treppen ----------
  const stairs: StairInfo[] = [];
  for (const s of w.stairs) {
    const p0 = polys.length, b0 = bars.length;
    const st = stairStart(line, w.width, s);
    if (!st) continue;
    const zb = floorTop + s.bottom;
    const H = top - zb;
    const steps = stairSteps(H, s);
    const sw = stairWidth(w, s);
    if (!steps.risers) { warnings.push(`Treppe ${SIDE_TEXT[s.side]}: Steg liegt nicht über dem Treppenfuß`); continue; }
    const r = steps.rise, g = Math.max(100, s.tread);
    if (r > 250) warnings.push(`Treppe ${SIDE_TEXT[s.side]}: Stufenhöhe ${Math.round(r)} mm (Norm höchstens 250)`);
    const flights = steps.flights;
    const mainExit: StairExit | null = s.turn === 'straight' || s.turn === 'left' || s.turn === 'right' ? s.turn : null;
    const extra = mainExit ? (s.branches ?? []).filter((e) => e !== mainExit) : [];
    const branchAt = Math.max(1, s.branchAt ?? 1);
    let run = 0, landings = 0, treads = 0, branches = 0;
    /** Läufe ab `fi` von p in Richtung d; `main` = Hauptweg (zählt die Länge, nimmt die eingestellte Wendung) */
    const walkDown = (p: V2, d: V2, z: number, fi: number, main: boolean) => {
      for (; fi < flights.length; fi++) {
        const m = flights[fi];
        const nl = left(d);
        const Lf = (m - 1) * g;
        // Stufen (Gitterroststufen zwischen den Wangen)
        for (let j = 1; j < m; j++) {
          const zt = z - j * r;
          const c = add(p, mul(d, (j - 0.5) * g));
          bar('tread', xyz(add(c, mul(d, -g / 2)), zt - G / 2), xyz(add(c, mul(d, g / 2)), zt - G / 2), sw - 2 * WALK.stringerW, G);
          treads++;
        }
        // Wangen links/rechts entlang der Steigung
        const zEnd = z - m * r;
        for (const sgn of [1, -1]) {
          const o = mul(nl, sgn * (sw / 2 - WALK.stringerW / 2));
          bar('stringer', xyz(add(p, o), z - WALK.stringerH / 2), xyz(add(add(p, mul(d, Lf + g * 0.5)), o), zEnd + WALK.stringerH / 2 - G), WALK.stringerW, WALK.stringerH);
        }
        // Handlauf über der Stufenvorderkante: h(s) = z − r − s·r/g
        const ins = sw / 2 - WALK.railR - 10;
        // Blick die Treppe hinunter (in d): links = nl, rechts = −nl
        for (const [sgn, on] of [[1, s.railR], [-1, s.railL]] as const) {
          if (!on) continue;
          const o = mul(nl, -sgn * ins);
          railRun(add(p, o), add(add(p, mul(d, Lf)), o), z - r, zEnd, w.stairRailH, w.knee, false);
        }
        if (main) run += Lf;
        z = zEnd;
        p = add(p, mul(d, Lf));
        if (fi === flights.length - 1) return;
        // ---------- Zwischenpodest ----------
        landings++;
        const lz1 = z, lz0 = z - G;
        const groundL = zb;
        const podPosts = (corners: V2[]) => {
          polys.push({ kind: 'grate', pts: corners, z0: lz0, z1: lz1 });
          const cc = centroid(corners);
          const inb = corners.map((c) => add(c, mul(unit(sub(cc, c)), WALK.beamW * 0.7)));
          for (let i = 0; i < inb.length; i++) bar('beam', xyz(inb[i], lz0 - WALK.beamH / 2), xyz(inb[(i + 1) % inb.length], lz0 - WALK.beamH / 2), WALK.beamW, WALK.beamH);
          if (lz0 - WALK.beamH - groundL > 50) for (const c of corners) {
            const q = add(c, mul(unit(sub(centroid(corners), c)), WALK.post * 0.7));
            bar('post', xyz(q, groundL), xyz(q, lz0 - WALK.beamH), WALK.post, WALK.post); posts++;
          }
        };
        const railEdge = (a: V2, b: V2) => railRun(a, b, lz1, lz1, w.railH, w.knee, w.toe);
        const pin = (q: V2, toward: V2) => add(q, mul(unit(sub(toward, q)), WALK.railR + 10));
        const turn: StairTurn = main ? s.turn : 'straight';
        const exitsHere: StairExit[] = turn === 'uLeft' || turn === 'uRight' ? []
          : [turn as StairExit, ...(main && landings === branchAt ? extra : [])];
        if (exitsHere.length) {
          // Podest als Rechteck: hinten (Ankunft) offen, jede Seite mit Abgang offen, Rest mit Geländer
          const has = (e: StairExit) => exitsHere.includes(e);
          const L = has('straight') ? Math.max(sw, s.landing) : sw;
          const c0 = add(p, mul(nl, sw / 2)), c1 = add(c0, mul(d, L)), c2 = add(c1, mul(nl, -sw)), c3 = add(p, mul(nl, -sw / 2));
          podPosts([c0, c1, c2, c3]);
          const mid = add(p, mul(d, L / 2));
          // Seite links/rechts: Abgang belegt das vordere Stück (Laufbreite)
          const sideRail = (a: V2, open: boolean) => {
            const keep = open ? L - sw : L;
            if (keep > 30) railEdge(pin(a, mid), pin(add(a, mul(d, keep)), mid));
          };
          sideRail(c0, has('left'));
          sideRail(c3, has('right'));
          if (!has('straight')) railEdge(pin(c1, mid), pin(c2, mid));
          if (main) run += L;
          const starts: [StairExit, V2, V2][] = exitsHere.map((e) => e === 'straight'
            ? [e, add(p, mul(d, L)), d]
            : [e, add(add(p, mul(d, L - sw / 2)), mul(nl, (e === 'left' ? 1 : -1) * sw / 2)), mul(nl, e === 'left' ? 1 : -1)]);
          for (const [e, q, dd] of starts.slice(1)) { branches++; void e; walkDown(q, dd, z, fi + 1, false); }
          p = starts[0][1];
          d = starts[0][2];
        } else {
          const s2 = turn === 'uLeft' ? 1 : -1;
          const side = mul(nl, s2);
          const L = Math.max(sw, s.landing);
          const wide = 2 * sw + WALK.stairGap;
          const a0 = add(p, mul(side, -sw / 2)), a1 = add(a0, mul(d, L)), a2 = add(a1, mul(side, wide)), a3 = add(a0, mul(side, wide));
          podPosts([a0, a1, a2, a3]);
          const mid = centroid([a0, a1, a2, a3]);
          railEdge(pin(a0, mid), pin(a1, mid));
          railEdge(pin(a1, mid), pin(a2, mid));
          railEdge(pin(a2, mid), pin(a3, mid));
          p = add(p, mul(side, sw + WALK.stairGap));
          d = mul(d, -1);
          if (main) run += L;
        }
      }
    };
    walkDown(st.p, st.d, top, 0, true);
    stairs.push({ id: s.id, risers: steps.risers, rise: r, flights, landings, treads, branches, run, height: H });
    // 0.321: Teile dieser Treppe kennzeichnen (z. B. gläsern je Treppe)
    for (let i = p0; i < polys.length; i++) polys[i].stair = s.id;
    for (let i = b0; i < bars.length; i++) bars[i].stair = s.id;
  }

  const mid = midPoint(line, length);
  return { polys, bars, line, length, top, stairs, railLen, posts, tagAt: [mid[0], mid[1], top + w.railH + 200], warnings };
}

const centroid = (pts: V2[]): V2 => mul(pts.reduce((s, p) => add(s, p), [0, 0] as V2), 1 / Math.max(1, pts.length));

function midPoint(line: V2[], total: number): V2 {
  if (!line.length) return [0, 0];
  let rest = total / 2;
  for (const g of segs(line)) { if (rest <= g.l) return add(g.a, mul(g.d, rest)); rest -= g.l; }
  return line[line.length - 1];
}

/** Steg-Abschnitt (Rechteck a→b, halbe Breite hw) überlappt den Grundriss eines Quaders? (Trennachsen) */
function rectHitsBox(a: V2, b: V2, hw: number, m: Box2): boolean {
  const d = unit(sub(b, a)), n = left(d);
  const R: V2[] = [add(a, mul(n, hw)), add(b, mul(n, hw)), add(b, mul(n, -hw)), add(a, mul(n, -hw))];
  const B: V2[] = [[m.min[0], m.min[1]], [m.max[0], m.min[1]], [m.max[0], m.max[1]], [m.min[0], m.max[1]]];
  for (const ax of [[1, 0], [0, 1], d, n] as V2[]) {
    const pr = (pts: V2[]) => { const v = pts.map((p) => dot(p, ax)); return [Math.min(...v), Math.max(...v)]; };
    const [r0, r1] = pr(R), [b0, b1] = pr(B);
    if (r1 <= b0 + 1 || b1 <= r0 + 1) return false;
  }
  return true;
}

// ---------- Eingabe säubern ----------
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const TURNS: StairTurn[] = ['straight', 'left', 'right', 'uLeft', 'uRight'];

export function cleanStair(s: Partial<Stair>, w: Pick<Walkway, 'pts'>): Stair {
  const side: StairSide = s.side === 'R' || s.side === 'S' || s.side === 'E' ? s.side : 'L';
  const nSeg = Math.max(1, w.pts.length - 1);
  const seg = Math.min(nSeg - 1, Math.max(0, Math.round(num(s.seg, 0))));
  const a = w.pts[seg], b = w.pts[seg + 1] ?? a;
  const segLen = a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const out: Stair = {
    id: s.id || 'st1', side, seg, at: Math.round(Math.min(segLen, Math.max(0, num(s.at, segLen / 2)))),
    rise: Math.min(400, Math.max(80, Math.round(num(s.rise, STAIR_DEFAULT.rise)))),
    tread: Math.min(600, Math.max(150, Math.round(num(s.tread, STAIR_DEFAULT.tread)))),
    maxSteps: Math.min(60, Math.max(2, Math.round(num(s.maxSteps, STAIR_DEFAULT.maxSteps)))),
    landing: Math.max(400, Math.round(num(s.landing, STAIR_DEFAULT.landing))),
    turn: TURNS.includes(s.turn as StairTurn) ? (s.turn as StairTurn) : 'straight',
    bottom: Math.round(num(s.bottom, 0)),
    railL: bool(s.railL, true), railR: bool(s.railR, true),
  };
  const nm = typeof s.name === 'string' ? s.name.trim().slice(0, 60) : '';
  if (nm) out.name = nm;
  if (s.glass) out.glass = true;
  if (Array.isArray(s.landingAt)) { const la = parseLandingAt(s.landingAt.join(' ')); if (la.length) out.landingAt = la; }
  const br = Array.isArray(s.branches) ? (['straight', 'left', 'right'] as StairExit[]).filter((e) => s.branches!.includes(e) && e !== out.turn) : [];
  if (br.length) { out.branches = br; out.branchAt = Math.max(1, Math.round(num(s.branchAt, 1))); }
  if (typeof s.width === 'number' && Number.isFinite(s.width)) out.width = Math.max(400, Math.round(s.width));
  return out;
}

export function cleanWalk(w: Partial<Walkway>): Walkway {
  const pts = (w.pts ?? []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    .filter((p, i, a) => i === 0 || Math.hypot(p.x - a[i - 1].x, p.y - a[i - 1].y) >= 1);
  const D = WALK_DEFAULT;
  const out: Walkway = {
    id: w.id || 'w1', pts,
    width: Math.min(5000, Math.max(400, Math.round(num(w.width, D.width)))),
    height: Math.round(num(w.height, D.height)),
    railL: bool(w.railL, D.railL), railR: bool(w.railR, D.railR), railS: bool(w.railS, D.railS), railE: bool(w.railE, D.railE),
    railH: Math.min(2000, Math.max(500, Math.round(num(w.railH, D.railH)))),
    knee: bool(w.knee, D.knee), toe: bool(w.toe, D.toe),
    supports: bool(w.supports, D.supports),
    span: Math.max(500, Math.round(num(w.span, D.span))),
    stairRailH: Math.min(1500, Math.max(500, Math.round(num(w.stairRailH, D.stairRailH)))),
    stairs: [],
  };
  out.stairs = (w.stairs ?? []).map((s) => cleanStair(s, out));
  const tag = (w.tag ?? '').trim();
  if (tag) out.tag = tag.slice(0, 12);
  const nm = (w.name ?? '').trim();
  if (nm) out.name = nm.slice(0, 60);
  if (w.noOffer) out.noOffer = true;
  if (w.hide3d) out.hide3d = true;
  if (w.hideDrawing) out.hideDrawing = true;
  if (w.glass) out.glass = true;
  return out;
}

/** Kurzzeichen je Laufweg: eigenes oder LS1, LS2 … (eigene werden beim Zählen übersprungen) */
export function walkTags(list: Walkway[]): Map<string, string> {
  const own = new Set(list.map((w) => w.tag?.trim()).filter(Boolean) as string[]);
  const out = new Map<string, string>();
  let n = 0;
  for (const w of list) {
    if (w.tag?.trim()) { out.set(w.id, w.tag.trim()); continue; }
    let t: string;
    do t = `LS${++n}`; while (own.has(t));
    out.set(w.id, t);
  }
  return out;
}

/** Kurzbeschreibung, z. B. „Steg 12.500 × 800 mm auf +2.500 · 2 Treppen“ */
export function walkSummary(w: Walkway, l?: Pick<WalkLayout, 'length' | 'stairs'>): string {
  const f = (v: number) => Math.round(v).toLocaleString('de-DE');
  const length = l?.length ?? w.pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - w.pts[i].x, p.y - w.pts[i].y), 0);
  const st = w.stairs.length;
  return `Steg ${f(length)} × ${f(w.width)} mm auf ${w.height >= 0 ? '+' : ''}${f(w.height)} mm${st ? ` · ${st} Treppe${st > 1 ? 'n' : ''}` : ''}`;
}

/** neue Treppe an einer Seite (L/R: Mitte des längsten Abschnitts) */
export function newStair(w: Walkway, side: StairSide, id: string): Stair {
  let seg = 0, best = -1;
  for (let i = 0; i + 1 < w.pts.length; i++) {
    const l = Math.hypot(w.pts[i + 1].x - w.pts[i].x, w.pts[i + 1].y - w.pts[i].y);
    if (l > best) { best = l; seg = i; }
  }
  const same = w.stairs.filter((s) => s.side === side && s.seg === seg).length;
  const at = best > 0 ? Math.min(best, (best / (same + 2)) * (same + 1)) : 0;
  return cleanStair({ id, side, seg, at }, w);
}

/** Laufweg verschieben (alle Punkte) */
export const moveWalk = (w: Walkway, dx: number, dy: number): Walkway => ({ ...w, pts: w.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) });

// ---------- Katalog, Stückliste, Preis ----------

/** 0.315: Laufweg-Art eines Katalog-Teils (Preis = Eigenpreis) */
export type LaufArt = 'steg' | 'stufe' | 'podest' | 'gelaender' | 'stuetze';
export const LAUF_ARTEN: [LaufArt, string, string][] = [
  ['steg', 'Laufsteg je m', 'm'], ['stufe', 'Treppenstufe', 'Stk'], ['podest', 'Zwischenpodest', 'Stk'], ['gelaender', 'Geländer je m', 'm'], ['stuetze', 'Stütze', 'Stk'],
];
const norm = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
/** Laufweg-Art aus dem Namen (falls im Katalog nicht gewählt) */
export function laufArtFromName(name: string): LaufArt | null {
  const n = norm(name ?? '');
  if (/laufsteg|gitterrost.*steg|steg.*je\s*m/.test(n)) return 'steg';
  if (/treppenstufe|stufe.*treppe/.test(n)) return 'stufe';
  if (/zwischenpodest|treppenpodest/.test(n)) return 'podest';
  if (/gelaender/.test(n)) return 'gelaender';
  if (/stuetze.*(laufsteg|steg|buehne)|laufsteg.*stuetze/.test(n)) return 'stuetze';
  return null;
}
export function laufArtOf(a: Pick<Asset, 'name' | 'laufArt'>): LaufArt | null {
  if (a.laufArt === 'none') return null;
  if (a.laufArt && LAUF_ARTEN.some(([k]) => k === a.laufArt)) return a.laufArt as LaufArt;
  return laufArtFromName(a.name ?? '');
}
export const laufArtText = (k: LaufArt | null) => (k ? LAUF_ARTEN.find(([x]) => x === k)?.[1] ?? '' : '');

export type WalkAssets = Partial<Record<LaufArt, Asset>>;
export function walkAssets(assets: Asset[]): WalkAssets {
  const out: WalkAssets = {};
  for (const a of [...assets.filter((x) => !x.inactive), ...assets.filter((x) => x.inactive)]) {
    const k = laufArtOf(a);
    if (k && !out[k]) out[k] = a;
  }
  return out;
}

export const WALK_STANDARD_PARTS: { name: string; art: LaufArt; kurz: string }[] = [
  { name: 'Laufsteg Gitterrost je m', art: 'steg', kurz: 'LS' },
  { name: 'Treppenstufe Gitterrost', art: 'stufe', kurz: 'LS' },
  { name: 'Zwischenpodest Treppe', art: 'podest', kurz: 'LS' },
  { name: 'Geländer je m', art: 'gelaender', kurz: 'LS' },
  { name: 'Stütze Laufsteg', art: 'stuetze', kurz: 'LS' },
];
export function missingWalkParts(assets: Pick<Asset, 'name' | 'laufArt'>[]): typeof WALK_STANDARD_PARTS {
  const have = new Set(assets.map((a) => laufArtOf(a)).filter(Boolean));
  return WALK_STANDARD_PARTS.filter((p) => !have.has(p.art));
}

export interface WalkBomLine { key: LaufArt; name: string; count: number; unit: string; each: number; note?: string }

/** Stückliste eines Laufwegs: Steg (m), Stufen, Podeste, Geländer (m), Stützen */
export function walkBom(l: WalkLayout, wa: WalkAssets): WalkBomLine[] {
  const steps = l.stairs.reduce((s, x) => s + x.treads, 0);
  const landings = l.stairs.reduce((s, x) => s + x.landings, 0);
  const rows: [LaufArt, number][] = [['steg', l.length / 1000], ['stufe', steps], ['podest', landings], ['gelaender', l.railLen / 1000], ['stuetze', l.posts]];
  return rows.filter(([, c]) => c > 0).map(([k, c]) => {
    const [, text, unit] = LAUF_ARTEN.find(([x]) => x === k)!;
    const a = wa[k];
    const count = unit === 'm' ? Math.round(c * 100) / 100 : Math.round(c);
    return { key: k, name: a?.name ?? text, count, unit, each: a?.price ?? 0, ...(a ? {} : { note: 'Preis noch nicht im Katalog' }) };
  });
}
export const walkPrice = (bom: WalkBomLine[]) => Math.round(bom.reduce((s, l) => s + l.count * l.each, 0) * 100) / 100;
