import { loadDrawing, saveDrawing } from '@/data/drawings-repo';
import {
  autoRot, autoViewCenter, bestScale, COLOR_MODES, DRAW_COLORS, buildSheet, freeSpot, insideFrame, LABEL_MODES, LINE_DASHES, LINE_WIDTHS, newDrawingDoc, newView,
  rectAt, bomRect, titleRect, rotateTop, rotPoint, scaleText, SCALES, sheetFormat, SHEET_FORMATS, suggestSheet, TEXT_SIZES, TITLE_FIELDS, titleValues,
  VIEW_KINDS, viewLabel, viewBase, sheetAxes, axisOf, dot3, nextLetter, type SectionDef, type CutMark, viewPath, viewSize, type DrawingDoc, type FreeText, type ModelBox, type Rect, type SheetView,
  type SheetViewDraw, type TitleKey, type ViewKind,
} from '@/domain/drawing-sheet';
import { bomColumns, bomLines, bomTable, BOM_SIZES, newBomCfg, type BomField, type BomRow } from '@/domain/drawing-bom';
import type { ProjectedView, ViewSpec } from '@/render3d/view-projection';
import { esc, toast } from '@/ui/dom';

export interface DrawingEditorOptions {
  projectId: string;
  plantName: string;
  /** Schriftkopf automatisch (aus den Verkaufs-Infos) */
  autoTitle: Partial<Record<TitleKey, string>>;
  /** Kurzzeichen, Positionsnummer und Bereich (0.133) je Maschine (uid), in Listen-Reihenfolge */
  marks: Map<string, { tag: string; pos: string; area?: { id: string; title: string; color: string } }>;
  /** 0.135 Stückliste: Positionen (Listen-Reihenfolge) und wählbare Infofelder */
  bom: { rows: BomRow[]; fields: BomField[] };
  /** Ansicht aus dem 3D-Modell berechnen */
  computeView: (spec: ViewSpec) => Promise<ProjectedView | null>;
  /** Lesemodus (Soft Lock): ansehen und PDF ja, ändern nein */
  readOnly: boolean;
  onClose?: () => void;
}

type Sel = { type: 'view' | 'text' | 'bom'; id: string } | null;
interface ViewGeo {
  box: ModelBox; size: { w: number; h: number }; anchors: { uid: string; x: number; y: number }[];
  /** gedrehte Linien (Welt-mm) mit Besitzer je Linie */
  segs: Float32Array; hidden: Float32Array; segOwner: Uint16Array; hiddenOwner: Uint16Array; uids: string[];
  cut: Float32Array; cutOwner: Uint16Array;
  /** fertige Pfade je Farbzuordnung */
  paths: Map<string, { paths: { d: string; color: string }[]; hiddenPaths: { d: string; color: string }[]; cutPaths: { d: string; color: string }[] }>;
}
const BLACK = '#000000';

/** Linien nach Farbe aufteilen und je Farbe einen Pfad bauen (schwarz zuerst, farbige darüber) */
function colorPaths(segs: Float32Array, owners: Uint16Array, colorOf: (i: number) => string, box: ModelBox, scale: number, minLen?: number) {
  const groups = new Map<string, number[]>();
  for (let i = 0; i < owners.length; i++) {
    const c = colorOf(owners[i]);
    let g = groups.get(c);
    if (!g) groups.set(c, (g = []));
    g.push(i);
  }
  const order = [...groups.keys()].sort((a, b) => (a === BLACK ? -1 : b === BLACK ? 1 : 0));
  return order.map((color) => {
    const idx = groups.get(color)!;
    const sub = new Float32Array(idx.length * 4);
    idx.forEach((i, k) => { sub[k * 4] = segs[i * 4]; sub[k * 4 + 1] = segs[i * 4 + 1]; sub[k * 4 + 2] = segs[i * 4 + 2]; sub[k * 4 + 3] = segs[i * 4 + 3]; });
    return { d: viewPath(sub, box, scale, minLen), color };
  });
}

/**
 * Zeichnung (0.131 Schritt 1, 0.132 Schritt 2+3): Blatt A3 … A0 + Überlänge, Maßstab, mehrere Ansichten aus dem 3D-Modell
 * (sichtbare + verdeckte Kanten), Beschriftung je Ansicht, Linienart/-stärke, Freitexte, Schriftkopf, PDF.
 * Vollbild über der Anlage. Der Stand wird je Anlage gespeichert; die Linien kommen bei jedem Öffnen frisch aus dem 3D-Modell.
 */
export function openDrawingEditor(o: DrawingEditorOptions): () => void {
  const el = document.createElement('div');
  el.className = 'drw';
  el.innerHTML = `
    <header class="drw-top">
      <button type="button" class="pill-btn round" data-drw="close" title="Zurück zur Anlage" aria-label="Zurück zur Anlage">←</button>
      <div class="drw-title"><b>Zeichnung</b><span class="muted small">${esc(o.plantName)}</span></div>
      <span class="spacer"></span>
      <span class="muted small" data-drw-status></span>
      ${o.readOnly ? '<span class="badge">Lesemodus</span>' : ''}
      <button type="button" class="pill-btn" data-drw="add-text" title="Freitext aufs Blatt setzen"${o.readOnly ? ' disabled' : ''}>T<span class="hide-sm"> Text</span></button>
      <button type="button" class="pill-btn round" data-drw="fit" title="Ganzes Blatt zeigen" aria-label="Ganzes Blatt zeigen">⤢</button>
      <button type="button" class="pill-btn" data-drw="pdf" title="Zeichnung als PDF herunterladen">📄<span class="hide-sm"> PDF</span></button>
    </header>
    <div class="drw-main">
      <div class="drw-canvas" data-drw-canvas>
        <div class="drw-busy" data-drw-busy><span data-drw-busy-text>Ansicht wird berechnet …</span></div>
      </div>
      <aside class="drw-side" data-drw-side></aside>
    </div>`;
  document.body.append(el);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const canvas = $('[data-drw-canvas]');
  const side = $('[data-drw-side]');
  const busy = $('[data-drw-busy]');
  const status = $('[data-drw-status]');

  let doc: DrawingDoc = newDrawingDoc(o.projectId);
  /** berechnete Ansichten je Schlüssel (Art bzw. Schnitt mit Lage und Richtung) */
  const proj = new Map<string, ProjectedView | null>();
  const viewKey = (v: SheetView) => (v.kind === 'section' && v.section ? `sec:${v.section.axis}:${v.section.pos}:${v.section.dir}` : v.kind);
  const specOf = (v: SheetView): ViewSpec => {
    const b = viewBase(v.kind, v.section);
    return v.kind === 'section' && 'clip' in b ? { d: b.d, u: b.u, clip: (b as { clip: number }).clip } : { d: b.d, u: b.u };
  };
  const titleOf = (v: SheetView) => viewLabel(v.kind, v.section);
  const geoCache = new Map<string, ViewGeo>();
  let sel: Sel = null;
  let svg: SVGSVGElement | null = null;
  /** sichtbarer Ausschnitt des Blatts (mm): Mitte und Breite */
  let cam = { x: 0, y: 0, w: 0 };
  let closed = false;

  const fmt = () => sheetFormat(doc.format);
  const newId = (p: string, list: { id: string }[]) => { let i = list.length + 1; while (list.some((x) => x.id === `${p}${i}`)) i++; return `${p}${i}`; };
  const rotOf = (v: SheetView): 0 | 90 => {
    if (v.kind !== 'top') return 0;
    const p = proj.get('top');
    return v.rot ?? (p ? autoRot(p.box) : 0);
  };
  const topBox = (): ModelBox | null => {
    const v = doc.views.find((x) => x.kind === 'top');
    const p = proj.get('top') ?? [...proj.values()].find(Boolean);
    if (!p) return null;
    return rotateTop(new Float32Array(0), p.box, v ? rotOf(v) : 0).box;
  };

  function geometry(v: SheetView): ViewGeo | null {
    const p = proj.get(viewKey(v));
    if (!p || (!p.segs.length && !p.hidden.length && !p.cut.length)) return null;
    const rot = rotOf(v);
    const key = `${viewKey(v)}|${rot}|${doc.scale}`;
    let g = geoCache.get(key);
    if (!g) {
      const r = rotateTop(p.segs, p.box, rot);
      const cx = (r.box.minX + r.box.maxX) / 2, cy = (r.box.minY + r.box.maxY) / 2;
      g = {
        box: r.box,
        segs: r.segs, hidden: rotateTop(p.hidden, p.box, rot).segs, segOwner: p.segOwner, hiddenOwner: p.hiddenOwner, uids: p.uids,
        cut: p.cut, cutOwner: p.cutOwner,
        paths: new Map(),
        size: viewSize(r.box, doc.scale),
        anchors: p.anchors.map((a) => {
          const [u, w] = rotPoint(a.u, a.v, rot);
          return { uid: a.uid, x: (u - cx) / doc.scale, y: -(w - cy) / doc.scale };
        }),
      };
      geoCache.set(key, g);
    }
    return g;
  }

  /** 0.133: Farbe einer Maschine in dieser Ansicht */
  function colorFn(v: SheetView): (uid: string) => string {
    const mode = v.color ?? 'none';
    if (mode === 'area') return (uid) => o.marks.get(uid)?.area?.color ?? BLACK;
    if (mode === 'pos') return (uid) => doc.colors[uid] ?? BLACK;
    return () => BLACK;
  }
  /** Pfade einer Ansicht in ihren Farben (zwischengespeichert je Farbzuordnung) */
  function pathsOf(v: SheetView, g: ViewGeo) {
    const cf = colorFn(v);
    const cols = g.uids.map(cf);
    const key = `${v.hidden ? 1 : 0}|${cols.join()}`;
    let r = g.paths.get(key);
    if (!r) {
      r = {
        paths: colorPaths(g.segs, g.segOwner, (i) => cols[i], g.box, doc.scale),
        hiddenPaths: v.hidden ? colorPaths(g.hidden, g.hiddenOwner, (i) => cols[i], g.box, doc.scale, 0.3) : [],
        cutPaths: g.cut.length ? colorPaths(g.cut, g.cutOwner, (i) => cols[i], g.box, doc.scale) : [],
      };
      if (g.paths.size > 12) g.paths.clear();
      g.paths.set(key, r);
    }
    return r;
  }
  /** Legende: Bereiche bzw. eingefärbte Positionen, die in der Ansicht vorkommen */
  function legendOf(v: SheetView, g: ViewGeo): { color: string; text: string }[] {
    const mode = v.color ?? 'none';
    if (mode === 'none' || v.legend === false) return [];
    const present = new Set(g.uids);
    const out: { color: string; text: string }[] = [];
    const seen = new Set<string>();
    for (const [uid, m] of o.marks) {
      if (!present.has(uid)) continue;
      if (mode === 'area' && m.area && !seen.has(m.area.id)) { seen.add(m.area.id); out.push({ color: m.area.color, text: m.area.title }); }
      if (mode === 'pos' && doc.colors[uid]) out.push({ color: doc.colors[uid], text: [m.pos, m.tag].filter(Boolean).join(' ') });
    }
    return out;
  }

  /** 0.135 Stückliste: Tabelle und Lage (nur wenn eingeschaltet und Spalten gewählt) */
  function bomInfo() {
    const c = doc.bom;
    if (!c?.on) return null;
    const table = bomTable(o.bom.rows, o.bom.fields, c);
    if (!table.cols.length) return null;
    const r = bomRect(fmt(), table, c);
    return { table, rect: r, outer: { x: r.x, y: r.y - table.size * 1.4 - 2.5, w: r.w, h: r.h + table.size * 1.4 + 2.5 } };
  }

  /** Mitte jeder Ansicht (automatische Lage, solange nicht verschoben) */
  function centers(): Map<string, { x: number; y: number }> {
    const out = new Map<string, { x: number; y: number }>();
    const b = bomInfo();
    const taken: Rect[] = [];
    const avoid: Rect[] = b ? [b.outer] : [];
    const f = fmt();
    doc.views.forEach((v, i) => {
      const g = geometry(v);
      const size = g?.size ?? { w: 40, h: 20 };
      let c = v.x !== null && v.y !== null ? { x: v.x, y: v.y } : null;
      if (!c) {
        // erste Ansicht in die Mitte – außer sie läge auf der Stückliste
        const mid = autoViewCenter(f, size), r = rectAt(mid, size);
        const hitsBom = avoid.some((t) => r.x < t.x + t.w + 6 && t.x < r.x + r.w + 6 && r.y < t.y + t.h + 6 && t.y < r.y + r.h + 6);
        c = i === 0 && !hitsBom ? mid : freeSpot(f, size, taken, avoid);
      }
      out.set(v.id, c);
      // Platz für Beschriftung, Legende und Schnittpfeile mit einrechnen
      const r = rectAt(c, size);
      taken.push({ x: r.x - 10, y: r.y - 8, w: r.w + 20, h: r.h + 24 });
    });
    return out;
  }

  /** 0.134: Schnittverläufe, die in Ansicht `v` liegen (Schnitte mit parent = v) */
  function cutsIn(v: SheetView, g: ViewGeo): CutMark[] {
    const out: CutMark[] = [];
    const ax = sheetAxes(viewBase(v.kind, v.section), rotOf(v));
    const cx = (g.box.minX + g.box.maxX) / 2, cy = (g.box.minY + g.box.maxY) / 2;
    const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
    for (const s of doc.views) {
      if (s.kind !== 'section' || !s.section || s.section.parent !== v.id) continue;
      const sec = s.section;
      const n = AX[sec.axis] as unknown as [number, number, number];
      const d = viewBase('section', sec).d;
      const dir = { x: dot3(d, ax.r), y: -dot3(d, ax.u) };
      const dl = Math.hypot(dir.x, dir.y) || 1;
      dir.x /= dl; dir.y /= dl;
      const over = 6;
      const nr = dot3(n, ax.r), nu = dot3(n, ax.u);
      if (Math.abs(nr) > 0.5) {
        const x = (nr * sec.pos - cx) / doc.scale;
        out.push({ id: s.id, a: { x, y: -g.size.h / 2 - over }, b: { x, y: g.size.h / 2 + over }, dir, letter: sec.letter });
      } else if (Math.abs(nu) > 0.5) {
        const y = -(nu * sec.pos - cy) / doc.scale;
        out.push({ id: s.id, a: { x: -g.size.w / 2 - over, y }, b: { x: g.size.w / 2 + over, y }, dir, letter: sec.letter });
      }
    }
    return out;
  }

  function sheet() {
    const f = fmt();
    const cs = centers();
    const views: SheetViewDraw[] = [];
    for (const v of doc.views) {
      const g = geometry(v);
      if (!g) continue;
      const marks = v.labels === 'none' ? [] : g.anchors.flatMap((a) => {
        const m = o.marks.get(a.uid);
        const text = m ? (v.labels === 'tag' ? m.tag : m.pos) : '';
        return text ? [{ x: a.x, y: a.y, text, kind: v.labels as 'tag' | 'pos' }] : [];
      });
      views.push({ id: v.id, title: titleOf(v), center: cs.get(v.id)!, size: g.size, ...pathsOf(v, g),
        cutW: Math.max(0.5, v.line.w * 2), cuts: cutsIn(v, g),
        line: v.line, hiddenW: v.hiddenW, marks, legend: legendOf(v, g) });
    }
    const b = bomInfo();
    return buildSheet({ format: f, scale: doc.scale, views, texts: doc.texts, title: titleValues(o.autoTitle, doc.title), appVersion: __APP_VERSION__,
      ...(b ? { bom: { table: b.table, at: { x: b.rect.x, y: b.rect.y } } } : {}) });
  }

  // ---------- Zeichnen ----------
  function drawSheet() {
    const s = sheet();
    canvas.querySelector('svg')?.remove();
    canvas.insertAdjacentHTML('afterbegin', s.svg);
    svg = canvas.querySelector('svg')!;
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.classList.add('drw-svg');
    markSel();
    applyCam();
  }
  function markSel() {
    svg?.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
    if (sel) svg?.querySelector(`[data-${sel.type}="${CSS.escape(sel.id)}"]`)?.classList.add('sel');
  }
  function fitCam() {
    const f = fmt();
    const r = canvas.getBoundingClientRect();
    const aspect = r.width / Math.max(1, r.height);
    cam = { x: f.w / 2, y: f.h / 2, w: Math.max(f.w, f.h * aspect) * 1.06 };
    applyCam();
  }
  function applyCam() {
    if (!svg) return;
    const r = canvas.getBoundingClientRect();
    const h = cam.w * (r.height / Math.max(1, r.width));
    svg.setAttribute('viewBox', `${cam.x - cam.w / 2} ${cam.y - h / 2} ${cam.w} ${h}`);
  }

  const dis = () => (o.readOnly ? ' disabled' : '');
  const seg = <T extends string | number>(attr: string, list: { v: T; label: string; title?: string }[], cur: T) =>
    `<div class="drw-seg" role="group">${list.map((x) => `<button type="button" ${attr}="${x.v}" aria-pressed="${x.v === cur}"${x.title ? ` title="${esc(x.title)}"` : ''}${dis()}>${esc(x.label)}</button>`).join('')}</div>`;
  const mmTxt = (v: number) => Math.round(v).toLocaleString('de-DE');

  function viewPanel(v: SheetView): string {
    const g = geometry(v);
    const p = proj.get(viewKey(v));
    const cs = centers();
    const out = g ? !insideFrame(fmt(), rectAt(cs.get(v.id)!, g.size)) : false;
    return `
      <div class="drw-sub">
        <div class="drw-sub-head"><b>${esc(titleOf(v))}</b><span class="spacer"></span>
          <button type="button" class="link small" data-drw="view-remove"${dis()}>Entfernen</button></div>
        <p class="small ${out ? 'drw-warn' : 'muted'}">${g ? `${mmTxt(g.size.w)} × ${mmTxt(g.size.h)} mm${out ? ' – ragt über den Rahmen' : ''}`
          : p === undefined ? 'wird berechnet …' : 'Keine Kanten gefunden.'}</p>
        ${v.kind === 'section' ? sectionPanel(v) : `<div class="drw-row"><span>Schnitt anlegen</span><div class="drw-seg">
          <button type="button" data-drw-cut="v" title="Senkrechte Schnittlinie in dieser Ansicht"${dis()}>│ senkrecht</button>
          <button type="button" data-drw-cut="h" title="Waagrechte Schnittlinie in dieser Ansicht"${dis()}>─ waagrecht</button></div></div>`}
        ${v.kind === 'top' ? `<div class="drw-row"><span>Förderrichtung</span>${seg<number>('data-drw-rot', [{ v: 90, label: '→ rechts' }, { v: 0, label: '↑ oben' }], rotOf(v))}</div>` : ''}
        <div class="drw-row"><span>Beschriftung je Maschine</span>${seg('data-drw-labels', LABEL_MODES.map((x) => ({ v: x.mode, label: x.label })), v.labels)}</div>
        <div class="drw-row"><span>Sichtbare Kanten</span>
          ${seg('data-drw-dash', LINE_DASHES.map((x) => ({ v: x.dash, label: x.label })), v.line.dash)}
          <label class="drw-inline">Stärke <select data-drw-linew${dis()}>${LINE_WIDTHS.map((w) => `<option value="${w}"${w === v.line.w ? ' selected' : ''}>${w.toLocaleString('de-DE')} mm</option>`).join('')}</select></label></div>
        <div class="drw-row"><span>Verdeckte Kanten</span>
          <label class="drw-inline"><input type="checkbox" data-drw-hidden${v.hidden ? ' checked' : ''}${dis()} /> gestrichelt zeigen</label>
          ${v.hidden ? `<label class="drw-inline">Stärke <select data-drw-hiddenw${dis()}>${LINE_WIDTHS.map((w) => `<option value="${w}"${w === v.hiddenW ? ' selected' : ''}>${w.toLocaleString('de-DE')} mm</option>`).join('')}</select></label>` : ''}</div>
        ${colorPanel(v)}
        <div class="drw-actions"><button type="button" class="btn small" data-drw="view-auto"${dis()} title="Ansicht wieder automatisch auf einen freien Platz setzen">Automatisch platzieren</button></div>
      </div>`;
  }

  /** 0.134: Lage, Blickrichtung und Buchstabe eines Schnitts */
  function sectionPanel(v: SheetView): string {
    const s = v.section!;
    const parent = doc.views.find((x) => x.id === s.parent);
    return `<p class="muted small">Schnittlinie in: ${esc(parent ? titleOf(parent) : '–')}. Zum Verschieben die Linie dort anfassen und ziehen.</p>
      <div class="drw-row"><span>Lage der Schnittebene (${s.axis.toUpperCase()} in mm)</span>
        <input type="number" step="10" data-drw-cutpos value="${Math.round(s.pos)}"${dis()} /></div>
      <div class="drw-actions">
        ${s.axis !== 'z' ? `<button type="button" class="btn small" data-drw="cut-flip"${dis()}>⇄ Blickrichtung umdrehen</button>` : ''}
        <label class="drw-inline">Buchstabe <input type="text" maxlength="2" data-drw-cutletter value="${esc(s.letter)}" style="width:4em"${dis()} /></label>
      </div>`;
  }

  /** 0.133 Einfärben: Modus, Legende und (je Position) die Farbe jeder Maschine */
  function colorPanel(v: SheetView): string {
    const mode = v.color ?? 'none';
    const hasAreas = [...o.marks.values()].some((m) => m.area);
    let body = '';
    if (mode === 'area') {
      body = hasAreas ? '<p class="muted small">Farben wie die Bereiche der Anlage (in der Positionsliste änderbar).</p>'
        : '<p class="small drw-warn">Diese Anlage hat noch keine Bereiche. Bereiche legst du in der Positionsliste an („＋ Neuer Bereich ab hier“).</p>';
    } else if (mode === 'pos') {
      const rows = [...o.marks.entries()].map(([uid, m]) => {
        const cur = doc.colors[uid];
        return `<div class="drw-pcol"><span class="drw-pcol-name"><b>${esc(m.pos)}</b> ${esc(m.tag)}</span>
          <div class="drw-swatches">${DRAW_COLORS.map(([c, n]) => `<button type="button" class="drw-sw${cur === c ? ' on' : ''}" style="--c:${c}" data-drw-pcol="${esc(uid)}" data-c="${c}" title="${esc(n)}" aria-label="${esc(n)}"${dis()}></button>`).join('')}
          <button type="button" class="drw-sw none${cur ? '' : ' on'}" data-drw-pcol="${esc(uid)}" data-c="" title="schwarz (nicht eingefärbt)" aria-label="schwarz"${dis()}></button></div></div>`;
      }).join('');
      body = `<p class="muted small">Farbe je Position (gilt für alle Ansichten mit „je Position“).</p>
        <div class="drw-actions">${hasAreas ? `<button type="button" class="btn small" data-drw="colors-area"${dis()} title="Jede Position bekommt die Farbe ihres Bereichs">Wie Bereiche</button>` : ''}
          <button type="button" class="btn small" data-drw="colors-reset"${dis()}>Alle schwarz</button></div>
        <div class="drw-pcols">${rows}</div>`;
    }
    return `<div class="drw-row"><span>Einfärben</span>${seg('data-drw-color', COLOR_MODES.map((x) => ({ v: x.mode, label: x.label })), mode)}</div>
      ${mode !== 'none' ? `<label class="drw-inline"><input type="checkbox" data-drw-legend${v.legend === false ? '' : ' checked'}${dis()} /> Legende unter der Ansicht</label>` : ''}
      ${body}`;
  }

  /** 0.135 Stückliste: an/aus, Spalten, zusammenfassen, Schrift, freie Spalte ausfüllen */
  function bomPanel(): string {
    const c = doc.bom;
    if (!o.bom.rows.length) return '<p class="muted small">Die Anlage hat noch keine Positionen.</p>';
    if (!c) return `<p class="muted small">Tabelle mit allen Positionen der Anlage – Spalten frei wählbar, dazu eine Spalte zum selbst Ausfüllen.</p>
      <div class="drw-actions"><button type="button" class="btn small" data-drw="bom-add"${dis()}>＋ Stückliste aufs Blatt</button></div>`;
    const b = bomInfo();
    const tb = titleRect(fmt());
    const onTitle = !!b && b.rect.x < tb.x + tb.w - 0.5 && tb.x < b.rect.x + b.rect.w - 0.5 && b.rect.y < tb.y + tb.h - 0.5 && tb.y < b.rect.y + b.rect.h - 0.5;
    const out = b ? !insideFrame(fmt(), b.outer) || onTitle : false;
    const cols = bomColumns(o.bom.fields);
    const lines = bomLines(o.bom.rows, c);
    const notes = c.on && c.cols.includes('note');
    return `
      <label class="drw-inline"><input type="checkbox" data-drw-bom-on${c.on ? ' checked' : ''}${dis()} /> auf dem Blatt zeigen</label>
      ${c.on ? `
      ${b ? `<p class="small ${out ? 'drw-warn' : 'muted'}">${lines.length} Zeilen · ${mmTxt(b.table.w)} × ${mmTxt(b.table.h)} mm${onTitle ? ' – liegt auf dem Schriftkopf.' : out ? ' – ragt über den Rahmen. Größeres Blatt, kleinere Schrift oder „gleiche zusammenfassen“ hilft.' : ''}</p>`
        : '<p class="small drw-warn">Mindestens eine Spalte wählen.</p>'}
      <div class="drw-row"><span>Spalten</span><div class="drw-checks">${cols.map((x) => `<label class="drw-inline"${x.hint ? ` title="${esc(x.hint)}"` : ''}><input type="checkbox" data-drw-bom-col="${esc(x.key)}"${c.cols.includes(x.key) ? ' checked' : ''}${dis()} /> ${esc(x.key === 'note' ? `${c.noteTitle || 'Info'} (frei)` : x.label)}</label>`).join('')}</div></div>
      <label class="drw-inline" title="Gleiche Maschinen (gleiche Maße und gleiches Zubehör) in eine Zeile mit Menge"><input type="checkbox" data-drw-bom-merge${c.merge ? ' checked' : ''}${dis()} /> gleiche Maschinen zusammenfassen</label>
      <div class="drw-row"><span>Schrifthöhe</span>${seg<number>('data-drw-bom-size', BOM_SIZES.map((x) => ({ v: x, label: `${x.toLocaleString('de-DE')} mm` })), c.size)}</div>
      <div class="drw-actions"><button type="button" class="btn small" data-drw="bom-auto"${dis()} title="Wieder rechts über den Schriftkopf setzen">Automatisch platzieren</button></div>
      ${notes ? `<label class="drw-field"><span>Überschrift der freien Spalte</span><input type="text" data-drw-bom-notetitle value="${esc(c.noteTitle)}" placeholder="Info"${dis()} /></label>
        <p class="muted small">Freie Spalte ausfüllen:</p>
        <div class="drw-notes">${lines.map((l) => `<label class="drw-note"><span><b>${esc(l.cells.pos)}</b> ${esc(l.cells.tag || l.cells.name)}</span>
          <input type="text" data-drw-bom-note="${esc(l.key)}" value="${esc(c.notes[l.key] ?? '')}"${dis()} /></label>`).join('')}</div>` : ''}
      <p class="muted small">Verschieben: Stückliste auf dem Blatt anfassen und ziehen.</p>` : ''}`;
  }

  function textPanel(t: FreeText): string {
    return `
      <div class="drw-sub">
        <div class="drw-sub-head"><b>Text</b><span class="spacer"></span>
          <button type="button" class="link small" data-drw="text-remove"${dis()}>Entfernen</button></div>
        <textarea rows="3" data-drw-text-value${dis()}>${esc(t.text)}</textarea>
        <div class="drw-row"><span>Schrifthöhe</span>${seg<number>('data-drw-text-size', TEXT_SIZES.map((s) => ({ v: s, label: `${s.toLocaleString('de-DE')}` })), t.size)}</div>
        <label class="drw-inline"><input type="checkbox" data-drw-text-bold${t.bold ? ' checked' : ''}${dis()} /> fett</label>
        <p class="muted small">Verschieben: Text auf dem Blatt anfassen und ziehen.</p>
      </div>`;
  }

  function drawSide() {
    const f = fmt();
    const box = topBox();
    const used = new Set(doc.views.map((v) => v.kind));
    const sv = sel?.type === 'view' ? doc.views.find((v) => v.id === sel!.id) : undefined;
    const st = sel?.type === 'text' ? doc.texts.find((t) => t.id === sel!.id) : undefined;
    side.innerHTML = `
      <section>
        <h3>Blatt</h3>
        <label class="drw-row"><span>Format</span>
          <select data-drw-format${dis()}>${SHEET_FORMATS.map((x) => `<option value="${x.id}"${x.id === f.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
        <div class="drw-row"><span>Maßstab (gilt für alle Ansichten)</span>
          <div class="drw-seg" role="group" aria-label="Maßstab">${SCALES.map((s) => `<button type="button" data-drw-scale="${s}" aria-pressed="${s === doc.scale}"${dis()}>${scaleText(s)}</button>`).join('')}</div></div>
        <div class="drw-actions">
          <button type="button" class="btn small" data-drw="best"${dis()}${box ? '' : ' disabled'} title="Größten Maßstab wählen, bei dem die Draufsicht auf dieses Blatt passt">Maßstab passend</button>
          <button type="button" class="btn small" data-drw="suggest"${dis()}${box ? '' : ' disabled'} title="Kleinstes Blatt, auf das die Anlage mindestens 1:100 passt">Blatt + Maßstab vorschlagen</button>
        </div>
      </section>
      <section>
        <h3>Ansichten</h3>
        <div class="drw-list">${doc.views.map((v) => `<button type="button" class="drw-item${sv?.id === v.id ? ' on' : ''}" data-drw-pick-view="${esc(v.id)}">${esc(titleOf(v))}</button>`).join('')
          || '<p class="muted small">Noch keine Ansicht auf dem Blatt.</p>'}</div>
        ${VIEW_KINDS.some((k) => !used.has(k.kind)) ? `<div class="drw-add">${VIEW_KINDS.filter((k) => !used.has(k.kind)).map((k) =>
          `<button type="button" class="btn small" data-drw-add-view="${k.kind}" title="${esc(k.hint)}"${dis()}>＋ ${esc(k.label)}</button>`).join('')}</div>` : ''}
        ${sv ? viewPanel(sv) : doc.views.length ? '<p class="muted small">Ansicht antippen (hier oder auf dem Blatt), um sie einzustellen. Ziehen verschiebt sie.</p>' : ''}
        <div class="drw-actions"><button type="button" class="btn small" data-drw="recalc" title="Linien neu aus dem 3D-Modell berechnen">↻ Neu berechnen</button></div>
      </section>
      <section>
        <h3>Texte</h3>
        <div class="drw-list">${doc.texts.map((t) => `<button type="button" class="drw-item${st?.id === t.id ? ' on' : ''}" data-drw-pick-text="${esc(t.id)}">${esc(t.text.split('\n')[0] || '(leer)')}</button>`).join('')}</div>
        <div class="drw-actions"><button type="button" class="btn small" data-drw="add-text"${dis()}>＋ Text</button></div>
        ${st ? textPanel(st) : ''}
      </section>
      <section>
        <h3>Stückliste</h3>
        ${bomPanel()}
      </section>
      <section>
        <h3>Schriftkopf</h3>
        <p class="muted small">Leer lassen = automatisch aus den Verkaufs-Infos (grau angezeigt).</p>
        ${TITLE_FIELDS.map((x) => `<label class="drw-field"><span>${esc(x.label)}</span>
          <input type="text" data-drw-title="${x.key}" value="${esc(doc.title[x.key] ?? '')}" placeholder="${esc(o.autoTitle[x.key] ?? '')}"${dis()} /></label>`).join('')}
      </section>`;
  }

  // ---------- Speichern ----------
  let saveTimer = 0;
  let dirty = false;
  function changed(redrawSide = true) {
    drawSheet();
    if (redrawSide) drawSide();
    if (o.readOnly) return;
    dirty = true;
    status.textContent = 'Änderungen …';
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 600);
  }
  async function save() {
    if (!dirty || o.readOnly) return;
    dirty = false;
    try { await saveDrawing(doc); if (!closed) status.textContent = 'Gespeichert'; }
    catch (e) { status.textContent = 'Nicht gespeichert'; toast(`Zeichnung nicht gespeichert: ${(e as Error).message}`, 'err'); }
  }

  const curView = () => (sel?.type === 'view' ? doc.views.find((v) => v.id === sel!.id) : undefined);
  const curText = () => (sel?.type === 'text' ? doc.texts.find((t) => t.id === sel!.id) : undefined);
  function select(s: Sel) { sel = s; markSel(); drawSide(); }

  /** Ansicht an ihren jetzigen (automatischen) Platz festschreiben, damit andere sie nicht verschieben */
  function pinCenters() {
    const cs = centers();
    for (const v of doc.views) if (v.x === null || v.y === null) { const c = cs.get(v.id)!; v.x = c.x; v.y = c.y; }
  }

  // ---------- Bedienung ----------
  side.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const v = curView();
    if (t.matches('[data-drw-format]')) { doc.format = t.value; changed(); fitCam(); }
    else if (v && t.matches('[data-drw-linew]')) { v.line = { ...v.line, w: Number(t.value) }; changed(); }
    else if (v && t.matches('[data-drw-hiddenw]')) { v.hiddenW = Number(t.value); changed(); }
    else if (v && t.matches('[data-drw-hidden]')) { v.hidden = t.checked; changed(); }
    else if (v && t.matches('[data-drw-legend]')) { v.legend = t.checked; changed(false); }
    else if (v?.section && t.matches('[data-drw-cutpos]')) { const n = Number(t.value); if (Number.isFinite(n)) { v.section.pos = n; void recomputeSection(v); } }
    else if (v?.section && t.matches('[data-drw-cutletter]')) { v.section.letter = t.value.trim().toUpperCase() || v.section.letter; changed(); }
    else if (t.matches('[data-drw-bom-on]') && doc.bom) { doc.bom.on = t.checked; if (!t.checked && sel?.type === 'bom') sel = null; changed(); }
    else if (t.matches('[data-drw-bom-col]') && doc.bom) {
      const k = t.dataset.drwBomCol!;
      doc.bom.cols = t.checked ? [...doc.bom.cols.filter((x) => x !== k), k] : doc.bom.cols.filter((x) => x !== k);
      keepScroll(() => changed());
    }
    else if (t.matches('[data-drw-bom-merge]') && doc.bom) { doc.bom.merge = t.checked; keepScroll(() => changed()); }
    else if (t.matches('[data-drw-text-bold]')) { const ft = curText(); if (ft) { ft.bold = t.checked; changed(false); } }
  });
  let inputTimer = 0;
  side.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-drw-title]')) {
      const k = t.dataset.drwTitle!;
      if (t.value.trim()) doc.title[k] = t.value; else delete doc.title[k];
    } else if (t.matches('[data-drw-bom-note]') && doc.bom) {
      const k = t.dataset.drwBomNote!;
      if (t.value.trim()) doc.bom.notes[k] = t.value; else delete doc.bom.notes[k];
    } else if (t.matches('[data-drw-bom-notetitle]') && doc.bom) {
      doc.bom.noteTitle = t.value;
    } else if (t.matches('[data-drw-text-value]')) {
      const ft = curText();
      if (!ft) return;
      ft.text = t.value;
      const item = side.querySelector(`[data-drw-pick-text="${CSS.escape(ft.id)}"]`);
      if (item) item.textContent = ft.text.split('\n')[0] || '(leer)';
    } else return;
    clearTimeout(inputTimer);
    inputTimer = window.setTimeout(() => changed(false), 150);
  });
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    const v = curView();
    if (d.drwScale) { doc.scale = Number(d.drwScale); geoCache.clear(); changed(); return; }
    if (d.drwRot && v) { v.rot = d.drwRot === '90' ? 90 : 0; v.x = v.y = null; changed(); return; }
    if (d.drwLabels && v) { v.labels = d.drwLabels as SheetView['labels']; changed(); return; }
    if (d.drwCut && v) { void addSection(v, d.drwCut === 'v'); return; }
    if (d.drwColor && v) { v.color = d.drwColor as SheetView['color']; changed(); return; }
    if (d.drwPcol) {
      if (d.c) doc.colors[d.drwPcol] = d.c; else delete doc.colors[d.drwPcol];
      const keep = side.querySelector('.drw-pcols')?.scrollTop ?? 0;
      const sideScroll = side.scrollTop;
      changed();
      side.scrollTop = sideScroll;
      const pc = side.querySelector('.drw-pcols'); if (pc) pc.scrollTop = keep;
      return;
    }
    if (d.drwDash && v) { v.line = { ...v.line, dash: d.drwDash as SheetView['line']['dash'] }; changed(); return; }
    if (d.drwBomSize && doc.bom) { doc.bom.size = Number(d.drwBomSize); keepScroll(() => changed()); return; }
    if (d.drwTextSize) { const ft = curText(); if (ft) { ft.size = Number(d.drwTextSize); changed(); } return; }
    if (d.drwPickView) { select({ type: 'view', id: d.drwPickView }); return; }
    if (d.drwPickText) { select({ type: 'text', id: d.drwPickText }); return; }
    if (d.drwAddView) { void addView(d.drwAddView as ViewKind); return; }
    const box = topBox();
    switch (d.drw) {
      case 'close': close(); break;
      case 'fit': fitCam(); break;
      case 'pdf': void pdf(b); break;
      case 'best': if (box) { doc.scale = bestScale(fmt(), box); changed(); } break;
      case 'suggest': if (box) { Object.assign(doc, suggestSheet(box)); doc.views.forEach((x) => { x.x = x.y = null; }); changed(); fitCam(); } break;
      case 'view-auto': if (v) { v.x = v.y = null; pinOthers(v.id); changed(); } break;
      case 'view-remove': if (v) { doc.views = doc.views.filter((x) => x !== v && x.section?.parent !== v.id); sel = null; changed(); } break;
      case 'cut-flip': if (v?.section) { v.section.dir = v.section.dir === 1 ? -1 : 1; void recomputeSection(v); } break;
      case 'recalc': proj.clear(); geoCache.clear(); void computeAll(); break;
      case 'add-text': addText(); break;
      case 'bom-add': pinCenters(); doc.bom = newBomCfg(); sel = { type: 'bom', id: '1' }; keepScroll(() => changed()); break;
      case 'bom-auto': if (doc.bom) { pinCenters(); doc.bom.x = doc.bom.y = null; changed(); } break;
      case 'colors-reset': doc.colors = {}; changed(); break;
      case 'colors-area': {
        const next: Record<string, string> = {};
        for (const [uid, m] of o.marks) if (m.area) next[uid] = m.area.color;
        doc.colors = next; changed(); break;
      }
      case 'text-remove': { const ft = curText(); if (ft) { doc.texts = doc.texts.filter((x) => x !== ft); sel = null; changed(); } break; }
    }
  });

  /** Seitenleiste neu zeichnen, ohne dass sie nach oben springt */
  function keepScroll(fn: () => void) {
    const top = side.scrollTop;
    fn();
    side.scrollTop = top;
  }

  /** alle anderen Ansichten bleiben, wo sie gerade sind */
  function pinOthers(id: string) {
    const cs = centers();
    for (const x of doc.views) if (x.id !== id && (x.x === null || x.y === null)) { const c = cs.get(x.id)!; x.x = c.x; x.y = c.y; }
  }

  /** 0.134: Schnitt in Ansicht `parent` anlegen – senkrechte oder waagrechte Linie durch die Mitte */
  async function addSection(parent: SheetView, vertical: boolean) {
    const g = geometry(parent);
    if (!g) return;
    const ax = sheetAxes(viewBase(parent.kind, parent.section), rotOf(parent));
    const n = vertical ? ax.r : ax.u;
    const { axis, sign } = axisOf(n);
    const mid = vertical ? (g.box.minX + g.box.maxX) / 2 : (g.box.minY + g.box.maxY) / 2;
    const letters = doc.views.flatMap((x) => (x.section ? [x.section.letter] : []));
    const section: SectionDef = { axis, pos: Math.round(sign * mid / 10) * 10, dir: sign, letter: nextLetter(letters), parent: parent.id };
    pinCenters();
    const v = newView('section', newId('v', doc.views), fmt());
    v.section = section;
    v.line = { ...parent.line }; v.hiddenW = parent.hiddenW; v.color = parent.color; v.labels = parent.labels;
    doc.views.push(v);
    sel = { type: 'view', id: v.id };
    await computeViews([v]);
    if (closed) return;
    v.x = v.y = null;
    const c = centers().get(v.id)!;
    v.x = c.x; v.y = c.y;
    changed();
  }

  let secTimer = 0;
  /** Schnitt nach Änderung von Lage/Richtung neu berechnen (kurz verzögert, falls mehrfach getippt) */
  async function recomputeSection(v: SheetView) {
    changed();
    clearTimeout(secTimer);
    secTimer = window.setTimeout(async () => {
      if (!proj.has(viewKey(v))) await computeViews([v]);
      if (!closed) changed();
    }, 250);
  }

  async function addView(kind: ViewKind) {
    pinCenters();
    const v = newView(kind, newId('v', doc.views), fmt());
    // gleiche Linien wie die erste Ansicht
    if (doc.views[0]) { v.line = { ...doc.views[0].line }; v.hiddenW = doc.views[0].hiddenW; }
    doc.views.push(v);
    sel = { type: 'view', id: v.id };
    if (!proj.has(viewKey(v))) await computeViews([v]);
    if (closed) return;
    // jetzt mit echter Größe einen freien Platz suchen
    v.x = v.y = null;
    const c = centers().get(v.id)!;
    v.x = c.x; v.y = c.y;
    changed();
  }

  function addText() {
    if (o.readOnly) return;
    const r = canvas.getBoundingClientRect();
    const h = cam.w * (r.height / Math.max(1, r.width));
    const f = fmt();
    const t: FreeText = { id: newId('t', doc.texts), x: Math.round(Math.min(f.w - 60, Math.max(25, cam.x - 20))), y: Math.round(Math.min(f.h - 20, Math.max(20, cam.y - h / 4))), text: 'Text', size: 5 };
    doc.texts.push(t);
    sel = { type: 'text', id: t.id };
    changed();
    const ta = side.querySelector<HTMLTextAreaElement>('[data-drw-text-value]');
    ta?.focus(); ta?.select();
  }

  async function pdf(b: HTMLButtonElement) {
    b.disabled = true;
    toast('PDF wird erstellt …');
    try {
      const { downloadDrawingPdf } = await import('./drawing-pdf');
      const t = titleValues(o.autoTitle, doc.title);
      const name = `Zeichnung ${[t.layout, o.plantName].filter(Boolean).join(' ')} ${doc.format} ${scaleText(doc.scale).replace(':', '-')}`
        .replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
      await downloadDrawingPdf(fmt(), sheet(), `${name}.pdf`);
      toast('Zeichnung heruntergeladen.', 'ok');
    } catch (e) {
      toast(`PDF fehlgeschlagen: ${(e as Error).message}`, 'err');
    } finally { b.disabled = false; }
  }

  // Ziehen (Ansicht/Text verschieben oder Blatt schieben), Mausrad/zwei Finger zoomen
  const toSheet = (cx: number, cy: number) => {
    const m = svg?.getScreenCTM();
    if (!m || !svg) return { x: 0, y: 0 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const pts = new Map<number, { x: number; y: number }>();
  type Drag =
    | { kind: 'move'; what: 'view' | 'text' | 'bom'; id: string; start: { x: number; y: number }; from: { x: number; y: number }; moved: boolean; el: Element }
    | { kind: 'pan'; last: { x: number; y: number }; moved: boolean }
    /** 0.134 Schnittlinie verschieben: k = Weltänderung von pos je Blatt-mm in Richtung (ux, uy) */
    | { kind: 'cut'; id: string; start: { x: number; y: number }; from: number; ux: number; uy: number; k: number; moved: boolean; el: Element };
  let drag: Drag | null = null;
  let pinch: { dist: number; w: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!svg || e.button > 0) return;
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), w: cam.w };
      drag = null;
      return;
    }
    const target = e.target as Element;
    const cEl = target.closest('[data-cut]');
    if (cEl && !o.readOnly) {
      const s = doc.views.find((x) => x.id === cEl.getAttribute('data-cut'));
      const par = s?.section ? doc.views.find((x) => x.id === s.section!.parent) : undefined;
      if (s?.section && par) {
        if (sel?.type !== 'view' || sel.id !== s.id) select({ type: 'view', id: s.id });
        const ax = sheetAxes(viewBase(par.kind, par.section), rotOf(par));
        const n = ({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const)[s.section.axis] as unknown as [number, number, number];
        const nr = dot3(n, ax.r), nu = dot3(n, ax.u);
        // senkrechte Linie: nach rechts ziehen = u wächst; waagrechte: nach unten ziehen = v sinkt
        const vertical = Math.abs(nr) > 0.5;
        drag = { kind: 'cut', id: s.id, start: toSheet(e.clientX, e.clientY), from: s.section.pos,
          ux: vertical ? 1 : 0, uy: vertical ? 0 : 1, k: vertical ? nr * doc.scale : -nu * doc.scale, moved: false, el: cEl };
        canvas.classList.add('moving');
        return;
      }
    }
    const tEl = target.closest('[data-text]');
    const vEl = target.closest('[data-view]');
    const bEl = target.closest('[data-bom]');
    if (tEl || vEl || bEl) {
      const what = tEl ? 'text' : bEl ? 'bom' : 'view';
      const hitEl = (tEl ?? bEl ?? vEl)!;
      const id = hitEl.getAttribute(`data-${what}`)!;
      if (sel?.type !== what || sel.id !== id) select({ type: what, id });
      if (o.readOnly) { drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: true }; return; }
      let from: { x: number; y: number };
      if (what === 'text') { const t = doc.texts.find((x) => x.id === id)!; from = { x: t.x, y: t.y }; }
      else if (what === 'bom') { const r = bomInfo()!.rect; from = { x: r.x + r.w, y: r.y + r.h }; }
      else from = { ...centers().get(id)! };
      drag = { kind: 'move', what, id, start: toSheet(e.clientX, e.clientY), from, moved: false, el: hitEl };
      canvas.classList.add('moving');
    } else drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 10) { cam.w = clampW(pinch.w * (pinch.dist / d)); applyCam(); }
      return;
    }
    if (!drag || !svg) return;
    if (drag.kind === 'pan') {
      const r = canvas.getBoundingClientRect();
      const k = cam.w / r.width;
      const dx = e.clientX - drag.last.x, dy = e.clientY - drag.last.y;
      if (Math.abs(dx) + Math.abs(dy) > 0) drag.moved = true;
      cam.x -= dx * k; cam.y -= dy * k;
      drag.last = { x: e.clientX, y: e.clientY };
      applyCam();
      return;
    }
    if (drag.kind === 'cut') {
      const p = toSheet(e.clientX, e.clientY);
      const dSheet = (p.x - drag.start.x) * drag.ux + (p.y - drag.start.y) * drag.uy;
      const s = doc.views.find((x) => x.id === (drag as { id: string }).id)?.section;
      if (!s) return;
      s.pos = Math.round((drag.from + dSheet * drag.k) / 10) * 10;
      const shown = (s.pos - drag.from) / drag.k;
      drag.moved = s.pos !== drag.from;
      // ganze Schnittmarke (Linie, Pfeile, Buchstaben) im Bild mitziehen: nur die Trefferlinie hat data-cut
      drag.el.setAttribute('transform', `translate(${shown * drag.ux} ${shown * drag.uy})`);
      status.textContent = `Schnitt ${s.letter}: ${s.axis.toUpperCase()} = ${Math.round(s.pos).toLocaleString('de-DE')} mm`;
      return;
    }
    const p = toSheet(e.clientX, e.clientY);
    const nx = Math.round(drag.from.x + p.x - drag.start.x), ny = Math.round(drag.from.y + p.y - drag.start.y);
    if (!drag.moved && nx === drag.from.x && ny === drag.from.y) return;
    const d = drag;
    if (!d.moved && d.what !== 'text') pinOthers(d.id);
    d.moved = true;
    if (d.what === 'view') {
      const v = doc.views.find((x) => x.id === d.id);
      if (v) { v.x = nx; v.y = ny; }
      drag.el.setAttribute('transform', `translate(${nx} ${ny})`);
    } else if (d.what === 'bom') {
      if (doc.bom) { doc.bom.x = nx; doc.bom.y = ny; }
      const r = bomInfo()?.rect;
      if (r) drag.el.setAttribute('transform', `translate(${r.x} ${r.y})`);
    } else {
      const t = doc.texts.find((x) => x.id === d.id);
      if (t) { t.x = nx; t.y = ny; }
      drag.el.setAttribute('transform', `translate(${nx - drag.from.x} ${ny - drag.from.y})`);
    }
  });
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (drag?.kind === 'move' && drag.moved) changed(drag.what !== 'text');
    if (drag?.kind === 'cut' && drag.moved) { const v = doc.views.find((x) => x.id === (drag as { id: string }).id); if (v) void recomputeSection(v); }
    if (drag?.kind === 'pan' && !drag.moved && sel) select(null);
    if (!pts.size) { drag = null; canvas.classList.remove('moving'); }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  const clampW = (w: number) => Math.min(Math.max(w, 20), Math.max(fmt().w, fmt().h) * 4);
  canvas.addEventListener('wheel', (e) => {
    if (!svg) return;
    e.preventDefault();
    const p = toSheet(e.clientX, e.clientY);
    const k = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    const w = clampW(cam.w * k);
    const f = w / cam.w;
    cam = { x: p.x + (cam.x - p.x) * f, y: p.y + (cam.y - p.y) * f, w };
    applyCam();
  }, { passive: false });
  const ro = new ResizeObserver(() => applyCam());
  ro.observe(canvas);
  const onKey = (e: KeyboardEvent) => {
    const inField = !!(e.target as HTMLElement).closest('input, select, textarea');
    if (e.key === 'Escape' && !inField) { e.stopPropagation(); if (sel) select(null); else close(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !inField && !o.readOnly && sel?.type === 'text') {
      e.preventDefault();
      doc.texts = doc.texts.filter((x) => x.id !== sel!.id); sel = null; changed();
    }
  };
  document.addEventListener('keydown', onKey, true);

  // ---------- Berechnen und Laden ----------
  async function computeViews(views: SheetView[]) {
    busy.hidden = false;
    const done = new Set<string>();
    for (const v of views) {
      const k = viewKey(v);
      if (closed) return;
      if (done.has(k)) continue;
      done.add(k);
      $('[data-drw-busy-text]').textContent = `${titleOf(v)} wird berechnet …`;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
      try { proj.set(k, await o.computeView(specOf(v))); } catch (e) {
        proj.set(k, null);
        toast(`${titleOf(v)} fehlgeschlagen: ${(e as Error).message}`, 'err');
      }
    }
    for (const key of [...geoCache.keys()]) if ([...done].some((k) => key.startsWith(`${k}|`))) geoCache.delete(key);
    if (!closed) busy.hidden = true;
  }
  async function computeAll() {
    await computeViews(doc.views);
    if (!closed) { drawSheet(); drawSide(); }
  }

  void (async () => {
    status.textContent = 'Lädt …';
    let stored: DrawingDoc | null = null;
    try { stored = await loadDrawing(o.projectId); } catch (e) { toast(`Zeichnung nicht geladen: ${(e as Error).message}`, 'err'); }
    if (closed) return;
    if (stored) doc = stored;
    status.textContent = stored ? 'Gespeicherter Stand' : 'Neue Zeichnung';
    drawSheet(); fitCam(); drawSide();
    await computeAll();
    if (closed) return;
    const top = proj.get('top');
    if (!stored && top) {
      // neue Zeichnung: Ausrichtung, Blatt und Maßstab passend vorschlagen
      const v = doc.views[0];
      v.rot = autoRot(top.box);
      Object.assign(doc, suggestSheet(rotateTop(new Float32Array(0), top.box, v.rot).box));
      const w = newView('top', 'x', fmt());
      v.line = w.line; v.hiddenW = w.hiddenW;
      // 0.135: neue Zeichnung bekommt gleich die Stückliste (rechts über dem Schriftkopf)
      if (o.bom.rows.length) { doc.bom = newBomCfg(); v.x = v.y = null; }
      geoCache.clear();
      if (!o.readOnly) changed(); else { drawSheet(); drawSide(); }
    }
    fitCam();
  })();

  function close() {
    if (closed) return;
    clearTimeout(saveTimer);
    void save();
    closed = true;
    ro.disconnect();
    document.removeEventListener('keydown', onKey, true);
    el.remove();
    o.onClose?.();
  }
  return close;
}
