import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Dims } from '@/domain/catalog';
import { createViewCube } from './view-cube';
import { createMeasureTool, type MeasureOptions } from './measure-tool';
import { createAlignTool } from './align-tool';
import type { Drawing } from './drawing';

/**
 * Kleine 3D-Ansicht für ein einzelnes Asset.
 * Welt der App: mm, Z oben. GLB-Dateien (glTF-Norm: Meter, Y oben) werden beim Laden umgerechnet.
 */
export interface Viewer {
  /** Quader in diesen Maßen; keepView = Kamera bleibt stehen */
  showBox(d: Dims, keepView?: boolean): void;
  /** Objekt zeigen; keepView = Kamera bleibt stehen (z. B. bei Änderung eines Parameters) */
  showObject(obj: THREE.Object3D, keepView?: boolean): void;
  /**
   * Nullpunkt anzeigen: Funktion liefert aus den Außenmaßen (Modell-Koordinaten) die Umrechnung
   * in Asset-Koordinaten. Das Modell wird dann so gezeigt, wie es eingefügt wird, mit Achsenkreuz im Nullpunkt.
   */
  setOrigin(fn: ((box: THREE.Box3) => THREE.Matrix4) | null, align?: THREE.Matrix4): void;
  /** Außenmaße so, wie das Modell gerade gezeigt wird (mit Ausrichtung und Nullpunkt-Drehung) */
  dims(): Dims | null;
  loadGlb(url: string): Promise<void>;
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

  const resize = () => {
    const w = container.clientWidth || 300;
    const h = container.clientHeight || 220;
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

  // Ausrichtungswürfel: Klick auf eine Seite dreht die Ansicht gerade darauf
  let anim: { from: THREE.Vector3; to: THREE.Vector3; t0: number } | null = null;
  function turnTo(dir: THREE.Vector3) {
    const to = dir.clone().normalize();
    // senkrecht von oben/unten: minimal kippen, damit Y (Förderrichtung) auf dem Bildschirm nach oben zeigt
    if (Math.abs(to.z) > 0.999) to.set(0, -1e-4, Math.sign(to.z)).normalize();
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
  const cube = createViewCube(container, turnTo, () => fit(true), turnBy);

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
      onActivate: () => aligner?.setActive(false) });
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

  let raf = 0;
  const loop = () => {
    if (anim) {
      const t = Math.min(1, (performance.now() - anim.t0) / 350);
      const k = t * t * (3 - 2 * t);
      const d = camera.position.distanceTo(controls.target);
      const dir = anim.from.clone().lerp(anim.to, k);
      if (dir.lengthSq() < 1e-6) dir.copy(anim.to); // genau gegenüber: direkt springen
      camera.position.copy(controls.target).addScaledVector(dir.normalize(), d);
      if (t >= 1) anim = null;
    }
    controls.update();
    cube.update(camera);
    tool?.update(viewSize / camera.zoom / (container.clientHeight || 220));
    aligner?.update(viewSize / camera.zoom / (container.clientHeight || 220));
    drawing?.update(camera);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(loop);
  };
  loop();

  function setContent(obj: THREE.Object3D, keepView = false) {
    drawing?.dispose();
    drawing = null;
    if (keepView && content) {
      // Größe deutlich anders (z. B. viel mehr Rollen): doch neu einpassen
      const a = new THREE.Box3().setFromObject(content).getSize(new THREE.Vector3());
      const b = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
      const ra = Math.max(a.x, a.y, a.z, 1);
      if (Math.abs(Math.max(b.x, b.y, b.z) - ra) / ra > 0.25) keepView = false;
    }
    if (content) { holder.remove(content); disposeTree(content); }
    content = obj;
    holder.add(obj);
    fit(!keepView);
    if (drawingOn) void applyDrawing();
  }

  function fit(moveCamera = true) {
    if (!content) return;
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
    camera.position.copy(center).addScaledVector(new THREE.Vector3(1.4, -1.8, 1.1).normalize(), dist);
    controls.target.copy(center);
    camera.zoom = 1;
    viewSize = Math.max(size.x, size.y, size.z, 1) * 1.7;
    setFrustum((container.clientWidth || 300) / (container.clientHeight || 220));
    controls.update();
  }

  return {
    showBox(d, keepView = false) {
      const geo = new THREE.BoxGeometry(d.breite || 1000, d.laenge || 1000, d.hoehe || 1000);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: css('--accent', '#2563eb'), transparent: true, opacity: 0.35 }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: css('--accent', '#2563eb') }));
      const g = new THREE.Group();
      g.add(mesh, edges);
      g.position.z = (d.hoehe || 1000) / 2; // Einfügepunkt: Unterkante
      setContent(g, keepView);
    },
    showObject: setContent,
    setOrigin(fn, align) { originFn = fn; pre = align?.clone() ?? new THREE.Matrix4(); fit(false); },
    dims() { return content ? measure(holder) : null; },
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
      ro.disconnect();
      controls.dispose();
      cube.dispose();
      tool?.dispose();
      aligner?.dispose();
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

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.userData.shared) return; // zwischengespeicherte Geometrie (GLB-Bauteile) behalten
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
  });
}

/** Außenmaße eines Objekts in App-Koordinaten (mm). */
export function measure(obj: THREE.Object3D): Dims {
  // genau über alle Punkte messen (die schnelle Variante überschätzt gedrehte Teile)
  const s = new THREE.Box3().setFromObject(obj, true).getSize(new THREE.Vector3());
  return { breite: Math.round(s.x), laenge: Math.round(s.y), hoehe: Math.round(s.z) };
}
