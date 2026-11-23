import * as THREE from 'three';

/**
 * 0.254 (Basti): Rechtsklick auf das aktive Element öffnete die Einstellungen nicht, wenn der Zeiger in einer Lücke
 * des Modells lag (z. B. zwischen den Rollen eines Rollentransporteurs, vor allem im Grundriss) – dort trifft der
 * Strahl kein Teil der Maschine, sondern den Boden. Dann zählt der Außenkasten der Maschine:
 * zuerst der des aktiven Elements, sonst der nächste getroffene.
 */
export interface BoxCandidate {
  uid: string;
  /** Außenmaße in Koordinaten der Gruppe */
  box: THREE.Box3 | null;
  /** Lage der Gruppe in der Welt */
  matrixWorld: THREE.Matrix4;
}

export function pickByBox(ray: THREE.Ray, list: BoxCandidate[], preferred?: string | null): string | undefined {
  const hit = new THREE.Vector3();
  let best: { uid: string; d: number } | undefined;
  for (const c of list) {
    if (!c.box || c.box.isEmpty()) continue;
    const world = c.box.clone().applyMatrix4(c.matrixWorld);
    if (!ray.intersectBox(world, hit)) continue;
    if (c.uid === preferred) return c.uid;
    const d = hit.distanceTo(ray.origin);
    if (!best || d < best.d) best = { uid: c.uid, d };
  }
  return best?.uid;
}
