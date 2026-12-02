/**
 * Rundlauf (Basti 02.12.2026): Fahrweg eines Schnittbilds im 3D – dicke Linie über den Elementen, je Durchgang eine Farbe
 * (Durchgang 2 etwas höher, damit man beide sieht), Pfeile in Fahrrichtung, Kugeln an den angetippten Punkten.
 * Nur Anzeige – nicht anklickbar. Welt in mm, Z oben.
 */
import * as THREE from 'three';
import type { V3 } from '@/domain/ports';

export interface RoutePoint { at: V3; color: string; tap?: boolean; jump?: boolean; first?: boolean }

export function routeObject(pts: RoutePoint[]): THREE.Object3D | null {
  if (!pts.length) return null;
  const g = new THREE.Group();
  g.name = 'route';
  const mats = new Map<string, THREE.MeshBasicMaterial>();
  const mat = (c: string, op = 0.95) => {
    const k = `${c}|${op}`;
    if (!mats.has(k)) mats.set(k, new THREE.MeshBasicMaterial({ color: new THREE.Color(c), depthTest: false, transparent: true, opacity: op }));
    return mats.get(k)!;
  };
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 1; i < pts.length; i++) {
    const a = new THREE.Vector3(...pts[i - 1].at), b = new THREE.Vector3(...pts[i].at);
    const len = a.distanceTo(b);
    if (len < 1) continue;
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    const c = pts[i].color, jump = !!pts[i].jump;
    // Sprung (keine Verbindung gefunden): dünn und gestrichelt
    const parts = jump ? Math.max(1, Math.floor(len / 300)) : 1;
    for (let k = 0; k < parts; k++) {
      const l = jump ? Math.min(180, len / parts) : len;
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(jump ? 25 : 45, jump ? 25 : 45, l, 8), mat(c, jump ? 0.7 : 0.9));
      seg.position.copy(a).addScaledVector(dir, jump ? (k + 0.5) * (len / parts) : len / 2);
      seg.quaternion.copy(q);
      seg.renderOrder = 25;
      g.add(seg);
    }
    // Pfeil in der Mitte des Stücks
    const h = Math.min(260, len * 0.35);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(110, h, 14), mat(c, 1));
    cone.position.copy(a).addScaledVector(dir, len / 2 + h / 2);
    cone.quaternion.copy(q);
    cone.renderOrder = 26;
    g.add(cone);
  }
  for (const p of pts) {
    if (!p.tap && !p.first) continue;
    const s = new THREE.Mesh(new THREE.SphereGeometry(p.first ? 130 : 85, 16, 12), mat(p.first ? '#16a34a' : p.color, 1));
    s.position.set(...p.at);
    s.renderOrder = 27;
    g.add(s);
  }
  g.traverse((o) => { o.userData.noPick = true; o.raycast = () => {}; });
  return g;
}
