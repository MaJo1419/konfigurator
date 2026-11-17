import * as THREE from 'three';
import { backdropMatrix, type Backdrop } from '@/domain/backdrop';

/**
 * 0.219 Hintergründe im 3D/Grundriss: je DWG/DXF eine flache Linien-Ebene (eine Farbe), knapp über dem Boden.
 * Nicht anklickbar – stört beim Bauen nicht. Maschinen verdecken die Linien (Tiefentest an).
 */
export interface BackdropLayer {
  group: THREE.Group;
  /** Liste abgleichen; `load` liefert die Linien (aus dem Speicher/Cache) */
  sync(list: Backdrop[], load: (fileId: string) => Promise<Float32Array>): void;
  /** Bereich eines Hintergrunds in der Anlage (mm), leer = noch nicht geladen */
  box(id: string): THREE.Box3;
  /** Linien eines geladenen Hintergrunds (relativ zu base, Zeichnungseinheiten) */
  data(id: string): Float32Array | null;
  dispose(): void;
}

/** Linien liegen 2 mm über dem Boden-Raster (Raster bei z = 0 / 0,5) */
const LIFT = 2;

export function matrixOf(b: Backdrop): THREE.Matrix4 {
  const [a, bb, c, d, e, f] = backdropMatrix(b);
  return new THREE.Matrix4().set(
    a, c, 0, e,
    bb, d, 0, f,
    0, 0, 1, (b.z ?? 0) + LIFT,
    0, 0, 0, 1,
  );
}

export function createBackdropLayer(onLoaded?: () => void): BackdropLayer {
  const group = new THREE.Group();
  group.name = 'backdrops';
  const objs = new Map<string, { fileId: string; line: THREE.LineSegments | null; data: Float32Array | null; loading: boolean }>();

  function build(data: Float32Array): THREE.LineSegments {
    const pos = new Float32Array((data.length / 2) * 3);
    for (let i = 0, j = 0; i < data.length; i += 2, j += 3) { pos[j] = data[i]; pos[j + 1] = data[i + 1]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.9 }));
    l.raycast = () => {};
    l.matrixAutoUpdate = false;
    l.renderOrder = 1;
    return l;
  }
  function place(l: THREE.LineSegments, b: Backdrop) {
    l.matrix.copy(matrixOf(b));
    l.matrixWorldNeedsUpdate = true;
    (l.material as THREE.LineBasicMaterial).color.set(b.color);
    l.visible = b.visible;
    // 0.220: für die Zeichnung (Draufsicht)
    l.userData.uid = `bg:${b.id}`;
    l.userData.toDrawing = !!b.toDrawing;
    l.userData.color = b.color;
  }
  function drop(id: string) {
    const o = objs.get(id);
    if (o?.line) { group.remove(o.line); o.line.geometry.dispose(); (o.line.material as THREE.Material).dispose(); }
    objs.delete(id);
  }

  let current: Backdrop[] = [];
  return {
    group,
    sync(list, load) {
      current = list;
      const ids = new Set(list.map((b) => b.id));
      for (const [id, o] of [...objs]) if (!ids.has(id) || list.find((b) => b.id === id)!.fileId !== o.fileId) drop(id);
      for (const b of list) {
        let o = objs.get(b.id);
        if (!o) {
          o = { fileId: b.fileId, line: null, data: null, loading: true };
          objs.set(b.id, o);
          const mine = o;
          // 0.220: Zeichnung wartet, bis alle Linien geladen sind
          group.userData.pending = (group.userData.pending ?? 0) + 1;
          const done = () => { group.userData.pending = Math.max(0, (group.userData.pending ?? 1) - 1); };
          void load(b.fileId).finally(done).then((data) => {
            if (objs.get(b.id) !== mine) return;
            mine.data = data;
            mine.line = build(data);
            mine.loading = false;
            group.add(mine.line);
            const now = current.find((x) => x.id === b.id);
            if (now) place(mine.line, now);
            onLoaded?.();
          }).catch(() => { mine.loading = false; });
        }
        if (o.line) place(o.line, b);
      }
    },
    box(id) {
      const o = objs.get(id);
      const b = current.find((x) => x.id === id);
      if (!o?.line || !b) return new THREE.Box3();
      return o.line.geometry.boundingBox!.clone().applyMatrix4(matrixOf(b));
    },
    data(id) { return objs.get(id)?.data ?? null; },
    dispose() { for (const id of [...objs.keys()]) drop(id); },
  };
}
