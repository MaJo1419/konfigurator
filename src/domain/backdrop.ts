/**
 * 0.219 Hintergründe (DWG/DXF) – reine Geometrie, ohne Layer.
 *
 * Eine DWG/DXF wird einmal beim Einfügen in Linienstücke zerlegt (Bögen, Kreise, Ellipsen, Splines, Polylinien
 * mit Bögen, Blöcke …). Gespeichert wird nur diese Linienliste (komprimiert, siehe data/backdrop-storage.ts),
 * in der Anlage stehen Name, Farbe, Ein/Aus und die Lage zum Nullpunkt „Basis“.
 *
 * Koordinaten: x/y in der Einheit der Zeichnung, bezogen auf `base` (damit auch Lagepläne mit großen
 * Landeskoordinaten genau bleiben – Float32 hat nur ~7 Stellen).
 */

import { cadSpecials, lineSegs, lineWidth, mtextLines, wrapLines, type StrokeFont } from './backdrop-text';

/** Ein Hintergrund in einer Anlage */
export interface Backdrop {
  id: string;
  /** Dateiname, z. B. „Halle 3.dwg“ (umbenennbar) */
  name: string;
  /** Linienliste in der Ablage (backdropFiles) */
  fileId: string;
  /** Farbe aller Linien, z. B. '#3b82f6' */
  color: string;
  /** im 3D/Grundriss sichtbar */
  visible: boolean;
  /** Einheit der Zeichnung (1 Zeichnungseinheit = so viele mm) */
  unit: BackdropUnit;
  /**
   * 0.219 Maßstab der Zeichnung als Nenner (1:100 → 100). Fehlt = 1:1.
   * Eine Zeichnungseinheit ist in echt UNIT_MM[unit] × scale mm.
   */
  scale?: number;
  /** Lage: Verschiebung in mm (nach Drehung), Drehung um Z in Grad (um den Nullpunkt der DWG) */
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Bezugspunkt der gespeicherten Linien (in Zeichnungseinheiten) */
  base: [number, number];
  /** Ausdehnung der Linien (relativ zu base, Zeichnungseinheiten) */
  min: [number, number];
  max: [number, number];
  /** Anzahl Linienstücke */
  segs: number;
  /** gespeicherte Größe (komprimiert, Bytes) */
  bytes: number;
  /** 0.220: Linien auch in der Zeichnung (Ansicht von oben) zeigen, in ihrer Farbe */
  toDrawing?: boolean;
  /**
   * 0.225 Teile der Zeichnung (je Blockname, Texte, Bemaßungen, übrige Linien) – in der gespeicherten
   * Linienliste liegen sie hintereinander in dieser Reihenfolge. Fehlt bei älteren Hintergründen.
   */
  groups?: BackdropGroup[];
  createdAt: number;
}

/** 0.225 ein Teil eines Hintergrunds, z. B. alle Blöcke „Baum“ */
export interface BackdropGroup {
  /** l = übrige Linien, t = Texte, d = Bemaßungen, a = Blöcke ohne Namen, x = weitere Blöcke, b:<Name> = Block */
  key: string;
  name: string;
  /** Anzahl Linienstücke */
  segs: number;
  /** wie oft eingefügt (bei Blöcken) bzw. Anzahl Texte */
  n: number;
  /** ausgeblendet */
  hidden?: boolean;
  /** eigene Farbe (sonst die des Hintergrunds) */
  color?: string;
}

export type BackdropUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft';
export const UNIT_MM: Record<BackdropUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
export const UNIT_LABEL: Record<BackdropUnit, string> = { mm: 'mm', cm: 'cm', m: 'm', in: 'Zoll', ft: 'Fuß' };
/** höchstens so viele Hintergründe je Anlage */
export const MAX_BACKDROPS = 10;
/** Farben zur Auswahl (gut sichtbar auf hell und dunkel) */
export const BACKDROP_COLORS = ['#3b82f6', '#16a34a', '#f97316', '#a855f7', '#e11d48', '#0891b2', '#ca8a04', '#64748b'];

/** DWG-Einheit (Kopf INSUNITS) → unsere Einheit; unbekannt = mm */
export function unitFromInsunits(n: number | undefined): BackdropUnit {
  switch (n) {
    case 1: return 'in';
    case 2: return 'ft';
    case 5: return 'cm';
    case 6: return 'm';
    default: return 'mm';
  }
}

// ---------- Zerlegen in Linienstücke ----------

type P = { x: number; y: number; z?: number };
/** 2D-Abbildung x' = a·x + c·y + e, y' = b·x + d·y + f */
type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const tr = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const rot = (a: number): M => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
const scl = (sx: number, sy: number): M => [sx, 0, 0, sy, 0, 0];
/** OCS mit Normale (0,0,−1): x gespiegelt (häufig bei gespiegelten Blöcken/Bögen) */
const ocs = (e: DwgEnt): M => ((e.extrusionDirection?.z ?? 1) < 0 ? scl(-1, 1) : ID);

/** Minimal-Typen der gelesenen Zeichnung (aus @mlightcad/libredwg-web, nur was wir brauchen) */
export interface DwgLike {
  header?: { INSUNITS?: number };
  entities: DwgEnt[];
  tables: {
    BLOCK_RECORD?: { entries: { name: string; basePoint?: P; entities?: DwgEnt[] }[] };
    LAYER?: { entries: { name: string; off?: boolean; frozen?: boolean }[] };
  };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DwgEnt = { type: string; layer?: string; isInPaperSpace?: boolean; isVisible?: boolean } & Record<string, any>;

export interface Flattened {
  /** Linienstücke x1,y1,x2,y2 … relativ zu base (nach `groups` geordnet) */
  data: Float32Array;
  /** 0.225 Teile (Blöcke, Texte …) in der Reihenfolge der Linien */
  groups: BackdropGroup[];
  base: [number, number];
  min: [number, number];
  max: [number, number];
  unit: BackdropUnit;
  /** übersprungene Arten mit Anzahl, z. B. { TEXT: 12 } */
  skipped: Record<string, number>;
}

/** Bögen: Schrittweite höchstens 360/72 = 5° */
const ARC_STEP = Math.PI / 36;
const MAX_SEGS = 2_000_000;
/** höchstens so viele Blocknamen einzeln, der Rest kommt zu „Weitere Blöcke“ */
const MAX_GROUPS = 300;

export function flattenDwg(db: DwgLike, font?: StrokeFont): Flattened {
  /** Linien je Teil (Schlüssel siehe BackdropGroup.key) */
  const parts = new Map<string, { name: string; out: number[]; n: number }>();
  const part = (key: string, name: string) => {
    let g = parts.get(key);
    if (!g) { g = { name, out: [], n: 0 }; parts.set(key, g); }
    return g;
  };
  let out: number[] = part('l', 'Linien').out;
  let total = 0;
  const skipped: Record<string, number> = {};
  const hiddenLayers = new Set((db.tables.LAYER?.entries ?? []).filter((l) => l.off || l.frozen).map((l) => l.name));
  const blocks = new Map((db.tables.BLOCK_RECORD?.entries ?? []).map((b) => [b.name, b]));
  const skip = (t: string) => { skipped[t] = (skipped[t] ?? 0) + 1; };

  const seg = (m: M, a: P, b: P) => {
    if (total >= MAX_SEGS) return;
    const ax = m[0] * a.x + m[2] * a.y + m[4], ay = m[1] * a.x + m[3] * a.y + m[5];
    const bx = m[0] * b.x + m[2] * b.y + m[4], by = m[1] * b.x + m[3] * b.y + m[5];
    if (!Number.isFinite(ax + ay + bx + by)) return;
    if (ax === bx && ay === by) return;
    out.push(ax, ay, bx, by);
    total++;
  };
  const poly = (m: M, pts: P[], closed = false) => {
    for (let i = 1; i < pts.length; i++) seg(m, pts[i - 1], pts[i]);
    if (closed && pts.length > 2) seg(m, pts[pts.length - 1], pts[0]);
  };
  const arcPts = (c: P, r: number, a0: number, a1: number): P[] => {
    let sw = a1 - a0;
    while (sw <= 0) sw += Math.PI * 2;
    const n = Math.max(2, Math.ceil(sw / ARC_STEP));
    const pts: P[] = [];
    for (let i = 0; i <= n; i++) { const a = a0 + (sw * i) / n; pts.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }); }
    return pts;
  };
  /** Polylinie mit Ausbuchtungen (bulge = tan(Winkel/4)) */
  const bulgePts = (vs: (P & { bulge?: number })[], closed: boolean): P[] => {
    const v = closed && vs.length > 1 ? [...vs, vs[0]] : vs;
    const pts: P[] = [];
    for (let i = 0; i < v.length; i++) {
      const a = v[i];
      pts.push(a);
      const b = v[i + 1];
      const bu = a.bulge ?? 0;
      if (!b || Math.abs(bu) < 1e-9) continue;
      const th = 4 * Math.atan(bu);
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d < 1e-12) continue;
      const r = d / (2 * Math.sin(Math.abs(th) / 2));
      // Mitte: von der Sehnenmitte senkrecht, Seite nach Vorzeichen
      const h = r * Math.cos(Math.abs(th) / 2) * Math.sign(bu);
      const cx = (a.x + b.x) / 2 - (dy / d) * h, cy = (a.y + b.y) / 2 + (dx / d) * h;
      const a0 = Math.atan2(a.y - cy, a.x - cx);
      const n = Math.max(2, Math.ceil(Math.abs(th) / ARC_STEP));
      for (let k = 1; k < n; k++) {
        const t = a0 + (th * k) / n;
        pts.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
      }
    }
    return closed && pts.length > 1 ? pts.slice(0, -1) : pts;
  };
  const nurbs = (cps: P[], deg: number, knots: number[], w?: number[]): P[] => {
    const n = cps.length;
    if (n < 2 || knots.length < n + deg + 1) return cps;
    const t0 = knots[deg], t1 = knots[n];
    const steps = Math.min(400, Math.max(16, n * 8));
    const pts: P[] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s === steps ? t1 - 1e-10 * (t1 - t0) : t0 + ((t1 - t0) * s) / steps;
      let k = deg;
      while (k < n - 1 && knots[k + 1] <= t) k++;
      const d: { x: number; y: number; w: number }[] = [];
      for (let j = 0; j <= deg; j++) {
        const p = cps[k - deg + j], ww = w?.[k - deg + j] ?? 1;
        d.push({ x: p.x * ww, y: p.y * ww, w: ww });
      }
      for (let r = 1; r <= deg; r++) {
        for (let j = deg; j >= r; j--) {
          const i = k - deg + j;
          const den = knots[i + deg - r + 1] - knots[i];
          const al = den === 0 ? 0 : (t - knots[i]) / den;
          d[j] = { x: (1 - al) * d[j - 1].x + al * d[j].x, y: (1 - al) * d[j - 1].y + al * d[j].y, w: (1 - al) * d[j - 1].w + al * d[j].w };
        }
      }
      pts.push({ x: d[deg].x / d[deg].w, y: d[deg].y / d[deg].w });
    }
    return pts;
  };

  /** Textzeilen als Linien; `t` = Abbildung Text (Höhe 1, Grundlinie der 1. Zeile bei y = 0) → Zeichnung */
  const textLines = (t: M, lines: string[], align: 0 | 1 | 2, gap: number) => {
    if (!font) return;
    lines.forEach((l, i) => {
      const w = lineWidth(font, l);
      const mm = mul(t, tr(align === 0 ? 0 : align === 1 ? -w / 2 : -w, -i * gap));
      lineSegs(font, l, (x1, y1, x2, y2) => seg(mm, { x: x1, y: y1 }, { x: x2, y: y2 }));
    });
  };
  /** TEXT / ATTRIB (Grundform DwgTextBase) */
  const text = (tb: DwgEnt, e: DwgEnt, m: M) => {
    const h = tb.textHeight || 0;
    const str = cadSpecials(String(tb.text ?? '')).replace(/\s+$/, '');
    if (!font || !(h > 0) || !str.trim()) return;
    const w = lineWidth(font, str);
    const xs = tb.xScale || 1;
    const ha = tb.halign ?? 0, va = tb.valign ?? 0;
    const sp = tb.startPoint ?? { x: 0, y: 0 }, ep = tb.endPoint ?? sp;
    let at: P = sp, ang = tb.rotation ?? 0, hx = h * xs, hy = h, dx = 0;
    if (ha === 3 || ha === 5) {
      // ausgerichtet/eingepasst: zwischen Start- und Endpunkt
      const len = Math.hypot(ep.x - sp.x, ep.y - sp.y);
      if (len > 0 && w > 0) {
        ang = Math.atan2(ep.y - sp.y, ep.x - sp.x);
        hx = len / w;
        if (ha === 3) hy = hx;
      }
    } else if (ha !== 0 || va !== 0) {
      at = ep;
      dx = ha === 1 || ha === 4 ? -w / 2 : ha === 2 ? -w : 0;
    }
    const dy = ha === 4 || va === 2 ? -0.5 : va === 3 ? -1 : va === 1 ? 0.3 : 0;
    const gen = tb.generationFlag ?? 0;
    const obl = Math.tan(tb.obliqueAngle ?? 0);
    const t = mul(mul(mul(mul(m, ocs(tb.extrusionDirection ? tb : e)), tr(at.x, at.y)), rot(ang)),
      mul(scl(gen & 2 ? -1 : 1, gen & 4 ? -1 : 1), mul([hx, 0, hy * obl, hy, 0, 0], tr(dx, dy))));
    textLines(t, [str], 0, 0);
  };
  const mtext = (e: DwgEnt, m: M) => {
    const h = e.textHeight || 0;
    if (!font || !(h > 0)) return;
    let lines = mtextLines(String(e.text ?? ''));
    if (e.rectWidth > 0) lines = wrapLines(font, lines, e.rectWidth / h);
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (!lines.length) return;
    const ap = Math.min(9, Math.max(1, e.attachmentPoint ?? 1)) - 1;
    const col = (ap % 3) as 0 | 1 | 2, row = Math.floor(ap / 3);
    const gap = (5 / 3) * (e.lineSpacing || 1);
    const all = 1 + (lines.length - 1) * gap;
    const y0 = row === 0 ? -1 : row === 1 ? -1 + all / 2 : -1 + all;
    const d = e.direction;
    const ang = d && Math.hypot(d.x, d.y) > 1e-9 ? Math.atan2(d.y, d.x) : (e.rotation ?? 0);
    const t = mul(mul(mul(mul(m, ocs(e)), tr(e.insertionPoint.x, e.insertionPoint.y)), rot(ang)), mul(scl(h, h), tr(0, y0)));
    textLines(t, lines, col, gap);
  };

  const ent = (e: DwgEnt, m: M, depth: number) => {
    if (e.isInPaperSpace || e.isVisible === false) return;
    if (e.layer && hiddenLayers.has(e.layer)) return;
    switch (e.type) {
      case 'LINE': seg(m, e.startPoint, e.endPoint); break;
      case 'ARC': poly(mul(m, ocs(e)), arcPts(e.center, e.radius, e.startAngle, e.endAngle)); break;
      case 'CIRCLE': poly(mul(m, ocs(e)), arcPts(e.center, e.radius, 0, Math.PI * 2)); break;
      case 'ELLIPSE': {
        const c = e.center, mx = e.majorAxisEndPoint.x, my = e.majorAxisEndPoint.y, ratio = e.axisRatio ?? 1;
        let a0 = e.startAngle ?? 0, a1 = e.endAngle ?? Math.PI * 2;
        while (a1 <= a0) a1 += Math.PI * 2;
        const n = Math.max(8, Math.ceil((a1 - a0) / ARC_STEP));
        const pts: P[] = [];
        for (let i = 0; i <= n; i++) {
          const t = a0 + ((a1 - a0) * i) / n, ct = Math.cos(t), st = Math.sin(t) * ratio;
          pts.push({ x: c.x + mx * ct - my * st, y: c.y + my * ct + mx * st });
        }
        poly(mul(m, ocs(e)), pts);
        break;
      }
      case 'LWPOLYLINE': {
        const closed = !!(e.flag & 1) || !!(e.flag & 0x200);
        poly(mul(m, ocs(e)), bulgePts(e.vertices ?? [], closed), false);
        break;
      }
      case 'POLYLINE2D':
      case 'POLYLINE3D': {
        const closed = !!(e.flag & 1);
        const vs = (e.vertices ?? []).filter((v: { flag?: number }) => !((v.flag ?? 0) & 16)); // ohne Spline-Stützpunkte
        poly(e.type === 'POLYLINE2D' ? mul(m, ocs(e)) : m, e.type === 'POLYLINE2D' ? bulgePts(vs, closed) : vs, e.type !== 'POLYLINE2D' && closed);
        break;
      }
      case 'SPLINE': {
        const cps = e.controlPoints ?? [];
        if (cps.length >= 2 && (e.knots?.length ?? 0) > 0) poly(m, nurbs(cps, e.degree ?? 3, e.knots, e.weights?.length ? e.weights : undefined));
        else poly(m, e.fitPoints ?? []);
        break;
      }
      case 'SOLID':
      case 'TRACE':
      case '3DFACE': {
        // Ecken 1-2-4-3 (DXF-Reihenfolge bei SOLID/TRACE), 3DFACE 1-2-3-4
        const c = [e.corner1, e.corner2, e.corner3, e.corner4 ?? e.corner3];
        const ring = e.type === '3DFACE' ? c : [c[0], c[1], c[3], c[2]];
        poly(e.type === '3DFACE' ? m : mul(m, ocs(e)), ring.filter(Boolean), true);
        break;
      }
      case 'LEADER': poly(m, e.vertices ?? []); break;
      case 'TEXT': if (font) text(e, e, m); else skip(e.type); break;
      case 'MTEXT': if (font) mtext(e, m); else skip(e.type); break;
      case 'ATTRIB':
        // freistehend nur, wenn nicht schon über das INSERT gezeichnet
        if (!(e.handle && attribDone.has(e.handle)) && !((e.flags ?? 0) & 1) && e.text) text(e.text, e, m);
        break;
      case 'INSERT': {
        if (depth > 12) return;
        // Attribute (z. B. Nummer am Baum) liegen schon in Zeichnungs-Koordinaten
        for (const a of e.attribs ?? []) {
          if (a.handle) attribDone.add(a.handle);
          if (a.isVisible !== false && !((a.flags ?? 0) & 1) && a.text && !(a.layer && hiddenLayers.has(a.layer))) text(a.text, a, m);
        }
        const b = blocks.get(e.name);
        if (!b?.entities?.length) return;
        const bp = b.basePoint ?? { x: 0, y: 0 };
        const cols = Math.max(1, e.columnCount ?? 1), rows = Math.max(1, e.rowCount ?? 1);
        for (let ci = 0; ci < cols; ci++) for (let ri = 0; ri < rows; ri++) {
          const inner = mul(mul(mul(mul(m, ocs(e)), tr(e.insertionPoint.x, e.insertionPoint.y)), rot(e.rotation ?? 0)),
            mul(tr(ci * (e.columnSpacing ?? 0), ri * (e.rowSpacing ?? 0)), mul(scl(e.xScale ?? 1, e.yScale ?? 1), tr(-bp.x, -bp.y))));
          for (const s of b.entities) ent(s, inner, depth + 1);
        }
        break;
      }
      case 'DIMENSION': {
        // Bemaßung = anonymer Block (*D…) mit fertigen Linien
        const b = e.name ? blocks.get(e.name) : undefined;
        if (b?.entities?.length && depth <= 12) for (const s of b.entities) ent(s, m, depth + 1);
        else skip(e.type);
        break;
      }
      case 'VIEWPORT': case 'POINT': case 'XLINE': case 'RAY': case 'ATTDEF': break;
      default: skip(e.type);
    }
  };
  const attribDone = new Set<string>();
  // Teile: je Blockname, Texte, Bemaßungen, übrige Linien
  for (const e of db.entities ?? []) {
    let g;
    if (e.type === 'INSERT' && e.name) g = String(e.name).startsWith('*') ? part('a', 'Blöcke ohne Namen') : part(`b:${e.name}`, String(e.name));
    else if (e.type === 'TEXT' || e.type === 'MTEXT' || e.type === 'ATTRIB') g = part('t', 'Texte');
    else if (e.type === 'DIMENSION' || e.type === 'LEADER') g = part('d', 'Bemaßungen');
    else g = part('l', 'Linien');
    out = g.out;
    const before = g.out.length;
    ent(e, ID, 0);
    if (g.out.length > before) g.n++;
  }

  // Reihenfolge: Linien, Bemaßungen, Texte, Blöcke nach Name, ohne Namen; leere Teile weg
  const blockKeys = [...parts.keys()].filter((k) => k.startsWith('b:') && parts.get(k)!.out.length)
    .sort((a, b) => parts.get(a)!.name.localeCompare(parts.get(b)!.name, 'de'));
  if (blockKeys.length > MAX_GROUPS) {
    // die kleinsten zusammenlegen
    const keep = new Set([...blockKeys].sort((a, b) => parts.get(b)!.out.length - parts.get(a)!.out.length).slice(0, MAX_GROUPS));
    const rest = part('x', 'Weitere Blöcke');
    for (const k of blockKeys) if (!keep.has(k)) { const g = parts.get(k)!; for (const v of g.out) rest.out.push(v); rest.n += g.n; parts.delete(k); }
    blockKeys.splice(0, blockKeys.length, ...blockKeys.filter((k) => keep.has(k)));
  }
  const order = ['l', 'd', 't', ...blockKeys, 'a', 'x'].filter((k) => parts.get(k)?.out.length);
  const groups: BackdropGroup[] = order.map((k) => { const g = parts.get(k)!; return { key: k, name: g.name, segs: g.out.length / 4, n: g.n }; });
  out = [];
  for (const k of order) { const a = parts.get(k)!.out; for (let i = 0; i < a.length; i++) out.push(a[i]); }

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < out.length; i += 2) {
    const x = out[i], y = out[i + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (!out.length) { x0 = y0 = x1 = y1 = 0; }
  // kleine Koordinaten: Nullpunkt der DWG bleibt Bezug (genau wie im CAD); große (Lageplan): Mitte
  const far0 = Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1));
  const far = far0 > 1e5 && far0 > 10 * Math.max(x1 - x0, y1 - y0);
  const base: [number, number] = far ? [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)] : [0, 0];
  const data = new Float32Array(out.length);
  for (let i = 0; i < out.length; i += 2) { data[i] = out[i] - base[0]; data[i + 1] = out[i + 1] - base[1]; }
  return {
    data, groups, base, unit: unitFromInsunits(db.header?.INSUNITS), skipped,
    min: [x0 - base[0], y0 - base[1]], max: [x1 - base[0], y1 - base[1]],
  };
}

// ---------- Lage in der Anlage ----------

/**
 * Abbildung Zeichnungspunkt (relativ zu base) → Anlage (mm): erst Einheit, dann Drehung um den DWG-Nullpunkt,
 * dann Verschiebung. Liefert a,b,c,d,e,f wie oben (in doppelter Genauigkeit gerechnet).
 */
/** echte mm je Zeichnungseinheit (Einheit × Maßstab) */
export const mmPerUnit = (b: Pick<Backdrop, 'unit' | 'scale'>) => (UNIT_MM[b.unit] ?? 1) * (b.scale && b.scale > 0 ? b.scale : 1);

export function backdropMatrix(b: Pick<Backdrop, 'unit' | 'scale' | 'rot' | 'x' | 'y' | 'base'>): M {
  const s = mmPerUnit(b);
  return mul(mul(tr(b.x, b.y), rot((b.rot * Math.PI) / 180)), mul(scl(s, s), tr(b.base[0], b.base[1])));
}
export const applyM = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Verschiebung so, dass der Zeichnungspunkt (rel. zu base) auf dem Nullpunkt „Basis“ liegt */
export function offsetToBasis(b: Pick<Backdrop, 'unit' | 'scale' | 'rot' | 'base'>, px: number, py: number): { x: number; y: number } {
  const [x, y] = applyM(backdropMatrix({ ...b, x: 0, y: 0 }), px, py);
  return { x: -round01(x), y: -round01(y) };
}
const round01 = (v: number) => Math.round(v * 10) / 10;

/** Nächster Endpunkt einer Linie zu (x,y) in Zeichnungseinheiten (rel. zu base); null = keine Linien */
export function nearestEnd(data: Float32Array, x: number, y: number): { x: number; y: number; d: number } | null {
  let best: { x: number; y: number; d: number } | null = null;
  for (let i = 0; i < data.length; i += 2) {
    const d = Math.hypot(data[i] - x, data[i + 1] - y);
    if (!best || d < best.d) best = { x: data[i], y: data[i + 1], d };
  }
  return best;
}

/**
 * Maßstab aus einer gemessenen Strecke: Punkte a, b (Zeichnung, rel. zu base) sind in echt `realMm` lang.
 * Punkt a bleibt dabei in der Anlage, wo er ist. null = Strecke zu kurz.
 */
export function calibrate(b: Pick<Backdrop, 'unit' | 'scale' | 'rot' | 'x' | 'y' | 'base'>, a: { x: number; y: number }, c: { x: number; y: number }, realMm: number):
  { scale: number; x: number; y: number } | null {
  const d = Math.hypot(c.x - a.x, c.y - a.y);
  if (!(d > 0) || !(realMm > 0)) return null;
  const scale = realMm / (d * (UNIT_MM[b.unit] ?? 1));
  const before = applyM(backdropMatrix(b), a.x, a.y);
  const now = applyM(backdropMatrix({ ...b, scale, x: 0, y: 0 }), a.x, a.y);
  return { scale: Math.round(scale * 1e6) / 1e6, x: round01(before[0] - now[0]), y: round01(before[1] - now[1]) };
}
