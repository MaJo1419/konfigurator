/**
 * 0.280 Sicherheitszaun im 3D: zeichnen (Punkte klicken, Raster/Winkel/Fang), Eckpunkte ziehen,
 * Türen und Hydraulikelement per Ziehen in ein Feld setzen (R / Mausrad = drehen), aus dem Zaun ziehen = entfernen.
 * Keine Daten – meldet Änderungen über die Rückrufe (Punkte in Weltkoordinaten, mm).
 */
import * as THREE from 'three';
import {
  FENCE, fenceLayout, fenceWidth, insertCorner, nearestField, placeInsert, slotAt, snapNext,
  type Fence, type FenceInsert, type FencePt, type FenceXY,
} from '@/domain/fence';
import { buildFence, disposeFence, fenceLook, type FenceLook } from './fence-object';
import type { PlantScene, SceneInput } from './plant-scene';

export interface FenceSel {
  id: string;
  /** gewählter Eckpunkt */
  corner?: number;
  /** gewählte Tür/Hydraulik (id des Einsatzes) */
  insert?: string;
  /** 0.429 (Basti): gewählte Felder (Feldnummern) – Strg/Shift + Klick wählt mehrere, zum Einfärben */
  fields?: number[];
}

/** was man gerade in den Zaun zieht */
export interface InsertSpec { kind: 'door' | 'hyd' | 'portal' | 'slide'; width: number; hinge?: 'L' | 'R'; swing?: 'in' | 'out' }

export interface FenceLayerState {
  fences: Fence[];
  /** Eckpunkte je Zaun wie heute (mitgewandert) */
  world: Map<string, FenceXY[]>;
  center: FencePt | null;
  sel: FenceSel | null;
  readOnly: boolean;
  grid: number;
  /** 0.282 (Basti): Oberkante Sägeboden (Z der Grundplatten-Unterkante) aus den Verkaufs-Infos */
  z?: number;
  /** 0.286: Kurzzeichen je Einsatz-id (SHy1 …) */
  tags?: Map<string, string>;
}

export interface FenceLayer {
  group: THREE.Group;
  input: SceneInput;
  update(st: FenceLayerState): void;
  /** neuen Zaun zeichnen; `from` = erster Punkt schon gesetzt (0.448: Abzweig/T an einem Eckpunkt) */
  startDraw(from?: FenceXY): void;
  /** 0.429 (Basti): offenen Zaun am Ende (oder am Anfang) weiterzeichnen */
  continueDraw(id: string, atStart: boolean): void;
  stopDraw(finish?: boolean): void;
  isDrawing(): boolean;
  /** aus der Leiste ziehen (Zeiger ist unten) */
  dragNew(spec: InsertSpec, e: PointerEvent): void;
  dispose(): void;
}

export interface FenceLayerOptions {
  scene: PlantScene;
  /** Hinweis-Element für Länge/Felder beim Zeichnen und Ziehen */
  host: HTMLElement;
  onSelect(sel: FenceSel | null): void;
  /** neuer Zaun fertig gezeichnet */
  onCreate(pts: FenceXY[], closed: boolean): void;
  /** 0.429: Zaun weitergezeichnet – neue Punkte in Zeichenrichtung (ohne Ansatzpunkt) */
  onExtend(id: string, add: FenceXY[], atStart: boolean, close?: boolean): void;
  /** Zaun geändert (Punkte wie heute) */
  onChange(id: string, patch: Partial<Pick<Fence, 'pts' | 'inserts' | 'closed'>>): void;
  /** Einsatz von Zaun `from` nach `to` (oder aus dem Zaun heraus = to null) */
  onMoveInsert(from: string | null, to: string | null, ins: FenceInsert): void;
  /** Zeichnen an/aus (Knopf nachführen) */
  onDrawState(on: boolean): void;
  onReadOnlyTry(): void;
}

const SNAP_PX = 14;
const ORIENT: { hinge: 'L' | 'R'; swing: 'in' | 'out' }[] = [
  { hinge: 'L', swing: 'in' }, { hinge: 'R', swing: 'in' }, { hinge: 'R', swing: 'out' }, { hinge: 'L', swing: 'out' },
];

export function nextOrientation(i: { kind?: string; hinge?: 'L' | 'R'; swing?: 'in' | 'out' }): { hinge: 'L' | 'R'; swing?: 'in' | 'out' } {
  const k = ORIENT.findIndex((o) => o.hinge === (i.hinge ?? 'L') && o.swing === (i.swing ?? 'in'));
  return ORIENT[(k + 1) % ORIENT.length];
}

const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');

export function createFenceLayer(o: FenceLayerOptions): FenceLayer {
  const group = new THREE.Group();
  group.name = 'fences';
  const look = fenceLook();
  // gläsern: gleiche Teile, durchsichtige Materialien
  const glassLook: FenceLook = {
    ...look,
    post: look.post.clone(), plate: look.plate.clone(), frame: look.frame.clone(), hyd: look.hyd.clone(), pass: look.pass.clone(),
    mesh: look.mesh.clone(),
  };
  for (const m of [glassLook.post, glassLook.plate, glassLook.frame, glassLook.hyd, glassLook.pass]) { m.transparent = true; m.opacity = 0.18; m.depthWrite = false; }
  glassLook.mesh.opacity = 0.18;
  const ghostLook: FenceLook = {
    ...glassLook,
    post: glassLook.post.clone(), plate: glassLook.plate.clone(), frame: glassLook.frame.clone(), hyd: glassLook.hyd.clone(), mesh: glassLook.mesh.clone(),
  };
  for (const m of [ghostLook.post, ghostLook.plate, ghostLook.frame, ghostLook.hyd]) { m.color.set(0x2563eb); m.opacity = 0.45; }
  ghostLook.mesh.color.set(0x2563eb); ghostLook.mesh.opacity = 0.45;
  const toNormal = new Map<THREE.Material, THREE.Material>([
    [glassLook.post, look.post], [glassLook.plate, look.plate], [glassLook.frame, look.frame], [glassLook.hyd, look.hyd], [glassLook.pass, look.pass], [glassLook.mesh, look.mesh],
  ]);
  const swapped: { m: THREE.Mesh | THREE.LineSegments; was: THREE.Material }[] = [];
  group.userData.normal = (on: boolean) => {
    if (on) {
      group.traverse((x) => {
        const m = x as THREE.Mesh;
        const n = m.material && toNormal.get(m.material as THREE.Material);
        if (n) { swapped.push({ m, was: m.material as THREE.Material }); m.material = n; }
      });
    } else { for (const s of swapped) s.m.material = s.was; swapped.length = 0; }
  };

  let st: FenceLayerState = { fences: [], world: new Map(), center: null, sel: null, readOnly: false, grid: 100 };
  const built = new Map<string, { key: string; obj: THREE.Group; fields: ReturnType<typeof fenceLayout>['fields'] }>();
  const handles = new THREE.Group();
  handles.name = 'fence-ui';
  group.add(handles);

  // ---------- Hinweis-Schild ----------
  const tip = document.createElement('div');
  tip.className = 'fence-tip';
  tip.hidden = true;
  document.body.append(tip);
  const showTip = (html: string | null, x = 0, y = 0) => {
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html;
    tip.hidden = false;
    tip.style.left = `${Math.round(x + 18)}px`;
    tip.style.top = `${Math.round(y + 18)}px`;
  };

  // ---------- Hilfen ----------
  const floorOf = (ray: THREE.Ray): FencePt | null => {
    const hit = new THREE.Vector3();
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -(st.z ?? 0)), hit) ? [hit.x, hit.y] : null;
  };
  /** mm je Bildschirmpunkt an dieser Stelle */
  const mmPerPx = (x: number, y: number) => {
    const a = floorOf(o.scene.rayAt(x, y)), b = floorOf(o.scene.rayAt(x + 20, y));
    return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) / 20 : 10;
  };
  const worldOf = (f: Fence): FenceXY[] => st.world.get(f.id) ?? f.pts;
  const fenceById = (id: string) => st.fences.find((f) => f.id === id);

  function machineCorners(): FencePt[] {
    const out: FencePt[] = [];
    for (const b of o.scene.itemBoxes().values()) for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) out.push([x, y]);
    return out;
  }

  /** Punkt zum Zeichnen einrasten: Startpunkt (schließen), DWG/DXF, Maschinen-Ecken, andere Zaunpunkte, sonst Raster + 45° */
  function snapDraw(p: FencePt, prev: FencePt | null, cx: number, cy: number, extra: FencePt[] = []): { p: FencePt; how: string } {
    const tol = mmPerPx(cx, cy) * SNAP_PX;
    let best: { p: FencePt; d: number; how: string } | null = null;
    const take = (q: FencePt, how: string) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d <= tol && (!best || d < best.d)) best = { p: q, d, how }; };
    for (const q of extra) take(q, 'Punkt');
    for (const f of st.fences) for (const q of worldOf(f)) take([q.x, q.y], 'Zaun');
    // 0.429 (Basti): jeder Pfosten eines Zauns rastet ein (Abzweig an einen bestehenden Zaun)
    for (const q of postsAll()) take(q, 'Zaunpfosten');
    for (const q of machineCorners()) take(q, 'Maschinen-Ecke');
    const bg = o.scene.backdropSnap(p[0], p[1], tol);
    if (bg) take([bg.x, bg.y], 'Hintergrund');
    if (best) return { p: (best as { p: FencePt }).p, how: (best as { how: string }).how };
    // 0.281 (Basti): Zaun rastet immer im 250-mm-Raster ein – unabhängig vom Raster der Maschinen und vom sichtbaren 1-m-Raster
    return { p: snapNext(prev, p, FENCE.snap), how: '' };
  }

  /** 0.429: alle Pfosten aller sichtbaren Zäune (wie heute) */
  function postsAll(): FencePt[] {
    const out: FencePt[] = [];
    for (const f of st.fences) if (!f.off) out.push(...fenceLayout({ ...f, pts: worldOf(f) }).posts);
    return out;
  }
  /**
   * 0.429 (Basti): an der Anschlussstelle nur EIN Pfosten. Ein Ende eines offenen Zauns lässt seinen Pfosten weg, wenn dort
   * ein Pfosten eines anderen Zauns steht – mitten im anderen Zaun immer; Ende an Ende behält der zuerst gezeichnete seinen.
   */
  function sharedEnds(): Map<string, { start: boolean; end: boolean }> {
    const out = new Map<string, { start: boolean; end: boolean }>();
    const lays = st.fences.filter((f) => !f.off).map((f, i) => ({ f, i, lay: fenceLayout({ ...f, pts: worldOf(f) }) }));
    const near = (a: FencePt, b: FencePt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
    for (const A of lays) {
      if (A.f.closed || !A.lay.fields.length) continue;
      const ends: [FencePt, 'start' | 'end'][] = [[A.lay.posts[0], 'start'], [A.lay.posts[A.lay.posts.length - 1], 'end']];
      const r = { start: false, end: false };
      for (const [p, which] of ends) {
        for (const B of lays) {
          if (B === A) continue;
          const k = B.lay.posts.findIndex((q) => near(q, p));
          if (k < 0) continue;
          const bEnd = !B.f.closed && (k === 0 || k === B.lay.posts.length - 1);
          if (!bEnd || B.i < A.i) { r[which] = true; break; }
        }
      }
      if (r.start || r.end) out.set(A.f.id, r);
    }
    return out;
  }
  let shared = new Map<string, { start: boolean; end: boolean }>();

  // ---------- Aufbauen ----------
  function rebuild(f: Fence, pts: FenceXY[], ghost = false): void {
    const sel = st.sel?.id === f.id;
    const sh = ghost ? undefined : shared.get(f.id);
    const key = JSON.stringify([pts, f.closed, f.width, f.passStart, f.inserts, f.glass, f.off, sel, st.center, ghost, (f.inserts ?? []).map((x) => x.id).map((id) => st.tags?.get(id) ?? ''),
      f.color, f.segColors, f.fieldColors, sh]);
    const old = built.get(f.id);
    if (old && old.key === key) return;
    if (old) { group.remove(old.obj); disposeFence(old.obj); }
    const b = buildFence(f, pts, st.center, ghost ? ghostLook : f.glass ? glassLook : look, {
      showPass: sel, ...(ghost || !st.tags ? {} : { tags: st.tags }),
      colors: !ghost && !f.glass, skipStart: sh?.start, skipEnd: sh?.end,
    });
    b.group.visible = !f.off;
    group.add(b.group);
    built.set(f.id, { key, obj: b.group, fields: b.fields });
  }

  function drawHandles() {
    for (const c of [...handles.children]) { handles.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    const f = st.sel ? fenceById(st.sel.id) : null;
    if (!f || drawing) return;
    const pts = drag?.kind === 'corner' && drag.id === f.id ? drag.pts : worldOf(f);
    pts.forEach((p, i) => {
      const on = st.sel?.corner === i;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(140, 140, 30, 28), new THREE.MeshBasicMaterial({ color: on ? 0x2563eb : 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }));
      m.rotation.x = Math.PI / 2;
      m.position.set(p.x, p.y, 2150);
      m.renderOrder = 10;
      m.userData.glow = true;
      m.userData.corner = i;
      m.userData.fence = f.id;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(140, 22, 8, 32), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false }));
      ring.renderOrder = 11;
      ring.userData.glow = true;
      ring.position.copy(m.position);
      handles.add(m, ring);
      // Stiel zum Boden
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p.x, p.y, 0), new THREE.Vector3(p.x, p.y, 2150)]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x0ea5e9 }));
      handles.add(l);
    });
    // gewählte Tür/Hydraulik markieren
    const b = built.get(f.id);
    const fi = st.sel?.insert ? b?.fields.findIndex((x) => x.insert?.id === st.sel!.insert) ?? -1 : -1;
    if (b && fi >= 0) handles.add(fieldGlow(b.fields[fi].a, b.fields[fi].b, 0x2563eb));
    // 0.429: gewählte Felder (zum Einfärben)
    if (b) for (const k of st.sel?.fields ?? []) { const x = b.fields[k]; if (x) handles.add(fieldGlow(x.a, x.b, 0x2563eb)); }
  }

  function fieldGlow(a: FencePt, b: FencePt, color: number): THREE.Mesh {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(1, len), 160, 2200), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }));
    m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1100);
    m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
    m.userData.glow = true;
    m.renderOrder = 3;
    return m;
  }

  function refresh() {
    shared = sharedEnds();
    const ids = new Set(st.fences.map((f) => f.id));
    for (const [id, b] of built) if (!ids.has(id)) { group.remove(b.obj); disposeFence(b.obj); built.delete(id); }
    for (const f of st.fences) {
      if (drag?.kind === 'corner' && drag.id === f.id) rebuild(f, drag.pts);
      else if (drag?.kind === 'insert' && drag.target?.id === f.id) rebuild(drag.target.fence, worldOf(f), false);
      else if (drag?.kind === 'insert' && drag.from === f.id) { const id = drag.ins.id; rebuild({ ...f, inserts: (f.inserts ?? []).filter((x) => x.id !== id) }, worldOf(f)); }
      else rebuild(f, worldOf(f));
    }
    drawHandles();
  }

  // ---------- Zeichnen ----------
  /** `cont` (0.429): Weiterzeichnen an Zaun `id` – pts[0] ist der Ansatzpunkt (Ende bzw. Anfang des Zauns) */
  let drawing: {
    pts: FencePt[]; hover: FencePt | null; preview: THREE.Group | null; line: THREE.Line | null; cont?: { id: string; atStart: boolean; corner: number };
    /** 0.447 (Basti): getippte Länge der nächsten Strecke (mm), Richtung = Maus */
    typed?: string;
  } | null = null;
  /** letzte Mausposition beim Zeichnen (für den Hinweis nach Tastatur-Eingabe) */
  let drawXY: [number, number] | null = null;
  /** Richtung der nächsten Strecke: zur Maus, sonst wie die letzte Strecke, sonst +Y */
  function typedDir(): [number, number] {
    const d = drawing!, n = d.pts.length, last = d.pts[n - 1];
    if (d.hover) { const dx = d.hover[0] - last[0], dy = d.hover[1] - last[1], l = Math.hypot(dx, dy); if (l > 1) return [dx / l, dy / l]; }
    if (n >= 2) { const a = d.pts[n - 2], dx = last[0] - a[0], dy = last[1] - a[1], l = Math.hypot(dx, dy); if (l > 1) return [dx / l, dy / l]; }
    return [0, 1];
  }
  const typedLen = (): number => Number((drawing?.typed ?? '').replace(',', '.'));
  const drawFence = (): Fence => ({ id: '__draw', pts: (drawing?.pts ?? []).concat(drawing?.hover ? [drawing.hover] : []).map((p) => ({ x: p[0], y: p[1] })) });

  function drawPreview(cx?: number, cy?: number, how = '') {
    if (!drawing) return;
    if (drawing.preview) { group.remove(drawing.preview); disposeFence(drawing.preview); drawing.preview = null; }
    if (drawing.line) { group.remove(drawing.line); drawing.line.geometry.dispose(); drawing.line = null; }
    const f = drawFence();
    if (f.pts.length >= 2) {
      const b = buildFence(f, f.pts, st.center, ghostLook);
      drawing.preview = b.group;
      group.add(b.group);
    }
    const all = f.pts.map((p) => new THREE.Vector3(p.x, p.y, 15));
    if (all.length) {
      drawing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(all), new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false }));
      drawing.line.renderOrder = 12;
      group.add(drawing.line);
    }
    if (cx === undefined || cy === undefined) return;
    const n = drawing.pts.length;
    if (n && drawing.typed !== undefined) {
      const v = typedLen();
      showTip(`<b>Länge: ${drawing.typed}<span class="fence-caret">|</span> mm</b>`
        + `${v >= FENCE.minSeg ? ` · ${(() => { const lay = fenceLayout({ id: 'x', pts: [{ x: 0, y: 0 }, { x: 0, y: v }] }); const std = lay.fields.filter((x) => x.kind === 'std').length; const pass = lay.fields.filter((x) => x.kind === 'pass'); return `${std}× Standard${pass.length ? ` + Passfeld ${pass.map((x) => fmt(x.width)).join(' / ')} mm` : ''}`; })()}` : ''}`
        + `<br><span class="muted">Richtung = Maus · Enter = Ecke setzen · ⌫ = Ziffer weg · Esc = Eingabe weg</span>`, cx, cy);
      return;
    }
    if (!n) { showTip(`<b>Zaun zeichnen</b><br>Ersten Punkt klicken${how ? ` · rastet ein: ${how}` : ''}`, cx, cy); return; }
    if (!drawing.hover) { showTip(`<b>${drawing.cont && n === 1 ? 'Weiterzeichnen' : `Ecke ${n} gesetzt`}</b><br><span class="muted">nächste Ecke klicken · Doppelklick/Enter = fertig</span>`, cx, cy); return; }
    const last = drawing.pts[n - 1];
    const len = Math.hypot(drawing.hover[0] - last[0], drawing.hover[1] - last[1]);
    const lay = fenceLayout({ id: 'x', pts: [{ x: last[0], y: last[1] }, { x: drawing.hover[0], y: drawing.hover[1] }] });
    const std = lay.fields.filter((x) => x.kind === 'std').length;
    const pass = lay.fields.filter((x) => x.kind === 'pass');
    const ct = closeTargets()[0];
    const closing = !!ct && Math.hypot(drawing.hover[0] - ct[0], drawing.hover[1] - ct[1]) < 1;
    showTip(`<b>${fmt(len)} mm</b> · ${std}× Standard${pass.length ? ` + Passfeld ${pass.map((x) => fmt(x.width)).join(' / ')} mm` : ''}`
      + `${how ? `<br><span class="muted">rastet ein: ${how}</span>` : ''}`
      + `<br><span class="muted">${closing ? 'Klick = Zaun schließen' : drawing.cont && n === 1 ? 'Weiterzeichnen: nächste Ecke klicken · Esc = nur Eckpunkt wählen' : 'Klick = Ecke · oder Länge tippen + Enter · Doppelklick/Enter = fertig · Esc = abbrechen · ⌫ = letzte Strecke neu'}</span>`, cx, cy);
  }

  /** 0.429: anderes Ende des Zauns, an dem weitergezeichnet wird */
  function contOther(): FencePt | null {
    const c = drawing?.cont;
    const f = c ? fenceById(c.id) : null;
    if (!c || !f) return null;
    const w = worldOf(f);
    const q = c.atStart ? w[w.length - 1] : w[0];
    return q ? [q.x, q.y] : null;
  }
  /** Punkte, auf die man zum Schließen klicken kann */
  function closeTargets(): FencePt[] {
    if (!drawing) return [];
    if (drawing.cont) { const q = contOther(); return q ? [q] : []; }
    return drawing.pts.length >= 3 ? [drawing.pts[0]] : [];
  }

  function finishDraw(closed: boolean) {
    if (!drawing) return;
    const pts = drawing.pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) >= FENCE.minSeg);
    const cont = drawing.cont;
    endDraw();
    if (cont) {
      // bis zum anderen Ende des Zauns gezeichnet = Zaun schließen
      const f = fenceById(cont.id), w = f ? worldOf(f) : [];
      const other = w.length ? (cont.atStart ? w[w.length - 1] : w[0]) : null;
      const last = pts[pts.length - 1];
      const close = !!other && pts.length >= 2 && w.length + pts.length - 1 >= 3 && Math.hypot(last[0] - other.x, last[1] - other.y) < 1;
      const add = (close ? pts.slice(1, -1) : pts.slice(1)).map((p) => ({ x: p[0], y: p[1] }));
      if (add.length || close) o.onExtend(cont.id, add, cont.atStart, close);
      else o.onSelect({ id: cont.id, corner: cont.corner });
      return;
    }
    if (pts.length >= 2) o.onCreate(pts.map((p) => ({ x: p[0], y: p[1] })), closed && pts.length >= 3);
  }
  function endDraw() {
    if (!drawing) return;
    if (drawing.preview) { group.remove(drawing.preview); disposeFence(drawing.preview); }
    if (drawing.line) { group.remove(drawing.line); drawing.line.geometry.dispose(); }
    drawing = null;
    drawXY = null;
    showTip(null);
    window.removeEventListener('keydown', onDrawKey, true);
    o.onDrawState(false);
    drawHandles();
  }
  const onDrawKey = (e: KeyboardEvent) => {
    if (!drawing) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
    // 0.447 (Basti): Länge per Tastatur – Ziffern tippen, Enter setzt die Ecke in Mausrichtung
    const n = drawing.pts.length;
    const redraw = () => drawPreview(drawXY?.[0], drawXY?.[1]);
    if (n && !e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9]$/.test(e.key) || (drawing.typed !== undefined && (e.key === ',' || e.key === '.'))) {
      e.preventDefault(); e.stopImmediatePropagation();
      const t = (drawing.typed ?? '') + e.key;
      if (/^\d{0,6}([.,]\d{0,1})?$/.test(t)) drawing.typed = t;
      redraw();
      return;
    }
    if (drawing.typed !== undefined) {
      if (e.key === 'Enter') {
        e.preventDefault(); e.stopImmediatePropagation();
        const v = Math.round(typedLen());
        if (!(v >= FENCE.minSeg)) { drawing.typed = undefined; redraw(); return; }
        const [dx, dy] = typedDir(), last = drawing.pts[n - 1];
        const q: FencePt = [Math.round(last[0] + dx * v), Math.round(last[1] + dy * v)];
        drawing.pts.push(q);
        drawing.typed = undefined;
        // Maus zeigt weiter in dieselbe Richtung – Vorschau ab der neuen Ecke
        drawing.hover = null;
        redraw();
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); drawing.typed = drawing.typed.slice(0, -1) || undefined; redraw(); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); drawing.typed = undefined; redraw(); return; }
    }
    if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); finishDraw(false); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (drawing.pts.length >= 2 || drawing.cont) finishDraw(false); else endDraw(); }
    else if (e.key === 'Backspace' || e.key === 'Delete') {
      // 0.448 (Basti): letzte Strecke wieder „aktiv“ – ihr Endpunkt hängt wieder an der Maus, neu zeigen oder Länge tippen
      e.preventDefault(); e.stopImmediatePropagation();
      if (!drawing.cont || drawing.pts.length > 1) { const q = drawing.pts.pop(); if (q && drawing.pts.length) drawing.hover = q; }
      drawPreview(drawXY?.[0], drawXY?.[1]);
    }
  };

  // ---------- Ziehen (Ecke, Tür) ----------
  type Drag =
    | { kind: 'corner'; id: string; i: number; pts: FenceXY[]; sx: number; sy: number; moved: boolean; pointer: number }
    | { kind: 'insert'; ins: FenceInsert; from: string | null; target: { id: string; fence: Fence } | null; sx: number; sy: number; moved: boolean; pointer: number; isNew: boolean };
  let drag: Drag | null = null;
  let downEmpty: { x: number; y: number } | null = null;

  /** bestes Ziel-Feld für einen Einsatz unter dem Zeiger */
  function targetAt(cx: number, cy: number, ins: FenceInsert): { id: string; fence: Fence } | null {
    const p = floorOf(o.scene.rayAt(cx, cy));
    if (!p) return null;
    const tol = Math.max(700, mmPerPx(cx, cy) * 40);
    let best: { id: string; fence: Fence; d: number } | null = null;
    for (const f of st.fences) {
      if (f.off) continue;
      const base: Fence = { ...f, pts: worldOf(f), inserts: (f.inserts ?? []).filter((x) => x.id !== ins.id) };
      const lay = fenceLayout(base);
      const n = nearestField(lay, p);
      if (!n || n.dist > tol || (best && n.dist >= best.d)) continue;
      const s = slotAt(lay, n.index);
      const next = placeInsert(base, { ...ins, seg: s.seg, slot: s.slot });
      best = { id: f.id, fence: { ...next, pts: f.pts }, d: n.dist };
    }
    return best && { id: best.id, fence: best.fence };
  }

  function insertTip(cx: number, cy: number) {
    if (drag?.kind !== 'insert') return;
    const i = drag.ins;
    const what = i.kind === 'door' ? `Tür ${i.width} · Anschlag ${i.hinge === 'R' ? 'rechts' : 'links'} · geht nach ${i.swing === 'out' ? 'außen' : 'innen'} auf` : i.kind === 'slide' ? `Schiebetür ${Math.round(i.width)} mm · schiebt nach ${i.hinge === 'R' ? 'rechts' : 'links'} · Flügel ${i.swing === 'in' ? 'innen' : 'außen'}` : i.kind === 'portal' ? `Portal ${Math.round(i.width)} mm · Gitter 600 hoch ab 1200` : 'Hydraulikelement';
    showTip(`<b>${what}</b><br><span class="muted">${drag.target ? 'Loslassen = hier einsetzen' : drag.isNew ? 'auf ein Zaunfeld ziehen' : 'Loslassen = aus dem Zaun nehmen'}${i.kind === 'door' ? ' · R oder Mausrad = drehen' : i.kind === 'slide' ? ' · R oder Mausrad = Richtung/Seite wechseln' : ''}</span>`, cx, cy);
  }

  const onDragKey = (e: KeyboardEvent) => {
    if (drag?.kind !== 'insert') return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancelDrag(); return; }
    if ((e.key === 'r' || e.key === 'R') && (drag.ins.kind === 'door' || drag.ins.kind === 'slide')) { e.preventDefault(); e.stopImmediatePropagation(); turnDragged(); }
  };
  const onDragWheel = (e: WheelEvent) => {
    if (drag?.kind !== 'insert' || (drag.ins.kind !== 'door' && drag.ins.kind !== 'slide')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    turnDragged();
  };
  let lastXY: [number, number] = [0, 0];
  function turnDragged() {
    if (drag?.kind !== 'insert') return;
    drag.ins = { ...drag.ins, ...nextOrientation(drag.ins) } as FenceInsert;
    drag.moved = true;
    drag.target = targetAt(lastXY[0], lastXY[1], drag.ins);
    refresh();
    if (drag.target) ghostGlow();
    insertTip(lastXY[0], lastXY[1]);
  }
  function ghostGlow() {
    if (drag?.kind !== 'insert' || !drag.target) return;
    const b = built.get(drag.target.id);
    const id = drag.ins.id;
    const fi = b?.fields.findIndex((x) => x.insert?.id === id) ?? -1;
    if (b && fi >= 0) handles.add(fieldGlow(b.fields[fi].a, b.fields[fi].b, 0x16a34a));
  }

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    lastXY = [e.clientX, e.clientY];
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 5) return;
    drag.moved = true;
    e.preventDefault();
    if (drag.kind === 'corner') {
      const f = fenceById(drag.id);
      if (!f) return;
      const pts = worldOf(f);
      const p = floorOf(o.scene.rayAt(e.clientX, e.clientY));
      if (!p) return;
      const prevI = drag.i > 0 ? drag.i - 1 : f.closed ? pts.length - 1 : -1;
      const prev = prevI >= 0 ? pts[prevI] : null;
      const ci = drag.i;
      const others = pts.filter((_, k) => k !== ci && k !== prevI).map((q) => [q.x, q.y] as FencePt);
      const s = snapDraw(p, prev ? [prev.x, prev.y] : null, e.clientX, e.clientY, others);
      drag.pts = pts.map((q, k) => (k === ci ? { x: s.p[0], y: s.p[1] } : q));
      refresh();
      const a = prev ? Math.hypot(s.p[0] - prev.x, s.p[1] - prev.y) : 0;
      showTip(`<b>Eckpunkt ${drag.i + 1}</b>${prev ? ` · ${fmt(a)} mm zum vorigen` : ''}${s.how ? `<br><span class="muted">rastet ein: ${s.how}</span>` : ''}`, e.clientX, e.clientY);
    } else {
      drag.target = targetAt(e.clientX, e.clientY, drag.ins);
      refresh();
      ghostGlow();
      insertTip(e.clientX, e.clientY);
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    stopListen();
    drag = null;
    showTip(null);
    if (d.kind === 'corner') {
      if (d.moved) o.onChange(d.id, { pts: d.pts });
      // 0.429 (Basti): Klick (ohne Ziehen) auf Anfang/Ende eines offenen Zauns = von dort weiterzeichnen
      const f = fenceById(d.id);
      const n = f ? worldOf(f).length : 0;
      if (!d.moved && f && !f.closed && n >= 2 && (d.i === 0 || d.i === n - 1) && !st.readOnly) { refresh(); startCont(d.id, d.i === 0); return; }
      o.onSelect({ id: d.id, corner: d.i });
    } else if (!d.moved) {
      if (d.from) o.onSelect({ id: d.from, insert: d.ins.id });
    } else if (d.target) {
      const placed = d.target.fence.inserts?.find((x) => x.id === d.ins.id);
      if (placed) o.onMoveInsert(d.from, d.target.id, placed);
      o.onSelect({ id: d.target.id, insert: d.ins.id });
    } else if (d.from) o.onMoveInsert(d.from, null, d.ins);
    refresh();
  };
  function cancelDrag() { stopListen(); drag = null; showTip(null); refresh(); }
  function listen() {
    document.addEventListener('pointermove', onMove, { capture: true });
    document.addEventListener('pointerup', onUp, { capture: true });
    document.addEventListener('pointercancel', cancelDrag as () => void, { capture: true });
    window.addEventListener('keydown', onDragKey, true);
    window.addEventListener('wheel', onDragWheel, { capture: true, passive: false });
  }
  function stopListen() {
    document.removeEventListener('pointermove', onMove, { capture: true });
    document.removeEventListener('pointerup', onUp, { capture: true });
    document.removeEventListener('pointercancel', cancelDrag as () => void, { capture: true });
    window.removeEventListener('keydown', onDragKey, true);
    window.removeEventListener('wheel', onDragWheel, { capture: true });
  }

  // ---------- Treffer ----------
  function hitAt(ray: THREE.Ray): { fence: string; field?: number; corner?: number; dist: number } | null {
    const rc = new THREE.Raycaster(ray.origin, ray.direction);
    rc.params.Line = { threshold: 0 };
    const hs = rc.intersectObjects(handles.children, false).find((h) => h.object.userData.corner !== undefined);
    if (hs) return { fence: hs.object.userData.fence as string, corner: hs.object.userData.corner as number, dist: 0 };
    const objs = [...built.values()].filter((b) => b.obj.visible).map((b) => b.obj);
    const h = rc.intersectObjects(objs, true).find((x) => (x.object as THREE.Mesh).isMesh && x.object.userData.fence && !x.object.userData.glow);
    if (h) return { fence: h.object.userData.fence as string, field: h.object.userData.field as number | undefined, dist: h.distance };
    // Gitter ist nur aus Linien: Treffer über die Fläche des Felds (Boden-Projektion des Strahls auf Höhe 1 m)
    const p = new THREE.Vector3();
    if (!ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -((st.z ?? 0) + 1000)), p)) return null;
    let best: { fence: string; field: number; dist: number } | null = null;
    for (const f of st.fences) {
      if (f.off) continue;
      const b = built.get(f.id);
      if (!b) continue;
      const lay = { fields: b.fields, posts: [], endPost: false, length: 0, dropped: [] };
      const n = nearestField(lay, [p.x, p.y]);
      if (n && n.dist < 120 && (!best || n.dist < best.dist)) best = { fence: f.id, field: n.index, dist: ray.origin.distanceTo(p) };
    }
    return best;
  }

  const input: SceneInput = {
    down(e, ray, machineAt) {
      if (e.button !== 0) return false;
      if (drawing) {
        const p = floorOf(ray);
        if (!p) return true;
        const n = drawing.pts.length;
        const oe = contOther();
        const s = snapDraw(p, n ? drawing.pts[n - 1] : null, e.clientX, e.clientY, closeTargets());
        if (!drawing.cont && n >= 3 && Math.hypot(s.p[0] - drawing.pts[0][0], s.p[1] - drawing.pts[0][1]) < 1) { finishDraw(true); return true; }
        // 0.429: beim Weiterzeichnen auf das andere Ende des Zauns = Zaun schließen
        if (oe && n >= 1 && Math.hypot(s.p[0] - oe[0], s.p[1] - oe[1]) < 1) { drawing.pts.push(s.p); finishDraw(true); return true; }
        if (n && Math.hypot(s.p[0] - drawing.pts[n - 1][0], s.p[1] - drawing.pts[n - 1][1]) < FENCE.minSeg) { if (n >= 2) finishDraw(false); return true; }
        drawing.pts.push(s.p);
        drawing.hover = null;
        drawing.typed = undefined;
        drawPreview(e.clientX, e.clientY, s.how);
        return true;
      }
      const h = hitAt(ray);
      if (!h || h.dist > machineAt) {
        if (st.sel) downEmpty = { x: e.clientX, y: e.clientY };
        return false;
      }
      const f = fenceById(h.fence);
      if (!f) return false;
      const b = built.get(f.id);
      const field = h.field !== undefined ? b?.fields[h.field] : undefined;
      if (st.readOnly) { o.onSelect({ id: f.id, ...(field?.insert ? { insert: field.insert.id } : {}) }); return true; }
      if (h.corner !== undefined) {
        drag = { kind: 'corner', id: f.id, i: h.corner, pts: worldOf(f), sx: e.clientX, sy: e.clientY, moved: false, pointer: e.pointerId };
        listen();
        o.onSelect({ id: f.id, corner: h.corner });
        return true;
      }
      if (field?.insert) {
        drag = { kind: 'insert', ins: field.insert, from: f.id, target: null, sx: e.clientX, sy: e.clientY, moved: false, pointer: e.pointerId, isNew: false };
        lastXY = [e.clientX, e.clientY];
        listen();
        return true;
      }
      // 0.429 (Basti): Feld anklicken wählt Zaun + Feld (zum Einfärben), Strg/Shift = mehrere Felder
      if (h.field !== undefined && field) {
        const multi = (e.ctrlKey || e.metaKey || e.shiftKey) && st.sel?.id === f.id && !st.sel.insert;
        const now = multi ? [...(st.sel?.fields ?? [])] : [];
        const k = now.indexOf(h.field);
        if (k >= 0) now.splice(k, 1); else now.push(h.field);
        o.onSelect({ id: f.id, ...(now.length ? { fields: now } : {}) });
        return true;
      }
      o.onSelect({ id: f.id });
      return true;
    },
    hover(e, ray) {
      if (drawing) {
        const p = floorOf(ray);
        const n = drawing.pts.length;
        if (p) {
          drawXY = [e.clientX, e.clientY];
          const s = snapDraw(p, n ? drawing.pts[n - 1] : null, e.clientX, e.clientY, closeTargets());
          const same = drawing.hover && drawing.hover[0] === s.p[0] && drawing.hover[1] === s.p[1];
          drawing.hover = s.p;
          if (!same) drawPreview(e.clientX, e.clientY, s.how);
          else { tip.style.left = `${Math.round(e.clientX + 18)}px`; tip.style.top = `${Math.round(e.clientY + 18)}px`; }
        }
        return 'crosshair';
      }
      if (drag) return 'grabbing';
      const h = hitAt(ray);
      if (!h) return null;
      if (h.corner !== undefined) return st.readOnly ? 'pointer' : 'move';
      const field = h.field !== undefined ? built.get(h.fence)?.fields[h.field] : undefined;
      return field?.insert && !st.readOnly ? 'grab' : 'pointer';
    },
    dblclick(_e, ray) {
      if (drawing) return true;
      if (st.readOnly || !st.sel) return false;
      const h = hitAt(ray);
      const f = h ? fenceById(h.fence) : null;
      if (!h || !f || f.id !== st.sel.id || h.field === undefined) return false;
      // Doppelklick auf eine Strecke: neuer Eckpunkt dort
      const fld = built.get(f.id)?.fields[h.field];
      const p = floorOf(ray);
      if (!fld || !p) return false;
      const dx = fld.b[0] - fld.a[0], dy = fld.b[1] - fld.a[1], l2 = dx * dx + dy * dy || 1;
      const t = Math.min(1, Math.max(0, ((p[0] - fld.a[0]) * dx + (p[1] - fld.a[1]) * dy) / l2));
      const q: FenceXY = { x: Math.round(fld.a[0] + dx * t), y: Math.round(fld.a[1] + dy * t) };
      const next = insertCorner({ ...f, pts: worldOf(f) }, fld.seg, q);
      o.onChange(f.id, { pts: next.pts, inserts: next.inserts });
      o.onSelect({ id: f.id, corner: fld.seg + 1 });
      return true;
    },
  };
  function startCont(id: string, atStart: boolean) {
    if (st.readOnly) { o.onReadOnlyTry(); return; }
    const f = fenceById(id);
    if (!f || f.closed) return;
    const w = worldOf(f);
    if (w.length < 2) return;
    if (drawing) endDraw();
    const p = atStart ? w[0] : w[w.length - 1];
    drawing = { pts: [[p.x, p.y]], hover: null, preview: null, line: null, cont: { id, atStart, corner: atStart ? 0 : w.length - 1 } };
    window.addEventListener('keydown', onDrawKey, true);
    o.onDrawState(true);
    drawHandles();
    drawPreview();
  }

  const onDocUp = (e: PointerEvent) => {
    if (!downEmpty) return;
    if (Math.hypot(e.clientX - downEmpty.x, e.clientY - downEmpty.y) < 5 && !drag) o.onSelect(null);
    downEmpty = null;
  };
  document.addEventListener('pointerup', onDocUp);

  return {
    group,
    input,
    update(next) {
      st = next;
      group.position.z = st.z ?? 0;
      group.updateMatrixWorld(true);
      if (drag?.kind === 'corner' && !fenceById(drag.id)) cancelDrag();
      refresh();
    },
    continueDraw(id, atStart) { startCont(id, atStart); },
    startDraw(from) {
      if (st.readOnly) { o.onReadOnlyTry(); return; }
      if (drawing) { if (!from) return; endDraw(); }
      drawing = { pts: from ? [[from.x, from.y]] : [], hover: null, preview: null, line: null };
      o.onSelect(null);
      window.addEventListener('keydown', onDrawKey, true);
      o.onDrawState(true);
      drawHandles();
    },
    stopDraw(finish = false) { if (finish) finishDraw(false); else endDraw(); },
    isDrawing: () => !!drawing,
    dragNew(spec, e) {
      if (st.readOnly) { o.onReadOnlyTry(); return; }
      if (drawing) endDraw();
      const ins: FenceInsert = {
        id: `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, seg: 0, slot: 0, kind: spec.kind,
        width: spec.kind === 'hyd' ? FENCE.stdWidth : spec.width,
        ...(spec.kind === 'door' ? { hinge: spec.hinge ?? 'L', swing: spec.swing ?? 'in' } : spec.kind === 'slide' ? { hinge: spec.hinge ?? 'L', swing: spec.swing ?? 'out' } : {}),
      };
      drag = { kind: 'insert', ins, from: null, target: null, sx: e.clientX, sy: e.clientY, moved: true, pointer: e.pointerId, isNew: true };
      lastXY = [e.clientX, e.clientY];
      listen();
      insertTip(e.clientX, e.clientY);
    },
    dispose() {
      endDraw();
      if (drag) cancelDrag();
      document.removeEventListener('pointerup', onDocUp);
      for (const b of built.values()) disposeFence(b.obj);
      built.clear();
      tip.remove();
    },
  };
}

/** Standardbreite eines Zauns (für Anzeigen) */
export const fenceStd = (f: Fence) => fenceWidth(f);
