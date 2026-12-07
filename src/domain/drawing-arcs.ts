/**
 * 0.420 (Basti): Kreise und Bögen in den 2D-Linien einer Zeichnungsansicht finden – für den Fang „Kreismitte“
 * beim Bemaßen. Projizierte Kreise kommen als Kette kurzer, gleich langer Linien mit gleichem Knick an.
 *
 * segs: je 4 Zahlen x1, y1, x2, y2. Ergebnis: Kreise (Mitte, Radius, voll/Bogen) und je Linie der Kreis (-1 = keiner).
 */
export interface Arc2 { x: number; y: number; r: number; full: boolean }

const MIN = (0.2 * Math.PI) / 180, MAX = (50 * Math.PI) / 180;

export function findArcs2d(segs: ArrayLike<number>): { arcs: Arc2[]; segArc: Int32Array } {
  const nSeg = Math.floor(segs.length / 4);
  const segArc = new Int32Array(nSeg).fill(-1);
  const arcs: Arc2[] = [];
  if (nSeg < 4) return { arcs, segArc };
  // gleiche Punkte zusammenführen (Raster 0,05 mm)
  const ids = new Map<string, number>();
  const px: number[] = [], py: number[] = [];
  const vOf = new Int32Array(nSeg * 2);
  for (let i = 0; i < nSeg * 2; i++) {
    const x = segs[i * 2], y = segs[i * 2 + 1];
    const k = `${Math.round(x * 20)},${Math.round(y * 20)}`;
    let id = ids.get(k);
    if (id === undefined) { id = px.length; ids.set(k, id); px.push(x); py.push(y); }
    vOf[i] = id;
  }
  const adj: number[][] = Array.from({ length: px.length }, () => []);
  const seen = new Set<string>();
  for (let s = 0; s < nSeg; s++) {
    const a = vOf[s * 2], b = vOf[s * 2 + 1];
    if (a === b) continue;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    adj[a].push(s); adj[b].push(s);
  }
  const other = (s: number, v: number) => (vOf[s * 2] === v ? vOf[s * 2 + 1] : vOf[s * 2]);
  const used = new Uint8Array(nSeg);
  const chains: { vs: number[]; ss: number[]; closed: boolean }[] = [];
  const walk = (start: number, s0: number) => {
    const vs = [start], ss: number[] = [];
    let v = start, s = s0;
    while (!used[s]) {
      used[s] = 1; ss.push(s);
      v = other(s, v); vs.push(v);
      if (v === start || adj[v].length !== 2) break;
      s = adj[v][0] === s ? adj[v][1] : adj[v][0];
    }
    if (ss.length) chains.push({ vs, ss, closed: v === start && adj[start].length === 2 });
  };
  for (let v = 0; v < px.length; v++) if (adj[v].length !== 2) for (const s of adj[v]) walk(v, s);
  for (let v = 0; v < px.length; v++) for (const s of adj[v]) if (!used[s]) walk(v, s);

  /** Knick am Punkt vs[j] (zwischen Linie j-1 und j): Winkel mit Vorzeichen, null = passt nicht zu einem Bogen */
  const turn = (vs: number[], j: number): number | null => {
    const a = vs[j - 1], b = vs[j], c = vs[j + 1];
    const x1 = px[b] - px[a], y1 = py[b] - py[a], x2 = px[c] - px[b], y2 = py[c] - py[b];
    const l1 = Math.hypot(x1, y1), l2 = Math.hypot(x2, y2);
    if (l1 < 1e-6 || l2 < 1e-6 || Math.max(l1, l2) / Math.min(l1, l2) > 2) return null;
    const ang = Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2);
    return Math.abs(ang) < MIN || Math.abs(ang) > MAX ? null : ang;
  };
  const circleOf = (ids: number[]): { x: number; y: number; r: number } | null => {
    const a = ids[0], b = ids[Math.floor(ids.length / 2)], c = ids[ids.length - 1] === a ? ids[Math.floor(ids.length / 4)] : ids[ids.length - 1];
    const ax = px[a], ay = py[a], bx = px[b], by = py[b], cx = px[c], cy = py[c];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    const r = Math.hypot(ax - x, ay - y);
    for (const v of ids) if (Math.abs(Math.hypot(px[v] - x, py[v] - y) - r) > Math.max(0.5, r * 0.02)) return null;
    return { x, y, r };
  };
  for (const ch of chains) {
    const { vs, ss } = ch;
    if (ss.length < 3) continue;
    // Läufe mit gleichem Drehsinn und ähnlichem Knick
    let i0 = 0;
    const flush = (i1: number) => {
      // Linien i0 … i1-1 bilden vielleicht einen Bogen
      if (i1 - i0 < 3) return;
      const ids = vs.slice(i0, i1 + 1);
      const c = circleOf(ids);
      if (!c) return;
      const full = ch.closed && i0 === 0 && i1 === ss.length;
      const k = arcs.length;
      arcs.push({ ...c, full });
      for (let j = i0; j < i1; j++) segArc[ss[j]] = k;
    };
    let ref: number | null = null;
    for (let j = 1; j < ss.length; j++) {
      const t = turn(vs, j);
      const ok = t !== null && (ref === null || (Math.sign(t) === Math.sign(ref) && Math.abs(t) < Math.abs(ref) * 1.6 + 0.01 && Math.abs(t) > Math.abs(ref) / 1.6 - 0.01));
      if (ok) { if (ref === null) ref = t; continue; }
      flush(j);
      i0 = j; ref = null;
    }
    // geschlossener Ring: Knick am Anfang auch prüfen
    if (ch.closed && i0 === 0) {
      const t = turn([vs[vs.length - 2], ...vs.slice(0, 2)], 1);
      if (t === null) { flush(ss.length); continue; }
    }
    flush(ss.length);
  }
  return { arcs, segArc };
}
