/**
 * 0.225 Fangen an Hintergründen (DWG/DXF): Endpunkte der Linien in einem Raster-Verzeichnis,
 * damit beim Ziehen einer Maschine schnell der nächste Punkt gefunden wird.
 */
export interface SnapIndex {
  /** nächster Punkt zu (x, y) höchstens `tol` entfernt (Weltkoordinaten, mm) */
  near(x: number, y: number, tol: number): { x: number; y: number; d: number } | null;
  size: number;
}

/** `pts` = x, y, x, y … (Welt, mm); `cell` = Rastergröße (etwa die übliche Fang-Weite) */
export function snapIndex(pts: ArrayLike<number>, cell: number): SnapIndex {
  const c = cell > 0 ? cell : 100;
  const map = new Map<string, number[]>();
  const seen = new Set<string>();
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (!Number.isFinite(x + y)) continue;
    const k0 = `${Math.round(x * 10)},${Math.round(y * 10)}`;
    if (seen.has(k0)) continue;
    seen.add(k0);
    const k = `${Math.floor(x / c)},${Math.floor(y / c)}`;
    const a = map.get(k);
    if (a) a.push(x, y); else map.set(k, [x, y]);
  }
  return {
    size: seen.size,
    near(x, y, tol) {
      const r = Math.max(1, Math.ceil(tol / c));
      const cx = Math.floor(x / c), cy = Math.floor(y / c);
      let best: { x: number; y: number; d: number } | null = null;
      for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
        const a = map.get(`${i},${j}`);
        if (!a) continue;
        for (let k = 0; k < a.length; k += 2) {
          const d = Math.hypot(a[k] - x, a[k + 1] - y);
          if (d <= tol && (!best || d < best.d)) best = { x: a[k], y: a[k + 1], d };
        }
      }
      return best;
    },
  };
}

/**
 * Bester Fang für eine Maschine: `own` = eigene Punkte relativ zur Lage (schon gedreht, mm),
 * `at` = Lage ohne Fang. Liefert die verschobene Lage und den getroffenen Punkt.
 */
export function snapPlace(idx: SnapIndex, at: { x: number; y: number }, own: { x: number; y: number }[], tol: number):
  { x: number; y: number; hit: { x: number; y: number } } | null {
  let best: { x: number; y: number; hit: { x: number; y: number }; d: number } | null = null;
  for (const o of own) {
    const q = idx.near(at.x + o.x, at.y + o.y, tol);
    if (q && (!best || q.d < best.d)) best = { x: q.x - o.x, y: q.y - o.y, hit: { x: q.x, y: q.y }, d: q.d };
  }
  return best && { x: best.x, y: best.y, hit: best.hit };
}
