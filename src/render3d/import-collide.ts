import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/**
 * 0.388 (Basti): Kollisionsprüfung Anlage ↔ 3D-Importe (IFC/STEP).
 * Grob über die Welt-Hüllquader, fein über die Dreiecke (three-mesh-bvh). Nur Berühren
 * (Überlappung dünner als TOUCH_MM, z. B. Maschine steht auf der Bodenplatte) zählt nicht.
 */
export interface Collision {
  /** Maschine (uid) */
  uid: string;
  impId: string;
  part: number;
  /** Überlappung (Welt, mm) */
  box: THREE.Box3;
}

const TOUCH_MM = 3;
const MAX_HITS = 500;
const bvhs = new WeakMap<THREE.BufferGeometry, MeshBVH>();
const bvhOf = (g: THREE.BufferGeometry) => { let b = bvhs.get(g); if (!b) { b = new MeshBVH(g, { indirect: true }); bvhs.set(g, b); } return b; };

const visibleUp = (o: THREE.Object3D, root: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (!p.visible) return false; return true; };

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && m.geometry?.attributes.position && !m.userData.glow && visibleUp(m, root)) out.push(m);
  });
  return out;
}

export function findCollisions(machines: { uid: string; obj: THREE.Object3D }[], imports: { id: string; obj: THREE.Object3D }[]): Collision[] {
  // Teile der Importe: je Teil seine Netze und der Welt-Hüllquader
  const parts: { impId: string; part: number; meshes: THREE.Mesh[]; box: THREE.Box3 }[] = [];
  for (const imp of imports) {
    if (!visibleUp(imp.obj, imp.obj)) continue;
    imp.obj.updateMatrixWorld(true);
    imp.obj.traverse((o) => {
      if (typeof o.userData.part !== 'number' || !visibleUp(o, imp.obj)) return;
      const meshes = meshesOf(o);
      if (!meshes.length) return;
      const box = new THREE.Box3();
      for (const m of meshes) box.union(new THREE.Box3().setFromObject(m));
      parts.push({ impId: imp.id, part: o.userData.part as number, meshes, box });
    });
  }
  const hits = new Map<string, Collision>();
  const mat = new THREE.Matrix4();
  for (const mc of machines) {
    const mMeshes = meshesOf(mc.obj).map((m) => ({ m, box: new THREE.Box3().setFromObject(m) }));
    for (const p of parts) {
      for (const { m, box } of mMeshes) {
        if (!box.intersectsBox(p.box)) continue;
        const ov = box.clone().intersect(p.box);
        const sz = ov.getSize(new THREE.Vector3());
        if (Math.min(sz.x, sz.y, sz.z) < TOUCH_MM) continue;
        const key = `${mc.uid}|${p.impId}|${p.part}`;
        if (hits.has(key)) { hits.get(key)!.box.union(ov); continue; }
        // fein: Dreiecke des Teils gegen die Maschine (BVH der Maschine, Teil in deren Koordinaten)
        let hit = false;
        const bvh = bvhOf(m.geometry);
        for (const pm of p.meshes) {
          mat.copy(m.matrixWorld).invert().multiply(pm.matrixWorld);
          if (bvh.intersectsGeometry(pm.geometry, mat)) { hit = true; break; }
        }
        if (!hit) continue;
        hits.set(key, { uid: mc.uid, impId: p.impId, part: p.part, box: ov });
        if (hits.size >= MAX_HITS) return [...hits.values()];
      }
    }
  }
  return [...hits.values()];
}

/** Rote Kästen um die Überlappungen (für das 3D) */
export function collisionMarks(list: Collision[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'kollisionen';
  const lineMat = new THREE.LineBasicMaterial({ color: 0xe11d48, depthTest: false, transparent: true });
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xe11d48, transparent: true, opacity: 0.28, depthWrite: false });
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const EDGES = new THREE.EdgesGeometry(BOX);
  for (const c of list) {
    const size = c.box.getSize(new THREE.Vector3()).max(new THREE.Vector3(120, 120, 120));
    const at = c.box.getCenter(new THREE.Vector3());
    const fill = new THREE.Mesh(BOX, fillMat);
    fill.scale.copy(size).multiplyScalar(1.05);
    fill.position.copy(at);
    fill.raycast = () => {};
    const line = new THREE.LineSegments(EDGES, lineMat);
    line.scale.copy(fill.scale);
    line.position.copy(at);
    line.renderOrder = 10;
    line.raycast = () => {};
    g.add(fill, line);
  }
  return g;
}
