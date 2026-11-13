/**
 * 0.119 Löser für Beziehungen und Maße einer Skizze.
 * Unbekannte = Koordinaten aller Punkte (außer festgehaltenen) und Radien der Kreise.
 * Jede Beziehung/jedes Maß ist eine Gleichung (Rest = 0). Gelöst wird mit Newton-Schritten kleinster Änderung
 * (Gauß-Newton, Minimum-Norm), damit sich beim Ziehen nur bewegt, was sich bewegen muss.
 * Freiheitsgrade = Unbekannte − Rang der Gleichungen.
 */
import { ORIGIN, type SkCons, type SkDim, type SkEnt, type SkGeo } from './geo';

type Vec = number[];
interface Res { vi: number[]; f: (x: Vec) => number; scale: number }
interface Sys { x: Vec; res: Res[]; write: (x: Vec) => void }

const wrapPi = (a: number) => { let x = a % (2 * Math.PI); if (x > Math.PI) x -= 2 * Math.PI; if (x < -Math.PI) x += 2 * Math.PI; return x; };

/** Gleichungssystem aufbauen. fixed = Punkte, die nicht bewegt werden dürfen (z. B. der gezogene). */
function build(g: SkGeo, fixed: Set<string>, extra: { cons?: SkCons[]; dims?: SkDim[] } = {}): Sys {
  const x: Vec = [];
  const pIdx = new Map<string, number>();
  const pConst = new Map<string, [number, number]>([[ORIGIN, [0, 0]]]);
  for (const p of g.pts) {
    if (fixed.has(p.id)) pConst.set(p.id, [p.x, p.y]);
    else { pIdx.set(p.id, x.length); x.push(p.x, p.y); }
  }
  const rIdx = new Map<string, number>();
  for (const e of g.ents) if (e.t === 'circle') { rIdx.set(e.id, x.length); x.push(e.r); }
  const ents = new Map(g.ents.map((e) => [e.id, e]));
  /** Punkt als Funktion der Unbekannten */
  const P = (id: string): { vi: number[]; get: (x: Vec) => [number, number] } => {
    const i = pIdx.get(id);
    if (i !== undefined) return { vi: [i, i + 1], get: (v) => [v[i], v[i + 1]] };
    const c = pConst.get(id) ?? [0, 0];
    return { vi: [], get: () => c };
  };
  const R = (e: SkEnt): { vi: number[]; get: (x: Vec) => number } => {
    if (e.t === 'circle') { const i = rIdx.get(e.id)!; return { vi: [i], get: (v) => v[i] }; }
    if (e.t === 'arc') { const c = P(e.c), a = P(e.a); return { vi: [...c.vi, ...a.vi], get: (v) => { const [cx, cy] = c.get(v), [ax, ay] = a.get(v); return Math.hypot(ax - cx, ay - cy); } }; }
    const a = P(e.a), b = P(e.b);
    return { vi: [...a.vi, ...b.vi], get: (v) => { const [ax, ay] = a.get(v), [bx, by] = b.get(v); return Math.hypot(bx - ax, by - ay); } };
  };
  const D = (e: SkEnt): { vi: number[]; get: (x: Vec) => [number, number] } => {
    if (e.t !== 'line') return { vi: [], get: () => [1, 0] };
    const a = P(e.a), b = P(e.b);
    return { vi: [...a.vi, ...b.vi], get: (v) => { const [ax, ay] = a.get(v), [bx, by] = b.get(v); return [bx - ax, by - ay]; } };
  };
  const res: Res[] = [];
  const add = (vi: number[], f: (x: Vec) => number, scale = 1) => { const u = [...new Set(vi)]; if (u.length) res.push({ vi: u, f, scale }); };
  // Bogen: Ende b liegt auf dem Radius (Abstand c–b = Abstand c–a)
  for (const e of g.ents) {
    if (e.t !== 'arc') continue;
    const c = P(e.c), a = P(e.a), b = P(e.b);
    add([...c.vi, ...a.vi, ...b.vi], (v) => { const [cx, cy] = c.get(v), [ax, ay] = a.get(v), [bx, by] = b.get(v); return Math.hypot(bx - cx, by - cy) - Math.hypot(ax - cx, ay - cy); });
  }
  const unit = (d: [number, number]): [number, number] => { const L = Math.hypot(d[0], d[1]) || 1; return [d[0] / L, d[1] / L]; };
  for (const c of [...(g.cons ?? []), ...(extra.cons ?? [])]) {
    const E = (c.e ?? []).map((id) => ents.get(id)).filter((e): e is SkEnt => !!e);
    const Ps = (c.p ?? []).map(P);
    switch (c.k) {
      case 'h': case 'v': {
        let pair: { vi: number[]; get: (x: Vec) => [number, number] }[] = [];
        if (E[0]?.t === 'line') pair = [P(E[0].a), P(E[0].b)];
        else if (Ps.length === 2) pair = Ps;
        if (pair.length !== 2) break;
        const k = c.k === 'h' ? 1 : 0;
        add([...pair[0].vi, ...pair[1].vi], (v) => pair[1].get(v)[k] - pair[0].get(v)[k]);
        break;
      }
      case 'ax': case 'ay': {
        if (Ps.length !== 2) break;
        const k = c.k === 'ax' ? 0 : 1;
        add([...Ps[0].vi, ...Ps[1].vi], (v) => Ps[1].get(v)[k] - Ps[0].get(v)[k]);
        break;
      }
      case 'par': case 'perp': {
        if (E.length !== 2 || E[0].t !== 'line' || E[1].t !== 'line') break;
        const d1 = D(E[0]), d2 = D(E[1]);
        add([...d1.vi, ...d2.vi], (v) => {
          const a = unit(d1.get(v)), b = unit(d2.get(v));
          return c.k === 'par' ? a[0] * b[1] - a[1] * b[0] : a[0] * b[0] + a[1] * b[1];
        }, 1e-3);
        break;
      }
      case 'eq': {
        if (E.length !== 2) break;
        const r1 = R(E[0]), r2 = R(E[1]);
        add([...r1.vi, ...r2.vi], (v) => r1.get(v) - r2.get(v));
        break;
      }
      case 'tan': {
        const ln = E.find((e) => e.t === 'line'), cv = E.find((e) => e.t !== 'line');
        if (!ln || !cv || ln.t !== 'line') break;
        // gemeinsamer Endpunkt (z. B. Rundung): Radius steht dort senkrecht auf der Linie
        const shared = cv.t === 'arc' ? [ln.a, ln.b].find((id) => id === cv.a || id === cv.b) : undefined;
        if (shared) {
          const s0 = P(shared), o = P(shared === ln.a ? ln.b : ln.a), m0 = P(cv.c);
          add([...s0.vi, ...o.vi, ...m0.vi], (v) => {
            const [sx, sy] = s0.get(v), [ox, oy] = o.get(v), [mx, my] = m0.get(v);
            const u = unit([ox - sx, oy - sy]), w = unit([sx - mx, sy - my]);
            return u[0] * w[0] + u[1] * w[1];
          }, 1e-3);
          break;
        }
        const a = P(ln.a), b = P(ln.b), m = P(cv.c), r = R(cv);
        // Abstand Mitte–Gerade = Radius (mit Vorzeichen der aktuellen Seite)
        const sideOf = (v: Vec) => { const [ax, ay] = a.get(v), [bx, by] = b.get(v), [mx, my] = m.get(v); const L = Math.hypot(bx - ax, by - ay) || 1; return ((bx - ax) * (my - ay) - (by - ay) * (mx - ax)) / L; };
        const sgn = Math.sign(sideOf(x)) || 1;
        add([...a.vi, ...b.vi, ...m.vi, ...r.vi], (v) => sgn * sideOf(v) - r.get(v));
        break;
      }
      case 'fix': {
        if (Ps.length !== 1) break;
        const p = Ps[0], fx = c.x ?? 0, fy = c.y ?? 0;
        add(p.vi, (v) => p.get(v)[0] - fx);
        add(p.vi, (v) => p.get(v)[1] - fy);
        break;
      }
    }
  }
  for (const d of [...(g.dims ?? []), ...(extra.dims ?? [])]) {
    const E = (d.e ?? []).map((id) => ents.get(id)).filter((e): e is SkEnt => !!e);
    const s = d.s ?? 1;
    switch (d.k) {
      case 'len': if (E[0]?.t === 'line') { const r = R(E[0]); add(r.vi, (v) => r.get(v) - d.v); } break;
      case 'rad': case 'dia': if (E[0] && E[0].t !== 'line') { const r = R(E[0]); const f = d.k === 'dia' ? 2 : 1; add(r.vi, (v) => f * r.get(v) - d.v); } break;
      case 'dist': case 'dx': case 'dy': {
        const ps = (d.p ?? []).map(P);
        if (ps.length !== 2) break;
        add([...ps[0].vi, ...ps[1].vi], (v) => {
          const [ax, ay] = ps[0].get(v), [bx, by] = ps[1].get(v);
          if (d.k === 'dist') return Math.hypot(bx - ax, by - ay) - d.v;
          return (d.k === 'dx' ? bx - ax : by - ay) - s * d.v;
        });
        break;
      }
      case 'ang': {
        if (E.length !== 2 || E[0].t !== 'line' || E[1].t !== 'line') break;
        const d1 = D(E[0]), d2 = D(E[1]);
        const f1 = d.f?.[0] ?? 1, f2 = d.f?.[1] ?? 1;
        add([...d1.vi, ...d2.vi], (v) => {
          const a0 = d1.get(v), b0 = d2.get(v), a = [f1 * a0[0], f1 * a0[1]], b = [f2 * b0[0], f2 * b0[1]];
          return wrapPi(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) - (s * d.v * Math.PI) / 180);
        }, 1e-3);
        break;
      }
    }
  }
  const write = (v: Vec) => {
    for (const p of g.pts) { const i = pIdx.get(p.id); if (i !== undefined) { p.x = v[i]; p.y = v[i + 1]; } }
    for (const e of g.ents) if (e.t === 'circle') { const i = rIdx.get(e.id)!; e.r = Math.max(1e-6, v[i]); }
  };
  return { x, res, write };
}

/** Zeilen der Jacobi-Matrix (dünn besetzt, numerisch) */
function jac(sys: Sys, x: Vec): { rows: Map<number, number>[]; r: number[] } {
  const r = sys.res.map((q) => q.f(x));
  const rows = sys.res.map((q, k) => {
    const row = new Map<number, number>();
    for (const i of q.vi) {
      const h = 1e-6 * Math.max(1, Math.abs(x[i]));
      const old = x[i];
      x[i] = old + h; const fp = q.f(x);
      x[i] = old - h; const fm = q.f(x);
      x[i] = old;
      const d = (fp - fm) / (2 * h);
      if (Math.abs(d) > 1e-14) row.set(i, d);
    }
    void k;
    return row;
  });
  return { rows, r };
}

/** Lineares Gleichungssystem A y = b (A symmetrisch, positiv semidefinit) mit kleiner Dämpfung */
function solveLin(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c];
    if (Math.abs(piv) < 1e-14) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / piv;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-14 ? 0 : row[n] / row[i]));
}

const norm2 = (r: number[], sys: Sys) => r.reduce((s, v, i) => s + (v / sys.res[i].scale) ** 2, 0);
/** Toleranz: Längen 1/10000 mm, Winkel/Verhältnisse entsprechend */
const TOL = 1e-8;

/**
 * Skizze so ändern, dass alle Beziehungen und Maße stimmen. fixed = Punkte, die bleiben sollen.
 * Rückgabe true = gelöst (g geändert), false = Widerspruch (g unverändert).
 */
export function solveSketch(g: SkGeo, fixed: Set<string> = new Set()): boolean {
  const sys = build(g, fixed);
  if (!sys.res.length) return true;
  const x = [...sys.x];
  let { rows, r } = jac(sys, x);
  let e = norm2(r, sys);
  for (let it = 0; it < 60 && e > TOL; it++) {
    const m = rows.length;
    // A = J Jᵀ + λ I
    const A = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    for (let i = 0; i < m; i++) {
      for (let j = i; j < m; j++) {
        let s = 0;
        const [a, b] = rows[i].size < rows[j].size ? [rows[i], rows[j]] : [rows[j], rows[i]];
        for (const [k, v] of a) { const w = b.get(k); if (w !== undefined) s += v * w; }
        A[i][j] = A[j][i] = s;
      }
      A[i][i] += 1e-10;
    }
    const y = solveLin(A, r);
    const dx = new Array<number>(x.length).fill(0);
    rows.forEach((row, i) => { for (const [k, v] of row) dx[k] -= v * y[i]; });
    // Schrittweite: so lange halbieren, bis der Fehler kleiner wird
    let t = 1, ok = false;
    for (let h = 0; h < 12; h++, t /= 2) {
      const xn = x.map((v, i) => v + t * dx[i]);
      const rn = sys.res.map((q) => q.f(xn));
      const en = norm2(rn, sys);
      if (en < e) { for (let i = 0; i < x.length; i++) x[i] = xn[i]; ok = true; break; }
    }
    if (!ok) break;
    ({ rows, r } = jac(sys, x));
    e = norm2(r, sys);
  }
  if (!(e <= 1e-6) || x.some((v) => !Number.isFinite(v))) return false;
  // keine Lösung, bei der Linien oder Bögen auf einen Punkt zusammenfallen
  const before = sizes(g);
  const trial = JSON.parse(JSON.stringify(g)) as SkGeo;
  build(trial, fixed).write(x);
  const after = sizes(trial);
  if (after.some((v, i) => v < 0.01 && before[i] >= 0.01)) return false;
  sys.write(x);
  return true;
}

/** Länge jeder Linie bzw. Radius jedes Bogens/Kreises */
function sizes(g: SkGeo): number[] {
  const m = new Map(g.pts.map((p) => [p.id, p] as const));
  const d = (a: string, b: string) => { const p = m.get(a), q = m.get(b); return p && q ? Math.hypot(q.x - p.x, q.y - p.y) : 0; };
  return g.ents.map((e) => (e.t === 'line' ? d(e.a, e.b) : e.t === 'arc' ? d(e.c, e.a) : e.r));
}

/** Rang der Gleichungen (Gauß mit Spaltenpivot) */
function rankOf(rows: Map<number, number>[], n: number): number {
  const M = rows.map((row) => { const a = new Array<number>(n).fill(0); for (const [k, v] of row) a[k] = v; return a; });
  let rank = 0;
  for (let c = 0; c < n && rank < M.length; c++) {
    let p = rank;
    for (let r = rank + 1; r < M.length; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-7) continue;
    [M[rank], M[p]] = [M[p], M[rank]];
    for (let r = rank + 1; r < M.length; r++) {
      const f = M[r][c] / M[rank][c];
      if (f) for (let k = c; k < n; k++) M[r][k] -= f * M[rank][k];
    }
    rank++;
  }
  return rank;
}

/** Freiheitsgrade der Skizze (0 = voll bestimmt) */
export function freedom(g: SkGeo, extra: { cons?: SkCons[]; dims?: SkDim[] } = {}): number {
  const sys = build(g, new Set(), extra);
  if (!sys.x.length) return 0;
  const x = [...sys.x];
  // Zeilen normieren, damit Winkel- und Längengleichungen gleich zählen
  const rows = jac(sys, x).rows.map((row) => { let L = 0; for (const v of row.values()) L += v * v; L = Math.sqrt(L) || 1; return new Map([...row].map(([k, v]) => [k, v / L])); });
  return sys.x.length - rankOf(rows, sys.x.length);
}

/**
 * Beziehung oder Maß hinzufügen: prüft, ob es schon bestimmt ist (überflüssig) oder widerspricht.
 * Rückgabe null = übernommen (g gelöst), sonst Hinweistext.
 */
export function addRule(g: SkGeo, rule: { cons?: SkCons; dim?: SkDim }): string | null {
  const before = freedom(g);
  const after = freedom(g, { cons: rule.cons ? [rule.cons] : [], dims: rule.dim ? [rule.dim] : [] });
  if (after >= before) return rule.dim ? 'Dieses Maß ist durch andere Maße oder Beziehungen schon festgelegt.' : 'Das ist durch andere Maße oder Beziehungen schon festgelegt.';
  const trial: SkGeo = JSON.parse(JSON.stringify(g)) as SkGeo;
  if (rule.cons) (trial.cons ??= []).push(rule.cons);
  if (rule.dim) (trial.dims ??= []).push(rule.dim);
  if (!solveSketch(trial)) return 'Das passt nicht zu den vorhandenen Maßen und Beziehungen.';
  // zurück in g schreiben (Objekte bleiben dieselben)
  const tp = new Map(trial.pts.map((p) => [p.id, p])), te = new Map(trial.ents.map((e) => [e.id, e]));
  for (const p of g.pts) { const q = tp.get(p.id); if (q) { p.x = q.x; p.y = q.y; } }
  for (const e of g.ents) { const q = te.get(e.id); if (e.t === 'circle' && q?.t === 'circle') e.r = q.r; }
  if (rule.cons) (g.cons ??= []).push(rule.cons);
  if (rule.dim) (g.dims ??= []).push(rule.dim);
  return null;
}

/** Aktueller Messwert eines Maßes (für neue Maße und die Anzeige) */
export function measure(g: SkGeo, d: SkDim): { v: number; s: number } {
  const m = new Map(g.pts.map((p) => [p.id, p] as const));
  const P = (id: string): [number, number] => { const p = m.get(id); return p ? [p.x, p.y] : [0, 0]; };
  const E = (d.e ?? []).map((id) => g.ents.find((e) => e.id === id));
  switch (d.k) {
    case 'len': { const e = E[0]; if (e?.t !== 'line') return { v: 0, s: 1 }; const a = P(e.a), b = P(e.b); return { v: Math.hypot(b[0] - a[0], b[1] - a[1]), s: 1 }; }
    case 'rad': case 'dia': {
      const e = E[0];
      if (!e || e.t === 'line') return { v: 0, s: 1 };
      const r = e.t === 'circle' ? e.r : Math.hypot(P(e.a)[0] - P(e.c)[0], P(e.a)[1] - P(e.c)[1]);
      return { v: d.k === 'dia' ? 2 * r : r, s: 1 };
    }
    case 'dist': case 'dx': case 'dy': {
      const [a, b] = (d.p ?? []).map(P);
      if (!a || !b) return { v: 0, s: 1 };
      if (d.k === 'dist') return { v: Math.hypot(b[0] - a[0], b[1] - a[1]), s: 1 };
      const dv = d.k === 'dx' ? b[0] - a[0] : b[1] - a[1];
      return { v: Math.abs(dv), s: dv < 0 ? -1 : 1 };
    }
    case 'ang': {
      const [e1, e2] = E;
      if (e1?.t !== 'line' || e2?.t !== 'line') return { v: 0, s: 1 };
      const f1 = d.f?.[0] ?? 1, f2 = d.f?.[1] ?? 1;
      const a = [f1 * (P(e1.b)[0] - P(e1.a)[0]), f1 * (P(e1.b)[1] - P(e1.a)[1])], b = [f2 * (P(e2.b)[0] - P(e2.a)[0]), f2 * (P(e2.b)[1] - P(e2.a)[1])];
      const ang = (Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180) / Math.PI;
      return { v: Math.abs(ang), s: ang < 0 ? -1 : 1 };
    }
  }
}
