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

/** 0.258: so weit darf die Maus beim Rechtsklick wandern (vorher 5 px – ein leichtes Zittern schluckte den Klick) */
export const RIGHT_CLICK_PX = 10;

/**
 * Was ein Rechtsklick in der Anlage macht.
 * 0.297 (Basti): Rechtsklick auf ein Element öffnet KEINE Einstellungen mehr (dafür Leertaste oder ⚙).
 * Rechtsklick auf den leeren 3D-Hintergrund öffnet das Radialmenü.
 *  - 'menu'    = Radialmenü an dieser Stelle
 *  - 'block'   = nichts (Ziehen mit rechts verschiebt die Ansicht, Element, Messen) – auch kein Browser-Menü
 *  - 'browser' = normales Menü des Browsers (Eingabefelder, andere Knöpfe/Fenster)
 */
export function contextAction(o: { inInput: boolean; dragging: boolean; measuring: boolean; moved: number; onElement: boolean; background: boolean }): 'menu' | 'block' | 'browser' {
  if (o.inInput) return 'browser';
  if (o.dragging || o.moved > RIGHT_CLICK_PX || o.measuring || o.onElement) return 'block';
  return o.background ? 'menu' : 'browser';
}
