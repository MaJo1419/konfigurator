import { PLANE_AXES, type PaAxis, type PaSketch } from '@/domain/generators/pa';
import {
  addRect, allIntersections, arcFrom3, arcInfo, arcTangent, cleanGeoForSave, cloneGeo, entMid, entPoints, filletAt, filletCorners, geoBounds,
  nearestOn, profileArea, profileOf, ptAt, ptMap, sketchGeoOf, skId, trimAt, trimPiece,
  type SkEnt, type SkGeo, type SkLine, type SkProfile, type SkPt, type V2,
} from '@/domain/sketch/geo';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/**
 * 0.118 Skizzierer (ähnlich Solid Edge), wiederverwendbar: PA-Editor und „Baustein selbst bauen“.
 * Werkzeuge: Auswählen, Linie, Linienzug, Bogen (3 Punkte / tangential), Kreis, Rechteck, Trimmen, Rundung.
 * Fang: Endpunkt, Mittelpunkt, Kreismitte, Schnittpunkt, auf Linie, waagerecht/senkrecht, Flucht zu Punkten, Raster.
 * Hilfslinien werden nicht extrudiert. Geschlossene Bereiche werden selbst gefunden, innere Bereiche sind Löcher.
 * Rückgängig/Wiederholen (Strg+Z / Strg+Y). Leere Fläche ziehen = Ansicht schieben, Umschalt+ziehen = Rahmen-Auswahl.
 */

type Tool = 'select' | 'line' | 'poly' | 'arc3' | 'arcT' | 'circle' | 'rect' | 'trim' | 'fillet';
type SnapKind = 'end' | 'center' | 'mid' | 'cross' | 'on' | 'grid' | 'free';
interface Snap { p: V2; kind: SnapKind; ptId?: string; h?: V2; v?: V2; hv?: 'h' | 'v' }

const AXIS_NAME: Record<PaAxis, string> = { x: 'X quer', y: 'Y Förderrichtung', z: 'Z hoch' };
const GRIDS = [1, 5, 10, 25, 50, 100];
const TOOLS: { id: Tool; icon: string; label: string; key: string; hint: string }[] = [
  { id: 'select', icon: '⬚', label: 'Auswählen', key: 'Esc', hint: 'Klick wählt Linie, Bogen, Kreis oder Punkt (Umschalt = dazu). Punkt, Linie oder Kreisrand ziehen = ändern. Leere Fläche ziehen = Ansicht schieben, Umschalt + ziehen = Rahmen. Entf löscht.' },
  { id: 'line', icon: '╱', label: 'Linie', key: 'L', hint: 'Anfang klicken, Ende klicken (oder ziehen). Waagerecht und senkrecht rasten ein.' },
  { id: 'poly', icon: '⟋', label: 'Linienzug', key: 'Z', hint: 'Punkt für Punkt klicken. Klick auf den ersten Punkt schließt den Umriss. Doppelklick, Enter oder Esc beendet.' },
  { id: 'arc3', icon: '◠', label: 'Bogen', key: 'B', hint: 'Anfang klicken, Ende klicken, dann einen Punkt auf dem Bogen klicken.' },
  { id: 'arcT', icon: '⤻', label: 'Bogen tangential', key: 'G', hint: 'Am Ende einer Linie oder eines Bogens anfangen, dann das Ende klicken. Der Bogen schließt glatt an.' },
  { id: 'circle', icon: '◯', label: 'Kreis', key: 'K', hint: 'Mitte klicken, dann einen Punkt auf dem Kreis klicken (oder ziehen). Ein Kreis in einer Fläche wird ein Loch.' },
  { id: 'rect', icon: '▭', label: 'Rechteck', key: 'R', hint: 'Eine Ecke klicken, dann die gegenüberliegende Ecke klicken (oder ziehen).' },
  { id: 'trim', icon: '✂', label: 'Trimmen', key: 'T', hint: 'Auf das Stück klicken, das weg soll. Es wird bis zu den nächsten Schnittpunkten entfernt (rot = Vorschau).' },
  { id: 'fillet', icon: '◜', label: 'Rundung', key: 'F', hint: 'Radius eingeben, dann auf eine Ecke zwischen zwei Linien klicken (Kreise zeigen die möglichen Ecken).' },
];
const SNAP_LABEL: Record<SnapKind, string> = { end: 'Endpunkt', center: 'Mitte', mid: 'Mittelpunkt', cross: 'Schnittpunkt', on: 'auf Linie', grid: 'Raster', free: '' };
const fmt = (x: number) => (Math.round(x * 100) / 100).toLocaleString('de-DE');
const r2 = (x: number) => Math.round(x * 100) / 100;
const dist = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function openSketcher(start: PaSketch, done: (s: PaSketch) => void): void {
  let g: SkGeo = cloneGeo(sketchGeoOf(start));
  const ax = PLANE_AXES[start.plane] ?? PLANE_AXES.xy;
  let tool: Tool = g.ents.length ? 'select' : 'rect';
  let grid = 10, gridOn = true, snapOn = true;
  let filletR = 20;
  const sel = new Set<string>();
  let selPt: string | null = null;
  /** gesetzte Punkte des laufenden Befehls */
  let pick: Snap[] = [];
  /** Linienzug: Kennung des ersten Punkts (Schließen) */
  let polyFirst: string | null = null;
  let cur: Snap | null = null;
  let hoverEnt: string | null = null;
  let msg = '';
  const undo: string[] = [], redo: string[] = [];
  const snapshot = () => { undo.push(JSON.stringify(g)); if (undo.length > 200) undo.shift(); redo.length = 0; ver++; };
  let ver = 0;
  // zwischengespeicherte Auswertung (neu, sobald sich ver ändert)
  let cacheVer = -1, prof: SkProfile = profileOf(g), cross: V2[] = [], corners: V2[] = [];
  const calc = () => {
    if (cacheVer === ver) return;
    cacheVer = ver; prof = profileOf(g); cross = allIntersections(g); corners = filletCorners(g);
  };

  const dlg = openDialog({
    title: 'Skizze zeichnen',
    wide: true,
    submitLabel: 'Übernehmen',
    body: `<div class="sk">
      <div class="sk-bar" role="toolbar" aria-label="Werkzeuge">
        ${TOOLS.map((t) => `<button type="button" class="btn small sk-tool" data-tool="${t.id}" aria-pressed="false" title="${esc(`${t.label} (${t.key}) – ${t.hint}`)}"><span class="sk-ic">${t.icon}</span> ${t.label}</button>`).join('')}
        <label class="sk-grid sk-fr" data-fillet-box hidden>Radius <input type="number" inputmode="decimal" min="0" step="any" data-fillet value="${filletR}" /> mm</label>
      </div>
      <div class="sk-bar sk-bar2">
        <button type="button" class="btn small" data-act="undo" title="Rückgängig (Strg+Z)">↶</button>
        <button type="button" class="btn small" data-act="redo" title="Wiederholen (Strg+Y)">↷</button>
        <button type="button" class="btn small" data-act="aux" title="Gewählte Elemente zu Hilfslinien machen (werden nicht extrudiert) oder zurück (H)">┄ Hilfslinie</button>
        <button type="button" class="btn small" data-act="del" title="Gewählte Elemente löschen (Entf)">🗑 Löschen</button>
        <span class="sk-sep"></span>
        <label class="sk-grid check"><input type="checkbox" data-snap ${snapOn ? 'checked' : ''}/> Fang</label>
        <label class="sk-grid check"><input type="checkbox" data-gridon ${gridOn ? 'checked' : ''}/> Raster</label>
        <select data-grid aria-label="Rasterweite">${GRIDS.map((x) => `<option value="${x}" ${x === grid ? 'selected' : ''}>${x} mm</option>`).join('')}</select>
        <button type="button" class="btn small" data-act="fit" title="Ganze Skizze zeigen">⤢</button>
        <button type="button" class="btn small" data-act="zoom-in" title="Vergrößern">＋</button>
        <button type="button" class="btn small" data-act="zoom-out" title="Verkleinern">−</button>
        <button type="button" class="btn small" data-act="clear" title="Alles löschen und neu zeichnen">Neu</button>
      </div>
      <p class="small sk-hint" data-hint></p>
      <div class="sk-main">
        <div class="sk-canvas" data-canvas><svg data-svg aria-label="Zeichenfläche"></svg>
          <span class="sk-cursor small" data-cursor></span></div>
        <div class="sk-side" data-side></div>
      </div>
    </div>`,
    onSubmit: () => {
      calc();
      if (prof.crossing) throw new Error('Linien kreuzen sich. Bitte das überstehende Stück mit „Trimmen“ entfernen oder es zur Hilfslinie machen.');
      if (prof.bad.length) throw new Error('Der Umriss ist nicht geschlossen (rote Punkte). Bitte schließen, überstehende Stücke trimmen oder offene Linien zu Hilfslinien machen.');
      if (!prof.regions.length) throw new Error('Noch keine geschlossene Fläche. Zeichne z. B. ein Rechteck oder einen Kreis.');
      const { pts: _p, r: _r, ...rest } = start;
      done({ ...rest, geo: cleanGeoForSave(g) });
    },
  });
  dlg.classList.add('sk-dlg');
  const svg = dlg.querySelector<SVGSVGElement>('[data-svg]')!;
  const canvas = dlg.querySelector<HTMLElement>('[data-canvas]')!;
  const side = dlg.querySelector<HTMLElement>('[data-side]')!;
  const hint = dlg.querySelector<HTMLElement>('[data-hint]')!;
  const cursorOut = dlg.querySelector<HTMLElement>('[data-cursor]')!;
  const filletBox = dlg.querySelector<HTMLElement>('[data-fillet-box]')!;

  // ---------- Ansicht: Mitte in mm, Maßstab Pixel je mm ----------
  let cx = 0, cy = 0, k = 1, W = 600, H = 420;
  const toScr = ([u, v]: V2): V2 => [W / 2 + (u - cx) * k, H / 2 - (v - cy) * k];
  const toMm = (x: number, y: number): V2 => [cx + (x - W / 2) / k, cy - (y - H / 2) / k];
  const S = (p: V2) => { const [x, y] = toScr(p); return `${x.toFixed(1)},${y.toFixed(1)}`; };
  const fit = () => {
    const b = geoBounds(g);
    let [u0, u1, v0, v1] = b ? [Math.min(0, b.u0), Math.max(0, b.u1), Math.min(0, b.v0), Math.max(0, b.v1)] : [-500, 500, -300, 300];
    if (u1 - u0 < 20) { u0 -= 10; u1 += 10; }
    if (v1 - v0 < 20) { v0 -= 10; v1 += 10; }
    cx = (u0 + u1) / 2; cy = (v0 + v1) / 2;
    k = Math.min((W * 0.8) / (u1 - u0), (H * 0.8) / (v1 - v0));
  };

  // ---------- Fang ----------
  const TOL = 10;
  const pm = () => ptMap(g);
  /** Kreismitten (für die Anzeige als Kreuz und den Fang „Mitte“) */
  const centerIds = () => new Set(g.ents.flatMap((e) => (e.t === 'line' ? [] : [e.c])));
  const snapAt = (x: number, y: number, opts: { anchor?: V2; skip?: Set<string>; noEnt?: boolean } = {}): Snap => {
    const raw = toMm(x, y);
    const tol = TOL / k;
    if (snapOn) {
      calc();
      const centers = centerIds();
      let best: Snap | null = null, bd = tol;
      for (const p of g.pts) {
        if (opts.skip?.has(p.id)) continue;
        const d = dist(raw, [p.x, p.y]);
        if (d < bd) { bd = d; best = { p: [p.x, p.y], kind: centers.has(p.id) ? 'center' : 'end', ptId: p.id }; }
      }
      if (best) return best;
      const m = pm();
      for (const e of g.ents) {
        if (opts.skip && e.t !== 'circle' && (opts.skip.has(e.a) || opts.skip.has(e.b))) continue;
        const q = entMid(e, m);
        if (q && dist(raw, q) < bd) { bd = dist(raw, q); best = { p: q, kind: 'mid' }; }
      }
      for (const q of cross) if (dist(raw, q) < bd) { bd = dist(raw, q); best = { p: q, kind: 'cross' }; }
      if (best) return best;
    }
    // Raster bzw. frei, dann waagerecht/senkrecht zum Anfang und Flucht zu vorhandenen Punkten
    const s: Snap = { p: gridOn ? [Math.round(raw[0] / grid) * grid, Math.round(raw[1] / grid) * grid] : [r2(raw[0]), r2(raw[1])], kind: gridOn ? 'grid' : 'free' };
    if (snapOn) {
      const tolA = 6 / k;
      if (opts.anchor) {
        if (Math.abs(raw[1] - opts.anchor[1]) < tolA) { s.p[1] = opts.anchor[1]; s.hv = 'h'; }
        else if (Math.abs(raw[0] - opts.anchor[0]) < tolA) { s.p[0] = opts.anchor[0]; s.hv = 'v'; }
      }
      let bx = tolA, by = tolA;
      for (const p of g.pts) {
        if (opts.skip?.has(p.id)) continue;
        if (s.hv !== 'v' && Math.abs(raw[0] - p.x) < bx) { bx = Math.abs(raw[0] - p.x); s.p[0] = p.x; s.v = [p.x, p.y]; }
        if (s.hv !== 'h' && Math.abs(raw[1] - p.y) < by) { by = Math.abs(raw[1] - p.y); s.p[1] = p.y; s.h = [p.x, p.y]; }
      }
      if (!s.h && !s.v && !s.hv && !opts.noEnt) {
        // auf einer Linie/Kurve
        const m = pm();
        let bd = tol;
        for (const e of g.ents) {
          if (opts.skip && e.t !== 'circle' && (opts.skip.has(e.a) || opts.skip.has(e.b))) continue;
          const n = nearestOn(e, m, raw);
          if (n.d < bd) { bd = n.d; s.p = n.p; s.kind = 'on'; }
        }
      }
    }
    return s;
  };
  /** Punkt für einen Fang: vorhandenen nehmen oder anlegen */
  const place = (s: Snap) => s.ptId && g.pts.some((p) => p.id === s.ptId) ? s.ptId : ptAt(g, s.p);

  // ---------- Treffer ----------
  const hitEnt = (x: number, y: number, px = 8): string | null => {
    const p = toMm(x, y), m = pm();
    let best: string | null = null, d = px / k;
    for (const e of g.ents) { const n = nearestOn(e, m, p); if (n.d < d) { d = n.d; best = e.id; } }
    return best;
  };
  const hitPt = (x: number, y: number, px = 9): string | null => {
    let best: string | null = null, d = px;
    for (const p of g.pts) { const [sx, sy] = toScr([p.x, p.y]); const dd = Math.hypot(sx - x, sy - y); if (dd < d) { d = dd; best = p.id; } }
    return best;
  };

  // ---------- Zeichnen ----------
  const gridLines = () => {
    const nice = [1, 2, 5];
    let step = 1;
    for (let e = 0; e < 7; e++) { const n = nice.find((x) => x * 10 ** e * k >= 14); if (n) { step = n * 10 ** e; break; } }
    const [u0, v1] = toMm(0, 0), [u1, v0] = toMm(W, H);
    let out = '';
    for (let u = Math.ceil(u0 / step) * step; u <= u1; u += step) { const [x] = toScr([u, 0]); out += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" class="${Math.round(u / step) % 5 === 0 ? 'sk-g2' : 'sk-g1'}"/>`; }
    for (let v = Math.ceil(v0 / step) * step; v <= v1; v += step) { const [, y] = toScr([0, v]); out += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" class="${Math.round(v / step) % 5 === 0 ? 'sk-g2' : 'sk-g1'}"/>`; }
    const [ox, oy] = toScr([0, 0]);
    out += `<line x1="${ox}" y1="0" x2="${ox}" y2="${H}" class="sk-axis"/><line x1="0" y1="${oy}" x2="${W}" y2="${oy}" class="sk-axis"/>`;
    out += `<text x="${W - 6}" y="${Math.min(H - 6, Math.max(14, oy - 6))}" text-anchor="end" class="sk-axt">${AXIS_NAME[ax.u]} →</text>`;
    out += `<text x="${Math.min(W - 6, Math.max(6, ox + 6))}" y="14" class="sk-axt">↑ ${AXIS_NAME[ax.v]}</text>`;
    out += `<text x="${W - 6}" y="${H - 6}" text-anchor="end" class="sk-axt">Raster ${fmt(step)} mm</text>`;
    return out;
  };
  const entSvg = (e: SkEnt, m: Map<string, SkPt>, cls: string) => {
    if (e.t === 'line') { const [a, b] = entPoints(e, m); const [x1, y1] = toScr(a), [x2, y2] = toScr(b); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${cls}"/>`; }
    if (e.t === 'circle') { const { c, r } = arcInfo(e, m); const [x, y] = toScr(c); return `<circle cx="${x}" cy="${y}" r="${Math.max(0.5, r * k)}" class="${cls}"/>`; }
    return `<polyline points="${entPoints(e, m).map(S).join(' ')}" class="${cls}"/>`;
  };
  /** Vorschau des laufenden Befehls */
  const previewSvg = (): string => {
    if (!cur) return '';
    const p = cur.p;
    const line = (a: V2, b: V2) => `<line x1="${toScr(a)[0]}" y1="${toScr(a)[1]}" x2="${toScr(b)[0]}" y2="${toScr(b)[1]}" class="sk-pre"/>`;
    const arcPts = (c: V2, a: V2, b: V2, ccw: boolean) => {
      const r = dist(c, a), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
      let sw = Math.atan2(b[1] - c[1], b[0] - c[0]) - a0;
      if (ccw) { while (sw <= 0) sw += Math.PI * 2; } else { while (sw >= 0) sw -= Math.PI * 2; }
      const n = Math.max(4, Math.ceil(Math.abs(sw) / 0.08));
      return `<polyline points="${Array.from({ length: n + 1 }, (_, i) => S([c[0] + r * Math.cos(a0 + (sw * i) / n), c[1] + r * Math.sin(a0 + (sw * i) / n)])).join(' ')}" class="sk-pre"/>`;
    };
    const a = pick[0]?.p;
    if (!a) return '';
    switch (tool) {
      case 'line': case 'poly': return line(a, p) + lenLabel(a, p);
      case 'rect': return `<polygon points="${[a, [p[0], a[1]] as V2, p, [a[0], p[1]] as V2].map(S).join(' ')}" class="sk-pre"/>` + `<text x="${toScr(p)[0] + 12}" y="${toScr(p)[1] + 18}" class="sk-dim">${fmt(Math.abs(p[0] - a[0]))} × ${fmt(Math.abs(p[1] - a[1]))}</text>`;
      case 'circle': { const [x, y] = toScr(a); return `<circle cx="${x}" cy="${y}" r="${dist(a, p) * k}" class="sk-pre"/>${line(a, p)}<text x="${toScr(p)[0] + 12}" y="${toScr(p)[1] + 18}" class="sk-dim">⌀ ${fmt(dist(a, p) * 2)}</text>`; }
      case 'arc3': {
        if (pick.length === 1) return line(a, p);
        const f = arcFrom3(a, pick[1].p, p);
        return f ? arcPts(f.c, a, pick[1].p, f.ccw) + `<text x="${toScr(p)[0] + 12}" y="${toScr(p)[1] + 18}" class="sk-dim">R ${fmt(dist(f.c, a))}</text>` : line(a, pick[1].p);
      }
      case 'arcT': {
        const dir = tangentAt(pick[0]);
        const f = dir && arcTangent(a, dir, p);
        return f ? arcPts(f.c, a, p, f.ccw) + `<text x="${toScr(p)[0] + 12}" y="${toScr(p)[1] + 18}" class="sk-dim">R ${fmt(dist(f.c, a))}</text>` : line(a, p);
      }
      default: return '';
    }
  };
  const lenLabel = (a: V2, b: V2) => {
    const L = dist(a, b);
    if (L < 1e-6) return '';
    const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    const [x, y] = toScr(b);
    return `<text x="${x + 12}" y="${y + 18}" class="sk-dim">${fmt(L)} mm · ${fmt(Math.round(ang * 10) / 10)}°</text>`;
  };
  let boxSel: { a: V2; b: V2 } | null = null;
  let trimPrev: V2[] = [];
  const render = () => {
    calc();
    const m = pm();
    let s = gridLines();
    // Flächen (Löcher frei)
    if (prof.regions.length) {
      const d = prof.regions.map((r) => [r.outer, ...r.holes].map((L) => `M${L.map(S).join('L')}Z`).join('')).join('');
      s += `<path d="${d}" class="sk-fill" fill-rule="evenodd"/>`;
    }
    for (const e of g.ents) {
      const on = sel.has(e.id), hv = hoverEnt === e.id && tool !== 'trim';
      s += entSvg(e, m, `sk-ent${e.aux ? ' aux' : ''}${on ? ' on' : ''}${hv ? ' hv' : ''}${prof.crossing ? ' bad' : ''}`);
    }
    if (trimPrev.length > 1) s += `<polyline points="${trimPrev.map(S).join(' ')}" class="sk-trim"/>`;
    // Punkte: Enden als Kreis, Mitten als Kreuz
    const centers = centerIds();
    for (const p of g.pts) {
      const [x, y] = toScr([p.x, p.y]);
      if (centers.has(p.id)) s += `<path d="M${x - 4},${y}h8M${x},${y - 4}v8" class="sk-cpt${selPt === p.id ? ' on' : ''}"/>`;
      else s += `<circle cx="${x}" cy="${y}" r="${selPt === p.id ? 5 : 3}" class="sk-pt${selPt === p.id ? ' on' : ''}"/>`;
    }
    for (const b of prof.bad) { const [x, y] = toScr(b); s += `<circle cx="${x}" cy="${y}" r="6" class="sk-badpt"/>`; }
    if (tool === 'fillet') for (const c of corners) { const [x, y] = toScr(c); s += `<circle cx="${x}" cy="${y}" r="9" class="sk-corner"/>`; }
    s += previewSvg();
    for (const q of pick) { const [x, y] = toScr(q.p); s += `<circle cx="${x}" cy="${y}" r="4" class="sk-pick"/>`; }
    if (cur) {
      const [x, y] = toScr(cur.p);
      if (cur.h) { const [hx, hy] = toScr(cur.h); s += `<line x1="${hx}" y1="${hy}" x2="${x}" y2="${y}" class="sk-guide"/>`; }
      if (cur.v) { const [vx, vy] = toScr(cur.v); s += `<line x1="${vx}" y1="${vy}" x2="${x}" y2="${y}" class="sk-guide"/>`; }
      if (cur.kind !== 'grid' && cur.kind !== 'free') s += `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" class="sk-snap"/><text x="${x + 9}" y="${y - 9}" class="sk-snapt">${SNAP_LABEL[cur.kind]}</text>`;
      else if (tool !== 'select') s += `<circle cx="${x}" cy="${y}" r="3" class="sk-cur"/>`;
      if (cur.hv) s += `<text x="${x + 9}" y="${y - 9}" class="sk-snapt">${cur.hv === 'h' ? '— waagerecht' : '| senkrecht'}</text>`;
    }
    if (boxSel) { const [x1, y1] = toScr(boxSel.a), [x2, y2] = toScr(boxSel.b); s += `<rect x="${Math.min(x1, x2)}" y="${Math.min(y1, y2)}" width="${Math.abs(x2 - x1)}" height="${Math.abs(y2 - y1)}" class="sk-box"/>`; }
    const [ox, oy] = toScr([0, 0]);
    s += `<circle cx="${ox}" cy="${oy}" r="4" class="sk-origin"/>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = s;
  };

  // ---------- Seitenleiste: gewählte Elemente genau eingeben, Zustand ----------
  const num = (key: string, label: string, v: number, extra = '') => `<label>${label}<input type="number" inputmode="decimal" step="any" data-k="${key}" value="${r2(v)}" ${extra}/></label>`;
  const drawSide = () => {
    calc();
    const m = pm();
    const U = ax.u.toUpperCase(), V = ax.v.toUpperCase();
    let html = '';
    const ents = g.ents.filter((e) => sel.has(e.id));
    const p = selPt ? m.get(selPt) : undefined;
    if (p) {
      html += `<h4 class="pa-h">Punkt</h4><div class="grid2">${num('p.x', `${U} mm`, p.x)}${num('p.y', `${V} mm`, p.y)}</div>`;
    } else if (ents.length === 1) {
      const e = ents[0];
      if (e.t === 'line') {
        const a = m.get(e.a)!, b = m.get(e.b)!;
        const L = Math.hypot(b.x - a.x, b.y - a.y), ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        html += `<h4 class="pa-h">Linie${e.aux ? ' (Hilfslinie)' : ''}</h4>
          <div class="grid2">${num('a.x', `Anfang ${U}`, a.x)}${num('a.y', `Anfang ${V}`, a.y)}${num('b.x', `Ende ${U}`, b.x)}${num('b.y', `Ende ${V}`, b.y)}
          ${num('len', 'Länge mm', L, 'min="0"')}${num('ang', 'Winkel °', ang)}</div>
          <p class="muted small">Länge und Winkel ändern das Ende der Linie.</p>`;
      } else {
        const k0 = arcInfo(e, m);
        html += `<h4 class="pa-h">${e.t === 'circle' ? 'Kreis' : 'Bogen'}${e.aux ? ' (Hilfslinie)' : ''}</h4>
          <div class="grid2">${num('c.x', `Mitte ${U}`, k0.c[0])}${num('c.y', `Mitte ${V}`, k0.c[1])}
          ${e.t === 'circle' ? num('dia', 'Durchmesser mm', k0.r * 2, 'min="0"') : num('rad', 'Radius mm', k0.r, 'min="0"')}
          ${e.t === 'arc' ? `<label>Öffnung °<input type="text" readonly value="${fmt((k0.sweep * 180) / Math.PI)}"/></label>` : ''}</div>`;
      }
    } else if (ents.length > 1) {
      html += `<h4 class="pa-h">${ents.length} Elemente gewählt</h4><p class="muted small">Entf löscht sie, „Hilfslinie“ schaltet um.</p>`;
    } else {
      html += `<h4 class="pa-h">So geht's</h4><ul class="sk-help small">
        <li>Werkzeug oben wählen (oder Taste in Klammern im Tooltip).</li>
        <li>Der Fang rastet an Endpunkten, Mittelpunkten, Kreismitten und Schnittpunkten ein. Gestrichelte Linien zeigen die Flucht zu anderen Punkten.</li>
        <li>Überstehende Stücke mit ✂ Trimmen entfernen, Ecken mit ◜ Rundung runden.</li>
        <li>Ein geschlossener Bereich in einem anderen wird ein Loch.</li>
        <li>Hilfslinien (gestrichelt) helfen beim Konstruieren und werden nicht extrudiert.</li>
        <li>Mausrad zoomt, leere Fläche ziehen schiebt. Strg+Z / Strg+Y.</li>
        <li>Der rote Punkt ist der Nullpunkt der Skizze.</li></ul>`;
    }
    // Zustand
    const nR = prof.regions.length, nH = prof.regions.reduce((s, r) => s + r.holes.length, 0);
    const b = geoBounds(g, true);
    let state = '';
    if (prof.crossing) state = '<p class="small warn-text">⚠ Linien kreuzen sich. Überstehende Stücke trimmen oder zu Hilfslinien machen.</p>';
    else if (prof.bad.length) state = `<p class="small warn-text">⚠ Umriss nicht geschlossen: ${prof.bad.length} offene Stelle${prof.bad.length === 1 ? '' : 'n'} (rot markiert).</p>`;
    else if (!nR) state = '<p class="small muted">Noch keine geschlossene Fläche.</p>';
    else state = `<p class="small ok-text">✓ ${nR} Fläche${nR === 1 ? '' : 'n'}${nH ? `, ${nH} Loch${nH === 1 ? '' : 'löcher'}` : ''}</p>`;
    if (b && nR) state += `<p class="small muted">${fmt(b.u1 - b.u0)} × ${fmt(b.v1 - b.v0)} mm (${U} × ${V}) · Fläche ${fmt(profileArea(prof) / 100)} cm²</p>`;
    side.innerHTML = `${html}<h4 class="pa-h">Zustand</h4>${state}`;
  };

  const setMsg = (t: string) => { msg = t; drawHint(); };
  const drawHint = () => {
    const t = TOOLS.find((x) => x.id === tool)!;
    hint.innerHTML = msg ? `<span class="warn-text">${esc(msg)}</span>` : `<strong>${t.icon} ${t.label}:</strong> ${esc(t.hint)}`;
  };
  const cancelOp = () => { pick = []; polyFirst = null; trimPrev = []; };
  const setTool = (t: Tool) => {
    cancelOp();
    tool = t;
    msg = '';
    if (t !== 'select') { sel.clear(); selPt = null; }
    dlg.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
    filletBox.hidden = t !== 'fillet';
    canvas.dataset.mode = t;
    drawHint(); render(); drawSide();
  };
  const all = () => { ver++; render(); drawSide(); };

  // ---------- Befehle ----------
  /** Richtung am Ende eines Elements (vom Element weg), für den Tangentialbogen */
  const tangentAt = (s: Snap): V2 | null => {
    if (!s.ptId) return null;
    const m = pm();
    for (const e of g.ents) {
      if (e.t === 'circle') continue;
      if (e.t === 'line' && (e.a === s.ptId || e.b === s.ptId)) {
        const [from, to] = e.b === s.ptId ? [m.get(e.a)!, m.get(e.b)!] : [m.get(e.b)!, m.get(e.a)!];
        const L = Math.hypot(to.x - from.x, to.y - from.y);
        if (L > 1e-9) return [(to.x - from.x) / L, (to.y - from.y) / L];
      }
      if (e.t === 'arc' && (e.a === s.ptId || e.b === s.ptId)) {
        const { c } = arcInfo(e, m);
        const p = m.get(s.ptId)!;
        const r: V2 = [p.x - c[0], p.y - c[1]], L = Math.hypot(r[0], r[1]);
        if (L < 1e-9) continue;
        // Bogen läuft gegen den Uhrzeigersinn: am Ende b Richtung (−y, x), am Anfang a die Gegenrichtung
        return e.b === s.ptId ? [-r[1] / L, r[0] / L] : [r[1] / L, -r[0] / L];
      }
    }
    return null;
  };
  const addLine = (a: Snap, b: Snap): string | null => {
    if (dist(a.p, b.p) < 1e-6) return null;
    const ia = place(a), ib = place(b);
    if (ia === ib) return null;
    const id = skId('e');
    g.ents.push({ id, t: 'line', a: ia, b: ib });
    return ib;
  };
  /** Klick mit einem Zeichenwerkzeug; true = Befehl fertig */
  const clickDraw = (s: Snap): void => {
    switch (tool) {
      case 'line':
        if (!pick.length) { pick = [s]; break; }
        snapshot(); addLine(pick[0], s); pick = []; all(); break;
      case 'poly': {
        if (!pick.length) { pick = [s]; polyFirst = null; break; }
        snapshot();
        const id = addLine(pick[pick.length - 1], s);
        if (!id) { undo.pop(); break; }
        polyFirst ??= (g.ents[g.ents.length - 1] as SkLine).a;
        // geschlossen, wenn der Klick auf den ersten Punkt trifft
        if (id === polyFirst) { cancelOp(); all(); break; }
        pick = [{ p: s.p, kind: 'end', ptId: id }];
        all(); break;
      }
      case 'rect': {
        if (!pick.length) { pick = [s]; break; }
        const a = pick[0].p;
        if (Math.abs(a[0] - s.p[0]) < 1e-6 || Math.abs(a[1] - s.p[1]) < 1e-6) break;
        snapshot(); addRect(g, a, s.p); pick = []; all(); break;
      }
      case 'circle': {
        if (!pick.length) { pick = [s]; break; }
        const r = dist(pick[0].p, s.p);
        if (r < 1e-3) break;
        snapshot(); g.ents.push({ id: skId('e'), t: 'circle', c: place(pick[0]), r: r2(r) }); pick = []; all(); break;
      }
      case 'arc3': {
        if (pick.length < 2) { if (!pick.length || dist(pick[0].p, s.p) > 1e-6) pick.push(s); break; }
        const f = arcFrom3(pick[0].p, pick[1].p, s.p);
        if (!f) { setMsg('Die drei Punkte liegen auf einer Linie – so gibt es keinen Bogen.'); break; }
        snapshot();
        const a = place(pick[0]), b = place(pick[1]), c = ptAt(g, f.c);
        g.ents.push(f.ccw ? { id: skId('e'), t: 'arc', c, a, b } : { id: skId('e'), t: 'arc', c, a: b, b: a });
        pick = []; all(); break;
      }
      case 'arcT': {
        if (!pick.length) {
          if (!tangentAt(s)) { setMsg('Der tangentiale Bogen beginnt am Ende einer Linie oder eines Bogens. Bitte dort klicken.'); break; }
          pick = [s]; break;
        }
        const dir = tangentAt(pick[0]);
        const f = dir && arcTangent(pick[0].p, dir, s.p);
        if (!f) { setMsg('Dieser Endpunkt liegt genau in Verlängerung der Linie – bitte daneben klicken.'); break; }
        snapshot();
        const a = place(pick[0]), b = place(s), c = ptAt(g, f.c);
        g.ents.push(f.ccw ? { id: skId('e'), t: 'arc', c, a, b } : { id: skId('e'), t: 'arc', c, a: b, b: a });
        // gleich weiter: nächster Bogen setzt am Ende an
        pick = [{ p: s.p, kind: 'end', ptId: b }];
        all(); break;
      }
      default: break;
    }
  };

  /** Nach dem Verschieben von Punkten Bögen stimmig halten (Ende auf dem Radius) */
  const fixArcs = (moved: Set<string>) => {
    const m = pm();
    for (const e of g.ents) {
      if (e.t !== 'arc') continue;
      const c = m.get(e.c)!, a = m.get(e.a)!, b = m.get(e.b)!;
      const [lead, follow] = moved.has(e.b) && !moved.has(e.a) ? [b, a] : moved.has(e.a) && !moved.has(e.b) ? [a, b] : [null, null];
      if (!lead || !follow) continue;
      const r = Math.hypot(lead.x - c.x, lead.y - c.y), d = Math.hypot(follow.x - c.x, follow.y - c.y);
      if (d < 1e-9 || r < 1e-9) continue;
      follow.x = c.x + ((follow.x - c.x) * r) / d; follow.y = c.y + ((follow.y - c.y) * r) / d;
    }
  };

  // ---------- Maus / Finger ----------
  type Drag =
    | { kind: 'pan'; x: number; y: number; cx: number; cy: number }
    | { kind: 'pts'; ids: string[]; start: V2; orig: Map<string, V2>; moved: boolean; one?: string }
    | { kind: 'radius'; id: string; moved: boolean }
    | { kind: 'box'; add: boolean }
    | { kind: 'draw'; x: number; y: number };
  let drag: Drag | null = null;
  const local = (e: { clientX: number; clientY: number }): V2 => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const anchor = () => (tool === 'line' || tool === 'poly' || tool === 'rect') && pick.length ? pick[pick.length - 1].p : undefined;
  const showCursor = (p: V2 | null) => { cursorOut.textContent = p ? `${ax.u.toUpperCase()} ${fmt(p[0])} · ${ax.v.toUpperCase()} ${fmt(p[1])} mm` : ''; };

  svg.addEventListener('pointerdown', (e) => {
    svg.setPointerCapture(e.pointerId);
    if (e.button === 1 || e.button === 2) {
      // rechte Taste: laufenden Befehl beenden; sonst Ansicht schieben
      if (e.button === 2 && pick.length) { cancelOp(); render(); return; }
      drag = { kind: 'pan', x: e.clientX, y: e.clientY, cx, cy }; return;
    }
    if (e.button !== 0) return;
    const [x, y] = local(e);
    msg && setMsg('');
    if (tool === 'select') {
      const pid = hitPt(x, y);
      const eid = pid ? null : hitEnt(x, y);
      if (pid) {
        selPt = pid; sel.clear();
        const p = pm().get(pid)!;
        // Kreis-/Bogenmitte zieht den ganzen Bogen mit
        const ids = [pid, ...g.ents.flatMap((en) => (en.t === 'arc' && en.c === pid ? [en.a, en.b] : []))];
        drag = { kind: 'pts', ids, start: [p.x, p.y], orig: new Map(ids.map((i) => { const q = pm().get(i)!; return [i, [q.x, q.y] as V2]; })), moved: false, one: pid };
        snapshot(); render(); drawSide(); return;
      }
      if (eid) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) { if (sel.has(eid)) sel.delete(eid); else sel.add(eid); }
        else if (!sel.has(eid)) { sel.clear(); sel.add(eid); }
        selPt = null;
        const en = g.ents.find((q) => q.id === eid)!;
        snapshot();
        if (en.t === 'circle' && !(e.shiftKey || e.ctrlKey)) { drag = { kind: 'radius', id: eid, moved: false }; render(); drawSide(); return; }
        const ids = [...new Set(g.ents.filter((q) => sel.has(q.id)).flatMap((q) => (q.t === 'line' ? [q.a, q.b] : q.t === 'arc' ? [q.a, q.b, q.c] : [q.c])))];
        const m = pm();
        drag = { kind: 'pts', ids, start: toMm(x, y), orig: new Map(ids.map((i) => [i, [m.get(i)!.x, m.get(i)!.y] as V2])), moved: false };
        render(); drawSide(); return;
      }
      if (e.shiftKey) { boxSel = { a: toMm(x, y), b: toMm(x, y) }; drag = { kind: 'box', add: true }; return; }
      sel.clear(); selPt = null;
      drag = { kind: 'pan', x: e.clientX, y: e.clientY, cx, cy };
      render(); drawSide(); return;
    }
    if (tool === 'trim') {
      const eid = hitEnt(x, y);
      if (!eid) return;
      snapshot();
      trimAt(g, eid, toMm(x, y));
      trimPrev = []; all(); return;
    }
    if (tool === 'fillet') {
      calc();
      const p = toMm(x, y);
      let best: V2 | null = null, d = 14 / k;
      for (const c of corners) if (dist(c, p) < d) { d = dist(c, p); best = c; }
      if (!best) { setMsg('Bitte genauer auf eine Ecke zwischen zwei Linien klicken (Kreise markieren die Ecken).'); return; }
      const trial = cloneGeo(g);
      const err = filletAt(trial, best, filletR);
      if (err) { setMsg(err); return; }
      snapshot(); g = trial; all(); return;
    }
    // Zeichnen: Klick setzt einen Punkt; Ziehen und Loslassen setzt den nächsten
    const s = snapAt(x, y, { anchor: anchor() });
    cur = s;
    clickDraw(s);
    drag = { kind: 'draw', x, y };
    render();
  });

  svg.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (!drag) {
      if (tool === 'select') { const h = hitPt(x, y) ? null : hitEnt(x, y); if (h !== hoverEnt) { hoverEnt = h; render(); } showCursor(toMm(x, y)); return; }
      if (tool === 'trim') { const h = hitEnt(x, y); hoverEnt = h; trimPrev = h ? trimPiece(g, h, toMm(x, y)) : []; render(); showCursor(toMm(x, y)); return; }
      if (tool === 'fillet') { showCursor(toMm(x, y)); return; }
      cur = snapAt(x, y, { anchor: anchor() });
      showCursor(cur.p); render(); return;
    }
    switch (drag.kind) {
      case 'pan': cx = drag.cx - (e.clientX - drag.x) / k; cy = drag.cy + (e.clientY - drag.y) / k; render(); return;
      case 'box': boxSel!.b = toMm(x, y); render(); return;
      case 'draw': cur = snapAt(x, y, { anchor: anchor() }); showCursor(cur.p); render(); return;
      case 'radius': {
        const dr = drag;
        const en = g.ents.find((q) => q.id === dr.id);
        if (en?.t !== 'circle') return;
        const c = pm().get(en.c)!;
        const s = snapAt(x, y, { skip: new Set([en.c]), noEnt: true });
        en.r = Math.max(0.1, r2(Math.hypot(s.p[0] - c.x, s.p[1] - c.y)));
        dr.moved = true; cur = s; all(); return;
      }
      case 'pts': {
        const d = drag;
        let delta: V2;
        if (d.one) {
          // ein Punkt: Fang auf andere Punkte, Raster, Flucht
          const s = snapAt(x, y, { skip: new Set(d.ids) });
          cur = s;
          delta = [s.p[0] - d.start[0], s.p[1] - d.start[1]];
        } else {
          const p = toMm(x, y);
          delta = [p[0] - d.start[0], p[1] - d.start[1]];
          if (gridOn) delta = [Math.round(delta[0] / grid) * grid, Math.round(delta[1] / grid) * grid];
        }
        const m = pm();
        for (const [id, o] of d.orig) { const q = m.get(id)!; q.x = r2(o[0] + delta[0]); q.y = r2(o[1] + delta[1]); }
        fixArcs(new Set(d.ids));
        d.moved = true;
        showCursor(d.one ? cur!.p : null);
        all(); return;
      }
    }
  });

  const end = (e: PointerEvent) => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.kind === 'pts' || d.kind === 'radius') {
      if (!d.moved) { undo.pop(); ver++; }
      else if (d.kind === 'pts' && d.one) {
        // auf einen anderen Punkt gezogen: zusammenlegen (verbindet die Linien)
        const m = pm(), p = m.get(d.one)!;
        const other = g.pts.find((q) => q.id !== d.one && Math.abs(q.x - p.x) < 1e-3 && Math.abs(q.y - p.y) < 1e-3);
        if (other) {
          for (const en of g.ents) {
            if (en.t !== 'circle') { if (en.a === d.one) en.a = other.id; if (en.b === d.one) en.b = other.id; }
            if (en.t !== 'line' && en.c === d.one) en.c = other.id;
          }
          g.ents = g.ents.filter((en) => !(en.t === 'line' && en.a === en.b));
          g.pts = g.pts.filter((q) => q.id !== d.one);
          selPt = other.id;
        }
      }
      cur = null; all(); return;
    }
    if (d.kind === 'box') {
      const b = boxSel!; boxSel = null;
      const u0 = Math.min(b.a[0], b.b[0]), u1 = Math.max(b.a[0], b.b[0]), v0 = Math.min(b.a[1], b.b[1]), v1 = Math.max(b.a[1], b.b[1]);
      const m = pm();
      for (const en of g.ents) if (entPoints(en, m).every(([u, v]) => u >= u0 && u <= u1 && v >= v0 && v <= v1)) sel.add(en.id);
      selPt = null; render(); drawSide(); return;
    }
    if (d.kind === 'draw') {
      // gezogen statt geklickt: Loslassen setzt den nächsten Punkt
      const [x, y] = local(e);
      if (Math.hypot(x - d.x, y - d.y) > 6 && pick.length) { const s = snapAt(x, y, { anchor: anchor() }); clickDraw(s); render(); }
    }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', () => { if (!drag) { cur = null; hoverEnt = null; trimPrev = []; showCursor(null); render(); } });
  svg.addEventListener('contextmenu', (e) => e.preventDefault());
  svg.addEventListener('dblclick', () => { if (tool === 'poly') { cancelOp(); render(); } });
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    const before = toMm(x, y);
    k = Math.max(0.005, Math.min(200, k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const after = toMm(x, y);
    cx += before[0] - after[0]; cy += before[1] - after[1];
    render();
  }, { passive: false });

  // ---------- Seitenleiste: Eingaben ----------
  side.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const key = t.dataset.k;
    const n = Number(t.value.replace(',', '.'));
    if (!key || !Number.isFinite(n) || t.value.trim() === '') return;
    snapshot();
    const m = pm();
    const moved = new Set<string>();
    const setP = (id: string, x: number | null, y: number | null) => { const p = m.get(id)!; if (x !== null) p.x = x; if (y !== null) p.y = y; moved.add(id); };
    if (selPt && key.startsWith('p.')) setP(selPt, key === 'p.x' ? n : null, key === 'p.y' ? n : null);
    const en = g.ents.find((q) => sel.has(q.id));
    if (!selPt && en) {
      if (en.t === 'line') {
        const a = m.get(en.a)!, b = m.get(en.b)!;
        const L = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        if (key === 'a.x' || key === 'a.y') setP(en.a, key === 'a.x' ? n : null, key === 'a.y' ? n : null);
        if (key === 'b.x' || key === 'b.y') setP(en.b, key === 'b.x' ? n : null, key === 'b.y' ? n : null);
        if (key === 'len' && n > 0) setP(en.b, r2(a.x + n * Math.cos(ang)), r2(a.y + n * Math.sin(ang)));
        if (key === 'ang') { const w = (n * Math.PI) / 180; setP(en.b, r2(a.x + L * Math.cos(w)), r2(a.y + L * Math.sin(w))); }
      } else {
        const c = m.get(en.c)!;
        if (key === 'c.x' || key === 'c.y') {
          const dx = key === 'c.x' ? n - c.x : 0, dy = key === 'c.y' ? n - c.y : 0;
          const ids = en.t === 'arc' ? [en.c, en.a, en.b] : [en.c];
          for (const id of ids) { const p = m.get(id)!; setP(id, r2(p.x + dx), r2(p.y + dy)); }
        }
        if (key === 'dia' && en.t === 'circle' && n > 0) en.r = n / 2;
        if (key === 'rad' && en.t === 'arc' && n > 0) {
          for (const id of [en.a, en.b]) { const p = m.get(id)!; const d = Math.hypot(p.x - c.x, p.y - c.y) || 1; setP(id, r2(c.x + ((p.x - c.x) * n) / d), r2(c.y + ((p.y - c.y) * n) / d)); }
        }
      }
    }
    fixArcs(moved);
    all();
  });
  // Enter in der Seitenleiste soll das Fenster nicht schließen
  side.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur(); } });

  // ---------- Knöpfe und Tasten ----------
  const doUndo = () => {
    if (pick.length) { cancelOp(); render(); return; }
    const u = undo.pop();
    if (!u) return;
    redo.push(JSON.stringify(g)); g = JSON.parse(u) as SkGeo; sel.clear(); selPt = null; all();
  };
  const doRedo = () => {
    const r = redo.pop();
    if (!r) return;
    undo.push(JSON.stringify(g)); g = JSON.parse(r) as SkGeo; sel.clear(); selPt = null; all();
  };
  const doDelete = () => {
    if (!sel.size && !selPt) return;
    snapshot();
    g.ents = g.ents.filter((en) => !sel.has(en.id) && !(selPt && (en.t === 'line' ? en.a === selPt || en.b === selPt : en.t === 'arc' ? en.a === selPt || en.b === selPt || en.c === selPt : en.c === selPt)));
    const used = new Set(g.ents.flatMap((en) => (en.t === 'line' ? [en.a, en.b] : en.t === 'arc' ? [en.a, en.b, en.c] : [en.c])));
    g.pts = g.pts.filter((p) => used.has(p.id));
    sel.clear(); selPt = null; all();
  };
  const doAux = () => {
    if (!sel.size) { setMsg('Erst mit ⬚ Auswählen eine oder mehrere Linien wählen.'); return; }
    snapshot();
    const on = !g.ents.filter((en) => sel.has(en.id)).every((en) => en.aux);
    for (const en of g.ents) if (sel.has(en.id)) { if (on) en.aux = true; else delete en.aux; }
    all();
  };
  dlg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-tool],[data-act]');
    if (!b || !dlg.contains(b)) return;
    e.preventDefault();
    if (b.dataset.tool) { setTool(b.dataset.tool as Tool); return; }
    switch (b.dataset.act) {
      case 'undo': doUndo(); return;
      case 'redo': doRedo(); return;
      case 'del': doDelete(); return;
      case 'aux': doAux(); return;
      case 'fit': fit(); render(); return;
      case 'zoom-in': k = Math.min(200, k * 1.4); render(); return;
      case 'zoom-out': k = Math.max(0.005, k / 1.4); render(); return;
      case 'clear': if (g.ents.length && !confirm('Ganze Skizze löschen und neu zeichnen?')) return; snapshot(); g = { pts: [], ents: [] }; sel.clear(); selPt = null; setTool('rect'); all(); return;
    }
  });
  dlg.querySelector<HTMLSelectElement>('[data-grid]')!.addEventListener('change', (e) => { grid = Number((e.target as HTMLSelectElement).value) || 10; });
  dlg.querySelector<HTMLInputElement>('[data-gridon]')!.addEventListener('change', (e) => { gridOn = (e.target as HTMLInputElement).checked; });
  dlg.querySelector<HTMLInputElement>('[data-snap]')!.addEventListener('change', (e) => { snapOn = (e.target as HTMLInputElement).checked; });
  const filletIn = dlg.querySelector<HTMLInputElement>('[data-fillet]')!;
  filletIn.addEventListener('input', () => { const n = Number(filletIn.value.replace(',', '.')); if (Number.isFinite(n)) filletR = n; });
  filletIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); filletIn.blur(); } });
  dlg.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); doUndo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); doDelete(); return; }
    if (e.key === 'Enter' && pick.length) { e.preventDefault(); cancelOp(); render(); return; }
    // Esc beendet erst den Befehl, dann das Werkzeug, dann die Auswahl – erst danach schließt das Fenster
    if (e.key === 'Escape') {
      if (pick.length) { e.preventDefault(); e.stopPropagation(); cancelOp(); render(); return; }
      if (tool !== 'select') { e.preventDefault(); e.stopPropagation(); setTool('select'); return; }
      if (sel.size || selPt) { e.preventDefault(); e.stopPropagation(); sel.clear(); selPt = null; render(); drawSide(); return; }
      return;
    }
    if (key === 'h') { e.preventDefault(); doAux(); return; }
    const tl = TOOLS.find((x) => x.key.toLowerCase() === key);
    if (tl) { e.preventDefault(); setTool(tl.id); }
  }, true);

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 10) return;
    const first = !svg.dataset.ready;
    W = Math.round(r.width); H = Math.round(r.height);
    if (first) { svg.dataset.ready = '1'; fit(); }
    render();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  dlg.addEventListener('close', () => ro.disconnect());
  setTool(tool);
  requestAnimationFrame(resize);
}

/** Kleine Vorschau einer Skizze als SVG (für die Einstellungen im PA-Editor) */
export function sketchThumb(s: PaSketch | undefined, w = 160, h = 100): string {
  const g = sketchGeoOf(s);
  const b = geoBounds(g);
  if (!s || !b) return `<svg class="sk-thumb" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><text x="${w / 2}" y="${h / 2}" text-anchor="middle" class="sk-axt">noch keine Skizze</text></svg>`;
  const p = profileOf(g), m = ptMap(g);
  const u0 = Math.min(0, b.u0), u1 = Math.max(0, b.u1), v0 = Math.min(0, b.v0), v1 = Math.max(0, b.v1);
  const k = Math.min((w - 16) / Math.max(1, u1 - u0), (h - 16) / Math.max(1, v1 - v0));
  const X = (u: number) => 8 + (u - u0) * k + ((w - 16) - (u1 - u0) * k) / 2;
  const Y = (v: number) => h - 8 - (v - v0) * k - ((h - 16) - (v1 - v0) * k) / 2;
  const S = ([u, v]: V2) => `${X(u).toFixed(1)},${Y(v).toFixed(1)}`;
  const fill = p.regions.map((r) => [r.outer, ...r.holes].map((L) => `M${L.map(S).join('L')}Z`).join('')).join('');
  const lines = g.ents.map((e) => {
    const pts = entPoints(e, m);
    return `<polyline points="${(e.t === 'circle' ? [...pts, pts[0]] : pts).map(S).join(' ')}" class="sk-ent${e.aux ? ' aux' : ''}${p.crossing || p.bad.length ? ' bad' : ''}"/>`;
  }).join('');
  return `<svg class="sk-thumb" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
    ${fill ? `<path d="${fill}" class="sk-fill" fill-rule="evenodd"/>` : ''}${lines}
    <circle cx="${X(0)}" cy="${Y(0)}" r="3" class="sk-origin"/></svg>`;
}

/** Kurzbeschreibung einer Skizze für die Einstellungen (z. B. „1 Fläche, 2 Löcher“) */
export function sketchSummary(s: PaSketch | undefined): string {
  const p = profileOf(sketchGeoOf(s));
  if (p.crossing) return '⚠ Linien kreuzen sich';
  if (!p.regions.length) return p.bad.length ? '⚠ Umriss nicht geschlossen' : 'noch keine geschlossene Fläche';
  const nH = p.regions.reduce((n, r) => n + r.holes.length, 0);
  return `${p.regions.length} Fläche${p.regions.length === 1 ? '' : 'n'}${nH ? `, ${nH} Loch${nH === 1 ? '' : 'löcher'}` : ''}`;
}
