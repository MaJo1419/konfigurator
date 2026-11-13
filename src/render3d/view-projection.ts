import * as THREE from 'three';
import { edgesOf } from './drawing';

/**
 * 0.131/0.132 Zeichnung: Ansicht der Anlage (Parallelprojektion) als 2D-Linien.
 *
 * Ansichten: oben (Draufsicht), vorne/hinten (Blick entlang Y = Förderrichtung), links/rechts (Blick entlang X).
 * Blattkoordinaten: u nach rechts, v nach oben (mm in der Welt).
 *
 * 1. Kanten je Netz: Körperkanten (Knick > 25°, offene Ränder) und Umrisslinien runder Flächen,
 *    an denen die Fläche in Blickrichtung „umkippt“.
 * 2. Sichtbarkeit: Tiefenbild in Blickrichtung (je Pixel die vorderste Fläche, in Kacheln gerendert).
 *    Jede Kante wird in Pixelschritten abgetastet; ein Stück ist sichtbar, wenn davor nichts liegt,
 *    sonst verdeckt (wird gestrichelt gezeichnet, wenn gewünscht).
 */
export type ViewKind = 'top' | 'front' | 'back' | 'left' | 'right';

export interface ViewAnchor { uid: string; u: number; v: number }
export interface ProjectedView {
  kind: ViewKind;
  /** sichtbare Kanten: je 4 Zahlen u1, v1, u2, v2 (mm) */
  segs: Float32Array;
  /** verdeckte Kanten */
  hidden: Float32Array;
  /** 0.133: zu welcher Maschine jede Linie gehört (Index in `uids`) */
  segOwner: Uint16Array;
  hiddenOwner: Uint16Array;
  uids: string[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
  /** Mitte jeder Maschine in der Ansicht (für Kurzzeichen/Positionsnummer) */
  anchors: ViewAnchor[];
}

/** Blickrichtung D (in die Szene hinein) und „oben“ auf dem Blatt U; rechts R = U × (−D) */
const DIRS: Record<ViewKind, { d: [number, number, number]; u: [number, number, number] }> = {
  top: { d: [0, 0, -1], u: [0, 1, 0] },
  front: { d: [0, 1, 0], u: [0, 0, 1] }, // Blick in Förderrichtung (von −Y)
  back: { d: [0, -1, 0], u: [0, 0, 1] }, // Blick gegen die Förderrichtung (von +Y)
  left: { d: [1, 0, 0], u: [0, 0, 1] }, // von −X
  right: { d: [-1, 0, 0], u: [0, 0, 1] }, // von +X: Förderrichtung zeigt nach rechts
};
export function viewBasis(kind: ViewKind) {
  const D = new THREE.Vector3(...DIRS[kind].d);
  const U = new THREE.Vector3(...DIRS[kind].u);
  const R = U.clone().cross(D.clone().negate());
  return { D, U, R };
}

const KANTEN_WINKEL = 25;
const LAYER = 7;
const MAX_PIXELS = 24e6;
const TILE = 2048;
const MIN_PIXEL = 1; // mm

type Edges = ReturnType<typeof edgesOf>;
const cache = new WeakMap<THREE.BufferGeometry, Edges>();
function edgesCached(g: THREE.BufferGeometry): Edges {
  let e = cache.get(g);
  if (!e) { e = edgesOf(g, Math.cos((KANTEN_WINKEL * Math.PI) / 180)); cache.set(g, e); }
  return e;
}

function meshesOf(roots: THREE.Object3D[]): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  const visible = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
  for (const r of roots) {
    r.updateMatrixWorld(true);
    r.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry?.attributes.position || m.userData.glow) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.every((x) => x && (x as THREE.Material).visible === false)) return;
      if (visible(m)) out.push(m);
    });
  }
  return out;
}

/** Kanten in Ansichtskoordinaten: je 6 Zahlen u1, v1, c1, u2, v2, c2 (c = Nähe zum Betrachter) */
function viewEdges(meshes: THREE.Mesh[], owner: number[], R: THREE.Vector3, U: THREE.Vector3, D: THREE.Vector3): { e: Float32Array; own: Uint16Array } {
  const out: number[] = [];
  const own: number[] = [];
  let cur = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const add = () => {
    const u1 = a.dot(R), v1 = a.dot(U), u2 = b.dot(R), v2 = b.dot(U);
    const du = u2 - u1, dv = v2 - v1;
    if (du * du + dv * dv < 0.01) return; // in Blickrichtung nur ein Punkt
    out.push(u1, v1, -a.dot(D), u2, v2, -b.dot(D));
    own.push(cur);
  };
  for (let mi = 0; mi < meshes.length; mi++) {
    const m = meshes[mi];
    cur = owner[mi];
    const e = edgesCached(m.geometry);
    const mw = m.matrixWorld;
    nm.getNormalMatrix(mw);
    const f = e.feature;
    for (let i = 0; i < f.length; i += 6) {
      a.set(f[i], f[i + 1], f[i + 2]).applyMatrix4(mw);
      b.set(f[i + 3], f[i + 4], f[i + 5]).applyMatrix4(mw);
      add();
    }
    const s = e.smooth, n = e.normals;
    for (let i = 0; i < n.length; i += 6) {
      n1.set(n[i], n[i + 1], n[i + 2]).applyMatrix3(nm);
      n2.set(n[i + 3], n[i + 4], n[i + 5]).applyMatrix3(nm);
      if ((n1.dot(D) < 0) === (n2.dot(D) < 0)) continue;
      a.set(s[i], s[i + 1], s[i + 2]).applyMatrix4(mw);
      b.set(s[i + 3], s[i + 4], s[i + 5]).applyMatrix4(mw);
      add();
    }
  }
  return { e: new Float32Array(out), own: new Uint16Array(own) };
}

/** schreibt die Nähe zum Betrachter (−p·D) als 24-Bit-Zahl in RGB; Alpha 1 = Fläche getroffen */
function closeMaterial(D: THREE.Vector3, c0: number, c1: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { c0: { value: c0 }, c1: { value: c1 }, dir: { value: D.clone() } },
    vertexShader: /* glsl */`
      uniform vec3 dir;
      varying highp float vc;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vc = -dot(w.xyz, dir);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float c0; uniform float c1;
      varying highp float vc;
      void main() {
        float v = clamp((vc - c0) / (c1 - c0), 0.0, 1.0) * 255.0;
        float r = floor(v); v = fract(v) * 255.0;
        float g = floor(v); v = fract(v) * 255.0;
        float b = floor(v);
        gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0);
      }`,
  });
}

export function projectView(renderer: THREE.WebGLRenderer, scene: THREE.Scene, items: { uid: string; obj: THREE.Object3D }[], kind: ViewKind): ProjectedView | null {
  const meshes: THREE.Mesh[] = [];
  const owner: number[] = [];
  items.forEach((it, i) => { for (const m of meshesOf([it.obj])) { meshes.push(m); owner.push(i); } });
  if (!meshes.length) return null;
  const { D, U, R } = viewBasis(kind);
  const { e, own } = viewEdges(meshes, owner, R, U, D);

  // Ausdehnung in Ansichtskoordinaten (Ecken der Netz-Kästen)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, c0 = Infinity, c1 = -Infinity;
  const p = new THREE.Vector3();
  const anchors: ViewAnchor[] = [];
  for (const it of items) {
    const b = new THREE.Box3();
    for (const m of meshesOf([it.obj])) b.union(new THREE.Box3().setFromObject(m, true));
    if (b.isEmpty()) continue;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      p.set(x, y, z);
      const u = p.dot(R), v = p.dot(U), c = -p.dot(D);
      minX = Math.min(minX, u); maxX = Math.max(maxX, u); minY = Math.min(minY, v); maxY = Math.max(maxY, v);
      c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    }
    b.getCenter(p);
    anchors.push({ uid: it.uid, u: p.dot(R), v: p.dot(U) });
  }
  if (!Number.isFinite(minX)) return null;
  // genauer: Ausdehnung der Kanten (gedrehte Teile haben lockere Kästen)
  if (e.length) {
    minX = minY = Infinity; maxX = maxY = -Infinity;
    for (let i = 0; i < e.length; i += 3) {
      minX = Math.min(minX, e[i]); maxX = Math.max(maxX, e[i]);
      minY = Math.min(minY, e[i + 1]); maxY = Math.max(maxY, e[i + 1]);
    }
  }
  const box = { minX, minY, maxX, maxY };
  c0 -= 10; c1 += 10;

  // ---------- Tiefenbild ----------
  const W = Math.max(1, maxX - minX), H = Math.max(1, maxY - minY);
  const px = Math.max(MIN_PIXEL, Math.sqrt((W * H) / MAX_PIXELS));
  const nx = Math.ceil(W / px) + 2, ny = Math.ceil(H / px) + 2;
  const ox = minX - px, oy = minY - px;
  const tol = Math.max(1.5, (c1 - c0) * 1e-4);

  const nSeg = e.length / 6;
  const start = new Uint32Array(nSeg + 1);
  let total = 0;
  for (let i = 0; i < nSeg; i++) {
    const k = i * 6;
    const len = Math.hypot(e[k + 3] - e[k], e[k + 4] - e[k + 1]);
    start[i] = total;
    total += Math.max(2, Math.ceil(len / (px * 0.7)) + 1);
  }
  start[nSeg] = total;
  const sx = new Int32Array(total), sy = new Int32Array(total);
  const sz = new Float32Array(total);
  for (let i = 0; i < nSeg; i++) {
    const k = i * 6, s0 = start[i], cnt = start[i + 1] - s0;
    for (let j = 0; j < cnt; j++) {
      const t = j / (cnt - 1);
      sx[s0 + j] = Math.floor((e[k] + (e[k + 3] - e[k]) * t - ox) / px);
      sy[s0 + j] = Math.floor((e[k + 1] + (e[k + 4] - e[k + 1]) * t - oy) / px);
      sz[s0 + j] = e[k + 2] + (e[k + 5] - e[k + 2]) * t;
    }
  }
  const vis = new Uint8Array(total).fill(1);

  const tilesX = Math.ceil(nx / TILE), tilesY = Math.ceil(ny / TILE);
  const bucket = new Int32Array(tilesX * tilesY + 1);
  const tileOf = new Int32Array(total);
  for (let i = 0; i < total; i++) {
    const t = Math.min(tilesY - 1, Math.max(0, Math.floor(sy[i] / TILE))) * tilesX + Math.min(tilesX - 1, Math.max(0, Math.floor(sx[i] / TILE)));
    tileOf[i] = t; bucket[t + 1]++;
  }
  for (let t = 0; t < tilesX * tilesY; t++) bucket[t + 1] += bucket[t];
  const fillPos = bucket.slice(0, -1);
  const byTile = new Int32Array(total);
  for (let i = 0; i < total; i++) byTile[fillPos[tileOf[i]]++] = i;

  const mat = closeMaterial(D, c0, c1);
  // Kamera auf der Linie durch den Nullpunkt: Kamera-x = u, Kamera-y = v
  const K = c1 + 1000;
  const cam = new THREE.OrthographicCamera(0, 1, 1, 0, 1, (c1 - c0) + 2000);
  cam.position.copy(D).multiplyScalar(-K);
  cam.up.copy(U);
  cam.lookAt(0, 0, 0);
  cam.layers.set(LAYER);
  cam.updateMatrixWorld(true);
  const rt = new THREE.WebGLRenderTarget(TILE + 2, TILE + 2, { depthBuffer: true, type: THREE.UnsignedByteType, format: THREE.RGBAFormat });
  const buf = new Uint8Array((TILE + 2) * (TILE + 2) * 4);
  const before = { target: renderer.getRenderTarget(), override: scene.overrideMaterial, bg: scene.background,
    clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  meshes.forEach((m) => m.layers.enable(LAYER));
  try {
    scene.overrideMaterial = mat;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rt);
    for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
      const t = ty * tilesX + tx;
      if (bucket[t] === bucket[t + 1]) continue;
      const px0 = tx * TILE - 1, py0 = ty * TILE - 1;
      const size = TILE + 2;
      cam.left = ox + px0 * px; cam.right = cam.left + size * px;
      cam.bottom = oy + py0 * px; cam.top = cam.bottom + size * px;
      cam.updateProjectionMatrix();
      renderer.clear();
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
      const close = (ix: number, iy: number) => {
        const lx = ix - px0, ly = iy - py0;
        if (lx < 0 || ly < 0 || lx >= size || ly >= size) return -Infinity;
        const q = (ly * size + lx) * 4;
        if (!buf[q + 3]) return -Infinity;
        return c0 + ((buf[q] + buf[q + 1] / 255 + buf[q + 2] / 65025) / 255) * (c1 - c0);
      };
      for (let q = bucket[t]; q < bucket[t + 1]; q++) {
        const i = byTile[q];
        // am wenigsten nahe Fläche in der Nachbarschaft: Kanten am Rand einer vorderen Fläche bleiben sichtbar
        let low = Infinity;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) low = Math.min(low, close(sx[i] + dx, sy[i] + dy));
        if (low > sz[i] + tol) vis[i] = 0;
      }
    }
  } finally {
    meshes.forEach((m) => m.layers.disable(LAYER));
    scene.overrideMaterial = before.override;
    scene.background = before.bg;
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.clear, before.alpha);
    rt.dispose(); mat.dispose();
  }

  // ---------- sichtbare und verdeckte Stücke ----------
  const shown: number[] = [], hidden: number[] = [];
  const shownOwn: number[] = [], hiddenOwn: number[] = [];
  for (let i = 0; i < nSeg; i++) {
    const k = i * 6, s0 = start[i], cnt = start[i + 1] - s0;
    const x1 = e[k], y1 = e[k + 1], x2 = e[k + 3], y2 = e[k + 4];
    let runStart = 0;
    for (let j = 1; j <= cnt; j++) {
      if (j < cnt && vis[s0 + j] === vis[s0 + runStart]) continue;
      // Lauf [runStart, j) mit gleicher Sichtbarkeit; Grenzen auf halbem Weg zwischen den Abtastpunkten
      const a = runStart === 0 ? 0 : (runStart - 0.5) / (cnt - 1);
      const b = j === cnt ? 1 : (j - 0.5) / (cnt - 1);
      const v = vis[s0 + runStart];
      const out = v ? shown : hidden;
      if (b - a > 1e-6) {
        out.push(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
        (v ? shownOwn : hiddenOwn).push(own[i]);
      }
      runStart = j;
    }
  }
  return { kind, segs: new Float32Array(shown), hidden: new Float32Array(hidden), box, anchors,
    segOwner: new Uint16Array(shownOwn), hiddenOwner: new Uint16Array(hiddenOwn), uids: items.map((x) => x.uid) };
}
