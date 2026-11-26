/**
 * 0.309 Halle im 3D: Stützen (800 × 600) und Sägeboden-Platte als Quader in Weltkoordinaten (mm, Z oben).
 * Maße siehe domain/hall.ts. Gruppe mit userData.uid „hall:<id>“ (Zeichnung, STEP/IFC-Export).
 */
import * as THREE from 'three';
import type { HallBox, HallLayout, HallPart } from '@/domain/hall';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const postMat = new THREE.MeshStandardMaterial({ color: 0xa8a29e, metalness: 0.05, roughness: 0.9 });
const floorMat = new THREE.MeshStandardMaterial({ color: 0x8b95a5, metalness: 0.35, roughness: 0.6, transparent: true, opacity: 0.82 });
// 0.310 (Basti): Halle gläsern (wie Maschinen/Zaun)
const glassPost = new THREE.MeshStandardMaterial({ color: 0xa8a29e, transparent: true, opacity: 0.18, depthWrite: false });
const glassFloor = new THREE.MeshStandardMaterial({ color: 0x8b95a5, transparent: true, opacity: 0.14, depthWrite: false });

// 0.312 Kranbahn und Brückenkran
const partMat: Record<HallPart, THREE.MeshStandardMaterial> = {
  beam: new THREE.MeshStandardMaterial({ color: 0x5b6472, metalness: 0.4, roughness: 0.6 }),
  rail: new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.6, roughness: 0.4 }),
  crane: new THREE.MeshStandardMaterial({ color: 0xf2b705, metalness: 0.2, roughness: 0.55 }),
  trolley: new THREE.MeshStandardMaterial({ color: 0xe08a00, metalness: 0.25, roughness: 0.55 }),
  rope: new THREE.MeshStandardMaterial({ color: 0x1f2328, metalness: 0.5, roughness: 0.5 }),
  hook: new THREE.MeshStandardMaterial({ color: 0x374151, metalness: 0.6, roughness: 0.4 }),
};
const glassPart = Object.fromEntries(Object.entries(partMat).map(([k, m]) => {
  const g = m.clone(); g.transparent = true; g.opacity = 0.2; g.depthWrite = false; return [k, g];
})) as Record<HallPart, THREE.MeshStandardMaterial>;
const PART_NAME: Record<HallPart, string> = { beam: 'Kranbahnträger', rail: 'Kranschiene', crane: 'Kranbrücke', trolley: 'Laufkatze', rope: 'Seil', hook: 'Haken' };

function box(b: HallBox, mat: THREE.Material, name: string): THREE.Mesh {
  const m = new THREE.Mesh(BOX, mat);
  const s = [0, 1, 2].map((i) => Math.max(1, b.max[i] - b.min[i]));
  m.scale.set(s[0], s[1], s[2]);
  m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function buildHallObject(l: HallLayout, glass = false, uid = 'hall'): THREE.Group {
  const g = new THREE.Group();
  g.name = 'hall';
  g.userData.uid = uid;
  l.posts.forEach((p, i) => g.add(box(p, glass ? glassPost : postMat, `Stütze ${i + 1}`)));
  if (l.floor) g.add(box(l.floor, glass ? glassFloor : floorMat, 'Sägeboden'));
  for (const c of l.crane) g.add(box(c, (glass ? glassPart : partMat)[c.part], PART_NAME[c.part]));
  g.updateMatrixWorld(true);
  return g;
}
