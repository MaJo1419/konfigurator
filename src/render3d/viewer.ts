import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Dims } from '@/domain/catalog';

/**
 * Kleine 3D-Ansicht für ein einzelnes Asset.
 * Welt der App: mm, Z oben. GLB-Dateien (glTF-Norm: Meter, Y oben) werden beim Laden umgerechnet.
 */
export interface Viewer {
  showBox(d: Dims): void;
  showObject(obj: THREE.Object3D): void;
  /**
   * Nullpunkt anzeigen: Funktion liefert aus den Außenmaßen (Modell-Koordinaten) die Umrechnung
   * in Asset-Koordinaten. Das Modell wird dann so gezeigt, wie es eingefügt wird, mit Achsenkreuz im Nullpunkt.
   */
  setOrigin(fn: ((box: THREE.Box3) => THREE.Matrix4) | null): void;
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

export function createViewer(container: HTMLElement): Viewer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 10, 1e6);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, -2, 3);
  scene.add(sun);

  let grid: THREE.GridHelper | null = null;
  let content: THREE.Object3D | null = null;
  let axes: THREE.AxesHelper | null = null;
  let originFn: ((box: THREE.Box3) => THREE.Matrix4) | null = null;
  const holder = new THREE.Group(); // trägt die Nullpunkt-Umrechnung
  holder.matrixAutoUpdate = false;
  scene.add(holder);

  const resize = () => {
    const w = container.clientWidth || 300;
    const h = container.clientHeight || 220;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let raf = 0;
  const loop = () => { controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
  loop();

  function setContent(obj: THREE.Object3D) {
    if (content) { holder.remove(content); disposeTree(content); }
    content = obj;
    holder.add(obj);
    fit();
  }

  function fit(moveCamera = true) {
    if (!content) return;
    holder.matrix.identity();
    holder.updateMatrixWorld(true);
    const raw = new THREE.Box3().setFromObject(content, true);
    if (originFn) holder.matrix.copy(originFn(raw));
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder, true);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const r = Math.max(size.x, size.y, size.z, 100);
    if (grid) scene.remove(grid);
    const step = niceStep(r);
    grid = new THREE.GridHelper(step * 20, 20, css('--border', '#ccc'), css('--border', '#ccc'));
    grid.rotation.x = Math.PI / 2;
    grid.position.set(originFn ? 0 : center.x, originFn ? 0 : center.y, originFn ? 0 : box.min.z);
    scene.add(grid);
    if (axes) { scene.remove(axes); axes.dispose(); axes = null; }
    if (originFn) {
      axes = new THREE.AxesHelper(r * 0.35); // rot = X, grün = Y, blau = Z
      axes.renderOrder = 10;
      (axes.material as THREE.Material).depthTest = false;
      scene.add(axes);
    }
    if (!moveCamera) return;
    camera.position.set(center.x + r * 1.4, center.y - r * 1.8, center.z + r * 1.1);
    controls.target.copy(center);
    camera.near = r / 100; camera.far = r * 100; camera.updateProjectionMatrix();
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
    showObject: setContent,
    setOrigin(fn) { originFn = fn; fit(false); },
    async loadGlb(url) {
      const gltf = await gltfLoader().loadAsync(url);
      setContent(gltfToApp(gltf.scene));
    },
    snapshot(width = 640, height = 480, type = 'image/png') {
      const old = renderer.getSize(new THREE.Vector2());
      renderer.setSize(width, height, false);
      camera.aspect = width / height; camera.updateProjectionMatrix();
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
