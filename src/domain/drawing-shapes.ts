/**
 * 0.262 (Basti): eigene Formen in der Zeichnung – Linie, Polylinie (auch Rechteck), Kreis, Bogen –
 * und die Grundfunktionen Verschieben, Kopieren, Drehen, Skalieren, Spiegeln, Versatz, Trimmen.
 *
 * Alles rechnet in einer ebenen Lage (Blatt-mm, y nach unten – oder Welt-mm einer Ansicht, y nach oben).
 * Bogen: Mitte c, Radius r, von Winkel a0 bis a1 in Richtung wachsender Winkel (Bogenmaß, 0 = +x).
 * Abbildungen (Drehen, Spiegeln, Blatt ↔ Welt) gehen über eine affine Matrix; gespiegelt (det < 0) tauschen a0/a1.
 */
import type { LineDash } from './drawing-sheet';

export interface P { x: number; y: number }
export type ShapeGeo =
  | { kind: 'line'; a: P; b: P }
  | { kind: 'poly'; pts: P[]; closed?: boolean }
  | { kind: 'circle'; c: P; r: number }
  | { kind: 'arc'; c: P; r: number; a0: number; a1: number };
export interface ShapeStyle {
  /** Linienbreite (Blatt-mm) */
  w?: number;
  dash?: LineDash;
  /** #rrggbb, fehlt = schwarz */
  color?: string;
}
/** gespeicherte Form: view = gehört zu dieser Ansicht (Lage in Welt-mm, wandert mit), fehlt = frei auf dem Blatt (Blatt-mm) */
export type SheetShape = ShapeGeo & ShapeStyle & { id: string; view?: string };

const TAU = Math.PI * 2;
const EPS = 1e-7;
/** Winkel auf [0, 2π) */
export const normAng = (a: number) => { const r = a % TAU; return r < 0 ? r + TAU : r; };
/** Öffnung eines Bogens (0, 2π] */
export const sweepOf = (a0: number, a1: number) => { const s = normAng(a1 - a0); return s < 1e-9 ? TAU : s; };
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const onArc = (a0: number, a1: number, t: number, tol = 1e-9) => normAng(t - a0) <= sweepOf(a0, a1) + tol;
export const arcPt = (c: P, r: number, t: number): P => ({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });

// ---------- Matrix ----------
/** x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Mat = [number, number, number, number, number, number];
export const IDENT: Mat = [1, 0, 0, 1, 0, 0];
export const apply = (m: Mat, p: P): P => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const applyDir = (m: Mat, x: number, y: number): P => ({ x: m[0] * x + m[2] * y, y: m[1] * x + m[3] * y });
/** erst n, dann m */
export const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const translate = (dx: number, dy: number): Mat => [1, 0, 0, 1, dx, dy];
export function rotateAbout(p: P, ang: number): Mat {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [c, s, -s, c, p.x - c * p.x + s * p.y, p.y - s * p.x - c * p.y];
}
export function scaleAbout(p: P, f: number): Mat { return [f, 0, 0, f, p.x * (1 - f), p.y * (1 - f)]; }
/** an der Geraden durch a und b spiegeln */
export function mirrorAbout(a: P, b: P): Mat {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
  const cc = (dx * dx - dy * dy) / l2, ss = (2 * dx * dy) / l2;
  // Spiegelung durch den Ursprung: [cc, ss, ss, -cc], dann verschoben
  const m: Mat = [cc, ss, ss, -cc, 0, 0];
  const q = apply(m, a);
  return [cc, ss, ss, -cc, a.x - q.x, a.y - q.y];
}
export const det = (m: Mat) => m[0] * m[3] - m[1] * m[2];

/** Form mit einer Matrix abbilden (Kreise bleiben Kreise – Matrix muss ähnlich sein: drehen/spiegeln/gleichmäßig skalieren) */
export function mapGeo<T extends ShapeGeo>(g: T, m: Mat): T {
  const k = Math.sqrt(Math.abs(det(m)));
  switch (g.kind) {
    case 'line': return { ...g, a: apply(m, g.a), b: apply(m, g.b) };
    case 'poly': return { ...g, pts: g.pts.map((p) => apply(m, p)) };
    case 'circle': return { ...g, c: apply(m, g.c), r: g.r * k };
    case 'arc': {
      const d0 = applyDir(m, Math.cos(g.a0), Math.sin(g.a0)), d1 = applyDir(m, Math.cos(g.a1), Math.sin(g.a1));
      const t0 = normAng(Math.atan2(d0.y, d0.x)), t1 = normAng(Math.atan2(d1.y, d1.x));
      const full = sweepOf(g.a0, g.a1) >= TAU - 1e-9;
      const [a0, a1] = det(m) < 0 ? [t1, t0] : [t0, t1];
      return { ...g, c: apply(m, g.c), r: g.r * k, a0, a1: full ? a0 + TAU : a1 };
    }
  }
}

// ---------- Eigenschaften ----------
export function geoBox(g: ShapeGeo): { minX: number; minY: number; maxX: number; maxY: number } {
  const pts: P[] = [];
  if (g.kind === 'line') pts.push(g.a, g.b);
  else if (g.kind === 'poly') pts.push(...g.pts);
  else if (g.kind === 'circle') pts.push({ x: g.c.x - g.r, y: g.c.y - g.r }, { x: g.c.x + g.r, y: g.c.y + g.r });
  else {
    pts.push(arcPt(g.c, g.r, g.a0), arcPt(g.c, g.r, g.a1));
    for (let q = 0; q < 4; q++) if (onArc(g.a0, g.a1, (q * Math.PI) / 2)) pts.push(arcPt(g.c, g.r, (q * Math.PI) / 2));
  }
  return {
    minX: Math.min(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)),
    maxX: Math.max(...pts.map((p) => p.x)), maxY: Math.max(...pts.map((p) => p.y)),
  };
}

/** Fangpunkte einer Form: Enden, Mitten, Kreismitte, Quadranten */
export function snapPoints(g: ShapeGeo): { p: P; kind: 'Ende' | 'Mitte' | 'Zentrum' }[] {
  const out: { p: P; kind: 'Ende' | 'Mitte' | 'Zentrum' }[] = [];
  if (g.kind === 'line') out.push({ p: g.a, kind: 'Ende' }, { p: g.b, kind: 'Ende' }, { p: { x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 }, kind: 'Mitte' });
  else if (g.kind === 'poly') {
    g.pts.forEach((p) => out.push({ p, kind: 'Ende' }));
    segsOf(g).forEach(([a, b]) => out.push({ p: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, kind: 'Mitte' }));
  } else if (g.kind === 'circle') {
    out.push({ p: g.c, kind: 'Zentrum' });
    for (let q = 0; q < 4; q++) out.push({ p: arcPt(g.c, g.r, (q * Math.PI) / 2), kind: 'Ende' });
  } else {
    out.push({ p: g.c, kind: 'Zentrum' }, { p: arcPt(g.c, g.r, g.a0), kind: 'Ende' }, { p: arcPt(g.c, g.r, g.a1), kind: 'Ende' },
      { p: arcPt(g.c, g.r, g.a0 + sweepOf(g.a0, g.a1) / 2), kind: 'Mitte' });
  }
  return out;
}

const segsOf = (g: { pts: P[]; closed?: boolean }): [P, P][] => {
  const s: [P, P][] = [];
  for (let i = 0; i + 1 < g.pts.length; i++) s.push([g.pts[i], g.pts[i + 1]]);
  if (g.closed && g.pts.length > 2) s.push([g.pts[g.pts.length - 1], g.pts[0]]);
  return s;
};

/** nächster Punkt auf der Form */
export function nearestOn(g: ShapeGeo, p: P): { p: P; d: number } {
  const seg = (a: P, b: P) => {
    const lx = b.x - a.x, ly = b.y - a.y, l2 = lx * lx + ly * ly;
    const u = l2 < EPS ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * lx + (p.y - a.y) * ly) / l2));
    const q = { x: a.x + lx * u, y: a.y + ly * u };
    return { p: q, d: dist(p, q) };
  };
  if (g.kind === 'line') return seg(g.a, g.b);
  if (g.kind === 'poly') return segsOf(g).map(([a, b]) => seg(a, b)).reduce((m, x) => (x.d < m.d ? x : m), { p: g.pts[0] ?? p, d: g.pts[0] ? dist(p, g.pts[0]) : Infinity });
  const t = Math.atan2(p.y - g.c.y, p.x - g.c.x);
  if (g.kind === 'circle' || onArc(g.a0, g.a1, t)) { const q = arcPt(g.c, g.r, t); return { p: q, d: dist(p, q) }; }
  const e0 = arcPt(g.c, g.r, g.a0), e1 = arcPt(g.c, g.r, g.a1);
  return dist(p, e0) < dist(p, e1) ? { p: e0, d: dist(p, e0) } : { p: e1, d: dist(p, e1) };
}

export function geoLength(g: ShapeGeo): number {
  if (g.kind === 'line') return dist(g.a, g.b);
  if (g.kind === 'poly') return segsOf(g).reduce((s, [a, b]) => s + dist(a, b), 0);
  if (g.kind === 'circle') return TAU * g.r;
  return g.r * sweepOf(g.a0, g.a1);
}

// ---------- SVG ----------
const n3 = (v: number) => (Math.round(v * 1000) / 1000).toString();
/** Pfad (d) einer Form; Kreis als zwei Halbbögen (klappt auch im PDF) */
export function geoPath(g: ShapeGeo): string {
  if (g.kind === 'line') return `M${n3(g.a.x)} ${n3(g.a.y)}L${n3(g.b.x)} ${n3(g.b.y)}`;
  if (g.kind === 'poly') return g.pts.map((p, i) => `${i ? 'L' : 'M'}${n3(p.x)} ${n3(p.y)}`).join('') + (g.closed ? 'Z' : '');
  if (g.kind === 'circle') {
    const { c, r } = g;
    return `M${n3(c.x - r)} ${n3(c.y)}A${n3(r)} ${n3(r)} 0 1 1 ${n3(c.x + r)} ${n3(c.y)}A${n3(r)} ${n3(r)} 0 1 1 ${n3(c.x - r)} ${n3(c.y)}`;
  }
  const s = sweepOf(g.a0, g.a1);
  if (s >= TAU - 1e-9) return geoPath({ kind: 'circle', c: g.c, r: g.r });
  const p0 = arcPt(g.c, g.r, g.a0), p1 = arcPt(g.c, g.r, g.a1);
  // wachsender Winkel = sweep-flag 1 (gilt in der Lage, in der gezeichnet wird)
  return `M${n3(p0.x)} ${n3(p0.y)}A${n3(g.r)} ${n3(g.r)} 0 ${s > Math.PI ? 1 : 0} 1 ${n3(p1.x)} ${n3(p1.y)}`;
}

// ---------- Bogen aus 3 Punkten ----------
export function arcFrom3(p1: P, p2: P, p3: P): { kind: 'arc'; c: P; r: number; a0: number; a1: number } | null {
  const ax = p1.x, ay = p1.y, bx = p2.x, by = p2.y, cx = p3.x, cy = p3.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const c = { x: ux, y: uy };
  const t1 = normAng(Math.atan2(ay - uy, ax - ux)), t2 = normAng(Math.atan2(by - uy, bx - ux)), t3 = normAng(Math.atan2(cy - uy, cx - ux));
  // Bogen von p1 nach p2 über p3 (p3 = Punkt auf dem Bogen)
  const ccw = normAng(t3 - t1) < normAng(t2 - t1);
  return ccw ? { kind: 'arc', c, r: dist(c, p1), a0: t1, a1: t2 } : { kind: 'arc', c, r: dist(c, p1), a0: t2, a1: t1 };
}

// ---------- Schnittpunkte ----------
/** Grundelement zum Schneiden: Strecke oder (Teil-)Kreis */
export type Prim = { t: 'seg'; a: P; b: P } | { t: 'arc'; c: P; r: number; a0: number; a1: number; full?: boolean };
export function primsOf(g: ShapeGeo): Prim[] {
  if (g.kind === 'line') return [{ t: 'seg', a: g.a, b: g.b }];
  if (g.kind === 'poly') return segsOf(g).map(([a, b]) => ({ t: 'seg' as const, a, b }));
  if (g.kind === 'circle') return [{ t: 'arc', c: g.c, r: g.r, a0: 0, a1: TAU, full: true }];
  return [{ t: 'arc', c: g.c, r: g.r, a0: g.a0, a1: g.a1 }];
}
function lineLine(a: P, b: P, c: P, d: P): P[] {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return [];
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  const tol = 1e-9;
  if (t < -tol || t > 1 + tol || u < -tol || u > 1 + tol) return [];
  return [{ x: a.x + rx * t, y: a.y + ry * t }];
}
function lineCircle(a: P, b: P, c: P, r: number): P[] {
  const dx = b.x - a.x, dy = b.y - a.y, fx = a.x - c.x, fy = a.y - c.y;
  const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - r * r;
  const disc = B * B - 4 * A * C;
  if (A < 1e-12 || disc < 0) return [];
  const sq = Math.sqrt(disc);
  const ts = disc < 1e-12 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)];
  return ts.filter((t) => (t >= -1e-9 && t <= 1 + 1e-9)).map((t) => ({ x: a.x + dx * t, y: a.y + dy * t }));
}
function circleCircle(c1: P, r1: number, c2: P, r2: number): P[] {
  const d = dist(c1, c2);
  if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const mx = c1.x + (a * (c2.x - c1.x)) / d, my = c1.y + (a * (c2.y - c1.y)) / d;
  const ox = (h * (c2.y - c1.y)) / d, oy = (h * (c2.x - c1.x)) / d;
  return h < 1e-9 ? [{ x: mx, y: my }] : [{ x: mx + ox, y: my - oy }, { x: mx - ox, y: my + oy }];
}
const onPrimArc = (q: Extract<Prim, { t: 'arc' }>, p: P) => q.full || onArc(q.a0, q.a1, Math.atan2(p.y - q.c.y, p.x - q.c.x), 1e-7);
export function intersectPrims(p: Prim, q: Prim): P[] {
  if (p.t === 'seg' && q.t === 'seg') return lineLine(p.a, p.b, q.a, q.b);
  if (p.t === 'seg' && q.t === 'arc') return lineCircle(p.a, p.b, q.c, q.r).filter((x) => onPrimArc(q, x));
  if (p.t === 'arc' && q.t === 'seg') return intersectPrims(q, p);
  const a = p as Extract<Prim, { t: 'arc' }>, b = q as Extract<Prim, { t: 'arc' }>;
  return circleCircle(a.c, a.r, b.c, b.r).filter((x) => onPrimArc(a, x) && onPrimArc(b, x));
}

// ---------- Trimmen ----------
/**
 * Stück zwischen den beiden Schnittpunkten um den Klickpunkt entfernen (wie Solid Edge/AutoCAD).
 * Ohne Schnittpunkt verschwindet die ganze Form. Ergebnis: übrig bleibende Formen (0, 1 oder 2).
 */
export function trimGeo(g: ShapeGeo, click: P, cutters: Prim[]): ShapeGeo[] {
  const own = primsOf(g);
  const hits: P[] = [];
  for (const a of own) for (const c of cutters) hits.push(...intersectPrims(a, c));
  // eigene Ecken einer Polylinie sind keine Schnittpunkte; Selbstschnitte schon
  if (g.kind === 'poly') for (let i = 0; i < own.length; i++) for (let j = i + 2; j < own.length; j++) {
    if (g.closed && i === 0 && j === own.length - 1) continue;
    hits.push(...intersectPrims(own[i], own[j]));
  }
  if (g.kind === 'line') {
    const L = dist(g.a, g.b);
    if (L < EPS) return [];
    const par = (p: P) => ((p.x - g.a.x) * (g.b.x - g.a.x) + (p.y - g.a.y) * (g.b.y - g.a.y)) / (L * L);
    const tc = par(nearestOn(g, click).p);
    const ts = hits.map(par).filter((t) => t > 1e-6 && t < 1 - 1e-6);
    const lo = Math.max(0, ...ts.filter((t) => t < tc)), hi = Math.min(1, ...ts.filter((t) => t > tc));
    const at = (t: number): P => ({ x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t });
    const out: ShapeGeo[] = [];
    if (lo > 0) out.push({ kind: 'line', a: g.a, b: at(lo) });
    if (hi < 1) out.push({ kind: 'line', a: at(hi), b: g.b });
    return out;
  }
  if (g.kind === 'circle' || g.kind === 'arc') {
    const a0 = g.kind === 'arc' ? g.a0 : 0;
    const sw = g.kind === 'arc' ? sweepOf(g.a0, g.a1) : TAU;
    const par = (p: P) => normAng(Math.atan2(p.y - g.c.y, p.x - g.c.x) - a0);
    const tc = par(click);
    const ts = hits.map(par).filter((t) => t > 1e-6 && t < sw - 1e-6);
    if (g.kind === 'circle') {
      if (ts.length < 2) return [];
      // Stück um den Klick: nächster Schnitt davor/danach (im Kreis herum)
      const before = ts.filter((t) => t < tc), after = ts.filter((t) => t > tc);
      const lo = before.length ? Math.max(...before) : Math.max(...ts);
      const hi = after.length ? Math.min(...after) : Math.min(...ts);
      return [{ kind: 'arc', c: g.c, r: g.r, a0: normAng(hi), a1: normAng(lo) }];
    }
    if (tc > sw) return [g];
    const lo = Math.max(0, ...ts.filter((t) => t < tc)), hi = Math.min(sw, ...ts.filter((t) => t > tc));
    const out: ShapeGeo[] = [];
    if (lo > 1e-6) out.push({ kind: 'arc', c: g.c, r: g.r, a0: normAng(a0), a1: normAng(a0 + lo) });
    if (hi < sw - 1e-6) out.push({ kind: 'arc', c: g.c, r: g.r, a0: normAng(a0 + hi), a1: normAng(a0 + sw) });
    return out;
  }
  // Polylinie: Lage als Bogenlänge entlang der Linie
  const segs = segsOf(g);
  const cum: number[] = [0];
  segs.forEach(([a, b]) => cum.push(cum[cum.length - 1] + dist(a, b)));
  const total = cum[cum.length - 1];
  if (total < EPS) return [];
  const par = (p: P) => {
    let best = { s: 0, d: Infinity };
    segs.forEach(([a, b], i) => {
      const q = nearestOn({ kind: 'line', a, b }, p);
      if (q.d < best.d) best = { s: cum[i] + dist(a, q.p), d: q.d };
    });
    return best.s;
  };
  const at = (s: number): P => {
    for (let i = 0; i < segs.length; i++) {
      if (s <= cum[i + 1] + 1e-12 || i === segs.length - 1) {
        const [a, b] = segs[i], l = cum[i + 1] - cum[i];
        const u = l < EPS ? 0 : Math.max(0, Math.min(1, (s - cum[i]) / l));
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
      }
    }
    return g.pts[g.pts.length - 1];
  };
  /** Punkte der Polylinie zwischen s0 und s1 (s1 > s0, bei geschlossenen auch über den Anfang hinweg) */
  const piece = (s0: number, s1: number): P[] => {
    const pts: P[] = [at(s0)];
    const n = segs.length;
    for (let k = 0; k < 2 * n; k++) {
      const i = k % n, s = cum[i + 1] + (k >= n ? total : 0);
      if (s > s0 + 1e-9 && s < s1 - 1e-9) pts.push(segs[i][1]);
    }
    pts.push(at(s1 > total ? s1 - total : s1));
    return pts.filter((p, i, arr) => i === 0 || dist(p, arr[i - 1]) > 1e-9);
  };
  const tc = par(click);
  const ts = [...new Set(hits.map(par).map((s) => Math.round(s * 1e7) / 1e7))].filter((s) => (g.closed ? true : s > 1e-6 && s < total - 1e-6));
  if (g.closed) {
    if (ts.length < 2) return [];
    const before = ts.filter((t) => t < tc), after = ts.filter((t) => t > tc);
    const lo = before.length ? Math.max(...before) : Math.max(...ts);
    const hi = after.length ? Math.min(...after) : Math.min(...ts);
    const s0 = hi, s1 = lo <= hi ? lo + total : lo;
    return [{ kind: 'poly', pts: piece(s0, s1) }];
  }
  const lo = Math.max(0, ...ts.filter((t) => t < tc)), hi = Math.min(total, ...ts.filter((t) => t > tc));
  const out: ShapeGeo[] = [];
  if (lo > 1e-6) { const pts = piece(0, lo); out.push(pts.length === 2 ? { kind: 'line', a: pts[0], b: pts[1] } : { kind: 'poly', pts }); }
  if (hi < total - 1e-6) { const pts = piece(hi, total); out.push(pts.length === 2 ? { kind: 'line', a: pts[0], b: pts[1] } : { kind: 'poly', pts }); }
  return out;
}

// ---------- Versatz ----------
/** Abstand d (≥ 0) zur Seite, auf der `side` liegt; null = geht nicht (Radius würde ≤ 0) */
export function offsetGeo(g: ShapeGeo, d: number, side: P): ShapeGeo | null {
  if (g.kind === 'circle' || g.kind === 'arc') {
    const out = dist(side, g.c) > g.r;
    const r = out ? g.r + d : g.r - d;
    return r > 1e-6 ? { ...g, r } : null;
  }
  const pts = g.kind === 'line' ? [g.a, g.b] : g.pts;
  const closed = g.kind === 'poly' && !!g.closed && pts.length > 2;
  const segs = segsOf({ pts, closed });
  if (!segs.length) return null;
  // Seite am nächstgelegenen Stück bestimmen: links (+) oder rechts (−) in Laufrichtung
  let best = { i: 0, d: Infinity };
  segs.forEach(([a, b], i) => { const q = nearestOn({ kind: 'line', a, b }, side); if (q.d < best.d) best = { i, d: q.d }; });
  const [sa, sb] = segs[best.i];
  const cr = (sb.x - sa.x) * (side.y - sa.y) - (sb.y - sa.y) * (side.x - sa.x);
  const sgn = cr >= 0 ? 1 : -1;
  const lines = segs.map(([a, b]) => {
    const l = dist(a, b) || 1;
    const nx = (-(b.y - a.y) / l) * d * sgn, ny = ((b.x - a.x) / l) * d * sgn;
    return [{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }] as [P, P];
  });
  if (g.kind === 'line') return { kind: 'line', a: lines[0][0], b: lines[0][1] };
  // Ecken: Schnitt der verschobenen Nachbarstücke (Gehrung)
  const join = (p: [P, P], q: [P, P]): P => {
    const rx = p[1].x - p[0].x, ry = p[1].y - p[0].y, sx = q[1].x - q[0].x, sy = q[1].y - q[0].y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-12) return p[1];
    const t = ((q[0].x - p[0].x) * sy - (q[0].y - p[0].y) * sx) / den;
    return { x: p[0].x + rx * t, y: p[0].y + ry * t };
  };
  const n = lines.length;
  const out: P[] = [];
  if (closed) for (let i = 0; i < n; i++) out.push(join(lines[(i + n - 1) % n], lines[i]));
  else {
    out.push(lines[0][0]);
    for (let i = 1; i < n; i++) out.push(join(lines[i - 1], lines[i]));
    out.push(lines[n - 1][1]);
  }
  return { kind: 'poly', pts: out, ...(closed ? { closed: true } : {}) };
}

/** Rechteck aus zwei Ecken (geschlossene Polylinie – bleibt beim Drehen richtig) */
export const rectGeo = (a: P, b: P): ShapeGeo => ({ kind: 'poly', closed: true, pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] });

// ---------- Speichern ----------
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rp = (p: P): P => ({ x: r3(p.x), y: r3(p.y) });
export function roundGeo<T extends ShapeGeo>(g: T): T {
  if (g.kind === 'line') return { ...g, a: rp(g.a), b: rp(g.b) };
  if (g.kind === 'poly') return { ...g, pts: g.pts.map(rp) };
  if (g.kind === 'circle') return { ...g, c: rp(g.c), r: r3(g.r) };
  return { ...g, c: rp(g.c), r: r3(g.r), a0: Math.round(g.a0 * 1e6) / 1e6, a1: Math.round(g.a1 * 1e6) / 1e6 };
}
const isP = (p: unknown): p is P => !!p && typeof p === 'object' && Number.isFinite((p as P).x) && Number.isFinite((p as P).y);
/** gelesene Formen prüfen (kaputte fallen weg) */
export function cleanShapes(raw: unknown): SheetShape[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = (raw as SheetShape[]).filter((s) => {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string') return false;
    if (s.kind === 'line') return isP(s.a) && isP(s.b);
    if (s.kind === 'poly') return Array.isArray(s.pts) && s.pts.length >= 2 && s.pts.every(isP);
    if (s.kind === 'circle') return isP(s.c) && s.r > 0;
    if (s.kind === 'arc') return isP(s.c) && s.r > 0 && Number.isFinite(s.a0) && Number.isFinite(s.a1);
    return false;
  });
  return out.length ? out : undefined;
}
export const geoOf = (s: SheetShape): ShapeGeo => {
  if (s.kind === 'line') return { kind: 'line', a: s.a, b: s.b };
  if (s.kind === 'poly') return { kind: 'poly', pts: s.pts, ...(s.closed ? { closed: true } : {}) };
  if (s.kind === 'circle') return { kind: 'circle', c: s.c, r: s.r };
  return { kind: 'arc', c: s.c, r: s.r, a0: s.a0, a1: s.a1 };
};
export const styleOf = (s: SheetShape): ShapeStyle & { id: string; view?: string } => ({
  id: s.id, ...(s.view ? { view: s.view } : {}), ...(s.w ? { w: s.w } : {}), ...(s.dash && s.dash !== 'solid' ? { dash: s.dash } : {}), ...(s.color && s.color !== '#000000' ? { color: s.color } : {}),
});
export const SHAPE_LABELS: Record<ShapeGeo['kind'], string> = { line: 'Linie', poly: 'Polylinie', circle: 'Kreis', arc: 'Bogen' };
