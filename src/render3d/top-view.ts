import * as THREE from 'three';
import { edgesOf } from './drawing';

/**
 * 0.131 Zeichnung: Draufsicht (von oben, Blick in −Z) der Anlage als 2D-Linien.
 *
 * 1. Kanten je Netz: Körperkanten (Knick > 25°, offene Ränder) und Umrisslinien runder Flächen,
 *    an denen die Fläche von oben gesehen „umkippt“ (eine Normale zeigt nach oben, die andere nach unten).
 * 2. Sichtbarkeit: Höhenbild von oben (je Pixel die oberste Fläche, in Kacheln gerendert).
 *    Jede Kante wird in Pixelschritten abgetastet; ein Stück ist sichtbar, wenn darüber nichts Höheres liegt.
 *    Verdeckte Stücke fallen weg (kommen später gestrichelt).
 *
 * Ergebnis in Welt-Millimetern (X rechts, Y = Förderrichtung oben).
 */
export interface TopView {
  /** je 4 Zahlen: x1, y1, x2, y2 (mm) */
  segs: Float32Array;
  /** Ausdehnung der Anlage von oben (mm) */
  box: { minX: number; minY: number; maxX: number; maxY: number };
}

const KANTEN_WINKEL = 25;
const LAYER = 7;
/** Pixel insgesamt fürs Höhenbild (Kacheln) – bestimmt die Feinheit der Sichtbarkeitsprüfung */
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

/** Netze, die zur Anlage gehören (sichtbar, keine Hilfskörper) */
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

/** Kanten aller Netze in Weltkoordinaten (3D, je 6 Zahlen), senkrechte Kanten (von oben ein Punkt) fallen weg */
function worldEdges(meshes: THREE.Mesh[]): Float32Array {
  const out: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const add = () => {
    const dx = b.x - a.x, dy = b.y - a.y;
    if (dx * dx + dy * dy < 0.01) return; // kürzer als 0,1 mm von oben
    out.push(a.x, a.y, a.z, b.x, b.y, b.z);
  };
  for (const m of meshes) {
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
      if ((n1.z < 0) === (n2.z < 0)) continue;
      a.set(s[i], s[i + 1], s[i + 2]).applyMatrix4(mw);
      b.set(s[i + 3], s[i + 4], s[i + 5]).applyMatrix4(mw);
      add();
    }
  }
  return new Float32Array(out);
}

/** schreibt die Welthöhe (Z) als 24-Bit-Zahl in RGB; Alpha 1 = Fläche getroffen */
function heightMaterial(z0: number, z1: number) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { z0: { value: z0 }, z1: { value: z1 } },
    vertexShader: /* glsl */`
      varying highp float vz;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vz = w.z;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float z0; uniform float z1;
      varying highp float vz;
      void main() {
        float v = clamp((vz - z0) / (z1 - z0), 0.0, 1.0) * 255.0;
        float r = floor(v); v = fract(v) * 255.0;
        float g = floor(v); v = fract(v) * 255.0;
        float b = floor(v);
        gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0);
      }`,
  });
}

export function projectTop(renderer: THREE.WebGLRenderer, scene: THREE.Scene, roots: THREE.Object3D[]): TopView | null {
  const meshes = meshesOf(roots);
  if (!meshes.length) return null;
  const box = new THREE.Box3();
  for (const m of meshes) box.union(new THREE.Box3().setFromObject(m, true));
  if (box.isEmpty()) return null;
  const e = worldEdges(meshes);
  const bx = { minX: box.min.x, minY: box.min.y, maxX: box.max.x, maxY: box.max.y };

  // ---------- Höhenbild ----------
  const W = Math.max(1, box.max.x - box.min.x), H = Math.max(1, box.max.y - box.min.y);
  const px = Math.max(MIN_PIXEL, Math.sqrt((W * H) / MAX_PIXELS));
  const nx = Math.ceil(W / px) + 2, ny = Math.ceil(H / px) + 2;
  const ox = box.min.x - px, oy = box.min.y - px; // 1 Pixel Rand
  const z0 = box.min.z - 10, z1 = box.max.z + 10;
  const tol = Math.max(1.5, (z1 - z0) * 1e-4);

  // Abtastpunkte je Kante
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

  // Kacheln: jeder Abtastpunkt braucht seine 3×3-Nachbarschaft → Kachel mit 1 Pixel Überlappung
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

  const mat = heightMaterial(z0, z1);
  const cam = new THREE.OrthographicCamera(0, 1, 1, 0, 1, (z1 - z0) + 2000);
  cam.position.set(0, 0, z1 + 1000);
  cam.up.set(0, 1, 0);
  cam.lookAt(0, 0, z1 - 1000);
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
      // Kachel deckt Pixel [px0-1, px0+TILE+1) ab
      const px0 = tx * TILE - 1, py0 = ty * TILE - 1;
      const size = TILE + 2;
      cam.left = ox + px0 * px; cam.right = cam.left + size * px;
      cam.bottom = oy + py0 * px; cam.top = cam.bottom + size * px;
      cam.updateProjectionMatrix();
      renderer.clear();
      renderer.render(scene, cam);
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
      const height = (ix: number, iy: number) => {
        const lx = ix - px0, ly = iy - py0;
        if (lx < 0 || ly < 0 || lx >= size || ly >= size) return -Infinity;
        const p = (ly * size + lx) * 4;
        if (!buf[p + 3]) return -Infinity;
        return z0 + ((buf[p] + buf[p + 1] / 255 + buf[p + 2] / 65025) / 255) * (z1 - z0);
      };
      for (let q = bucket[t]; q < bucket[t + 1]; q++) {
        const i = byTile[q];
        // niedrigste Höhe in der Nachbarschaft: Kanten am Rand einer höheren Fläche bleiben sichtbar
        let low = Infinity;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) low = Math.min(low, height(sx[i] + dx, sy[i] + dy));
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

  // ---------- sichtbare Stücke ----------
  const out: number[] = [];
  for (let i = 0; i < nSeg; i++) {
    const k = i * 6, s0 = start[i], cnt = start[i + 1] - s0;
    const x1 = e[k], y1 = e[k + 1], x2 = e[k + 3], y2 = e[k + 4];
    let runStart = -1;
    for (let j = 0; j <= cnt; j++) {
      const v = j < cnt && vis[s0 + j];
      if (v && runStart < 0) runStart = j;
      if (!v && runStart >= 0) {
        const a = runStart === 0 ? 0 : (runStart - 0.5) / (cnt - 1);
        const b = j === cnt ? 1 : (j - 0.5) / (cnt - 1);
        if (j - runStart > 1 || cnt === 2) out.push(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * Math.min(1, b), y1 + (y2 - y1) * Math.min(1, b));
        runStart = -1;
      }
    }
  }
  return { segs: new Float32Array(out), box: bx };
}
