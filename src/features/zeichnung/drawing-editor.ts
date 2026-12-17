import { errorText } from '@/core/errors';
import { helpButtonHtml } from '@/features/hilfe/help';
import { loadDrawing, saveDrawing } from '@/data/drawings-repo';
import {
  autoRot, autoViewCenter, bestScale, COLOR_MODES, buildSheet, freeSpot, insideFrame, LABEL_MODES, LINE_DASHES, LINE_WIDTHS, newDrawingDoc, newView,
  rectAt, bomRect, titleRect, rotateTop, europeanSide, alignedCoord, newPage, rotPoint, scaleText, SCALES, sheetFormat, SHEET_FORMATS, suggestSheet, TEXT_SIZES, TITLE_FIELDS, titleValues,
  VIEW_KINDS, viewLabel, viewBase, sectionFar, sheetAxes, axisOf, dot3, nextLetter, type SectionDef, type CutMark, viewPath, viewSize, type DrawingDoc, type FreeText, type ModelBox, type Rect, type SheetView,
  type SheetViewDraw, type TitleKey, type ViewKind, type ShapeDraw, normalizeDrawing, markBox, symLeaderSvg, type SheetMark, cropBox, filterSegs, symShown, PROC_SYM_COLOR, PROC_SYM_DEFAULT, type ProcSymCfg, type V3,
} from '@/domain/drawing-sheet';
import { procSymbolBox, procSymbolSvg, type ProcSymbol } from '@/domain/simulation/process-symbol';
import { autoKind, DIM_DECS, DIM_KINDS, DIM_PREFIXES, DIM_SIZES, DIM_SUFFIXES, DIM_UNITS, dimLabel, dimOffAt, dimShape, dimSheetLen, dimValueText, mergeDimFmt, type DimDraw, type DimFmt, type DimKind, type DimUnit, type P2, type SheetDim } from '@/domain/drawing-dims';
import { bomColumns, bomLines, bomTable, BOM_MIN_W, BOM_SIZES, newBomCfg, type BomField, type BomRow } from '@/domain/drawing-bom';
import type { ProjectedView, ViewSpec } from '@/render3d/view-projection';
import { findArcs2d, type Arc2 } from '@/domain/drawing-arcs';
import { TWIN_SHOWS, twinSetName, twinViewOverride, type TwinSet, type TwinShow } from '@/domain/twin';
type TwinItem = Parameters<typeof twinViewOverride>[0][number];
import { esc, toast } from '@/ui/dom';
import { bindColorPicks, colorPick } from '@/ui/color-picker';
import { ICONS } from './drawing-icons';
import { createShapeTool, DRAW_TOOLS, type ShapeToolKind } from './drawing-shape-tool';
import { shapesToSymbol } from './symbol-svg';
import { symbolBox, symbolInner, symbolLibrary, symHeight, type DrawSymbol, type PlacedSymbol } from '@/domain/draw-symbols';
import {
  geoBox, geoOf, geoPath, intersectPrims, mapGeo, nearestOn, primsOf, roundGeo, snapPoints, styleOf, SHAPE_LABELS, IDENT,
  type Mat, type Prim, type ShapeGeo, type SheetShape,
} from '@/domain/drawing-shapes';

export interface DrawingEditorOptions {
  projectId: string;
  plantName: string;
  /** Schriftkopf automatisch (aus den Verkaufs-Infos) */
  autoTitle: Partial<Record<TitleKey, string>>;
  /** Kurzzeichen, Positionsnummer und Bereich (0.133) je Maschine (uid), in Listen-Reihenfolge */
  /** 0.250: opts = Kurzzeichen der Optionen (GO/NGO) dieser Maschine, id = „uid#Option“ – stehen unter dem der Maschine */
  marks: Map<string, { tag: string; pos: string; area?: { id: string; title: string; color: string }; opts?: { id: string; tag: string }[] }>;
  /** 0.135 Stückliste: Positionen (Listen-Reihenfolge) und wählbare Infofelder */
  bom: { rows: BomRow[]; fields: BomField[] };
  /** Ansicht aus dem 3D-Modell berechnen */
  computeView: (spec: ViewSpec) => Promise<ProjectedView | null>;
  /** 0.220: feste Farbe je Linien-Besitzer, z. B. Hintergründe „bg:…“ (gilt in jeder Farbeinstellung) */
  fixedColors?: Map<string, string>;
  /** 0.221 Anzeigename je Linien-Besitzer, der keine Maschine ist (z. B. „bg:…“ → Hintergrund) */
  ownerNames?: Map<string, string>;
  /** 0.381 Art je Teil eines 3D-Imports (Kennung „imp:<id>:<Teil>“ → z. B. „Stützen“) – Untergruppen unter „Elemente“ */
  ownerKinds?: Map<string, string>;
  /** 0.338 (Basti): Spiegelungen der Linie (id → Name) – je Spiegelung eine eigene Gruppe unter „Elemente“ */
  mirrorNames?: Map<string, string>;
  /** 0.356 (Basti): Spiegel-Varianten (Namen, Stand im 3D) und welche Positionen dazugehören – je Ansicht umschaltbar */
  twins?: { sets: TwinSet[]; items: TwinItem[] };
  /** 0.233 Prozesssymbole: Querschnitt je Maschine der Hauptlinie (Reihenfolge = Durchlauf) und Mitte oben jeder Maschine (0.234) */
  procSyms?: ProcSymData;
  /** Lesemodus (Soft Lock): ansehen und PDF ja, ändern nein */
  readOnly: boolean;
  onClose?: () => void;
  /** 0.265 Symbol-Bibliothek (aus dem Katalog, ohne eingebaute) */
  symbols?: () => DrawSymbol[];
  /** 0.265 nur Admin: markierte Formen als Symbol in die Bibliothek legen */
  saveSymbol?: (s: DrawSymbol) => Promise<void>;
}

export interface ProcSymData {
  syms: Map<string, ProcSymbol>;
  tops: Map<string, { x: number; y: number; z: number }>;
  /** 0.235 Maschinen mit Bearbeitung außerhalb der Hauptlinie (bekommen kein Symbol) */
  outside?: string[];
  /** 0.370 (Basti) Rundlauf: laufende Nummer je Symbol in Reihenfolge des Fahrwegs (Schlüssel „uid#2“ = 2. Durchgang) */
  seq?: Map<string, number>;
}

/** 0.266 'psym' / 'mark': Prozesssymbol bzw. Kurzzeichen einer Maschine in einer Ansicht, id = „Ansicht|uid“ */
type Sel = { type: 'view' | 'text' | 'bom' | 'dim' | 'shape' | 'stamp' | 'psym' | 'mark'; id: string } | null;
/** 0.227 Punkt beim Bemaßen: Lage auf dem Blatt, Ansicht darunter, Art des Fangs */
interface DimPt { sheet: P2; view?: string; kind: 'Ende' | 'Mitte' | 'Linie' | 'frei' | 'Zentrum' | 'Schnitt' | 'Kreismitte' }
interface ViewGeo {
  box: ModelBox; size: { w: number; h: number }; anchors: { uid: string; x: number; y: number }[];
  /** gedrehte Linien (Welt-mm) mit Besitzer je Linie */
  segs: Float32Array; hidden: Float32Array; segOwner: Uint16Array; hiddenOwner: Uint16Array; uids: string[];
  /** 0.320 Kanten hinter gläsernen Elementen (immer gestrichelt) */
  thru: Float32Array; thruOwner: Uint16Array;
  cut: Float32Array; cutOwner: Uint16Array;
  /** fertige Pfade je Farbzuordnung */
  paths: Map<string, { paths: { d: string; color: string }[]; hiddenPaths: { d: string; color: string }[]; cutPaths: { d: string; color: string }[] }>;
}
const BLACK = '#000000';
/** 0.320 Gruppen unter „Elemente“ einer Ansicht */
type FixedGroup = 'mach' | 'fence' | 'walk' | 'sub' | 'hall' | 'cloud' | 'bg';
/** feste Gruppe oder 0.338 Spiegelung „mir:<id>“ oder 0.381 3D-Import „imp:<id>“ */
type VisGroup = FixedGroup | `mir:${string}` | `imp:${string}`;
type VisState = 'show' | 'glass' | 'off';
const VIS_GROUPS: Record<FixedGroup, string> = { mach: 'Maschinen', fence: 'Sicherheitszaun', walk: 'Laufwege', sub: 'Unterbau', hall: 'Halle', cloud: 'Punktwolken (Scan-Schnitt)', bg: 'Hintergründe (DWG/DXF)' };
const visGroupOf = (u: string): VisGroup => (u.startsWith('mir:') ? `mir:${u.slice(4, u.indexOf(':', 4))}` : u.startsWith('bg:') ? 'bg' : u.startsWith('fence:') ? 'fence' : u.startsWith('walk:') ? 'walk' : u.startsWith('sub:') ? 'sub' : u.startsWith('hall:') ? 'hall' : u.startsWith('imp:') ? `imp:${u.split(':')[1]}` : u.startsWith('cloud:') ? 'cloud' : 'mach');
/** flache Linien (Hintergründe, Scan-Schnitt) – verdecken nichts, kein „gläsern“, zählen nicht zu den Maschinen-Maßen */
const isFlat = (u: string) => u.startsWith('bg:') || u.startsWith('cloud:');
/** 0.320 aufgeklappte Gruppen (Maschinen standardmäßig zu) – je Browser gemerkt */
/**
 * 0.381 Zugehörigkeit zu einer Zeile unter „Elemente“: Gruppe (z. B. „imp:<id>“) oder Untergruppe „imp:<id>|<Typ>“
 * (Teile eines 3D-Imports nach Art, z. B. alle Stützen); `kinds` = Art je Kennung.
 */
const inVisGroup = (u: string, key: string, kinds?: Map<string, string>): boolean => {
  const i = key.indexOf('|');
  return i < 0 ? visGroupOf(u) === key : visGroupOf(u) === key.slice(0, i) && kinds?.get(u) === key.slice(i + 1);
};
const visOpen = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('drw-vis-open') ?? '[]') as string[]; } catch { return []; } })());
/** 0.263 Hilfetexte der Werkzeuge für Formen */
const SHP_TIPS: Record<ShapeToolKind, string> = {
  line: 'Linie zeichnen: Anfang und Ende anklicken (rastet an Linienenden, Mitten und Schnittpunkten ein), Länge eintippbar',
  poly: 'Polylinie: Punkte nacheinander anklicken, auf den ersten Punkt = geschlossen, Enter = fertig',
  rect: 'Rechteck: zwei Ecken anklicken oder Breite x Höhe eintippen',
  circle: 'Kreis: Mittelpunkt und Radius',
  arc: 'Bogen durch 3 Punkte: Anfang, Ende, Punkt auf dem Bogen',
  move: 'Markierte Formen verschieben: Basispunkt und Zielpunkt',
  copy: 'Markierte Formen kopieren: Basispunkt und Zielpunkt (mehrfach)',
  rotate: 'Markierte Formen drehen: Drehpunkt und Winkel',
  scale: 'Markierte Formen skalieren: Basispunkt und Faktor',
  mirror: 'Markierte Formen spiegeln: zwei Punkte der Spiegelachse',
  offset: 'Versatz: Form antippen, Abstand eintippen, Seite anklicken',
  trim: 'Trimmen: Stück zwischen zwei Schnittpunkten antippen – wird entfernt',
};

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
export type DrawingEditorApi = (() => void) & {
  focus: () => void;
  isOpen: () => boolean;
  /** 0.228: Kurzzeichen/Positionen/Stückliste haben sich in der Anlage geändert (Zeichnung bleibt offen, z. B. im eigenen Fenster) */
  update: (d: Pick<DrawingEditorOptions, 'marks' | 'bom' | 'procSyms' | 'mirrorNames' | 'twins'>) => void;
};

export function openDrawingEditor(o: DrawingEditorOptions): DrawingEditorApi {
  const el = document.createElement('div');
  el.className = 'drw';
  el.innerHTML = `
    <header class="drw-top">
      <button type="button" class="drw-back" data-drw="close" title="Zurück zur Anlage" aria-label="Zurück zur Anlage">${ICONS.back}</button>
      <div class="drw-title"><span class="drw-title-ic">${ICONS.sheet}</span><b>Zeichnung</b><span class="drw-title-sep">/</span><span class="drw-title-plant">${esc(o.plantName)}</span></div>
      <span class="spacer"></span>
      <span class="drw-status" data-drw-status></span>
      ${o.readOnly ? '<span class="drw-ro">Lesemodus</span>' : ''}
      <button type="button" class="drw-undock" data-drw="undock" title="Zeichnung in eigenem Fenster öffnen (z. B. auf den zweiten Bildschirm ziehen)" aria-label="In eigenem Fenster öffnen">${ICONS.undock}<span>Eigenes Fenster</span></button>
      <button type="button" class="drw-undock drw-dock" data-drw="dock" title="Zeichnung wieder ins Hauptfenster holen" aria-label="Andocken">${ICONS.dock}<span>Andocken</span></button>
      ${helpButtonHtml('drw-collapse drw-help')}
      <button type="button" class="drw-collapse" data-drw="ribbon-toggle" title="Menüleiste kleiner / größer" aria-label="Menüleiste kleiner oder größer">${ICONS.chevron}</button>
    </header>
    <nav class="drw-ribbon" data-drw-ribbon aria-label="Werkzeuge"></nav>
    <div class="drw-main">
      <div class="drw-canvas" data-drw-canvas>
        <div class="drw-hint" data-drw-hint hidden></div>
        <div class="drw-bomoff" data-drw-bomoff hidden></div>
        <div class="drw-busy" data-drw-busy><span data-drw-busy-text>Ansicht wird berechnet …</span></div>
      </div>
      <aside class="drw-side" data-drw-side></aside>
    </div>`;
  document.body.append(el);
  /** 0.226 Fenster, in dem die Zeichnung gerade liegt (Hauptfenster oder eigenes Fenster) */
  let host: Window = window;
  /** 0.294 offenes Druckfenster (Auswahl Blätter/Papier) */
  let printPop: HTMLDivElement | null = null;
  let popup: Window | null = null;
  const raf = (f: FrameRequestCallback) => host.requestAnimationFrame(f);
  const note = (t: string, k?: 'ok' | 'err') => toast(t, k, host.document);
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const canvas = $('[data-drw-canvas]');
  const side = $('[data-drw-side]');
  const ribbon = $('[data-drw-ribbon]');
  const busy = $('[data-drw-busy]');
  const status = $('[data-drw-status]');
  /** 0.139 Menüleiste klein (nur Icons) – je Browser gemerkt */
  const setCompact = (on: boolean) => {
    el.classList.toggle('compact', on);
    try { localStorage.setItem('drw-compact', on ? '1' : ''); } catch { /* egal */ }
    raf(applyCam);
  };
  try { if (localStorage.getItem('drw-compact')) el.classList.add('compact'); } catch { /* egal */ }

  let doc: DrawingDoc = newDrawingDoc(o.projectId);
  /** 0.136 aktuelles Blatt */
  let pageIdx = 0;
  const pg = () => doc.pages[Math.min(pageIdx, doc.pages.length - 1)];
  /** 0.136 Maßstab einer Ansicht: eigener oder der des Blatts */
  const scaleOf = (v: SheetView) => v.scale ?? pg().scale;
  const allViews = () => doc.pages.flatMap((p) => p.views);
  /** berechnete Ansichten je Schlüssel (Art bzw. Schnitt mit Lage und Richtung) */
  const proj = new Map<string, ProjectedView | null>();
  const kindKey = (v: SheetView) => (v.kind === 'section' && v.section ? `sec:${v.section.axis}:${v.section.pos}:${v.section.dir}${v.section.depth ? `:t${v.section.depth}` : ''}` : v.kind);
  /** 0.320: ausgeblendete (ohne Hintergründe – die verdecken nichts) und gläserne Elemente ändern die Verdeckung */
  /** 0.356 Spiegel-Varianten: was diese Ansicht anders zeigt als das 3D */
  const twinOv = (v: SheetView) => (o.twins && v.twins ? twinViewOverride(o.twins.items, o.twins.sets, v.twins) : { on: [], off: [] });
  const offModel = (v: SheetView) => [...new Set([...(v.off ?? []).filter((u) => !isFlat(u)), ...twinOv(v).off])].sort();
  const glassOf = (v: SheetView) => (v.glass ?? []).filter((u) => !(v.off ?? []).includes(u)).sort();
  const viewKey = (v: SheetView) => {
    const off = offModel(v), gl = glassOf(v), on = twinOv(v).on.sort();
    // Stand der Spiegel-Varianten im 3D gehört dazu (umschalten → Ansicht neu berechnen)
    const tw = (o.twins?.sets ?? []).map((t) => `${t.id}=${t.show}`).join(',');
    return `${kindKey(v)}${v.edges === 'outline' ? '~k' : ''}${off.length ? `~o:${off.join(',')}` : ''}${gl.length ? `~g:${gl.join(',')}` : ''}${on.length ? `~t:${on.join(',')}` : ''}${tw ? `~s:${tw}` : ''}`;
  };
  const specOf = (v: SheetView): ViewSpec => {
    const b = viewBase(v.kind, v.section);
    const off = offModel(v), gl = glassOf(v), on = twinOv(v).on;
    const extra = { ...(off.length ? { off } : {}), ...(gl.length ? { glass: gl } : {}), ...(on.length ? { on } : {}), ...(v.edges === 'outline' ? { outline: true } : {}) };
    const far = v.section ? sectionFar(v.section) : undefined;
    return v.kind === 'section' && 'clip' in b ? { d: b.d, u: b.u, clip: (b as { clip: number }).clip, ...(far !== undefined ? { far } : {}), ...extra } : { d: b.d, u: b.u, ...extra };
  };
  /** 0.320 zuletzt berechnete Ansicht je Art – wird gezeigt, bis die neue (nach Ausblenden/Gläsern) fertig ist */
  const lastByKind = new Map<string, ProjectedView | null>();
  const projOf = (v: SheetView) => (proj.has(viewKey(v)) ? proj.get(viewKey(v)) : lastByKind.get(kindKey(v)));
  const pids = new WeakMap<ProjectedView, number>();
  let pidN = 0;
  const pidOf = (p: ProjectedView) => { let n = pids.get(p); if (!n) { n = ++pidN; pids.set(p, n); } return n; };
  const topProj = () => { const v = pg().views.find((x) => x.kind === 'top'); return v ? projOf(v) : lastByKind.get('top'); };
  /** 0.262 eigener Name oder automatisch */
  const titleOf = (v: SheetView) => v.name?.trim() || viewLabel(v.kind, v.section);
  const geoCache = new Map<string, ViewGeo>();
  let sel: Sel = null;
  /** 0.137 Mehrfachauswahl (Rahmen, Shift/Strg + Klick); bei mehr als einem Element ist sel = null */
  let picked: NonNullable<Sel>[] = [];
  /** 0.138 Eigenschaften-Feld rechts: Schriftkopf (über die Leiste geöffnet) */
  let panel: 'title' | 'psym' | 'dimfmt' | 'lib' | null = null;
  const keyOf = (x: NonNullable<Sel>) => `${x.type}:${x.id}`;
  let svg: SVGSVGElement | null = null;
  /** sichtbarer Ausschnitt des Blatts (mm): Mitte und Breite */
  let cam = { x: 0, y: 0, w: 0 };
  let closed = false;

  const fmt = () => sheetFormat(pg().format);
  const newId = (p: string, list: { id: string }[]) => { let i = list.length + 1; while (list.some((x) => x.id === `${p}${i}`)) i++; return `${p}${i}`; };
  const rotOf = (v: SheetView): 0 | 90 => {
    if (v.kind !== 'top') return 0;
    const p = topProj();
    return v.rot ?? (p ? autoRot(p.box) : 0);
  };
  const topBox = (): ModelBox | null => {
    const v = pg().views.find((x) => x.kind === 'top');
    const p = topProj() ?? [...proj.values()].find(Boolean);
    if (!p) return null;
    return rotateTop(new Float32Array(0), p.box, v ? rotOf(v) : 0).box;
  };

  /** 0.221 ganze Ansicht gedreht (ohne Ausblenden/Ausschnitt): Grundlage für den Ausschnitt */
  const baseCache = new Map<string, { box: ModelBox; segs: Float32Array; hidden: Float32Array; thru: Float32Array; p: ProjectedView }>();
  function baseOf(v: SheetView) {
    const p = projOf(v);
    if (!p || (!p.segs.length && !p.hidden.length && !p.cut.length && !p.thru?.length)) return null;
    const rot = rotOf(v);
    const key = `${viewKey(v)}|${rot}`;
    let b = baseCache.get(key);
    if (!b || b.p !== p) {
      const r = rotateTop(p.segs, p.box, rot);
      b = { box: r.box, segs: r.segs, hidden: rotateTop(p.hidden, p.box, rot).segs, thru: p.thru ? rotateTop(p.thru, p.box, rot).segs : new Float32Array(0), p };
      baseCache.set(key, b);
    }
    return b;
  }
  function geometry(v: SheetView): ViewGeo | null {
    const b = baseOf(v);
    if (!b) return null;
    const p = b.p;
    const rot = rotOf(v);
    const crop = cropBox(b.box, v.crop);
    const off = new Set(v.off ?? []);
    const key = `${viewKey(v)}|${pidOf(b.p)}|${rot}|${scaleOf(v)}|${[...off].sort().join(',')}|${crop ? [crop.minX, crop.minY, crop.maxX, crop.maxY].map(Math.round).join(',') : ''}`;
    let g = geoCache.get(key);
    if (!g) {
      const box = crop ?? b.box;
      const vis = filterSegs(b.segs, p.segOwner, p.uids, off, crop);
      const hid = filterSegs(b.hidden, p.hiddenOwner, p.uids, off, crop);
      const thru = filterSegs(b.thru, p.thruOwner ?? new Uint16Array(0), p.uids, off, crop);
      const cut = filterSegs(p.cut, p.cutOwner, p.uids, off, crop);
      const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
      g = {
        box,
        segs: vis.segs, hidden: hid.segs, segOwner: vis.owners, hiddenOwner: hid.owners, uids: p.uids,
        thru: thru.segs, thruOwner: thru.owners,
        cut: cut.segs, cutOwner: cut.owners,
        paths: new Map(),
        size: viewSize(box, scaleOf(v)),
        anchors: p.anchors.flatMap((a) => {
          if (off.has(a.uid)) return [];
          const [u, w] = rotPoint(a.u, a.v, rot);
          if (crop && (u < crop.minX || u > crop.maxX || w < crop.minY || w > crop.maxY)) return [];
          return [{ uid: a.uid, x: (u - cx) / scaleOf(v), y: -(w - cy) / scaleOf(v) }];
        }),
      };
      if (geoCache.size > 60) geoCache.clear();
      geoCache.set(key, g);
    }
    return g;
  }

  /** 0.133: Farbe einer Maschine in dieser Ansicht */
  function colorFn(v: SheetView): (uid: string) => string {
    const mode = v.color ?? 'none';
    const fixed = o.fixedColors;
    const base = mode === 'area' ? (uid: string) => o.marks.get(uid)?.area?.color ?? BLACK
      : mode === 'pos' ? (uid: string) => doc.colors[uid] ?? BLACK : () => BLACK;
    const tint = v.tint;
    // 0.334: eigene Farbe aus „Elemente“ geht vor
    return (uid) => tint?.[uid] ?? fixed?.get(uid) ?? base(uid);
  }
  /** Pfade einer Ansicht in ihren Farben (zwischengespeichert je Farbzuordnung) */
  function pathsOf(v: SheetView, g: ViewGeo) {
    const cf = colorFn(v);
    const cols = g.uids.map(cf);
    const key = `${v.hidden ? 1 : 0}|${cols.join()}`;
    let r = g.paths.get(key);
    if (!r) {
      r = {
        paths: colorPaths(g.segs, g.segOwner, (i) => cols[i], g.box, scaleOf(v)),
        hiddenPaths: [
          ...(v.hidden ? colorPaths(g.hidden, g.hiddenOwner, (i) => cols[i], g.box, scaleOf(v), 0.3) : []),
          // 0.320 hinter Gläsernem: immer gestrichelt, auch ohne „verdeckte Kanten zeigen“
          ...(g.thru.length ? colorPaths(g.thru, g.thruOwner, (i) => cols[i], g.box, scaleOf(v), 0.3) : []),
        ],
        cutPaths: g.cut.length ? colorPaths(g.cut, g.cutOwner, (i) => cols[i], g.box, scaleOf(v)) : [],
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
    const c = pg().bom;
    if (!c?.on) return null;
    const table = bomTable(o.bom.rows, o.bom.fields, c);
    if (!table.cols.length) return null;
    const r = bomRect(fmt(), table, c);
    return { table, rect: r, outer: { x: r.x, y: r.y - table.size * 1.4 - 2.5, w: r.w, h: r.h + table.size * 1.4 + 2.5 } };
  }

  const axesOf = (v: SheetView) => sheetAxes(viewBase(v.kind, v.section), rotOf(v));
  const hits = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
  /** belegte Fläche einer Ansicht mit Platz für Beschriftung, Legende und Schnittpfeile */
  const occupied = (c: { x: number; y: number }, size: { w: number; h: number }): Rect => {
    const r = rectAt(c, size);
    return { x: r.x - 10, y: r.y - 8, w: r.w + 20, h: r.h + 24 };
  };

  /** 0.136: ausgerichtete Koordinate von v (folgt Ansicht a mit Mitte ac); null = Richtungen passen nicht (mehr) */
  function alignPos(v: SheetView, g: ViewGeo, a: SheetView, ag: ViewGeo, ac: { x: number; y: number }, axis: 'x' | 'y'): number | null {
    const A = axesOf(a), B = axesOf(v);
    const k = axis === 'x' ? dot3(A.r, B.r) : dot3(A.u, B.u);
    if (Math.abs(k) < 0.5) return null;
    const mid = (gg: ViewGeo) => (axis === 'x' ? (gg.box.minX + gg.box.maxX) / 2 : (gg.box.minY + gg.box.maxY) / 2);
    return alignedCoord(axis, axis === 'x' ? ac.x : ac.y, mid(ag), mid(g), Math.sign(k), scaleOf(v));
  }
  /** hängt a (über Ausrichtungen) von der Ansicht id ab? */
  function dependsOn(a: SheetView, id: string): boolean {
    const seen = new Set<string>();
    let cur: SheetView | undefined = a;
    while (cur?.align && !seen.has(cur.id)) {
      if (cur.align.to === id) return true;
      seen.add(cur.id);
      const next: string = cur.align.to;
      cur = pg().views.find((x) => x.id === next);
    }
    return false;
  }

  /** Mitte jeder Ansicht (automatische Lage, solange nicht verschoben; 0.136 ausgerichtete folgen ihrer Bezugsansicht) */
  function centers(): Map<string, { x: number; y: number }> {
    const out = new Map<string, { x: number; y: number }>();
    const b = bomInfo();
    const taken: Rect[] = [];
    const avoid: Rect[] = b ? [b.outer] : [];
    const f = fmt();
    const views = pg().views;
    const busy = new Set<string>();
    const place = (v: SheetView, i: number): { x: number; y: number } => {
      const done = out.get(v.id);
      if (done) return done;
      const g = geometry(v);
      const size = g?.size ?? { w: 40, h: 20 };
      let c = v.x !== null && v.y !== null ? { x: v.x, y: v.y } : null;
      if (!c) {
        // erste Ansicht in die Mitte – außer sie läge auf der Stückliste
        const mid = autoViewCenter(f, size);
        const hitsBom = avoid.some((t) => hits(rectAt(mid, size), t, 6));
        c = i === 0 && !hitsBom ? mid : freeSpot(f, size, taken, avoid);
      }
      const a = v.align ? views.find((x) => x.id === v.align!.to) : undefined;
      if (a && g && !busy.has(v.id)) {
        busy.add(v.id);
        const ac = place(a, views.indexOf(a));
        busy.delete(v.id);
        const ag = geometry(a);
        const p = ag ? alignPos(v, g, a, ag, ac, v.align!.axis) : null;
        if (p !== null) c = v.align!.axis === 'x' ? { x: p, y: c.y } : { x: c.x, y: p };
      }
      out.set(v.id, c);
      taken.push(occupied(c, size));
      return c;
    };
    views.forEach((v, i) => place(v, i));
    return out;
  }

  /**
   * 0.136 Europäische Projektion: passende Bezugsansicht suchen (bevorzugt `prefer`, sauber geklappt, weiter vorne),
   * v auf die richtige Seite daneben setzen und daran ausrichten. false = keine passende Ansicht.
   */
  function placeEuropean(v: SheetView, prefer?: string): boolean {
    const g = geometry(v);
    if (!g) return false;
    const views = pg().views;
    const B = axesOf(v), dB = viewBase(v.kind, v.section).d;
    let best: { a: SheetView; e: NonNullable<ReturnType<typeof europeanSide>>; score: number } | null = null;
    views.forEach((a, i) => {
      if (a === v || dependsOn(a, v.id) || !geometry(a)) return;
      const e = europeanSide(axesOf(a), B, dB);
      if (!e) return;
      const score = (a.id === prefer ? 0 : 10) + (e.proper ? 0 : 5) + i * 0.01;
      if (!best || score < best.score) best = { a, e, score };
    });
    if (!best) return false;
    const { a, e } = best as { a: SheetView; e: NonNullable<ReturnType<typeof europeanSide>> };
    const cs = centers();
    const ag = geometry(a)!, ac = cs.get(a.id)!;
    v.align = { to: a.id, axis: e.axis };
    const fixed = alignPos(v, g, a, ag, ac, e.axis) ?? (e.axis === 'x' ? ac.x : ac.y);
    const dir = { right: [1, 0], left: [-1, 0], below: [0, 1], above: [0, -1] }[e.side];
    const tb = titleRect(fmt());
    const b = bomInfo();
    const others = views.filter((x) => x !== v && geometry(x)).map((x) => occupied(cs.get(x.id)!, geometry(x)!.size));
    if (b) others.push(b.outer);
    others.push(tb);
    // Abstand: halbe Größen + Platz für die Beschriftung; ist es belegt, weiter nach außen
    let dist = e.axis === 'y' ? ag.size.w / 2 + g.size.w / 2 + 25 : ag.size.h / 2 + g.size.h / 2 + 28;
    const at = (d: number) => (e.axis === 'y' ? { x: ac.x + dir[0] * d, y: fixed } : { x: fixed, y: ac.y + dir[1] * d });
    let c = at(dist);
    for (let k = 0; k < 60; k++) {
      const r = rectAt(at(dist), g.size);
      if (!others.some((o) => hits(r, o, 4))) { c = at(dist); break; }
      dist += 10;
    }
    v.x = Math.round(c.x); v.y = Math.round(c.y);
    return true;
  }

  /** Ausrichtungen an Ansicht id lösen (die anderen bleiben, wo sie gerade sind) */
  function releaseAligned(id: string) {
    const cs = centers();
    for (const x of pg().views) if (x.align?.to === id) { const c = cs.get(x.id)!; x.x = c.x; x.y = c.y; delete x.align; }
  }

  /** 0.134: Schnittverläufe, die in Ansicht `v` liegen (Schnitte mit parent = v) */
  function cutsIn(v: SheetView, g: ViewGeo): CutMark[] {
    const out: CutMark[] = [];
    const ax = sheetAxes(viewBase(v.kind, v.section), rotOf(v));
    const cx = (g.box.minX + g.box.maxX) / 2, cy = (g.box.minY + g.box.maxY) / 2;
    const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const;
    for (const s of pg().views) {
      if (s.kind !== 'section' || !s.section || s.section.parent !== v.id) continue;
      const sec = s.section;
      const n = AX[sec.axis] as unknown as [number, number, number];
      const d = viewBase('section', sec).d;
      const dir = { x: dot3(d, ax.r), y: -dot3(d, ax.u) };
      const dl = Math.hypot(dir.x, dir.y) || 1;
      dir.x /= dl; dir.y /= dl;
      const over = 6;
      const nr = dot3(n, ax.r), nu = dot3(n, ax.u);
      // 0.419 Schnitttiefe: Lage der hinteren Grenze auf der Achse
      const limPos = sec.depth ? sec.pos + dot3(d, n) * sec.depth : null;
      if (Math.abs(nr) > 0.5) {
        const x = (nr * sec.pos - cx) / scaleOf(v);
        const lx = limPos !== null ? (nr * limPos - cx) / scaleOf(v) : null;
        out.push({ id: s.id, a: { x, y: -g.size.h / 2 - over }, b: { x, y: g.size.h / 2 + over }, dir, letter: sec.letter,
          ...(lx !== null ? { lim: { a: { x: lx, y: -g.size.h / 2 - over }, b: { x: lx, y: g.size.h / 2 + over } } } : {}) });
      } else if (Math.abs(nu) > 0.5) {
        const y = -(nu * sec.pos - cy) / scaleOf(v);
        const ly = limPos !== null ? -(nu * limPos - cy) / scaleOf(v) : null;
        out.push({ id: s.id, a: { x: -g.size.w / 2 - over, y }, b: { x: g.size.w / 2 + over, y }, dir, letter: sec.letter,
          ...(ly !== null ? { lim: { a: { x: -g.size.w / 2 - over, y: ly }, b: { x: g.size.w / 2 + over, y: ly } } } : {}) });
      }
    }
    return out;
  }

  // ---------- 0.227 Bemaßung ----------
  const dimList = () => pg().dims ?? [];
  const dimsOf = () => (pg().dims ??= []);
  /** Welt (Lage der Ansicht, y nach oben) ↔ Blatt (y nach unten) */
  function viewXf(v: SheetView, cs = centers()) {
    const g = geometry(v), c = cs.get(v.id);
    if (!g || !c) return null;
    const k = scaleOf(v), cx = (g.box.minX + g.box.maxX) / 2, cy = (g.box.minY + g.box.maxY) / 2;
    return {
      k, c, g, cx, cy,
      toSheet: (p: P2): P2 => ({ x: c.x + (p.x - cx) / k, y: c.y - (p.y - cy) / k }),
      toWorld: (p: P2): P2 => ({ x: cx + (p.x - c.x) * k, y: cy - (p.y - c.y) * k }),
    };
  }
  /** Maß auf dem Blatt (absolut) mit Maßzahl; null = Ansicht fehlt (noch nicht berechnet) */
  function dimAbs(d: SheetDim, cs = centers()): (DimDraw & { scale: number }) | null {
    const base = { id: d.id, kind: d.kind, off: d.off, ...(d.text ? { text: d.text } : {}), ...(d.size ? { size: d.size } : {}), fmt: mergeDimFmt(doc.dimFmt, d.fmt) };
    if (!d.view) return { ...base, a: d.a, b: d.b, value: dimSheetLen(d.kind, d.a, d.b) * pg().scale, scale: pg().scale };
    const v = pg().views.find((x) => x.id === d.view);
    const t = v && viewXf(v, cs);
    if (!t) return null;
    const a = t.toSheet(d.a), b = t.toSheet(d.b);
    return { ...base, a, b, value: dimSheetLen(d.kind, a, b) * t.k, scale: t.k };
  }
  const r1 = (p: P2): P2 => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });

  // ---------- 0.263 eigene Formen ----------
  const shapeList = () => pg().shapes ?? [];
  const shapesOf = () => (pg().shapes ??= []);
  /** Welt (Ansicht) → Blatt als Matrix; frei = Blatt selbst; null = Ansicht fehlt */
  function shapeMat(s: { view?: string }, cs = centers()): Mat | null {
    if (!s.view) return IDENT;
    const v = pg().views.find((x) => x.id === s.view);
    const t = v && viewXf(v, cs);
    if (!t) return null;
    return [1 / t.k, 0, 0, -1 / t.k, t.c.x - t.cx / t.k, t.c.y + t.cy / t.k];
  }
  const invMat = (m: Mat): Mat => {
    const d = m[0] * m[3] - m[1] * m[2];
    const a = m[3] / d, b = -m[1] / d, c = -m[2] / d, dd = m[0] / d;
    return [a, b, c, dd, -(a * m[4] + c * m[5]), -(b * m[4] + dd * m[5])];
  };
  /** Lage einer Form auf dem Blatt */
  function shapeSheet(s: SheetShape, cs = centers()): ShapeGeo | null {
    const m = shapeMat(s, cs);
    return m ? mapGeo(geoOf(s), m) : null;
  }
  /** Form mit neuer Lage (Blatt) speichern – an der Ansicht in Welt-mm */
  function shapeStore(s: SheetShape, g: ShapeGeo) {
    const m = shapeMat(s);
    if (!m) return;
    const w = roundGeo(mapGeo(g, invMat(m)));
    const st = styleOf(s);
    const list = shapesOf();
    const i = list.findIndex((x) => x.id === s.id);
    if (i >= 0) list[i] = { ...w, ...st } as SheetShape;
  }
  const shapeW = () => (fmt().w >= 841 ? 0.35 : 0.25);
  function shapeAdd(g: ShapeGeo, view: string | undefined, like?: string): string {
    const base = like ? shapeList().find((x) => x.id === like) : undefined;
    const v = view && pg().views.some((x) => x.id === view) ? view : undefined;
    const id = newId('s', shapeList());
    const st = base ? { ...styleOf(base), id, ...(v ? { view: v } : {}) } : { id, ...(v ? { view: v } : {}), w: shapeW() };
    if (!v) delete (st as { view?: string }).view;
    const s = { ...geoOf({ ...g, id } as SheetShape), ...st } as SheetShape;
    shapesOf().push(s);
    shapeStore(s, g);
    return id;
  }
  function shapeDraws(cs = centers()): ShapeDraw[] {
    const out: ShapeDraw[] = [];
    for (const s of shapeList()) {
      const g = shapeSheet(s, cs);
      if (g) out.push({ id: s.id, d: geoPath(g), w: s.w ?? shapeW(), ...(s.dash ? { dash: s.dash } : {}), ...(s.color ? { color: s.color } : {}) });
    }
    return out;
  }
  /** Linien der Ansichten (Blatt) in einem Bereich – zum Trimmen und Fangen */
  function viewSegsIn(b: { minX: number; minY: number; maxX: number; maxY: number }, cs = centers()): Prim[] {
    const out: Prim[] = [];
    for (const v of pg().views) {
      const t = viewXf(v, cs);
      if (!t) continue;
      const r = rectAt(t.c, t.g.size);
      if (r.x > b.maxX || r.x + r.w < b.minX || r.y > b.maxY || r.y + r.h < b.minY) continue;
      const sg = t.g.segs, k = t.k, ox = t.c.x - t.cx / k, oy = t.c.y + t.cy / k;
      for (let i = 0; i < sg.length; i += 4) {
        const ax = ox + sg[i] / k, ay = oy - sg[i + 1] / k, bx = ox + sg[i + 2] / k, by = oy - sg[i + 3] / k;
        if (Math.max(ax, bx) < b.minX || Math.min(ax, bx) > b.maxX || Math.max(ay, by) < b.minY || Math.min(ay, by) > b.maxY) continue;
        out.push({ t: 'seg', a: { x: ax, y: ay }, b: { x: bx, y: by } });
      }
    }
    return out;
  }
  const pickedShapes = () => picked.filter((x) => x.type === 'shape').map((x) => x.id);

  // ---------- 0.265 Symbole aus der Bibliothek ----------
  const stampList = () => pg().stamps ?? [];
  /** Mitte eines Symbols auf dem Blatt */
  function stampAt(st: PlacedSymbol, cs = centers()): P2 | null {
    const m = shapeMat(st, cs);
    return m ? { x: m[0] * st.x + m[2] * st.y + m[4], y: m[1] * st.x + m[3] * st.y + m[5] } : null;
  }
  function stampSet(st: PlacedSymbol, p: P2) {
    const m = shapeMat(st);
    if (!m) return;
    const i = invMat(m);
    st.x = Math.round((i[0] * p.x + i[2] * p.y + i[4]) * 100) / 100;
    st.y = Math.round((i[1] * p.x + i[3] * p.y + i[5]) * 100) / 100;
  }
  const library = () => symbolLibrary(o.symbols?.() ?? []);
  function placeStamp(sym: DrawSymbol, at: P2, view?: string): PlacedSymbol {
    const v = view && pg().views.some((x) => x.id === view) ? view : undefined;
    const st: PlacedSymbol = { id: newId('y', stampList()), sym: sym.id, name: sym.name, svg: sym.svg, vb: [...sym.vb], w: sym.w, x: 0, y: 0, ...(v ? { view: v } : {}) };
    (pg().stamps ??= []).push(st);
    stampSet(st, at);
    return st;
  }
  let libQuery = '';

  // ---------- 0.233/0.234 Prozesssymbole ----------
  /** 0.370 Rundlauf: „uid#2“ → Maschine uid, Durchgang 2 */
  const baseKey = (k: string) => k.replace(/#\d+$/, '');
  const passOfKey = (k: string) => Number(/#(\d+)$/.exec(k)?.[1] ?? 1);
  /** 0.370 (Basti): laufende Nummer im Kreis oben links am Symbol */
  function seqBadge(n: number, hb: { w: number; h: number }, size: number, color: string): string {
    const r = Math.max(1.6, size * 0.16), x = -hb.w / 2 + r * 0.4, y = -hb.h / 2 + r * 0.4;
    return `<g class="drw-psym-nr"><circle cx="${x}" cy="${y}" r="${r}" style="fill:#fff;stroke:${color};stroke-width:${Math.max(0.18, r * 0.12)}"/>`
      + `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${r * 1.25}" font-weight="700" font-family="Arial, sans-serif" style="fill:${color};stroke:none">${n}</text></g>`;
  }
  /** 0.234 Lage eines Prozesssymbols in der Welt (mm): Mitte oben auf der Maschine + Abstand */
  function symWorld(uid: string, c: ProcSymCfg): V3 | null {
    const t = o.procSyms?.tops.get(uid);
    return t ? [t.x + c.x, t.y + c.y, c.zAbs ? c.z : t.z + c.z] : null;
  }
  /** Abschnitte beim ersten Öffnen je Sitzung aufgeklappt */
  let psymSeen = false;
  /** 0.248 aufgeklappte „Lage nur für diese Maschine“ (bleibt beim Neuaufbau offen) und zuletzt angetippte Maschine */
  const psymOpen = new Set<string>();
  let psymFocus: string | null = null;
  const symAll = (): ProcSymCfg => doc.symAll ?? { ...PROC_SYM_DEFAULT };
  /** 0.235 wirksame Einstellung einer Maschine: eigene oder „Für alle“ */
  const symEff = (c: ProcSymCfg): ProcSymCfg => (c.own ? c : symAll());
  /** Symbole einer Ansicht: Lage relativ zur Mitte der Ansicht (Blatt-mm) */
  type SymIn = NonNullable<SheetViewDraw['symbols']>[number] & { base: { x: number; y: number }; anchor: { x: number; y: number } };
  function symbolsIn(v: SheetView, g: ViewGeo): SymIn[] {
    if (!symShown(v) || !doc.symbols || !o.procSyms) return [];
    const ax = sheetAxes(viewBase(v.kind, v.section), 0);
    const rot = rotOf(v), k = scaleOf(v);
    const cx = (g.box.minX + g.box.maxX) / 2, cy = (g.box.minY + g.box.maxY) / 2;
    const off = new Set(v.off ?? []);
    const out: SymIn[] = [];
    // 0.370 (Basti): mehrere Durchgänge derselben Maschine – Symbole nebeneinander, mit laufender Nummer
    const shownKeys = Object.keys(doc.symbols).filter((u) => o.procSyms!.syms.has(u));
    const sibs = (u: string) => shownKeys.filter((x) => baseKey(x) === baseKey(u)).sort((a, b) => passOfKey(a) - passOfKey(b));
    for (const [uid, raw] of Object.entries(doc.symbols)) {
      const c = symEff(raw);
      const sym = o.procSyms.syms.get(uid);
      const p = symWorld(uid, c);
      if (!sym || !p || off.has(baseKey(uid))) continue;
      const [u, w] = rotPoint(dot3(p, ax.r), dot3(p, ax.u), rot);
      // zugeschnittene Ansicht: was außerhalb liegt, fällt weg
      if (v.crop && (u < g.box.minX || u > g.box.maxX || w < g.box.minY || w > g.box.maxY)) continue;
      // 0.248 unsichtbare Klickfläche: Symbol antippen = Einstellungen dieser Maschine (nicht nur die dünnen Linien treffen)
      const hb = procSymbolBox(c.size);
      const hit = `<rect class="drw-psym-hit" x="${-hb.w / 2}" y="${-hb.h / 2}" width="${hb.w}" height="${hb.h}" fill="none" stroke="none" pointer-events="all"/>`;
      const sb = sibs(uid), si = sb.indexOf(uid), dx = sb.length > 1 ? (si - (sb.length - 1) / 2) * hb.w * 1.15 : 0;
      const nr = o.procSyms.seq?.get(uid);
      // 0.262 (Basti): in der Zeichnung von Hand verschoben (je Ansicht, Blatt-mm)
      const mv = v.symAt?.[uid];
      const color = c.color ?? PROC_SYM_COLOR;
      // 0.266 (Basti): verschoben → Bezugslinie zum Maschinen-Nullpunkt (Mitte der Maschine), zentral oder einzeln ausblendbar
      const t = o.procSyms.tops.get(uid)!;
      const [au, aw] = rotPoint(dot3([t.x, t.y, t.z], ax.r), dot3([t.x, t.y, t.z], ax.u), rot);
      const noLine = !!doc.noLeaders || !!v.noLeader?.includes(`sym:${uid}`);
      const badge = nr ? seqBadge(nr, hb, c.size, color) : '';
      out.push({ uid, x: (u - cx) / k + dx + (mv?.x ?? 0), y: -(w - cy) / k + (mv?.y ?? 0), svg: hit + procSymbolSvg(sym, c.size, color) + badge,
        color, box: { w: hb.w, h: hb.h }, base: { x: (u - cx) / k + dx, y: -(w - cy) / k }, anchor: { x: (au - cx) / k, y: -(aw - cy) / k },
        ...(mv ? { at: { x: (au - cx) / k, y: -(aw - cy) / k } } : {}), ...(noLine ? { noLine } : {}) });
    }
    return out;
  }
  /**
   * 0.247 (Basti: „Maßeingabe Höhe hakt“): beim Tippen/Pfeiltasten nur die Symbole auf dem Blatt verschieben,
   * statt das ganze Blatt (alle Linien aller Ansichten) neu aufzubauen. Passt etwas nicht (Symbol kommt/geht), doch alles neu.
   */
  function moveSymbols(): boolean {
    if (!svg) return false;
    for (const v of pg().views) {
      const g = geometry(v);
      const box = svg.querySelector(`g[data-view="${CSS.escape(v.id)}"]`);
      if (!g || !box) return false;
      const want = symbolsIn(v, g);
      if (want.some((x) => x.at && !x.noLine)) return false;
      const have = box.querySelectorAll<SVGGElement>(':scope > g[data-psym]');
      if (want.length !== have.length) return false;
      want.forEach((sy, i) => {
        const el = have[i];
        if (el.dataset.psym !== sy.uid) return;
        el.setAttribute('transform', `translate(${Math.round(sy.x * 100) / 100} ${Math.round(sy.y * 100) / 100})`);
        if (el.innerHTML !== sy.svg) el.innerHTML = sy.svg;
      });
      if ([...have].some((el, i) => el.dataset.psym !== want[i].uid)) return false;
    }
    return true;
  }
  let symTimer = 0;
  /** Symbol-Werte geändert: sofort verschieben, Speichern (und sauberes Neuzeichnen) erst nach kurzer Pause */
  function symChanged() {
    clearTimeout(symTimer);
    if (moveSymbols()) saveLater(); else symTimer = window.setTimeout(() => changed(false), 0);
  }
  /** Vorschau fürs Eigenschaften-Feld */
  function symPreview(sym: ProcSymbol, color: string, px = 44): string {
    const b = procSymbolBox(20);
    return `<svg class="drw-psym-pv" viewBox="${-b.w / 2} ${-b.h / 2} ${b.w} ${b.h}" width="${px}" height="${Math.round(px * b.h / b.w)}" aria-hidden="true">${procSymbolSvg(sym, 20, color, 0.7)}</svg>`;
  }
  /** 0.243 höchste Oberkante der Maschinen mit Symbol (für „Alle auf gleicher Höhe“) */
  function symTopMax(): number {
    const tops = o.procSyms?.tops;
    const uids = Object.keys(doc.symbols ?? {}).filter((u) => tops?.has(u));
    const zs = (uids.length ? uids : [...(tops?.keys() ?? [])]).map((u) => tops!.get(u)!.z);
    return zs.length ? Math.max(...zs) : 0;
  }
  /** 0.243 (Basti: „Wert lässt sich nicht ändern“): Z bewegt in Draufsichten nichts, Y nichts in Seitenansichten – sagen, statt still nichts zu tun */
  function symHint(): string {
    const kinds = new Set(doc.pages.flatMap((p) => p.views).filter((v) => symShown(v)).map((v) => (v.kind === 'section' ? `cut-${v.section?.axis}` : v.kind)));
    if (!kinds.size) return '';
    const topOnly = [...kinds].every((k) => k === 'top' || k === 'cut-z');
    return topOnly ? '<p class="muted small drw-psym-hint">ℹ Symbole sind nur in Draufsichten an – dort sieht man die Höhe Z nicht. Für Z eine Seitenansicht (z. B. Rechts/Links) unter 3 · Ansichten einschalten.</p>' : '';
  }
  /** Lage/Größe/Farbe – für alle (uid „*“) oder eine Maschine; nur Zahlenfelder und Knöpfe (keine Auswahllisten) */
  function symFields(uid: string, c: ProcSymCfg): string {
    const num = (k: 'x' | 'y' | 'z', label: string, hint: string) =>
      `<label class="drw-psym-n" title="${esc(hint)}"><span>${label}</span><span class="drw-psym-in"><input type="number" step="100" data-drw-psym-num="${k}" data-uid="${esc(uid)}" value="${Math.round(c[k])}"${dis()} /><i>mm</i></span></label>`;
    return `<div class="drw-psym-set">
        <div class="drw-psym-xyz">${num('x', 'Seitlich X', 'quer zur Förderrichtung, + = nach rechts (Blick in Förderrichtung), 0 = Mitte')}${num('y', 'Längs Y', 'in Förderrichtung, + = nach vorne, 0 = Mitte der Maschine')}${num('z', 'Höhe Z', c.zAbs ? 'feste Höhe über Boden (Z 0) – alle Symbole auf dieser Höhe' : 'über der Oberkante der Maschine')}</div>
        <label class="drw-switch" title="Alle Symbole auf eine gemeinsame Höhe – Z zählt dann ab Boden statt ab Oberkante der jeweiligen Maschine"><input type="checkbox" data-drw-psym-zabs="${esc(uid)}"${c.zAbs ? ' checked' : ''}${dis()} /><span>Alle auf gleicher Höhe (Z ab Boden)</span></label>
        ${symHint()}
        <div class="drw-psym-row2">
          <label class="drw-psym-n drw-psym-size" title="Größe auf dem Blatt"><span>Größe</span><span class="drw-psym-in"><input type="number" min="3" max="100" step="1" data-drw-psym-size data-uid="${esc(uid)}" value="${c.size}"${dis()} /><i>mm</i></span></label>
          <div class="drw-psym-col"><span>Farbe</span>${colorPick(`data-drw-psym-col="${esc(uid)}"`, c.color, { title: 'Farbe der Prozesssymbole', none: 'Standard (Orange)', disabled: o.readOnly })}</div>
        </div>
        ${uid === '*' ? `<button type="button" class="btn small" data-drw="psym-reset"${dis()}>↺ Standard: mittig, 500 mm darüber</button>` : ''}</div>`;
  }
  /** Feld „Prozesssymbole“: 1. welche Maschinen, 2. Lage & Größe für alle, 3. Ansichten – je Maschine Abweichungen */
  function psymPanel(): string {
    const syms = o.procSyms?.syms;
    if (!syms?.size) {
      return `${propHead('psym', 'Prozesssymbole', 'gilt für alle Blätter')}
        <p class="small drw-warn drw-pad">Keine Linie gefunden. Prozesssymbole gibt es für die Maschinen der Hauptlinie – der Stamm läuft wie in der Animation 🪵 durch.</p>`;
    }
    const cur = doc.symbols ?? {};
    const n = Object.keys(cur).filter((u) => syms.has(u)).length;
    const act = [...syms.entries()].filter(([, x]) => x.active).map(([u]) => u);
    const actOn = act.filter((u) => cur[u]).length;
    const all = symAll();
    const state = !act.length ? '' : actOn === act.length ? ' checked' : '';
    const allBox = `<label class="drw-psym-master"><input type="checkbox" data-drw-psym-allon${state}${act.length ? '' : ' disabled'}${dis()} />
        <span><b>Alle Maschinen mit Bearbeitung</b><small>${actOn} von ${act.length} haben ein Symbol</small></span></label>`;
    const rows = [...syms.entries()].map(([uid, sym]) => {
      const c = cur[uid];
      const lb0 = ownerLabel(baseKey(uid)), nr = o.procSyms?.seq?.get(uid), ps = passOfKey(uid);
      const lb = { ...lb0, text: `${nr ? `${nr} · ` : ''}${lb0.text}`, sub: [lb0.sub, ps > 1 || o.procSyms?.syms.has(`${baseKey(uid)}#2`) ? `Durchgang ${ps}` : ''].filter(Boolean).join(' · ') };
      const color = (c ? symEff(c) : all).color ?? PROC_SYM_COLOR;
      // 0.248 (Basti: „Punkt anklicken – Menü geht sofort zu“): nur das Kästchen schaltet das Symbol, Antippen der Zeile klappt die eigene Lage auf
      return `<div class="drw-psym${c ? ' on' : ''}${sym.active ? '' : ' plain'}${psymFocus === uid ? ' focus' : ''}" data-psym-row="${esc(uid)}">
        <div class="drw-psym-head"><label class="drw-psym-cb" title="Symbol für diese Maschine ein/aus"><input type="checkbox" data-drw-psym-on="${esc(uid)}"${c ? ' checked' : ''}${dis()} /></label>
          <button type="button" class="drw-psym-name" data-drw-psym-row="${esc(uid)}" title="${c ? 'Lage dieser Maschine einstellen' : 'Symbol einschalten'}"${c ? '' : dis()}>${symPreview(sym, c ? color : '#9ca3af', 36)}<span class="drw-vis-t"><b>${esc(lb.text)}</b><span class="muted">${esc(lb.sub)}${sym.active ? '' : ' · ohne Bearbeitung'}</span></span>
          ${c ? `<span class="drw-psym-tag${c.own ? ' own' : ''}">${c.own ? 'eigene Lage' : 'wie alle'}</span>` : ''}</button></div>
        ${c ? `<details class="drw-psym-own" data-psym-own="${esc(uid)}"${c.own || psymOpen.has(uid) ? ' open' : ''}><summary>Lage nur für diese Maschine anpassen …</summary>
          <label class="drw-switch"><input type="checkbox" data-drw-psym-ownon="${esc(uid)}"${c.own ? ' checked' : ''}${dis()} /><span>eigene Werte statt „Für alle“</span></label>
          ${c.own ? symFields(uid, c) : ''}</details>` : ''}</div>`;
    }).join('');
    const outside = (o.procSyms?.outside ?? []).map((u) => ownerLabel(u).text).filter(Boolean);
    const allViewsList = doc.pages.flatMap((p, i) => p.views.map((v) => ({ v, i })));
    const views = allViewsList.map(({ v, i }) => { const on = symShown(v); return `<label class="drw-vis${on ? '' : ' off'}"><input type="checkbox" data-drw-symview="${esc(v.id)}"${on ? ' checked' : ''}${dis()} />
        <span class="drw-vis-eye">${ICONS[on ? 'eye' : 'eye-off']}</span><span class="drw-vis-t">${doc.pages.length > 1 ? `Blatt ${i + 1} · ` : ''}<b>${esc(titleOf(v))}</b>${v.kind === 'front' || v.kind === 'back' ? ' <span class="muted">(Symbole lägen übereinander)</span>' : ''}</span></label>`; }).join('');
    const shownViews = allViewsList.filter(({ v }) => symShown(v)).length;
    return `${propHead('psym', 'Prozesssymbole', `${n} Symbol${n === 1 ? '' : 'e'} · ${shownViews} Ansicht${shownViews === 1 ? '' : 'en'} · alle Blätter`)}
      <p class="muted small drw-pad">Zeigt, wie der Stamm aus der Maschine kommt – aus dem Schnittbild der Animation 🪵. Das Symbol sitzt mittig über der Maschine auf der Förderlinie. Symbol auf dem Blatt antippen = diese Maschine einstellen. ✕ oben schließt das Menü.</p>
      ${acc('psym-machines', 'bom', '1 · Maschinen', `${n} / ${syms.size}`, `${allBox}<div class="drw-psyms">${rows}</div>
        ${outside.length ? `<p class="muted small drw-psym-note">ℹ Ohne Symbol, weil nicht in der Förderlinie: <b>${esc(outside.join(', '))}</b>. Ein Symbol gibt es für jede Maschine, durch die der Stamm in der Animation läuft.</p>` : ''}`)}
      ${acc('psym-all', 'psym', '2 · Lage & Größe für alle', `${all.size} mm`, `<p class="muted small">${all.zAbs ? 'X/Y ab der Mitte der Maschine, Z = Höhe über Boden (gleich für alle).' : 'Abstand ab der Mitte oben auf der Maschine. 0 / 0 / 500 = mittig, 500 mm darüber.'}</p>${symFields('*', all)}`)}
      ${acc('psym-views', 'eye', '3 · In diesen Ansichten', `${shownViews} / ${allViewsList.length}`, views || '<p class="muted small">Noch keine Ansicht auf dem Blatt.</p>')}`;
  }
  /** Einstellung, die eine Änderung trifft: „*“ = Für alle, sonst die eigene einer Maschine */
  function symTargets(uid: string): ProcSymCfg[] {
    if (uid !== '*') { const c = doc.symbols?.[uid]; return c?.own ? [c] : []; }
    if (!doc.symAll) doc.symAll = { ...PROC_SYM_DEFAULT };
    return [doc.symAll];
  }
  /** 0.248 Maschine im Menü Prozesssymbole zeigen: Menü auf, Zeile markiert, eigene Lage aufgeklappt, in Sicht */
  function focusSym(uid: string) {
    if (!psymSeen) { psymSeen = true; ['psym-all', 'psym-views', 'psym-machines'].forEach((k) => accOpen.add(k)); }
    accOpen.add('psym-machines');
    panel = 'psym'; sel = null; picked = []; psymFocus = uid;
    if (doc.symbols?.[uid]) psymOpen.add(uid);
    markSel(); drawSide();
    raf(() => side.querySelector(`[data-psym-row="${CSS.escape(uid)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  function setSymOn(uids: string[], on: boolean) {
    const all = { ...(doc.symbols ?? {}) };
    for (const u of uids) { if (on) { if (!all[u]) all[u] = { ...symAll(), at: 'top' }; } else { delete all[u]; psymOpen.delete(u); } }
    if (Object.keys(all).length) doc.symbols = all; else delete doc.symbols;
  }

  /** Kurzzeichen/Pos.-Nr. einer Ansicht (relativ zur Mitte, Blatt-mm) */
  function marksIn(v: SheetView, g: ViewGeo): SheetMark[] {
    return v.labels === 'none' ? [] : g.anchors.flatMap((a) => {
        const m = o.marks.get(a.uid);
        const text = m ? (v.labels === 'tag' ? m.tag : m.pos) : '';
        if (!text) return [];
        // 0.244 von Hand verschoben: Versatz je Ansicht, at = automatische Lage für die Hinweislinie
        const off = v.markAt?.[a.uid];
        // 0.246 Bezugslinie zentral (doc.noLeaders) oder je Maschine (v.noLeader) ausblendbar
        const noLine = !!doc.noLeaders || !!v.noLeader?.includes(a.uid);
        const main = { x: a.x + (off?.x ?? 0), y: a.y + (off?.y ?? 0), text, kind: v.labels as 'tag' | 'pos', uid: a.uid, ...(off ? { at: { x: a.x, y: a.y } } : {}), ...(noLine ? { noLine } : {}) };
        // 0.250: Kurzzeichen der Optionen untereinander unter dem der Maschine, je für sich verschiebbar
        // 0.262 mehrzeilige Kurzzeichen schieben die darunter liegenden weiter nach unten
        let below = main.y + (markBox(main).h - 4) / 2;
        const subs = v.labels !== 'tag' ? [] : (m?.opts ?? []).filter((x) => x.tag).map((x) => {
          const hh = (markBox({ text: x.tag, kind: 'tag' }).h - 4) / 2;
          below += 4.6 + hh;
          const auto = { x: main.x, y: below };
          below += hh;
          const o2 = v.markAt?.[x.id];
          const nl = !!doc.noLeaders || !!v.noLeader?.includes(x.id);
          return { x: auto.x + (o2?.x ?? 0), y: auto.y + (o2?.y ?? 0), text: x.tag, kind: 'tag' as const, uid: x.id, ...(o2 ? { at: auto } : {}), ...(nl ? { noLine: nl } : {}) };
        });
        return [main, ...subs];
      });
  }

  function sheet() {
    const f = fmt();
    const cs = centers();
    const views: SheetViewDraw[] = [];
    for (const v of pg().views) {
      const g = geometry(v);
      if (!g) continue;
      const marks = marksIn(v, g);
      views.push({ id: v.id, title: titleOf(v), ...(v.noTitle ? { noTitle: true } : {}), scale: scaleOf(v), center: cs.get(v.id)!, size: g.size, ...pathsOf(v, g),
        cutW: Math.max(0.5, v.line.w * 2), cuts: cutsIn(v, g),
        line: v.line, hiddenW: v.hiddenW, marks, legend: legendOf(v, g), symbols: symbolsIn(v, g),
        dims: dimList().filter((d) => d.view === v.id).flatMap((d) => {
          const a = dimAbs(d, cs);
          if (!a) return [];
          const c = cs.get(v.id)!;
          return [{ ...a, a: { x: a.a.x - c.x, y: a.a.y - c.y }, b: { x: a.b.x - c.x, y: a.b.y - c.y } }];
        }) });
    }
    const freeDims = dimList().filter((d) => !d.view).flatMap((d) => { const a = dimAbs(d, cs); return a ? [a] : []; });
    const b = bomInfo();
    return buildSheet({ format: f, scale: pg().scale, views, texts: pg().texts, title: titleValues(o.autoTitle, doc.title), appVersion: __APP_VERSION__,
      sheet: { no: pageIdx + 1, of: doc.pages.length }, dims: freeDims, shapes: shapeDraws(cs),
      stamps: stampList().flatMap((st) => { const c = stampAt(st, cs); return c ? [{ ...st, cx: c.x, cy: c.y }] : []; }),
      ...(b ? { bom: { table: b.table, at: { x: b.rect.x, y: b.rect.y } } } : {}) });
  }

  // ---------- Zeichnen ----------
  function drawSheet() {
    // 0.449 (Basti): ausgeblendete Stückliste war schwer wiederzufinden – Hinweis mit Knopf auf dem Blatt
    const bomOff = $('[data-drw-bomoff]');
    const hiddenBom = !!pg().bom && !pg().bom!.on;
    bomOff.hidden = !hiddenBom;
    if (hiddenBom) bomOff.innerHTML = `<span>${ICONS.bom ?? ''} Stückliste ausgeblendet</span>${o.readOnly ? '' : '<button type="button" data-drw="bom-pick">Wieder zeigen</button>'}`;
    const s = sheet();
    canvas.querySelector('svg')?.remove();
    canvas.insertAdjacentHTML('afterbegin', s.svg);
    svg = canvas.querySelector('svg')!;
    svg.removeAttribute('width'); svg.removeAttribute('height');
    svg.classList.add('drw-svg');
    markSel();
    applyCam();
    drawDimPreview();
    shapeTool.preview();
  }
  /** alles, was auf dem Blatt markierbar ist, mit Fläche (Blatt-mm) */
  function items(): { it: NonNullable<Sel>; r: Rect }[] {
    const out: { it: NonNullable<Sel>; r: Rect }[] = [];
    const cs = centers();
    for (const v of pg().views) { const g = geometry(v); if (g) out.push({ it: { type: 'view', id: v.id }, r: rectAt(cs.get(v.id)!, g.size) }); }
    for (const t of pg().texts) {
      const lines = t.text.split('\n');
      out.push({ it: { type: 'text', id: t.id }, r: { x: t.x, y: t.y - t.size, w: Math.max(2, ...lines.map((l) => l.length * t.size * 0.55)), h: lines.length * t.size * 1.4 } });
    }
    const b = bomInfo();
    if (b) out.push({ it: { type: 'bom', id: '1' }, r: b.outer });
    for (const d of dimList()) { const a = dimAbs(d, cs); if (a) out.push({ it: { type: 'dim', id: d.id }, r: dimShape(a).box }); }
    for (const st of stampList()) { const c = stampAt(st, cs); if (c) out.push({ it: { type: 'stamp', id: st.id }, r: symbolBox(c.x, c.y, st) }); }
    for (const sh of shapeList()) { const g = shapeSheet(sh, cs); if (g) { const b = geoBox(g); out.push({ it: { type: 'shape', id: sh.id }, r: { x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY } }); } }
    // 0.266 Kurzzeichen und Prozesssymbole (gemeinsam markieren und ziehen)
    if (!o.readOnly) for (const v of pg().views) {
      const g = geometry(v), c = cs.get(v.id);
      if (!g || !c) continue;
      for (const m of marksIn(v, g)) if (m.uid) { const b = markBox(m); out.push({ it: { type: 'mark', id: `${v.id}|${m.uid}` }, r: { x: c.x + m.x - b.w / 2, y: c.y + m.y - b.h / 2, w: b.w, h: b.h } }); }
      for (const sy of symbolsIn(v, g)) { const b = sy.box!; out.push({ it: { type: 'psym', id: `${v.id}|${sy.uid}` }, r: { x: c.x + sy.x - b.w / 2, y: c.y + sy.y - b.h / 2, w: b.w, h: b.h } }); }
    }
    return out;
  }
  function markSel() {
    // Auswahl aufräumen: Einzelauswahl = sel, nur noch vorhandene Elemente
    if (sel) picked = [sel];
    else if (picked.length <= 1) picked = [];
    if (picked.length > 1) { const have = new Set(items().map((x) => keyOf(x.it))); picked = picked.filter((x) => have.has(keyOf(x))); }
    svg?.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
    for (const x of picked) selEl(x)?.classList.add('sel');
    placeHandles();
  }
  /** 0.266 Element auf dem Blatt zu einer Auswahl */
  function selEl(x: NonNullable<Sel>): Element | null | undefined {
    if (x.type === 'psym' || x.type === 'mark') {
      const [vid, uid] = labelOf(x);
      return svg?.querySelector(`[data-view="${CSS.escape(vid)}"] [data-${x.type}="${CSS.escape(uid)}"]`);
    }
    return svg?.querySelector(`[data-${x.type}="${CSS.escape(x.id)}"]`);
  }
  const labelOf = (x: NonNullable<Sel>): [string, string] => { const i = x.id.indexOf('|'); return [x.id.slice(0, i), x.id.slice(i + 1)]; };
  /** 0.266 Versatz eines Kurzzeichens/Prozesssymbols lesen bzw. setzen (Blatt-mm ab der automatischen Lage) */
  function labelOff(x: NonNullable<Sel>): { x: number; y: number } | null {
    const [vid, uid] = labelOf(x);
    const v = pg().views.find((w) => w.id === vid);
    if (!v) return null;
    return { ...((x.type === 'psym' ? v.symAt : v.markAt)?.[uid] ?? { x: 0, y: 0 }) };
  }
  function setLabelOff(x: NonNullable<Sel>, p: { x: number; y: number }) {
    const [vid, uid] = labelOf(x);
    const v = pg().views.find((w) => w.id === vid);
    if (!v) return;
    const key = x.type === 'psym' ? 'symAt' : 'markAt';
    const all = { ...(v[key] ?? {}) };
    if (Math.hypot(p.x, p.y) < 0.25) delete all[uid]; else all[uid] = { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 };
    if (Object.keys(all).length) v[key] = all; else delete v[key];
  }
  /** 0.450 (Basti): markierte Kurzzeichen/Prozesssymbole */
  const pickedLabels = () => picked.filter((x) => x.type === 'psym' || x.type === 'mark');
  /** 0.450 (Basti): markierte Kurzzeichen/Prozesssymbole gemeinsam ausrichten (Blatt-mm, Mitte der Beschriftung) */
  function alignLabels(how: 'top' | 'bottom' | 'left' | 'right' | 'dist') {
    const list = pickedLabels();
    if (list.length < 2) return;
    const rects = new Map(items().map((x) => [keyOf(x.it), x.r]));
    const pts = list.flatMap((x) => { const r = rects.get(keyOf(x)); return r ? [{ x, cx: r.x + r.w / 2, cy: r.y + r.h / 2 }] : []; });
    if (pts.length < 2) return;
    const move = (p: typeof pts[number], dx: number, dy: number) => { const f = labelOff(p.x); if (f) setLabelOff(p.x, { x: f.x + dx, y: f.y + dy }); };
    if (how === 'top' || how === 'bottom') { const t = how === 'top' ? Math.min(...pts.map((p) => p.cy)) : Math.max(...pts.map((p) => p.cy)); for (const p of pts) move(p, 0, t - p.cy); }
    else if (how === 'left' || how === 'right') { const t = how === 'left' ? Math.min(...pts.map((p) => p.cx)) : Math.max(...pts.map((p) => p.cx)); for (const p of pts) move(p, t - p.cx, 0); }
    else {
      // entlang der größeren Ausdehnung gleichmäßig verteilen
      const spanX = Math.max(...pts.map((p) => p.cx)) - Math.min(...pts.map((p) => p.cx));
      const spanY = Math.max(...pts.map((p) => p.cy)) - Math.min(...pts.map((p) => p.cy));
      const byX = spanX >= spanY;
      const s = [...pts].sort((a, b) => (byX ? a.cx - b.cx : a.cy - b.cy));
      const a = byX ? s[0].cx : s[0].cy, b = byX ? s[s.length - 1].cx : s[s.length - 1].cy;
      s.forEach((p, i) => { const t = a + ((b - a) * i) / (s.length - 1); if (byX) move(p, t - p.cx, 0); else move(p, 0, t - p.cy); });
    }
    keepScroll(() => changed());
  }
  /** 0.450 (Basti): alle Kurzzeichen bzw. Prozesssymbole einer Ansicht markieren */
  function pickLabelsOf(v: SheetView, type: 'mark' | 'psym') {
    const list = items().map((x) => x.it).filter((x) => x.type === type && labelOf(x)[0] === v.id);
    if (!list.length) { note(type === 'mark' ? 'In dieser Ansicht stehen keine Kurzzeichen.' : 'In dieser Ansicht stehen keine Prozesssymbole.'); return; }
    pick(list);
  }
  /** 0.266 Bezugslinie eines Prozesssymbols (Schlüssel „sym:uid“) bzw. Kurzzeichens (uid) ein/aus */
  function setLeader(v: SheetView, key: string, on: boolean) {
    const set = new Set(v.noLeader ?? []);
    if (on) set.delete(key); else set.add(key);
    if (set.size) v.noLeader = [...set]; else delete v.noLeader;
  }
  /** 0.221 Griffe zum Zuschneiden an der markierten Ansicht (Ecken und Kanten) */
  function placeHandles() {
    svg?.querySelectorAll('[data-crop]').forEach((x) => x.remove());
    if (!svg || o.readOnly || picked.length !== 1 || picked[0].type !== 'view') return;
    const v = pg().views.find((x) => x.id === picked[0].id);
    const g = v && geometry(v);
    const host = svg.querySelector(`[data-view="${CSS.escape(picked[0].id)}"]`);
    if (!g || !host) return;
    const px = cam.w / Math.max(1, canvas.getBoundingClientRect().width);
    const hs = 9 * px, w = g.size.w / 2, h = g.size.h / 2;
    const at: [string, number, number][] = [['nw', -w, -h], ['n', 0, -h], ['ne', w, -h], ['e', w, 0], ['se', w, h], ['s', 0, h], ['sw', -w, h], ['w', -w, 0]];
    host.insertAdjacentHTML('beforeend', at.map(([k, x, y]) =>
      `<rect data-crop="${k}" class="drw-crop drw-crop-${k}" x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}" rx="${hs * 0.2}"><title>Ziehen = Ansicht zuschneiden</title></rect>`).join(''));
  }
  /** 0.137 Auswahl setzen (ein Element → dessen Einstellungen, mehrere → Sammelfeld) */
  function pick(list: NonNullable<Sel>[]) {
    if (list.length) panel = null;
    symForm = false;
    const seen = new Set<string>();
    picked = list.filter((x) => { const k = keyOf(x); if (seen.has(k)) return false; seen.add(k); return true; });
    sel = picked.length === 1 ? picked[0] : null;
    markSel(); drawSide();
  }
  /** 0.137 markierte Elemente löschen (Stückliste wird nur ausgeblendet) */
  function removePicked() {
    if (o.readOnly || !picked.length) return;
    const vs = new Set(picked.filter((x) => x.type === 'view').map((x) => x.id));
    const ts = new Set(picked.filter((x) => x.type === 'text').map((x) => x.id));
    const ds = new Set(picked.filter((x) => x.type === 'dim').map((x) => x.id));
    const ss = new Set(picked.filter((x) => x.type === 'shape').map((x) => x.id));
    const ys = new Set(picked.filter((x) => x.type === 'stamp').map((x) => x.id));
    if (vs.size) {
      const gone = pg().views.filter((x) => vs.has(x.id) || (x.section && vs.has(x.section.parent)));
      for (const x of gone) releaseAligned(x.id);
      pg().views = pg().views.filter((x) => !gone.includes(x));
      for (const x of gone) for (const d of dimList()) if (d.view === x.id) ds.add(d.id);
      for (const x of gone) for (const sh of shapeList()) if (sh.view === x.id) ss.add(sh.id);
      for (const x of gone) for (const st of stampList()) if (st.view === x.id) ys.add(st.id);
    }
    if (ys.size && pg().stamps) { pg().stamps = pg().stamps!.filter((x) => !ys.has(x.id)); if (!pg().stamps!.length) delete pg().stamps; }
    if (ss.size && pg().shapes) { pg().shapes = pg().shapes!.filter((x) => !ss.has(x.id)); if (!pg().shapes!.length) delete pg().shapes; }
    if (ds.size && pg().dims) pg().dims = pg().dims!.filter((d) => !ds.has(d.id));
    if (ts.size) pg().texts = pg().texts.filter((x) => !ts.has(x.id));
    if (picked.some((x) => x.type === 'bom') && pg().bom) pg().bom!.on = false;
    sel = null; picked = [];
    changed();
  }
  /** 0.137 markierte Elemente um dx/dy (mm) verschieben */
  function movePicked(dx: number, dy: number) {
    if (o.readOnly || !picked.length) return;
    pinCenters();
    const cs = centers();
    for (const x of picked) {
      if (x.type === 'view') { const v = pg().views.find((w) => w.id === x.id); const c = cs.get(x.id); if (v && c) { v.x = c.x + dx; v.y = c.y + dy; } }
      else if (x.type === 'text') { const t = pg().texts.find((w) => w.id === x.id); if (t) { t.x += dx; t.y += dy; } }
      else if (x.type === 'dim') { const d = dimList().find((w) => w.id === x.id); if (d && !d.view) { d.a = { x: d.a.x + dx, y: d.a.y + dy }; d.b = { x: d.b.x + dx, y: d.b.y + dy }; } }
      else if (x.type === 'shape') { const sh = shapeList().find((w) => w.id === x.id); const g = sh && shapeSheet(sh); if (sh && g) shapeStore(sh, mapGeo(g, [1, 0, 0, 1, dx, dy])); }
      else if (x.type === 'stamp') { const st = stampList().find((w) => w.id === x.id); const c = st && stampAt(st); if (st && c) stampSet(st, { x: c.x + dx, y: c.y + dy }); }
      else if (x.type === 'psym' || x.type === 'mark') { if (!picked.some((w) => w.type === 'view' && w.id === labelOf(x)[0])) { const f = labelOff(x); if (f) setLabelOff(x, { x: f.x + dx, y: f.y + dy }); } }
      else if (pg().bom) { const r = bomInfo()?.rect; if (r) { pg().bom!.x = r.x + r.w + dx; pg().bom!.y = r.y + r.h + dy; } }
    }
    changed(false);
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
    if (svg.querySelector('[data-crop]')) placeHandles();
  }

  const dis = () => (o.readOnly ? ' disabled' : '');
  const seg = <T extends string | number>(attr: string, list: { v: T; label: string; title?: string }[], cur: T) =>
    `<div class="drw-seg" role="group">${list.map((x) => `<button type="button" ${attr}="${x.v}" aria-pressed="${x.v === cur}"${x.title ? ` title="${esc(x.title)}"` : ''}${dis()}>${esc(x.label)}</button>`).join('')}</div>`;
  const mmTxt = (v: number) => Math.round(v).toLocaleString('de-DE');

  // ---------- 0.222 Eigenschaften: Kopf, Schnellknöpfe, klappbare Abschnitte ----------
  /** offene Abschnitte (je Browser gemerkt); Standard: Elemente und Maßstab offen */
  const accOpen = new Set<string>(['view-elements', 'view-scale', 'bom-cols', 'bom-machines']);
  try { const raw = localStorage.getItem('drw-acc'); if (raw) { accOpen.clear(); (JSON.parse(raw) as string[]).forEach((k) => accOpen.add(k)); } } catch { /* egal */ }
  const saveAcc = () => { try { localStorage.setItem('drw-acc', JSON.stringify([...accOpen])); } catch { /* egal */ } };
  /** Abschnitt: Überschrift mit Icon und Kurzinfo rechts, klappt auf/zu */
  const acc = (key: string, icon: string, title: string, badge: string, body: string) =>
    `<details class="drw-acc" data-acc="${key}"${accOpen.has(key) ? ' open' : ''}><summary><span class="drw-acc-ic">${ICONS[icon] ?? ''}</span><span class="drw-acc-t">${esc(title)}</span>${badge ? `<span class="drw-acc-b">${esc(badge)}</span>` : ''}<span class="drw-acc-chev">${ICONS.chevron}</span></summary><div class="drw-acc-body">${body}</div></details>`;
  /** Kopf eines Eigenschaften-Felds: Icon, Titel, Kurzinfo, Schließen */
  const propHead = (icon: string, title: string, sub: string, warn = false) =>
    `<div class="drw-ph"><span class="drw-ph-ic">${ICONS[icon] ?? ''}</span><div class="drw-ph-t"><b>${esc(title)}</b><span class="${warn ? 'drw-warn' : ''}">${esc(sub)}</span></div>
      <button type="button" class="drw-x" data-drw="panel-close" title="Schließen" aria-label="Schließen">✕</button></div>`;
  /** Schnellknopf (Icon über Text) */
  const qb = (attrs: string, icon: string, label: string, title: string, opt: { danger?: boolean; off?: boolean; edit?: boolean } = {}) =>
    `<button type="button" class="drw-qb${opt.danger ? ' danger' : ''}" ${attrs} title="${esc(title)}"${opt.off || (opt.edit !== false && o.readOnly) ? ' disabled' : ''}>${ICONS[icon] ?? ''}<span>${esc(label)}</span></button>`;
  /** Abschnitt auf- und in Sicht bringen (aus der Leiste oben) */
  function openAcc(key: string) {
    accOpen.add(key); saveAcc();
    const d = side.querySelector<HTMLDetailsElement>(`[data-acc="${key}"]`);
    if (d) { d.open = true; d.scrollIntoView({ block: 'start', behavior: 'smooth' }); d.classList.add('flash'); setTimeout(() => d.classList.remove('flash'), 900); }
  }
  side.addEventListener('toggle', (e) => {
    const d = e.target as HTMLDetailsElement;
    // 0.248 eigene Lage je Maschine: offen/zu merken, damit ein Neuaufbau sie nicht wieder zuklappt
    const pu = d.dataset?.psymOwn;
    if (pu) { if (d.open) psymOpen.add(pu); else psymOpen.delete(pu); return; }
    // 0.320 Gruppen unter „Elemente“ offen/zu merken
    const vg = d.dataset?.visGrp;
    if (vg) {
      if (d.open) visOpen.add(vg); else visOpen.delete(vg);
      try { localStorage.setItem('drw-vis-open', JSON.stringify([...visOpen])); } catch { /* egal */ }
      // 0.381: Teile eines 3D-Imports erst beim Aufklappen aufbauen (können sehr viele sein)
      if (d.open && d.hasAttribute('data-lazy') && !d.querySelector('.drw-vrow')) keepScroll(() => drawSide());
      return;
    }
    const k = d.dataset?.acc;
    if (!k) return;
    if (d.open) accOpen.add(k); else accOpen.delete(k);
    saveAcc();
  }, true);

  function viewPanel(v: SheetView): string {
    const g = geometry(v);
    const p = projOf(v);
    const cs = centers();
    const out = g ? !insideFrame(fmt(), rectAt(cs.get(v.id)!, g.size)) : false;
    const b = baseOf(v);
    const cropped = !!(b && cropBox(b.box, v.crop));
    const sub = g ? `${mmTxt(g.size.w)} × ${mmTxt(g.size.h)} mm · ${scaleText(scaleOf(v))}${out ? ' · ragt über den Rahmen' : ''}`
      : p === undefined ? 'wird berechnet …' : 'Keine Kanten gefunden.';
    const icon = v.kind === 'section' ? 'cut' : `v-${v.kind}`;
    const quick = `<div class="drw-quick">
      ${qb('data-drw="view-auto"', 'magic', 'Platzieren', 'Ansicht wieder automatisch platzieren (europäische Projektion, wenn möglich)')}
      ${v.align ? qb('data-drw="align-off"', 'unlink', 'Lösen', 'Ausrichtung lösen – dann frei verschiebbar') : qb('data-drw="align-on"', 'link', 'Ausrichten', 'Nach europäischer Projektion neben eine passende Ansicht setzen')}
      ${qb('data-drw="crop-reset"', 'fit', 'Ganz zeigen', 'Ausschnitt aufheben – ganze Ansicht zeigen', { off: !cropped })}
      ${qb('data-drw="view-remove"', 'trash', 'Entfernen', 'Ansicht vom Blatt nehmen', { danger: true })}
    </div>`;
    // Elemente
    const vis = visBody(v);
    // Maßstab & Lage
    const a = v.align ? pg().views.find((x) => x.id === v.align!.to) : undefined;
    const lage = `<div class="drw-row"><span>Maßstab dieser Ansicht</span>${seg<string>('data-drw-vscale', [{ v: '', label: `wie Blatt (${scaleText(pg().scale)})` }, ...SCALES.map((x) => ({ v: String(x), label: scaleText(x) }))], v.scale ? String(v.scale) : '')}</div>
      ${v.kind === 'top' ? `<div class="drw-row"><span>Förderrichtung</span>${seg<number>('data-drw-rot', [{ v: 90, label: '→ rechts' }, { v: 0, label: '↑ oben' }], rotOf(v))}</div>` : ''}
      <div class="drw-row"><span>Ausrichtung</span><p class="small ${a ? '' : 'muted'}">${a ? `🔗 an <b>${esc(titleOf(a))}</b> – ${v.align!.axis === 'x' ? 'übereinander, nur nach oben/unten verschiebbar' : 'nebeneinander, nur nach links/rechts verschiebbar'}` : 'frei verschiebbar (oben „Ausrichten“)'}</p></div>`;
    // Darstellung
    const moved = Object.keys(v.markAt ?? {}).length;
    const symMoved = Object.keys(v.symAt ?? {});
    const look = `<div class="drw-row"><span>Beschriftung je Maschine</span>${seg('data-drw-labels', LABEL_MODES.map((x) => ({ v: x.mode, label: x.label })), v.labels)}
        ${v.labels !== 'none' ? `<p class="muted small">${o.readOnly ? '' : 'Auf dem Blatt anfassen und ziehen zum Verschieben, Doppelklick = wieder automatisch.'}${moved ? ` ${moved} von Hand verschoben.` : ''}</p>` : ''}
        ${moved ? `<div class="drw-actions"><button type="button" class="btn small" data-drw="marks-reset"${dis()}>↺ Alle wieder automatisch</button></div>` : ''}
        ${v.labels !== 'none' && !o.readOnly ? `<div class="drw-actions"><button type="button" class="btn small" data-drw-pick-labels="mark" title="Alle Kurzzeichen dieser Ansicht markieren – dann gemeinsam ziehen oder ausrichten">⬚ Alle Kurzzeichen markieren</button></div>` : ''}
        ${v.labels !== 'none' || symMoved.length ? `<label class="drw-switch"><input type="checkbox" data-drw-leaders${doc.noLeaders ? '' : ' checked'}${dis()} /><span>Bezugslinien zeigen</span></label>
        <p class="muted small">Gilt für alle Ansichten und Blätter, auch im PDF.</p>
        ${moved && !doc.noLeaders ? `<div class="drw-leaders">${Object.keys(v.markAt ?? {}).map((uid) => { const t = markText(uid, v.labels === 'pos' ? 'pos' : 'tag') || uid;
          return `<label class="drw-switch"><input type="checkbox" data-drw-leader="${esc(uid)}"${v.noLeader?.includes(uid) ? '' : ' checked'}${dis()} /><span>Linie bei <b>${esc(t)}</b></span></label>`; }).join('')}</div>` : ''}
        ${symMoved.length && !doc.noLeaders ? `<div class="drw-leaders">${symMoved.map((uid) => { const t = markText(uid, 'tag') || uid;
          return `<label class="drw-switch"><input type="checkbox" data-drw-leader="sym:${esc(uid)}"${v.noLeader?.includes(`sym:${uid}`) ? '' : ' checked'}${dis()} /><span>Linie bei Symbol <b>${esc(t)}</b></span></label>`; }).join('')}</div>` : ''}` : ''}</div>
      <div class="drw-row"><span>Kanten</span>
        ${seg('data-drw-edges', [{ v: 'all', label: 'alle Kanten', title: 'Alle Körperkanten der Elemente' }, { v: 'outline', label: 'nur Außenkontur', title: 'Je Element nur die äußere Kontur (Störkante) – Kanten im Inneren fallen weg' }], v.edges ?? 'all')}
        ${v.edges === 'outline' ? `<p class="muted small">Je Element nur die äußere Kontur. Mit „Einfärben → je Position“ bekommt jede Maschine ihre eigene Farbe.</p>` : ''}</div>
      <div class="drw-row"><span>Sichtbare Kanten</span>
        ${seg('data-drw-dash', LINE_DASHES.map((x) => ({ v: x.dash, label: x.label })), v.line.dash)}
        <label class="drw-inline">Stärke <select data-drw-linew${dis()}>${LINE_WIDTHS.map((w) => `<option value="${w}"${w === v.line.w ? ' selected' : ''}>${w.toLocaleString('de-DE')} mm</option>`).join('')}</select></label></div>
      <div class="drw-row"><span>Verdeckte Kanten</span>
        <label class="drw-switch"><input type="checkbox" data-drw-hidden${v.hidden ? ' checked' : ''}${dis()} /><span>gestrichelt zeigen</span></label>
        ${v.hidden ? `<label class="drw-inline">Stärke <select data-drw-hiddenw${dis()}>${LINE_WIDTHS.map((w) => `<option value="${w}"${w === v.hiddenW ? ' selected' : ''}>${w.toLocaleString('de-DE')} mm</option>`).join('')}</select></label>` : ''}</div>`;
    const crop = `<p class="muted small">${o.readOnly ? 'Im Lesemodus nicht änderbar.' : 'An den blauen Griffen am Rahmen der Ansicht ziehen – was außerhalb liegt, wird abgeschnitten. Der Rest bleibt an seiner Stelle.'}</p>
      ${cropped ? `<div class="drw-actions"><button type="button" class="btn small" data-drw="crop-reset"${dis()}>⤢ Ganze Ansicht zeigen</button></div>` : ''}`;
    const cut = v.kind === 'section' ? sectionPanel(v)
      : `<p class="muted small">Schnittlinie in diese Ansicht legen – der Schnitt kommt als neue Ansicht aufs Blatt.</p>
        <div class="drw-seg"><button type="button" data-drw-cut="v" title="Senkrechte Schnittlinie in dieser Ansicht"${dis()}>│ senkrecht</button>
        <button type="button" data-drw-cut="h" title="Waagrechte Schnittlinie in dieser Ansicht"${dis()}>─ waagrecht</button></div>`;
    const colorMode = COLOR_MODES.find((x) => x.mode === (v.color ?? 'none'))?.label ?? '';
    // 0.262 (Basti): Name der Ansicht ändern und Bezeichnung ausblenden
    const naming = `<div class="drw-pad drw-vname">
        <label class="drw-field"><span>Name der Ansicht</span><input type="text" data-drw-vname value="${esc(v.name ?? '')}" placeholder="${esc(viewLabel(v.kind, v.section))}" maxlength="60"${dis()} /></label>
        <label class="drw-switch"><input type="checkbox" data-drw-vtitle${v.noTitle ? '' : ' checked'}${dis()} /><span>Bezeichnung unter der Ansicht zeigen</span></label>
      </div>`;
    return `${propHead(icon, titleOf(v), sub, out)}${quick}${naming}
      ${vis ? acc('view-elements', 'eye', 'Elemente', vis.badge, vis.body) : ''}
      ${acc('view-scale', 'scale', 'Maßstab & Lage', scaleText(scaleOf(v)), lage)}
      ${acc('view-look', 'pen', 'Linien & Beschriftung', LABEL_MODES.find((x) => x.mode === v.labels)?.label ?? '', look)}
      ${acc('view-color', 'palette', 'Einfärben', colorMode, colorPanel(v))}
      ${acc('view-psym', 'psym', 'Prozesssymbole', symShown(v) ? `${Object.keys(doc.symbols ?? {}).length}` : 'aus', `<label class="drw-switch"><input type="checkbox" data-drw-symview="${esc(v.id)}"${symShown(v) ? ' checked' : ''}${dis()} /><span>in dieser Ansicht zeigen</span></label>
        <p class="muted small">${o.readOnly ? '' : 'Symbol auf dem Blatt anfassen und ziehen = verschieben (bleibt zuerst senkrecht über der Maschine, seitlich ziehen löst es), Doppelklick = wieder automatisch. Mit Shift/Strg mehrere markieren und gemeinsam ziehen.'}</p>
        <div class="drw-actions"><button type="button" class="btn small" data-drw="psym-panel">Maschinen wählen, Abstand, Größe …</button>
        ${symShown(v) && !o.readOnly ? '<button type="button" class="btn small" data-drw-pick-labels="psym" title="Alle Prozesssymbole dieser Ansicht markieren – dann gemeinsam ziehen oder ausrichten">⬚ Alle markieren</button>' : ''}
        ${Object.keys(v.symAt ?? {}).length ? `<button type="button" class="btn small" data-drw="psym-reset"${dis()}>↺ Verschobene wieder automatisch</button>` : ''}</div>`)}
      ${acc('view-crop', 'crop', 'Ausschnitt', cropped ? 'zugeschnitten' : 'ganz', crop)}
      ${acc('view-cut', 'cut', v.kind === 'section' ? 'Schnitt' : 'Schnitt anlegen', v.kind === 'section' ? `${v.section!.letter}–${v.section!.letter}` : '', cut)}`;
  }

  /** 0.250: Beschriftung zu einer Kennung – Maschine (uid) oder Option („uid#Option“) */
  function markText(id: string, kind: 'tag' | 'pos'): string | undefined {
    const m = o.marks.get(id);
    if (m) return (kind === 'pos' ? m.pos : m.tag) || m.tag;
    const i = id.indexOf('#');
    return i < 0 ? undefined : o.marks.get(id.slice(0, i))?.opts?.find((x) => x.id === id)?.tag;
  }

  /** 0.221 Name eines Linien-Besitzers (Maschine oder Hintergrund); 0.320 mit Gruppe */
  function ownerLabel(uid: string): { text: string; sub: string; bg: boolean; grp: VisGroup } {
    const grp = visGroupOf(uid);
    // 0.338: gespiegeltes Element – Name wie das Original, Gruppe = Spiegelung
    if (grp.startsWith('mir:')) return { ...ownerLabel(uid.slice(grp.length + 1)), grp };
    const extra = o.ownerNames?.get(uid);
    if (grp === 'bg') return { text: extra ?? 'Hintergrund', sub: 'DWG/DXF', bg: true, grp };
    if (grp === 'cloud') return { text: extra ?? 'Punktwolke', sub: 'Scan-Schnitt', bg: true, grp };
    if (grp.startsWith('imp:')) return { text: extra ?? 'Teil', sub: '', bg: false, grp };
    if (grp !== 'mach') return { text: extra ?? groupTitle(grp), sub: '', bg: false, grp };
    const m = o.marks.get(uid);
    const name = o.bom.rows.find((r) => r.uid === uid)?.name ?? '';
    return { text: [m?.pos, m?.tag].filter(Boolean).join(' ') || name || uid, sub: m?.pos || m?.tag ? name : '', bg: false, grp };
  }

  /** Überschrift einer Gruppe unter „Elemente“ (0.338: Spiegelung mit ihrem Namen) */
  function groupTitle(grp: VisGroup): string {
    if (grp.startsWith('mir:')) return o.mirrorNames?.get(grp.slice(4)) ?? 'Spiegelung';
    if (grp.startsWith('imp:')) return o.ownerNames?.get(grp) ?? '3D-Import';
    return VIS_GROUPS[grp as FixedGroup];
  }
  /** 0.320 Zustand eines Elements in einer Ansicht: sichtbar, gläsern oder ausgeblendet */
  const visState = (v: SheetView, u: string): VisState => (v.off?.includes(u) ? 'off' : v.glass?.includes(u) ? 'glass' : 'show');
  function setVisState(v: SheetView, uids: string[], st: VisState) {
    const off = new Set(v.off ?? []), gl = new Set(v.glass ?? []);
    for (const u of uids) {
      off.delete(u); gl.delete(u);
      if (st === 'off') off.add(u);
      // Hintergründe sind flache Linien – sie verdecken nichts, gläsern ist dort wie sichtbar
      else if (st === 'glass' && !isFlat(u)) gl.add(u);
    }
    if (off.size) v.off = [...off]; else delete v.off;
    if (gl.size) v.glass = [...gl]; else delete v.glass;
  }
  /** 0.334 eigene Farbe setzen (null = entfernen) */
  function setTint(v: SheetView, uids: string[], c: string | null) {
    const t = { ...(v.tint ?? {}) };
    for (const u of uids) { if (c) t[u] = c; else delete t[u]; }
    if (Object.keys(t).length) v.tint = t; else delete v.tint;
    keepScroll(() => changed());
  }
  /** neu berechnen, wenn sich die Verdeckung geändert hat (bis dahin bleibt der alte Stand stehen) */
  function visChanged(v: SheetView) {
    keepScroll(() => changed());
    if (!proj.has(viewKey(v))) void computeViews([v]).then(() => { if (!closed) keepScroll(() => { drawSheet(); drawSide(); }); });
  }

  /** 0.221/0.222 Elemente dieser Ansicht ein-/ausblenden; 0.320 auch gläsern, gruppiert (Maschinen aufklappbar) */
  function visBody(v: SheetView): { badge: string; body: string } | null {
    const b = baseOf(v);
    if (!b) return null;
    // 0.356: Seite einer Spiegel-Variante, die diese Ansicht nicht zeigt, steht nicht in der Liste (Umschalter oben)
    const twinOff = new Set(twinOv(v).off);
    // 0.429: eingefärbte Zaunteile („fence:<id>~<Farbe>“) stehen nicht eigens in der Liste – sie folgen ihrem Zaun
    const uids = [...new Set(b.p.uids)].filter((u) => !twinOff.has(u) && !u.includes('~'));
    if (!uids.length) return null;
    const list = uids.map((u) => ({ u, ...ownerLabel(u) })).sort((a, c) => a.text.localeCompare(c.text, 'de', { numeric: true }));
    // Maschinen in Listen-Reihenfolge (wie Positionsliste)
    const order = new Map([...o.marks.keys()].map((u, i) => [u, i]));
    const shown = uids.filter((u) => visState(v, u) !== 'off').length;
    const glassN = uids.filter((u) => visState(v, u) === 'glass').length;
    const stBtns = (attr: string, cur: VisState | null, flat: boolean, what: string) => `<span class="drw-vst" role="group" aria-label="${esc(what)}">
        ${([['show', 'eye', 'Sichtbar'], ['glass', 'glass', 'Gläsern – Kanten dahinter gestrichelt sehen'], ['off', 'eye-off', 'Ausblenden – Kanten dahinter werden sichtbar']] as const)
          .filter(([st]) => !(flat && st === 'glass'))
          .map(([st, ic, t]) => `<button type="button" ${attr} data-st="${st}" class="${cur === st ? 'on' : ''}" title="${esc(`${what}: ${t}`)}" aria-pressed="${cur === st}"${dis()}>${ICONS[ic]}</button>`).join('')}</span>`;
    // 0.334 (Basti): Farbe je Element (und je Gruppe auf einmal)
    const colIn = (attr: string, c: string | undefined, what: string) => `<span class="drw-vcol${c ? ' set' : ''}">${colorPick(attr, c, { title: `${what}: Farbe in dieser Ansicht`, none: 'keine eigene Farbe', disabled: o.readOnly, cls: 'sm' })}</span>`;
    const row = (x: typeof list[number]) => {
      const st = visState(v, x.u);
      return `<div class="drw-vrow ${st}"><span class="drw-vis-t"><b>${esc(x.text)}</b> <span class="muted">${esc(x.sub)}</span></span>${colIn(`data-drw-vcol="${esc(x.u)}"`, v.tint?.[x.u], x.text)}${stBtns(`data-drw-vstate="${esc(x.u)}"`, st, x.bg, x.text)}</div>`;
    };
    // 0.338: nach den festen Gruppen je Spiegelung eine Gruppe (Reihenfolge wie im Spiegeln-Fenster)
    const mirGroups = [...new Set(list.map((x) => x.grp).filter((g) => g.startsWith('mir:')))]
      .sort((a, c) => [...(o.mirrorNames?.keys() ?? [])].indexOf(a.slice(4)) - [...(o.mirrorNames?.keys() ?? [])].indexOf(c.slice(4)));
    // 0.381: je 3D-Import eine Gruppe (Reihenfolge wie in der Positionsliste)
    const impOrder = [...(o.ownerNames?.keys() ?? [])];
    const impGroups = [...new Set(list.map((x) => x.grp).filter((g) => g.startsWith('imp:')))].sort((a, c) => impOrder.indexOf(a) - impOrder.indexOf(c));
    const groups = [...(Object.keys(VIS_GROUPS) as VisGroup[]), ...mirGroups, ...impGroups].map((grp) => {
      const items = list.filter((x) => x.grp === grp);
      const ord = (u: string) => order.get(grp === 'mach' ? u : u.slice(grp.length + 1)) ?? 1e9;
      if (grp === 'mach' || grp.startsWith('mir:')) items.sort((a, c) => ord(a.u) - ord(c.u) || a.text.localeCompare(c.text, 'de', { numeric: true }));
      if (!items.length) return '';
      const sts = new Set(items.map((x) => visState(v, x.u)));
      const all = sts.size === 1 ? [...sts][0] : null;
      const badge = `${items.filter((x) => visState(v, x.u) !== 'off').length} / ${items.length}`;
      const head = `<summary class="drw-vis-h"><span class="drw-vis-chev">${ICONS.chevron}</span><span class="drw-vis-ht"${grp.startsWith('mir:') ? ` title="${esc(`Spiegelung „${groupTitle(grp)}“ – gespiegelte Linie`)}"` : grp.startsWith('imp:') ? ` title="${esc(`3D-Import „${groupTitle(grp)}“ – ganze Datei auf einmal`)}"` : ''}>${esc(groupTitle(grp))}</span><span class="drw-acc-b">${badge}</span>
          ${(() => { const cs = new Set(items.map((x) => v.tint?.[x.u] ?? '')); const one = cs.size === 1 ? [...cs][0] : ''; return colIn(`data-drw-vgcol="${esc(grp)}"`, one || undefined, `Alle ${groupTitle(grp)}`); })()}
          ${stBtns(`data-drw-vgrp="${esc(grp)}"`, all, grp === 'bg' || grp === 'cloud', `Alle ${groupTitle(grp)}`)}</summary>`;
      const open = visOpen.has(grp) || (grp !== 'mach' && items.length <= 3);
      // 0.381 (Basti): 3D-Import – Teile nach Art (Stützen, Träger …), jede Art auf einmal oder je Teil
      if (grp.startsWith('imp:')) {
        const kinds = new Map<string, typeof items>();
        for (const x of items) { const k = o.ownerKinds?.get(x.u) || 'Bauteile'; (kinds.get(k) ?? kinds.set(k, []).get(k)!).push(x); }
        items.sort((a, c) => a.text.localeCompare(c.text, 'de', { numeric: true }));
        const subs = [...kinds.entries()].sort((a, c) => c[1].length - a[1].length || a[0].localeCompare(c[0], 'de')).map(([k, xs]) => {
          const key = `${grp}|${k}`;
          const kst = new Set(xs.map((x) => visState(v, x.u)));
          const kcs = new Set(xs.map((x) => v.tint?.[x.u] ?? ''));
          const kOpen = visOpen.has(key);
          xs.sort((a, c) => a.text.localeCompare(c.text, 'de', { numeric: true }));
          return `<details class="drw-vis-g drw-vis-sub" data-vis-grp="${esc(key)}" data-lazy${kOpen ? ' open' : ''}><summary class="drw-vis-h"><span class="drw-vis-chev">${ICONS.chevron}</span><span class="drw-vis-ht">${esc(k)}</span><span class="drw-acc-b">${xs.filter((x) => visState(v, x.u) !== 'off').length} / ${xs.length}</span>
            ${colIn(`data-drw-vgcol="${esc(key)}"`, kcs.size === 1 ? [...kcs][0] || undefined : undefined, `Alle ${k}`)}
            ${stBtns(`data-drw-vgrp="${esc(key)}"`, kst.size === 1 ? [...kst][0] : null, false, `Alle ${k}`)}</summary>
            <div class="drw-vis-list">${kOpen ? xs.slice(0, 400).map(row).join('') + (xs.length > 400 ? `<p class="muted small">… und ${xs.length - 400} weitere – für einzelne Teile bitte im 3D unter 3D-Import ⚙ ausblenden.</p>` : '') : ''}</div></details>`;
        }).join('');
        return `<details class="drw-vis-g" data-vis-grp="${grp}"${open ? ' open' : ''}>${head}<div class="drw-vis-list">${subs}</div></details>`;
      }
      return `<details class="drw-vis-g" data-vis-grp="${grp}"${open ? ' open' : ''}>${head}<div class="drw-vis-list">${items.map(row).join('')}</div></details>`;
    }).join('');
    return {
      badge: `${shown} / ${uids.length}${glassN ? ` · ${glassN} ◇` : ''}`,
      body: `<div class="drw-actions"><button type="button" class="btn small" data-drw="vis-all"${dis()}>Alle normal zeigen</button></div>
        ${twinPicker(v)}
        ${groups}
        <p class="muted small">${ICONS.eye} sichtbar · ${ICONS.glass} gläsern (was dahinter liegt, erscheint gestrichelt) · ${ICONS['eye-off']} ausgeblendet (Kanten darunter werden sichtbar). Gilt nur für diese Ansicht. Zeile einer Gruppe = alle auf einmal.</p>`,
    };
  }

  /** 0.356 (Basti): je Spiegel-Variante wählen, was diese Ansicht zeigt (wie 3D / Ursprung / Spiegelung / beide) */
  function twinPicker(v: SheetView): string {
    const sets = o.twins?.sets ?? [];
    if (!sets.length) return '';
    const in3d = (id: TwinShow) => TWIN_SHOWS.find((x) => x.id === id)?.label ?? '';
    return `<div class="drw-twins">${sets.map((t) => {
      const cur = v.twins?.[t.id];
      const b = (val: string, label: string, title: string) => `<button type="button" data-drw-twin="${esc(t.id)}" data-show="${val}" class="${(cur ?? '') === val ? 'on' : ''}" aria-pressed="${(cur ?? '') === val}" title="${esc(title)}"${dis()}>${esc(label)}</button>`;
      return `<div class="drw-twin"><span class="drw-twin-n" title="Spiegel-Variante">⇋ ${esc(twinSetName(sets, t.id))}</span>
        <span class="drw-seg" role="group" aria-label="${esc(`Spiegel-Variante ${twinSetName(sets, t.id)} in dieser Ansicht`)}">${b('', 'wie 3D', `Wie im 3D eingestellt (gerade: ${in3d(t.show)})`)}${TWIN_SHOWS.map((x) => b(x.id, x.label, `${x.title} – nur in dieser Ansicht`)).join('')}</span></div>`;
    }).join('')}</div>`;
  }

  /** 0.134: Lage, Blickrichtung und Buchstabe eines Schnitts */
  function sectionPanel(v: SheetView): string {
    const s = v.section!;
    const parent = pg().views.find((x) => x.id === s.parent);
    return `<p class="muted small">Schnittlinie in: ${esc(parent ? titleOf(parent) : '–')}. Zum Verschieben die Linie dort anfassen und ziehen.</p>
      <div class="drw-row"><span>Lage der Schnittebene (${s.axis.toUpperCase()} in mm)</span>
        <input type="number" step="10" data-drw-cutpos value="${Math.round(s.pos)}"${dis()} /></div>
      <div class="drw-row"><span>Schnitttiefe (mm hinter der Ebene)</span>
        <input type="number" step="100" min="0" data-drw-cutdepth value="${s.depth ? Math.round(s.depth) : ''}" placeholder="unbegrenzt"${dis()} />
        <p class="muted small">Nur was bis so weit hinter der Schnittebene liegt, wird gezeigt. Leer = alles bis zum Ende der Anlage. In der Ansicht mit der Schnittlinie ist die Grenze als dünne Linie eingezeichnet.</p></div>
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
          ${colorPick(`data-drw-pcol="${esc(uid)}"`, cur, { title: `Farbe ${m.pos} ${m.tag}`, none: 'schwarz (nicht eingefärbt)', disabled: o.readOnly })}</div>`;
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

  /** 0.135/0.222 Stückliste: Kopf, Schnellknöpfe, Abschnitte Spalten / Maschinen / freie Spalte / Darstellung */
  function bomPanel(): string {
    const c = pg().bom;
    if (!o.bom.rows.length) return `${propHead('bom', 'Stückliste', '')}<p class="muted small">Die Anlage hat noch keine Positionen.</p>`;
    if (!c) return `${propHead('bom', 'Stückliste', 'noch nicht auf dem Blatt')}<p class="muted small">Tabelle mit allen Positionen der Anlage – Spalten frei wählbar, dazu eine Spalte zum selbst Ausfüllen.</p>
      <div class="drw-actions"><button type="button" class="btn small" data-drw="bom-add"${dis()}>＋ Stückliste aufs Blatt</button></div>`;
    const b = bomInfo();
    const tb = titleRect(fmt());
    const onTitle = !!b && b.rect.x < tb.x + tb.w - 0.5 && tb.x < b.rect.x + b.rect.w - 0.5 && b.rect.y < tb.y + tb.h - 0.5 && tb.y < b.rect.y + b.rect.h - 0.5;
    const out = b ? !insideFrame(fmt(), b.outer) || onTitle : false;
    const cols = bomColumns(o.bom.fields);
    const lines = bomLines(o.bom.rows, c);
    const notes = c.cols.includes('note');
    const sub = !c.on ? 'ausgeblendet' : b ? `${lines.length} Zeilen · ${mmTxt(b.table.w)} × ${mmTxt(b.table.h)} mm${onTitle ? ' · liegt auf dem Schriftkopf' : out ? ' · ragt über den Rahmen' : ''}` : 'keine Spalte gewählt';
    const quick = `<div class="drw-quick">
      ${qb('data-drw="bom-auto"', 'magic', 'Platzieren', 'Wieder rechts über den Schriftkopf setzen')}
      ${qb('data-drw="bom-widths"', 'columns', 'Breiten auto', 'Alle Spalten wieder automatisch breit', { off: !Object.keys(c.widths).length })}
      ${qb('data-drw="bom-toggle"', c.on ? 'eye-off' : 'eye', c.on ? 'Ausblenden' : 'Zeigen', c.on ? 'Stückliste vom Blatt ausblenden (Einstellungen bleiben)' : 'Stückliste wieder aufs Blatt')}
    </div>`;
    const inCount = o.bom.rows.length - c.exclude.filter((u) => o.bom.rows.some((r) => r.uid === u)).length;
    const colsBody = `<div class="drw-checks">${cols.map((x) => `<label class="drw-chip"${x.hint ? ` title="${esc(x.hint)}"` : ''}><input type="checkbox" data-drw-bom-col="${esc(x.key)}"${c.cols.includes(x.key) ? ' checked' : ''}${dis()} /><span>${esc(x.key === 'note' ? `${c.noteTitle || 'Info'} (frei)` : x.label)}</span></label>`).join('')}</div>
      <p class="muted small">Spaltenbreite: auf dem Blatt die Trennlinie rechts neben der Spalte ziehen (Doppelklick = wieder automatisch).</p>`;
    const machBody = `<label class="drw-switch" title="Gleiche Maschinen (gleiche Maße und gleiches Zubehör) in eine Zeile mit Menge"><input type="checkbox" data-drw-bom-merge${c.merge ? ' checked' : ''}${dis()} /><span>gleiche Maschinen zusammenfassen</span></label>
      ${o.bom.rows.map((r) => { const off = c.exclude.includes(r.uid); return `<label class="drw-vis${off ? ' off' : ''}"><input type="checkbox" data-drw-bom-incl="${esc(r.uid)}"${off ? '' : ' checked'}${dis()} />
        <span class="drw-vis-eye">${ICONS[off ? 'eye-off' : 'eye']}</span><span class="drw-vis-t"><b>${esc(r.pos)}</b> ${esc(r.tag)} <span class="muted">${esc(r.name)}</span></span></label>`; }).join('')}`;
    const noteBody = notes ? `<label class="drw-field"><span>Überschrift</span><input type="text" data-drw-bom-notetitle value="${esc(c.noteTitle)}" placeholder="Info"${dis()} /></label>
      <div class="drw-notes">${lines.map((l) => `<label class="drw-note"><span><b>${esc(l.cells.pos)}</b> ${esc(l.cells.tag || l.cells.name)}</span>
        <input type="text" data-drw-bom-note="${esc(l.key)}" value="${esc(c.notes[l.key] ?? '')}"${dis()} /></label>`).join('')}</div>`
      : '<p class="muted small">Die freie Spalte ist aus. Unter „Spalten“ einschalten.</p>';
    const lookBody = `<div class="drw-row"><span>Schrifthöhe</span>${seg<number>('data-drw-bom-size', BOM_SIZES.map((x) => ({ v: x, label: `${x.toLocaleString('de-DE')} mm` })), c.size)}</div>
      <p class="muted small">Verschieben: Stückliste auf dem Blatt anfassen und ziehen.</p>`;
    return `${propHead('bom', 'Stückliste', sub, out)}${quick}
      ${acc('bom-cols', 'columns', 'Spalten', `${c.cols.length} gewählt`, colsBody)}
      ${acc('bom-machines', 'eye', 'Maschinen', `${inCount} / ${o.bom.rows.length}`, machBody)}
      ${acc('bom-notes', 'pen', `Freie Spalte „${c.noteTitle || 'Info'}“`, notes ? 'an' : 'aus', noteBody)}
      ${acc('bom-look', 'text', 'Schrift', `${c.size.toLocaleString('de-DE')} mm`, lookBody)}`;
  }

  /** 0.265 Admin: markierte Formen als Symbol in die Bibliothek */
  let symForm = false;
  const saveSymBtn = () => (!o.saveSymbol || o.readOnly ? '' : symForm
    ? `<div class="drw-pad drw-symform"><b>Als Symbol in die Bibliothek</b>
        <label class="drw-field"><span>Name</span><input type="text" data-drw-symname maxlength="60" placeholder="z. B. Absauganschluss" /></label>
        <label class="drw-field"><span>Gruppe</span><input type="text" data-drw-symgroup maxlength="40" placeholder="z. B. Elektro" list="drw-symgroups" />
          <datalist id="drw-symgroups">${[...new Set(library().map((x) => x.group).filter(Boolean))].map((g) => `<option value="${esc(g!)}"></option>`).join('')}</datalist></label>
        <div class="drw-actions"><button type="button" class="btn small" data-drw="sym-save">Abbrechen</button><button type="button" class="btn small accent" data-drw="sym-save-go">Speichern</button></div>
      </div>`
    : `<div class="drw-actions drw-pad"><button type="button" class="btn small" data-drw="sym-save" title="Markierte Formen als neues Symbol in die Bibliothek legen (nur Admin)">＋ Als Symbol in die Bibliothek</button></div>`);
  /** 0.265 markierte Formen als Symbol speichern (Größe wie gezeichnet) */
  async function saveAsSymbol() {
    const name = side.querySelector<HTMLInputElement>('[data-drw-symname]')?.value.trim() ?? '';
    const group = side.querySelector<HTMLInputElement>('[data-drw-symgroup]')?.value.trim() ?? '';
    if (!name) { note('Bitte einen Namen eingeben.', 'err'); side.querySelector<HTMLInputElement>('[data-drw-symname]')?.focus(); return; }
    const list = pickedShapes().flatMap((id) => { const sh = shapeList().find((x) => x.id === id); const g = sh && shapeSheet(sh); return sh && g ? [{ g, w: sh.w ?? shapeW(), dash: sh.dash, color: sh.color }] : []; });
    const sym = shapesToSymbol(list);
    if (!sym || !o.saveSymbol) return;
    const id = `u${Date.now().toString(36)}`;
    try {
      await o.saveSymbol({ id, name, ...(group ? { group } : {}), ...sym });
      symForm = false;
      note(`Symbol „${name}“ liegt jetzt in der Bibliothek`, 'ok');
      drawSide();
    } catch (e) { note(`Symbol nicht gespeichert: ${errorText(e)}`, 'err'); }
  }
  const symPv = (s: Pick<PlacedSymbol, 'svg' | 'vb' | 'w'>, px = 56) => {
    const h = symHeight(s);
    const box = Math.max(s.w, h) * 1.1;
    return `<svg class="drw-lib-pv" viewBox="${-box / 2} ${-box / 2} ${box} ${box}" width="${px}" height="${px}" aria-hidden="true">${symbolInner(s)}</svg>`;
  };
  /** 0.265 Bibliothek: Symbole suchen und aufs Blatt ziehen */
  function libPanel(): string {
    const q = libQuery.trim().toLowerCase();
    const list = library().filter((x) => !q || `${x.name} ${x.group ?? ''}`.toLowerCase().includes(q));
    const groups = new Map<string, DrawSymbol[]>();
    for (const x of list) { const g = x.group?.trim() || 'Ohne Gruppe'; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(x); }
    return `${propHead('lib', 'Bibliothek', `${library().length} Symbole`)}
      <div class="drw-pad">
        <input type="search" class="drw-lib-q" data-drw-libq value="${esc(libQuery)}" placeholder="Symbol suchen …" autocomplete="off" />
        <p class="muted small">${o.readOnly ? 'Im Lesemodus nicht änderbar.' : 'Symbol anfassen und aufs Blatt ziehen (rastet an Linienenden ein) – oder antippen, dann kommt es in die Mitte.'}</p>
      </div>
      ${[...groups].map(([g, xs]) => `<div class="drw-lib-grp"><div class="drw-lib-gt">${esc(g)}</div><div class="drw-lib-grid">
        ${xs.map((x) => `<button type="button" class="drw-lib-it" data-symlib="${esc(x.id)}" title="${esc(x.name)} – aufs Blatt ziehen"${dis()}>${symPv(x)}<span>${esc(x.name)}</span></button>`).join('')}
      </div></div>`).join('') || '<p class="muted small drw-pad">Nichts gefunden.</p>'}
      <p class="muted small drw-pad">Eigene Symbole legt der Admin unter Admin → Zeichnungssymbole an (SVG-Datei) – oder hier in der Zeichnung: Formen zeichnen, markieren, „Als Symbol in die Bibliothek“.</p>`;
  }
  function stampPanel(st: PlacedSymbol): string {
    const v = st.view ? pg().views.find((x) => x.id === st.view) : undefined;
    const lib = library().find((x) => x.id === st.sym);
    const rot = st.rot ?? 0;
    return `${propHead('lib', st.name, `${mmTxt(st.w)} × ${mmTxt(symHeight(st))} mm auf dem Blatt · ${v ? `in ${titleOf(v)}` : 'frei auf dem Blatt'}`)}
      <div class="drw-quick">${qb('data-drw="stamp-rot"', 'sh-rotate', '90° drehen', 'Um 90° gegen den Uhrzeigersinn drehen')}
        ${qb('data-drw="stamp-flip"', 'sh-mirror', 'Spiegeln', 'Links/rechts spiegeln')}
        ${qb('data-drw="stamp-copy"', 'sh-copy', 'Kopie', 'Noch einmal daneben einfügen')}
        ${qb('data-drw="pick-remove"', 'trash', 'Löschen', 'Symbol löschen (Entf)', { danger: true })}</div>
      <div class="drw-pad">
        <div class="drw-pad">${symPv(st, 96)}</div>
        <label class="drw-field"><span>Breite auf dem Blatt (mm)</span><input type="text" inputmode="decimal" data-drw-stamp-w value="${esc(String(st.w).replace('.', ','))}"${dis()} /></label>
        <label class="drw-field"><span>Drehung (Grad, gegen den Uhrzeigersinn)</span><input type="text" inputmode="decimal" data-drw-stamp-rot value="${esc(String(rot).replace('.', ','))}"${dis()} /></label>
        ${lib && lib.w !== st.w ? `<div class="drw-actions"><button type="button" class="btn small" data-drw="stamp-size0"${dis()}>↺ Größe wie in der Bibliothek (${mmTxt(lib.w)} mm)</button></div>` : ''}
        <p class="muted small">Anfassen und ziehen = verschieben.${v ? ' Gehört zur Ansicht und wandert mit ihr mit.' : ''}</p>
      </div>`;
  }
  /** 0.263 Linienart, Stärke und Farbe der markierten Formen */
  function shapeStyleBody(ids: string[]): string {
    const list = shapeList().filter((x) => ids.includes(x.id));
    const one = <T,>(f: (x: SheetShape) => T) => (list.every((x) => f(x) === f(list[0])) ? f(list[0]) : undefined);
    const w = one((x) => x.w ?? shapeW()), dash = one((x) => x.dash ?? 'solid'), col = one((x) => x.color ?? '');
    return `<div class="drw-pad">
      <div class="drw-row"><span>Linienart</span>${seg('data-drw-shp-dash', LINE_DASHES.map((x) => ({ v: x.dash, label: x.label })), dash ?? '~')}</div>
      <div class="drw-row"><span>Stärke (mm)</span>${seg<number>('data-drw-shp-w', LINE_WIDTHS.map((x) => ({ v: x, label: x.toLocaleString('de-DE') })), w ?? -1)}</div>
      <div class="drw-row"><span>Farbe</span>${colorPick('data-drw-shp-color', col || undefined, { title: 'Linienfarbe', none: 'Schwarz', disabled: o.readOnly })}</div>
    </div>`;
  }
  function shapePanel(sh: SheetShape): string {
    const v = sh.view ? pg().views.find((x) => x.id === sh.view) : undefined;
    const len = shapeTool.lengthOf(sh.id);
    const g = shapeSheet(sh);
    const extra = g?.kind === 'circle' || g?.kind === 'arc' ? ` · R ${mmTxt(g.r * (v ? scaleOf(v) : pg().scale))} mm` : '';
    const isRect = sh.kind === 'poly' && !!sh.closed && sh.pts.length === 4;
    return `${propHead(`sh-${isRect ? 'rect' : sh.kind}`, isRect ? 'Rechteck' : SHAPE_LABELS[sh.kind], `${sh.kind === 'circle' ? 'Umfang' : 'Länge'} ${mmTxt(len)} mm${extra} · ${v ? `in ${titleOf(v)}` : 'frei auf dem Blatt'}`)}
      <div class="drw-quick">${(['move', 'copy', 'rotate', 'mirror'] as ShapeToolKind[]).map((t) => qb(`data-drw-shp="${t}"`, `sh-${t}`, shapeTool.label(t), SHP_TIPS[t])).join('')}
        ${qb('data-drw="pick-remove"', 'trash', 'Löschen', 'Form löschen (Entf)', { danger: true })}</div>
      ${shapeStyleBody([sh.id])}${saveSymBtn()}
      <p class="muted small drw-pad">${v ? 'Gehört zur Ansicht und wandert mit ihr mit.' : ''} Anfassen und ziehen = verschieben, Pfeiltasten = 1 mm (mit Shift 10 mm).</p>`;
  }
  function textPanel(t: FreeText): string {
    return `${propHead('text', 'Text', `${t.size.toLocaleString('de-DE')} mm${t.bold ? ' · fett' : ''}`)}
      <div class="drw-quick">${qb('data-drw="text-remove"', 'trash', 'Entfernen', 'Text vom Blatt nehmen', { danger: true })}</div>
      <div class="drw-pad">
        <textarea rows="3" data-drw-text-value${dis()}>${esc(t.text)}</textarea>
        <div class="drw-row"><span>Schrifthöhe (mm)</span>${seg<number>('data-drw-text-size', TEXT_SIZES.map((s) => ({ v: s, label: `${s.toLocaleString('de-DE')}` })), t.size)}</div>
        <label class="drw-switch"><input type="checkbox" data-drw-text-bold${t.bold ? ' checked' : ''}${dis()} /><span>fett</span></label>
        <p class="muted small">Verschieben: Text auf dem Blatt anfassen und ziehen.</p>
      </div>`;
  }

  // ---------- 0.245 Einheit und Vor-/Nachzeichen der Maße ----------
  /** Maße, für die die Einstellungen gelten: das markierte bzw. alle markierten Maße */
  const dimTargets = (): SheetDim[] => picked.filter((x) => x.type === 'dim').flatMap((x) => dimList().filter((d) => d.id === x.id));
  const unitLabel = (u?: DimUnit) => u ?? 'mm';
  const decLabel = (n: number) => (n < 0 ? 'auto' : n === 0 ? '0' : `0,${'0'.repeat(n)}`);
  /** gemeinsamer Wert aller Maße (undefined = verschieden) */
  function common<K extends keyof DimFmt>(ds: SheetDim[], k: K): DimFmt[K] | '~' {
    const vals = new Set(ds.map((d) => JSON.stringify(d.fmt?.[k] ?? null)));
    if (vals.size !== 1) return '~';
    return (ds[0]?.fmt?.[k] ?? undefined) as DimFmt[K];
  }
  function setFmt(ds: SheetDim[], k: keyof DimFmt, val: unknown) {
    for (const d of ds) {
      const f: DimFmt = { ...(d.fmt ?? {}) };
      if (val === undefined || val === '' || val === null) delete f[k]; else (f as Record<string, unknown>)[k] = val;
      if (Object.keys(f).length) d.fmt = f; else delete d.fmt;
    }
  }
  /** Abschnitte Vorzeichen und Einheit (für ein oder mehrere Maße) */
  function dimFmtBody(ds: SheetDim[]): string {
    const std = doc.dimFmt ?? {};
    const pre = common(ds, 'pre'), suf = common(ds, 'suf'), paren = common(ds, 'paren');
    const unit = common(ds, 'unit'), dec = common(ds, 'dec'), su = common(ds, 'showUnit');
    const chip = (attr: string, v: string, label: string, title: string, on: boolean) =>
      `<button type="button" class="drw-sym${on ? ' on' : ''}" ${attr}="${esc(v)}" title="${esc(title)}" aria-pressed="${on}"${dis()}>${esc(label)}</button>`;
    const preBody = `<div class="drw-syms">${chip('data-drw-dim-pre', '', 'ohne', 'kein Vorzeichen', !pre)}${DIM_PREFIXES.map((x) => chip('data-drw-dim-pre', x.v, x.v, x.title, pre === x.v)).join('')}</div>
      <label class="drw-field"><span>Vorzeichen (frei)</span><input type="text" data-drw-dim-pretext value="${esc(pre === '~' ? '' : pre ?? '')}" placeholder="${pre === '~' ? 'verschieden' : 'z. B. Ø'}" maxlength="20"${dis()} /></label>
      <div class="drw-syms">${chip('data-drw-dim-suf', '', 'ohne', 'kein Nachzeichen', !suf)}${DIM_SUFFIXES.map((x) => chip('data-drw-dim-suf', x.v, x.v.trim(), x.title, suf === x.v)).join('')}</div>
      <label class="drw-field"><span>Nachzeichen (frei, z. B. ±0,5 oder H7)</span><input type="text" data-drw-dim-suftext value="${esc(suf === '~' ? '' : suf ?? '')}" placeholder="${suf === '~' ? 'verschieden' : 'z. B. ±0,5'}" maxlength="30"${dis()} /></label>
      <label class="drw-switch" title="Hilfsmaß nach DIN EN ISO 129-1: Maßzahl in Klammern"><input type="checkbox" data-drw-dim-paren${paren === true ? ' checked' : ''}${dis()} /><span>Hilfsmaß (in Klammern)</span></label>`;
    const stdU = `Std. (${unitLabel(std.unit)})`;
    const unitBody = `<div class="drw-row"><span>Einheit</span>${seg<string>('data-drw-dim-unit', [{ v: '', label: stdU, title: 'wie in „Einheit“ oben für alle Maße eingestellt' }, ...DIM_UNITS.map((x) => ({ v: x.unit, label: x.unit }))], unit === '~' ? '~' : unit ?? '')}</div>
      <div class="drw-row"><span>Nachkommastellen</span>${seg<string>('data-drw-dim-dec', [{ v: '', label: 'Std.', title: `wie für alle Maße (${decLabel(std.dec ?? -1)})` }, ...DIM_DECS.map((n) => ({ v: String(n), label: decLabel(n), title: n < 0 ? 'so viele wie nötig' : `${n} Stellen` }))], dec === '~' ? '~' : dec === undefined ? '' : String(dec))}</div>
      <div class="drw-row"><span>Einheit im Maßtext</span>${seg<string>('data-drw-dim-su', [{ v: '', label: `Std. (${std.showUnit ? 'mit' : 'ohne'})` }, { v: '1', label: 'mit' }, { v: '0', label: 'ohne' }], su === '~' ? '~' : su === undefined ? '' : su ? '1' : '0')}</div>`;
    const ownU = [unit, dec, su].filter((x) => x !== undefined).length;
    return acc('dim-sym', 'dim', 'Vor- und Nachzeichen', [pre !== '~' ? pre : '', suf !== '~' ? suf?.trim() : '', paren === true ? '( )' : ''].filter(Boolean).join(' ') || 'ohne', preBody)
      + acc('dim-unit', 'scale', 'Einheit', ownU ? 'eigene' : `Std. ${unitLabel(std.unit)}`, unitBody);
  }
  /** zentral: Standard für alle Maße der Zeichnung */
  function dimFmtPanel(): string {
    const f = doc.dimFmt ?? {};
    const all = doc.pages.flatMap((p) => p.dims ?? []);
    const own = all.filter((d) => d.fmt && (d.fmt.unit !== undefined || d.fmt.dec !== undefined || d.fmt.showUnit !== undefined)).length;
    const ex = [800, 1250, 12500.5].map((v) => dimLabel({ value: v, fmt: f })).join(' · ');
    return `${propHead('scale', 'Einheit der Maße', 'Standard für alle Maße · alle Blätter')}
      <div class="drw-pad">
        <div class="drw-row"><span>Einheit</span>${seg<string>('data-drw-dfmt-unit', DIM_UNITS.map((x) => ({ v: x.unit, label: x.unit })), f.unit ?? 'mm')}</div>
        <div class="drw-row"><span>Nachkommastellen</span>${seg<string>('data-drw-dfmt-dec', DIM_DECS.map((n) => ({ v: String(n), label: decLabel(n), title: n < 0 ? 'so viele wie nötig (mm: ganze Zahl, cm: bis 2, m: bis 3 Stellen)' : `immer ${n} Stellen` })), String(f.dec ?? -1))}</div>
        <label class="drw-switch"><input type="checkbox" data-drw-dfmt-su${f.showUnit ? ' checked' : ''}${dis()} /><span>Einheit hinter die Maßzahl schreiben</span></label>
        <p class="muted small">Beispiel: ${esc(ex)}</p>
        ${own ? `<p class="muted small">${own} Maß${own === 1 ? ' hat' : 'e haben'} eine eigene Einheit.</p><div class="drw-actions"><button type="button" class="btn small" data-drw="dfmt-reset"${dis()}>Alle Maße auf diesen Standard</button></div>` : ''}
        <p class="muted small">Vorzeichen wie Ø, R oder □: Maß antippen (oder mehrere markieren) → „Vor- und Nachzeichen“.</p>
      </div>`;
  }

  /** 0.227 Eigenschaften eines Maßes */
  function dimPanel(d: SheetDim): string {
    const abs = dimAbs(d);
    const val = abs ? dimValueText(abs.value, abs.fmt) : '–';
    const v = d.view ? pg().views.find((x) => x.id === d.view) : undefined;
    return `${propHead('dim', 'Maß', `${abs ? dimLabel(abs) : '–'} · ${v ? `${titleOf(v)} ${scaleText(scaleOf(v))}` : `frei auf dem Blatt ${scaleText(pg().scale)}`}`)}
      <div class="drw-quick">${qb('data-drw="dim-remove"', 'trash', 'Entfernen', 'Maß löschen (Entf)', { danger: true })}
        ${qb('data-drw="dim-auto"', 'dim', 'Neues Maß', 'Weiteres Maß setzen')}</div>
      <div class="drw-pad">
        <div class="drw-row"><span>Richtung</span>${seg<DimKind>('data-drw-dim-kind', DIM_KINDS.map((x) => ({ v: x.kind, label: x.label, title: x.title })), d.kind)}</div>
        <label class="drw-field"><span>Text (leer = Maßzahl; &lt;&gt; steht für die Maßzahl, z. B. „ca. &lt;&gt;“)</span>
          <input type="text" data-drw-dim-text value="${esc(d.text ?? '')}" placeholder="${esc(val)}"${dis()} /></label>
        <div class="drw-row"><span>Schrifthöhe (mm)</span>${seg<number>('data-drw-dim-size', DIM_SIZES.map((x) => ({ v: x, label: x.toLocaleString('de-DE') })), d.size ?? 3.5)}</div>
      </div>
      ${dimFmtBody([d])}
      <p class="muted small drw-pad">Maßlinie verschieben: Maß auf dem Blatt anfassen und ziehen. Die Maßzahl kommt aus dem Modell (Maßstab der Ansicht) und stimmt auch nach dem Ändern des Maßstabs.</p>`;
  }

  /**
   * 0.237 (Basti): Auswahllisten (Format, Maßstab, Größe, Stärke …) klappten sofort wieder zu, weil Leiste/Eigenschaften
   * neu gebaut wurden, während die Liste offen war. Solange eine Liste den Fokus hat, wird nur vorgemerkt und beim Verlassen nachgeholt.
   */
  const uiLater = { ribbon: false, side: false };
  function openSelectIn(box: HTMLElement): boolean {
    const a = host.document.activeElement;
    return !!a && a.tagName === 'SELECT' && box.contains(a);
  }
  // halb verdeckte Liste in der waagrecht scrollbaren Leiste erst ganz zeigen – Scrollen bei offener Liste schließt sie
  el.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'SELECT') t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, true);
  el.addEventListener('focusout', (e) => {
    if ((e.target as HTMLElement).tagName !== 'SELECT' || (!uiLater.ribbon && !uiLater.side)) return;
    raf(() => { if (closed) return; if (uiLater.side) drawSide(); else if (uiLater.ribbon) drawRibbon(); });
  });

  /** 0.138 Menüleiste oben wie im CAD: Gruppen mit Icons (Datei, Blatt, Ansichten, Einfügen, Bearbeiten) */
  function drawRibbon() {
    // 0.237: offene Auswahlliste nicht unter der Maus wegbauen (sonst klappt sie sofort wieder zu)
    if (openSelectIn(ribbon)) { uiLater.ribbon = true; return; }
    uiLater.ribbon = false;
    const f = fmt();
    const box = topBox();
    const used = new Map(pg().views.filter((v) => v.kind !== 'section').map((v) => [v.kind, v]));
    const one = picked.length === 1 ? picked[0] : null;
    const sv = one?.type === 'view' ? pg().views.find((v) => v.id === one.id) : undefined;
    const btn = (attrs: string, icon: string, label: string, title: string, opt: { on?: boolean; off?: boolean; edit?: boolean; cls?: string; ic?: string } = {}) =>
      `<button type="button" class="drw-rb${opt.on ? ' on' : ''}${opt.cls ? ` ${opt.cls}` : ''}"${opt.ic ? ` style="--tone0:${opt.ic}"` : ''} ${attrs} title="${esc(title)}" aria-label="${esc(label)}"${opt.on ? ' aria-pressed="true"' : ''}${opt.off || (opt.edit !== false && o.readOnly) ? ' disabled' : ''}><span class="drw-ic">${ICONS[icon] ?? ''}</span><span class="drw-lb">${esc(label)}</span></button>`;
    // 0.295 (Basti): jede Gruppe der Menüleiste hat ihre eigene Farbe (siehe CSS-Block 0.295)
    const tone = (label: string) => ({ Datei: 'docs', Blatt: 'fit', Ansichten: 'view', Einfügen: 'refs', Bemaßen: 'measure', Zeichnen: 'build', Ändern: 'edit', Bearbeiten: 'undo' } as Record<string, string>)[label] ?? 'accent';
    const group = (label: string, inner: string) => `<div class="drw-grp" data-tone="${tone(label)}" role="group" aria-label="${esc(label)}"><div class="drw-grp-body">${inner}</div><div class="drw-grp-label">${esc(label)}</div></div>`;
    ribbon.innerHTML = [
      group('Datei', btn('data-drw="pdf"', 'pdf', 'PDF', 'Alle Blätter als PDF herunterladen', { edit: false, cls: 'drw-primary', ic: '#7c3aed' })
        + btn('data-drw="print"', 'print', 'Drucken', 'Zeichnung drucken (Strg + P)', { edit: false, on: !!printPop, ic: '#7c3aed' })
        + btn('data-drw="fit"', 'fit', 'Ganzes Blatt', 'Ganzes Blatt zeigen', { edit: false, ic: '#4f46e5' })),
      group('Blatt', `<div class="drw-grp-col">
          <div class="drw-pages" role="tablist" aria-label="Blätter">${doc.pages.map((_, i) => `<button type="button" data-drw-page="${i}" aria-pressed="${i === pageIdx}" title="Blatt ${i + 1} zeigen">${i + 1}</button>`).join('')}
            <button type="button" data-drw="page-add" title="Weiteres Blatt anlegen"${dis()}>＋</button>
            ${doc.pages.length > 1 ? `<button type="button" class="drw-page-x" data-drw="page-remove" title="Blatt ${pageIdx + 1} entfernen"${dis()}>✕</button>` : ''}</div>
          <div class="drw-rb-row">
            <label class="drw-sel"><span>Format</span><select data-drw-format title="Format"${dis()}>${SHEET_FORMATS.map((x) => `<option value="${x.id}"${x.id === f.id ? ' selected' : ''}>${esc(x.id)}</option>`).join('')}</select></label>
            <label class="drw-sel"><span>Maßstab</span><select data-drw-scalesel title="Maßstab des Blatts (gilt für Ansichten ohne eigenen Maßstab)"${dis()}>${SCALES.map((x) => `<option value="${x}"${x === pg().scale ? ' selected' : ''}>${scaleText(x)}</option>`).join('')}</select></label>
          </div></div>`
        + btn('data-drw="best"', 'scale', 'Maßstab passend', 'Größten Maßstab wählen, bei dem die Draufsicht auf dieses Blatt passt', { off: !box })
        + btn('data-drw="suggest"', 'magic', 'Vorschlag', 'Kleinstes Blatt, auf das die Anlage mindestens 1:100 passt', { off: !box })),
      group('Ansichten', VIEW_KINDS.map((k) => {
        const v = used.get(k.kind);
        const short = { top: 'Oben', right: 'Rechts', left: 'Links', front: 'Vorne', back: 'Hinten' }[k.kind];
        return v ? btn(`data-drw-pick-view="${esc(v.id)}"`, `v-${k.kind}`, short, `${k.label} – auf dem Blatt (antippen = einstellen)`, { on: sv?.id === v.id, edit: false })
          : btn(`data-drw-add-view="${k.kind}"`, `v-${k.kind}`, short, `＋ ${k.label} aufs Blatt (${k.hint})`, { off: false, cls: 'drw-new' });
      }).join('') + btn('data-drw="recalc"', 'recalc', 'Neu berechnen', 'Linien neu aus dem 3D-Modell berechnen', { edit: false })),
      group('Einfügen', btn('data-drw="add-text"', 'text', 'Text', 'Freitext aufs Blatt setzen')
        + btn(pg().bom ? 'data-drw="bom-pick"' : 'data-drw="bom-add"', 'bom', 'Stückliste', pg().bom ? (pg().bom!.on ? 'Stückliste einstellen' : 'Stückliste ist ausgeblendet – antippen = wieder aufs Blatt') : 'Stückliste aufs Blatt', { on: one?.type === 'bom', off: !o.bom.rows.length, edit: !!pg().bom ? false : undefined })
        + btn('data-drw="lib-panel"', 'lib', 'Bibliothek', 'Symbol-Bibliothek: Symbole aufs Blatt ziehen', { on: panel === 'lib' })
        + btn('data-drw="psym-panel"', 'psym', 'Prozess\u00adsymbole', 'Prozesssymbole: so kommt der Stamm aus der Maschine (aus dem Schnittbild der Animation)', { on: panel === 'psym', edit: false })
        + btn('data-drw="title-panel"', 'title', 'Schriftkopf', 'Schriftkopf bearbeiten', { on: panel === 'title', edit: false, ic: '#0ea5e9' })),
      // 0.227 Bemaßung
      group('Bemaßen', btn('data-drw="dim-auto"', 'dim', 'Maß', 'Maß setzen: 2 Punkte anklicken (rastet an Linienenden, Mitten und Linien ein), dann Maßlinie hinziehen – waagrecht oder senkrecht, je nachdem wohin du ziehst', { on: dimTool?.mode === 'auto', ic: '#ca8a04' })
        + btn('data-drw="dim-a"', 'dim-a', 'Schräg', 'Schräges Maß: direkter Abstand zweier Punkte', { on: dimTool?.mode === 'a', ic: '#ca8a04' })
        + btn('data-drw="dim-overall"', 'dim-all', 'Gesamtmaße', sv ? `Länge und Breite der Maschinen in „${titleOf(sv)}“ bemaßen (ohne Hintergründe)` : 'Erst eine Ansicht antippen – dann Länge und Breite bemaßen', { off: !sv, ic: '#ca8a04' })
        + btn('data-drw="dimfmt-panel"', 'dim-unit', `Einheit ${doc.dimFmt?.unit ?? 'mm'}`, 'Einheit und Nachkommastellen für alle Maße einstellen', { on: panel === 'dimfmt', edit: false, ic: '#ca8a04' })),
      // 0.263 (Basti): eigene Formen zeichnen und ändern
      // kleine Knöpfe in drei Zeilen (spart Breite in der Leiste)
      group('Zeichnen', DRAW_TOOLS.map((t) => btn(`data-drw-shp="${t}"`, `sh-${t}`, shapeTool.label(t), SHP_TIPS[t], { on: shapeTool.active() === t, cls: 'drw-rb-sm' })).join('')).replace('class="drw-grp"', 'class="drw-grp drw-grp-sm"'),
      group('Ändern', (['move', 'copy', 'rotate', 'scale', 'mirror', 'offset', 'trim'] as ShapeToolKind[]).map((t) => btn(`data-drw-shp="${t}"`, `sh-${t}`, shapeTool.label(t), SHP_TIPS[t], { on: shapeTool.active() === t, cls: 'drw-rb-sm' })).join('')).replace('class="drw-grp"', 'class="drw-grp drw-grp-sm"'),
      // 0.222 Kontext-Gruppe: nur wenn eine Ansicht bzw. die Stückliste markiert ist
      ...(sv ? [group(`Ansicht: ${titleOf(sv)}`, btn('data-drw-acc="view-elements"', 'eye', 'Elemente', 'Maschinen und Hintergründe in dieser Ansicht ein-/ausblenden', { edit: false })
        + btn('data-drw-acc="view-crop"', 'crop', 'Ausschnitt', 'Ansicht zuschneiden (blaue Griffe am Rahmen)', { edit: false })
        + btn('data-drw-acc="view-look"', 'pen', 'Linien', 'Linienart, Stärke, verdeckte Kanten, Beschriftung', { edit: false })
        + btn('data-drw-acc="view-color"', 'palette', 'Farben', 'Einfärben nach Bereich oder je Position', { edit: false })
        + (sv.kind !== 'section' ? btn('data-drw-cut="v"', 'cut', 'Schnitt', 'Senkrechte Schnittlinie in diese Ansicht legen') : ''))
        .replace('class="drw-grp"', 'class="drw-grp drw-ctx"')] : []),
      ...(one?.type === 'bom' && pg().bom ? [group('Stückliste', btn('data-drw-acc="bom-cols"', 'columns', 'Spalten', 'Spalten wählen', { edit: false })
        + btn('data-drw-acc="bom-machines"', 'eye', 'Maschinen', 'Maschinen in der Stückliste ein-/ausblenden', { edit: false })
        + btn('data-drw-acc="bom-notes"', 'pen', 'Freie Spalte', 'Freie Spalte ausfüllen', { edit: false }))
        .replace('class="drw-grp"', 'class="drw-grp drw-ctx"')] : []),
      group('Bearbeiten', btn('data-drw="undo"', 'undo', 'Zurück', 'Rückgängig (Strg+Z)', { off: !undoStack.length })
        + btn('data-drw="redo"', 'redo', 'Vor', 'Wiederholen (Strg+Y)', { off: !redoStack.length })
        + btn('data-drw="box-mode"', 'boxsel', 'Rahmen', 'Rahmenauswahl (Taste B, vor allem für Touch): nach rechts aufziehen = nur was ganz drin liegt, nach links = alles, was der Rahmen berührt. Mit der Maus geht das auch ohne Knopf auf leerem Blatt.', { on: boxMode, edit: false })
        + btn('data-drw="pick-all"', 'all', 'Alles', 'Alles auf dem Blatt markieren (Strg+A)', { edit: false })
        // 0.451 (Basti): alle Kurzzeichen bzw. alle Prozesssymbole des Blatts auf einen Klick
        + btn('data-drw="pick-marks"', 'tags', 'Alle Kurz\u00adzeichen', 'Alle Kurzzeichen auf diesem Blatt markieren – dann gemeinsam ziehen oder ausrichten')
        + btn('data-drw="pick-psyms"', 'psym', 'Alle Prozess\u00adsymbole', 'Alle Prozesssymbole auf diesem Blatt markieren – dann gemeinsam ziehen oder ausrichten')
        + btn('data-drw="pick-remove"', 'trash', 'Löschen', 'Markiertes löschen (Entf)', { off: !picked.length, cls: 'drw-rb-del' })),
    ].join('');
  }

  /** 0.266 ein markiertes Kurzzeichen bzw. Prozesssymbol: Bezugslinie, zurück, Hinweis zum gemeinsamen Ziehen */
  function labelPanel(x: NonNullable<Sel>): string {
    const [vid, uid] = labelOf(x);
    const v = pg().views.find((w) => w.id === vid);
    if (!v) return '';
    const isSym = x.type === 'psym';
    const name = (markText(uid, isSym || v.labels !== 'pos' ? 'tag' : 'pos') || uid).replace(/\s*\n\s*/g, ' ');
    const moved = !!(isSym ? v.symAt : v.markAt)?.[uid];
    const key = isSym ? `sym:${uid}` : uid;
    return `${propHead(isSym ? 'psym' : 'pen', `${isSym ? 'Prozesssymbol' : 'Kurzzeichen'} ${name}`, titleOf(v))}
      <div class="drw-pad">
        ${moved ? `<label class="drw-switch"><input type="checkbox" data-drw-leader="${esc(key)}" data-vid="${esc(vid)}"${v.noLeader?.includes(key) ? '' : ' checked'}${doc.noLeaders ? ' disabled' : dis()} /><span>Bezugslinie zeigen</span></label>
          ${doc.noLeaders ? '<p class="muted small">Alle Bezugslinien sind aus (Ansicht → Linien & Beschriftung).</p>' : ''}
          <div class="drw-actions"><button type="button" class="btn small" data-drw="label-reset"${dis()}>↺ Wieder automatisch</button></div>`
        : '<p class="muted small">Steht an der automatischen Lage.</p>'}
        <p class="muted small">Mehrere gemeinsam verschieben: mit <b>Shift</b> oder <b>Strg</b> weitere Kurzzeichen und Symbole anklicken (oder einen Rahmen ziehen), dann eins davon ziehen. Pfeiltasten gehen auch.</p>
        ${isSym ? '<p class="muted small">Ein Symbol bleibt beim Ziehen zuerst senkrecht über seiner Maschine. Erst wenn man deutlich seitlich zieht, löst es sich und ist frei.</p>' : ''}
      </div>`;
  }
  /** Eigenschaften rechts: was markiert ist (Ansicht, Text, Stückliste, mehrere) oder der Schriftkopf; sonst ausgeblendet */
  function drawSide() {
    drawRibbon();
    if (openSelectIn(side)) { uiLater.side = true; return; }
    uiLater.side = false;
    const one = picked.length === 1 ? picked[0] : null;
    const sv = one?.type === 'view' ? pg().views.find((v) => v.id === one.id) : undefined;
    const st = one?.type === 'text' ? pg().texts.find((t) => t.id === one.id) : undefined;
    const sd = one?.type === 'dim' ? dimList().find((t) => t.id === one.id) : undefined;
    const ssh = one?.type === 'shape' ? shapeList().find((t) => t.id === one.id) : undefined;
    const sst = one?.type === 'stamp' ? stampList().find((t) => t.id === one.id) : undefined;
    let html = '';
    if (picked.length > 1) {
      html = `${propHead('all', `${picked.length} Elemente markiert`, [['view', 'Ansicht(en)'], ['text', 'Text(e)'], ['dim', 'Maß(e)'], ['shape', 'Form(en)'], ['stamp', 'Symbol(e)'], ['psym', 'Prozesssymbol(e)'], ['mark', 'Kurzzeichen'], ['bom', 'Stückliste']].map(([t, l]) => { const n = picked.filter((x) => x.type === t).length; return n ? `${n} ${l}` : ''; }).filter(Boolean).join(' · '))}
        <div class="drw-quick">${qb('data-drw="pick-none"', 'close', 'Aufheben', 'Markierung aufheben (Esc)', { edit: false })}
          ${picked.some((x) => x.type !== 'psym' && x.type !== 'mark') ? qb('data-drw="pick-remove"', 'trash', 'Löschen', 'Markiertes löschen (Entf)', { danger: true }) : ''}</div>
        <p class="muted small drw-pad">Gemeinsam verschieben: eins davon anfassen und ziehen, oder Pfeiltasten (mit Shift 10 mm).</p>
        ${pickedLabels().length > 1 ? `<p class="muted small drw-pad"><b>Kurzzeichen / Prozesssymbole ausrichten</b> (${pickedLabels().length} markiert):</p>
          <div class="drw-quick">${qb('data-drw-align="top"', 'al-top', 'Oben', 'Alle auf eine Höhe – an der obersten ausrichten')}${qb('data-drw-align="bottom"', 'al-bottom', 'Unten', 'Alle auf eine Höhe – an der untersten ausrichten')}
          ${qb('data-drw-align="left"', 'al-left', 'Links', 'Alle untereinander – an der linken ausrichten')}${qb('data-drw-align="right"', 'al-right', 'Rechts', 'Alle untereinander – an der rechten ausrichten')}
          ${pickedLabels().length > 2 ? qb('data-drw-align="dist"', 'al-dist', 'Verteilen', 'Gleiche Abstände zwischen dem ersten und dem letzten') : ''}</div>` : ''}
        ${dimTargets().length > 1 ? `<p class="muted small drw-pad">Gilt für alle ${dimTargets().length} markierten Maße:</p>${dimFmtBody(dimTargets())}` : ''}
        ${pickedShapes().length ? `<div class="drw-quick">${(['move', 'copy', 'rotate', 'scale', 'mirror'] as ShapeToolKind[]).map((t) => qb(`data-drw-shp="${t}"`, `sh-${t}`, shapeTool.label(t), SHP_TIPS[t])).join('')}</div>
          <p class="muted small drw-pad">Gilt für alle ${pickedShapes().length} markierten Formen:</p>${shapeStyleBody(pickedShapes())}${saveSymBtn()}` : ''}`;
    } else if (sv) html = viewPanel(sv);
    else if (st) html = textPanel(st);
    else if (sd) html = dimPanel(sd);
    else if (ssh) html = shapePanel(ssh);
    else if (sst) html = stampPanel(sst);
    else if (one?.type === 'psym' || one?.type === 'mark') html = labelPanel(one);
    else if (one?.type === 'bom' && pg().bom) html = bomPanel();
    else if (panel === 'psym') html = psymPanel();
    else if (panel === 'dimfmt') html = dimFmtPanel();
    else if (panel === 'lib') html = libPanel();
    else if (panel === 'title') {
      const field = (x: (typeof TITLE_FIELDS)[number]) => `<label class="drw-field"><span>${esc(x.label)}</span>
          <input type="text" data-drw-title="${x.key}" value="${esc(doc.title[x.key] ?? '')}" placeholder="${esc(o.autoTitle[x.key] ?? '')}"${dis()} /></label>`;
      html = `${propHead('title', 'Schriftkopf', 'gilt für alle Blätter')}
        <p class="muted small drw-pad">Leer lassen = automatisch aus den Verkaufs-Infos (grau angezeigt).</p>
        <div class="drw-pad">${TITLE_FIELDS.map(field).join('')}</div>`;
    }
    side.hidden = !html;
    side.innerHTML = html ? `<button type="button" class="drw-side-x" data-drw="side-close" title="Leiste schließen (Esc)" aria-label="Leiste schließen">✕</button>${html}` : '';
    // 0.476: die Leiste liegt über dem Blatt – das Blatt springt nicht mehr, wenn sie auf- oder zugeht
  }

  // ---------- 0.263 Rückgängig / Wiederholen (ganze Zeichnung, je Änderung ein Stand) ----------
  const undoStack: string[] = [];
  const redoStack: string[] = [];
  let lastState = '';
  const stateOf = () => JSON.stringify({ ...doc, updatedAt: 0 });
  function remember() {
    const now = stateOf();
    if (!lastState) { lastState = now; return; }
    if (now === lastState) return;
    undoStack.push(lastState);
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
    lastState = now;
  }
  function restore(state: string) {
    const page = pg().id;
    const d = normalizeDrawing(JSON.parse(state), doc.id);
    if (!d) return;
    doc = d;
    lastState = state;
    const i = doc.pages.findIndex((x) => x.id === page);
    pageIdx = i >= 0 ? i : Math.min(pageIdx, doc.pages.length - 1);
    sel = null; picked = [];
    if (shapeTool.active()) shapeTool.stop();
    geoCache.clear(); baseCache.clear();
    drawSheet(); drawSide();
    dirty = true; clearTimeout(saveTimer); saveTimer = window.setTimeout(save, 600);
    status.textContent = 'Änderungen …'; status.dataset.s = 'busy';
    const missing = pg().views.filter((v) => !proj.has(viewKey(v)));
    if (missing.length) void computeViews(missing).then(() => { if (!closed) { drawSheet(); drawSide(); } });
  }
  function undo() {
    if (o.readOnly || !undoStack.length) return;
    redoStack.push(lastState || stateOf());
    restore(undoStack.pop()!);
    note('Rückgängig');
  }
  function redo() {
    if (o.readOnly || !redoStack.length) return;
    undoStack.push(lastState || stateOf());
    restore(redoStack.pop()!);
    note('Wiederholt');
  }

  // ---------- Speichern ----------
  let saveTimer = 0;
  let dirty = false;
  function changed(redrawSide = true) {
    drawSheet();
    if (redrawSide) drawSide();
    saveLater();
  }
  /** 0.247 nur speichern (Blatt ist schon aktuell) */
  function saveLater() {
    if (o.readOnly) return;
    remember();
    dirty = true;
    status.textContent = 'Änderungen …'; status.dataset.s = 'busy';
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 600);
  }
  async function save() {
    if (!dirty || o.readOnly) return;
    dirty = false;
    try { await saveDrawing(doc); if (!closed) { status.textContent = 'Gespeichert'; status.dataset.s = 'ok'; } }
    catch (e) { status.textContent = 'Nicht gespeichert'; status.dataset.s = 'err'; note(`Zeichnung nicht gespeichert: ${errorText(e)}`, 'err'); }
  }

  const curView = () => (sel?.type === 'view' ? pg().views.find((v) => v.id === sel!.id) : undefined);
  const curText = () => (sel?.type === 'text' ? pg().texts.find((t) => t.id === sel!.id) : undefined);
  function select(s: Sel) { pick(s ? [s] : []); }

  /** Ansicht an ihren jetzigen (automatischen) Platz festschreiben, damit andere sie nicht verschieben */
  /** 0.221 Ausschnitt setzen; der Inhalt bleibt dabei an seiner Stelle auf dem Blatt */
  function setCrop(v: SheetView, crop: ModelBox | undefined) {
    const before = geometry(v);
    pinCenters();
    if (crop) v.crop = { ...crop }; else delete v.crop;
    const after = geometry(v);
    if (!before || !after || v.x === null || v.y === null) return;
    const k = scaleOf(v);
    v.x += ((after.box.minX + after.box.maxX) - (before.box.minX + before.box.maxX)) / 2 / k;
    v.y -= ((after.box.minY + after.box.maxY) - (before.box.minY + before.box.maxY)) / 2 / k;
  }
  function pinCenters() {
    const cs = centers();
    for (const v of pg().views) if (v.x === null || v.y === null) { const c = cs.get(v.id)!; v.x = c.x; v.y = c.y; }
  }

  // ---------- Bedienung ----------
  bindColorPicks(el);
  el.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    // 0.237: gewählt → Liste loslassen, damit Leiste/Eigenschaften gleich den neuen Stand zeigen
    if (t.tagName === 'SELECT') t.blur();
    const v = curView();
    if (t.matches('[data-drw-format]')) { pg().format = t.value; changed(); fitCam(); }
    else if (t.matches('[data-drw-scalesel]')) { pg().scale = Number(t.value); geoCache.clear(); changed(); }
    else if (v && t.matches('[data-drw-linew]')) { v.line = { ...v.line, w: Number(t.value) }; changed(); }
    else if (v && t.matches('[data-drw-hiddenw]')) { v.hiddenW = Number(t.value); changed(); }
    else if (v && t.matches('[data-drw-hidden]')) { v.hidden = t.checked; changed(); }
    else if (v && t.matches('[data-drw-vcol]')) setTint(v, [t.dataset.drwVcol!], t.value || null);
    else if (v && t.matches('[data-drw-vgcol]')) setTint(v, [...new Set(baseOf(v)?.p.uids ?? [])].filter((u) => inVisGroup(u, t.dataset.drwVgcol!, o.ownerKinds)), t.value || null);
    // 0.335 gemeinsame Farbauswahl
    else if (t.matches('[data-drw-pcol]')) {
      const u = t.dataset.drwPcol!;
      if (t.value) doc.colors[u] = t.value; else delete doc.colors[u];
      const keep = side.querySelector('.drw-pcols')?.scrollTop ?? 0;
      const sideScroll = side.scrollTop;
      changed();
      side.scrollTop = sideScroll;
      const pc = side.querySelector('.drw-pcols'); if (pc) pc.scrollTop = keep;
    }
    else if (t.matches('[data-drw-psym-col]')) { for (const c of symTargets(t.dataset.drwPsymCol!)) { if (!t.value) delete c.color; else c.color = t.value; } keepScroll(() => changed()); }
    else if (t.matches('[data-drw-shp-color]')) {
      for (const id of pickedShapes()) { const sh = shapeList().find((x) => x.id === id); if (sh) { if (t.value) sh.color = t.value; else delete sh.color; } }
      keepScroll(() => changed());
    }
    else if (v && t.matches('[data-drw-vname]')) { const n = t.value.trim(); if (n && n !== viewLabel(v.kind, v.section)) v.name = n; else delete v.name; keepScroll(() => changed()); }
    else if (t.matches('[data-drw-stamp-w], [data-drw-stamp-rot]')) {
      const st = sel?.type === 'stamp' ? stampList().find((x) => x.id === sel!.id) : undefined;
      const n = Number(t.value.replace(',', '.'));
      if (st && Number.isFinite(n)) {
        if (t.matches('[data-drw-stamp-w]')) { if (n > 0.5) st.w = Math.min(500, Math.round(n * 10) / 10); }
        else { const r = ((Math.round(n * 10) / 10) % 360 + 360) % 360; if (r) st.rot = r; else delete st.rot; }
        keepScroll(() => changed());
      }
    }
    else if (v && t.matches('[data-drw-vtitle]')) { if (t.checked) delete v.noTitle; else v.noTitle = true; keepScroll(() => changed()); }
    else if (t.matches('[data-drw-leaders]')) { if (t.checked) delete doc.noLeaders; else doc.noLeaders = true; keepScroll(() => changed()); }
    else if (t.matches('[data-drw-leader]')) {
      const lv = t.dataset.vid ? pg().views.find((w) => w.id === t.dataset.vid) : v;
      if (lv) { setLeader(lv, t.dataset.drwLeader!, t.checked); keepScroll(() => changed()); }
    }
    else if (v && t.matches('[data-drw-legend]')) { v.legend = t.checked; changed(false); }
    else if (v?.section && t.matches('[data-drw-cutdepth]')) { const n = Math.round(Number(t.value)); if (t.value.trim() && Number.isFinite(n) && n > 0) v.section.depth = n; else delete v.section.depth; void recomputeSection(v); }
    else if (v?.section && t.matches('[data-drw-cutpos]')) { const n = Number(t.value); if (Number.isFinite(n)) { v.section.pos = n; void recomputeSection(v); } }
    else if (v?.section && t.matches('[data-drw-cutletter]')) { v.section.letter = t.value.trim().toUpperCase() || v.section.letter; changed(); }
    else if (t.matches('[data-drw-dim-paren]')) { setFmt(dimTargets(), 'paren', t.checked || undefined); keepScroll(() => changed()); }
    else if (t.matches('[data-drw-dfmt-su]')) { const f: DimFmt = { ...(doc.dimFmt ?? {}) }; if (t.checked) f.showUnit = true; else delete f.showUnit; if (Object.keys(f).length) doc.dimFmt = f; else delete doc.dimFmt; keepScroll(() => changed()); }
    else if (t.matches('[data-drw-dim-pretext], [data-drw-dim-suftext]')) keepScroll(() => changed());
    else if (t.matches('[data-drw-bom-on]') && pg().bom) { pg().bom!.on = t.checked; if (!t.checked && sel?.type === 'bom') sel = null; changed(); }
    else if (t.matches('[data-drw-bom-col]') && pg().bom) {
      const k = t.dataset.drwBomCol!;
      pg().bom!.cols = t.checked ? [...pg().bom!.cols.filter((x) => x !== k), k] : pg().bom!.cols.filter((x) => x !== k);
      keepScroll(() => changed());
    }
    else if (t.matches('[data-drw-bom-incl]') && pg().bom) {
      const u = t.dataset.drwBomIncl!, ex = pg().bom!.exclude.filter((x) => x !== u);
      pg().bom!.exclude = t.checked ? ex : [...ex, u];
      keepScroll(() => changed());
    }
    else if (t.matches('[data-drw-psym-on]')) { setSymOn([t.dataset.drwPsymOn!], t.checked); keepScroll(() => changed()); }
    else if (t.matches('[data-drw-psym-allon]')) {
      setSymOn([...(o.procSyms?.syms ?? new Map())].filter(([, x]) => x.active).map(([u]) => u), t.checked);
      keepScroll(() => changed());
    }
    else if (t.matches('[data-drw-psym-ownon]')) {
      const c = doc.symbols?.[t.dataset.drwPsymOwnon!];
      if (c) { if (t.checked) { delete c.zAbs; Object.assign(c, symAll(), { own: true, at: 'top' }); } else delete c.own; keepScroll(() => changed()); }
    }
    else if (t.matches('[data-drw-symview]')) {
      const sv = allViews().find((x) => x.id === t.dataset.drwSymview);
      if (sv) { sv.sym = t.checked; delete sv.noSym; keepScroll(() => changed()); }
    }
    else if (t.matches('[data-drw-psym-zabs]')) {
      // Umschalten ohne Sprung: Lage über der höchsten Maschine bleibt gleich
      const top = Math.round(symTopMax());
      for (const c of symTargets(t.dataset.drwPsymZabs!)) {
        if (t.checked && !c.zAbs) { c.z = Math.ceil((top + c.z) / 100) * 100; c.zAbs = true; }
        else if (!t.checked && c.zAbs) { c.z = Math.max(0, c.z - top); delete c.zAbs; }
      }
      keepScroll(() => changed());
    }
    else if (t.matches('[data-drw-psym-num]')) {
      const n = Number(t.value.replace(',', '.'));
      if (Number.isFinite(n)) { const k = t.dataset.drwPsymNum as 'x' | 'y' | 'z'; for (const c of symTargets(t.dataset.uid!)) c[k] = n; symChanged(); }
    }
    else if (t.matches('[data-drw-psym-size]')) {
      const n = Number(t.value.replace(',', '.'));
      if (Number.isFinite(n)) { for (const c of symTargets(t.dataset.uid!)) c.size = Math.min(100, Math.max(3, n)); symChanged(); }
    }
    else if (t.matches('[data-drw-bom-merge]') && pg().bom) { pg().bom!.merge = t.checked; keepScroll(() => changed()); }
    else if (t.matches('[data-drw-text-bold]')) { const ft = curText(); if (ft) { ft.bold = t.checked; changed(false); } }
  });
  let inputTimer = 0;
  el.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    // 0.265 Bibliothek durchsuchen (nur die Liste neu, Suchfeld behält den Fokus)
    if (t.matches('[data-drw-libq]')) {
      libQuery = t.value;
      const pos = t.selectionStart;
      drawSide();
      const n = side.querySelector<HTMLInputElement>('[data-drw-libq]');
      if (n) { n.focus(); if (pos !== null) n.setSelectionRange(pos, pos); }
      return;
    }
    if (t.matches('[data-drw-title]')) {
      const k = t.dataset.drwTitle!;
      if (t.value.trim()) doc.title[k] = t.value; else delete doc.title[k];
    } else if (t.matches('[data-drw-bom-note]') && pg().bom) {
      const k = t.dataset.drwBomNote!;
      if (t.value.trim()) pg().bom!.notes[k] = t.value; else delete pg().bom!.notes[k];
    } else if (t.matches('[data-drw-psym-num], [data-drw-psym-size]')) {
      // 0.235: Prozesssymbole wandern schon beim Tippen mit
      const n = Number(t.value.replace(',', '.'));
      if (t.value.trim() === '' || !Number.isFinite(n)) return;
      for (const c of symTargets(t.dataset.uid!)) {
        if (t.dataset.drwPsymNum) c[t.dataset.drwPsymNum as 'x' | 'y' | 'z'] = n; else c.size = Math.min(100, Math.max(3, n));
      }
      symChanged();
      return;
    } else if (t.matches('[data-drw-bom-notetitle]') && pg().bom) {
      pg().bom!.noteTitle = t.value;
    } else if (t.matches('[data-drw-dim-pretext], [data-drw-dim-suftext]')) {
      // 0.245 Maß wandert beim Tippen mit; Eigenschaften erst beim Verlassen neu (Fokus bleibt)
      setFmt(dimTargets(), t.matches('[data-drw-dim-pretext]') ? 'pre' : 'suf', t.value);
    } else if (t.matches('[data-drw-dim-text]')) {
      const d = sel?.type === 'dim' ? dimList().find((x) => x.id === sel!.id) : undefined;
      if (!d) return;
      if (t.value.trim()) d.text = t.value; else delete d.text;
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
    if (d.drwScale) { pg().scale = Number(d.drwScale); geoCache.clear(); changed(); return; }
    if (d.drwRot && v) {
      const was = rotOf(v);
      v.rot = d.drwRot === '90' ? 90 : 0; v.x = v.y = null;
      // 0.227 Maße der Ansicht mitdrehen (Punkte sind Welt-mm in der Lage der Ansicht)
      if (was !== v.rot) for (const dm of dimList()) if (dm.view === v.id) {
        const turn = (q: P2): P2 => (v.rot === 90 ? { x: q.y, y: -q.x } : { x: -q.y, y: q.x });
        dm.a = turn(dm.a); dm.b = turn(dm.b);
        if (dm.kind !== 'a') dm.kind = dm.kind === 'h' ? 'v' : 'h';
      }
      // ausgerichtete Ansichten neu nach europäischer Projektion setzen (Richtungen haben sich gedreht)
      for (const w of pg().views) if (w.align?.to === v.id) { delete w.align; placeEuropean(w); }
      changed(); return;
    }
    if (d.drwVscale !== undefined && v) { if (d.drwVscale) v.scale = Number(d.drwVscale); else delete v.scale; keepScroll(() => changed()); return; }
    // 0.356 Spiegel-Variante in dieser Ansicht
    if (d.drwTwin && v && d.show !== undefined) {
      e.preventDefault();
      const t = { ...(v.twins ?? {}) };
      if (d.show) t[d.drwTwin] = d.show as TwinShow; else delete t[d.drwTwin];
      if (Object.keys(t).length) v.twins = t; else delete v.twins;
      visChanged(v);
      return;
    }
    // 0.320 sichtbar / gläsern / ausgeblendet – je Element oder ganze Gruppe
    if ((d.drwVstate || d.drwVgrp) && v && d.st) {
      e.preventDefault();
      const uids = d.drwVstate ? [d.drwVstate] : [...new Set(baseOf(v)?.p.uids ?? [])].filter((u) => inVisGroup(u, d.drwVgrp!, o.ownerKinds));
      setVisState(v, uids, d.st as VisState);
      visChanged(v);
      return;
    }
    if (d.drwPage !== undefined) { void gotoPage(Number(d.drwPage)); return; }
    if (d.drwLabels && v) { v.labels = d.drwLabels as SheetView['labels']; changed(); return; }
    if (d.drwAlign) { if (!o.readOnly) alignLabels(d.drwAlign as 'top'); return; }
    if (d.drwPickLabels && v) { pickLabelsOf(v, d.drwPickLabels as 'mark'); return; }
    if (d.drwCut && v) { void addSection(v, d.drwCut === 'v'); return; }
    if (d.drwAcc) { openAcc(d.drwAcc); return; }
    if (d.drwPsymRow) {
      const u = d.drwPsymRow;
      if (!doc.symbols?.[u]) { if (o.readOnly) return; setSymOn([u], true); psymOpen.add(u); psymFocus = u; keepScroll(() => changed()); return; }
      psymFocus = u;
      const det = side.querySelector<HTMLDetailsElement>(`[data-psym-own="${CSS.escape(u)}"]`);
      if (det) det.open = !det.open;
      side.querySelectorAll('[data-psym-row]').forEach((r) => r.classList.toggle('focus', r.getAttribute('data-psym-row') === u));
      return;
    }
    if (d.drwColor && v) { v.color = d.drwColor as SheetView['color']; changed(); return; }
    // 0.418 (Basti): nur Außenkontur je Element – beim ersten Einschalten gleich je Position einfärben
    if (d.drwEdges && v) {
      if (d.drwEdges === 'outline') { v.edges = 'outline'; if (!v.color || v.color === 'none') v.color = 'pos'; } else delete v.edges;
      visChanged(v);
      return;
    }
    if (d.drwDash && v) { v.line = { ...v.line, dash: d.drwDash as SheetView['line']['dash'] }; changed(); return; }
    if (d.drwBomSize && pg().bom) { pg().bom!.size = Number(d.drwBomSize); keepScroll(() => changed()); return; }
    // 0.245 Einheit, Vor-/Nachzeichen
    if (d.drwDimPre !== undefined || d.drwDimSuf !== undefined || d.drwDimUnit !== undefined || d.drwDimDec !== undefined || d.drwDimSu !== undefined) {
      const ds = dimTargets();
      if (!ds.length) return;
      if (d.drwDimPre !== undefined) setFmt(ds, 'pre', d.drwDimPre);
      else if (d.drwDimSuf !== undefined) setFmt(ds, 'suf', d.drwDimSuf);
      else if (d.drwDimUnit !== undefined) setFmt(ds, 'unit', d.drwDimUnit as DimUnit | '');
      else if (d.drwDimDec !== undefined) setFmt(ds, 'dec', d.drwDimDec === '' ? undefined : Number(d.drwDimDec));
      else setFmt(ds, 'showUnit', d.drwDimSu === '' ? undefined : d.drwDimSu === '1');
      keepScroll(() => changed());
      // ± braucht noch den Wert: gleich ins Feld springen
      if (d.drwDimSuf === ' ±') raf(() => { const i = side.querySelector<HTMLInputElement>('[data-drw-dim-suftext]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
      return;
    }
    if (d.drwDfmtUnit !== undefined || d.drwDfmtDec !== undefined) {
      const f: DimFmt = { ...(doc.dimFmt ?? {}) };
      if (d.drwDfmtUnit !== undefined) { if (d.drwDfmtUnit === 'mm') delete f.unit; else f.unit = d.drwDfmtUnit as DimUnit; }
      else { const n = Number(d.drwDfmtDec); if (n < 0) delete f.dec; else f.dec = n; }
      if (Object.keys(f).length) doc.dimFmt = f; else delete doc.dimFmt;
      keepScroll(() => changed());
      return;
    }
    if (d.drwDimKind || d.drwDimSize) {
      const dm = sel?.type === 'dim' ? dimList().find((x) => x.id === sel!.id) : undefined;
      if (!dm) return;
      if (d.drwDimSize) { if (Number(d.drwDimSize) === 3.5) delete dm.size; else dm.size = Number(d.drwDimSize); }
      else if (d.drwDimKind !== dm.kind) {
        // Maßlinie bleibt etwa, wo sie war
        const abs = dimAbs(dm);
        const kind = d.drwDimKind as DimKind;
        if (abs) { const sh = dimShape(abs); dm.off = Math.round(dimOffAt(kind, abs.a, abs.b, { x: (sh.p1.x + sh.p2.x) / 2, y: (sh.p1.y + sh.p2.y) / 2 }) * 2) / 2; }
        dm.kind = kind;
      }
      keepScroll(() => changed());
      return;
    }
    if (d.drwTextSize) { const ft = curText(); if (ft) { ft.size = Number(d.drwTextSize); changed(); } return; }
    if (d.drwPickView) { select({ type: 'view', id: d.drwPickView }); return; }
    if (d.drwPickText) { select({ type: 'text', id: d.drwPickText }); return; }
    if (d.drwAddView) { void addView(d.drwAddView as ViewKind); return; }
    if (d.drwShp) { setShapeTool(d.drwShp as ShapeToolKind); return; }
    if (d.drw && shapeTool.action(d.drw)) return;
    if (d.drwShpW || d.drwShpDash) {
      for (const id of pickedShapes()) {
        const sh = shapeList().find((x) => x.id === id);
        if (!sh) continue;
        if (d.drwShpW) sh.w = Number(d.drwShpW);
        if (d.drwShpDash) { if (d.drwShpDash === 'solid') delete sh.dash; else sh.dash = d.drwShpDash as SheetShape['dash']; }
      }
      keepScroll(() => changed());
      return;
    }
    const box = topBox();
    switch (d.drw) {
      case 'close': close(); break;
      case 'undock': undock(); break;
      case 'dock': dock(); break;
      case 'fit': fitCam(); break;
      case 'ribbon-toggle': setCompact(!el.classList.contains('compact')); break;
      case 'pdf': void pdf(b); break;
      case 'print': togglePrintPop(); break;
      case 'best': if (box) { pg().scale = bestScale(fmt(), box); changed(); } break;
      case 'suggest': if (box) { Object.assign(pg(), suggestSheet(box)); pg().views.forEach((x) => { x.x = x.y = null; }); changed(); fitCam(); } break;
      case 'crop-reset': if (v) { setCrop(v, undefined); changed(); } break;
      case 'label-reset': if (sel && (sel.type === 'psym' || sel.type === 'mark')) { setLabelOff(sel, { x: 0, y: 0 }); keepScroll(() => changed()); } break;
      case 'marks-reset': if (v) { delete v.markAt; delete v.noLeader; keepScroll(() => changed()); } break;
      case 'vis-all': if (v) { delete v.off; delete v.glass; visChanged(v); } break;
      case 'view-auto': if (v) {
        pinOthers(v.id);
        delete v.align;
        if (!placeEuropean(v, v.section?.parent)) { v.x = v.y = null; const c = centers().get(v.id)!; v.x = c.x; v.y = c.y; }
        changed();
      } break;
      case 'align-on': if (v) {
        pinCenters();
        if (placeEuropean(v, v.section?.parent)) changed();
        else note('Keine passende Ansicht zum Ausrichten auf diesem Blatt (europäische Projektion).');
      } break;
      case 'align-off': if (v) { const c = centers().get(v.id)!; v.x = c.x; v.y = c.y; delete v.align; changed(); } break;
      case 'view-remove': if (v) {
        const gone = pg().views.filter((x) => x === v || x.section?.parent === v.id);
        for (const x of gone) releaseAligned(x.id);
        pg().views = pg().views.filter((x) => !gone.includes(x));
        if (pg().dims) pg().dims = pg().dims!.filter((x) => !gone.some((g) => g.id === x.view));
        sel = null; changed();
      } break;
      case 'page-add': {
        const cur = pg();
        doc.pages.push(newPage(newId('p', doc.pages), cur.format, cur.scale));
        void gotoPage(doc.pages.length - 1, true);
      } break;
      case 'page-remove': if (doc.pages.length > 1 && host.confirm(`Blatt ${pageIdx + 1} mit allen Ansichten und Texten entfernen?`)) {
        doc.pages.splice(pageIdx, 1);
        void gotoPage(Math.max(0, pageIdx - 1), true);
      } break;
      case 'bom-toggle': if (pg().bom) { pg().bom!.on = !pg().bom!.on; keepScroll(() => changed()); drawRibbon(); } break;
      case 'bom-widths': if (pg().bom) { pg().bom!.widths = {}; keepScroll(() => changed()); } break;
      case 'cut-flip': if (v?.section) { v.section.dir = v.section.dir === 1 ? -1 : 1; void recomputeSection(v); } break;
      case 'recalc': proj.clear(); geoCache.clear(); void computeAll(); break;
      case 'add-text': addText(); break;
      case 'psym-reset': { const v = curView(); if (v) { delete v.symAt; if (v.noLeader) { v.noLeader = v.noLeader.filter((k) => !k.startsWith('sym:')); if (!v.noLeader.length) delete v.noLeader; } keepScroll(() => changed()); } break; }
      case 'dim-auto': setDimTool(dimTool?.mode === 'auto' ? null : 'auto'); break;
      case 'dim-a': setDimTool(dimTool?.mode === 'a' ? null : 'a'); break;
      case 'dim-stop': setDimTool(null); break;
      case 'dim-overall': if (v) overallDims(v); break;
      case 'dim-remove': if (sel?.type === 'dim' && pg().dims) { const id = sel.id; pg().dims = pg().dims!.filter((x) => x.id !== id); sel = null; picked = []; changed(); } break;
      case 'bom-pick': if (pg().bom) { if (!pg().bom!.on) { pg().bom!.on = true; pick([{ type: 'bom', id: '1' }]); changed(); drawRibbon(); } else pick([{ type: 'bom', id: '1' }]); } break;
      case 'lib-panel': panel = panel === 'lib' ? null : 'lib'; sel = null; picked = []; markSel(); drawSide(); break;
      case 'title-panel': panel = panel === 'title' ? null : 'title'; sel = null; picked = []; markSel(); drawSide(); break;
      case 'psym-reset': doc.symAll = { ...PROC_SYM_DEFAULT }; keepScroll(() => changed()); break;
      case 'psym-panel': if (!psymSeen) { psymSeen = true; ['psym-all', 'psym-views', 'psym-machines'].forEach((k) => accOpen.add(k)); } panel = panel === 'psym' ? null : 'psym'; sel = null; picked = []; markSel(); drawSide(); break;
      case 'panel-close': panel = null; pick([]); break;
      case 'dimfmt-panel': panel = panel === 'dimfmt' ? null : 'dimfmt'; sel = null; picked = []; markSel(); drawSide(); break;
      case 'dfmt-reset': for (const p of doc.pages) for (const dm of p.dims ?? []) { setFmt([dm], 'unit', undefined); setFmt([dm], 'dec', undefined); setFmt([dm], 'showUnit', undefined); } keepScroll(() => changed()); break;
      case 'stamp-rot': case 'stamp-flip': case 'stamp-copy': case 'stamp-size0': {
        const st = sel?.type === 'stamp' ? stampList().find((x) => x.id === sel!.id) : undefined;
        if (!st) break;
        if (d.drw === 'stamp-rot') { const r = ((st.rot ?? 0) + 90) % 360; if (r) st.rot = r; else delete st.rot; }
        else if (d.drw === 'stamp-flip') { if (st.flip) delete st.flip; else st.flip = true; }
        else if (d.drw === 'stamp-size0') { const lib = library().find((x) => x.id === st.sym); if (lib) st.w = lib.w; }
        else {
          const c = stampAt(st);
          if (c) { const cp = placeStamp({ id: st.sym, name: st.name, svg: st.svg, vb: st.vb, w: st.w }, { x: c.x + st.w + 2, y: c.y }, st.view); if (st.rot) cp.rot = st.rot; if (st.flip) cp.flip = true; sel = { type: 'stamp', id: cp.id }; picked = [sel]; }
        }
        keepScroll(() => changed());
        break;
      }
      case 'sym-save': symForm = !symForm; keepScroll(() => drawSide()); if (symForm) raf(() => side.querySelector<HTMLInputElement>('[data-drw-symname]')?.focus()); break;
      case 'sym-save-go': void saveAsSymbol(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'pick-all': pick(items().map((x) => x.it)); break;
      case 'box-mode': setBoxMode(!boxMode); break;
      case 'pick-none': pick([]); break;
      case 'side-close': panel = null; sel = null; picked = []; markSel(); drawSide(); break;
      case 'pick-marks': case 'pick-psyms': {
        const type = d.drw === 'pick-marks' ? 'mark' : 'psym';
        const list = items().map((x) => x.it).filter((x) => x.type === type);
        if (!list.length) note(type === 'mark' ? 'Auf diesem Blatt stehen keine Kurzzeichen (Ansicht → Beschriftung je Maschine).' : 'Auf diesem Blatt stehen keine Prozesssymbole.');
        else { pick(list); drawRibbon(); }
        break;
      }
      case 'pick-remove': removePicked(); break;
      case 'bom-add': pinCenters(); pg().bom = newBomCfg(); sel = { type: 'bom', id: '1' }; keepScroll(() => changed()); break;
      case 'bom-auto': if (pg().bom) { pinCenters(); pg().bom!.x = pg().bom!.y = null; changed(); } break;
      case 'colors-reset': doc.colors = {}; changed(); break;
      case 'colors-area': {
        const next: Record<string, string> = {};
        for (const [uid, m] of o.marks) if (m.area) next[uid] = m.area.color;
        doc.colors = next; changed(); break;
      }
      case 'text-remove': { const ft = curText(); if (ft) { pg().texts = pg().texts.filter((x) => x !== ft); sel = null; changed(); } break; }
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
    for (const x of pg().views) if (x.id !== id && (x.x === null || x.y === null)) { const c = cs.get(x.id)!; x.x = c.x; x.y = c.y; }
  }

  /** 0.134: Schnitt in Ansicht `parent` anlegen – senkrechte oder waagrechte Linie durch die Mitte */
  async function addSection(parent: SheetView, vertical: boolean) {
    const g = geometry(parent);
    if (!g) return;
    const ax = sheetAxes(viewBase(parent.kind, parent.section), rotOf(parent));
    const n = vertical ? ax.r : ax.u;
    const { axis, sign } = axisOf(n);
    const mid = vertical ? (g.box.minX + g.box.maxX) / 2 : (g.box.minY + g.box.maxY) / 2;
    const letters = pg().views.flatMap((x) => (x.section ? [x.section.letter] : []));
    const section: SectionDef = { axis, pos: Math.round(sign * mid / 10) * 10, dir: sign, letter: nextLetter(letters), parent: parent.id };
    pinCenters();
    const v = newView('section', newId('v', allViews()), fmt());
    v.section = section;
    v.line = { ...parent.line }; v.hiddenW = parent.hiddenW; v.color = parent.color; v.labels = parent.labels;
    if (parent.edges) v.edges = parent.edges;
    pg().views.push(v);
    sel = { type: 'view', id: v.id };
    await computeViews([v]);
    if (closed) return;
    // 0.136 Schnittansicht nach europäischer Projektion neben die Ansicht mit der Schnittlinie
    if (!placeEuropean(v, parent.id)) {
      v.x = v.y = null;
      const c = centers().get(v.id)!;
      v.x = c.x; v.y = c.y;
    }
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
    const v = newView(kind, newId('v', allViews()), fmt());
    // gleiche Linien wie die erste Ansicht
    if (pg().views[0]) { v.line = { ...pg().views[0].line }; v.hiddenW = pg().views[0].hiddenW; }
    pg().views.push(v);
    sel = { type: 'view', id: v.id };
    if (!proj.has(viewKey(v))) await computeViews([v]);
    if (closed) return;
    // 0.136 europäische Projektion: neben eine passende Ansicht und daran ausrichten; sonst freier Platz
    if (!placeEuropean(v)) {
      v.x = v.y = null;
      const c = centers().get(v.id)!;
      v.x = c.x; v.y = c.y;
    }
    changed();
  }

  /** 0.136 Blatt wechseln (fehlende Ansichten berechnen) */
  async function gotoPage(i: number, save = false) {
    pageIdx = Math.max(0, Math.min(i, doc.pages.length - 1));
    sel = null; picked = [];
    if (dimTool) { dimTool = { mode: dimTool.mode }; dimHint(); }
    if (shapeTool.active()) shapeTool.stop();
    if (save) changed(); else { drawSheet(); drawSide(); }
    fitCam();
    const missing = pg().views.filter((v) => !proj.has(viewKey(v)));
    if (missing.length) { await computeViews(missing); if (!closed) { drawSheet(); drawSide(); } }
  }

  function addText() {
    if (o.readOnly) return;
    const r = canvas.getBoundingClientRect();
    const h = cam.w * (r.height / Math.max(1, r.width));
    const f = fmt();
    const t: FreeText = { id: newId('t', pg().texts), x: Math.round(Math.min(f.w - 60, Math.max(25, cam.x - 20))), y: Math.round(Math.min(f.h - 20, Math.max(20, cam.y - h / 4))), text: 'Text', size: 5 };
    pg().texts.push(t);
    sel = { type: 'text', id: t.id };
    changed();
    const ta = side.querySelector<HTMLTextAreaElement>('[data-drw-text-value]');
    ta?.focus(); ta?.select();
  }

  /** Alle (oder nur die genannten) Blätter fertig berechnen und als Druckblatt holen */
  async function collectPages(only?: number[]) {
    const idx = only ?? doc.pages.map((_, i) => i);
    const missing = allViews().filter((v) => !proj.has(viewKey(v)));
    if (missing.length) await computeViews(missing);
    const keep = pageIdx;
    const pages = idx.map((i) => { pageIdx = i; return { format: fmt(), sheet: sheet() }; });
    pageIdx = keep;
    return pages;
  }

  // ---------- 0.294 Drucken ----------
  type PrintChoice = { pages: 'all' | 'one'; paper: 'sheet' | 'A4' | 'A3' };
  const loadPrintChoice = (): PrintChoice => {
    try {
      const r = JSON.parse(localStorage.getItem('drw-print') ?? '{}') as Partial<PrintChoice>;
      return { pages: r.pages === 'one' ? 'one' : 'all', paper: r.paper === 'A4' || r.paper === 'A3' ? r.paper : 'sheet' };
    } catch { return { pages: 'all', paper: 'sheet' }; }
  };
  const markPrintBtn = () => {
    const k = ribbon.querySelector<HTMLElement>('[data-drw="print"]');
    k?.classList.toggle('on', !!printPop);
    if (printPop) k?.setAttribute('aria-pressed', 'true'); else k?.removeAttribute('aria-pressed');
  };
  function closePrintPop() {
    if (!printPop) return;
    printPop.remove(); printPop = null;
    markPrintBtn();
  }
  function togglePrintPop() {
    if (printPop) { closePrintPop(); return; }
    const c = loadPrintChoice();
    const multi = doc.pages.length > 1;
    // größtes Blatt entscheidet, ob Einpassen auf A4/A3 Sinn hat
    const big = doc.pages.reduce((m, p) => { const f = sheetFormat(p.format); return Math.max(m, f.w * f.h); }, 0);
    const fits = (['A4', 'A3'] as const).filter((x) => (x === 'A4' ? 210 * 297 : 420 * 297) < big - 1);
    if (!fits.includes(c.paper as 'A4' | 'A3')) c.paper = 'sheet';
    const fmtNames = [...new Set(doc.pages.map((p) => p.format))].join(' / ');
    const radio = (name: string, value: string, on: boolean, label: string, hint: string) =>
      `<label class="drw-print-opt"><input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''}/><span><b>${esc(label)}</b><small>${esc(hint)}</small></span></label>`;
    const p = host.document.createElement('div');
    p.className = 'drw-print-pop';
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Zeichnung drucken');
    p.innerHTML = `<div class="drw-print-head"><span class="drw-ic">${ICONS.print}</span><b>Zeichnung drucken</b></div>
      ${multi ? `<fieldset><legend>Blätter</legend>
        ${radio('drw-pp', 'all', c.pages === 'all', `Alle Blätter (${doc.pages.length})`, 'Jedes Blatt auf eine eigene Seite')}
        ${radio('drw-pp', 'one', c.pages === 'one', `Nur Blatt ${pageIdx + 1}`, 'Das Blatt, das gerade offen ist')}</fieldset>` : ''}
      <fieldset><legend>Papier</legend>
        ${radio('drw-pa', 'sheet', c.paper === 'sheet', `Originalgröße (${fmtNames})`, 'Maßstab stimmt – Drucker/Plotter braucht dieses Papier')}
        ${fits.map((x) => radio('drw-pa', x, c.paper === x, `Auf ${x} verkleinern`, 'Passt aufs Papier, Maßstab stimmt dann nicht mehr')).join('')}</fieldset>
      <p class="drw-print-tip">Tipp: Im Druckfenster „Skalierung 100 %“ bzw. „Tatsächliche Größe“ lassen, sonst verändert der Browser die Größe.</p>
      <div class="drw-print-btns"><button type="button" class="btn" data-pp="cancel">Abbrechen</button><button type="button" class="btn accent" data-pp="go">${ICONS.print}<span>Drucken</span></button></div>`;
    p.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-pp]');
      if (!b) return;
      if (b.dataset.pp === 'cancel') { closePrintPop(); return; }
      const choice: PrintChoice = {
        pages: (p.querySelector<HTMLInputElement>('input[name="drw-pp"]:checked')?.value === 'one' ? 'one' : 'all'),
        paper: (p.querySelector<HTMLInputElement>('input[name="drw-pa"]:checked')?.value as PrintChoice['paper']) ?? 'sheet',
      };
      try { localStorage.setItem('drw-print', JSON.stringify(choice)); } catch { /* egal */ }
      void doPrint(b, choice);
    });
    p.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.appendChild(p);
    printPop = p;
    // unter den Knopf setzen
    const k = ribbon.querySelector<HTMLElement>('[data-drw="print"]');
    if (k) {
      const r = k.getBoundingClientRect(), er = el.getBoundingClientRect();
      p.style.left = `${Math.max(8, r.left - er.left)}px`;
      p.style.top = `${r.bottom - er.top + 6}px`;
    }
    markPrintBtn();
    p.querySelector<HTMLButtonElement>('[data-pp="go"]')?.focus();
  }
  async function doPrint(b: HTMLButtonElement, c: PrintChoice) {
    b.disabled = true;
    note('Druck wird vorbereitet …');
    try {
      const { printDrawing } = await import('./drawing-print');
      const multi = doc.pages.length > 1;
      const pages = await collectPages(multi && c.pages === 'one' ? [pageIdx] : undefined);
      const t = titleValues(o.autoTitle, doc.title);
      const title = `Zeichnung ${[t.layout, o.plantName].filter(Boolean).join(' ')}`.trim();
      closePrintPop();
      await printDrawing(host.document, pages, c.paper, title);
    } catch (e) {
      note(`Drucken fehlgeschlagen: ${errorText(e)}`, 'err');
      b.disabled = false;
    }
  }
  // Klick außerhalb schließt das Druckfenster
  el.addEventListener('pointerdown', (e) => {
    if (printPop && !(e.target as HTMLElement).closest('[data-drw="print"]')) closePrintPop();
  });

  async function pdf(b: HTMLButtonElement) {
    b.disabled = true;
    note('PDF wird erstellt …');
    try {
      const { downloadDrawingPdf } = await import('./drawing-pdf');
      const t = titleValues(o.autoTitle, doc.title);
      const name = `Zeichnung ${[t.layout, o.plantName].filter(Boolean).join(' ')}${doc.pages.length > 1 ? ` ${doc.pages.length} Blatt` : ` ${pg().format} ${scaleText(pg().scale).replace(':', '-')}`}`
        .replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
      // 0.136 alle Blätter in ein PDF (fehlende Ansichten vorher berechnen)
      const pages = await collectPages();
      await downloadDrawingPdf(pages, `${name}.pdf`);
      note('Zeichnung heruntergeladen.', 'ok');
    } catch (e) {
      note(`PDF fehlgeschlagen: ${errorText(e)}`, 'err');
    } finally { b.disabled = false; }
  }

  // Ziehen (Ansicht/Text verschieben oder Blatt schieben), Mausrad/zwei Finger zoomen
  const toSheet = (cx: number, cy: number) => {
    const m = svg?.getScreenCTM();
    if (!m || !svg) return { x: 0, y: 0 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  // ---------- 0.227 Bemaßen: Werkzeug, Fangen, Vorschau ----------
  /** Werkzeug: auto = waagrecht/senkrecht je nach Maßlinie, a = schräg; a/b = schon gesetzte Punkte */
  let dimTool: { mode: 'auto' | 'a'; a?: DimPt; b?: DimPt } | null = null;
  let dimHover: DimPt | null = null;
  let dimCur: P2 | null = null;
  const hintEl = $('[data-drw-hint]');
  hintEl.addEventListener('pointerdown', (e) => e.stopPropagation());
  /** 0.263 Zeichnen und Ändern eigener Formen */
  const shapeTool = createShapeTool({
    readOnly: o.readOnly,
    svg: () => svg,
    px: () => cam.w / Math.max(1, canvas.getBoundingClientRect().width),
    toSheet: (x, y) => toSheet(x, y),
    snap: (x, y) => { const q = dimSnap(x, y); return { p: q.sheet, view: q.view, kind: q.kind }; },
    scaleAt: (view) => { const v = view ? pg().views.find((x) => x.id === view) : undefined; return v ? scaleOf(v) : pg().scale; },
    geo: (id) => { const sh = shapeList().find((x) => x.id === id); return sh ? shapeSheet(sh) : null; },
    viewOf: (id) => shapeList().find((x) => x.id === id)?.view,
    add: (g, view, like) => shapeAdd(g, view, like),
    set: (id, g) => { const sh = shapeList().find((x) => x.id === id); if (sh) shapeStore(sh, g); },
    remove: (ids) => { if (pg().shapes) { pg().shapes = pg().shapes!.filter((x) => !ids.includes(x.id)); if (!pg().shapes!.length) delete pg().shapes; } },
    cutters: (except, b) => {
      const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.01 + 1;
      const box = { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
      const out: Prim[] = [];
      for (const sh of shapeList()) { if (sh.id === except) continue; const g = shapeSheet(sh); if (g) out.push(...primsOf(g)); }
      return [...out, ...viewSegsIn(box)];
    },
    picked: () => pickedShapes(),
    pick: (ids) => pick(ids.map((id) => ({ type: 'shape' as const, id }))),
    commit: (msg) => { status.textContent = msg; changed(); },
    hint: hintEl,
    refresh: () => { canvas.classList.toggle('dimming', !!dimTool || !!shapeTool.active()); drawRibbon(); },
  });
  /** Werkzeug für Formen starten (Bemaßen endet dann) */
  function setShapeTool(t: ShapeToolKind | null) {
    if (dimTool) { dimTool = null; dimHover = null; drawDimPreview(); }
    shapeTool.start(shapeTool.active() === t ? null : t);
    if (!shapeTool.active()) hintEl.hidden = true;
  }
  /** Punkt unter dem Zeiger: Linienende > Linienmitte > auf der Linie > frei (in einer Ansicht bzw. auf dem Blatt) */
  /** 0.420 (Basti): Kreise/Bögen je Ansicht (für den Fang Kreismitte), einmal je Geometrie */
  const arcCache = new WeakMap<ViewGeo, { arcs: Arc2[]; segArc: Int32Array }>();
  const arcsOf = (g: ViewGeo) => { let a = arcCache.get(g); if (!a) { a = findArcs2d(g.segs); arcCache.set(g, a); } return a; };
  function dimSnap(clientX: number, clientY: number): DimPt {
    const p = toSheet(clientX, clientY);
    const px = cam.w / Math.max(1, canvas.getBoundingClientRect().width);
    const tol = 10 * px, tolLine = 6 * px;
    const cs = centers();
    let best: { x: number; y: number; view: string; kind: DimPt['kind']; pr: number; d: number } | null = null;
    let inside: string | undefined;
    const take = (x: number, y: number, kind: DimPt['kind'], pr: number, view: string, lim: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const d = Math.hypot(x - p.x, y - p.y);
      if (d > lim) return;
      if (!best || pr < best.pr || (pr === best.pr && d < best.d)) best = { x, y, view, kind, pr, d };
    };
    for (const v of pg().views) {
      const t = viewXf(v, cs);
      if (!t) continue;
      const r = rectAt(t.c, t.g.size);
      if (p.x < r.x - tol || p.x > r.x + r.w + tol || p.y < r.y - tol || p.y > r.y + r.h + tol) continue;
      if (!inside && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) inside = v.id;
      const sg = t.g.segs, k = t.k, ox = t.c.x - t.cx / k, oy = t.c.y + t.cy / k;
      const arc = arcsOf(t.g);
      // 0.420 Zeiger direkt auf einer Kreismitte
      for (const c of arc.arcs) take(ox + c.x / k, oy - c.y / k, 'Kreismitte', 0, v.id, tol);
      for (let i = 0; i < sg.length; i += 4) {
        const ax = ox + sg[i] / k, ay = oy - sg[i + 1] / k, bx = ox + sg[i + 2] / k, by = oy - sg[i + 3] / k;
        if (Math.min(ax, bx) - tol > p.x || Math.max(ax, bx) + tol < p.x || Math.min(ay, by) - tol > p.y || Math.max(ay, by) + tol < p.y) continue;
        const ci = arc.segArc[i / 4];
        const lx = bx - ax, ly = by - ay, l2 = lx * lx + ly * ly;
        const u = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - ax) * lx + (p.y - ay) * ly) / l2)) : 0;
        if (ci >= 0) {
          // 0.420 (Basti): Zeiger auf einem Kreis/Bogen → rastet in dessen Mitte ein (wie Messen im 3D)
          const c = arc.arcs[ci];
          if (Math.hypot(ax + lx * u - p.x, ay + ly * u - p.y) <= tol) take(ox + c.x / k, oy - c.y / k, 'Kreismitte', 0.5, v.id, Infinity);
          continue;
        }
        take(ax, ay, 'Ende', 0, v.id, tol);
        take(bx, by, 'Ende', 0, v.id, tol);
        take((ax + bx) / 2, (ay + by) / 2, 'Mitte', 1, v.id, tol * 0.8);
        if (l2 > 1e-9) take(ax + lx * u, ay + ly * u, 'Linie', 2, v.id, tolLine);
      }
    }
    // 0.263 eigene Formen: Enden, Mitten, Kreismitten, auf der Linie und Schnittpunkte
    const near = { minX: p.x - tol, minY: p.y - tol, maxX: p.x + tol, maxY: p.y + tol };
    const nearPrims: Prim[] = [];
    for (const sh of shapeList()) {
      const g = shapeSheet(sh, cs);
      if (!g) continue;
      const bb = geoBox(g);
      if (bb.minX > near.maxX || bb.maxX < near.minX || bb.minY > near.maxY || bb.maxY < near.minY) continue;
      for (const q of snapPoints(g)) take(q.p.x, q.p.y, q.kind, q.kind === 'Mitte' ? 1 : 0, sh.view ?? inside ?? '', tol);
      const nq = nearestOn(g, p);
      take(nq.p.x, nq.p.y, 'Linie', 2, sh.view ?? inside ?? '', tolLine);
      nearPrims.push(...primsOf(g));
    }
    if (nearPrims.length) {
      const others = [...nearPrims, ...viewSegsIn(near, cs)];
      for (let i = 0; i < nearPrims.length; i++) for (let j = i + 1; j < others.length; j++) {
        for (const q of intersectPrims(nearPrims[i], others[j])) take(q.x, q.y, 'Schnitt', 0, inside ?? '', tol);
      }
    }
    const b = best as { x: number; y: number; view: string; kind: DimPt['kind'] } | null;
    return b ? { sheet: { x: b.x, y: b.y }, ...(b.view ? { view: b.view } : {}), kind: b.kind } : { sheet: p, ...(inside ? { view: inside } : {}), kind: 'frei' };
  }
  /** Maßstab, mit dem ein neues Maß rechnet (Ansicht des ersten Punkts, sonst Blatt) */
  const dimScale = (a: DimPt, b?: DimPt) => {
    const id = a.view ?? b?.view;
    const v = id ? pg().views.find((x) => x.id === id) : undefined;
    return v ? scaleOf(v) : pg().scale;
  };
  function dimDraft(): DimDraw | null {
    const t = dimTool;
    if (!t?.a || !t.b || !dimCur) return null;
    const kind: DimKind = t.mode === 'a' ? 'a' : autoKind(t.a.sheet, t.b.sheet, dimCur);
    return { id: 'neu', kind, a: t.a.sheet, b: t.b.sheet, off: dimOffAt(kind, t.a.sheet, t.b.sheet, dimCur), value: dimSheetLen(kind, t.a.sheet, t.b.sheet) * dimScale(t.a, t.b), fmt: doc.dimFmt };
  }
  function dimHint() {
    const t = dimTool;
    if (!t) { if (!shapeTool.active()) hintEl.hidden = true; return; }
    hintEl.hidden = false;
    const what = t.mode === 'a' ? 'Schräges Maß' : 'Maß';
    hintEl.innerHTML = `<span><b>${what}:</b> ${!t.a ? '1. Punkt anklicken' : !t.b ? '2. Punkt anklicken' : 'Maßlinie hinziehen und klicken'}</span>
      <span class="muted">■ Ende ▲ Mitte ⊕ Kreismitte (Kreis antippen) · Esc = ${t.a ? 'zurück' : 'beenden'}</span>
      <button type="button" class="drw-hint-x" data-drw="dim-stop" title="Bemaßen beenden">Fertig</button>`;
  }
  function setDimTool(mode: 'auto' | 'a' | null) {
    if (mode && shapeTool.active()) shapeTool.stop();
    dimTool = mode && !o.readOnly ? { mode } : null;
    dimHover = null;
    canvas.classList.toggle('dimming', !!dimTool);
    if (dimTool) pick([]);
    drawRibbon();
    dimHint();
    drawDimPreview();
  }
  function drawDimPreview() {
    svg?.querySelector('.drw-dimprev')?.remove();
    if (!svg || !dimTool) return;
    const px = cam.w / Math.max(1, canvas.getBoundingClientRect().width);
    const parts: string[] = [];
    const markAt = (q: DimPt, on = false) => {
      const r = (on ? 3.2 : 4.5) * px;
      const { x, y } = q.sheet;
      parts.push(q.kind === 'Ende' ? `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}"${on ? ' class="on"' : ''}/>`
        : q.kind === 'Mitte' ? `<path d="M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * 0.8}L${x - r * 1.1} ${y + r * 0.8}Z"${on ? ' class="on"' : ''}/>`
        : q.kind === 'Kreismitte' ? `<path d="M${x - r * 1.6} ${y}H${x + r * 1.6}M${x} ${y - r * 1.6}V${y + r * 1.6}"${on ? ' class="on"' : ''}/><circle cx="${x}" cy="${y}" r="${r}"${on ? ' class="on"' : ''}/>`
        : `<circle cx="${x}" cy="${y}" r="${r * (q.kind === 'frei' ? 0.6 : 0.9)}"${on ? ' class="on"' : ''}/>`);
    };
    const t = dimTool;
    if (t.a) markAt(t.a, true);
    if (t.b) markAt(t.b, true);
    const dr = dimDraft();
    if (dr) {
      const sh = dimShape(dr);
      const txt = sh.parts.map((tx) => {
        const anchor = tx.align === 'center' ? ' text-anchor="middle"' : tx.align === 'right' ? ' text-anchor="end"' : '';
        const x = tx.align === 'center' ? tx.x + tx.w / 2 : tx.align === 'right' ? tx.x + tx.w : tx.x;
        return `<text x="${x}" y="${tx.y}" font-size="${tx.size}"${anchor} stroke="none">${esc(tx.text)}</text>`;
      }).join('');
      parts.push(`<g class="drw-dimprev-dim" stroke-width="0.18">${sh.svg}${txt}</g>`);
    } else if (t.a && dimHover) {
      parts.push(`<line class="rubber" x1="${t.a.sheet.x}" y1="${t.a.sheet.y}" x2="${dimHover.sheet.x}" y2="${dimHover.sheet.y}"/>`);
      const len = dimSheetLen('a', t.a.sheet, dimHover.sheet) * dimScale(t.a, dimHover);
      parts.push(`<text class="len" x="${dimHover.sheet.x + 8 * px}" y="${dimHover.sheet.y - 8 * px}" font-size="${12 * px}">${dimValueText(len, doc.dimFmt)} ${doc.dimFmt?.unit ?? 'mm'}</text>`);
    }
    if (dimHover && !(t.a && t.b)) markAt(dimHover);
    svg.insertAdjacentHTML('beforeend', `<g class="drw-dimprev" style="--px:${px}">${parts.join('')}</g>`);
  }
  let dimFrame = 0;
  canvas.addEventListener('pointermove', (e) => {
    if (!dimTool || pts.size) return;
    const x = e.clientX, y = e.clientY;
    if (dimFrame) cancelAnimationFrame(dimFrame);
    dimFrame = requestAnimationFrame(() => {
      dimFrame = 0;
      if (!dimTool) return;
      dimCur = toSheet(x, y);
      dimHover = dimTool.a && dimTool.b ? null : dimSnap(x, y);
      drawDimPreview();
    });
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!shapeTool.active() || pts.size) return;
    shapeTool.move(e.clientX, e.clientY, (e.target as Element).closest?.('[data-shape]')?.getAttribute('data-shape') ?? null, e.shiftKey);
  });
  canvas.addEventListener('pointerleave', () => { if (shapeTool.active()) shapeTool.leave(); });
  canvas.addEventListener('pointerleave', () => { dimHover = null; if (dimTool && !(dimTool.a && dimTool.b)) drawDimPreview(); });
  /** Klick mit dem Werkzeug: 1. Punkt, 2. Punkt, Lage der Maßlinie */
  function dimClick(clientX: number, clientY: number) {
    const t = dimTool!;
    if (!t.a) { t.a = dimSnap(clientX, clientY); }
    else if (!t.b) {
      const q = dimSnap(clientX, clientY);
      if (Math.hypot(q.sheet.x - t.a.sheet.x, q.sheet.y - t.a.sheet.y) < 0.05) return;
      t.b = q;
    } else {
      dimCur = toSheet(clientX, clientY);
      const dr = dimDraft();
      if (!dr) return;
      const id = t.a.view ?? t.b.view;
      const v = id ? pg().views.find((x) => x.id === id) : undefined;
      const xf = v ? viewXf(v) : null;
      const off = Math.round(dr.off * 2) / 2;
      const d: SheetDim = xf
        ? { id: newId('d', dimsOf()), view: v!.id, kind: dr.kind, a: r1(xf.toWorld(t.a.sheet)), b: r1(xf.toWorld(t.b.sheet)), off }
        : { id: newId('d', dimsOf()), kind: dr.kind, a: r1(t.a.sheet), b: r1(t.b.sheet), off };
      dimsOf().push(d);
      dimTool = { mode: t.mode };
      status.textContent = `Maß ${dimLabel(dr)} gesetzt`;
      changed();
    }
    dimHint();
    drawDimPreview();
  }
  /** 0.227 Gesamtmaße (Länge und Breite) einer Ansicht – nur Maschinen, ohne Hintergründe; ersetzt frühere Gesamtmaße */
  function overallDims(v: SheetView) {
    const t = viewXf(v);
    if (!t) return;
    const { g } = t;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < g.segOwner.length; i++) {
      if (isFlat(g.uids[g.segOwner[i]] ?? '')) continue;
      const s4 = i * 4;
      minX = Math.min(minX, g.segs[s4], g.segs[s4 + 2]); maxX = Math.max(maxX, g.segs[s4], g.segs[s4 + 2]);
      minY = Math.min(minY, g.segs[s4 + 1], g.segs[s4 + 3]); maxY = Math.max(maxY, g.segs[s4 + 1], g.segs[s4 + 3]);
    }
    if (!Number.isFinite(minX)) { toast('In dieser Ansicht sind keine Maschinen zu sehen.'); return; }
    const r = rectAt(t.c, g.size);
    const ids = [`g-${v.id}-h`, `g-${v.id}-v`];
    // nicht auf andere Maße dieser Ansicht legen: weiter nach außen, wenn dort schon Maßlinien liegen
    let top = r.y - 10, right = r.x + r.w + 10;
    for (const d of dimList()) {
      if (d.view !== v.id || ids.includes(d.id)) continue;
      const a = dimAbs(d);
      if (!a) continue;
      const sh = dimShape(a);
      if (a.kind === 'h' && sh.p1.y < t.c.y) top = Math.min(top, sh.p1.y - 8);
      if (a.kind === 'v' && sh.p1.x > t.c.x) right = Math.max(right, sh.p1.x + 8 + (sh.text.align === 'left' ? sh.text.w : 0));
    }
    const h: SheetDim = { id: ids[0], view: v.id, kind: 'h', a: r1({ x: minX, y: maxY }), b: r1({ x: maxX, y: maxY }), off: 0 };
    h.off = Math.round(dimOffAt('h', t.toSheet(h.a), t.toSheet(h.b), { x: 0, y: top }) * 2) / 2;
    const w: SheetDim = { id: ids[1], view: v.id, kind: 'v', a: r1({ x: maxX, y: maxY }), b: r1({ x: maxX, y: minY }), off: 0 };
    w.off = Math.round(dimOffAt('v', t.toSheet(w.a), t.toSheet(w.b), { x: right, y: 0 }) * 2) / 2;
    pinCenters();
    pg().dims = [...dimList().filter((d) => !ids.includes(d.id)), h, w];
    changed();
  }

  const pts = new Map<number, { x: number; y: number }>();
  type Drag =
    /** 0.137 alle markierten Elemente gemeinsam verschieben; from = Ausgangslage je Element */
    | { kind: 'move'; start: { x: number; y: number }; from: Map<string, { x: number; y: number }>; moved: boolean; views: boolean; pending?: NonNullable<Sel>; lock?: boolean; labels?: boolean }
    | { kind: 'pan'; last: { x: number; y: number }; moved: boolean }
    /** 0.137 Auswahlrahmen: links→rechts = ganz drin, rechts→links = berührt */
    | { kind: 'box'; start: { x: number; y: number }; cur: { x: number; y: number }; add: boolean; moved: boolean; el: SVGRectElement | null }
    /** 0.136 Spaltenbreite der Stückliste ziehen */
    | { kind: 'bomcol'; key: string; label: string; start: number; from: number; w: number; moved: boolean; el: Element }
    /** 0.134 Schnittlinie verschieben: k = Weltänderung von pos je Blatt-mm in Richtung (ux, uy) */
    | { kind: 'cut'; id: string; start: { x: number; y: number }; from: number; ux: number; uy: number; k: number; moved: boolean; el: Element }
    /** 0.221 Ausschnitt an einem Griff ziehen; from = Ausschnitt beim Anfassen (Welt-mm), full = ganze Ansicht */
    | { kind: 'crop'; id: string; h: string; start: { x: number; y: number }; from: ModelBox; full: ModelBox; moved: boolean }
    /** 0.227 Maßlinie eines Maßes verschieben */
    | { kind: 'dimoff'; id: string; moved: boolean }
    /** 0.244 Kurzzeichen/Pos.-Nr. einer Maschine in einer Ansicht verschieben; from = Versatz beim Anfassen */
    | { kind: 'mark'; view: string; uid: string; start: { x: number; y: number }; from: { x: number; y: number }; moved: boolean }
    /** 0.262 Prozesssymbol einer Maschine in einer Ansicht verschieben; base = Lage vor dem Ziehen (transform) */
    | { kind: 'psym'; view: string; uid: string; start: { x: number; y: number }; from: { x: number; y: number }; moved: boolean; el: Element; base: string; line: number | null; lock: boolean };
  let drag: Drag | null = null;
  /** 0.263 Lage der Formen beim Anfassen (Blatt) */
  const shapeFrom = new Map<string, ShapeGeo>();
  /** 0.265 Lage der Symbole beim Anfassen (transform) */
  const stampTr0 = new Map<string, string>();
  /** 0.266 zuletzt ohne Shift angetipptes Kurzzeichen/Prozesssymbol (zählt beim ersten Shift-Klick mit) */
  let lastLabel: NonNullable<Sel> | null = null;
  /** 0.266 so weit (Blatt-mm, etwa 28 Bildpunkte) muss man seitlich ziehen, damit ein Symbol die Flucht verlässt */
  const breakAway = () => 28 * cam.w / Math.max(1, canvas.getBoundingClientRect().width);
  /** 0.266 Bezugslinie eines gezogenen Prozesssymbols neu setzen (ohne das Blatt neu zu bauen) */
  function moveSymLeader(v: SheetView, uid: string) {
    const g = geometry(v);
    const box = svg?.querySelector(`g[data-view="${CSS.escape(v.id)}"]`);
    const sy = g ? symbolsIn(v, g).find((x) => x.uid === uid) : undefined;
    if (!box || !sy) return;
    box.querySelector(`[data-psym-ld="${CSS.escape(uid)}"]`)?.remove();
    const html = symLeaderSvg(sy);
    if (html) box.querySelector(`[data-psym="${CSS.escape(uid)}"]`)?.insertAdjacentHTML('beforebegin', html);
  }
  /** 0.244 zuletzt angetipptes Kurzzeichen (für Doppelklick) */
  let lastMark: { key: string; t: number } | null = null;
  let cropFrame = 0;
  let pinch: { dist: number; w: number } | null = null;
  /** 0.137 Leertaste gedrückt = Blatt schieben (wie Hand) */
  let spaceDown = false;
  /** 0.298 (Basti): Rahmenauswahl-Modus (Knopf/Taste B) – vor allem für Touch: Ziehen zieht immer einen Rahmen auf */
  let boxMode = false;
  function setBoxMode(on: boolean) {
    boxMode = on;
    canvas.classList.toggle('box-mode', on);
    if (on) note('Rahmenauswahl an: nach rechts aufziehen = nur was ganz drin liegt, nach links = alles, was der Rahmen berührt. Nochmal B = aus.', 'ok');
    drawRibbon();
  }
  canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // kein Auto-Scroll mit dem Mausrad
  canvas.addEventListener('pointerdown', (e) => {
    if (!svg || e.button > 1) return;
    // 0.449 Knöpfe in Hinweisen auf dem Blatt (Fertig, Stückliste wieder zeigen) nicht als Blatt-Klick fangen
    if ((e.target as HTMLElement).closest?.('.drw-bomoff, .drw-hint button')) return;
    canvas.setPointerCapture(e.pointerId);
    // 0.137 mittlere Maustaste oder Leertaste: Blatt schieben
    if (e.button === 1 || spaceDown) {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: true };
      canvas.classList.add('panning');
      return;
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), w: cam.w };
      drag = null;
      return;
    }
    // 0.227 Bemaßen: Klicks setzen Punkte bzw. die Maßlinie
    if (dimTool) { drag = null; dimClick(e.clientX, e.clientY); return; }
    // 0.263 Zeichnen/Ändern: Klicks gehen ans Werkzeug
    if (shapeTool.active()) { drag = null; shapeTool.click(e.clientX, e.clientY, (e.target as Element).closest('[data-shape]')?.getAttribute('data-shape') ?? null); return; }
    // 0.298 Rahmenauswahl-Modus: überall Rahmen statt Verschieben/Schieben
    if (boxMode) { drag = { kind: 'box', start: toSheet(e.clientX, e.clientY), cur: toSheet(e.clientX, e.clientY), add: e.shiftKey || e.ctrlKey || e.metaKey, moved: false, el: null }; return; }
    const target = e.target as Element;
    const colEl = target.closest('[data-bom-col]');
    if (colEl && !o.readOnly) {
      const t = bomInfo()?.table;
      const key = colEl.getAttribute('data-bom-col')!;
      const c = t?.cols.find((x) => x.key === key);
      if (c) {
        if (sel?.type !== 'bom') select({ type: 'bom', id: '1' });
        drag = { kind: 'bomcol', key, label: c.label, start: toSheet(e.clientX, e.clientY).x, from: Number(colEl.getAttribute('x1')), w: c.w, moved: false, el: colEl };
        canvas.classList.add('moving');
        return;
      }
    }
    const hEl = target.closest('[data-crop]');
    if (hEl && !o.readOnly && sel?.type === 'view') {
      const v = pg().views.find((x) => x.id === sel!.id);
      const b = v && baseOf(v);
      const g = v && geometry(v);
      if (v && b && g) {
        drag = { kind: 'crop', id: v.id, h: hEl.getAttribute('data-crop')!, start: toSheet(e.clientX, e.clientY), from: { ...g.box }, full: { ...b.box }, moved: false };
        canvas.classList.add('moving');
        return;
      }
    }
    // 0.248 (Basti: „Symbol anklicken – Menü schließt sofort“): Prozesssymbol antippen = diese Maschine im Menü einstellen, Ansicht wird nicht markiert
    // 0.262 (Basti): Prozesssymbol anfassen und ziehen = verschieben (wie Kurzzeichen), Doppelklick = wieder automatisch
    // 0.266 (Basti): Prozesssymbole und Kurzzeichen mit Shift/Strg dazunehmen und gemeinsam ziehen
    const lEl = target.closest('[data-psym]') ?? target.closest('[data-mark]');
    const lView = lEl?.closest('[data-view]')?.getAttribute('data-view');
    let groupIt: NonNullable<Sel> | null = null;
    if (lEl && lView && !o.readOnly) {
      const isSym = lEl.hasAttribute('data-psym');
      const it: NonNullable<Sel> = { type: isSym ? 'psym' : 'mark', id: `${lView}|${lEl.getAttribute(isSym ? 'data-psym' : 'data-mark')}` };
      const isPicked = picked.some((x) => keyOf(x) === keyOf(it));
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        // erstes Element war nur angetippt (Ansicht markiert bzw. Menü Prozesssymbole) → zählt mit
        let base = picked;
        if (lastLabel && ((!picked.length && panel === 'psym' && lastLabel.type === 'psym') || (picked.length === 1 && picked[0].type === 'view' && picked[0].id === labelOf(lastLabel)[0]))) base = [lastLabel];
        lastLabel = null;
        pick(isPicked ? base.filter((x) => keyOf(x) !== keyOf(it)) : [...base, it]);
        drag = null;
        return;
      }
      if (isPicked) groupIt = it;
      else lastLabel = it;
    }
    const sEl = groupIt ? null : target.closest('[data-psym]');
    if (sEl && !(e.shiftKey || e.ctrlKey || e.metaKey)) {
      const uid = sEl.getAttribute('data-psym')!;
      const sView = sEl.closest('[data-view]')?.getAttribute('data-view');
      const v = sView ? pg().views.find((x) => x.id === sView) : undefined;
      if (!v || o.readOnly) {
        focusSym(uid);
        drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: false };
        return;
      }
      const now = Date.now();
      if (lastMark && lastMark.key === `sym|${v.id}|${uid}` && now - lastMark.t < 450) {
        lastMark = null;
        if (v.symAt?.[uid]) {
          const all = { ...v.symAt };
          delete all[uid];
          if (Object.keys(all).length) v.symAt = all; else delete v.symAt;
          keepScroll(() => changed());
        }
        drag = null;
        return;
      }
      lastMark = { key: `sym|${v.id}|${uid}`, t: now };
      // 0.266 (Basti): erst senkrecht in der Flucht des Maschinen-Nullpunkts, bewusst seitlich ziehen = frei
      const g = geometry(v);
      const sy = g ? symbolsIn(v, g).find((x) => x.uid === uid) : undefined;
      const from = { ...(v.symAt?.[uid] ?? { x: 0, y: 0 }) };
      const line = sy ? sy.anchor.x - sy.base.x : null;
      drag = { kind: 'psym', view: v.id, uid, start: toSheet(e.clientX, e.clientY), from, moved: false, el: sEl, base: sEl.getAttribute('transform') ?? '',
        line, lock: line !== null && Math.abs(from.x - line) < 0.01 };
      canvas.classList.add('moving');
      return;
    }
    // 0.248 solange das Menü Prozesssymbole offen ist, holt ein Klick aufs Blatt es nicht weg (Blatt nur schieben); ✕ oder Esc schließt
    if (panel === 'psym' && !target.closest('[data-crop]')) {
      drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: false };
      return;
    }
    // 0.244 Kurzzeichen anfassen = verschieben (nur dieses, Ansicht wird markiert)
    const mEl = groupIt ? null : target.closest('[data-mark]');
    const mView = mEl?.closest('[data-view]')?.getAttribute('data-view');
    if (mEl && mView && !o.readOnly && !(e.shiftKey || e.ctrlKey || e.metaKey)) {
      const v = pg().views.find((x) => x.id === mView);
      if (v) {
        if (!(picked.length === 1 && picked[0].type === 'view' && picked[0].id === v.id)) pick([{ type: 'view', id: v.id }]);
        const uid = mEl.getAttribute('data-mark')!;
        // Doppelklick (zweimal schnell auf dasselbe Kurzzeichen): wieder automatisch platzieren
        const now = Date.now();
        if (lastMark && lastMark.key === `${v.id}|${uid}` && now - lastMark.t < 450) {
          lastMark = null;
          if (v.markAt?.[uid]) {
            const all = { ...v.markAt };
            delete all[uid];
            if (Object.keys(all).length) v.markAt = all; else delete v.markAt;
            keepScroll(() => changed());
          }
          drag = null;
          return;
        }
        lastMark = { key: `${v.id}|${uid}`, t: now };
        drag = { kind: 'mark', view: v.id, uid, start: toSheet(e.clientX, e.clientY), from: { ...(v.markAt?.[uid] ?? { x: 0, y: 0 }) }, moved: false };
        canvas.classList.add('moving');
        return;
      }
    }
    const cEl = target.closest('[data-cut]');
    if (cEl && !o.readOnly) {
      const s = pg().views.find((x) => x.id === cEl.getAttribute('data-cut'));
      const par = s?.section ? pg().views.find((x) => x.id === s.section!.parent) : undefined;
      if (s?.section && par) {
        if (sel?.type !== 'view' || sel.id !== s.id) select({ type: 'view', id: s.id });
        const ax = sheetAxes(viewBase(par.kind, par.section), rotOf(par));
        const n = ({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } as const)[s.section.axis] as unknown as [number, number, number];
        const nr = dot3(n, ax.r), nu = dot3(n, ax.u);
        // senkrechte Linie: nach rechts ziehen = u wächst; waagrechte: nach unten ziehen = v sinkt
        const vertical = Math.abs(nr) > 0.5;
        drag = { kind: 'cut', id: s.id, start: toSheet(e.clientX, e.clientY), from: s.section.pos,
          ux: vertical ? 1 : 0, uy: vertical ? 0 : 1, k: vertical ? nr * scaleOf(par) : -nu * scaleOf(par), moved: false, el: cEl };
        canvas.classList.add('moving');
        return;
      }
    }
    const dEl = target.closest('[data-dim]') ?? target.closest('[data-shape]') ?? target.closest('[data-stamp]');
    const tEl = target.closest('[data-text]');
    const vEl = target.closest('[data-view]');
    const bEl = target.closest('[data-bom]');
    const touch = e.pointerType === 'touch';
    if (groupIt || dEl || tEl || vEl || bEl) {
      const what = dEl ? (dEl.hasAttribute('data-shape') ? 'shape' : dEl.hasAttribute('data-stamp') ? 'stamp' : 'dim') : tEl ? 'text' : bEl ? 'bom' : 'view';
      const hitEl = (dEl ?? tEl ?? bEl ?? vEl);
      const it = groupIt ?? { type: what, id: hitEl!.getAttribute(`data-${what}`)! } as NonNullable<Sel>;
      const isPicked = picked.some((x) => keyOf(x) === keyOf(it));
      // Shift/Strg + Klick: dazunehmen bzw. wieder wegnehmen
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        pick(isPicked ? picked.filter((x) => keyOf(x) !== keyOf(it)) : [...picked, it]);
        drag = null;
        return;
      }
      if (!isPicked) pick([it]);
      if (o.readOnly) { drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: true }; return; }
      // 0.227 einzelnes Maß anfassen = Maßlinie verschieben
      if (!groupIt && what === 'dim' && picked.length === 1) { drag = { kind: 'dimoff', id: it.id, moved: false }; canvas.classList.add('moving'); return; }
      // alle Markierten mitnehmen (Ausgangslage merken)
      const cs = centers();
      const from = new Map<string, { x: number; y: number }>();
      shapeFrom.clear();
      for (const x of picked) {
        if (x.type === 'view') { const c = cs.get(x.id); if (c) from.set(keyOf(x), { ...c }); }
        else if (x.type === 'text') { const t = pg().texts.find((w) => w.id === x.id); if (t) from.set(keyOf(x), { x: t.x, y: t.y }); }
        else if (x.type === 'dim') { const d = dimList().find((w) => w.id === x.id); if (d && !d.view) from.set(keyOf(x), { ...d.a }); }
        else if (x.type === 'shape') { const sh = shapeList().find((w) => w.id === x.id); const g = sh && shapeSheet(sh); if (g) { from.set(keyOf(x), { x: 0, y: 0 }); shapeFrom.set(x.id, g); } }
        else if (x.type === 'stamp') { const st = stampList().find((w) => w.id === x.id); const c = st && stampAt(st, cs); if (c) { from.set(keyOf(x), c); stampTr0.set(x.id, svg?.querySelector(`[data-stamp="${CSS.escape(x.id)}"]`)?.getAttribute('transform') ?? ''); } }
        else if (x.type === 'psym' || x.type === 'mark') { if (!picked.some((w) => w.type === 'view' && w.id === labelOf(x)[0])) { const f = labelOff(x); if (f) from.set(keyOf(x), f); } }
        else { const r = bomInfo()?.rect; if (r) from.set(keyOf(x), { x: r.x + r.w, y: r.y + r.h }); }
      }
      // bei Klick ohne Ziehen in eine Mehrfachauswahl: danach nur noch dieses Element
      // 0.266 Prozesssymbole in der Flucht ihrer Maschine: zuerst nur senkrecht
      const syms = picked.filter((x) => x.type === 'psym' && from.has(keyOf(x)));
      const onLine = syms.length > 0 && syms.every((x) => { const [vid, uid] = labelOf(x); const v = pg().views.find((w) => w.id === vid); const g = v && geometry(v);
        const sy = g ? symbolsIn(v, g).find((y) => y.uid === uid) : undefined; return !!sy && Math.abs(sy.x - sy.anchor.x) < 0.01; });
      const labels = picked.some((x) => (x.type === 'psym' || x.type === 'mark') && from.has(keyOf(x)));
      drag = { kind: 'move', start: toSheet(e.clientX, e.clientY), from, moved: false, views: picked.some((x) => x.type !== 'text' && x.type !== 'psym' && x.type !== 'mark'),
        ...(isPicked && picked.length > 1 ? { pending: it } : {}), ...(onLine ? { lock: true } : {}), ...(labels ? { labels } : {}) };
      canvas.classList.add('moving');
    } else if (touch) drag = { kind: 'pan', last: { x: e.clientX, y: e.clientY }, moved: false };
    else drag = { kind: 'box', start: toSheet(e.clientX, e.clientY), cur: toSheet(e.clientX, e.clientY), add: e.shiftKey || e.ctrlKey || e.metaKey, moved: false, el: null };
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
    if (drag.kind === 'bomcol') {
      const dx = toSheet(e.clientX, e.clientY).x - drag.start;
      const w = Math.max(BOM_MIN_W, Math.round(drag.w + dx));
      drag.moved = drag.moved || Math.abs(dx) > 0.3;
      const x = drag.from + (w - drag.w);
      drag.el.setAttribute('x1', String(x)); drag.el.setAttribute('x2', String(x));
      drag.el.setAttribute('stroke-opacity', '0.5');
      status.textContent = `Spalte ${drag.label}: ${w} mm`;
      if (drag.moved && pg().bom) pg().bom!.widths = { ...pg().bom!.widths, [drag.key]: w };
      return;
    }
    if (drag.kind === 'cut') {
      const p = toSheet(e.clientX, e.clientY);
      const dSheet = (p.x - drag.start.x) * drag.ux + (p.y - drag.start.y) * drag.uy;
      const s = pg().views.find((x) => x.id === (drag as { id: string }).id)?.section;
      if (!s) return;
      s.pos = Math.round((drag.from + dSheet * drag.k) / 10) * 10;
      const shown = (s.pos - drag.from) / drag.k;
      drag.moved = s.pos !== drag.from;
      // ganze Schnittmarke (Linie, Pfeile, Buchstaben) im Bild mitziehen: nur die Trefferlinie hat data-cut
      drag.el.setAttribute('transform', `translate(${shown * drag.ux} ${shown * drag.uy})`);
      status.textContent = `Schnitt ${s.letter}: ${s.axis.toUpperCase()} = ${Math.round(s.pos).toLocaleString('de-DE')} mm`;
      return;
    }
    if (drag.kind === 'dimoff') {
      const id = drag.id;
      const d = dimList().find((x) => x.id === id);
      const abs = d && dimAbs(d);
      if (!d || !abs) return;
      const off = Math.round(dimOffAt(abs.kind, abs.a, abs.b, toSheet(e.clientX, e.clientY)) * 2) / 2;
      if (off !== d.off) { d.off = off; drag.moved = true; cropFrame ||= requestAnimationFrame(() => { cropFrame = 0; drawSheet(); }); }
      status.textContent = `Maßlinie: ${Math.abs(off).toLocaleString('de-DE')} mm vom 1. Punkt`;
      return;
    }
    if (drag.kind === 'mark') {
      const d = drag;
      const v = pg().views.find((x) => x.id === d.view);
      if (!v) return;
      const p = toSheet(e.clientX, e.clientY);
      if (!d.moved && Math.abs(p.x - d.start.x) + Math.abs(p.y - d.start.y) < 0.5) return;
      d.moved = true;
      const nx = Math.round((d.from.x + p.x - d.start.x) * 2) / 2, ny = Math.round((d.from.y + p.y - d.start.y) * 2) / 2;
      const all = { ...(v.markAt ?? {}) };
      // dicht an der automatischen Lage = wieder automatisch
      if (Math.hypot(nx, ny) < 1) delete all[d.uid]; else all[d.uid] = { x: nx, y: ny };
      if (Object.keys(all).length) v.markAt = all; else delete v.markAt;
      cropFrame ||= raf(() => { cropFrame = 0; drawSheet(); });
      status.textContent = `${markText(d.uid, v.labels === 'pos' ? 'pos' : 'tag') ?? 'Beschriftung'} verschoben – Doppelklick setzt zurück`;
      return;
    }
    if (drag.kind === 'psym') {
      const d = drag;
      const v = pg().views.find((x) => x.id === d.view);
      if (!v) return;
      const p = toSheet(e.clientX, e.clientY);
      if (!d.moved && Math.abs(p.x - d.start.x) + Math.abs(p.y - d.start.y) < 0.5) return;
      d.moved = true;
      let dx = Math.round((p.x - d.start.x) * 2) / 2;
      const dy = Math.round((p.y - d.start.y) * 2) / 2;
      // 0.266 (Basti): in der Flucht des Maschinen-Nullpunkts bleiben, bis man bewusst seitlich zieht; frei und nah an der Flucht = rastet ein
      if (d.lock) { if (Math.abs(p.x - d.start.x) > breakAway()) d.lock = false; else dx = d.line! - d.from.x; }
      else if (d.line !== null && Math.abs(d.from.x + dx - d.line) < breakAway() / 4) dx = d.line - d.from.x;
      const nx = d.from.x + dx, ny = d.from.y + dy;
      const all = { ...(v.symAt ?? {}) };
      if (Math.hypot(nx, ny) < 1) delete all[d.uid]; else all[d.uid] = { x: nx, y: ny };
      if (Object.keys(all).length) v.symAt = all; else delete v.symAt;
      // nur das Symbol bewegen (schnell) und die Bezugslinie nachziehen, ganz neu gezeichnet wird beim Loslassen
      const sdx = nx - d.from.x;
      d.el.setAttribute('transform', `translate(${sdx} ${dy}) ${d.base}`);
      moveSymLeader(v, d.uid);
      const onLine = d.line !== null && Math.abs(nx - d.line) < 0.01;
      status.textContent = `Prozesssymbol ${markText(d.uid, 'tag') ?? ''} verschoben${onLine ? ' · in der Flucht der Maschine – seitlich ziehen löst' : ' · frei'} – Doppelklick setzt zurück`;
      return;
    }
    if (drag.kind === 'crop') {
      const d = drag;
      const v = pg().views.find((x) => x.id === d.id);
      if (!v) return;
      const p = toSheet(e.clientX, e.clientY);
      const k = scaleOf(v);
      const dx = (p.x - d.start.x) * k, dy = -(p.y - d.start.y) * k;
      if (!d.moved && Math.abs(p.x - d.start.x) + Math.abs(p.y - d.start.y) < 0.5) return;
      d.moved = true;
      const c = { ...d.from };
      const minW = 5 * k;
      if (d.h.includes('e')) c.maxX = Math.min(d.full.maxX, Math.max(c.minX + minW, d.from.maxX + dx));
      if (d.h.includes('w')) c.minX = Math.max(d.full.minX, Math.min(c.maxX - minW, d.from.minX + dx));
      if (d.h.includes('n')) c.maxY = Math.min(d.full.maxY, Math.max(c.minY + minW, d.from.maxY + dy));
      if (d.h.includes('s')) c.minY = Math.max(d.full.minY, Math.min(c.maxY - minW, d.from.minY + dy));
      // auf 10 mm (Welt) runden
      for (const key of ['minX', 'minY', 'maxX', 'maxY'] as const) if (c[key] !== d.full[key]) c[key] = Math.round(c[key] / 10) * 10;
      setCrop(v, c);
      cropFrame ||= raf(() => { cropFrame = 0; drawSheet(); });
      const g = geometry(v);
      if (g) status.textContent = `Ausschnitt ${mmTxt(g.size.w)} × ${mmTxt(g.size.h)} mm`;
      return;
    }
    if (drag.kind === 'box') {
      drag.cur = toSheet(e.clientX, e.clientY);
      const r = boxRect(drag.start, drag.cur);
      // erst ab ein paar Pixeln ein Rahmen (sonst Klick)
      const px = cam.w / Math.max(1, canvas.getBoundingClientRect().width);
      if (!drag.moved && r.w < 4 * px && r.h < 4 * px) return;
      drag.moved = true;
      if (!drag.el) {
        drag.el = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        drag.el.classList.add('drw-box');
        svg.append(drag.el);
      }
      const crossing = drag.cur.x < drag.start.x;
      drag.el.classList.toggle('cross', crossing);
      drag.el.setAttribute('x', String(r.x)); drag.el.setAttribute('y', String(r.y));
      drag.el.setAttribute('width', String(r.w)); drag.el.setAttribute('height', String(r.h));
      return;
    }
    const p = toSheet(e.clientX, e.clientY);
    let dx = Math.round(p.x - drag.start.x);
    const dy = Math.round(p.y - drag.start.y);
    if (!drag.moved && dx === 0 && dy === 0) return;
    const d = drag;
    // 0.266 in der Flucht: erst bei bewusstem seitlichem Ziehen lösen
    if (d.lock) { if (Math.abs(p.x - d.start.x) > breakAway()) d.lock = false; else dx = 0; }
    if (!d.moved && d.views) pinCenters();
    d.moved = true;
    for (const x of picked) {
      const f = d.from.get(keyOf(x));
      if (!f) continue;
      if (x.type === 'view') { const v = pg().views.find((w) => w.id === x.id); if (v) { v.x = f.x + dx; v.y = f.y + dy; } }
      else if (x.type === 'text') {
        const t = pg().texts.find((w) => w.id === x.id);
        if (t) { t.x = f.x + dx; t.y = f.y + dy; svg.querySelector(`[data-text="${CSS.escape(x.id)}"]`)?.setAttribute('transform', `translate(${dx} ${dy})`); }
      } else if (x.type === 'dim') {
        const dd = dimList().find((w) => w.id === x.id);
        if (dd && !dd.view) {
          const sx = f.x + dx - dd.a.x, sy = f.y + dy - dd.a.y;
          dd.a = { x: dd.a.x + sx, y: dd.a.y + sy }; dd.b = { x: dd.b.x + sx, y: dd.b.y + sy };
          svg.querySelector(`[data-dim="${CSS.escape(x.id)}"]`)?.setAttribute('transform', `translate(${dx} ${dy})`);
        }
      } else if (x.type === 'stamp') {
        const st = stampList().find((w) => w.id === x.id);
        if (st) { stampSet(st, { x: f.x + dx, y: f.y + dy }); svg.querySelector(`[data-stamp="${CSS.escape(x.id)}"]`)?.setAttribute('transform', `translate(${dx} ${dy}) ${stampTr0.get(x.id) ?? ''}`); }
      } else if (x.type === 'shape') {
        const sh = shapeList().find((w) => w.id === x.id), g = shapeFrom.get(x.id);
        if (sh && g) { shapeStore(sh, mapGeo(g, [1, 0, 0, 1, dx, dy])); svg.querySelector(`[data-shape="${CSS.escape(x.id)}"]`)?.setAttribute('transform', `translate(${dx} ${dy})`); }
      } else if (x.type === 'psym' || x.type === 'mark') setLabelOff(x, { x: f.x + dx, y: f.y + dy });
      else if (pg().bom) { pg().bom!.x = f.x + dx; pg().bom!.y = f.y + dy; }
    }
    // Kurzzeichen/Prozesssymbole: Blatt neu zeichnen (Bezugslinien), Ansichten und Texte stehen dann schon an der neuen Stelle
    if (d.labels) { cropFrame ||= raf(() => { cropFrame = 0; drawSheet(); }); status.textContent = `verschoben ${dx.toLocaleString('de-DE')} / ${dy.toLocaleString('de-DE')} mm${d.lock ? ' · in der Flucht – seitlich ziehen löst' : ''}`; return; }
    // Ansichten: ausgerichtete bleiben auf ihrer Linie, daran ausgerichtete wandern mit (0.136)
    const cs = centers();
    svg.querySelectorAll('[data-view]').forEach((g) => { const c = cs.get(g.getAttribute('data-view')!); if (c) g.setAttribute('transform', `translate(${c.x} ${c.y})`); });
    const br = bomInfo()?.rect;
    if (br) svg.querySelector('[data-bom]')?.setAttribute('transform', `translate(${br.x} ${br.y})`);
    status.textContent = `verschoben ${dx.toLocaleString('de-DE')} / ${dy.toLocaleString('de-DE')} mm`;
  });
  const boxRect = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  /** 0.137 Rahmen auswerten: links→rechts nur was ganz drin liegt, rechts→links alles, was er berührt */
  function boxPick(d: { start: { x: number; y: number }; cur: { x: number; y: number }; add: boolean }) {
    const r = boxRect(d.start, d.cur);
    const crossing = d.cur.x < d.start.x;
    const inside = (a: Rect) => a.x >= r.x && a.y >= r.y && a.x + a.w <= r.x + r.w && a.y + a.h <= r.y + r.h;
    const touches = (a: Rect) => a.x <= r.x + r.w && r.x <= a.x + a.w && a.y <= r.y + r.h && r.y <= a.y + a.h;
    let hit = items().filter((x) => (crossing ? touches(x.r) : inside(x.r))).map((x) => x.it);
    // 0.266 Kurzzeichen/Symbole einer mitmarkierten Ansicht wandern ohnehin mit
    const vs = new Set(hit.filter((x) => x.type === 'view').map((x) => x.id));
    hit = hit.filter((x) => !((x.type === 'psym' || x.type === 'mark') && vs.has(labelOf(x)[0])));
    pick(d.add ? [...picked, ...hit] : hit);
  }
  const up = (e: PointerEvent) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (drag?.kind === 'move' && drag.moved) { if (cropFrame) { cancelAnimationFrame(cropFrame); cropFrame = 0; } changed(drag.views); }
    if (drag?.kind === 'move' && !drag.moved && drag.pending) pick([drag.pending]);
    if (drag?.kind === 'box') { drag.el?.remove(); if (drag.moved) boxPick(drag); else if (!drag.add && picked.length) pick([]); }
    canvas.classList.remove('panning');
    if (drag?.kind === 'bomcol' && drag.moved) keepScroll(() => changed());
    if (drag?.kind === 'dimoff' && drag.moved) { if (cropFrame) { cancelAnimationFrame(cropFrame); cropFrame = 0; } keepScroll(() => changed()); }
    if (drag?.kind === 'psym') { if (drag.moved) keepScroll(() => changed()); else focusSym(drag.uid); }
    if (drag?.kind === 'mark' && drag.moved) { if (cropFrame) { cancelAnimationFrame(cropFrame); cropFrame = 0; } keepScroll(() => changed()); }
    if (drag?.kind === 'crop' && drag.moved) { if (cropFrame) { cancelAnimationFrame(cropFrame); cropFrame = 0; } keepScroll(() => changed()); }
    if (drag?.kind === 'cut' && drag.moved) { const v = pg().views.find((x) => x.id === (drag as { id: string }).id); if (v) void recomputeSection(v); }
    if (drag?.kind === 'pan' && !drag.moved && picked.length) pick([]);
    if (!pts.size) { drag = null; canvas.classList.remove('moving'); }
  };
  canvas.addEventListener('pointerup', up);
  // 0.136 Doppelklick auf eine Spaltengrenze: Breite wieder automatisch
  canvas.addEventListener('dblclick', (e) => {
    const colEl = (e.target as Element).closest('[data-bom-col]');
    const c = pg().bom;
    if (!colEl || !c || o.readOnly) return;
    const key = colEl.getAttribute('data-bom-col')!;
    if (key in c.widths) { const w = { ...c.widths }; delete w[key]; c.widths = w; keepScroll(() => changed()); }
  });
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
  let ro = new ResizeObserver(() => applyCam());
  ro.observe(canvas);
  let toolEscAt = 0;
  const onKey = (e: KeyboardEvent) => {
    const inField = !!(e.target as HTMLElement).closest('input, select, textarea');
    // 0.294 Strg + P = Zeichnung drucken (statt die ganze Seite)
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); e.stopPropagation(); if (!printPop) togglePrintPop(); return; }
    if (e.key === 'Escape' && printPop) { e.stopPropagation(); closePrintPop(); return; }
    if (inField) return;
    // 0.263 Werkzeug für Formen: Esc/Enter/Ziffern
    if (shapeTool.active() && shapeTool.key(e)) { e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') toolEscAt = Date.now(); return; }
    if ((e.ctrlKey || e.metaKey) && !o.readOnly && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      e.preventDefault(); e.stopPropagation();
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
    if (e.key === 'Escape' && dimTool) {
      e.stopPropagation();
      if (dimTool.b) delete dimTool.b; else if (dimTool.a) delete dimTool.a; else setDimTool(null);
      toolEscAt = Date.now();
      dimHint(); drawDimPreview();
    }
    // 0.263: kurz nach dem Beenden eines Werkzeugs schließt Esc nicht gleich die ganze Zeichnung
    else if (e.key === 'Escape') { e.stopPropagation(); if (picked.length) pick([]); else if (panel) { panel = null; drawSide(); } else if (Date.now() - toolEscAt > 1500) close(); }
    // 0.137 Entf löscht alles Markierte
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !o.readOnly && picked.length) { e.preventDefault(); removePicked(); }
    else if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as HTMLElement).closest('[contenteditable]')) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) setBoxMode(!boxMode); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); pick(items().map((x) => x.it)); }
    else if (e.key.startsWith('Arrow') && picked.length && !o.readOnly) {
      e.preventDefault();
      const k = e.shiftKey ? 10 : 1;
      movePicked(e.key === 'ArrowLeft' ? -k : e.key === 'ArrowRight' ? k : 0, e.key === 'ArrowUp' ? -k : e.key === 'ArrowDown' ? k : 0);
    } else if (e.key === ' ' && !spaceDown && !(e.target as HTMLElement).closest('button')) { spaceDown = true; canvas.classList.add('hand'); e.preventDefault(); }
  };
  const onKeyUp = (e: KeyboardEvent) => { shapeTool.key(e); if (e.key === ' ') { spaceDown = false; canvas.classList.remove('hand'); } };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', onKeyUp, true);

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
      await new Promise((r) => raf(() => setTimeout(r, 30)));
      try { const r = await o.computeView(specOf(v)); proj.set(k, r); lastByKind.set(kindKey(v), r); } catch (e) {
        proj.set(k, null);
        note(`${titleOf(v)} fehlgeschlagen: ${errorText(e)}`, 'err');
      }
    }
    for (const key of [...geoCache.keys()]) if ([...done].some((k) => key.startsWith(`${k}|`))) geoCache.delete(key);
    if (!closed) busy.hidden = true;
  }
  async function computeAll() {
    await computeViews(pg().views);
    if (!closed) { drawSheet(); drawSide(); }
  }

  void (async () => {
    status.textContent = 'Lädt …';
    let stored: DrawingDoc | null = null;
    try { stored = await loadDrawing(o.projectId); } catch (e) { note(`Zeichnung nicht geladen: ${errorText(e)}`, 'err'); }
    if (closed) return;
    if (stored) doc = stored;
    lastState = stateOf();
    status.textContent = stored ? 'Gespeicherter Stand' : 'Neue Zeichnung';
    drawSheet(); fitCam(); drawSide();
    await computeAll();
    if (closed) return;
    const top = topProj();
    if (!stored && top) {
      // neue Zeichnung: Ausrichtung, Blatt und Maßstab passend vorschlagen
      const v = pg().views[0];
      v.rot = autoRot(top.box);
      Object.assign(pg(), suggestSheet(rotateTop(new Float32Array(0), top.box, v.rot).box));
      const w = newView('top', 'x', fmt());
      v.line = w.line; v.hiddenW = w.hiddenW;
      // 0.135: neue Zeichnung bekommt gleich die Stückliste (rechts über dem Schriftkopf)
      if (o.bom.rows.length) { pg().bom = newBomCfg(); v.x = v.y = null; }
      geoCache.clear();
      if (!o.readOnly) changed(); else { drawSheet(); drawSide(); }
    }
    fitCam();
  })();

  // ---------- 0.265 Symbol aus der Bibliothek aufs Blatt ziehen ----------
  let libDrag: { sym: DrawSymbol; x0: number; y0: number; moved: boolean; ghost: HTMLElement | null; over: DimPt | null } | null = null;
  function libPreview() {
    svg?.querySelector('.drw-stampprev')?.remove();
    const d = libDrag;
    if (!svg || !d?.over) return;
    const { x, y } = d.over.sheet;
    svg.insertAdjacentHTML('beforeend', `<g class="drw-stampprev" transform="translate(${x} ${y})" opacity="0.6">${symbolInner(d.sym)}</g>`);
  }
  side.addEventListener('pointerdown', (e) => {
    const it = (e.target as HTMLElement).closest<HTMLElement>('[data-symlib]');
    if (!it || o.readOnly || e.button > 0) return;
    const sym = library().find((x) => x.id === it.dataset.symlib);
    if (!sym) return;
    e.preventDefault();
    libDrag = { sym, x0: e.clientX, y0: e.clientY, moved: false, ghost: null, over: null };
    const d = el.ownerDocument;
    const move = (ev: PointerEvent) => {
      const g = libDrag;
      if (!g) return;
      if (!g.moved && Math.hypot(ev.clientX - g.x0, ev.clientY - g.y0) < 5) return;
      g.moved = true;
      const r = canvas.getBoundingClientRect();
      const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      if (!g.ghost) {
        g.ghost = d.createElement('div');
        g.ghost.className = 'drw-lib-ghost';
        g.ghost.innerHTML = symPv(g.sym, 48);
        el.append(g.ghost);
      }
      g.ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 12}px)`;
      g.ghost.hidden = inside;
      g.over = inside ? dimSnap(ev.clientX, ev.clientY) : null;
      libPreview();
    };
    const up = (ev: PointerEvent) => {
      d.removeEventListener('pointermove', move);
      d.removeEventListener('pointerup', up);
      d.removeEventListener('pointercancel', up);
      const g = libDrag;
      libDrag = null;
      g?.ghost?.remove();
      svg?.querySelector('.drw-stampprev')?.remove();
      if (!g || ev.type === 'pointercancel') return;
      let at: P2 | null = null, view: string | undefined;
      if (!g.moved) at = { x: cam.x, y: cam.y };
      else if (g.over) { at = g.over.sheet; view = g.over.view; }
      if (!at) return;
      placeStamp(g.sym, at, view);
      status.textContent = `${g.sym.name} eingefügt – anklicken zum Einstellen`;
      keepScroll(() => changed());
    };
    d.addEventListener('pointermove', move);
    d.addEventListener('pointerup', up);
    d.addEventListener('pointercancel', up);
  });

  // ---------- 0.226 Eigenes Fenster (zweiter Bildschirm) und Andocken ----------
  const WIN_KEY = 'drw-window';
  let dockBadge: HTMLElement | null = null;
  let closePoll = 0;
  /** Hell/Dunkel des Hauptfensters ins eigene Fenster übernehmen */
  const themeObs = new MutationObserver(() => { if (popup && !popup.closed) syncTheme(popup.document); });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  function syncTheme(d: Document) {
    const r = document.documentElement;
    d.documentElement.lang = r.lang || 'de';
    if (r.dataset.theme) d.documentElement.dataset.theme = r.dataset.theme; else delete d.documentElement.dataset.theme;
    d.documentElement.className = r.className;
    d.documentElement.style.cssText = r.style.cssText;
  }
  /** Tastatur und Größenänderung an das Fenster hängen, in dem die Zeichnung liegt */
  function moveTo(w: Window) {
    host.document.removeEventListener('keydown', onKey, true);
    host.document.removeEventListener('keyup', onKeyUp, true);
    ro.disconnect();
    host = w;
    w.document.body.append(w.document.adoptNode(el));
    w.document.addEventListener('keydown', onKey, true);
    w.document.addEventListener('keyup', onKeyUp, true);
    const RO = (w as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver;
    ro = new RO(() => applyCam());
    ro.observe(canvas);
    el.classList.toggle('undocked', w !== window);
    raf(() => applyCam());
  }
  function undock() {
    if (popup && !popup.closed) { popup.focus(); return; }
    let pos: { x: number; y: number; w: number; h: number } | null = null;
    try { pos = JSON.parse(localStorage.getItem(WIN_KEY) ?? 'null'); } catch { /* egal */ }
    const w0 = pos?.w ?? Math.min(1400, screen.availWidth), h0 = pos?.h ?? Math.min(900, screen.availHeight);
    const feat = `popup=yes,width=${Math.round(w0)},height=${Math.round(h0)}${pos ? `,left=${Math.round(pos.x)},top=${Math.round(pos.y)}` : ''}`;
    const w = window.open('', `zeichnung-${o.projectId}`, feat);
    if (!w) { note('Das Fenster wurde vom Browser blockiert. Bitte oben in der Adressleiste „Pop-ups erlauben“ wählen und nochmal klicken.', 'err'); return; }
    const d = w.document;
    d.title = `Zeichnung · ${o.plantName} · ${__APP_VERSION__}`;
    d.head.innerHTML = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
    d.body.innerHTML = '';
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) { const l = d.createElement('link'); l.rel = 'icon'; l.href = icon.href; d.head.append(l); }
    // alle Stile der App mitnehmen (gebaute CSS-Dateien und eingebettete Stile)
    for (const s of document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')) {
      if (s.tagName === 'LINK') { const l = d.createElement('link'); l.rel = 'stylesheet'; l.href = (s as HTMLLinkElement).href; d.head.append(l); }
      else { const st = d.createElement('style'); st.textContent = s.textContent; d.head.append(st); }
    }
    syncTheme(d);
    popup = w;
    moveTo(w);
    showBadge();
    // Fenster zu (✕ oder Andocken) → Zeichnung wieder ins Hauptfenster
    w.addEventListener('pagehide', () => dock(true));
    clearInterval(closePoll);
    closePoll = window.setInterval(() => { if (!popup || popup.closed) dock(true); }, 700);
    w.focus();
  }
  function dock(fromClose = false) {
    clearInterval(closePoll);
    const w = popup;
    popup = null;
    if (w) {
      try { localStorage.setItem(WIN_KEY, JSON.stringify({ x: w.screenX, y: w.screenY, w: w.outerWidth, h: w.outerHeight })); } catch { /* egal */ }
    }
    dockBadge?.remove(); dockBadge = null;
    if (closed) return;
    if (host !== window) moveTo(window);
    if (w && !fromClose && !w.closed) w.close();
    window.focus();
  }
  /** Hinweis im Hauptfenster, solange die Zeichnung ausgelagert ist */
  function showBadge() {
    dockBadge?.remove();
    const b = document.createElement('div');
    b.className = 'drw-away';
    b.innerHTML = `<span class="drw-away-ic">${ICONS.sheet}</span><span>Zeichnung ist in eigenem Fenster</span>
      <button type="button" class="btn small" data-a="show">Zeigen</button>
      <button type="button" class="btn small accent" data-a="dock">${ICONS.dock} Andocken</button>`;
    b.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
      if (a === 'show') popup?.focus();
      if (a === 'dock') dock();
    });
    document.body.append(b);
    dockBadge = b;
  }
  /** Hauptfenster wird verlassen/neu geladen → eigenes Fenster schließen (es hängt am Hauptfenster) */
  const onMainHide = () => { if (popup && !popup.closed) { try { localStorage.setItem(WIN_KEY, JSON.stringify({ x: popup.screenX, y: popup.screenY, w: popup.outerWidth, h: popup.outerHeight })); } catch { /* egal */ } popup.close(); } };
  window.addEventListener('pagehide', onMainHide);

  function close() {
    if (closed) return;
    clearTimeout(saveTimer);
    void save();
    closed = true;
    ro.disconnect();
    host.document.removeEventListener('keydown', onKey, true);
    host.document.removeEventListener('keyup', onKeyUp, true);
    el.remove();
    dockBadge?.remove();
    themeObs.disconnect();
    window.removeEventListener('pagehide', onMainHide);
    if (popup && !popup.closed) popup.close();
    popup = null;
    o.onClose?.();
  }
  /** 0.226 schon offen? → nach vorne holen (im eigenen Fenster: dieses Fenster) */
  const update = (d: Pick<DrawingEditorOptions, 'marks' | 'bom' | 'procSyms' | 'mirrorNames' | 'twins'>) => {
    if (closed) return;
    o.marks = d.marks;
    if (d.mirrorNames) o.mirrorNames = d.mirrorNames;
    if (d.twins) o.twins = d.twins;
    o.bom = d.bom;
    o.procSyms = d.procSyms;
    drawSheet();
    drawSide();
  };
  const api: DrawingEditorApi = Object.assign(close, { focus: () => { if (popup && !popup.closed) popup.focus(); else window.focus(); }, isOpen: () => !closed, update });
  return api;
}
