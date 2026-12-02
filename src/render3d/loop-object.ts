/**
 * Rundlauf (Basti 01.12.2026), Schritt A: geschlossene Schleife im 3D zeigen.
 * Je Kreis eine grün gestrichelte Linie vom letzten Element des Rückwegs zum Einfügepunkt des Elements, an dem der Stamm
 * wieder reinkommt, mit Pfeilspitze und Punkt. Nur Anzeige – nicht anklickbar, kommt nicht in Zeichnung/Angebot.
 * Welt in mm, Z oben.
 */
import * as THREE from 'three';
import type { V3 } from '@/domain/ports';

export interface LoopLink { from: V3; to: V3 }

const GREEN = 0x16a34a;

export function loopObject(links: LoopLink[]): THREE.Object3D | null {
  if (!links.length) return null;
  const g = new THREE.Group();
  g.name = 'loops';
  for (const l of links) {
    const a = new THREE.Vector3(...l.from), b = new THREE.Vector3(...l.to);
    const len = a.distanceTo(b);
    // gestrichelt aus dünnen Zylindern – eine einfache Linie wäre im Browser immer nur 1 Pixel breit
    const dir0 = len > 1 ? b.clone().sub(a).normalize() : new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir0);
    const mat = new THREE.MeshBasicMaterial({ color: GREEN, depthTest: false, transparent: true, opacity: 0.9 });
    const DASH = 260, GAP = 160;
    for (let s0 = 0; s0 < len - 1; s0 += DASH + GAP) {
      const l = Math.min(DASH, len - s0);
      const d = new THREE.Mesh(new THREE.CylinderGeometry(35, 35, l, 8), mat);
      d.position.copy(a).addScaledVector(dir0, s0 + l / 2);
      d.quaternion.copy(q);
      d.renderOrder = 23;
      g.add(d);
    }
    const dot = new THREE.Mesh(new THREE.SphereGeometry(60, 14, 10), new THREE.MeshBasicMaterial({ color: GREEN, depthTest: false }));
    dot.position.copy(a);
    dot.renderOrder = 24;
    g.add(dot);
    if (len > 1) {
      const dir = b.clone().sub(a).normalize();
      const h = Math.min(320, len * 0.4);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(110, h, 16), new THREE.MeshBasicMaterial({ color: GREEN, depthTest: false }));
      cone.position.copy(b).addScaledVector(dir, -h / 2);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      cone.renderOrder = 24;
      g.add(cone);
    }
  }
  // nicht anklickbar (die Szene wählt nur Maschinen) und kein Schatten
  g.traverse((o) => { o.userData.noPick = true; o.raycast = () => {}; });
  return g;
}
