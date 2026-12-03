import * as THREE from 'three';
import { CLASH_MIN_POINTS, CLOUD_CUT_Z, cloudClashes, cloudScale, decodeCloud, sliceLines, type ClashBox, type CloudData, type PointCloud } from '@/domain/cloud';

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
  /**
   * Stufe 2 – Zeichnung: Schnitt durch die Wolken mit Haken „In die Zeichnung“ als 2D-Linien (u/v wie die Ansicht).
   * Grundriss: waagrecht in Schnitthöhe; Schnitt-Ansicht: in ihrer Ebene; andere Ansichten: nichts.
   */
  cut(spec: { d: [number, number, number]; u: [number, number, number]; clip?: number }): { uid: string; segs: number[] }[];
  /** Wolken, die noch geladen werden */
  pending(): number;
  /**
   * Stufe 2 – Kollision: Scanpunkte in den Maschinen-Quadern (nur sichtbare Wolken mit Warnung an); Treffer werden rot
   * gezeigt (auch durch die Maschine hindurch). Ergebnis je Maschine: Anzahl Punkte und welche Wolken.
   */
  clash(boxes: (ClashBox & { uid: string })[]): Map<string, { count: number; clouds: string[] }>;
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

  // rote Treffer der Kollisionsprüfung (Welt-Koordinaten, immer sichtbar)
  const clashGroup = new THREE.Group();
  clashGroup.name = 'cloud-clash';
  group.add(clashGroup);
  function clearClash() {
    for (const ch of [...clashGroup.children]) {
      clashGroup.remove(ch);
      const m = ch as THREE.Points;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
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
    cut(spec) {
      const D = new THREE.Vector3(...spec.d).normalize(), U = new THREE.Vector3(...spec.u);
      const R = U.clone().cross(D.clone().negate());
      const top = spec.clip === undefined && Math.abs(D.z) >= 0.999;
      if (!top && spec.clip === undefined) return [];
      const out: { uid: string; segs: number[] }[] = [];
      for (const c of current) {
        const o = objs.get(c.id);
        if (!c.toDrawing || !o?.data) continue;
        const s = cloudScale(c), r = (c.rot * Math.PI) / 180, co = Math.cos(r) * s, si = Math.sin(r) * s;
        const sp = Math.max(1, c.spacing) * s;
        const band = Math.max(30, sp * 1.5), cell = Math.max(50, sp * 2.5);
        // Ebene p·D = k
        const k = top ? (c.cutZ ?? CLOUD_CUT_Z) * D.z : spec.clip!;
        const cl = c.clip?.on ? c.clip : null;
        const p = o.data.pos, n = o.data.count;
        const uv: number[] = [];
        for (let i = 0; i < n; i++) {
          const lx = p[i * 3], ly = p[i * 3 + 1];
          const x = co * lx - si * ly + c.x, y = si * lx + co * ly + c.y, z = s * p[i * 3 + 2] + c.z;
          const dd = x * D.x + y * D.y + z * D.z - k;
          if (dd < -band || dd > band) continue;
          if (cl && (x < cl.min[0] || x > cl.max[0] || y < cl.min[1] || y > cl.max[1] || z < cl.min[2] || z > cl.max[2])) continue;
          uv.push(x * R.x + y * R.y + z * R.z, x * U.x + y * U.y + z * U.z);
        }
        const segs = sliceLines(uv, uv.length / 2, cell);
        if (segs.length) out.push({ uid: `cloud:${c.id}`, segs });
      }
      return out;
    },
    pending() { return group.userData.pending ?? 0; },
    clash(boxes) {
      clearClash();
      const res = new Map<string, { count: number; clouds: string[] }>();
      const pts: number[] = [];
      for (const c of current) {
        const o = objs.get(c.id);
        if (c.collide === false || !c.visible || !o?.data) continue;
        const { counts, hits } = cloudClashes(c, o.data.pos, o.data.count, boxes, Math.max(0, 300_000 - pts.length / 3));
        counts.forEach((k, i) => {
          if (k < CLASH_MIN_POINTS) return;
          const e = res.get(boxes[i].uid) ?? { count: 0, clouds: [] };
          e.count += k; e.clouds.push(c.id);
          res.set(boxes[i].uid, e);
        });
        for (let i = 0; i < hits.length; i += 4) if (counts[hits[i + 3]] >= CLASH_MIN_POINTS) pts.push(hits[i], hits[i + 1], hits[i + 2]);
      }
      if (res.size) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
        const m = new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, color: 0xef4444, depthTest: false, transparent: true, opacity: 0.95 });
        const red = new THREE.Points(g, m);
        red.raycast = () => {};
        red.renderOrder = 30;
        clashGroup.add(red);
        for (const b of boxes) {
          if (!res.has(b.uid)) continue;
          const h = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)), new THREE.Color(0xef4444));
          const hm = h.material as THREE.LineBasicMaterial;
          hm.depthTest = false; hm.transparent = true; hm.opacity = 0.9;
          h.renderOrder = 30;
          h.raycast = () => {};
          clashGroup.add(h);
        }
      }
      return res;
    },
    dispose() { clearClash(); for (const id of [...objs.keys()]) drop(id); },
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
