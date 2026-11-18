import * as THREE from 'three';
import { backdropMatrix, type Backdrop, type BackdropGroup } from '@/domain/backdrop';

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

/** 0.225 Kennung eines Teils für die Zeichnung: mit eigener Farbe eigener Besitzer, sonst der des Hintergrunds */
export const groupUid = (b: Backdrop, g: BackdropGroup | undefined) => (g?.color ? `bg:${b.id}:${g.key}` : `bg:${b.id}`);

export function createBackdropLayer(onLoaded?: () => void): BackdropLayer {
  const group = new THREE.Group();
  group.name = 'backdrops';
  /** je Hintergrund: Linien je Teil (0.225; ohne Teile genau eine) */
  const objs = new Map<string, { fileId: string; lines: THREE.LineSegments[]; data: Float32Array | null; loading: boolean }>();

  function build(data: Float32Array, from: number, segs: number): THREE.LineSegments {
    const pos = new Float32Array(segs * 2 * 3);
    for (let i = from * 4, j = 0; j < pos.length; i += 2, j += 3) { pos[j] = data[i]; pos[j + 1] = data[i + 1]; }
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
  /** Linien in Teile schneiden (Teile passen nicht zur Datei → alles ein Teil) */
  function buildAll(data: Float32Array, b: Backdrop): THREE.LineSegments[] {
    const total = data.length / 4;
    const gs = b.groups?.length && b.groups.reduce((s, g) => s + g.segs, 0) === total ? b.groups : null;
    if (!gs) return [build(data, 0, total)];
    let at = 0;
    return gs.map((g) => { const l = build(data, at, g.segs); l.userData.key = g.key; at += g.segs; return l; });
  }
  function place(lines: THREE.LineSegments[], b: Backdrop) {
    const m = matrixOf(b);
    for (const l of lines) {
      const g = b.groups?.find((x) => x.key === l.userData.key);
      const color = g?.color ?? b.color;
      l.matrix.copy(m);
      l.matrixWorldNeedsUpdate = true;
      (l.material as THREE.LineBasicMaterial).color.set(color);
      l.visible = b.visible && !g?.hidden;
      // 0.220: für die Zeichnung (Draufsicht)
      l.userData.uid = groupUid(b, g);
      l.userData.toDrawing = !!b.toDrawing && !g?.hidden;
      l.userData.color = color;
    }
  }
  function drop(id: string) {
    const o = objs.get(id);
    for (const l of o?.lines ?? []) { group.remove(l); l.geometry.dispose(); (l.material as THREE.Material).dispose(); }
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
          o = { fileId: b.fileId, lines: [], data: null, loading: true };
          objs.set(b.id, o);
          const mine = o;
          // 0.220: Zeichnung wartet, bis alle Linien geladen sind
          group.userData.pending = (group.userData.pending ?? 0) + 1;
          const done = () => { group.userData.pending = Math.max(0, (group.userData.pending ?? 1) - 1); };
          void load(b.fileId).finally(done).then((data) => {
            if (objs.get(b.id) !== mine) return;
            const now = current.find((x) => x.id === b.id) ?? b;
            mine.data = data;
            mine.lines = buildAll(data, now);
            mine.loading = false;
            for (const l of mine.lines) group.add(l);
            place(mine.lines, now);
            onLoaded?.();
          }).catch(() => { mine.loading = false; });
        }
        if (o.lines.length) place(o.lines, b);
      }
    },
    box(id) {
      const o = objs.get(id);
      const b = current.find((x) => x.id === id);
      const box = new THREE.Box3();
      if (!o?.lines.length || !b) return box;
      const m = matrixOf(b);
      for (const l of o.lines) box.union(l.geometry.boundingBox!.clone().applyMatrix4(m));
      return box;
    },
    data(id) { return objs.get(id)?.data ?? null; },
    dispose() { for (const id of [...objs.keys()]) drop(id); },
  };
}
