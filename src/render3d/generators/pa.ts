import * as THREE from 'three';
import { paInstances, type PaDef } from '@/domain/generators/pa';
import type { GenValues } from '@/domain/generators';

/**
 * 3D einer eigenen PA (0.105): je Stück ein Quader oder Zylinder in seiner Farbe, gedreht um den Mittelpunkt.
 * Jedes Mesh trägt userData.paEl = Kennung des Elements (für Klick-Auswahl im Admin).
 * `selected` hebt ein Element hervor (Admin-Editor).
 */
export function buildPa(def: PaDef | undefined, values: GenValues, opts: { selected?: string } = {}): THREE.Object3D {
  const g = new THREE.Group();
  if (!def) return g;
  const mats = new Map<string, THREE.Material>();
  const matOf = (color: string, sel: boolean) => {
    const key = `${color}|${sel}`;
    let m = mats.get(key);
    if (!m) {
      const c = new THREE.Color(/^#[0-9a-f]{6}$/i.test(color) ? color : '#94a3b8');
      m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.15, emissive: sel ? new THREE.Color(0x2563eb) : new THREE.Color(0), emissiveIntensity: sel ? 0.45 : 0 });
      mats.set(key, m);
    }
    return m;
  };
  for (const i of paInstances(def, values)) {
    const { el, size } = i;
    let mesh: THREE.Mesh;
    if (el.shape === 'zylinder') {
      const r = size[0] / 2, len = size[1];
      if (r <= 0 || len <= 0) continue;
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 32), matOf(el.color, opts.selected === el.id));
      // CylinderGeometry steht in Y; auf die gewählte Achse drehen (als innere Gruppe, damit die Drehung des Elements oben drauf kommt)
      const ax = el.axis ?? 'z';
      if (ax === 'x') mesh.rotation.z = Math.PI / 2;
      else if (ax === 'z') mesh.rotation.x = Math.PI / 2;
    } else {
      if (size[0] <= 0 || size[1] <= 0 || size[2] <= 0) continue;
      mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), matOf(el.color, opts.selected === el.id));
    }
    mesh.userData.paEl = el.id;
    const holder = new THREE.Group();
    holder.add(mesh);
    const rot = el.rot ?? [0, 0, 0];
    holder.rotation.set(...(rot.map((d) => (d * Math.PI) / 180) as [number, number, number]), 'XYZ');
    holder.position.set(...i.center);
    g.add(holder);
  }
  return g;
}
