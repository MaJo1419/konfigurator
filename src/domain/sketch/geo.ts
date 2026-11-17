/**
 * 0.118 Skizzen-Geometrie (Skizzierer wie Solid Edge): Punkte und Elemente (Linie, Bogen, Kreis).
 * Elemente hängen über gemeinsame Punkte zusammen. Aus allen Elementen (außer Hilfslinien) werden
 * geschlossene Bereiche gesucht; ein Bereich in einem anderen ist ein Loch.
 * Gespeichert ohne verschachtelte Listen (Firestore erlaubt keine Listen in Listen).
 * Reine Daten und Rechenregeln, keine Grafik.
 */

export type V2 = [number, number];

export interface SkPt { id: string; x: number; y: number }
export interface SkLine { id: string; t: 'line'; a: string; b: string; aux?: boolean }
/** Bogen gegen den Uhrzeigersinn von a nach b um den Mittelpunkt c (Radius = Abstand c–a) */
export interface SkArc { id: string; t: 'arc'; c: string; a: string; b: string; aux?: boolean }
export interface SkCircle { id: string; t: 'circle'; c: string; r: number; aux?: boolean }
export type SkEnt = SkLine | SkArc | SkCircle;
/**
 * 0.119 Beziehung: h/v = Linie waagerecht/senkrecht, par/perp = parallel/rechtwinklig (2 Linien),
 * eq = gleich lang bzw. gleicher Radius, tan = tangential (Linie + Bogen/Kreis), fix = Punkt fest (x, y),
 * ax/ay = zwei Punkte auf gleicher X bzw. Y.
 */
export type SkConsKind = 'h' | 'v' | 'par' | 'perp' | 'eq' | 'tan' | 'fix' | 'ax' | 'ay';
export interface SkCons { id: string; k: SkConsKind; e?: string[]; p?: string[]; x?: number; y?: number }
/**
 * 0.119 Maß: len = Länge einer Linie, dist = Abstand zweier Punkte, dx/dy = waagerechter/senkrechter Abstand,
 * ang = Winkel zwischen zwei Linien (Grad), rad/dia = Radius/Durchmesser. s = Vorzeichen (Richtung), off = Lage der Maßlinie (mm).
 */
export type SkDimKind = 'len' | 'dist' | 'dx' | 'dy' | 'ang' | 'rad' | 'dia';
export interface SkDim {
  id: string; k: SkDimKind; e?: string[]; p?: string[]; v: number; s?: number; off?: number;
  /** Winkel: Richtung der beiden Schenkel (±1 je Linie), damit der Winkel zwischen den Strahlen ab dem Scheitel gilt */
  f?: number[];
  /** 0.218: Wert als Variable oder Formel der PA (z. B. „Länge / 2“); v = Wert mit den Standardwerten */
  x?: string;
}
/** Punkt-Kennung des Nullpunkts der Skizze (für Maße und Beziehungen zum Nullpunkt) */
export const ORIGIN = '0';
export interface SkGeo { pts: SkPt[]; ents: SkEnt[]; cons?: SkCons[]; dims?: SkDim[] }

/** Bereich zum Extrudieren: Außenumriss (gegen den Uhrzeigersinn) und Löcher (im Uhrzeigersinn) */
export interface SkRegion { outer: V2[]; holes: V2[][] }
export interface SkProfile {
  regions: SkRegion[];
  /** alle geschlossenen Umrisse */
  loops: V2[][];
  /** offene Enden oder Abzweigungen (dort ist der Umriss nicht geschlossen) */
  bad: V2[];
  /** Umrisse kreuzen sich */
  crossing: boolean;
}

const TAU = Math.PI * 2;
/** Punkte gelten als gleich, wenn sie näher als das liegen (mm) */
export const SAME = 1e-3;
/** Bogen in Stücke von höchstens so viel Grad zerlegen */
const STEP = (5 * Math.PI) / 180;

let seq = 0;
export const skId = (p: string): string => `${p}${Date.now().toString(36).slice(-4)}${(++seq).toString(36)}`;

export const cloneGeo = (g: SkGeo): SkGeo => ({
  pts: g.pts.map((p) => ({ ...p })), ents: g.ents.map((e) => ({ ...e })),
  ...(g.cons ? { cons: g.cons.map((c) => ({ ...c, ...(c.e ? { e: [...c.e] } : {}), ...(c.p ? { p: [...c.p] } : {}) })) } : {}),
  ...(g.dims ? { dims: g.dims.map((d) => ({ ...d, ...(d.e ? { e: [...d.e] } : {}), ...(d.p ? { p: [...d.p] } : {}) })) } : {}),
});
export const emptyGeo = (): SkGeo => ({ pts: [], ents: [] });
export const ptMap = (g: SkGeo): Map<string, SkPt> => new Map(g.pts.map((p) => [p.id, p]));
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const xy = (p: SkPt | undefined): V2 => (p ? [p.x, p.y] : [0, 0]);
const norm = (a: number) => { let x = a % TAU; if (x < 0) x += TAU; return x; };

/** Fläche eines Umrisses (positiv = gegen den Uhrzeigersinn) */
export function polyArea(pts: V2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

/**
 * Rundung einer Ecke p zwischen a und b: Mittelpunkt, Radius (ggf. gekürzt, damit er auf die Kanten passt)
 * und Bogen von a0 nach a1 (Bogenmaß, kürzester Weg). null = keine Rundung möglich.
 */
export function filletOf(a: V2, p: V2, b: V2, rIn: number, cap = true): { c: V2; r: number; a0: number; a1: number; t0: V2; t1: V2; cut: boolean } | null {
  if (!(rIn > 0)) return null;
  const d1 = [a[0] - p[0], a[1] - p[1]], d2 = [b[0] - p[0], b[1] - p[1]];
  const l1 = Math.hypot(d1[0], d1[1]), l2 = Math.hypot(d2[0], d2[1]);
  if (l1 < 1e-6 || l2 < 1e-6) return null;
  const u1 = [d1[0] / l1, d1[1] / l1], u2 = [d2[0] / l2, d2[1] / l2];
  const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]));
  const ang = Math.acos(cos);
  if (ang < 1e-3 || Math.PI - ang < 1e-3) return null;
  // Abstand Ecke → Berührpunkt; höchstens die halbe (bzw. ganze) Kante
  let t = rIn / Math.tan(ang / 2);
  const tMax = cap ? Math.min(l1, l2) / 2 : Math.min(l1, l2);
  const cut = t > tMax + 1e-9;
  if (cut) t = tMax;
  const r = t * Math.tan(ang / 2);
  const bis = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(bis[0], bis[1]);
  const dc = r / Math.sin(ang / 2);
  const c: V2 = [p[0] + (bis[0] / bl) * dc, p[1] + (bis[1] / bl) * dc];
  const t0: V2 = [p[0] + u1[0] * t, p[1] + u1[1] * t], t1: V2 = [p[0] + u2[0] * t, p[1] + u2[1] * t];
  const a0 = Math.atan2(t0[1] - c[1], t0[0] - c[0]);
  let a1 = Math.atan2(t1[1] - c[1], t1[0] - c[0]);
  while (a1 - a0 > Math.PI) a1 -= TAU;
  while (a0 - a1 > Math.PI) a1 += TAU;
  return { c, r, a0, a1, t0, t1, cut };
}

/** Umriss der alten Skizzen (0.115, Punktliste mit Rundung je Ecke) als Punkte und Elemente */
export function legacyToGeo(pts: V2[] | undefined, r?: number[]): SkGeo {
  const g = emptyGeo();
  const n = pts?.length ?? 0;
  if (!pts || n < 3) return g;
  const add = (v: V2) => { const p = { id: skId('p'), x: v[0], y: v[1] }; g.pts.push(p); return p.id; };
  const ins: string[] = [], outs: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const f = filletOf(a, p, b, Math.max(0, Number(r?.[i]) || 0));
    if (!f) { const id = add(p); ins.push(id); outs.push(id); continue; }
    const t0 = add(f.t0), t1 = add(f.t1), c = add(f.c);
    ins.push(t0); outs.push(t1);
    g.ents.push(f.a1 > f.a0 ? { id: skId('e'), t: 'arc', c, a: t0, b: t1 } : { id: skId('e'), t: 'arc', c, a: t1, b: t0 });
  }
  const m = ptMap(g);
  for (let i = 0; i < n; i++) {
    const a = outs[i], b = ins[(i + 1) % n];
    if (dist(xy(m.get(a)), xy(m.get(b))) > SAME) g.ents.push({ id: skId('e'), t: 'line', a, b });
  }
  return g;
}

/** Geometrie einer Skizze (alte Skizzen werden umgewandelt) */
export function sketchGeoOf(s: { geo?: SkGeo; pts?: V2[]; r?: number[] } | undefined): SkGeo {
  if (!s) return emptyGeo();
  if (s.geo && Array.isArray(s.geo.pts) && Array.isArray(s.geo.ents)) return s.geo;
  return legacyToGeo(s.pts, s.r);
}

// ---------- Bogen ----------

export interface ArcInfo { c: V2; r: number; a0: number; sweep: number }
/** Mittelpunkt, Radius, Startwinkel und Öffnung (0 < sweep ≤ 2π, gegen den Uhrzeigersinn) */
export function arcInfo(e: SkArc | SkCircle, m: Map<string, SkPt>): ArcInfo {
  const c = xy(m.get(e.c));
  if (e.t === 'circle') return { c, r: Math.max(0, e.r), a0: 0, sweep: TAU };
  const a = xy(m.get(e.a)), b = xy(m.get(e.b));
  const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
  let sweep = norm(Math.atan2(b[1] - c[1], b[0] - c[0]) - a0);
  if (sweep < 1e-9) sweep = TAU;
  return { c, r: dist(a, c), a0, sweep };
}

/** Bogen aus drei Punkten (Anfang, Ende, Punkt auf dem Bogen); null = Punkte auf einer Linie */
export function arcFrom3(p1: V2, p2: V2, p3: V2): { c: V2; ccw: boolean } | null {
  const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx = p3[0], cy = p3[1];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const c: V2 = [(a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d];
  // liegt p3 auf dem Weg gegen den Uhrzeigersinn von p1 nach p2?
  const s = Math.atan2(p1[1] - c[1], p1[0] - c[0]);
  const e = norm(Math.atan2(p2[1] - c[1], p2[0] - c[0]) - s), m = norm(Math.atan2(p3[1] - c[1], p3[0] - c[0]) - s);
  return { c, ccw: m < e };
}

/** Tangentialbogen: beginnt in p1 in Richtung dir (Einheitsvektor), endet in p2 */
export function arcTangent(p1: V2, dir: V2, p2: V2): { c: V2; ccw: boolean } | null {
  const n: V2 = [-dir[1], dir[0]];
  const d: V2 = [p2[0] - p1[0], p2[1] - p1[1]];
  const den = 2 * (d[0] * n[0] + d[1] * n[1]);
  if (Math.abs(den) < 1e-9) return null;
  const t = (d[0] * d[0] + d[1] * d[1]) / den;
  return { c: [p1[0] + n[0] * t, p1[1] + n[1] * t], ccw: t > 0 };
}

/** Punkte entlang eines Elements, vom Anfang zum Ende (Kreis: geschlossen, ohne Wiederholung des ersten) */
export function entPoints(e: SkEnt, m: Map<string, SkPt>): V2[] {
  if (e.t === 'line') return [xy(m.get(e.a)), xy(m.get(e.b))];
  const { c, r, a0, sweep } = arcInfo(e, m);
  const n = Math.max(e.t === 'circle' ? 24 : 2, Math.ceil(sweep / STEP));
  const out: V2[] = [];
  const last = e.t === 'circle' ? n - 1 : n;
  for (let k = 0; k <= last; k++) { const t = a0 + (sweep * k) / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  if (e.t === 'arc') { out[0] = xy(m.get(e.a)); out[out.length - 1] = xy(m.get(e.b)); }
  return out;
}

/** Mittelpunkt eines Elements (Linie: Mitte, Bogen: Mitte des Bogens) */
export function entMid(e: SkEnt, m: Map<string, SkPt>): V2 | null {
  if (e.t === 'line') { const a = xy(m.get(e.a)), b = xy(m.get(e.b)); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
  if (e.t === 'circle') return null;
  const { c, r, a0, sweep } = arcInfo(e, m);
  return [c[0] + r * Math.cos(a0 + sweep / 2), c[1] + r * Math.sin(a0 + sweep / 2)];
}

/** Nächster Punkt auf einem Element und Abstand */
export function nearestOn(e: SkEnt, m: Map<string, SkPt>, p: V2): { p: V2; d: number } {
  if (e.t === 'line') {
    const a = xy(m.get(e.a)), b = xy(m.get(e.b));
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const t = L2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
    const q: V2 = [a[0] + t * dx, a[1] + t * dy];
    return { p: q, d: dist(p, q) };
  }
  const { c, r, a0, sweep } = arcInfo(e, m);
  const ang = Math.atan2(p[1] - c[1], p[0] - c[0]);
  let rel = norm(ang - a0);
  if (rel > sweep) rel = rel - sweep < TAU - rel ? sweep : 0;
  const q: V2 = [c[0] + r * Math.cos(a0 + rel), c[1] + r * Math.sin(a0 + rel)];
  return { p: q, d: dist(p, q) };
}

/** Lage eines Punkts auf dem Element: Linie 0…1, Bogen 0…1 der Öffnung, Kreis Winkel 0…2π */
function paramOf(e: SkEnt, m: Map<string, SkPt>, p: V2): number {
  if (e.t === 'line') {
    const a = xy(m.get(e.a)), b = xy(m.get(e.b));
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    return L2 < 1e-12 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2;
  }
  const { c, a0, sweep } = arcInfo(e, m);
  const rel = norm(Math.atan2(p[1] - c[1], p[0] - c[0]) - a0);
  return e.t === 'circle' ? rel : rel / sweep;
}
function pointAt(e: SkEnt, m: Map<string, SkPt>, t: number): V2 {
  if (e.t === 'line') { const a = xy(m.get(e.a)), b = xy(m.get(e.b)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  const { c, r, a0, sweep } = arcInfo(e, m);
  const ang = a0 + (e.t === 'circle' ? t : t * sweep);
  return [c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang)];
}

// ---------- Schnittpunkte ----------

function lineLine(a: V2, b: V2, c: V2, d: V2): V2[] {
  const r: V2 = [b[0] - a[0], b[1] - a[1]], s: V2 = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return [];
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  const eps = 1e-9;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return [];
  return [[a[0] + t * r[0], a[1] + t * r[1]]];
}
function lineCircle(a: V2, b: V2, c: V2, R: number): V2[] {
  const d: V2 = [b[0] - a[0], b[1] - a[1]], f: V2 = [a[0] - c[0], a[1] - c[1]];
  const A = d[0] * d[0] + d[1] * d[1], B = 2 * (f[0] * d[0] + f[1] * d[1]), C = f[0] * f[0] + f[1] * f[1] - R * R;
  if (A < 1e-12) return [];
  let disc = B * B - 4 * A * C;
  if (disc < -1e-9) return [];
  disc = Math.sqrt(Math.max(0, disc));
  const out: V2[] = [];
  for (const t of disc < 1e-9 ? [-B / (2 * A)] : [(-B - disc) / (2 * A), (-B + disc) / (2 * A)]) {
    if (t >= -1e-9 && t <= 1 + 1e-9) out.push([a[0] + t * d[0], a[1] + t * d[1]]);
  }
  return out;
}
function circleCircle(c1: V2, r1: number, c2: V2, r2: number): V2[] {
  const d = dist(c1, c2);
  if (d < 1e-9 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const m: V2 = [c1[0] + (a * (c2[0] - c1[0])) / d, c1[1] + (a * (c2[1] - c1[1])) / d];
  if (h < 1e-9) return [m];
  const ox = (h * (c2[1] - c1[1])) / d, oy = (h * (c2[0] - c1[0])) / d;
  return [[m[0] + ox, m[1] - oy], [m[0] - ox, m[1] + oy]];
}
/** liegt ein Punkt auf dem Kreis innerhalb der Öffnung des Bogens? */
const onArc = (e: SkEnt, m: Map<string, SkPt>, p: V2) => {
  if (e.t !== 'arc') return true;
  const t = paramOf(e, m, p);
  return t >= -1e-7 && t <= 1 + 1e-7;
};

/** Schnittpunkte zweier Elemente */
export function intersect(e1: SkEnt, e2: SkEnt, m: Map<string, SkPt>): V2[] {
  if (e1.t === 'line' && e2.t === 'line') return lineLine(xy(m.get(e1.a)), xy(m.get(e1.b)), xy(m.get(e2.a)), xy(m.get(e2.b)));
  if (e1.t !== 'line' && e2.t === 'line') return intersect(e2, e1, m);
  if (e1.t === 'line') {
    const k = arcInfo(e2 as SkArc | SkCircle, m);
    return lineCircle(xy(m.get(e1.a)), xy(m.get(e1.b)), k.c, k.r).filter((p) => onArc(e2, m, p));
  }
  const k1 = arcInfo(e1, m), k2 = arcInfo(e2 as SkArc | SkCircle, m);
  return circleCircle(k1.c, k1.r, k2.c, k2.r).filter((p) => onArc(e1, m, p) && onArc(e2, m, p));
}

/** Alle Schnittpunkte zwischen den Elementen (für den Fang) */
export function allIntersections(g: SkGeo): V2[] {
  const m = ptMap(g), out: V2[] = [];
  for (let i = 0; i < g.ents.length; i++) for (let j = i + 1; j < g.ents.length; j++) out.push(...intersect(g.ents[i], g.ents[j], m));
  return out;
}

// ---------- Bearbeiten ----------

/** vorhandenen Punkt an dieser Stelle nehmen oder neuen anlegen */
export function ptAt(g: SkGeo, v: V2): string {
  const hit = g.pts.find((p) => Math.abs(p.x - v[0]) < SAME && Math.abs(p.y - v[1]) < SAME);
  if (hit) return hit.id;
  const p = { id: skId('p'), x: v[0], y: v[1] };
  g.pts.push(p);
  return p.id;
}
/** neuer eigener Punkt (auch wenn an dieser Stelle schon einer liegt) */
export function newPt(g: SkGeo, v: V2): string {
  const p = { id: skId('p'), x: v[0], y: v[1] };
  g.pts.push(p);
  return p.id;
}

/** Punkte entfernen, die kein Element mehr benutzt */
export function cleanup(g: SkGeo): void {
  const used = new Set<string>();
  for (const e of g.ents) { if (e.t !== 'line') used.add(e.c); if (e.t !== 'circle') { used.add(e.a); used.add(e.b); } }
  g.pts = g.pts.filter((p) => used.has(p.id));
  pruneRefs(g);
}

/** 0.119 Beziehungen und Maße entfernen, deren Elemente oder Punkte es nicht mehr gibt */
export function pruneRefs(g: SkGeo): void {
  const ents = new Set(g.ents.map((e) => e.id)), pts = new Set([...g.pts.map((p) => p.id), ORIGIN]);
  const ok = (x: { e?: string[]; p?: string[] }) => (x.e ?? []).every((id) => ents.has(id)) && (x.p ?? []).every((id) => pts.has(id));
  if (g.cons) g.cons = g.cons.filter(ok);
  if (g.dims) g.dims = g.dims.filter(ok);
}

/** Stück eines Elements um den Klick zwischen den nächsten Schnittpunkten: lo…hi (Kreis: Winkel, sonst 0…1); null = ganzes Element */
function trimRange(g: SkGeo, e: SkEnt, m: Map<string, SkPt>, click: V2): { lo: number; hi: number } | null {
  const cuts: number[] = [];
  for (const o of g.ents) if (o.id !== e.id) for (const p of intersect(e, o, m)) cuts.push(paramOf(e, m, p));
  const tc = paramOf(e, m, nearestOn(e, m, click).p);
  if (e.t === 'circle') {
    const ang = [...new Set(cuts.map((a) => Math.round(norm(a) * 1e9) / 1e9))].sort((a, b) => a - b);
    if (ang.length < 2) return null;
    for (let i = 0; i < ang.length; i++) {
      const a = ang[i], b = ang[(i + 1) % ang.length];
      if (a < b ? tc >= a && tc <= b : tc >= a || tc <= b) return { lo: a, hi: b };
    }
    return null;
  }
  const eps = 1e-6;
  const inner = cuts.filter((t) => t > eps && t < 1 - eps);
  const lo = Math.max(0, ...inner.filter((t) => t < tc));
  const hi = Math.min(1, ...inner.filter((t) => t > tc));
  return lo <= eps && hi >= 1 - eps ? null : { lo, hi };
}

/** Vorschau fürs Trimmen: das Stück, das wegfallen würde, als Punktliste */
export function trimPiece(g: SkGeo, entId: string, click: V2): V2[] {
  const e = g.ents.find((x) => x.id === entId);
  if (!e) return [];
  const m = ptMap(g);
  const rg = trimRange(g, e, m, click);
  if (!rg) return e.t === 'circle' ? [...entPoints(e, m), entPoints(e, m)[0]] : entPoints(e, m);
  if (e.t === 'line') return [pointAt(e, m, rg.lo), pointAt(e, m, rg.hi)];
  const span = e.t === 'circle' ? norm(rg.hi - rg.lo) || TAU : rg.hi - rg.lo;
  const n = Math.max(2, Math.ceil((span * (e.t === 'circle' ? 1 : arcInfo(e, m).sweep)) / STEP));
  return Array.from({ length: n + 1 }, (_, k) => pointAt(e, m, rg.lo + (span * k) / n));
}

/**
 * Trimmen: das Stück des Elements zwischen den beiden Schnittpunkten um `click` herum entfernen
 * (ohne Schnittpunkt: das ganze Element). Ändert g. true = etwas getrimmt.
 */
export function trimAt(g: SkGeo, entId: string, click: V2): boolean {
  const e = g.ents.find((x) => x.id === entId);
  if (!e) return false;
  const m = ptMap(g);
  const rg = trimRange(g, e, m, click);
  if (!rg) { g.ents = g.ents.filter((x) => x.id !== e.id); cleanup(g); return true; }
  const eps = 1e-6;
  if (e.t === 'circle') {
    // übrig bleibt der Bogen von hi gegen den Uhrzeigersinn bis lo
    const a = ptAt(g, pointAt(e, m, rg.hi)), b = ptAt(g, pointAt(e, m, rg.lo));
    g.ents = g.ents.map((x) => (x.id === e.id ? { id: e.id, t: 'arc', c: e.c, a, b, ...(e.aux ? { aux: true } : {}) } : x));
  } else if (rg.lo <= eps) e.a = ptAt(g, pointAt(e, m, rg.hi));
  else if (rg.hi >= 1 - eps) e.b = ptAt(g, pointAt(e, m, rg.lo));
  else {
    const pLo = ptAt(g, pointAt(e, m, rg.lo)), pHi = ptAt(g, pointAt(e, m, rg.hi));
    g.ents.push({ ...e, id: skId('e'), a: pHi });
    e.b = pLo;
  }
  cleanup(g);
  return true;
}

/** Elemente, die an dieser Stelle einen Endpunkt haben */
function endsAt(g: SkGeo, m: Map<string, SkPt>, v: V2): { e: SkEnt; end: 'a' | 'b' }[] {
  const out: { e: SkEnt; end: 'a' | 'b' }[] = [];
  for (const e of g.ents) {
    if (e.t === 'circle' || e.aux) continue;
    if (dist(xy(m.get(e.a)), v) < SAME) out.push({ e, end: 'a' });
    if (dist(xy(m.get(e.b)), v) < SAME) out.push({ e, end: 'b' });
  }
  return out;
}

/** Ecken, an denen genau zwei Linien zusammenkommen (für die Rundung) */
export function filletCorners(g: SkGeo): V2[] {
  const m = ptMap(g), seen: V2[] = [];
  for (const e of g.ents) {
    if (e.t !== 'line' || e.aux) continue;
    for (const id of [e.a, e.b]) {
      const v = xy(m.get(id));
      if (seen.some((s) => dist(s, v) < SAME)) continue;
      const at = endsAt(g, m, v);
      if (at.length === 2 && at.every((x) => x.e.t === 'line')) seen.push(v);
    }
  }
  return seen;
}

/**
 * Rundung mit Radius r an der Ecke `corner` (zwei Linien). Ändert g.
 * Rückgabe: null = gemacht, sonst ein Hinweis, warum nicht.
 */
export function filletAt(g: SkGeo, corner: V2, r: number): string | null {
  if (!(r > 0)) return 'Bitte zuerst einen Radius größer 0 eingeben.';
  const m = ptMap(g);
  const at = endsAt(g, m, corner);
  if (at.length !== 2 || !at.every((x) => x.e.t === 'line')) return 'Eine Rundung geht nur an einer Ecke zwischen zwei Linien.';
  const [l1, l2] = at as { e: SkLine; end: 'a' | 'b' }[];
  const far1 = xy(m.get(l1.end === 'a' ? l1.e.b : l1.e.a)), far2 = xy(m.get(l2.end === 'a' ? l2.e.b : l2.e.a));
  const f = filletOf(far1, corner, far2, r, false);
  if (!f) return 'Die beiden Linien liegen auf einer Geraden – da gibt es keine Ecke zum Runden.';
  if (f.cut) return `Der Radius ist zu groß für diese Ecke (höchstens ${Math.floor(f.r * 10) / 10} mm).`;
  const t0 = newPt(g, f.t0), t1 = newPt(g, f.t1), c = newPt(g, f.c);
  l1.e[l1.end] = t0;
  l2.e[l2.end] = t1;
  g.ents.push(f.a1 > f.a0 ? { id: skId('e'), t: 'arc', c, a: t0, b: t1 } : { id: skId('e'), t: 'arc', c, a: t1, b: t0 });
  cleanup(g);
  return null;
}

// ---------- geschlossene Bereiche ----------

function segCross(a: V2, b: V2, c: V2, d: V2): boolean {
  const cr = (o: V2, p: V2, q: V2) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
  const e = 1e-9;
  return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}
/** Kreuzen sich Kanten (innerhalb eines Umrisses oder zwischen Umrissen)? */
function loopsCross(loops: V2[][]): boolean {
  const segs: { a: V2; b: V2; l: number; i: number; n: number; x0: number; x1: number; y0: number; y1: number }[] = [];
  loops.forEach((L, l) => L.forEach((a, i) => {
    const b = L[(i + 1) % L.length];
    segs.push({ a, b, l, i, n: L.length, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) });
  }));
  segs.sort((p, q) => p.x0 - q.x0);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    for (let j = i + 1; j < segs.length && segs[j].x0 <= s.x1; j++) {
      const t = segs[j];
      if (t.y0 > s.y1 || t.y1 < s.y0) continue;
      if (s.l === t.l && (Math.abs(s.i - t.i) === 1 || Math.abs(s.i - t.i) === s.n - 1)) continue;
      if (segCross(s.a, s.b, t.a, t.b)) return true;
    }
  }
  return false;
}
function inside(p: V2, poly: V2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Geschlossene Umrisse finden, verschachteln (Loch im Bereich, Insel im Loch …) und Probleme melden */
export function profileOf(g: SkGeo): SkProfile {
  const m = ptMap(g);
  const loops: V2[][] = [];
  const bad: V2[] = [];
  // Knoten = Endpunkte an derselben Stelle
  const nodes: V2[] = [];
  const nodeOf = (id: string) => {
    const v = xy(m.get(id));
    let i = nodes.findIndex((n) => Math.abs(n[0] - v[0]) < SAME && Math.abs(n[1] - v[1]) < SAME);
    if (i < 0) { i = nodes.length; nodes.push(v); }
    return i;
  };
  const edges: { a: number; b: number; pts: V2[] }[] = [];
  for (const e of g.ents) {
    if (e.aux) continue;
    if (e.t === 'circle') { if (e.r > SAME) loops.push(entPoints(e, m)); continue; }
    const a = nodeOf(e.a), b = nodeOf(e.b);
    if (a === b) continue;
    edges.push({ a, b, pts: entPoints(e, m) });
  }
  const at: number[][] = nodes.map(() => []);
  edges.forEach((e, i) => { at[e.a].push(i); at[e.b].push(i); });
  const used = new Uint8Array(edges.length);
  // Zusammenhängende Teile; nur wenn jeder Knoten genau 2 Kanten hat, ist es ein geschlossener Umriss
  for (let s = 0; s < edges.length; s++) {
    if (used[s]) continue;
    const comp: number[] = [], stack = [s];
    const compNodes = new Set<number>();
    used[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      for (const n of [edges[i].a, edges[i].b]) { compNodes.add(n); for (const j of at[n]) if (!used[j]) { used[j] = 1; stack.push(j); } }
    }
    const broken = [...compNodes].filter((n) => at[n].length !== 2);
    if (broken.length) { for (const n of broken) bad.push(nodes[n]); continue; }
    // Umlauf
    const poly: V2[] = [];
    let ei = comp[0], node = edges[ei].a;
    const start = node;
    for (let guard = 0; guard <= comp.length; guard++) {
      const e = edges[ei];
      const fw = e.a === node;
      const pts = fw ? e.pts : [...e.pts].reverse();
      poly.push(...pts.slice(0, -1));
      node = fw ? e.b : e.a;
      if (node === start) break;
      ei = at[node][0] === ei ? at[node][1] : at[node][0];
    }
    if (poly.length >= 3 && Math.abs(polyArea(poly)) > 0.01) loops.push(poly);
  }
  const crossing = loopsCross(loops);
  const regions: SkRegion[] = [];
  if (!crossing) {
    const depth = loops.map((L, i) => loops.reduce((n, o, j) => n + (j !== i && inside(L[0], o) ? 1 : 0), 0));
    const ccw = (L: V2[], want: boolean) => ((polyArea(L) > 0) === want ? L : [...L].reverse());
    const idx = new Map<number, SkRegion>();
    loops.forEach((L, i) => { if (depth[i] % 2 === 0) { const r = { outer: ccw(L, true), holes: [] }; idx.set(i, r); regions.push(r); } });
    loops.forEach((L, i) => {
      if (depth[i] % 2 === 0) return;
      // direkter Elternbereich: umschließt L und liegt eine Stufe höher
      const parent = loops.findIndex((o, j) => j !== i && depth[j] === depth[i] - 1 && inside(L[0], o));
      idx.get(parent)?.holes.push(ccw(L, false));
    });
  }
  return { regions, loops, bad, crossing };
}

/** Umschließender Kasten aller Elemente (ohne Hilfslinien: nur wenn `solidOnly`) */
export function geoBounds(g: SkGeo, solidOnly = false): { u0: number; u1: number; v0: number; v1: number } | null {
  const m = ptMap(g);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const e of g.ents) {
    if (solidOnly && e.aux) continue;
    for (const [u, v] of entPoints(e, m)) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  }
  return Number.isFinite(u0) ? { u0, u1, v0, v1 } : null;
}

/** Fläche aller Bereiche (Löcher abgezogen) in mm² */
export const profileArea = (p: SkProfile): number => p.regions.reduce((s, r) => s + Math.abs(polyArea(r.outer)) - r.holes.reduce((h, x) => h + Math.abs(polyArea(x)), 0), 0);

/** Rechteck als vier Linien */
export function addRect(g: SkGeo, a: V2, b: V2, aux = false): string[] {
  const p = [ptAt(g, a), ptAt(g, [b[0], a[1]]), ptAt(g, b), ptAt(g, [a[0], b[1]])];
  const ids = p.map((id, i) => { const e: SkLine = { id: skId('e'), t: 'line', a: id, b: p[(i + 1) % 4], ...(aux ? { aux: true } : {}) }; g.ents.push(e); return e.id; });
  return ids;
}

/** Zum Speichern: Maße auf 1/1000 mm runden, unbenutzte Punkte weg */
export function cleanGeoForSave(g: SkGeo): SkGeo {
  const c = cloneGeo(g);
  cleanup(c);
  const r = (x: number) => Math.round(x * 1000) / 1000;
  c.pts = c.pts.map((p) => ({ id: p.id, x: r(p.x), y: r(p.y) }));
  c.ents = c.ents.map((e) => {
    const out = { ...e } as SkEnt;
    if (!out.aux) delete out.aux;
    if (out.t === 'circle') out.r = r(out.r);
    return out;
  });
  return c;
}

// ---------- 0.219 weitere Werkzeuge wie in Solid Edge ----------

/** Wie viele Elemente benutzen diesen Punkt (als Ende oder Mitte)? */
function usesOf(g: SkGeo, id: string): number {
  let n = 0;
  for (const e of g.ents) { if (e.t !== 'line' && e.c === id) n++; if (e.t !== 'circle' && (e.a === id || e.b === id)) n++; }
  return n;
}

/**
 * Verlängern bis zum Nächsten: das Ende der Linie, das näher am Klick liegt, bis zum nächsten Element verlängern.
 * Rückgabe: null = gemacht, sonst ein Hinweis.
 */
export function extendAt(g: SkGeo, entId: string, click: V2): string | null {
  const e = g.ents.find((x) => x.id === entId);
  if (!e || e.t !== 'line') return 'Verlängern geht mit Linien. Bitte eine Linie anklicken (nahe dem Ende, das länger werden soll).';
  const m = ptMap(g);
  const a = xy(m.get(e.a)), b = xy(m.get(e.b));
  const atB = dist(click, b) <= dist(click, a);
  const from = atB ? b : a, other = atB ? a : b;
  const L = dist(a, b);
  if (L < SAME) return 'Diese Linie ist zu kurz.';
  const dir: V2 = [(from[0] - other[0]) / L, (from[1] - other[1]) / L];
  // gedachte lange Linie ab dem Ende
  const far: V2 = [from[0] + dir[0] * 1e7, from[1] + dir[1] * 1e7];
  const tm = new Map(m);
  tm.set('__a', { id: '__a', x: from[0], y: from[1] }); tm.set('__b', { id: '__b', x: far[0], y: far[1] });
  const ray: SkLine = { id: '__ray', t: 'line', a: '__a', b: '__b' };
  let best: V2 | null = null, bd = Infinity;
  for (const o of g.ents) {
    if (o.id === e.id) continue;
    for (const p of intersect(ray, o, tm)) {
      const d = (p[0] - from[0]) * dir[0] + (p[1] - from[1]) * dir[1];
      if (d > SAME * 10 && d < bd) { bd = d; best = p; }
    }
  }
  if (!best) return 'In dieser Richtung liegt kein anderes Element, bis zu dem die Linie reichen könnte.';
  const end = atB ? 'b' : 'a';
  const oldId = e[end];
  // hängt am alten Ende noch etwas anderes, bekommt die Linie einen eigenen neuen Punkt
  if (usesOf(g, oldId) > 1) e[end] = ptAt(g, best);
  else { const p = m.get(oldId)!; const hit = g.pts.find((q) => q.id !== oldId && dist(xy(q), best!) < SAME); if (hit) e[end] = hit.id; else { p.x = best[0]; p.y = best[1]; } }
  cleanup(g);
  return null;
}

/** Teilen: Linie oder Bogen an der Klickstelle in zwei Stücke trennen. null = gemacht, sonst Hinweis. */
export function splitAt(g: SkGeo, entId: string, click: V2): string | null {
  const e = g.ents.find((x) => x.id === entId);
  if (!e) return 'Bitte eine Linie oder einen Bogen anklicken.';
  if (e.t === 'circle') return 'Ein Kreis lässt sich nicht teilen. Mit „Trimmen“ kannst du ein Stück herausnehmen.';
  const m = ptMap(g);
  const t = paramOf(e, m, nearestOn(e, m, click).p);
  if (t < 0.01 || t > 0.99) return 'Bitte weiter weg vom Ende klicken.';
  const p = newPt(g, pointAt(e, m, t));
  g.ents.push({ ...e, id: skId('e'), a: p });
  e.b = p;
  // Maße der alten Länge passen nicht mehr
  if (g.dims) g.dims = g.dims.filter((d) => !(d.k === 'len' && d.e?.includes(e.id)));
  return null;
}

/** Versatz: Kopie im Abstand d auf der Seite des Klicks (Linie parallel, Kreis/Bogen mit größerem/kleinerem Radius). */
export function offsetAt(g: SkGeo, entId: string, click: V2, d: number): string | null {
  if (!(d > 0)) return 'Bitte zuerst einen Abstand größer 0 eingeben.';
  const e = g.ents.find((x) => x.id === entId);
  if (!e) return 'Bitte eine Linie, einen Bogen oder einen Kreis anklicken.';
  const m = ptMap(g);
  const aux = e.aux ? { aux: true } : {};
  if (e.t === 'line') {
    const a = xy(m.get(e.a)), b = xy(m.get(e.b));
    const L = dist(a, b);
    if (L < SAME) return 'Diese Linie ist zu kurz.';
    let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
    if ((click[0] - a[0]) * nx + (click[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const pa = newPt(g, [a[0] + nx * d, a[1] + ny * d]), pb = newPt(g, [b[0] + nx * d, b[1] + ny * d]);
    g.ents.push({ id: skId('e'), t: 'line', a: pa, b: pb, ...aux });
    return null;
  }
  const { c, r } = arcInfo(e, m);
  const out = dist(click, c) > r;
  const r2 = out ? r + d : r - d;
  if (!(r2 > SAME)) return `Nach innen geht höchstens ${Math.floor(r * 10) / 10} mm.`;
  const cid = e.c;
  if (e.t === 'circle') { g.ents.push({ id: skId('e'), t: 'circle', c: cid, r: r2, ...aux }); return null; }
  const k = r2 / r;
  const A = xy(m.get(e.a)), B = xy(m.get(e.b));
  const pa = newPt(g, [c[0] + (A[0] - c[0]) * k, c[1] + (A[1] - c[1]) * k]), pb = newPt(g, [c[0] + (B[0] - c[0]) * k, c[1] + (B[1] - c[1]) * k]);
  g.ents.push({ id: skId('e'), t: 'arc', c: cid, a: pa, b: pb, ...aux });
  return null;
}

/** Spiegeln: Kopien der Elemente `ids` an der Linie `axisId`. Punkte auf der Achse werden geteilt. */
export function mirrorEnts(g: SkGeo, ids: string[], axisId: string): string | null {
  const ax = g.ents.find((x) => x.id === axisId);
  if (!ax || ax.t !== 'line') return 'Die Spiegelachse muss eine Linie sein.';
  const m = ptMap(g);
  const a = xy(m.get(ax.a)), b = xy(m.get(ax.b));
  const L = dist(a, b);
  if (L < SAME) return 'Die Spiegelachse ist zu kurz.';
  const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  const mir = (p: V2): V2 => { const t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy; const fx = a[0] + ux * t, fy = a[1] + uy * t; return [2 * fx - p[0], 2 * fy - p[1]]; };
  const map = new Map<string, string>();
  const pt = (id: string) => {
    let n = map.get(id);
    if (!n) { const v = xy(m.get(id)); const w = mir(v); n = dist(v, w) < SAME ? id : ptAt(g, w); map.set(id, n); }
    return n;
  };
  const src = g.ents.filter((x) => ids.includes(x.id) && x.id !== axisId);
  if (!src.length) return 'Bitte zuerst mit „Auswählen“ die Elemente markieren, die gespiegelt werden sollen.';
  for (const e of src) {
    const aux = e.aux ? { aux: true } : {};
    if (e.t === 'line') g.ents.push({ id: skId('e'), t: 'line', a: pt(e.a), b: pt(e.b), ...aux });
    // gespiegelt läuft ein Bogen andersherum: Anfang und Ende tauschen
    else if (e.t === 'arc') g.ents.push({ id: skId('e'), t: 'arc', c: pt(e.c), a: pt(e.b), b: pt(e.a), ...aux });
    else g.ents.push({ id: skId('e'), t: 'circle', c: pt(e.c), r: e.r, ...aux });
  }
  return null;
}

/** Fase an der Ecke `corner` (zwei Linien) mit Abstand d auf beiden Schenkeln. null = gemacht, sonst Hinweis. */
export function chamferAt(g: SkGeo, corner: V2, d: number): string | null {
  if (!(d > 0)) return 'Bitte zuerst einen Abstand größer 0 eingeben.';
  const m = ptMap(g);
  const at = endsAt(g, m, corner);
  if (at.length !== 2 || !at.every((x) => x.e.t === 'line')) return 'Eine Fase geht nur an einer Ecke zwischen zwei Linien.';
  const [l1, l2] = at as { e: SkLine; end: 'a' | 'b' }[];
  const far1 = xy(m.get(l1.end === 'a' ? l1.e.b : l1.e.a)), far2 = xy(m.get(l2.end === 'a' ? l2.e.b : l2.e.a));
  const L1 = dist(corner, far1), L2 = dist(corner, far2);
  if (d >= L1 - SAME || d >= L2 - SAME) return `Die Fase ist zu groß für diese Ecke (höchstens ${Math.floor(Math.min(L1, L2) * 10) / 10} mm).`;
  const p1 = newPt(g, [corner[0] + (far1[0] - corner[0]) * d / L1, corner[1] + (far1[1] - corner[1]) * d / L1]);
  const p2 = newPt(g, [corner[0] + (far2[0] - corner[0]) * d / L2, corner[1] + (far2[1] - corner[1]) * d / L2]);
  l1.e[l1.end] = p1;
  l2.e[l2.end] = p2;
  g.ents.push({ id: skId('e'), t: 'line', a: p1, b: p2 });
  cleanup(g);
  return null;
}
