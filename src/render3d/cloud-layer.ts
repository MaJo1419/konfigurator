import * as THREE from 'three';
import { cloudScale, decodeCloud, type CloudData, type PointCloud } from '@/domain/cloud';

/**
 * Punktwolken im 3D: je Wolke ein THREE.Points (lokale mm, Lage über die Matrix). Nicht anklickbar –
 * stört beim Bauen nicht. Schnitt-Box über Schnittebenen (nur Punkte innerhalb), gläsern = durchscheinend.
 */
export interface CloudLayer {
  group: THREE.Group;
  /** Liste abgleichen; `load` liefert die gespeicherten Punkte */
  sync(list: PointCloud[], load: (fileId: string) => Promise<Uint8Array>): void;
  /** Bereich einer Wolke in der Welt (mm), leer = noch nicht geladen */
  box(id: string): THREE.Box3;
  /** geladen? */
  loaded(id: string): boolean;
  /**
   * Punkt unter dem Sichtstrahl (höchstens `tol` mm daneben, der vorderste); nur sichtbare Wolken,
   * nur innerhalb der Schnitt-Box. `only` = nur diese Wolke (auch wenn ausgeblendet).
   */
  pick(ray: THREE.Ray, tol: number, only?: string): { id: string; world: THREE.Vector3; local: [number, number, number] } | null;
  dispose(): void;
}

export function cloudMatrix(c: PointCloud): THREE.Matrix4 {
  const s = cloudScale(c), r = (c.rot * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  return new THREE.Matrix4().set(
    co * s, -si * s, 0, c.x,
    si * s, co * s, 0, c.y,
    0, 0, s, c.z,
    0, 0, 0, 1,
  );
}

/** Farbverlauf nach Höhe: blau → türkis → grün → gelb → rot */
const RAMP: [number, number, number][] = [[37, 99, 235], [6, 182, 212], [34, 197, 94], [234, 179, 8], [239, 68, 68]];
function heightColors(d: CloudData, lo: number, hi: number): Uint8Array {
  const out = new Uint8Array(d.count * 3);
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.count; i++) {
    const t = Math.max(0, Math.min(1, (d.pos[i * 3 + 2] - lo) / span)) * (RAMP.length - 1);
    const k = Math.min(RAMP.length - 2, Math.floor(t)), f = t - k;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = RAMP[k][c] + (RAMP[k + 1][c] - RAMP[k][c]) * f;
  }
  return out;
}

interface Obj {
  fileId: string;
  pts: THREE.Points | null;
  data: CloudData | null;
  rgb: THREE.BufferAttribute | null;
  height: THREE.BufferAttribute | null;
  loading: boolean;
}

export function createCloudLayer(onLoaded?: (id: string) => void): CloudLayer {
  const group = new THREE.Group();
  group.name = 'clouds';
  const objs = new Map<string, Obj>();
  let current: PointCloud[] = [];

  function build(d: CloudData): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const m = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true });
    const p = new THREE.Points(g, m);
    p.raycast = () => {};
    p.matrixAutoUpdate = false;
    p.frustumCulled = true;
    return p;
  }

  function place(o: Obj, c: PointCloud) {
    const p = o.pts, d = o.data;
    if (!p || !d) return;
    p.matrix.copy(cloudMatrix(c));
    p.matrixWorldNeedsUpdate = true;
    p.visible = c.visible;
    p.userData.uid = `cloud:${c.id}`;
    const m = p.material as THREE.PointsMaterial;
    m.size = Math.max(1, Math.min(8, c.size || 2));
    // Farben
    const mode = c.colorMode === 'rgb' && !c.hasColor ? 'height' : c.colorMode;
    const g = p.geometry;
    if (mode === 'mono') {
      if (m.vertexColors) { m.vertexColors = false; m.needsUpdate = true; }
      m.color.set(c.color);
    } else {
      m.color.set(0xffffff);
      if (!m.vertexColors) { m.vertexColors = true; m.needsUpdate = true; }
      let attr: THREE.BufferAttribute;
      if (mode === 'rgb' && d.rgb) attr = o.rgb ??= new THREE.BufferAttribute(d.rgb, 3, true);
      else attr = o.height ??= new THREE.BufferAttribute(heightColors(d, c.floor ?? d.min[2], (c.floor ?? d.min[2]) + Math.min(10000, d.max[2] - (c.floor ?? d.min[2]))), 3, true);
      if (g.getAttribute('color') !== attr) g.setAttribute('color', attr);
    }
    // gläsern
    const glass = !!c.glass;
    if (m.transparent !== glass) { m.transparent = glass; m.depthWrite = !glass; m.needsUpdate = true; }
    m.opacity = glass ? 0.3 : 1;
    p.renderOrder = glass ? 2 : 0;
    // Schnitt-Box
    const planes = c.clip?.on ? clipPlanes(c.clip.min, c.clip.max) : null;
    const had = !!m.clippingPlanes?.length;
    m.clippingPlanes = planes;
    if (had !== !!planes) m.needsUpdate = true;
  }

  function drop(id: string) {
    const o = objs.get(id);
    if (o?.pts) { group.remove(o.pts); o.pts.geometry.dispose(); (o.pts.material as THREE.Material).dispose(); }
    objs.delete(id);
  }

  const inClip = (c: PointCloud, w: THREE.Vector3) => !c.clip?.on || (
    w.x >= c.clip.min[0] && w.x <= c.clip.max[0] && w.y >= c.clip.min[1] && w.y <= c.clip.max[1] && w.z >= c.clip.min[2] && w.z <= c.clip.max[2]);

  return {
    group,
    sync(list, load) {
      current = list;
      const ids = new Set(list.map((c) => c.id));
      for (const [id, o] of [...objs]) if (!ids.has(id) || list.find((c) => c.id === id)!.fileId !== o.fileId) drop(id);
      for (const c of list) {
        let o = objs.get(c.id);
        if (!o) {
          o = { fileId: c.fileId, pts: null, data: null, rgb: null, height: null, loading: true };
          objs.set(c.id, o);
          const mine = o;
          group.userData.pending = (group.userData.pending ?? 0) + 1;
          const done = () => { group.userData.pending = Math.max(0, (group.userData.pending ?? 1) - 1); };
          void load(c.fileId).finally(done).then((bytes) => {
            if (objs.get(c.id) !== mine) return;
            mine.data = decodeCloud(bytes);
            mine.pts = build(mine.data);
            mine.loading = false;
            group.add(mine.pts);
            place(mine, current.find((x) => x.id === c.id) ?? c);
            onLoaded?.(c.id);
          }).catch(() => { mine.loading = false; });
        }
        place(o, c);
      }
    },
    box(id) {
      const o = objs.get(id), c = current.find((x) => x.id === id);
      if (!o?.pts || !c) return new THREE.Box3();
      return o.pts.geometry.boundingBox!.clone().applyMatrix4(cloudMatrix(c));
    },
    loaded(id) { return !!objs.get(id)?.pts; },
    pick(ray, tol, only) {
      let best: { id: string; world: THREE.Vector3; local: [number, number, number]; t: number } | null = null;
      const w = new THREE.Vector3();
      for (const c of current) {
        if (only ? c.id !== only : !c.visible) continue;
        const o = objs.get(c.id);
        if (!o?.pts || !o.data) continue;
        const m = cloudMatrix(c), inv = m.clone().invert();
        const s = cloudScale(c);
        // Strahl ins lokale System (Maßstab gleichmäßig → Abstände / s)
        const lo = ray.origin.clone().applyMatrix4(inv);
        const ld = ray.direction.clone().transformDirection(inv);
        const tl = tol / s, tl2 = tl * tl;
        const p = o.data.pos, n = o.data.count;
        const ox = lo.x, oy = lo.y, oz = lo.z, dx = ld.x, dy = ld.y, dz = ld.z;
        // grob: nur Punkte innerhalb der Kugel um den Strahl … einfach alle prüfen (schnell genug, ~10 ms je Mio.)
        let bi = -1, bt = Infinity;
        const cands: number[] = [];
        for (let i = 0; i < n; i++) {
          const vx = p[i * 3] - ox, vy = p[i * 3 + 1] - oy, vz = p[i * 3 + 2] - oz;
          const t = vx * dx + vy * dy + vz * dz;
          if (t < 0) continue;
          const d2 = vx * vx + vy * vy + vz * vz - t * t;
          if (d2 > tl2) continue;
          if (c.clip?.on) { cands.push(i); continue; }
          if (t < bt) { bt = t; bi = i; }
        }
        if (c.clip?.on) {
          for (const i of cands) {
            w.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).applyMatrix4(m);
            if (!inClip(c, w)) continue;
            const t = (p[i * 3] - ox) * dx + (p[i * 3 + 1] - oy) * dy + (p[i * 3 + 2] - oz) * dz;
            if (t < bt) { bt = t; bi = i; }
          }
        }
        if (bi < 0) continue;
        const local: [number, number, number] = [p[bi * 3], p[bi * 3 + 1], p[bi * 3 + 2]];
        const world = new THREE.Vector3(...local).applyMatrix4(m);
        const tw = world.clone().sub(ray.origin).dot(ray.direction);
        if (!best || tw < best.t) best = { id: c.id, world, local, t: tw };
      }
      return best ? { id: best.id, world: best.world, local: best.local } : null;
    },
    dispose() { for (const id of [...objs.keys()]) drop(id); },
  };
}

/** sechs Ebenen der Schnitt-Box (Welt); three.js schneidet weg, was auf der negativen Seite liegt */
function clipPlanes(min: [number, number, number], max: [number, number, number]): THREE.Plane[] {
  return [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -min[0]),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), max[0]),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -min[1]),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), max[1]),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -min[2]),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), max[2]),
  ];
}
