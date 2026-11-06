import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Placement } from '@/domain/catalog';
import { snapTo } from '@/domain/placement';
import { createViewCube } from './view-cube';

/**
 * Bühne der Anlage: alle Elemente in 3D, Auswählen, Ziehen entlang einer Achse im Raster.
 * Welt: mm, Z oben, Y = Förderrichtung. Jedes Element steht mit seinem Nullpunkt auf `place`.
 */
export interface StageItem {
  uid: string;
  /** Kurzzeichen, z. B. RT1 */
  label: string;
  /** ändert sich der Schlüssel, wird das 3D-Objekt neu aufgebaut (z. B. andere Rollenzahl) */
  key: string;
  place?: Placement;
  build(): Promise<THREE.Object3D>;
}

export type RingAction = 'rotate' | 'duplicate' | 'options' | 'delete';

export interface StageOptions {
  onSelect(uid: string | null): void;
  /** Element wurde gezogen (oder per Pfeiltaste verschoben) */
  onMove(uid: string, place: Placement): void;
  /** Element ohne Lage wurde automatisch hinter das letzte gesetzt */
  onAutoPlace(uid: string, place: Placement): void;
  onAction(uid: string, action: RingAction): void;
}

export interface Stage {
  sync(items: StageItem[]): void;
  select(uid: string | null): void;
  setGrid(step: number): void;
  fitAll(): void;
  dispose(): void;
}

type Axis = 'x' | 'y' | 'z';
const AXES: Record<Axis, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const AXIS_COLOR: Record<Axis, number> = { x: 0xe5484d, y: 0x30a46c, z: 0x3e63dd };

interface Node {
  uid: string;
  key: string;
  group: THREE.Group;          // trägt die Lage
  obj: THREE.Object3D | null;  // aufgebautes Modell
  local: THREE.Box3 | null;    // Außenmaße in Asset-Koordinaten
  place?: Placement;
  label: HTMLElement;
  building: number;            // Zähler gegen veraltete Aufbauten
}

const css = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function createStage(container: HTMLElement, opts: StageOptions): Stage {
  container.classList.add('stage');
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);
  const dom = renderer.domElement;

  const overlay = document.createElement('div');
  overlay.className = 'stage-overlay';
  container.append(overlay);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1e7);
  camera.up.set(0, 0, 1);
  let viewSize = 10000;
  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.zoomToCursor = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, -2, 3);
  scene.add(sun);

  const world = new THREE.Group();
  scene.add(world);
  let grid: THREE.GridHelper | null = null;

  const nodes = new Map<string, Node>();
  let order: string[] = [];
  let selected: string | null = null;
  let gridStep = 100;
  let fitted = false;

  // ---------- Größe und Kamera ----------
  const resize = () => {
    const w = container.clientWidth || 300;
    const h = container.clientHeight || 300;
    renderer.setSize(w, h, false);
    setFrustum(w / h);
  };
  function setFrustum(aspect: number) {
    camera.top = viewSize / 2; camera.bottom = -viewSize / 2;
    camera.left = (-viewSize / 2) * aspect; camera.right = (viewSize / 2) * aspect;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let anim: { from: THREE.Vector3; to: THREE.Vector3; t0: number } | null = null;
  function turnTo(dir: THREE.Vector3) {
    const to = dir.clone().normalize();
    if (Math.abs(to.z) > 0.999) to.set(0, -1e-4, Math.sign(to.z)).normalize();
    anim = { from: camera.position.clone().sub(controls.target).normalize(), to, t0: performance.now() };
  }
  function turnBy(dx: number, dy: number) {
    const e = camera.matrixWorld.elements;
    const v = new THREE.Vector3(e[0] * dx + e[4] * dy, e[1] * dx + e[5] * dy, e[2] * dx + e[6] * dy);
    const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
    const i = a.indexOf(Math.max(...a));
    const axis = new THREE.Vector3();
    axis.setComponent(i, Math.sign(v.getComponent(i)));
    turnTo(axis);
  }
  const cube = createViewCube(container, turnTo, () => fitAll(), turnBy);

  function sceneBox(): THREE.Box3 {
    const b = new THREE.Box3();
    for (const n of nodes.values()) if (n.obj && n.place) b.union(new THREE.Box3().setFromObject(n.group));
    return b;
  }

  function fitAll() {
    const box = sceneBox();
    if (box.isEmpty()) box.set(new THREE.Vector3(-2000, -2000, 0), new THREE.Vector3(2000, 2000, 1000));
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 1000);
    camera.near = 1; camera.far = r * 200;
    anim = null;
    camera.position.copy(center).addScaledVector(new THREE.Vector3(1.4, -1.8, 1.1).normalize(), r * 20);
    controls.target.copy(center);
    camera.zoom = 1;
    viewSize = r * 0.95;
    setFrustum((container.clientWidth || 300) / (container.clientHeight || 300));
    controls.update();
    updateGrid();
  }

  function updateGrid() {
    const box = sceneBox();
    const size = box.isEmpty() ? 10000 : Math.max(box.max.x - box.min.x, box.max.y - box.min.y) + 10000;
    const meters = Math.ceil(size / 2000) * 2; // Linien alle 1000 mm
    const cx = box.isEmpty() ? 0 : Math.round((box.min.x + box.max.x) / 2000) * 1000;
    const cy = box.isEmpty() ? 0 : Math.round((box.min.y + box.max.y) / 2000) * 1000;
    if (grid && grid.userData.k === `${meters}/${cx}/${cy}`) return;
    if (grid) { scene.remove(grid); grid.geometry.dispose(); (grid.material as THREE.Material).dispose(); }
    grid = new THREE.GridHelper(meters * 1000, meters, css('--border', '#ccc'), css('--border', '#ccc'));
    grid.rotation.x = Math.PI / 2;
    grid.position.set(cx, cy, 0);
    grid.userData.k = `${meters}/${cx}/${cy}`;
    scene.add(grid);
  }

  // ---------- Elemente ----------
  function applyPlace(n: Node) {
    const p = n.place ?? { x: 0, y: 0, z: 0, rot: 0 };
    n.group.position.set(p.x, p.y, p.z);
    n.group.rotation.set(0, 0, (p.rot * Math.PI) / 180);
    n.group.visible = !!n.place && !!n.obj;
    n.group.updateMatrixWorld(true);
  }

  async function build(n: Node, item: StageItem) {
    const ticket = ++n.building;
    let obj: THREE.Object3D;
    try { obj = await item.build(); } catch { obj = new THREE.Group(); }
    if (ticket !== n.building || !nodes.has(n.uid)) { disposeTree(obj); return; }
    if (n.obj) { n.group.remove(n.obj); disposeTree(n.obj); }
    n.obj = obj;
    obj.traverse((c) => { c.userData.uid = n.uid; });
    n.group.add(obj);
    n.local = new THREE.Box3().setFromObject(obj, true);
    if (n.local.isEmpty()) n.local.set(new THREE.Vector3(-500, -500, 0), new THREE.Vector3(500, 500, 1000));
    applyPlace(n);
    autoPlace();
    if (!fitted && [...nodes.values()].every((x) => x.obj)) { fitted = true; fitAll(); }
    else updateGrid();
  }

  /** Elemente ohne Lage in Reihenfolge hinter das letzte setzen (in Förderrichtung +Y, bündig) */
  function autoPlace() {
    for (const uid of order) {
      const n = nodes.get(uid);
      if (!n) continue;
      if (n.place) continue;
      if (!n.obj || !n.local) return; // erst warten, bis Vorgänger fertig sind
      const box = sceneBox();
      const y = box.isEmpty() ? 0 : Math.round(box.max.y - n.local.min.y);
      n.place = { x: 0, y, z: 0, rot: 0 };
      applyPlace(n);
      opts.onAutoPlace(uid, n.place);
    }
  }

  function sync(items: StageItem[]) {
    order = items.map((i) => i.uid);
    const keep = new Set(order);
    for (const [uid, n] of nodes) {
      if (keep.has(uid)) continue;
      world.remove(n.group);
      if (n.obj) disposeTree(n.obj);
      n.label.remove();
      nodes.delete(uid);
      if (selected === uid) setSelected(null, true);
    }
    for (const it of items) {
      let n = nodes.get(it.uid);
      if (!n) {
        const label = document.createElement('div');
        label.className = 'stage-label';
        overlay.append(label);
        n = { uid: it.uid, key: '', group: new THREE.Group(), obj: null, local: null, label, building: 0 };
        n.group.userData.uid = it.uid;
        world.add(n.group);
        nodes.set(it.uid, n);
      }
      n.label.textContent = it.label;
      if (drag?.uid !== it.uid) { n.place = it.place ? { ...it.place } : undefined; applyPlace(n); }
      if (n.key !== it.key) { n.key = it.key; void build(n, it); }
    }
    autoPlace();
    updateSelection();
  }

  // ---------- Auswahl, Achsen-Griffe, Ring ----------
  const selBox = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color(css('--accent', '#2563eb')));
  (selBox.material as THREE.LineBasicMaterial).depthTest = false;
  selBox.renderOrder = 20;
  selBox.visible = false;
  scene.add(selBox);

  const gizmo = new THREE.Group();
  gizmo.visible = false;
  scene.add(gizmo);
  for (const a of ['x', 'y', 'z'] as Axis[]) {
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: AXIS_COLOR[a], depthTest: false, transparent: true, opacity: 0.9 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 80, 12), m);
    shaft.position.y = 40;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(8, 22, 16), m);
    tip.position.y = 91;
    // breite, unsichtbare Fläche zum leichteren Greifen (auch mit dem Finger)
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 110, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 55;
    g.add(shaft, tip, hit);
    g.traverse((c) => { c.userData.axis = a; c.renderOrder = 30; });
    if (a === 'x') g.rotation.z = -Math.PI / 2;
    if (a === 'z') g.rotation.x = Math.PI / 2;
    gizmo.add(g);
  }

  const ring = document.createElement('div');
  ring.className = 'stage-ring';
  ring.hidden = true;
  const RING: { a: RingAction; icon: string; text: string }[] = [
    { a: 'rotate', icon: '⟲', text: 'Drehen 90°' },
    { a: 'duplicate', icon: '⧉', text: 'Duplizieren' },
    { a: 'options', icon: '⚙', text: 'Optionen' },
    { a: 'delete', icon: '🗑', text: 'Löschen' },
  ];
  ring.innerHTML = RING.map((r) => `<button type="button" class="ring-btn${r.a === 'delete' ? ' danger' : ''}" data-ring="${r.a}" title="${r.text}"><span>${r.icon}</span><em>${r.text}</em></button>`).join('');
  ring.addEventListener('pointerdown', (e) => e.stopPropagation());
  ring.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ring]');
    if (b && selected) opts.onAction(selected, b.dataset.ring as RingAction);
  });
  overlay.append(ring);

  const ruler = document.createElement('div');
  ruler.className = 'stage-ruler';
  ruler.hidden = true;
  overlay.append(ruler);
  let rulerLine: THREE.LineSegments | null = null;

  function setSelected(uid: string | null, silent = false) {
    if (uid === selected) return;
    selected = uid;
    updateSelection();
    if (!silent) opts.onSelect(uid);
  }
  function updateSelection() {
    const n = selected ? nodes.get(selected) : undefined;
    for (const x of nodes.values()) x.label.classList.toggle('on', x.uid === selected);
    if (!n || !n.obj || !n.place) { selBox.visible = false; gizmo.visible = false; ring.hidden = true; return; }
    selBox.box.setFromObject(n.group);
    selBox.visible = true;
    gizmo.visible = true;
    gizmo.position.copy(n.group.position);
    ring.hidden = !!drag?.active;
  }

  // ---------- Bildschirm-Umrechnung ----------
  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return { x: (p.x + 1) / 2 * container.clientWidth, y: (1 - p.y) / 2 * container.clientHeight };
  };
  const pxSize = () => viewSize / camera.zoom / (container.clientHeight || 300); // mm je Bildpunkt
  const rayAt = (e: PointerEvent) => {
    const r = dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    return rc;
  };
  /** Lage auf der Achse (Strecke ab `origin`), die dem Mauszeiger am nächsten liegt */
  function axisParam(rc: THREE.Raycaster, origin: THREE.Vector3, dir: THREE.Vector3): number {
    const r = rc.ray;
    const w0 = origin.clone().sub(r.origin);
    const b = dir.dot(r.direction);
    const d = dir.dot(w0), e = r.direction.dot(w0);
    const den = 1 - b * b;
    if (den < 1e-6) return 0; // Achse zeigt genau auf den Betrachter
    return (b * e - d) / den;
  }

  // ---------- Ziehen ----------
  let drag: {
    uid: string; axis: Axis | null; start: Placement; origin: THREE.Vector3;
    t0: number; sx: number; sy: number; active: boolean; pointer: number;
  } | null = null;
  let downEmpty: { x: number; y: number } | null = null;

  function pick(e: PointerEvent): { uid?: string; axis?: Axis } {
    const rc = rayAt(e);
    if (gizmo.visible) {
      const h = rc.intersectObject(gizmo, true)[0];
      if (h?.object.userData.axis) return { uid: selected!, axis: h.object.userData.axis };
    }
    const hits = rc.intersectObjects([...nodes.values()].filter((n) => n.group.visible).map((n) => n.group), true);
    const hit = hits.find((h) => h.object.userData.uid && (h.object as THREE.Mesh).isMesh);
    return hit ? { uid: hit.object.userData.uid } : {};
  }

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = pick(e);
    if (!p.uid) { downEmpty = { x: e.clientX, y: e.clientY }; return; }
    const n = nodes.get(p.uid);
    if (!n?.place) return;
    e.stopImmediatePropagation(); // Kamera nicht drehen
    controls.enabled = false;
    dom.setPointerCapture(e.pointerId);
    setSelected(p.uid);
    drag = { uid: p.uid, axis: p.axis ?? null, start: { ...n.place }, origin: n.group.position.clone(), t0: 0,
      sx: e.clientX, sy: e.clientY, active: false, pointer: e.pointerId };
    if (drag.axis) drag.t0 = axisParam(rayAt(e), drag.origin, AXES[drag.axis]);
  };

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) {
      if (!drag) dom.style.cursor = pick(e).uid ? 'grab' : '';
      return;
    }
    const n = nodes.get(drag.uid);
    if (!n?.place) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.active) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.active = true;
      ring.hidden = true;
      if (!drag.axis) {
        // Achse aus der Zugrichtung: die Bodenachse (X oder Y), die auf dem Bildschirm am besten passt
        const o = toScreen(drag.origin);
        let best: Axis = 'y', bestScore = -1;
        for (const a of ['x', 'y'] as Axis[]) {
          const s = toScreen(drag.origin.clone().add(AXES[a]));
          const vx = s.x - o.x, vy = s.y - o.y;
          const len = Math.hypot(vx, vy);
          if (len < 1e-9) continue;
          const score = Math.abs((vx * dx + vy * dy) / (len * Math.hypot(dx, dy)));
          if (score > bestScore) { bestScore = score; best = a; }
        }
        drag.axis = best;
        drag.t0 = axisParam(rayAt(new PointerEvent('pointermove', { clientX: drag.sx, clientY: drag.sy })), drag.origin, AXES[best]);
      }
      dom.style.cursor = 'grabbing';
    }
    const a = drag.axis!;
    const t = axisParam(rayAt(e), drag.origin, AXES[a]);
    const value = snapTo(drag.start[a] + (t - drag.t0), gridStep);
    n.place = { ...n.place, [a]: value };
    applyPlace(n);
    updateSelection();
    drawRuler(a, drag.start, n.place);
  };

  const onUp = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.pointer) {
      const d = drag;
      drag = null;
      controls.enabled = true;
      dom.style.cursor = '';
      clearRuler();
      const n = nodes.get(d.uid);
      if (d.active && n?.place && (['x', 'y', 'z'] as Axis[]).some((k) => n.place![k] !== d.start[k])) opts.onMove(d.uid, { ...n.place });
      updateSelection();
      updateGrid();
      return;
    }
    if (downEmpty && Math.hypot(e.clientX - downEmpty.x, e.clientY - downEmpty.y) < 5) setSelected(null);
    downEmpty = null;
  };
  dom.addEventListener('pointerdown', onDown, { capture: true });
  dom.addEventListener('pointermove', onMove);
  dom.addEventListener('pointerup', onUp);
  dom.addEventListener('pointercancel', onUp);

  /** Lineal entlang der Zugachse mit Strichen im Raster und Abstand als Zahl */
  function drawRuler(a: Axis, from: Placement, to: Placement) {
    clearRuler();
    const p0 = new THREE.Vector3(from.x, from.y, from.z);
    const p1 = new THREE.Vector3(to.x, to.y, to.z);
    const dist = to[a] - from[a];
    const side = a === 'x' ? AXES.y : AXES.x; // Striche quer zur Achse
    const tick = pxSize() * 7;
    const pts: number[] = [p0.x, p0.y, p0.z, p1.x, p1.y, p1.z];
    const steps = Math.abs(dist) / gridStep;
    if (steps <= 200) {
      for (let i = 0; i <= steps; i++) {
        const q = p0.clone().addScaledVector(AXES[a], Math.sign(dist) * i * gridStep);
        const k = (from[a] + Math.sign(dist) * i * gridStep) % (gridStep * 10) === 0 ? 2 : 1;
        const s = side.clone().multiplyScalar(tick * k);
        pts.push(q.x - s.x, q.y - s.y, q.z - s.z, q.x + s.x, q.y + s.y, q.z + s.z);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    rulerLine = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: AXIS_COLOR[a], depthTest: false }));
    rulerLine.renderOrder = 40;
    scene.add(rulerLine);
    const mid = toScreen(p0.clone().lerp(p1, 0.5));
    ruler.hidden = false;
    ruler.className = `stage-ruler ${a}`;
    ruler.textContent = `${a.toUpperCase()} ${dist >= 0 ? '+' : '−'}${Math.abs(dist).toLocaleString('de-DE')} mm`;
    ruler.style.transform = `translate(${mid.x}px, ${mid.y}px)`;
  }
  function clearRuler() {
    ruler.hidden = true;
    if (rulerLine) { scene.remove(rulerLine); rulerLine.geometry.dispose(); (rulerLine.material as THREE.Material).dispose(); rulerLine = null; }
  }

  // ---------- Tastatur ----------
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (!selected || t.closest('input, select, textarea, [contenteditable], dialog')) return;
    const n = nodes.get(selected);
    if (!n?.place) return;
    const move = (a: Axis, s: number) => { e.preventDefault(); n.place = { ...n.place!, [a]: snapTo(n.place![a] + s * gridStep, gridStep) }; applyPlace(n); updateSelection(); opts.onMove(n.uid, { ...n.place }); };
    if (e.key === 'ArrowUp') move(e.shiftKey ? 'z' : 'y', 1);
    else if (e.key === 'ArrowDown') move(e.shiftKey ? 'z' : 'y', -1);
    else if (e.key === 'ArrowRight') move('x', 1);
    else if (e.key === 'ArrowLeft') move('x', -1);
    else if (e.key === 'r' || e.key === 'R') opts.onAction(n.uid, 'rotate');
    else if (e.key === 'Delete') opts.onAction(n.uid, 'delete');
    else if (e.key === 'Escape') setSelected(null);
  };
  document.addEventListener('keydown', onKey);

  // ---------- Bildschleife ----------
  let raf = 0;
  const loop = () => {
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / 350);
      const k = t * t * (3 - 2 * t);
      const d = camera.position.distanceTo(controls.target);
      const dir = anim.from.clone().lerp(anim.to, k);
      if (dir.lengthSq() < 1e-6) dir.copy(anim.to);
      camera.position.copy(controls.target).addScaledVector(dir.normalize(), d);
      if (t >= 1) anim = null;
    }
    controls.update();
    cube.update(camera);
    // Achsen-Griffe immer gleich groß auf dem Bildschirm
    gizmo.scale.setScalar(pxSize());
    // Kurzzeichen über den Elementen, Ring um das gewählte
    const w = container.clientWidth, h = container.clientHeight;
    for (const n of nodes.values()) {
      if (!n.obj || !n.place || !n.local) { n.label.hidden = true; continue; }
      const top = new THREE.Box3().setFromObject(n.group);
      const s = toScreen(new THREE.Vector3((top.min.x + top.max.x) / 2, (top.min.y + top.max.y) / 2, top.max.z));
      n.label.hidden = s.x < -40 || s.y < -20 || s.x > w + 40 || s.y > h + 20;
      n.label.style.transform = `translate(${s.x}px, ${s.y}px)`;
    }
    if (!ring.hidden && selected) {
      const n = nodes.get(selected);
      if (n?.obj) {
        const b = new THREE.Box3().setFromObject(n.group);
        const c = toScreen(b.getCenter(new THREE.Vector3()));
        const corners = [b.min, b.max].map((v) => toScreen(v));
        const r = Math.min(220, Math.max(70, Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y) / 2 + 24));
        ring.style.setProperty('--r', `${r}px`);
        ring.style.transform = `translate(${Math.round(c.x)}px, ${Math.round(c.y)}px)`;
      }
    }
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  loop();
  updateGrid();

  return {
    sync,
    select(uid) { setSelected(uid, true); },
    setGrid(step) { gridStep = step; },
    fitAll,
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      cube.dispose();
      document.removeEventListener('keydown', onKey);
      for (const n of nodes.values()) if (n.obj) disposeTree(n.obj);
      renderer.dispose();
      dom.remove();
      overlay.remove();
    },
  };
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.userData.shared) return;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
  });
}

