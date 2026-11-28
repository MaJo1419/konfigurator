import * as THREE from 'three';
import {
  cleanStair, cleanWalk, newStair, parseLandingAt, stairWidth, walkAssets, walkBom, walkLayout, walkPrice, walkSummary, walkTags,
  EXIT_TEXT, SIDE_TEXT, TURN_TEXT, WALK, WALK_DEFAULT,
  type Box2, type Stair, type StairExit, type StairSide, type WalkLayout, type Walkway, type WXY,
} from '@/domain/walkway';
import { snapNext } from '@/domain/fence';
import type { Asset } from '@/domain/catalog';
import { formatEuro } from '@/domain/catalog';
import type { PlantScene, SceneInput } from '@/render3d/plant-scene';
import { buildWalkObject, disposeWalk } from '@/render3d/walkway-object';
import { isBridge, stairName, walkName } from '@/domain/walkway-offer';
import { esc, toast } from '@/ui/dom';

/**
 * 0.315 (Basti): Knopf „Laufwege“ oben neben der Halle. Fenster mit den Laufwegen der Anlage:
 *  - „Laufsteg zeichnen“: Punkte im 3D klicken (Raster 250 mm, 45°, rastet an Maschinen-, Hallen- und Steg-Ecken ein),
 *    Doppelklick/Enter = fertig. „Übergang zeichnen“: Anfang und Ende klicken, Treppen an beiden Enden kommen von selbst.
 *  - Eckpunkte des gewählten Stegs im 3D ziehen; Treppen frei anhängen (links, rechts, Anfang, Ende), Position per Schieber.
 *  - Normwerte (ISO 14122) vorbelegt, alles überschreibbar. Höhen ab Oberkante Sägeboden.
 *  - Haken: im Angebot (aus = nur zeichnerisch), im 3D, in der Zeichnung, gläsern.
 *  - 0.317: Laufweg im 3D anklicken = gewählt (blaue Linie), ziehen oder Pfeiltasten = im Raster schieben, Umschalt + ↑/↓ = Höhe.
 */
export interface WalkwayPanel {
  sync(): void;
  attach(scene: PlantScene): void;
  listHtml(): string;
  onListAction(el: HTMLElement): boolean;
  onListChange(el: HTMLElement): boolean;
  /** Summe fürs Angebot (Laufwege mit Haken „im Angebot“) */
  total(): number;
  dispose(): void;
}

type V2 = [number, number];

export function createWalkwayPanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  readOnly(): boolean;
  walkways(): Walkway[];
  assets(): Asset[];
  /** Nullpunkt des ersten Elements; null = noch keine Maschine (dann 0/0) */
  origin(): { x: number; y: number } | null;
  /** Oberkante Sägeboden (Welt-Z) */
  floorTop(): number;
  /** Maschinen-Quader mit Kurzzeichen (Kollisionswarnung, Fangpunkte) */
  machines(): Box2[];
  /** weitere Fangpunkte (Hallenstützen-Ecken) in Welt-mm */
  snapPts(): V2[];
  /** Raster der Anlage (mm) – Schieben per Pfeiltaste/Maus */
  grid(): number;
  /** Auswahl der Maschine im 3D aufheben (wenn ein Laufweg gewählt wird) */
  clearMachine(): void;
  save(list: Walkway[]): void;
  onReadOnlyTry(): void;
}): WalkwayPanel {
  let scene: PlantScene | null = null;
  let builtKey = '';
  let selId: string | null = null;
  /** 0.317: Laufweg im 3D angeklickt (auch bei zugeklapptem Fenster) – Pfeiltasten/Ziehen schieben ihn */
  let active = false;
  /** aufgeklappte Treppe im Fenster */
  let openStair: string | null = null;
  const root = new THREE.Group();
  root.name = 'walkways';
  const handles = new THREE.Group();
  handles.name = 'walk-ui';

  const pop = document.createElement('div');
  pop.className = 'bd-pop walk-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Laufwege');
  o.host.append(pop);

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

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');
  const org = () => o.origin() ?? { x: 0, y: 0 };
  /** Vorschau beim Ziehen eines Schiebers (noch nicht gespeichert) */
  let override: Walkway[] | null = null;
  const list = () => override ?? o.walkways();
  const cur = (): Walkway | undefined => list().find((w) => w.id === selId) ?? list()[0];
  const newId = (p = 'w') => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const layoutOf = (w: Walkway) => walkLayout(w, org(), o.floorTop(), o.machines());

  // ---------- 3D ----------
  /** gerade gezogene Punkte (Vorschau) */
  let preview: { id: string; pts: WXY[] } | null = null;
  const built = new Map<string, { key: string; obj: THREE.Group }>();

  function pushScene() {
    if (!scene) return;
    const ws = list();
    const og = org(), ft = o.floorTop();
    const tags = walkTags(ws);
    const mkey = JSON.stringify(o.machines().map((m) => [m.min, m.max]));
    const key = JSON.stringify([ws, og, ft, preview, selId, active, mkey]);
    if (key === builtKey && root.parent) return;
    builtKey = key;
    const ids = new Set(ws.map((w) => w.id));
    for (const [id, b] of built) if (!ids.has(id)) { root.remove(b.obj); disposeWalk(b.obj); built.delete(id); }
    for (const w0 of ws) {
      const w = preview?.id === w0.id ? { ...w0, pts: preview.pts } : w0;
      const k = JSON.stringify([w, og, ft, tags.get(w.id)]);
      const old = built.get(w.id);
      if (old && old.key === k) { old.obj.visible = !w.hide3d; old.obj.userData.inDrawing = !w.hideDrawing; continue; }
      if (old) { root.remove(old.obj); disposeWalk(old.obj); }
      const obj = buildWalkObject(walkLayout(w, og, ft), { uid: `walk:${w.id}`, tag: tags.get(w.id), glass: !!w.glass, glassStairs: new Set(w.stairs.filter((x) => x.glass).map((x) => x.id)) });
      obj.visible = !w.hide3d;
      obj.userData.inDrawing = !w.hideDrawing;
      root.add(obj);
      built.set(w.id, { key: k, obj });
    }
    scene.setWalkways(ws.length || drawing ? root : null);
    drawHandles();
  }

  /** Eckpunkte des gewählten Stegs als ziehbare Griffe (nur bei offenem Fenster) */
  function drawHandles() {
    for (const c of [...handles.children]) { handles.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    if ((pop.hidden && !active) || drawing) return;
    const w = cur();
    if (!w || w.hide3d) return;
    const og = org();
    const z = o.floorTop() + w.height + 60;
    const pts = preview?.id === w.id ? preview.pts : w.pts;
    if (active && pts.length >= 2) {
      // gewählter Laufweg: blaue Mittellinie
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(og.x + p.x, og.y + p.y, z))), new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false, transparent: true }));
      line.renderOrder = 9;
      line.userData.glow = true;
      handles.add(line);
    }
    pts.forEach((p, i) => {
      const on = drag?.i === i;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(160, 160, 40, 28), new THREE.MeshBasicMaterial({ color: on ? 0x2563eb : 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }));
      m.rotation.x = Math.PI / 2;
      m.position.set(og.x + p.x, og.y + p.y, z);
      m.renderOrder = 10;
      m.userData.glow = true;
      m.userData.corner = i;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(160, 24, 8, 32), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false }));
      ring.position.copy(m.position);
      ring.renderOrder = 11;
      ring.userData.glow = true;
      handles.add(m, ring);
    });
  }
  root.add(handles);

  // ---------- Zeichnen ----------
  let drawing: { kind: 'steg' | 'bridge'; pts: V2[]; hover: V2 | null; z: number; line: THREE.Line | null; ghost: THREE.Group | null } | null = null;
  let drag: { i: number; pointer: number; moved: boolean; sx: number; sy: number } | null = null;

  const planeHit = (ray: THREE.Ray, z: number): V2 | null => {
    const hit = new THREE.Vector3();
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit) ? [hit.x, hit.y] : null;
  };
  const mmPerPx = (x: number, y: number, z: number) => {
    if (!scene) return 10;
    const a = planeHit(scene.rayAt(x, y), z), b = planeHit(scene.rayAt(x + 20, y), z);
    return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) / 20 : 10;
  };
  /** Fangpunkte: Maschinen-Ecken, Hallenstützen, Punkte und Kanten anderer Stege */
  function snapPt(p: V2, prev: V2 | null, cx: number, cy: number, z: number, skip?: string): { p: V2; how: string } {
    const tol = mmPerPx(cx, cy, z) * 14;
    let best: { p: V2; d: number; how: string } | null = null;
    const take = (q: V2, how: string) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d <= tol && (!best || d < best.d)) best = { p: q, d, how }; };
    for (const m of o.machines()) for (const x of [m.min[0], m.max[0]]) for (const y of [m.min[1], m.max[1]]) take([x, y], `Ecke ${m.name ?? 'Maschine'}`);
    for (const q of o.snapPts()) take(q, 'Hallenstütze');
    const og = org();
    for (const w of list()) {
      if (w.id === skip) continue;
      for (const q of w.pts) take([og.x + q.x, og.y + q.y], 'Steg-Punkt');
    }
    if (scene) { const bg = scene.backdropSnap(p[0], p[1], tol); if (bg) take([bg.x, bg.y], 'Hintergrund'); }
    if (best) { const b = best as { p: V2; how: string }; return { p: b.p, how: b.how }; }
    return { p: snapNext(prev, p, WALK.snap), how: '' };
  }

  function drawPreview(cx?: number, cy?: number, how = '') {
    if (!drawing || !scene) return;
    if (drawing.line) { root.remove(drawing.line); drawing.line.geometry.dispose(); drawing.line = null; }
    if (drawing.ghost) { root.remove(drawing.ghost); disposeWalk(drawing.ghost); drawing.ghost = null; }
    const pts = drawing.pts.concat(drawing.hover ? [drawing.hover] : []);
    if (pts.length >= 2) {
      const og = org();
      const w = cleanWalk({ ...draftBase(), id: '__draw', pts: pts.map((p) => ({ x: p[0] - og.x, y: p[1] - og.y })) });
      if (drawing.kind === 'bridge') w.stairs = [newStair(w, 'S', 's1'), newStair(w, 'E', 's2')];
      drawing.ghost = buildWalkObject(walkLayout(w, og, o.floorTop()), { uid: '__draw', ghost: true });
      root.add(drawing.ghost);
    }
    if (pts.length) {
      drawing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], p[1], drawing!.z + 20))), new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false }));
      drawing.line.renderOrder = 12;
      root.add(drawing.line);
    }
    scene.setWalkways(root);
    if (cx === undefined || cy === undefined) return;
    const n = drawing.pts.length;
    const what = drawing.kind === 'bridge' ? 'Übergang' : 'Laufsteg';
    if (!n) { showTip(`<b>${what} zeichnen</b><br>Anfang klicken${how ? ` · rastet ein: ${how}` : ''}<br><span class="muted">auf Höhe ${fmt(drawing.z - o.floorTop())} mm über OKS</span>`, cx, cy); return; }
    if (!drawing.hover) return;
    const last = drawing.pts[n - 1];
    const l = Math.hypot(drawing.hover[0] - last[0], drawing.hover[1] - last[1]);
    showTip(`<b>${fmt(l)} mm</b>${how ? ` · rastet ein: ${how}` : ''}<br><span class="muted">${drawing.kind === 'bridge' ? 'Klick = Ende setzen (Treppen kommen an beide Enden)' : 'Klick = Ecke · Doppelklick/Enter = fertig · Esc = abbrechen · ⌫ = letzten Punkt weg'}</span>`, cx, cy);
  }

  /** Werte für einen neuen Steg: wie der gewählte (Breite, Höhe, Geländer), sonst Normwerte */
  function draftBase(): Partial<Walkway> {
    const b = cur();
    return b ? { width: b.width, height: b.height, railL: b.railL, railR: b.railR, railS: b.railS, railE: b.railE, railH: b.railH, knee: b.knee, toe: b.toe, supports: b.supports, span: b.span, stairRailH: b.stairRailH } : { ...WALK_DEFAULT };
  }

  function startDraw(kind: 'steg' | 'bridge') {
    if (!guard() || !scene) return;
    stopDraw();
    const h = draftBase().height ?? WALK_DEFAULT.height;
    drawing = { kind, pts: [], hover: null, z: o.floorTop() + h, line: null, ghost: null };
    window.addEventListener('keydown', onDrawKey, true);
    draw();
    drawHandles();
    pushScene();
  }
  function stopDraw(finish = false) {
    if (!drawing) return;
    const d = drawing;
    if (d.line) { root.remove(d.line); d.line.geometry.dispose(); }
    if (d.ghost) { root.remove(d.ghost); disposeWalk(d.ghost); }
    drawing = null;
    showTip(null);
    window.removeEventListener('keydown', onDrawKey, true);
    const pts = d.pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) >= WALK.minSeg);
    if (finish && pts.length >= 2) {
      const og = org();
      const id = newId();
      const w = cleanWalk({ ...draftBase(), id, pts: pts.map((p) => ({ x: p[0] - og.x, y: p[1] - og.y })) });
      if (d.kind === 'bridge') w.stairs = [newStair(w, 'S', newId('s')), newStair(w, 'E', newId('s'))];
      selId = id;
      o.save([...list(), w]);
    }
    draw();
    builtKey = '';
    pushScene();
  }
  const onDrawKey = (e: KeyboardEvent) => {
    if (!drawing) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); stopDraw(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stopDraw(drawing.pts.length >= 2); }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); drawing.pts.pop(); drawPreview(); }
  };

  // ---------- Eckpunkte ziehen ----------
  function handleAt(ray: THREE.Ray): number | null {
    if (!handles.children.length) return null;
    const rc = new THREE.Raycaster();
    rc.ray.copy(ray);
    const h = rc.intersectObjects(handles.children.filter((c) => c.userData.corner !== undefined), false)[0];
    return h ? (h.object.userData.corner as number) : null;
  }
  /** Steg unter dem Zeiger (Klick wählt ihn im Fenster) */
  function walkAt(ray: THREE.Ray, maxDist: number): string | null {
    const rc = new THREE.Raycaster();
    rc.ray.copy(ray);
    const objs = [...built.values()].map((b) => b.obj).filter((x) => x.visible);
    const h = rc.intersectObjects(objs, true).find((x) => x.distance < maxDist);
    let ob: THREE.Object3D | null = h?.object ?? null;
    while (ob && !ob.userData.uid) ob = ob.parent;
    return ob ? String(ob.userData.uid).replace(/^walk:/, '') : null;
  }

  const onDragMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer || !scene) return;
    const w = cur();
    if (!w) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    drag.moved = true;
    const z = o.floorTop() + w.height;
    const q = planeHit(scene.rayAt(e.clientX, e.clientY), z);
    if (!q) return;
    const og = org();
    const prevPt = w.pts[drag.i - 1] ?? w.pts[drag.i + 1];
    const s = snapPt(q, prevPt ? [og.x + prevPt.x, og.y + prevPt.y] : null, e.clientX, e.clientY, z, w.id);
    const pts = w.pts.map((p, i) => (i === drag!.i ? { x: s.p[0] - og.x, y: s.p[1] - og.y } : p));
    preview = { id: w.id, pts };
    showTip(`<b>Punkt ${drag.i + 1}</b> · X ${fmt(pts[drag.i].x)} · Y ${fmt(pts[drag.i].y)}${s.how ? `<br><span class="muted">rastet ein: ${s.how}</span>` : ''}`, e.clientX, e.clientY);
    pushScene();
  };
  const onDragUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    window.removeEventListener('pointermove', onDragMove, true);
    window.removeEventListener('pointerup', onDragUp, true);
    const w = cur();
    const p = preview;
    drag = null;
    preview = null;
    showTip(null);
    if (w && p && p.id === w.id) change(w.id, { pts: p.pts });
    else pushScene();
  };

  // ---------- 0.317: ganzen Laufweg schieben (Maus ziehen, Pfeiltasten) ----------
  let move: { id: string; pointer: number; sx: number; sy: number; z: number; start: V2; moved: boolean } | null = null;
  const step = () => Math.max(1, o.grid() || 100);
  const snapD = (v: number) => Math.round(v / step()) * step();
  const tagOf = (id: string) => walkTags(list()).get(id) ?? 'Laufweg';
  const activeTip = (x: number, y: number) => showTip(`<b>${tagOf(selId ?? '')} gewählt</b><br><span class="muted">ziehen oder Pfeiltasten = schieben (Raster ${fmt(step())} mm) · Umschalt + ↑/↓ = Höhe · Doppelklick = Einstellungen · Esc = fertig</span>`, x, y);
  let tipTimer = 0;
  const flashTip = (x: number, y: number) => { activeTip(x, y); clearTimeout(tipTimer); tipTimer = window.setTimeout(() => { if (!drag && !move) showTip(null); }, 2600); };
  function setActive(on: boolean) {
    if (active === on) return;
    active = on;
    if (on) window.addEventListener('keydown', onMoveKey, true);
    else { window.removeEventListener('keydown', onMoveKey, true); showTip(null); }
    builtKey = '';
    pushScene();
    drawHandles();
  }
  const onMoveDrag = (e: PointerEvent) => {
    if (!move || e.pointerId !== move.pointer || !scene) return;
    if (!move.moved && Math.hypot(e.clientX - move.sx, e.clientY - move.sy) < 4) return;
    const w = list().find((x) => x.id === move!.id);
    if (!w) return;
    if (!move.moved) { if (o.readOnly()) { o.onReadOnlyTry(); stopMove(); return; } move.moved = true; }
    const q = planeHit(scene.rayAt(e.clientX, e.clientY), move.z);
    if (!q) return;
    const dx = snapD(q[0] - move.start[0]), dy = snapD(q[1] - move.start[1]);
    preview = { id: w.id, pts: w.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    showTip(`<b>${tagOf(w.id)} schieben</b> · X ${dx >= 0 ? '+' : ''}${fmt(dx)} · Y ${dy >= 0 ? '+' : ''}${fmt(dy)} mm<br><span class="muted">Raster ${fmt(step())} mm</span>`, e.clientX, e.clientY);
    pushScene();
  };
  function stopMove() {
    window.removeEventListener('pointermove', onMoveDrag, true);
    window.removeEventListener('pointerup', onMoveUp, true);
    move = null;
  }
  const onMoveUp = (e: PointerEvent) => {
    if (!move || e.pointerId !== move.pointer) return;
    const m = move;
    stopMove();
    const p = preview;
    preview = null;
    if (m.moved && p && p.id === m.id) { showTip(null); change(m.id, { pts: p.pts }); }
    else { flashTip(e.clientX, e.clientY); pushScene(); }
  };
  /** Pfeiltasten wie auf dem Bildschirm: der Laufweg läuft in Pfeilrichtung, entlang X oder Y (was dort am meisten zeigt) */
  function screenAxis(sx: number, sy: number, z: number): ['x' | 'y', number] {
    const r = o.host.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (scene) {
      const a = planeHit(scene.rayAt(cx, cy), z), b = planeHit(scene.rayAt(cx + sx * 40, cy - sy * 40), z);
      if (a && b) {
        const vx = b[0] - a[0], vy = b[1] - a[1];
        if (Math.hypot(vx, vy) > 1e-6) return Math.abs(vx) >= Math.abs(vy) ? ['x', Math.sign(vx)] : ['y', Math.sign(vy)];
      }
    }
    return sx ? ['x', sx] : ['y', sy];
  }
  const onMoveKey = (e: KeyboardEvent) => {
    if (!active || drawing) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, select, textarea, [contenteditable], dialog')) return;
    const w = list().find((x) => x.id === selId);
    if (!w) { setActive(false); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setActive(false); return; }
    const dir = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as Record<string, [number, number]>)[e.key];
    if (!dir) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!guard()) return;
    if (e.shiftKey) {
      if (!dir[1]) return;
      change(w.id, { height: Math.max(0, snapD(w.height + dir[1] * step())) });
      return;
    }
    const [ax, sg] = screenAxis(dir[0], dir[1], o.floorTop() + w.height);
    const d = sg * step();
    change(w.id, { pts: w.pts.map((p) => (ax === 'x' ? { x: p.x + d, y: p.y } : { x: p.x, y: p.y + d })) });
  };

  const input: SceneInput = {
    down(e, ray, machineAt) {
      if (drawing) {
        if (e.button !== 0) return false;
        const q = planeHit(ray, drawing.z);
        if (!q) return true;
        const prev = drawing.pts[drawing.pts.length - 1] ?? null;
        const s = snapPt(q, prev, e.clientX, e.clientY, drawing.z);
        if (prev && Math.hypot(s.p[0] - prev[0], s.p[1] - prev[1]) < WALK.minSeg) return true;
        drawing.pts.push(s.p);
        drawing.hover = null;
        if (drawing.kind === 'bridge' && drawing.pts.length >= 2) { stopDraw(true); return true; }
        drawPreview(e.clientX, e.clientY);
        return true;
      }
      if (e.button !== 0) { if (active && walkAt(ray, machineAt) === null) setActive(false); return false; }
      const hi = handleAt(ray);
      if (hi !== null) {
        if (o.readOnly()) { o.onReadOnlyTry(); return true; }
        drag = { i: hi, pointer: e.pointerId, moved: false, sx: e.clientX, sy: e.clientY };
        window.addEventListener('pointermove', onDragMove, true);
        window.addEventListener('pointerup', onDragUp, true);
        drawHandles();
        return true;
      }
      const wid = walkAt(ray, machineAt);
      if (!wid) { setActive(false); return false; }
      // 0.317: Laufweg anklicken = wählen; gedrückt halten und ziehen = schieben
      if (wid !== selId) { selId = wid; openStair = null; }
      o.clearMachine();
      setActive(true);
      draw();
      const w = list().find((x) => x.id === wid);
      const z = o.floorTop() + (w?.height ?? 0);
      const q = planeHit(ray, z);
      if (q) {
        move = { id: wid, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, z, start: q, moved: false };
        window.addEventListener('pointermove', onMoveDrag, true);
        window.addEventListener('pointerup', onMoveUp, true);
      }
      return true;
    },
    hover(e, ray) {
      if (drawing) {
        const q = planeHit(ray, drawing.z);
        if (!q) return 'crosshair';
        const prev = drawing.pts[drawing.pts.length - 1] ?? null;
        const s = snapPt(q, prev, e.clientX, e.clientY, drawing.z);
        drawing.hover = prev ? s.p : null;
        drawPreview(e.clientX, e.clientY, s.how);
        return 'crosshair';
      }
      if (move?.moved) return 'grabbing';
      if (handleAt(ray) !== null) return 'move';
      const wid = walkAt(ray, Infinity);
      return wid ? (active && wid === selId ? 'grab' : 'pointer') : null;
    },
    dblclick(_e, ray) {
      if (drawing) { stopDraw(true); return true; }
      const wid = walkAt(ray, Infinity);
      if (!wid) return false;
      selId = wid;
      showTip(null);
      show(true);
      builtKey = '';
      pushScene();
      return true;
    },
  };

  // ---------- Daten ----------
  function guard(): boolean {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return false; }
    return true;
  }
  function change(id: string, patch: Partial<Walkway> | null) {
    if (!guard()) return;
    const ws = list();
    o.save(patch === null ? ws.filter((w) => w.id !== id) : ws.map((w) => (w.id === id ? cleanWalk({ ...w, ...patch, id }) : w)));
  }
  const withStair = (w: Walkway, sid: string, patch: Partial<Stair> | null): Partial<Walkway> => ({
    stairs: patch === null ? w.stairs.filter((s) => s.id !== sid) : w.stairs.map((s) => (s.id === sid ? cleanStair({ ...s, ...patch }, w) : s)),
  });

  // ---------- Fenster ----------
  const ro = () => (o.readOnly() ? ' disabled' : '');
  const numIn = (attr: string, k: string, v: number, label: string, unit = 'mm', title = '', step = 10, id = '') =>
    `<label${title ? ` title="${esc(title)}"` : ''}>${label} <input type="number" step="${step}" ${attr}="${k}"${id ? ` data-stair-id="${esc(id)}"` : ''} value="${Math.round(v)}"${ro()} />${unit ? `<span class="muted small">${unit}</span>` : ''}</label>`;
  const chk = (attr: string, k: string, on: boolean, label: string, title = '', id = '') =>
    `<label class="hall-check"${title ? ` title="${esc(title)}"` : ''}><input type="checkbox" ${attr}="${k}"${id ? ` data-stair-id="${esc(id)}"` : ''}${on ? ' checked' : ''}${ro()} /> ${label}</label>`;

  function segLens(w: Walkway): number[] {
    return w.pts.slice(1).map((p, i) => Math.hypot(p.x - w.pts[i].x, p.y - w.pts[i].y));
  }

  function stairBox(w: Walkway, s: Stair, l: WalkLayout, i: number): string {
    const info = l.stairs.find((x) => x.id === s.id);
    const open = openStair === s.id;
    const lens = segLens(w);
    const head = `<button type="button" class="walk-stair-head" data-stair-open="${esc(s.id)}" aria-expanded="${open}">
        <b>${esc(stairName(w, s.id))}</b> <span class="muted small">${esc(SIDE_TEXT[s.side])}${info ? ` · ${info.risers} Stufen à ${fmt(info.rise)} mm${info.landings ? ` · ${info.landings} Podest${info.landings > 1 ? 'e' : ''}` : ''}` : ''}</span>
        <span class="spacer"></span><span aria-hidden="true">${open ? '▾' : '▸'}</span></button>`;
    if (!open) return `<div class="walk-stair">${head}</div>`;
    const sideSel = `<label>Seite <select data-stair-sel="side" data-stair-id="${esc(s.id)}"${ro()}>${(['L', 'R', 'S', 'E'] as StairSide[]).map((k) => `<option value="${k}"${k === s.side ? ' selected' : ''}>${SIDE_TEXT[k]}</option>`).join('')}</select></label>`;
    const segSel = (s.side === 'L' || s.side === 'R') && lens.length > 1
      ? `<label>Abschnitt <select data-stair-sel="seg" data-stair-id="${esc(s.id)}"${ro()}>${lens.map((len, k) => `<option value="${k}"${k === s.seg ? ' selected' : ''}>${k + 1} (${fmt(len)} mm)</option>`).join('')}</select></label>` : '';
    const segLen = lens[Math.min(s.seg, lens.length - 1)] ?? 0;
    const pos = s.side === 'L' || s.side === 'R'
      ? `<label class="hall-slide" title="Mitte der Treppe ab Anfang des Abschnitts"><span>Position</span><input type="range" min="0" max="${Math.round(segLen)}" step="50" value="${Math.round(s.at)}" data-stair-range="at" data-stair-id="${esc(s.id)}"${ro()} />
          <input type="number" step="50" value="${Math.round(s.at)}" data-stair-num="at" data-stair-id="${esc(s.id)}"${ro()} /><span class="muted small">mm</span></label>` : '';
    const turnSel = `<label class="span2" title="Wohin es am Zwischenpodest weitergeht">Am Podest <select data-stair-sel="turn" data-stair-id="${esc(s.id)}"${ro()}>${Object.entries(TURN_TEXT).map(([k, t]) => `<option value="${k}"${k === s.turn ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
    // 0.317: Treppe teilt sich am Podest (mehrere Abgänge)
    const nLand = Math.max(0, (info?.flights.length ?? 0) - 1);
    const uTurn = s.turn === 'uLeft' || s.turn === 'uRight';
    const others = (['straight', 'left', 'right'] as StairExit[]).filter((e) => e !== s.turn);
    const branchBox = nLand && !uTurn
      ? `<div class="walk-exits" title="Die Treppe teilt sich am Podest: zusätzlich in diese Richtungen weiter nach unten">
          <span class="muted small">Zusätzlich weiter${nLand > 1 ? '' : ' am Podest'}:</span>
          ${others.map((e) => chk('data-stair-exit', e, !!s.branches?.includes(e), EXIT_TEXT[e], `Am Podest zusätzlich ${EXIT_TEXT[e]} abgehen`, s.id)).join('')}
          ${nLand > 1 ? `<label>am Podest <select data-stair-sel="branchAt" data-stair-id="${esc(s.id)}"${ro()}>${Array.from({ length: nLand }, (_, k) => `<option value="${k + 1}"${k + 1 === (s.branchAt ?? 1) ? ' selected' : ''}>${k + 1}${k === 0 ? ' (oben)' : ''}</option>`).join('')}</select></label>` : ''}
        </div>`
      : nLand && uTurn && s.branches?.length ? '<p class="note">Bei 180° gewendelt sind keine zusätzlichen Abgänge möglich.</p>' : '';
    const det = info
      ? `<p class="note">${info.risers} Stufen à <b>${fmt(info.rise)} mm</b> · Läufe ${info.flights.join(' + ')}${info.landings ? ` · ${info.landings} Zwischenpodest${info.landings > 1 ? 'e' : ''}` : ''}${info.branches ? ` · ${info.branches} ${info.branches > 1 ? 'weitere Abgänge' : 'weiterer Abgang'}` : ''} · Höhe ${fmt(info.height)} mm · Länge ca. ${fmt(info.run)} mm · g + 2h = ${fmt(s.tread + 2 * info.rise)} mm</p>`
      : '<p class="note err">Die Treppe passt nicht: der Steg liegt nicht über dem Treppenfuß.</p>';
    return `<div class="walk-stair open">${head}
      <div class="bd-grid">${sideSel}${segSel}</div>
      ${pos}
      <div class="bd-grid">
        ${numIn('data-stair-num', 'width', stairWidth(w, s), 'Breite', 'mm', 'Laufbreite der Treppe (leer = wie der Steg)', 10, s.id)}
        ${numIn('data-stair-num', 'rise', s.rise, 'Stufe max.', 'mm', 'Stufenhöhe höchstens – die echte ergibt sich aus der Höhe (Norm ≤ 250, üblich 180–200)', 5, s.id)}
        ${numIn('data-stair-num', 'tread', s.tread, 'Auftritt', 'mm', 'Tiefe je Stufe (Schrittmaß g + 2h = 600–660)', 5, s.id)}
        ${numIn('data-stair-num', 'maxSteps', s.maxSteps, 'Stufen je Lauf', '', 'Höchstens so viele Stufen am Stück, dann kommt ein Zwischenpodest (Norm: Lauf höchstens 3 m hoch)', 1, s.id)}
        ${numIn('data-stair-num', 'landing', s.landing, 'Podest', 'mm', 'Länge des Zwischenpodests (mind. Laufbreite)', 10, s.id)}
        <label class="span2" title="Podest an fester Stelle erzwingen: nach so vielen Stufen von oben, mehrere mit Komma (z. B. 5, 12). Leer = nur nach „Stufen je Lauf“.">Podest nach Stufen <input type="text" inputmode="numeric" placeholder="z. B. 5 oder 5, 12" data-stair-at data-stair-id="${esc(s.id)}" value="${esc((s.landingAt ?? []).join(', '))}"${ro()} /></label>
        ${numIn('data-stair-num', 'bottom', s.bottom, 'Fuß ab OKS', 'mm', 'Wo die Treppe unten aufsteht, ab Oberkante Sägeboden (0 = auf dem Sägeboden, negativ = tiefer)', 10, s.id)}
        ${turnSel}
      </div>
      ${branchBox}
      ${chk('data-stair-chk', 'railL', s.railL, 'Handlauf links', 'Blick die Treppe hinunter', s.id)}
      ${chk('data-stair-chk', 'railR', s.railR, 'Handlauf rechts', 'Blick die Treppe hinunter', s.id)}
      ${det}
      <div class="bd-btns"><button type="button" class="btn ghost small" data-stair-del="${esc(s.id)}"${ro()}>Treppe ${i + 1} entfernen</button></div>
    </div>`;
  }

  function ptsBox(w: Walkway): string {
    return `<div class="walk-pts">${w.pts.map((p, i) => `<div class="walk-pt"><span class="muted small">${i + 1}</span>
        <label><span class="ax x">X</span><input type="number" step="50" data-walk-pt="x" data-pt="${i}" value="${Math.round(p.x)}"${ro()} /></label>
        <label><span class="ax y">Y</span><input type="number" step="50" data-walk-pt="y" data-pt="${i}" value="${Math.round(p.y)}"${ro()} /></label>
        <button type="button" class="icon-btn" data-walk-ptdel="${i}"${w.pts.length <= 2 ? ' disabled' : ro()} title="Punkt ${i + 1} entfernen" aria-label="Punkt entfernen">✕</button></div>`).join('')}
      <div class="bd-btns"><button type="button" class="btn small" data-walk-ptadd${ro()} title="Steg am Ende um 2 m verlängern (neuer Punkt)">＋ Punkt</button>
        <button type="button" class="btn small" data-walk-flip${ro()} title="Anfang und Ende tauschen (links/rechts tauschen mit)">⇄ Richtung</button></div>
      <p class="note">Punkte ab Nullpunkt des ersten Elements (Y = Förderrichtung). Im 3D die weißen Griffe ziehen.</p></div>`;
  }

  let lastHtml = '';
  function draw() {
    const active = pop.ownerDocument.activeElement;
    if (active && pop.contains(active) && active.matches('input[type=number], input[type=text], input:not([type]), select, textarea')) return;
    const ws = list();
    const w = cur();
    const tags = walkTags(ws);
    const R = ro();
    const drawBtns = `<div class="walk-draw">
        <button type="button" class="btn${drawing?.kind === 'steg' ? ' accent' : ''}" data-walk-draw="steg"${R} title="Punkte im 3D klicken, Doppelklick oder Enter = fertig">${drawing?.kind === 'steg' ? '■ Fertig' : '✎ Laufsteg zeichnen'}</button>
        <button type="button" class="btn${drawing?.kind === 'bridge' ? ' accent' : ''}" data-walk-draw="bridge"${R} title="Anfang und Ende klicken – Treppen kommen an beide Enden">${drawing?.kind === 'bridge' ? '■ Abbrechen' : '✎ Übergang zeichnen'}</button></div>
      ${drawing ? `<p class="note">${drawing.kind === 'bridge' ? 'Anfang und Ende im 3D klicken (quer über die Linie).' : 'Punkte im 3D klicken. Doppelklick oder Enter = fertig, Esc = abbrechen.'} Höhe ${fmt(drawing.z - o.floorTop())} mm über Oberkante Sägeboden${w ? ' (wie der gewählte Steg)' : ''}.</p>` : ''}`;
    const tabs = ws.length ? `<div class="hall-tabs">${ws.map((x) => `<button type="button" class="hall-tab${x.id === w?.id ? ' on' : ''}" data-walk-pick="${esc(x.id)}" aria-pressed="${x.id === w?.id}">${esc(tags.get(x.id) ?? '')}<span class="muted small">${esc(walkSummary(x))}</span></button>`).join('')}</div>` : '';
    let body: string;
    if (!w) {
      body = `${drawBtns}<p class="bd-empty muted">Noch keine Laufwege. Ein Laufsteg aus Gitterrost steht auf Stützen; Treppen hängst du an jede Seite oder an die Enden, Zwischenpodeste kommen nach der eingestellten Stufenzahl von selbst. Vorbelegt nach DIN EN ISO 14122 – alles überschreibbar.</p>`;
    } else {
      const l = layoutOf(w);
      const bom = walkBom(l, walkAssets(o.assets()));
      const price = walkPrice(bom);
      body = `${drawBtns}${tabs}
        ${l.warnings.length ? `<div class="walk-warn">${l.warnings.map((x) => `<p>⚠ ${esc(x)}</p>`).join('')}</div>` : ''}
        <div class="fence-sub">Steg</div>
        <div class="bd-grid">
          <label title="Eigenes Kurzzeichen (leer = LS1, LS2 …)">Kurzzeichen <input type="text" maxlength="12" data-walk-tag value="${esc(w.tag ?? '')}" placeholder="${esc(tags.get(w.id) ?? '')}"${R} /></label>
          ${numIn('data-walk-num', 'width', w.width, 'Breite', 'mm', 'Breite des Stegs (Norm mind. 600, besser 800)')}
          ${numIn('data-walk-num', 'height', w.height, 'Höhe', 'mm', 'Oberkante Gitterrost ab Oberkante Sägeboden (negativ = tiefer, z. B. unter dem Sägeboden)')}
        </div>
        <p class="note">Länge <b>${fmt(l.length)} mm</b> · Oberkante Gitterrost ${fmt(w.height)} mm über OKS · Gitterrost 30 mm auf Randträgern.</p>
        <div class="fence-sub">Treppen</div>
        ${w.stairs.map((s, i) => stairBox(w, s, l, i)).join('')}
        <div class="walk-add"><span class="muted small">＋ Treppe</span>${(['L', 'R', 'S', 'E'] as StairSide[]).map((k) => `<button type="button" class="btn small" data-stair-add="${k}"${R} title="Treppe ${SIDE_TEXT[k]} anhängen${k === 'L' || k === 'R' ? ' (Blick in Zeichenrichtung)' : ''}">${SIDE_TEXT[k]}</button>`).join('')}</div>
        <div class="fence-sub">Geländer</div>
        <div class="walk-checks">
          ${chk('data-walk-chk', 'railL', w.railL, 'links')}${chk('data-walk-chk', 'railR', w.railR, 'rechts')}${chk('data-walk-chk', 'railS', w.railS, 'am Anfang')}${chk('data-walk-chk', 'railE', w.railE, 'am Ende')}
        </div>
        <div class="bd-grid">
          ${numIn('data-walk-num', 'railH', w.railH, 'Höhe Steg', 'mm', 'Geländerhöhe am Steg und an den Podesten (Norm mind. 1100)')}
          ${numIn('data-walk-num', 'stairRailH', w.stairRailH, 'Höhe Treppe', 'mm', 'Handlauf über der Stufenvorderkante (Norm 900–1000)')}
        </div>
        <div class="walk-checks">${chk('data-walk-chk', 'knee', w.knee, 'Knieleiste', 'Zwischenstab auf halber Höhe')}${chk('data-walk-chk', 'toe', w.toe, 'Fußleiste 100 mm')}</div>
        <p class="note">Wo eine Treppe ansetzt, bleibt das Geländer offen. Links/rechts = Blick vom Anfang zum Ende.</p>
        <div class="fence-sub">Stützen</div>
        <div class="walk-checks">${chk('data-walk-chk', 'supports', w.supports, 'Eigene Stützen', 'Aus = der Steg hängt z. B. an der Halle')}</div>
        ${w.supports ? `<div class="bd-grid">${numIn('data-walk-num', 'span', w.span, 'Abstand max.', 'mm', 'Stützenabstand höchstens (an jeder Ecke steht immer ein Stützenpaar)', 50)}</div>` : ''}
        <div class="fence-sub">Verlauf</div>
        ${ptsBox(w)}
        <div class="fence-sub">Angebot</div>
        ${chk('data-walk-offer', 'x', !w.noOffer, 'Im Angebot', 'Aus = nur zeichnerisch (kommt nicht ins Angebot)')}
        <div class="walk-bom">${bom.map((b) => `<div><span>${b.unit === 'm' ? b.count.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : b.count} ${b.unit} ${esc(b.name)}</span><span class="muted">${b.note ? esc(b.note) : formatEuro(b.count * b.each)}</span></div>`).join('')}
          <div class="sum"><span>Summe</span><span>${formatEuro(price)}</span></div></div>
        <p class="note">Preise kommen aus dem Katalog (Spalte „Laufweg-Art“, Eigenpreis). Knopf „Laufweg-Standardteile“ im Admin legt fehlende Teile an.</p>
        <div class="fence-sub">Anzeigen</div>
        ${chk('data-walk-show', 'hide3d', !w.hide3d, 'Im 3D')}${chk('data-walk-show', 'hideDrawing', !w.hideDrawing, 'In der Zeichnung')}${chk('data-walk-glass', 'x', !!w.glass, 'Gläsern (durchsichtig)')}
        <div class="bd-btns"><button type="button" class="btn ghost small" data-walk-del${R}>${esc(tags.get(w.id) ?? 'Laufweg')} löschen</button></div>`;
    }
    const html = `<div class="bd-head"><strong>Übergänge und Laufwege</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-walk-close aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">${body}</div>`;
    // 0.321 (Basti): nur neu aufbauen, wenn sich etwas geändert hat – sonst klappt ein offenes Auswahlfeld sofort wieder zu
    if (html !== lastHtml || !pop.firstChild) {
      const sc = pop.querySelector('.bd-body')?.scrollTop ?? 0;
      pop.innerHTML = html;
      lastHtml = html;
      const b = pop.querySelector('.bd-body');
      if (b) b.scrollTop = sc;
    }
    o.button.classList.toggle('on', !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function show(on: boolean) {
    pop.hidden = !on;
    if (!on) stopDraw(false);
    draw();
    drawHandles();
  }
  o.button.addEventListener('click', () => show(pop.hidden));

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-walk-close]')) { show(false); return; }
    const dr = t.closest<HTMLElement>('[data-walk-draw]');
    if (dr) {
      const k = dr.dataset.walkDraw as 'steg' | 'bridge';
      if (drawing?.kind === k) stopDraw(k === 'steg'); else startDraw(k);
      return;
    }
    const pick = t.closest<HTMLElement>('[data-walk-pick]');
    if (pick) { selId = pick.dataset.walkPick!; openStair = null; draw(); builtKey = ''; pushScene(); return; }
    const w = cur();
    if (!w) return;
    if (t.closest('[data-walk-del]')) { change(w.id, null); selId = null; return; }
    const so = t.closest<HTMLElement>('[data-stair-open]');
    if (so) { openStair = openStair === so.dataset.stairOpen ? null : so.dataset.stairOpen!; draw(); return; }
    const sa = t.closest<HTMLElement>('[data-stair-add]');
    if (sa) {
      if (!guard()) return;
      const s = newStair(w, sa.dataset.stairAdd as StairSide, newId('s'));
      openStair = s.id;
      change(w.id, { stairs: [...w.stairs, s] });
      return;
    }
    const sd = t.closest<HTMLElement>('[data-stair-del]');
    if (sd) { change(w.id, withStair(w, sd.dataset.stairDel!, null)); return; }
    const pd = t.closest<HTMLElement>('[data-walk-ptdel]');
    if (pd && w.pts.length > 2) {
      const i = Number(pd.dataset.walkPtdel);
      // Treppen am entfernten Abschnitt rutschen auf den Nachbarn
      const stairs = w.stairs.map((s) => ((s.side === 'L' || s.side === 'R') && s.seg >= i && s.seg > 0 ? { ...s, seg: s.seg - 1 } : s));
      change(w.id, { pts: w.pts.filter((_, k) => k !== i), stairs });
      return;
    }
    if (t.closest('[data-walk-ptadd]')) {
      const a = w.pts[w.pts.length - 2], b = w.pts[w.pts.length - 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      change(w.id, { pts: [...w.pts, { x: b.x + ((b.x - a.x) / l) * 2000, y: b.y + ((b.y - a.y) / l) * 2000 }] });
      return;
    }
    if (t.closest('[data-walk-flip]')) {
      const n = w.pts.length - 1;
      const lens = segLens(w);
      const flipSide: Record<StairSide, StairSide> = { L: 'R', R: 'L', S: 'E', E: 'S' };
      const stairs = w.stairs.map((s) => ({ ...s, side: flipSide[s.side], seg: s.side === 'L' || s.side === 'R' ? n - 1 - s.seg : s.seg, at: s.side === 'L' || s.side === 'R' ? (lens[s.seg] ?? 0) - s.at : s.at }));
      change(w.id, { pts: [...w.pts].reverse(), stairs, railL: w.railR, railR: w.railL, railS: w.railE, railE: w.railS });
    }
  });
  // Schieber Treppenposition: beim Ziehen nur das 3D, beim Loslassen speichern
  pop.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const w = cur();
    if (!w || !t.dataset.stairRange || !t.dataset.stairId) return;
    const n = Number(t.value);
    const num = t.parentElement?.querySelector<HTMLInputElement>('[data-stair-num]');
    if (num) num.value = String(n);
    const next = cleanWalk({ ...w, ...withStair(w, t.dataset.stairId, { at: n }) });
    const ws = list().map((x) => (x.id === w.id ? next : x));
    override = ws;
    try { pushScene(); } finally { override = null; }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.tagName === 'SELECT') t.blur(); // damit das Fenster danach neu zeichnen darf
    const w = cur();
    if (!w) return;
    const n = Number(String(t.value).replace(',', '.'));
    if (t.dataset.walkNum) {
      if (!Number.isFinite(n)) { draw(); return; }
      t.blur();
      change(w.id, { [t.dataset.walkNum]: n } as Partial<Walkway>);
      return;
    }
    if (t.matches('[data-walk-tag]')) { change(w.id, { tag: t.value }); return; }
    if (t.dataset.walkChk) { change(w.id, { [t.dataset.walkChk]: t.checked } as Partial<Walkway>); return; }
    if (t.dataset.walkShow) { change(w.id, { [t.dataset.walkShow]: !t.checked } as Partial<Walkway>); return; }
    if (t.matches('[data-walk-glass]')) { change(w.id, { glass: t.checked }); return; }
    if (t.matches('[data-walk-offer]')) { change(w.id, { noOffer: !t.checked }); return; }
    if (t.dataset.walkPt) {
      if (!Number.isFinite(n)) { draw(); return; }
      t.blur();
      const i = Number(t.dataset.pt);
      change(w.id, { pts: w.pts.map((p, k) => (k === i ? { ...p, [t.dataset.walkPt!]: n } : p)) });
      return;
    }
    const sid = t.dataset.stairId;
    if (!sid) return;
    if (t.dataset.stairChk) { change(w.id, withStair(w, sid, { [t.dataset.stairChk]: t.checked })); return; }
    if (t.matches('[data-stair-at]')) { t.blur(); change(w.id, withStair(w, sid, { landingAt: parseLandingAt(t.value) })); return; }
    if (t.dataset.stairExit) {
      const s = w.stairs.find((x) => x.id === sid);
      const e = t.dataset.stairExit as StairExit;
      const cur0 = (s?.branches ?? []).filter((x) => x !== e);
      change(w.id, withStair(w, sid, { branches: t.checked ? [...cur0, e] : cur0 }));
      return;
    }
    if (t.dataset.stairSel) {
      const k = t.dataset.stairSel;
      const v = k === 'seg' || k === 'branchAt' ? Number(t.value) : t.value;
      // neue Seite: Position auf die Mitte des Abschnitts
      const extra = k === 'side' || k === 'seg' ? { at: (segLens(w)[k === 'seg' ? Number(t.value) : w.stairs.find((s) => s.id === sid)?.seg ?? 0] ?? 0) / 2 } : {};
      change(w.id, withStair(w, sid, { [k]: v, ...extra } as Partial<Stair>));
      return;
    }
    const k = t.dataset.stairRange || t.dataset.stairNum;
    if (k) {
      if (!Number.isFinite(n)) { draw(); return; }
      if (t.dataset.stairNum) t.blur();
      change(w.id, withStair(w, sid, { [k]: n } as Partial<Stair>));
    }
  });
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && (t.dataset.walkNum || t.dataset.stairNum || t.dataset.walkPt || t.matches('[data-walk-tag], [data-stair-at]'))) { e.preventDefault(); t.blur(); }
  });

  const total = () => {
    const wa = walkAssets(o.assets());
    return list().filter((w) => !w.noOffer && w.pts.length >= 2).reduce((s, w) => s + walkPrice(walkBom(walkLayout(w, org(), o.floorTop()), wa)), 0);
  };

  return {
    sync() {
      // Steg gelöscht, den man gerade zog → Vorschau weg
      if (preview && !list().some((w) => w.id === preview!.id)) preview = null;
      pushScene();
      if (!pop.hidden) { draw(); drawHandles(); }
    },
    attach(s) {
      scene = s;
      builtKey = '';
      for (const [, b] of built) { root.remove(b.obj); disposeWalk(b.obj); }
      built.clear();
      s.setWalkInput(input);
      pushScene();
    },
    listHtml() {
      const ws = list();
      if (!ws.length) return '';
      const tags = walkTags(ws);
      const R = ro();
      const rows = ws.map((w) => {
        const t = tags.get(w.id) ?? '';
        const nm = walkName(w);
        const auto = isBridge(w) ? 'Übergang' : 'Laufsteg';
        const sum = walkSummary(w) + (w.noOffer ? ' · nicht im Angebot' : '');
        // 0.321 (Basti): wie bei der Halle – Name ändern, gläsern, ⚙ Einstellungen, ✕ löschen; Treppen genauso
        return `<div class="pos-row${w.hide3d ? ' off' : ''}" data-walk-row="${esc(w.id)}">
          <input type="checkbox" class="pos-check" data-walk-list="show" data-walk-id="${esc(w.id)}"${w.hide3d ? '' : ' checked'}${R} title="${esc(t)} im 3D zeigen / ausblenden" aria-label="${esc(t)} im 3D zeigen" />
          <span class="pos-grip" aria-hidden="true"></span>
          <span class="pos-nr"></span>
          <span class="hall-kurz walk-kurz">${esc(t)}</span>
          <input class="pos-hall-name" data-walk-name="${esc(w.id)}" value="${esc(nm)}" maxlength="60" autocomplete="off" spellcheck="false"${R} title="Name – hineinklicken und ändern, Enter übernimmt (leer = ${esc(auto)}) · ${esc(sum)}" aria-label="Name von ${esc(t)}" />
          <button type="button" class="icon-btn pos-glass${w.glass ? ' on' : ''}" data-walk-list="glass" data-walk-id="${esc(w.id)}" aria-pressed="${!!w.glass}"${R} title="${w.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="${esc(t)} gläsern">${w.glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-walk-list="open" data-walk-id="${esc(w.id)}" title="${esc(nm)} einstellen (Steg, Geländer, Treppen …)" aria-label="${esc(nm)} einstellen">⚙</button>
          <button type="button" class="icon-btn" data-walk-list="del" data-walk-id="${esc(w.id)}"${R} title="${esc(nm)} löschen (mit allen Treppen)" aria-label="${esc(nm)} löschen">✕</button>
        </div>${w.stairs.map((s, k) => {
          const sn = stairName(w, s.id);
          const glass = !!s.glass || !!w.glass;
          return `<div class="pos-row walk-stair-row${w.hide3d ? ' off' : ''}">
          <span class="pos-check" aria-hidden="true"></span><span class="pos-grip" aria-hidden="true"></span><span class="pos-nr"></span>
          <span class="walk-kurz muted" aria-hidden="true">↳</span>
          <input class="pos-hall-name" data-walk-stairname="${esc(s.id)}" data-walk-id="${esc(w.id)}" value="${esc(sn)}" maxlength="60" autocomplete="off" spellcheck="false"${R} title="Name der Treppe (${esc(SIDE_TEXT[s.side])}) – Enter übernimmt (leer = Treppe ${k + 1})" aria-label="Name der Treppe ${k + 1}" />
          <button type="button" class="icon-btn pos-glass${glass ? ' on' : ''}" data-walk-list="stairglass" data-walk-id="${esc(w.id)}" data-stair-id="${esc(s.id)}" aria-pressed="${glass}"${w.glass ? ' disabled' : R} title="${w.glass ? 'Der ganze Laufweg ist gläsern' : s.glass ? 'Gläsern – antippen: wieder normal' : 'Nur diese Treppe im 3D gläsern zeigen'}" aria-label="${esc(sn)} gläsern">${glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-walk-list="stair" data-walk-id="${esc(w.id)}" data-stair-id="${esc(s.id)}" title="${esc(sn)} einstellen (Stufen, Podeste, Wendung …)" aria-label="${esc(sn)} einstellen">⚙</button>
          <button type="button" class="icon-btn" data-walk-list="stairdel" data-walk-id="${esc(w.id)}" data-stair-id="${esc(s.id)}"${R} title="${esc(sn)} von ${esc(t)} löschen" aria-label="${esc(sn)} löschen">✕</button>
        </div>`;
        }).join('')}`;
      }).join('');
      return `<div class="area-head walk-head" data-area-head="walk" style="--c:#e0a400"><span class="area-name">Übergänge und Laufwege</span><span class="spacer"></span></div>${rows}`;
    },
    /** 0.321 Name eines Laufwegs bzw. einer Treppe in der Positionsliste geändert */
    onListChange(el) {
      const inp = el.closest<HTMLInputElement>('[data-walk-name], [data-walk-stairname]');
      if (!inp) return false;
      const v = inp.value.trim();
      if (inp.dataset.walkName) {
        const w = list().find((x) => x.id === inp.dataset.walkName);
        if (!w) return true;
        change(w.id, { name: v && v !== (isBridge(w) ? 'Übergang' : 'Laufsteg') ? v : undefined });
        return true;
      }
      const w = list().find((x) => x.id === inp.dataset.walkId);
      const i = w ? w.stairs.findIndex((x) => x.id === inp.dataset.walkStairname) : -1;
      if (!w || i < 0) return true;
      change(w.id, withStair(w, w.stairs[i].id, { name: v && v !== `Treppe ${i + 1}` ? v : undefined }));
      return true;
    },
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-walk-list]');
      if (!b) return false;
      const w = list().find((x) => x.id === b.dataset.walkId);
      if (!w) return true;
      const k = b.dataset.walkList;
      if (k === 'open') { selId = w.id; show(true); builtKey = ''; pushScene(); }
      else if (k === 'stair') { selId = w.id; openStair = b.dataset.stairId ?? null; show(true); builtKey = ''; pushScene(); }
      else if (k === 'del') {
        if (!guard()) return true;
        const t = walkTags(list()).get(w.id) ?? 'Laufweg';
        if (selId === w.id) { selId = null; setActive(false); }
        change(w.id, null);
        toast(`${t} gelöscht – Rückgängig mit Strg+Z`, 'ok');
      }
      else if (k === 'stairdel') {
        if (!guard()) return true;
        const i = w.stairs.findIndex((x) => x.id === b.dataset.stairId);
        if (i < 0) return true;
        const sn = stairName(w, w.stairs[i].id);
        change(w.id, withStair(w, w.stairs[i].id, null));
        toast(`${sn} von ${walkTags(list()).get(w.id) ?? 'Laufweg'} gelöscht – Rückgängig mit Strg+Z`, 'ok');
      }
      else if (k === 'stairglass') {
        const st = w.stairs.find((x) => x.id === b.dataset.stairId);
        if (st) change(w.id, withStair(w, st.id, { glass: !st.glass }));
      }
      else if (k === 'glass') change(w.id, { glass: !w.glass });
      else if (k === 'show') change(w.id, { hide3d: !(b as HTMLInputElement).checked });
      return true;
    },
    total,
    dispose() {
      stopDraw(false);
      window.removeEventListener('pointermove', onDragMove, true);
      window.removeEventListener('pointerup', onDragUp, true);
      stopMove();
      window.removeEventListener('keydown', onMoveKey, true);
      clearTimeout(tipTimer);
      scene?.setWalkInput(null);
      scene?.setWalkways(null);
      for (const [, b] of built) disposeWalk(b.obj);
      pop.remove();
      tip.remove();
    },
  };
}

