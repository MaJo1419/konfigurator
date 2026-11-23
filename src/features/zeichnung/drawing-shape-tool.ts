/**
 * 0.263 (Basti): Zeichnen und Ändern in der Zeichnung – Linie, Polylinie, Rechteck, Kreis, Bogen;
 * Verschieben, Kopieren, Drehen, Skalieren, Spiegeln, Versatz, Trimmen.
 * Alles rechnet auf dem Blatt (mm, y nach unten); Werte zum Eintippen sind echte mm (mal Maßstab der Ansicht).
 */
import {
  arcFrom3, geoBox, geoLength, geoPath, mapGeo, mirrorAbout, offsetGeo, primsOf, rectGeo, rotateAbout, scaleAbout, translate, trimGeo,
  type Mat, type P, type Prim, type ShapeGeo,
} from '@/domain/drawing-shapes';
import { esc } from '@/ui/dom';

export type ShapeToolKind = 'line' | 'poly' | 'rect' | 'circle' | 'arc' | 'move' | 'copy' | 'rotate' | 'scale' | 'mirror' | 'offset' | 'trim';
export const DRAW_TOOLS: ShapeToolKind[] = ['line', 'poly', 'rect', 'circle', 'arc'];
/** Werkzeuge, die mit markierten Formen arbeiten */
const SEL_TOOLS: ShapeToolKind[] = ['move', 'copy', 'rotate', 'scale', 'mirror'];

export interface SnapPt { p: P; view?: string; kind: string }
export interface ShapeToolCtx {
  readOnly: boolean;
  svg(): SVGSVGElement | null;
  /** Blatt-mm je Bildschirm-Pixel */
  px(): number;
  toSheet(cx: number, cy: number): P;
  snap(cx: number, cy: number): SnapPt;
  /** Maßstab an einem Punkt (Ansicht oder Blatt) */
  scaleAt(view?: string): number;
  /** Lage einer Form auf dem Blatt */
  geo(id: string): ShapeGeo | null;
  viewOf(id: string): string | undefined;
  add(g: ShapeGeo, view: string | undefined, like?: string): string;
  set(id: string, g: ShapeGeo): void;
  remove(ids: string[]): void;
  /** Schnittkanten zum Trimmen: alle Formen außer `except` und die Linien der Ansichten in der Nähe */
  cutters(except: string, box: { minX: number; minY: number; maxX: number; maxY: number }): Prim[];
  picked(): string[];
  pick(ids: string[]): void;
  /** Änderung fertig: neu zeichnen + speichern (+ Meldung) */
  commit(msg: string): void;
  hint: HTMLElement;
  /** Leiste neu (aktives Werkzeug) */
  refresh(): void;
}

const LABEL: Record<ShapeToolKind, string> = {
  line: 'Linie', poly: 'Polylinie', rect: 'Rechteck', circle: 'Kreis', arc: 'Bogen',
  move: 'Verschieben', copy: 'Kopieren', rotate: 'Drehen', scale: 'Skalieren', mirror: 'Spiegeln', offset: 'Versatz', trim: 'Trimmen',
};
const deg = (r: number) => (r * 180) / Math.PI;
const num = (v: string) => { const n = Number(v.replace(',', '.').trim()); return v.trim() && Number.isFinite(n) ? n : null; };
const fmt = (v: number, d = 0) => v.toLocaleString('de-DE', { maximumFractionDigits: d });

export function createShapeTool(c: ShapeToolCtx) {
  let kind: ShapeToolKind | null = null;
  /** gesetzte Punkte (Blatt) */
  let pts: SnapPt[] = [];
  /** Formen, mit denen ein Änderungs-Werkzeug arbeitet */
  let sel: string[] = [];
  /** Auswahl-Schritt der Änderungs-Werkzeuge abgeschlossen */
  let selDone = false;
  /** Versatz: angeklickte Form */
  let target: string | null = null;
  let cur: SnapPt | null = null;
  let hoverShape: string | null = null;
  let shift = false;
  /** Spiegeln: Original behalten */
  let keep = true;
  /** eingetippter Wert (Länge, Radius, Winkel, Faktor, Abstand) bleibt beim Neuaufbau des Hinweises */
  let typed = '';

  const active = () => kind;
  const viewHere = () => pts[0]?.view ?? (sel.length ? c.viewOf(sel[0]) : undefined) ?? cur?.view;
  const k = () => c.scaleAt(viewHere());

  function start(t: ShapeToolKind | null) {
    if (c.readOnly) t = null;
    kind = t; pts = []; target = null; typed = ''; hoverShape = null;
    sel = t && SEL_TOOLS.includes(t) ? c.picked() : [];
    selDone = sel.length > 0;
    if (t && !SEL_TOOLS.includes(t)) c.pick([]);
    c.refresh();
    if (!t) c.hint.hidden = true;
    hint();
    preview();
  }
  const stop = () => start(null);

  /** Punkt mit Fang; bei Linie/Polylinie mit Shift oder fast waagrecht/senkrecht genau ausgerichtet */
  function point(cx: number, cy: number): SnapPt {
    const s = c.snap(cx, cy);
    const from = pts[pts.length - 1]?.p;
    if (from && (kind === 'line' || kind === 'poly' || kind === 'move' || kind === 'copy') && (shift || s.kind === 'frei')) {
      const dx = s.p.x - from.x, dy = s.p.y - from.y;
      const a = Math.abs(deg(Math.atan2(dy, dx))) % 90;
      if (shift || a < 2 || a > 88) return Math.abs(dx) >= Math.abs(dy) ? { ...s, p: { x: s.p.x, y: from.y }, kind: shift ? 'Ortho' : s.kind } : { ...s, p: { x: from.x, y: s.p.y }, kind: shift ? 'Ortho' : s.kind };
    }
    return s;
  }

  /** Bewegung für Verschieben/Kopieren (aus Basis- und Zielpunkt oder eingetippter Strecke) */
  const moveMat = (to: P): Mat => translate(to.x - pts[0].p.x, to.y - pts[0].p.y);
  const rotAng = (to: P) => { const a = Math.atan2(-(to.y - pts[0].p.y), to.x - pts[0].p.x); return Math.round(deg(a)); };
  /** Drehwinkel in Grad (gegen den Uhrzeigersinn auf dem Blatt) → Matrix */
  const rotMat = (d: number): Mat => rotateAbout(pts[0].p, (-d * Math.PI) / 180);
  const scaleFac = (to: P) => {
    if (pts.length < 2) return 1;
    const r = Math.hypot(pts[1].p.x - pts[0].p.x, pts[1].p.y - pts[0].p.y);
    return r < 1e-6 ? 1 : Math.hypot(to.x - pts[0].p.x, to.y - pts[0].p.y) / r;
  };
  /** Punkt in Richtung des Zeigers im eingetippten Abstand (echte mm) */
  const along = (from: P, toward: P, dist: number): P => {
    const dx = toward.x - from.x, dy = toward.y - from.y, l = Math.hypot(dx, dy);
    const ux = l < 1e-9 ? 1 : dx / l, uy = l < 1e-9 ? 0 : dy / l;
    const d = dist / k();
    return { x: from.x + ux * d, y: from.y + uy * d };
  };

  function apply(m: Mat, copy: boolean, msg: string) {
    const out: string[] = [];
    for (const id of sel) {
      const g = c.geo(id);
      if (!g) continue;
      if (copy) out.push(c.add(mapGeo(g, m), c.viewOf(id), id));
      else { c.set(id, mapGeo(g, m)); out.push(id); }
    }
    // Kopieren: die Originale bleiben Grundlage für weitere Kopien
    if (kind !== 'copy') sel = out;
    c.pick(out);
    c.commit(msg);
  }

  /** Klick aufs Blatt; target = angeklickte Form (data-shape) */
  function click(cx: number, cy: number, shapeId: string | null) {
    if (!kind) return;
    // Änderungs-Werkzeuge: erst Formen wählen
    if (SEL_TOOLS.includes(kind) && !selDone) {
      if (shapeId) { sel = sel.includes(shapeId) ? sel.filter((x) => x !== shapeId) : [...sel, shapeId]; c.pick(sel); }
      hint(); preview();
      return;
    }
    if (kind === 'trim') {
      if (!shapeId) return;
      const g = c.geo(shapeId);
      if (!g) return;
      const p = c.toSheet(cx, cy);
      const b = geoBox(g);
      const rest = trimGeo(g, p, c.cutters(shapeId, b));
      const v = c.viewOf(shapeId);
      if (rest.length === 0) c.remove([shapeId]);
      else { c.set(shapeId, rest[0]); for (const r of rest.slice(1)) c.add(r, v, shapeId); }
      c.commit(rest.length ? `${LABEL.trim}: Stück entfernt` : 'Form ohne Schnittpunkt gelöscht');
      hoverShape = null;
      preview();
      return;
    }
    if (kind === 'offset') {
      if (!target) { if (shapeId) { target = shapeId; c.pick([shapeId]); } hint(); preview(); return; }
      const g = c.geo(target);
      const side = c.toSheet(cx, cy);
      const r = g && offsetDraft(g, side);
      if (r) { const id = c.add(r, c.viewOf(target), target); c.pick([id]); c.commit('Versatz erstellt'); }
      target = null;
      hint(); preview();
      return;
    }
    const q = point(cx, cy);
    pts.push(q);
    const n = pts.length;
    if (kind === 'line' && n === 2) { add({ kind: 'line', a: pts[0].p, b: q.p }); pts = [q]; }
    else if (kind === 'poly' && n > 2 && Math.hypot(q.p.x - pts[0].p.x, q.p.y - pts[0].p.y) < 6 * c.px()) {
      pts.pop();
      add({ kind: 'poly', pts: pts.map((x) => x.p), closed: true });
      pts = [];
    } else if (kind === 'rect' && n === 2) { add(rectGeo(pts[0].p, q.p)); pts = []; }
    else if (kind === 'circle' && n === 2) {
      const r = Math.hypot(q.p.x - pts[0].p.x, q.p.y - pts[0].p.y);
      if (r > 1e-3) add({ kind: 'circle', c: pts[0].p, r });
      pts = [];
    } else if (kind === 'arc' && n === 3) { const a = arcFrom3(pts[0].p, pts[1].p, q.p); if (a) add(a); pts = []; }
    else if ((kind === 'move' || kind === 'copy') && n === 2) {
      apply(moveMat(q.p), kind === 'copy', kind === 'copy' ? 'Kopiert' : 'Verschoben');
      if (kind === 'copy') pts = [pts[0]]; else stop();
    } else if (kind === 'rotate' && n === 2) { const d = rotAng(q.p); apply(rotMat(d), false, `Gedreht um ${fmt(d)}°`); stop(); }
    else if (kind === 'scale' && n === 3) { const f = scaleFac(q.p); apply(scaleAbout(pts[0].p, f), false, `Skaliert mit Faktor ${fmt(f, 3)}`); stop(); }
    else if (kind === 'mirror' && n === 2) {
      if (Math.hypot(q.p.x - pts[0].p.x, q.p.y - pts[0].p.y) < 1e-3) { pts.pop(); return; }
      apply(mirrorAbout(pts[0].p, q.p), keep, 'Gespiegelt'); stop();
    }
    typed = '';
    hint(); preview();
  }
  function add(g: ShapeGeo) {
    const id = c.add(g, pts[0]?.view ?? undefined);
    c.commit(`${LABEL[kind!]} gezeichnet`);
    return id;
  }

  /** eingetippter Wert mit Enter */
  function enter(raw: string) {
    if (!kind) return;
    typed = raw;
    const v = num(raw);
    if (SEL_TOOLS.includes(kind) && !selDone) { if (sel.length) { selDone = true; typed = ''; } hint(); preview(); return; }
    if (kind === 'poly' && v === null) { finishPoly(); return; }
    const last = pts[pts.length - 1]?.p;
    const toward = cur?.p ?? (last ? { x: last.x + 1, y: last.y } : null);
    if ((kind === 'line' || kind === 'poly') && last && v && v > 0 && toward) {
      const to = along(last, toward, v);
      if (kind === 'line') { add({ kind: 'line', a: last, b: to }); pts = [{ p: to, view: pts[0].view, kind: 'frei' }]; }
      else pts.push({ p: to, view: pts[0].view, kind: 'frei' });
    } else if (kind === 'rect' && last) {
      const m = /^\s*([\d.,]+)\s*[x×*;\s]\s*([\d.,]+)\s*$/i.exec(raw);
      if (!m) return;
      const w = num(m[1]), h = num(m[2]);
      if (!w || !h || !toward) return;
      const sx = toward.x >= last.x ? 1 : -1, sy = toward.y >= last.y ? 1 : -1;
      add(rectGeo(last, { x: last.x + (sx * w) / k(), y: last.y + (sy * h) / k() }));
      pts = [];
    } else if (kind === 'circle' && last && v && v > 0) { add({ kind: 'circle', c: last, r: v / k() }); pts = []; }
    else if ((kind === 'move' || kind === 'copy') && last && v !== null && toward) {
      apply(moveMat(along(pts[0].p, toward, v)), kind === 'copy', kind === 'copy' ? 'Kopiert' : 'Verschoben');
      if (kind !== 'copy') { stop(); return; }
    } else if (kind === 'rotate' && pts.length && v !== null) { apply(rotMat(v), false, `Gedreht um ${fmt(v, 2)}°`); stop(); return; }
    else if (kind === 'scale' && pts.length && v && v > 0) { apply(scaleAbout(pts[0].p, v), false, `Skaliert mit Faktor ${fmt(v, 3)}`); stop(); return; }
    else return;
    typed = '';
    hint(); preview();
  }
  function finishPoly() {
    if (kind === 'poly' && pts.length >= 2) add({ kind: 'poly', pts: pts.map((x) => x.p) });
    pts = [];
    hint(); preview();
  }
  /** Esc: einen Schritt zurück, dann beenden */
  function back() {
    if (!kind) return;
    if (kind === 'poly' && pts.length >= 2) { finishPoly(); return; }
    if (pts.length) pts.pop();
    else if (target) target = null;
    else if (SEL_TOOLS.includes(kind) && selDone && !c.picked().length) selDone = false;
    else { stop(); return; }
    hint(); preview();
  }

  const offsetDist = () => { const v = num(typed); return v !== null && v > 0 ? v / k() : null; };
  /** Abstand (Blatt-mm): eingetippt oder durch den Zeiger */
  function offsetD(g: ShapeGeo, side: P): number {
    const d = offsetDist();
    if (d !== null) return d;
    if (g.kind === 'circle' || g.kind === 'arc') return Math.abs(Math.hypot(side.x - g.c.x, side.y - g.c.y) - g.r);
    let best = Infinity;
    for (const q of primsOf(g)) if (q.t === 'seg') {
      const lx = q.b.x - q.a.x, ly = q.b.y - q.a.y, l2 = lx * lx + ly * ly || 1;
      const u = Math.max(0, Math.min(1, ((side.x - q.a.x) * lx + (side.y - q.a.y) * ly) / l2));
      best = Math.min(best, Math.hypot(side.x - q.a.x - lx * u, side.y - q.a.y - ly * u));
    }
    return best;
  }
  function offsetDraft(g: ShapeGeo, side: P): ShapeGeo | null {
    const d = offsetD(g, side);
    return d > 1e-4 && Number.isFinite(d) ? offsetGeo(g, d, side) : null;
  }

  // ---------- Vorschau ----------
  function preview() {
    const svg = c.svg();
    svg?.querySelector('.drw-shprev')?.remove();
    if (!svg || !kind) return;
    const px = c.px();
    const parts: string[] = [];
    const ghost = (g: ShapeGeo | null, cls = '') => { if (g) parts.push(`<path class="g${cls ? ` ${cls}` : ''}" d="${geoPath(g)}"/>`); };
    const mark = (q: SnapPt, on = false) => {
      const r = (on ? 3.2 : 4.5) * px, { x, y } = q.p;
      parts.push(q.kind === 'Ende' ? `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}"${on ? ' class="on"' : ''}/>`
        : q.kind === 'Mitte' ? `<path d="M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.8}L${x - r * 1.1} ${y + r * 0.8}Z"${on ? ' class="on"' : ''}/>`
        : q.kind === 'Zentrum' ? `<circle cx="${x}" cy="${y}" r="${r}"${on ? ' class="on"' : ''}/><path d="M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}"/>`
        : q.kind === 'Schnitt' ? `<path d="M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}"/>`
        : `<circle cx="${x}" cy="${y}" r="${r * 0.6}"${on ? ' class="on"' : ''}/>`);
    };
    const label = (txt: string, at: P) => parts.push(`<text class="len" x="${at.x + 8 * px}" y="${at.y - 8 * px}" font-size="${12 * px}">${esc(txt)}</text>`);
    const kk = k();
    for (const q of pts) mark(q, true);
    const p = cur?.p;
    const last = pts[pts.length - 1]?.p;
    if (p) {
      if ((kind === 'line' || kind === 'poly') && last) {
        if (kind === 'poly' && pts.length > 1) ghost({ kind: 'poly', pts: pts.map((x) => x.p) });
        ghost({ kind: 'line', a: last, b: p });
        const ang = deg(Math.atan2(-(p.y - last.y), p.x - last.x));
        label(`${fmt(Math.hypot(p.x - last.x, p.y - last.y) * kk)} mm · ${fmt((ang + 360) % 360, 1)}°`, p);
      } else if (kind === 'rect' && last) {
        ghost(rectGeo(last, p));
        label(`${fmt(Math.abs(p.x - last.x) * kk)} × ${fmt(Math.abs(p.y - last.y) * kk)} mm`, p);
      } else if (kind === 'circle' && last) {
        const r = Math.hypot(p.x - last.x, p.y - last.y);
        ghost({ kind: 'circle', c: last, r }); ghost({ kind: 'line', a: last, b: p }, 'thin');
        label(`R ${fmt(r * kk)} mm`, p);
      } else if (kind === 'arc' && pts.length === 1) ghost({ kind: 'line', a: pts[0].p, b: p }, 'thin');
      else if (kind === 'arc' && pts.length === 2) {
        const a = arcFrom3(pts[0].p, pts[1].p, p);
        ghost(a);
        if (a) label(`R ${fmt(a.r * kk)} mm`, p);
      } else if (SEL_TOOLS.includes(kind) && selDone && pts.length) {
        const m: Mat | null = kind === 'move' || kind === 'copy' ? moveMat(p)
          : kind === 'rotate' ? rotMat(rotAng(p))
          : kind === 'scale' && pts.length === 2 ? scaleAbout(pts[0].p, scaleFac(p))
          : kind === 'mirror' ? (Math.hypot(p.x - pts[0].p.x, p.y - pts[0].p.y) > 1e-3 ? mirrorAbout(pts[0].p, p) : null) : null;
        if (m) for (const id of sel) { const g = c.geo(id); if (g) ghost(mapGeo(g, m)); }
        if (kind !== 'scale' || pts.length === 2) ghost({ kind: 'line', a: pts[0].p, b: p }, 'thin');
        if (kind === 'move' || kind === 'copy') label(`${fmt(Math.hypot(p.x - pts[0].p.x, p.y - pts[0].p.y) * kk)} mm`, p);
        if (kind === 'rotate') label(`${fmt(rotAng(p))}°`, p);
        if (kind === 'scale' && pts.length === 2) label(`Faktor ${fmt(scaleFac(p), 3)}`, p);
        if (kind === 'mirror') { const d = { x: p.x - pts[0].p.x, y: p.y - pts[0].p.y }; ghost({ kind: 'line', a: { x: pts[0].p.x - d.x * 50, y: pts[0].p.y - d.y * 50 }, b: { x: pts[0].p.x + d.x * 50, y: pts[0].p.y + d.y * 50 } }, 'axis'); }
      } else if (kind === 'offset' && target) {
        const g = c.geo(target);
        const r = g && offsetDraft(g, p);
        ghost(r);
        if (r && g) label(`${fmt(offsetD(g, p) * kk)} mm`, p);
      }
    }
    if (kind === 'trim' && hoverShape) { const g = c.geo(hoverShape); if (g) ghost(g, 'cut'); }
    if (cur && !SEL_TOOLS.includes(kind) && kind !== 'trim' && kind !== 'offset') mark(cur);
    else if (cur && SEL_TOOLS.includes(kind) && selDone) mark(cur);
    svg.insertAdjacentHTML('beforeend', `<g class="drw-dimprev drw-shprev">${parts.join('')}</g>`);
  }

  // ---------- Hinweis oben ----------
  function hint() {
    const h = c.hint;
    if (!kind) return;
    h.hidden = false;
    const n = pts.length;
    let step = '', input = '';
    const inp = (label: string, ph: string, unit: string) => { input = `<label class="drw-hint-in"><span>${esc(label)}</span><input type="text" data-shp-val value="${esc(typed)}" placeholder="${esc(ph)}" inputmode="decimal" autocomplete="off" /><span class="muted">${esc(unit)}</span></label>`; };
    const selStep = () => { step = sel.length ? `${sel.length} Form${sel.length === 1 ? '' : 'en'} gewählt – weitere antippen oder <b>Weiter</b>` : 'Formen antippen, die du ändern willst'; };
    switch (kind) {
      case 'line': step = n ? 'Endpunkt anklicken – oder Länge eintippen + Enter (Richtung = Maus)' : 'Anfangspunkt anklicken'; if (n) inp('Länge', 'z. B. 2000', 'mm'); break;
      case 'poly': step = !n ? 'Ersten Punkt anklicken' : 'Nächsten Punkt anklicken · auf den ersten = geschlossen · Enter = fertig'; if (n) inp('Länge', 'z. B. 2000', 'mm'); break;
      case 'rect': step = n ? 'Gegenüberliegende Ecke anklicken – oder Breite x Höhe eintippen' : 'Erste Ecke anklicken'; if (n) inp('B x H', 'z. B. 2000x1000', 'mm'); break;
      case 'circle': step = n ? 'Punkt auf dem Kreis anklicken – oder Radius eintippen' : 'Mittelpunkt anklicken'; if (n) inp('Radius', 'z. B. 500', 'mm'); break;
      case 'arc': step = n === 0 ? 'Anfangspunkt anklicken' : n === 1 ? 'Endpunkt anklicken' : 'Punkt auf dem Bogen anklicken (bestimmt die Wölbung)'; break;
      case 'move': case 'copy':
        if (!selDone) selStep(); else { step = n ? `Zielpunkt anklicken – oder Strecke eintippen (Richtung = Maus)${kind === 'copy' ? ' · weitere Kopien möglich' : ''}` : 'Basispunkt anklicken'; if (n) inp('Strecke', 'z. B. 1000', 'mm'); }
        break;
      case 'rotate': if (!selDone) selStep(); else { step = n ? 'Winkel mit der Maus zeigen – oder eintippen (+ = gegen den Uhrzeigersinn)' : 'Drehpunkt anklicken'; if (n) inp('Winkel', 'z. B. 90', '°'); } break;
      case 'scale': if (!selDone) selStep(); else { step = n === 0 ? 'Basispunkt anklicken (bleibt stehen)' : n === 1 ? 'Faktor eintippen – oder Bezugspunkt anklicken' : 'Neue Lage des Bezugspunkts anklicken'; if (n) inp('Faktor', 'z. B. 2 oder 0,5', ''); } break;
      case 'mirror': if (!selDone) selStep(); else step = n ? '2. Punkt der Spiegelachse anklicken' : '1. Punkt der Spiegelachse anklicken'; break;
      case 'offset': step = target ? 'Seite anklicken (leer = durch diesen Punkt)' : 'Form antippen, die versetzt werden soll'; inp('Abstand', 'leer = durch Punkt', 'mm'); break;
      case 'trim': step = 'Stück antippen, das weg soll – geschnitten wird an anderen Formen und an Maschinenlinien'; break;
    }
    const keepBox = kind === 'mirror' ? `<label class="drw-hint-chk"><input type="checkbox" data-shp-keep${keep ? ' checked' : ''} /><span>Original behalten</span></label>` : '';
    const next = SEL_TOOLS.includes(kind) && !selDone ? `<button type="button" class="drw-hint-x drw-hint-go" data-drw="shp-next"${sel.length ? '' : ' disabled'}>Weiter</button>` : '';
    const done = kind === 'poly' && n >= 2 ? '<button type="button" class="drw-hint-x drw-hint-go" data-drw="shp-finish">Fertig</button>' : '';
    const hadFocus = h.querySelector('[data-shp-val]') === h.ownerDocument.activeElement;
    h.innerHTML = `<span><b>${LABEL[kind]}:</b> ${step}</span>${input}${keepBox}
      <span class="muted">${DRAW_TOOLS.includes(kind) || SEL_TOOLS.includes(kind) ? 'Shift = waagrecht/senkrecht · ' : ''}Esc = ${n || target ? 'zurück' : 'beenden'}</span>${next}${done}
      <button type="button" class="drw-hint-x" data-drw="shp-stop" title="Werkzeug beenden">Ende</button>`;
    const el = h.querySelector<HTMLInputElement>('[data-shp-val]');
    if (el) {
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); enter(el.value); el.ownerDocument.defaultView?.requestAnimationFrame(() => h.querySelector<HTMLInputElement>('[data-shp-val]')?.focus()); }
        else if (e.key === 'Escape') { e.preventDefault(); if (el.value) { el.value = ''; typed = ''; } else back(); }
      });
      el.addEventListener('input', () => { typed = el.value; preview(); });
      if (hadFocus) el.focus();
    }
    h.querySelector<HTMLInputElement>('[data-shp-keep]')?.addEventListener('change', (e) => { keep = (e.target as HTMLInputElement).checked; });
  }

  let frame = 0;
  function move(cx: number, cy: number, shapeId: string | null, shiftKey: boolean) {
    if (!kind) return;
    shift = shiftKey;
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!kind) return;
      hoverShape = kind === 'trim' || kind === 'offset' || (SEL_TOOLS.includes(kind) && !selDone) ? shapeId : null;
      cur = (kind === 'trim' || (kind === 'offset')) ? { p: c.toSheet(cx, cy), kind: 'frei' } : point(cx, cy);
      preview();
    });
  }
  function leave() { cur = null; hoverShape = null; preview(); }

  /** Knöpfe im Hinweis */
  function action(a: string): boolean {
    if (a === 'shp-stop') { stop(); return true; }
    if (a === 'shp-next') { if (sel.length) { selDone = true; c.pick(sel); } hint(); preview(); return true; }
    if (a === 'shp-finish') { finishPoly(); return true; }
    return false;
  }
  /** Tasten (wenn kein Eingabefeld den Fokus hat) */
  function key(e: KeyboardEvent): boolean {
    if (!kind) return false;
    if (e.key === 'Shift') { shift = e.type === 'keydown'; return false; }
    if (e.type !== 'keydown') return false;
    if (e.key === 'Escape') { back(); return true; }
    if (e.key === 'Enter') { enter(''); return true; }
    // Ziffern tippen → gleich ins Eingabefeld
    const el = c.hint.querySelector<HTMLInputElement>('[data-shp-val]');
    if (el && /^[\d.,\-x]$/.test(e.key) && !e.ctrlKey && !e.metaKey) { el.focus(); return false; }
    return false;
  }
  /** Länge einer Form (echte mm) für die Eigenschaften */
  const lengthOf = (id: string) => { const g = c.geo(id); return g ? geoLength(g) * c.scaleAt(c.viewOf(id)) : 0; };

  return { active, start, stop, click, move, leave, action, key, preview, hint, lengthOf, label: (t: ShapeToolKind) => LABEL[t] };
}
