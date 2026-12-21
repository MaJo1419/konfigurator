/**
 * 0.484 (Basti): Teleport-Ziel in VR auf jeder begehbaren Fläche – nicht nur Boden Z = 0.
 * Sägeboden, Laufstege, Treppen, Fundament, Maschinen-Oberseiten: alles, dessen Fläche nach oben zeigt.
 * Zeigt man von unten an eine Decke/Bühne (z. B. aus dem Keller an die Unterseite des Sägebodens),
 * geht es auf die Oberseite darüber („hoch“).
 */
import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';

/** Fläche gilt als begehbar, wenn ihre Normale so steil nach oben zeigt (cos ≈ 50°) */
const UP = 0.64;
/** so weit über der Unterseite wird die Oberseite gesucht (dickste Bühne/Decke) */
const SLAB = 3000;

export interface VrTarget {
  at: THREE.Vector3;
  /** true = durch eine Decke nach oben */
  up: boolean;
}

/** Netze für schnelles Zielen vorbereiten (BVH, einmal beim Start) */
export function prepareTargets(meshes: THREE.Mesh[]): void {
  for (const m of meshes) {
    const g = m.geometry as THREE.BufferGeometry & { boundsTree?: unknown; computeBoundsTree?: typeof computeBoundsTree };
    if (!g.boundsTree) { g.computeBoundsTree = computeBoundsTree; g.computeBoundsTree(); }
    m.raycast = acceleratedRaycast;
  }
}

const rc = new THREE.Raycaster();
(rc as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
const down = new THREE.Vector3(0, 0, -1);

export function firstHit(objs: THREE.Object3D[], origin: THREE.Vector3, dir: THREE.Vector3, far: number): THREE.Intersection | null {
  rc.set(origin, dir);
  rc.far = far;
  let best: THREE.Intersection | null = null;
  for (const o of objs) {
    // 0.502: ausgeblendete Teile (Positionsmanager) nicht treffen – außer dem Boden (Mixed Reality: unsichtbar)
    if (!o.visible && !o.userData.vrAlwaysHit) continue;
    const h = rc.intersectObject(o, false)[0];
    if (h && (!best || h.distance < best.distance)) best = h;
  }
  return best;
}

/** Normale der getroffenen Fläche in Weltkoordinaten */
function worldNormal(h: THREE.Intersection): THREE.Vector3 | null {
  if (!h.face) return null;
  return h.face.normal.clone().transformDirection(h.object.matrixWorld);
}

/**
 * Ziel für den Strahl aus `origin` in Richtung `dir` (mm, Z oben). `head` = Kopf, `maxDist` = weiteste Sprungweite
 * waagrecht. null = kein gültiges Ziel (Wand, zu weit, ins Leere).
 */
export function findTarget(objs: THREE.Object3D[], origin: THREE.Vector3, dir: THREE.Vector3, head: THREE.Vector3, maxDist: number): VrTarget | null {
  const h = firstHit(objs, origin, dir, maxDist * 2);
  if (!h) return null;
  const n = worldNormal(h);
  if (!n) return null;
  let at: THREE.Vector3 | null = null;
  let up = false;
  if (n.z >= UP) at = h.point.clone();
  else if (n.z <= -UP) {
    // Unterseite einer Decke: Oberseite direkt darüber suchen
    const from = h.point.clone().setZ(h.point.z + SLAB);
    const top = firstHit(objs, from, down, SLAB + 1);
    const tn = top && worldNormal(top);
    if (top && tn && tn.z >= UP && top.point.z > h.point.z + 1) { at = top.point.clone(); up = true; }
  }
  if (!at || Math.hypot(at.x - head.x, at.y - head.y) > maxDist) return null;
  return { at, up };
}

/** Standhöhe unter einem Punkt: oberste begehbare Fläche unter `from` (mm), sonst 0 */
export function groundBelow(objs: THREE.Object3D[], from: THREE.Vector3): number {
  const h = firstHit(objs, from, down, Math.max(1, from.z + 100_000));
  const n = h && worldNormal(h);
  return h && n && n.z >= UP ? h.point.z : 0;
}
