import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { applySpaceMouse, spaceMouse } from './space-mouse';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Dims } from '@/domain/catalog';
import { createViewCube } from './view-cube';
import { homeDir, plumbDir, stepRoll } from './view-roll';
import { overlaps, portLabel, type Port } from '@/domain/ports';
import { portColor, portKey } from './ports';
import { createMeasureTool, type MeasureOptions } from './measure-tool';
import { createAlignTool } from './align-tool';
import type { Drawing } from './drawing';

/**
 * Kleine 3D-Ansicht für ein einzelnes Asset.
 * Welt der App: mm, Z oben. GLB-Dateien (glTF-Norm: Meter, Y oben) werden beim Laden umgerechnet.
 */
export interface Viewer {
  showBox(d: Dims): void;
  /** keepView = Kamera bleibt, wo sie ist (z. B. beim Bearbeiten im PA-Editor) */
  showObject(obj: THREE.Object3D, keepView?: boolean): void;
  /**
   * Nullpunkt anzeigen: Funktion liefert aus den Außenmaßen (Modell-Koordinaten) die Umrechnung
   * in Asset-Koordinaten. Das Modell wird dann so gezeigt, wie es eingefügt wird, mit Achsenkreuz im Nullpunkt.
   */
  setOrigin(fn: ((box: THREE.Box3) => THREE.Matrix4) | null, align?: THREE.Matrix4): void;
  /** Außenmaße so, wie das Modell gerade gezeigt wird (mit Ausrichtung und Nullpunkt-Drehung) */
  dims(): Dims | null;
  loadGlb(url: string): Promise<void>;
  /** Außenmaße in Asset-Koordinaten (null = noch nichts geladen) */
  assetBox(): THREE.Box3 | null;
  /** Umrechnung Modell → Asset-Koordinaten (Ausrichtung + Nullpunkt) */
  toAsset(): THREE.Matrix4;
  /** Anschlusspunkte als Pfeile mit Namen zeigen (Asset-Koordinaten); null = keine */
  showPorts(ports: Port[] | null, highlight?: number): void;
  /** 0.424: diese Punkte ausblenden (Schlüssel aus portKey); ausgeblendete rasten auch beim Messen/Ziehen nicht ein */
  setHiddenPorts(keys: ReadonlySet<string>): void;
  /** Bild der aktuellen Ansicht (Standard PNG) */
  snapshot(width?: number, height?: number, type?: string): Promise<Blob>;
  dispose(): void;
}

/** GLB-Lader, der auch Meshopt-komprimierte Dateien lesen kann */
export const gltfLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** glTF (m, Y oben) → App (mm, Z oben) */
export function gltfToApp(obj: THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  g.rotation.x = Math.PI / 2;
  g.scale.setScalar(1000);
  g.add(obj);
  return g;
}

const css = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export interface ViewerOptions {
  /** Messen-Werkzeug und Vollbild anbieten (Admin) */
  measure?: MeasureOptions;
  /** Modell ausrichten anbieten (Admin): neue Ausrichtung in Modell-Achsen, null = zurücksetzen */
  align?: { onChange: (align: THREE.Matrix4 | null) => void };
  /** nach jedem Einpassen (neues Modell, anderer Nullpunkt) */
  onFit?: () => void;
  /**
   * 0.105: Klick (ohne Ziehen) auf ein Teil – userData des getroffenen Meshs bzw. seiner Eltern, null = ins Leere.
   * 0.204: `at` = getroffener Punkt und Flächen-Normale in Koordinaten des gezeigten Inhalts (z. B. der PA)
   */
  onPick?: (hit: THREE.Object3D | null, at?: { point: [number, number, number]; normal: [number, number, number] }) => void;
  /** 0.106: Teil mit userData.paGizmo bekommt Zieh-Pfeile; nach dem Loslassen die Verschiebung (mm, Koordinaten des Teils) */
  onGizmo?: (delta: [number, number, number]) => void;
  /**
   * 0.254 (Basti): Anschlusspunkte (Kreuz am Pfeil) lassen sich ziehen und rasten auf Ecken, Kantenmitten, Kreismitten,
   * Kanten ein. Nach dem Loslassen: Nr. des Punkts (wie in showPorts), neue und alte Lage (Asset-Koordinaten).
   * Punkte aus Solid Edge (lila) bleiben fest.
   */
  onPortDrag?: (i: number, to: [number, number, number], from: [number, number, number]) => void;
}

export function createViewer(container: HTMLElement, options: ViewerOptions = {}): Viewer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  // Parallelprojektion wie im CAD: gerade Ansichten sind wirklich gerade, Maße bleiben unverzerrt
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1e6);
  camera.up.set(0, 0, 1);
  let viewSize = 1000; // sichtbare Höhe in mm bei Zoom 1
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.zoomToCursor = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, -2, 3);
  scene.add(sun);

  let grid: THREE.GridHelper | null = null;
  let content: THREE.Object3D | null = null;
  let axes: THREE.AxesHelper | null = null;
  let originFn: ((box: THREE.Box3) => THREE.Matrix4) | null = null;
  let pre = new THREE.Matrix4(); // Ausrichtung des Modells (vor dem Nullpunkt)
  const holder = new THREE.Group(); // trägt die Nullpunkt-Umrechnung
  holder.matrixAutoUpdate = false;
  scene.add(holder);

  /** 0.461: Bildfläche wurde geleert (Größe geändert) → im nächsten Bild sofort neu zeichnen */
  let forceDraw = true;
  const resize = () => {
    const w = container.clientWidth || 300;
    const h = container.clientHeight || 220;
    renderer.setSize(w, h, false);
    forceDraw = true;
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

  // Ausrichtungswürfel: Klick auf eine Seite dreht die Ansicht gerade darauf
  let anim: { from: THREE.Vector3; to: THREE.Vector3; t0: number; spin?: number } | null = null;
  function turnTo(dir: THREE.Vector3) {
    const to = dir.clone().normalize();
    // senkrecht von oben/unten: minimal kippen, damit Y (Förderrichtung) auf dem Bildschirm nach oben zeigt
    if (Math.abs(to.z) > 0.999) to.copy(plumbDir(to.z));
    anim = { from: camera.position.clone().sub(controls.target).normalize(), to, t0: performance.now() };
  }
  /** Pfeile am Würfel: um 90° zur Nachbarseite drehen (Richtung auf dem Bildschirm, auf die nächste Achse gerundet) */
  function turnBy(dx: number, dy: number) {
    const e = camera.matrixWorld.elements;
    const v = new THREE.Vector3(e[0] * dx + e[4] * dy, e[1] * dx + e[5] * dy, e[2] * dx + e[6] * dy);
    const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
    const i = a.indexOf(Math.max(...a));
    const axis = new THREE.Vector3();
    axis.setComponent(i, Math.sign(v.getComponent(i)));
    turnTo(axis);
  }
  /** ⟲/⟳ am Würfel: Ansicht 90° um die Hochachse drehen (wird gemerkt, 0.048) */
  function spinBy(delta: 1 | -1) {
    const a = stepRoll(delta);
    const from = camera.position.clone().sub(controls.target).normalize();
    anim = { from, to: from.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), a), t0: performance.now(), spin: a };
  }
  // 0.110: Schloss am Würfel – gesperrt nur Zoomen/Schieben
  const cube = createViewCube(container, turnTo, () => fit(true), turnBy, spinBy, (l) => {
    controls.enableRotate = !l;
    if (l) anim = null;
  });

  // Werkzeugleiste: Zeichnung (immer), Messen, Ausrichten und Vollbild (Admin)
  const bar = document.createElement('div');
  bar.className = 'viewer-bar';
  const mkBtn = (text: string, title: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'viewer-tool';
    b.textContent = text;
    b.title = title;
    return b;
  };
  let tool: ReturnType<typeof createMeasureTool> | null = null;
  let aligner: ReturnType<typeof createAlignTool> | null = null;
  if (options.measure) {
    tool = createMeasureTool({ container, dom: renderer.domElement, scene, camera: () => camera, target: () => content, holder, opts: options.measure,
      onActivate: () => aligner?.setActive(false),
      extraSnaps: () => (ports ?? []).filter((p) => !hiddenPorts.has(portKey(p))).map((p) => ({ p: new THREE.Vector3(...p.pos), label: portLabel(p) })) });
    bar.append(tool.button);
  }
  if (options.align) {
    const onChange = options.align.onChange;
    aligner = createAlignTool({ container, dom: renderer.domElement, scene, camera: () => camera, target: () => content,
      onActivate: () => tool?.setActive(false),
      opts: {
        onRotate(d) {
          if (!d) return onChange(null);
          // Drehung in Asset-Achsen → neue Ausrichtung in Modell-Achsen: A' = A · L⁻¹ · D · L
          const L = new THREE.Matrix4().extractRotation(holder.matrix);
          const Li = L.clone().transpose();
          onChange(pre.clone().multiply(Li).multiply(d).multiply(L));
        },
      } });
    bar.append(aligner.button);
  }
  // Zeichnungsansicht
  let drawing: Drawing | null = null;
  let drawingOn = false;
  const drawBtn = mkBtn('Zeichnung', 'Wie eine Zeichnung: weiß mit schwarzen Außen- und Körperkanten');
  async function applyDrawing() {
    drawing?.dispose();
    drawing = null;
    container.classList.toggle('drawing', drawingOn);
    if (grid) grid.visible = !drawingOn;
    if (!drawingOn || !content) return;
    const target = content;
    drawBtn.disabled = true;
    drawBtn.textContent = 'Zeichnung …';
    await new Promise((r) => setTimeout(r, 30)); // Hinweis zuerst anzeigen
    const { createDrawing } = await import('./drawing');
    drawBtn.disabled = false;
    drawBtn.textContent = 'Zeichnung';
    if (!drawingOn || content !== target) return;
    drawing = createDrawing(target);
  }
  drawBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    drawingOn = !drawingOn;
    drawBtn.classList.toggle('on', drawingOn);
    void applyDrawing();
  });
  bar.append(drawBtn);
  if (options.measure) {
    const big = mkBtn('Vergrößern', 'Ansicht größer machen');
    big.addEventListener('click', (e) => {
      e.stopPropagation();
      const on = container.classList.toggle('max');
      big.textContent = on ? 'Verkleinern' : 'Vergrößern';
      big.classList.toggle('on', on);
    });
    bar.append(big);
  }
  container.append(bar);

  // 0.105: Klick-Auswahl (nur wenn kein Werkzeug aktiv ist und die Maus kaum bewegt wurde)
  if (options.onPick) {
    let down: { x: number; y: number } | null = null;
    renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (!down || !content) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5 || tool?.button.classList.contains('on') || aligner?.button.classList.contains('on')) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObject(content, true).find((h) => (h.object as THREE.Mesh).isMesh);
      let at: { point: [number, number, number]; normal: [number, number, number] } | undefined;
      if (hit?.face) {
        content.updateMatrixWorld(true);
        const p = content.worldToLocal(hit.point.clone());
        const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(content.matrixWorld.clone().invert());
        // Normale zur Kamera hin (Rückseiten bei offenen Flächen)
        if (n.clone().transformDirection(content.matrixWorld).dot(ray.ray.direction) > 0) n.negate();
        at = { point: [p.x, p.y, p.z], normal: [n.x, n.y, n.z] };
      }
      options.onPick!(hit ? hit.object : null, at);
    });
  }

  // 0.254: Anschlusspunkte ziehen (mit Fangen wie beim Messen)
  const portDrag = options.onPortDrag ? createPortDrag() : null;
  function createPortDrag() {
    const dom = renderer.domElement;
    let snapper: import('./snap').Snapper | null = null;
    let snapFor: THREE.Object3D | null = null;
    let preparing: Promise<void> | null = null;
    const prepare = () => {
      if (!content || (snapper && snapFor === content)) return Promise.resolve();
      preparing ??= import('./snap').then(({ createSnapper }) => {
        snapper?.dispose();
        snapper = content ? createSnapper(content, holder, () => camera, dom) : null;
        snapFor = content;
      }).finally(() => { preparing = null; });
      return preparing;
    };
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 24), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false, side: THREE.DoubleSide }));
    ring.renderOrder = 22;
    ring.visible = false;
    scene.add(ring);
    const tip = document.createElement('div');
    tip.className = 'snap-tip';
    tip.hidden = true;
    container.append(tip);
    let drag: { i: number; from: THREE.Vector3; to: THREE.Vector3 | null; pointer: number } | null = null;
    const busy = () => !!tool?.button.classList.contains('on') || !!aligner?.button.classList.contains('on');
    const canDrag = (p: Port) => p.source !== 'cad';
    /** Punkt unter dem Zeiger (Kreuz-Mitte, höchstens 16 px daneben) */
    const hitPort = (x: number, y: number): number => {
      if (!ports?.length) return -1;
      const r = dom.getBoundingClientRect();
      let best = -1, bd = 16;
      ports.forEach((p, i) => {
        if (!canDrag(p) || hiddenPorts.has(portKey(p))) return;
        const s = new THREE.Vector3(...p.pos).project(camera);
        const d = Math.hypot(r.left + ((s.x + 1) / 2) * r.width - x, r.top + ((1 - s.y) / 2) * r.height - y);
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    };
    const showTip = (text: string, at: THREE.Vector3) => {
      const r = dom.getBoundingClientRect();
      const s = at.clone().project(camera);
      tip.hidden = false;
      tip.textContent = text;
      tip.style.left = `${((s.x + 1) / 2) * r.width + 14}px`;
      tip.style.top = `${((1 - s.y) / 2) * r.height - 26}px`;
    };
    const drawAt = (pos: THREE.Vector3 | null) => {
      if (!drag || !ports) return;
      const keep = ports;
      ports = keep.map((p, i) => (i === drag!.i && pos ? { ...p, pos: [pos.x, pos.y, pos.z] as Port['pos'] } : p));
      drawPorts();
      ports = keep;
    };
    const end = (apply: boolean) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      try { dom.releasePointerCapture(d.pointer); } catch { /* schon weg */ }
      controls.enabled = true;
      ring.visible = false;
      tip.hidden = true;
      container.classList.remove('port-dragging');
      const r1 = (v: number) => Math.round(v * 10) / 10 + 0;
      if (apply && d.to && d.to.distanceTo(d.from) > 0.05) options.onPortDrag!(d.i, [r1(d.to.x), r1(d.to.y), r1(d.to.z)], [r1(d.from.x), r1(d.from.y), r1(d.from.z)]);
      else drawPorts();
    };
    let frame = 0;
    let pending: { x: number; y: number } | null = null;
    const move = (x: number, y: number) => {
      if (!drag) return;
      const r = snapper && snapFor === content ? snapper.query(x, y) : null;
      if (!r) { ring.visible = false; if (!snapper) showTip('Kanten werden vorbereitet …', drag.to ?? drag.from); return; }
      drag.to = r.point.clone();
      ring.position.copy(r.point);
      ring.quaternion.copy(camera.quaternion);
      ring.visible = true;
      const p = ports?.[drag.i];
      showTip(`${p ? portLabel(p) : ''} → ${r.label}`, r.point);
      drawAt(drag.to);
    };
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag || busy() || !content) return;
      const i = hitPort(e.clientX, e.clientY);
      if (i < 0) return;
      // Kamera nicht drehen, nichts auswählen
      e.stopImmediatePropagation();
      e.preventDefault();
      const p = ports![i];
      drag = { i, from: new THREE.Vector3(...p.pos), to: null, pointer: e.pointerId };
      try { dom.setPointerCapture(e.pointerId); } catch { /* egal */ }
      controls.enabled = false;
      container.classList.add('port-dragging');
      showTip(`${portLabel(p)} ziehen …`, drag.from);
      void prepare().then(() => { if (drag && pending) move(pending.x, pending.y); });
    }, { capture: true });
    dom.addEventListener('pointermove', (e) => {
      if (!drag) {
        if (e.pointerType === 'mouse' && !busy()) dom.style.cursor = hitPort(e.clientX, e.clientY) >= 0 ? 'grab' : '';
        return;
      }
      e.stopImmediatePropagation();
      pending = { x: e.clientX, y: e.clientY };
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (pending) move(pending.x, pending.y); });
    }, { capture: true });
    dom.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.pointer) { e.stopImmediatePropagation(); end(true); } }, { capture: true });
    dom.addEventListener('pointercancel', () => end(false));
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); end(false); } };
    window.addEventListener('keydown', onKey, true);
    return {
      update(worldPerPx: number) { ring.scale.setScalar(worldPerPx * 9); },
      reset() { end(false); snapper?.dispose(); snapper = null; snapFor = null; },
      dispose() {
        window.removeEventListener('keydown', onKey, true);
        cancelAnimationFrame(frame);
        snapper?.dispose();
        scene.remove(ring);
        ring.geometry.dispose();
        (ring.material as THREE.Material).dispose();
        tip.remove();
      },
    };
  }

  let raf = 0;
  let lastT = performance.now();
  // 0.081: 3D-Maus – Taste = alles zeigen
  const shown = () => container.isConnected && container.getClientRects().length > 0;
  const offSpaceBtn = spaceMouse.onButton(() => { if (shown()) fit(true); });
  // 0.461 Leistung: ohne Bedienung nur ~4 Bilder/s, jede Eingabe weckt die volle Bildrate für gut 1 s
  const IDLE_MS = 250;
  let busyUntil = performance.now() + 2000;
  let lastDraw = 0;
  const wake = () => { busyUntil = performance.now() + 1200; };
  const wakeMove = (e: PointerEvent) => { if (e.buttons || container.contains(e.target as Node)) wake(); };
  const WAKE_EVENTS = ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'input', 'change', 'resize', 'focus'] as const;
  for (const ev of WAKE_EVENTS) window.addEventListener(ev, wake, { capture: true, passive: true });
  window.addEventListener('pointermove', wakeMove, { capture: true, passive: true });
  controls.addEventListener('change', wake);
  const loop = () => {
    const now = performance.now();
    if (shown() && applySpaceMouse(camera, controls, (now - lastT) / 1000, viewSize)) { anim = null; wake(); }
    lastT = now;
    if (!(now < busyUntil || anim || forceDraw) && now - lastDraw < IDLE_MS) { raf = requestAnimationFrame(loop); return; }
    lastDraw = now;
    forceDraw = false;
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / 350);
      const k = t * t * (3 - 2 * t);
      const d = camera.position.distanceTo(controls.target);
      const dir = anim.spin !== undefined ? anim.from.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), anim.spin * k) : anim.from.clone().lerp(anim.to, k);
      if (dir.lengthSq() < 1e-6) dir.copy(anim.to); // genau gegenüber: direkt springen
      camera.position.copy(controls.target).addScaledVector(dir.normalize(), d);
      if (t >= 1) anim = null;
    }
    controls.update();
    cube.update(camera);
    tool?.update(viewSize / camera.zoom / (container.clientHeight || 220));
    aligner?.update(viewSize / camera.zoom / (container.clientHeight || 220));
    portDrag?.update(viewSize / camera.zoom / (container.clientHeight || 220));
    drawing?.update(camera);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  loop();

  // 0.106: Zieh-Pfeile (PA-Editor)
  let gizmo: TransformControls | null = null;
  let gizmoStart = new THREE.Vector3();
  if (options.onGizmo) {
    gizmo = new TransformControls(camera, renderer.domElement);
    gizmo.setMode('translate');
    gizmo.setTranslationSnap(10);
    gizmo.setSpace('local');
    gizmo.addEventListener('dragging-changed', (e) => {
      controls.enabled = !(e as unknown as { value: boolean }).value;
      const o = gizmo!.object;
      if (!o) return;
      if ((e as unknown as { value: boolean }).value) gizmoStart = o.position.clone();
      else {
        const d = o.position.clone().sub(gizmoStart);
        if (d.lengthSq() > 0.01) options.onGizmo!([Math.round(d.x * 10) / 10, Math.round(d.y * 10) / 10, Math.round(d.z * 10) / 10]);
      }
    });
    scene.add(gizmo.getHelper());
  }
  function attachGizmo() {
    if (!gizmo) return;
    gizmo.detach();
    let target: THREE.Object3D | null = null;
    content?.traverse((c) => { if (!target && c.userData.paGizmo) target = c; });
    if (target) {
      gizmo.attach(target);
      // Pfeile in den Achsen der Anlage, nicht des gedrehten Teils
      gizmo.setSpace('world');
    }
  }

  function setContent(obj: THREE.Object3D, keepView = false) {
    drawing?.dispose();
    drawing = null;
    // Kamera nur behalten, wenn vorher schon etwas zu sehen war (leere PA → erst beim ersten Element einpassen)
    const had = !!content && !new THREE.Box3().setFromObject(content, true).isEmpty();
    if (content) { holder.remove(content); disposeTree(content); }
    content = obj;
    holder.add(obj);
    fit(!(keepView && had));
    attachGizmo();
    if (drawingOn) void applyDrawing();
  }

  // Anschlusspunkte
  let ports: Port[] | null = null;
  let portHi = -1;
  let portSize = 200;
  let portGroup: THREE.Group | null = null;
  let hiddenPorts: ReadonlySet<string> = new Set();
  function drawPorts() {
    if (portGroup) { scene.remove(portGroup); disposeTree(portGroup); portGroup = null; }
    if (!ports?.length) return;
    portGroup = new THREE.Group();
    const len = portSize;
    ports.forEach((p, i) => {
      if (hiddenPorts.has(portKey(p))) return;
      const hi = i === portHi;
      const color = hi ? 0xf59e0b : portColor(p);
      const origin = new THREE.Vector3(...p.pos);
      const dir = new THREE.Vector3(...p.dir).normalize();
      const l = hi ? len * 1.3 : len;
      // Pfeil beginnt etwas neben der Mitte, damit das Kreuz frei bleibt
      const gap = l * 0.12;
      const arrow = new THREE.ArrowHelper(dir, origin.clone().addScaledVector(dir, gap), l - gap, color, l * 0.35, l * 0.22);
      // 0.424 (Basti): Kreuz statt Kugel – drei dünne Linien entlang X, Y, Z durch den Punkt, Mitte genau auf dem Punkt
      const c = l * 0.3;
      const cross = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-c, 0, 0), new THREE.Vector3(c, 0, 0),
          new THREE.Vector3(0, -c, 0), new THREE.Vector3(0, c, 0),
          new THREE.Vector3(0, 0, -c), new THREE.Vector3(0, 0, c),
        ]),
        new THREE.LineBasicMaterial({ color }),
      );
      cross.position.copy(origin);
      const same = overlaps(p, ports!);
      const label = textSprite(same.length ? `${portLabel(p)} = ${same.join(' = ')}` : portLabel(p), color, len * 0.32);
      label.position.copy(origin).addScaledVector(dir, l * 1.3);
      for (const o of [arrow, cross]) o.traverse((c) => { c.renderOrder = 11; const m = (c as THREE.Mesh).material as THREE.Material | undefined; if (m) m.depthTest = false; });
      portGroup!.add(arrow, cross, label);
    });
    scene.add(portGroup);
  }

  function fit(moveCamera = true) {
    if (!content) return;
    if (new THREE.Box3().setFromObject(content, true).isEmpty()) { if (grid) grid.visible = !drawingOn; return; }
    // bisherige Lage merken: bei geändertem Nullpunkt bleibt das Modell auf dem Bildschirm stehen
    const before = new THREE.Box3().setFromObject(content, true).getCenter(new THREE.Vector3());
    holder.matrix.copy(pre); // Außenmaße des ausgerichteten Modells
    holder.updateMatrixWorld(true);
    const raw = new THREE.Box3().setFromObject(holder, true);
    if (originFn) holder.matrix.copy(originFn(raw));
    else holder.matrix.copy(pre);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder, true);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 100);
    if (grid) scene.remove(grid);
    const step = niceStep(r);
    grid = new THREE.GridHelper(step * 20, 20, css('--border', '#ccc'), css('--border', '#ccc'));
    grid.rotation.x = Math.PI / 2;
    grid.visible = !drawingOn;
    grid.position.set(originFn ? 0 : center.x, originFn ? 0 : center.y, originFn ? 0 : box.min.z);
    scene.add(grid);
    if (axes) { scene.remove(axes); axes.dispose(); axes = null; }
    if (originFn) {
      axes = new THREE.AxesHelper(r * 0.35); // rot = X, grün = Y, blau = Z
      axes.renderOrder = 10;
      (axes.material as THREE.Material).depthTest = false;
      scene.add(axes);
    }
    tool?.reset();
    aligner?.reset();
    portDrag?.reset();
    portSize = Math.max(r * 0.16, 120);
    drawPorts();
    queueMicrotask(() => options.onFit?.());
    // Kamera weit genug weg, dass nichts abgeschnitten wird (Zoom ändert bei Parallelprojektion nur den Maßstab)
    camera.near = r / 100; camera.far = r * 100;
    if (!moveCamera) {
      const shift = center.clone().sub(before);
      camera.position.add(shift); controls.target.add(shift);
      camera.updateProjectionMatrix();
      return;
    }
    anim = null;
    const dist = r * 10;
    // gesperrte Ansicht (0.110): Blickrichtung behalten
    const dir = cube.locked ? camera.position.clone().sub(controls.target).normalize() : homeDir();
    if (dir.lengthSq() < 0.5) dir.copy(homeDir());
    camera.position.copy(center).addScaledVector(dir, dist);
    controls.target.copy(center);
    camera.zoom = 1;
    viewSize = Math.max(size.x, size.y, size.z, 1) * 1.7;
    setFrustum((container.clientWidth || 300) / (container.clientHeight || 220));
    controls.update();
  }

  return {
    showBox(d) {
      const geo = new THREE.BoxGeometry(d.breite || 1000, d.laenge || 1000, d.hoehe || 1000);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: css('--accent', '#2563eb'), transparent: true, opacity: 0.35 }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: css('--accent', '#2563eb') }));
      const g = new THREE.Group();
      g.add(mesh, edges);
      g.position.z = (d.hoehe || 1000) / 2; // Einfügepunkt: Unterkante
      setContent(g);
    },
    showObject: (obj, keepView) => setContent(obj, keepView),
    setOrigin(fn, align) { originFn = fn; pre = align?.clone() ?? new THREE.Matrix4(); fit(false); },
    dims() { return content ? measure(holder) : null; },
    assetBox() { return content ? new THREE.Box3().setFromObject(holder, true) : null; },
    toAsset() { return holder.matrix.clone(); },
    showPorts(list, highlight = -1) { ports = list; portHi = highlight; drawPorts(); },
    setHiddenPorts(keys) { hiddenPorts = new Set(keys); drawPorts(); },
    async loadGlb(url) {
      const gltf = await gltfLoader().loadAsync(url);
      setContent(gltfToApp(gltf.scene));
    },
    snapshot(width = 640, height = 480, type = 'image/png') {
      const old = renderer.getSize(new THREE.Vector2());
      renderer.setSize(width, height, false);
      setFrustum(width / height);
      renderer.render(scene, camera);
      return new Promise((resolve, reject) => {
        renderer.domElement.toBlob((b) => {
          renderer.setSize(old.x, old.y, false); resize();
          b ? resolve(b) : reject(new Error('Vorschaubild fehlgeschlagen'));
        }, type, 0.8);
      });
    },
    dispose() {
      cancelAnimationFrame(raf);
      for (const ev of WAKE_EVENTS) window.removeEventListener(ev, wake, { capture: true });
      window.removeEventListener('pointermove', wakeMove, { capture: true });
      controls.removeEventListener('change', wake);
      offSpaceBtn();
      ro.disconnect();
      controls.dispose();
      cube.dispose();
      gizmo?.dispose();
      tool?.dispose();
      aligner?.dispose();
      portDrag?.dispose();
      drawing?.dispose();
      if (content) disposeTree(content);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

function niceStep(r: number): number {
  const raw = r / 5;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}

/** Schrift als Bild, das immer zur Kamera zeigt */
function textSprite(text: string, color: number, height: number): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  const font = 'bold 44px system-ui, sans-serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w; c.height = 60;
  ctx.font = font;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(0, 0, w, 60);
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set((height * w) / 60, height, 1);
  sprite.renderOrder = 12;
  return sprite;
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.userData.shared) return; // 0.113: geteilte Modelle (Bausteine) gehören dem Zwischenspeicher
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => { (x as THREE.SpriteMaterial).map?.dispose(); x.dispose(); });
  });
}

/** Außenmaße eines Objekts in App-Koordinaten (mm). */
export function measure(obj: THREE.Object3D): Dims {
  // genau über alle Punkte messen (die schnelle Variante überschätzt gedrehte Teile)
  const s = new THREE.Box3().setFromObject(obj, true).getSize(new THREE.Vector3());
  return { breite: Math.round(s.x), laenge: Math.round(s.y), hoehe: Math.round(s.z) };
}
