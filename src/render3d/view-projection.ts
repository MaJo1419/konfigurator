import * as THREE from 'three';
import type { V3 } from '@/domain/drawing-sheet';
import { edgesOf } from './drawing';

/**
 * 0.131/0.132 Zeichnung: Ansicht der Anlage (Parallelprojektion) als 2D-Linien.
 *
 * Ansichten: oben (Draufsicht), vorne/hinten (Blick entlang Y = Förderrichtung), links/rechts (Blick entlang X);
 * 0.134 Schnitte: nur was hinter einer Ebene liegt, plus die Schnittkanten in der Ebene.
 * Blattkoordinaten: u nach rechts, v nach oben (mm in der Welt).
 *
 * 1. Kanten je Netz: Körperkanten (Knick > 25°, offene Ränder) und Umrisslinien runder Flächen,
 *    an denen die Fläche in Blickrichtung „umkippt“.
 * 2. Sichtbarkeit: Tiefenbild in Blickrichtung (je Pixel die vorderste Fläche, in Kacheln gerendert).
 *    Jede Kante wird in Pixelschritten abgetastet; ein Stück ist sichtbar, wenn davor nichts liegt,
 *    sonst verdeckt (wird gestrichelt gezeichnet, wenn gewünscht).
 */
/** Blickrichtung d, „oben“ u; clip = Schnitt: nur was hinter der Ebene p·d = clip liegt (0.134) */
export interface ViewSpec {
  d: V3; u: V3; clip?: number;
  /** 0.320 (Basti): ausgeblendete Elemente (uid) – verdecken nichts mehr, Kanten darunter werden sichtbar */
  off?: string[];
  /** 0.320 (Basti): gläserne Elemente (uid) – eigene Kanten normal, was dahinter liegt, gestrichelt */
  glass?: string[];
  /** 0.356 (Basti): Spiegel-Variante – Elemente, die im 3D gerade nicht gezeigt werden, in dieser Ansicht zeigen */
  on?: string[];
  /** 0.418 (Basti): nur die Außenkontur je Element (Störkante) – Kanten im Inneren der eigenen Fläche fallen weg */
  outline?: boolean;
  /** 0.419 (Basti) Schnitttiefe: nur was bis zur Ebene p·d = far reicht (fehlt = unbegrenzt) */
  far?: number;
}

export interface ViewAnchor { uid: string; u: number; v: number }
export interface ProjectedView {
  /** sichtbare Kanten: je 4 Zahlen u1, v1, u2, v2 (mm) */
  segs: Float32Array;
  /** verdeckte Kanten */
  hidden: Float32Array;
  /** 0.320 Kanten, die nur hinter gläsernen Elementen liegen (immer gestrichelt) */
  thru?: Float32Array;
  thruOwner?: Uint16Array;
  /** 0.133: zu welcher Maschine jede Linie gehört (Index in `uids`) */
  segOwner: Uint16Array;
  hiddenOwner: Uint16Array;
  uids: string[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
  /** Mitte jeder Maschine in der Ansicht (für Kurzzeichen/Positionsnummer) */
  anchors: ViewAnchor[];
  /** 0.134 Schnitt: Schnittkanten in der Ebene (je 4 Zahlen) mit Besitzer */
  cut: Float32Array;
  cutOwner: Uint16Array;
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
function viewEdges(meshes: THREE.Mesh[], owner: number[], R: THREE.Vector3, U: THREE.Vector3, D: THREE.Vector3, clip?: number, far?: number): { e: Float32Array; own: Uint16Array } {
  const out: number[] = [];
  const own: number[] = [];
  let cur = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n1 = new THREE.Vector3(), n2 = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const t = new THREE.Vector3();
  const add = () => {
    if (clip !== undefined) {
      // Schnitt: nur der Teil hinter der Ebene (p·D ≥ clip)
      const da = a.dot(D) - clip, db = b.dot(D) - clip;
      if (da < 0 && db < 0) return;
      if (da < 0) { t.copy(a).lerp(b, da / (da - db)); a.copy(t); }
      else if (db < 0) { t.copy(b).lerp(a, db / (db - da)); b.copy(t); }
    }
    if (far !== undefined) {
      // 0.419 Schnitttiefe: nur der Teil vor der hinteren Grenze (p·D ≤ far)
      const da = far - a.dot(D), db = far - b.dot(D);
      if (da < 0 && db < 0) return;
      if (da < 0) { t.copy(a).lerp(b, da / (da - db)); a.copy(t); }
      else if (db < 0) { t.copy(b).lerp(a, db / (db - da)); b.copy(t); }
    }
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
    clipping: true,
    uniforms: { c0: { value: c0 }, c1: { value: c1 }, dir: { value: D.clone() } },
    vertexShader: /* glsl */`
      #include <clipping_planes_pars_vertex>
      uniform vec3 dir;
      varying highp float vc;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vc = -dot(w.xyz, dir);
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      #include <clipping_planes_pars_fragment>
      uniform float c0; uniform float c1;
      varying highp float vc;
      void main() {
        #include <clipping_planes_fragment>
        float v = clamp((vc - c0) / (c1 - c0), 0.0, 1.0) * 255.0;
        float r = floor(v); v = fract(v) * 255.0;
        float g = floor(v); v = fract(v) * 255.0;
        float b = floor(v);
        gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0);
      }`,
  });
}

/** Schnittkanten: wo die Ebene p·D = clip die Dreiecke schneidet, als 2D-Linien */
function cutEdges(meshes: THREE.Mesh[], owner: number[], R: THREE.Vector3, U: THREE.Vector3, D: THREE.Vector3, clip: number) {
  const out: number[] = [];
  const own: number[] = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const dd = [0, 0, 0];
  const hit: THREE.Vector3[] = [];
  for (let mi = 0; mi < meshes.length; mi++) {
    const m = meshes[mi];
    const g = m.geometry;
    const pos = g.attributes.position;
    const idx = g.index;
    const n = idx ? idx.count : pos.count;
    // ganzes Netz auf einer Seite: überspringen
    const bb = new THREE.Box3().setFromObject(m, true);
    let lo = Infinity, hi = -Infinity;
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
      const k = x * D.x + y * D.y + z * D.z - clip; lo = Math.min(lo, k); hi = Math.max(hi, k);
    }
    if (lo > 0 || hi < 0) continue;
    for (let i = 0; i + 2 < n; i += 3) {
      for (let j = 0; j < 3; j++) {
        const vi = idx ? idx.getX(i + j) : i + j;
        v[j].fromBufferAttribute(pos, vi).applyMatrix4(m.matrixWorld);
        dd[j] = v[j].dot(D) - clip;
      }
      hit.length = 0;
      for (let j = 0; j < 3; j++) {
        const k = (j + 1) % 3;
        if ((dd[j] < 0) !== (dd[k] < 0)) hit.push(v[j].clone().lerp(v[k], dd[j] / (dd[j] - dd[k])));
      }
      if (hit.length === 2) {
        out.push(hit[0].dot(R), hit[0].dot(U), hit[1].dot(R), hit[1].dot(U));
        own.push(owner[mi]);
      }
    }
  }
  return { cut: new Float32Array(out), cutOwner: new Uint16Array(own) };
}

/**
 * 0.418 (Basti) Außenkontur (Störkante) je Element: jedes Element wird allein als Fläche gerendert (Maske).
 * Eine Kante bleibt nur dort, wo auf mindestens einer Seite (1,5 Pixel daneben) nichts vom selben Element liegt –
 * Kanten im Inneren der eigenen Fläche fallen weg. Verdeckung durch andere Elemente kommt danach wie gewohnt.
 */
function outlineOnly(renderer: THREE.WebGLRenderer, scene: THREE.Scene, meshes: THREE.Mesh[], owner: number[], isOff: boolean[],
  e: Float32Array, own: Uint16Array, D: THREE.Vector3, U: THREE.Vector3, clip: number | undefined, px: number, c0: number, c1: number, far?: number): { e: Float32Array; own: Uint16Array } {
  const nSeg = own.length;
  const byOwner = new Map<number, number[]>();
  for (let i = 0; i < nSeg; i++) { let l = byOwner.get(own[i]); if (!l) byOwner.set(own[i], (l = [])); l.push(i); }
  const outE: number[] = [], outO: number[] = [];
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const K = c1 + 1000;
  const cam = new THREE.OrthographicCamera(0, 1, 1, 0, 1, (c1 - c0) + 2000);
  cam.position.copy(D).multiplyScalar(-K);
  cam.up.copy(U);
  cam.lookAt(0, 0, 0);
  cam.layers.set(LAYER);
  cam.updateMatrixWorld(true);
  const rt = new THREE.WebGLRenderTarget(TILE, TILE, { depthBuffer: true, type: THREE.UnsignedByteType, format: THREE.RGBAFormat });
  const buf = new Uint8Array(TILE * TILE * 4);
  const before = { target: renderer.getRenderTarget(), override: scene.overrideMaterial, bg: scene.background,
    clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), planes: renderer.clippingPlanes };
  const off = 1.5 * px;
  try {
    scene.overrideMaterial = mat;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    if (clip !== undefined) renderer.clippingPlanes = [new THREE.Plane(D.clone(), -clip), ...(far !== undefined ? [new THREE.Plane(D.clone().negate(), far)] : [])];
    renderer.setRenderTarget(rt);
    for (const [k, segs] of byOwner) {
      const list = meshes.filter((_, mi) => owner[mi] === k && !isOff[owner[mi]]);
      if (!list.length) { for (const i of segs) { for (let j = 0; j < 6; j++) outE.push(e[i * 6 + j]); outO.push(k); } continue; }
      let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
      for (const i of segs) {
        const q = i * 6;
        minU = Math.min(minU, e[q], e[q + 3]); maxU = Math.max(maxU, e[q], e[q + 3]);
        minV = Math.min(minV, e[q + 1], e[q + 4]); maxV = Math.max(maxV, e[q + 1], e[q + 4]);
      }
      const ox = minU - 4 * px, oy = minV - 4 * px;
      const nx = Math.ceil((maxU - minU) / px) + 8, ny = Math.ceil((maxV - minV) / px) + 8;
      const mask = new Uint8Array(nx * ny);
      list.forEach((m) => m.layers.enable(LAYER));
      try {
        for (let ty = 0; ty < ny; ty += TILE) for (let tx = 0; tx < nx; tx += TILE) {
          const w = Math.min(TILE, nx - tx), h = Math.min(TILE, ny - ty);
          cam.left = ox + tx * px; cam.right = cam.left + TILE * px;
          cam.bottom = oy + ty * px; cam.top = cam.bottom + TILE * px;
          cam.updateProjectionMatrix();
          renderer.clear();
          renderer.render(scene, cam);
          renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (buf[(y * w + x) * 4 + 3]) mask[(ty + y) * nx + tx + x] = 1;
        }
      } finally { list.forEach((m) => m.layers.disable(LAYER)); }
      const inside = (u: number, v: number) => {
        const ix = Math.floor((u - ox) / px), iy = Math.floor((v - oy) / px);
        return ix >= 0 && iy >= 0 && ix < nx && iy < ny && mask[iy * nx + ix] === 1;
      };
      for (const i of segs) {
        const q = i * 6;
        const x1 = e[q], y1 = e[q + 1], z1 = e[q + 2], x2 = e[q + 3], y2 = e[q + 4], z2 = e[q + 5];
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 1e-6) continue;
        const nu = -(y2 - y1) / len * off, nv = (x2 - x1) / len * off;
        const cnt = Math.max(2, Math.ceil(len / (px * 0.7)) + 1);
        // je Abtastpunkt: liegt die Kante am Rand der eigenen Fläche?
        let runStart = -1;
        const flush = (a: number, b: number) => {
          const ta = a === 0 ? 0 : (a - 0.5) / (cnt - 1), tb = b === cnt ? 1 : (b - 0.5) / (cnt - 1);
          if (tb - ta < 1e-6) return;
          outE.push(x1 + (x2 - x1) * ta, y1 + (y2 - y1) * ta, z1 + (z2 - z1) * ta, x1 + (x2 - x1) * tb, y1 + (y2 - y1) * tb, z1 + (z2 - z1) * tb);
          outO.push(k);
        };
        for (let j = 0; j < cnt; j++) {
          const t = j / (cnt - 1);
          const u = x1 + (x2 - x1) * t, v = y1 + (y2 - y1) * t;
          const edge = !(inside(u + nu, v + nv) && inside(u - nu, v - nv));
          if (edge && runStart < 0) runStart = j;
          else if (!edge && runStart >= 0) { flush(runStart, j); runStart = -1; }
        }
        if (runStart >= 0) flush(runStart, cnt);
      }
    }
  } finally {
    scene.overrideMaterial = before.override;
    scene.background = before.bg;
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.clear, before.alpha);
    renderer.clippingPlanes = before.planes;
    rt.dispose(); mat.dispose();
  }
  return { e: new Float32Array(outE), own: new Uint16Array(outO) };
}

export function projectView(renderer: THREE.WebGLRenderer, scene: THREE.Scene, items: { uid: string; obj: THREE.Object3D }[], spec: ViewSpec): ProjectedView | null {
  const meshes: THREE.Mesh[] = [];
  const owner: number[] = [];
  items.forEach((it, i) => { for (const m of meshesOf([it.obj])) { meshes.push(m); owner.push(i); } });
  if (!meshes.length) return null;
  const D = new THREE.Vector3(...spec.d), U = new THREE.Vector3(...spec.u);
  const R = U.clone().cross(D.clone().negate());
  const clip = spec.clip;
  const far = clip !== undefined ? spec.far : undefined;
  let { e, own } = viewEdges(meshes, owner, R, U, D, clip, far);
  let { cut, cutOwner } = clip !== undefined ? cutEdges(meshes, owner, R, U, D, clip) : { cut: new Float32Array(0), cutOwner: new Uint16Array(0) };

  // Ausdehnung in Ansichtskoordinaten (Ecken der Netz-Kästen)
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, c0 = Infinity, c1 = -Infinity;
  const p = new THREE.Vector3();
  const anchors: ViewAnchor[] = [];
  for (const it of items) {
    const b = new THREE.Box3();
    for (const m of meshesOf([it.obj])) b.union(new THREE.Box3().setFromObject(m, true));
    if (b.isEmpty()) continue;
    // Schnitt: Maschinen ganz vor der Ebene gehören nicht in die Ansicht
    if (clip !== undefined) {
      let farB = -Infinity;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) farB = Math.max(farB, x * D.x + y * D.y + z * D.z);
      let near = Infinity;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) near = Math.min(near, x * D.x + y * D.y + z * D.z);
      if (farB < clip || (far !== undefined && near > far)) continue;
    }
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
  if (e.length || cut.length) {
    minX = minY = Infinity; maxX = maxY = -Infinity;
    for (let i = 0; i < e.length; i += 3) {
      minX = Math.min(minX, e[i]); maxX = Math.max(maxX, e[i]);
      minY = Math.min(minY, e[i + 1]); maxY = Math.max(maxY, e[i + 1]);
    }
    for (let i = 0; i < cut.length; i += 2) {
      minX = Math.min(minX, cut[i]); maxX = Math.max(maxX, cut[i]);
      minY = Math.min(minY, cut[i + 1]); maxY = Math.max(maxY, cut[i + 1]);
    }
  } else if (clip !== undefined) return null;
  const box = { minX, minY, maxX, maxY };
  c0 -= 10; c1 += 10;

  // 0.320 ausgeblendete Elemente: Ausdehnung bleibt, aber keine Kanten und keine Verdeckung
  const offSet = new Set(spec.off ?? []), glassSet = new Set(spec.glass ?? []);
  const isOff = items.map((it) => offSet.has(it.uid)), isGlass = items.map((it) => !offSet.has(it.uid) && glassSet.has(it.uid));
  if (isOff.some(Boolean)) {
    const ke: number[] = [], ko: number[] = [];
    for (let i = 0; i < own.length; i++) if (!isOff[own[i]]) { for (let j = 0; j < 6; j++) ke.push(e[i * 6 + j]); ko.push(own[i]); }
    e = new Float32Array(ke); own = new Uint16Array(ko);
  }
  const depthMeshes: THREE.Mesh[] = [], solidMeshes: THREE.Mesh[] = [];
  meshes.forEach((m, i) => { if (isOff[owner[i]]) return; depthMeshes.push(m); if (!isGlass[owner[i]]) solidMeshes.push(m); });

  // ---------- Tiefenbild ----------
  const W = Math.max(1, maxX - minX), H = Math.max(1, maxY - minY);
  const px = Math.max(MIN_PIXEL, Math.sqrt((W * H) / MAX_PIXELS));
  const nx = Math.ceil(W / px) + 2, ny = Math.ceil(H / px) + 2;
  const ox = minX - px, oy = minY - px;
  const tol = Math.max(1.5, (c1 - c0) * 1e-4);
  // 0.418 (Basti): nur Außenkontur je Element
  if (spec.outline && e.length) ({ e, own } = outlineOnly(renderer, scene, meshes, owner, isOff, e, own, D, U, clip, px, c0, c1, far));
  // Schnitt: auch von den Schnittkanten nur die äußere Kontur je Element
  if (spec.outline && cut.length) {
    const c6 = new Float32Array((cut.length / 4) * 6);
    for (let i = 0, j = 0; i < cut.length; i += 4, j += 6) { c6[j] = cut[i]; c6[j + 1] = cut[i + 1]; c6[j + 3] = cut[i + 2]; c6[j + 4] = cut[i + 3]; }
    const r = outlineOnly(renderer, scene, meshes, owner, isOff, c6, cutOwner, D, U, clip, px, c0, c1, far);
    cut = new Float32Array((r.e.length / 6) * 4);
    for (let i = 0, j = 0; j < r.e.length; i += 4, j += 6) { cut[i] = r.e[j]; cut[i + 1] = r.e[j + 1]; cut[i + 2] = r.e[j + 3]; cut[i + 3] = r.e[j + 4]; }
    cutOwner = new Uint16Array(r.own);
  }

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
  /** 0.320: 1 = sichtbar, 0 = verdeckt, 2 = nur hinter Gläsernem */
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
    clear: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), planes: renderer.clippingPlanes };
  /** Tiefenbild nur aus `list`; Abtastpunkte mit vis === from, die dahinter liegen, bekommen vis = to */
  const occlude = (list: THREE.Mesh[], from: number, to: number) => {
  list.forEach((m) => m.layers.enable(LAYER));
  try {
    scene.overrideMaterial = mat;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    // Schnitt: alles vor der Ebene weglassen (behalten: D·p − clip ≥ 0)
    if (clip !== undefined) renderer.clippingPlanes = [new THREE.Plane(D.clone(), -clip), ...(far !== undefined ? [new THREE.Plane(D.clone().negate(), far)] : [])];
    renderer.setRenderTarget(rt);
    for (let ty = 0; ty < tilesY; ty++) for (let tx = 0; tx < tilesX; tx++) {
      const t = ty * tilesX + tx;
      if (bucket[t] === bucket[t + 1]) continue;
      let any = false;
      for (let q = bucket[t]; q < bucket[t + 1] && !any; q++) any = vis[byTile[q]] === from;
      if (!any) continue;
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
        if (vis[i] !== from) continue;
        // am wenigsten nahe Fläche in der Nachbarschaft: Kanten am Rand einer vorderen Fläche bleiben sichtbar
        let low = Infinity;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) low = Math.min(low, close(sx[i] + dx, sy[i] + dy));
        if (low > sz[i] + tol) vis[i] = to;
      }
    }
  } finally {
    list.forEach((m) => m.layers.disable(LAYER));
    scene.overrideMaterial = before.override;
    scene.background = before.bg;
    renderer.setRenderTarget(before.target);
    renderer.setClearColor(before.clear, before.alpha);
    renderer.clippingPlanes = before.planes;
  }
  };
  try {
    occlude(depthMeshes, 1, 0);
    // 0.320 gläserne Elemente: was nur von ihnen verdeckt ist, kommt gestrichelt durch
    if (solidMeshes.length < depthMeshes.length) {
      occlude(solidMeshes, 0, 2);
      // umgekehrt gelesen: 0 = hinter Massivem (bleibt verdeckt), 2 = nur hinter Glas
      for (let i = 0; i < total; i++) if (vis[i] !== 1) vis[i] = vis[i] === 2 ? 0 : 2;
    }
  } finally { rt.dispose(); mat.dispose(); }

  // ---------- sichtbare und verdeckte Stücke ----------
  const shown: number[] = [], hidden: number[] = [], thru: number[] = [];
  const shownOwn: number[] = [], hiddenOwn: number[] = [], thruOwn: number[] = [];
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
      const out = v === 1 ? shown : v === 2 ? thru : hidden;
      if (b - a > 1e-6) {
        out.push(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
        (v === 1 ? shownOwn : v === 2 ? thruOwn : hiddenOwn).push(own[i]);
      }
      runStart = j;
    }
  }
  return { segs: new Float32Array(shown), hidden: new Float32Array(hidden), box, anchors,
    segOwner: new Uint16Array(shownOwn), hiddenOwner: new Uint16Array(hiddenOwn), uids: items.map((x) => x.uid), cut, cutOwner,
    ...(thru.length ? { thru: new Float32Array(thru), thruOwner: new Uint16Array(thruOwn) } : {}) };
}

/**
 * 0.220 Hintergründe (DWG/DXF) in die Draufsicht: flache Linien (lokale Lage × Matrix) als zusätzliche
 * sichtbare Kanten mit eigenem Besitzer (uid z. B. „bg:…“). Nur Ansicht von oben, nicht im Schnitt.
 * Ohne Maschinen entsteht eine Ansicht nur aus den Linien.
 */
export function appendFlatLines(view: ProjectedView | null, spec: ViewSpec, lines: { uid: string; pos: ArrayLike<number>; matrix: THREE.Matrix4 }[]): ProjectedView | null {
  if (!lines.length || spec.clip !== undefined || Math.abs(spec.d[2]) < 0.999) return view;
  const D = new THREE.Vector3(...spec.d), U = new THREE.Vector3(...spec.u);
  const R = U.clone().cross(D.clone().negate());
  const out: number[] = [];
  const own: number[] = [];
  const uids = view ? [...view.uids] : [];
  let { minX, minY, maxX, maxY } = view?.box ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const p = new THREE.Vector3();
  for (const l of lines) {
    const oi = uids.length;
    uids.push(l.uid);
    const e = l.matrix.elements;
    for (let i = 0; i < l.pos.length; i += 3) {
      p.set(l.pos[i], l.pos[i + 1], l.pos[i + 2]);
      p.set(e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12], e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13], e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14]);
      const u = p.dot(R), v = p.dot(U);
      out.push(u, v);
      if (u < minX) minX = u; if (u > maxX) maxX = u; if (v < minY) minY = v; if (v > maxY) maxY = v;
    }
    for (let k = 0; k < l.pos.length / 6; k++) own.push(oi);
  }
  if (!out.length) return view;
  const segs = new Float32Array((view?.segs.length ?? 0) + out.length);
  if (view) segs.set(view.segs);
  segs.set(out, view?.segs.length ?? 0);
  const segOwner = new Uint16Array(segs.length / 4);
  if (view) segOwner.set(view.segOwner);
  segOwner.set(own, view?.segOwner.length ?? 0);
  return {
    segs, segOwner, uids, box: { minX, minY, maxX, maxY },
    hidden: view?.hidden ?? new Float32Array(0), hiddenOwner: view?.hiddenOwner ?? new Uint16Array(0),
    anchors: view?.anchors ?? [], cut: view?.cut ?? new Float32Array(0), cutOwner: view?.cutOwner ?? new Uint16Array(0),
    ...(view?.thru ? { thru: view.thru, thruOwner: view.thruOwner } : {}),
  };
}

/** Punktwolken (Stufe 2): fertige 2D-Linien (u1, v1, u2, v2 in mm) je Besitzer an die Ansicht hängen */
export function appendSegs2d(view: ProjectedView | null, lines: { uid: string; segs: ArrayLike<number> }[]): ProjectedView | null {
  const add = lines.filter((l) => l.segs.length >= 4);
  if (!add.length) return view;
  const uids = view ? [...view.uids] : [];
  let { minX, minY, maxX, maxY } = view?.box ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const total = add.reduce((s, l) => s + l.segs.length - (l.segs.length % 4), 0);
  const base = view?.segs.length ?? 0;
  const segs = new Float32Array(base + total);
  if (view) segs.set(view.segs);
  const segOwner = new Uint16Array(segs.length / 4);
  if (view) segOwner.set(view.segOwner);
  let at = base;
  for (const l of add) {
    const oi = uids.length;
    uids.push(l.uid);
    const n = l.segs.length - (l.segs.length % 4);
    for (let i = 0; i < n; i += 2) {
      const u = l.segs[i], v = l.segs[i + 1];
      segs[at + i] = u; segs[at + i + 1] = v;
      if (u < minX) minX = u; if (u > maxX) maxX = u; if (v < minY) minY = v; if (v > maxY) maxY = v;
    }
    segOwner.fill(oi, at / 4, (at + n) / 4);
    at += n;
  }
  return {
    segs, segOwner, uids, box: { minX, minY, maxX, maxY },
    hidden: view?.hidden ?? new Float32Array(0), hiddenOwner: view?.hiddenOwner ?? new Uint16Array(0),
    anchors: view?.anchors ?? [], cut: view?.cut ?? new Float32Array(0), cutOwner: view?.cutOwner ?? new Uint16Array(0),
    ...(view?.thru ? { thru: view.thru, thruOwner: view.thruOwner } : {}),
  };
}

/** 0.286: zusätzliche Kurzzeichen-Punkte (z. B. Zaun-Türen SHy1 …) als Anker in die Ansicht (Schnitt: nur hinter der Ebene) */
export function addPointAnchors(view: ProjectedView | null, spec: ViewSpec, pts: { uid: string; p: THREE.Vector3 }[]): ProjectedView | null {
  if (!view || !pts.length) return view;
  const D = new THREE.Vector3(...spec.d), U = new THREE.Vector3(...spec.u);
  const R = U.clone().cross(D.clone().negate());
  const add = pts.filter((x) => spec.clip === undefined || x.p.dot(D) >= spec.clip).map((x) => ({ uid: x.uid, u: x.p.dot(R), v: x.p.dot(U) }));
  return add.length ? { ...view, anchors: [...view.anchors, ...add] } : view;
}
