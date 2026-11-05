import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';

/**
 * Fangen (Einrasten) beim Messen.
 * Vorbereitet werden die echten Körperkanten (Knick zwischen Flächen > KANTEN_WINKEL) – nicht die
 * Dreieckskanten mitten auf ebenen Flächen. Gesucht wird auf dem Bildschirm in der Nähe des Zeigers:
 * Ecke (Kanten-Endpunkt) vor Kantenmitte vor Kante vor Fläche. Verdeckte Punkte werden übersprungen.
 */
export type SnapKind = 'Ecke' | 'Kantenmitte' | 'Kante' | 'Fläche';
export interface SnapResult { point: THREE.Vector3; kind: SnapKind }

const KANTEN_WINKEL = 25; // Grad
const PX = { Ecke: 14, Kantenmitte: 12, Kante: 9 } as const;
const PRIO: Record<SnapKind, number> = { Ecke: 0, Kantenmitte: 1, Kante: 2, Fläche: 3 };

export interface Snapper {
  query(clientX: number, clientY: number): SnapResult | null;
  dispose(): void;
}

/**
 * @param content  Modell (liegt in `holder`, dessen Matrix den Nullpunkt trägt)
 */
export function createSnapper(content: THREE.Object3D, holder: THREE.Object3D, camera: () => THREE.Camera, dom: HTMLCanvasElement): Snapper {
  holder.updateMatrixWorld(true);
  const holderInv = holder.matrixWorld.clone().invert();
  const meshes: THREE.Mesh[] = [];
  const segParts: Float32Array[] = [];
  const v = new THREE.Vector3();
  content.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    meshes.push(m);
    // schnelles Treffen auch bei sehr vielen Dreiecken
    const g = m.geometry as THREE.BufferGeometry & { boundsTree?: unknown; computeBoundsTree?: typeof computeBoundsTree };
    if (!g.boundsTree) { g.computeBoundsTree = computeBoundsTree; g.computeBoundsTree(); }
    m.raycast = acceleratedRaycast;
    // Körperkanten in Modell-Koordinaten (ohne Nullpunkt)
    const edges = new THREE.EdgesGeometry(m.geometry, KANTEN_WINKEL);
    const pos = edges.attributes.position;
    const rel = holderInv.clone().multiply(m.matrixWorld);
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(rel);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    segParts.push(out);
    edges.dispose();
  });
  const segs = new Float32Array(segParts.reduce((n, a) => n + a.length, 0));
  segParts.reduce((o, a) => { segs.set(a, o); return o + a.length; }, 0);
  const nPts = segs.length / 3;
  const sx = new Float32Array(nPts);
  const sy = new Float32Array(nPts);

  const ray = new THREE.Raycaster();
  const M = new THREE.Matrix4();
  const ndc = new THREE.Vector2();

  /** erster Treffer auf dem Modell unter einem Bildschirmpunkt */
  function hitAt(px: number, py: number, rect: DOMRect) {
    ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera());
    ray.firstHitOnly = true;
    let best: THREE.Intersection | null = null;
    for (const m of meshes) {
      const h = ray.intersectObject(m, false)[0];
      if (h && (!best || h.distance < best.distance)) best = h;
    }
    return best;
  }

  function query(clientX: number, clientY: number): SnapResult | null {
    const rect = dom.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const cam = camera();
    cam.updateMatrixWorld();
    M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(holder.matrixWorld);
    const e = M.elements;
    const w2 = rect.width / 2, h2 = rect.height / 2;
    // alle Kantenpunkte auf den Bildschirm rechnen (Parallelprojektion: w = 1)
    for (let i = 0; i < nPts; i++) {
      const x = segs[i * 3], y = segs[i * 3 + 1], z = segs[i * 3 + 2];
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      sx[i] = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) * w2;
      sy[i] = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * h2;
    }
    const cands: { kind: SnapKind; d: number; i: number; t: number }[] = [];
    for (let s = 0; s < nPts; s += 2) {
      const ax = sx[s], ay = sy[s], bx = sx[s + 1], by = sy[s + 1];
      // schneller Ausschluss: Kante weit weg
      if (Math.min(ax, bx) - PX.Ecke > cx || Math.max(ax, bx) + PX.Ecke < cx || Math.min(ay, by) - PX.Ecke > cy || Math.max(ay, by) + PX.Ecke < cy) continue;
      const da = Math.hypot(ax - cx, ay - cy);
      const db = Math.hypot(bx - cx, by - cy);
      if (da < PX.Ecke) cands.push({ kind: 'Ecke', d: da, i: s, t: 0 });
      if (db < PX.Ecke) cands.push({ kind: 'Ecke', d: db, i: s, t: 1 });
      const dm = Math.hypot((ax + bx) / 2 - cx, (ay + by) / 2 - cy);
      if (dm < PX.Kantenmitte) cands.push({ kind: 'Kantenmitte', d: dm, i: s, t: 0.5 });
      const lx = bx - ax, ly = by - ay;
      const l2 = lx * lx + ly * ly;
      if (l2 > 1e-6) {
        const t = Math.max(0, Math.min(1, ((cx - ax) * lx + (cy - ay) * ly) / l2));
        const dk = Math.hypot(ax + lx * t - cx, ay + ly * t - cy);
        if (dk < PX.Kante) cands.push({ kind: 'Kante', d: dk, i: s, t });
      }
    }
    cands.sort((a, b) => PRIO[a.kind] - PRIO[b.kind] || a.d - b.d);
    const tol = Math.max(1e-3, worldPerPx(cam, rect) * 3);
    for (const c of cands.slice(0, 24)) {
      const p = new THREE.Vector3(
        segs[c.i * 3] + (segs[c.i * 3 + 3] - segs[c.i * 3]) * c.t,
        segs[c.i * 3 + 1] + (segs[c.i * 3 + 4] - segs[c.i * 3 + 1]) * c.t,
        segs[c.i * 3 + 2] + (segs[c.i * 3 + 5] - segs[c.i * 3 + 2]) * c.t,
      ).applyMatrix4(holder.matrixWorld);
      // verdeckt? Dann trifft der Strahl zu diesem Punkt vorher etwas anderes
      const s = p.clone().project(cam);
      const h = hitAt((s.x + 1) * w2, (1 - s.y) * h2, rect);
      const camDist = p.clone().sub(ray.ray.origin).dot(ray.ray.direction);
      if (h && h.distance < camDist - tol) continue;
      return { point: p, kind: c.kind };
    }
    const h = hitAt(cx, cy, rect);
    return h ? { point: h.point.clone(), kind: 'Fläche' } : null;
  }

  return {
    query,
    dispose() {
      for (const m of meshes) {
        const g = m.geometry as THREE.BufferGeometry & { disposeBoundsTree?: () => void; boundsTree?: unknown };
        g.boundsTree = undefined;
      }
    },
  };
}

/** Größe eines Bildschirmpunkts in mm (Parallelprojektion) */
export function worldPerPx(cam: THREE.Camera, rect: DOMRect): number {
  const c = cam as THREE.OrthographicCamera;
  return c.isOrthographicCamera ? (c.top - c.bottom) / c.zoom / rect.height : 1;
}
