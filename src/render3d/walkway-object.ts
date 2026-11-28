/**
 * 0.315 Übergänge und Laufwege im 3D: Gitterrost (Steg, Podeste, Stufen), Randträger, Stützen, Treppenwangen,
 * Geländer aus Rohr mit Knie- und Fußleiste. Maße siehe domain/walkway.ts.
 * Gruppe mit userData.uid „walk:<id>“ (Zeichnung, STEP/IFC-Export) und userData.tagPts (Kurzzeichen LS1 …).
 */
import * as THREE from 'three';
import type { WalkBar, WalkLayout, WalkPart } from '@/domain/walkway';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const TUBE = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).rotateZ(-Math.PI / 2); // Achse = X

/** Gitterrost (Pressrost 33 × 11): Tragstäbe dunkel, Zwischenräume heller, kachelt in Welt-mm */
function grateTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 132; c.height = 132; // 1 px = 1 mm, 4 × 12 Maschen
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#3f4650';
  g.fillRect(0, 0, 132, 132);
  g.fillStyle = '#a3acb8';
  for (let x = 0; x < 132; x += 33) g.fillRect(x, 0, 4, 132); // Tragstäbe
  g.fillStyle = '#8c95a1';
  for (let y = 0; y < 132; y += 11) g.fillRect(0, y, 132, 2); // Füllstäbe
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 132, 1 / 132);
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let mats: Record<WalkPart, THREE.MeshStandardMaterial> | null = null;
let glassMats: Record<WalkPart, THREE.MeshStandardMaterial> | null = null;
function materials(glass: boolean) {
  if (!mats) {
    const tex = grateTexture();
    const grate = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, metalness: 0.45, roughness: 0.55 });
    const steel = (color: number) => new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.55 });
    mats = {
      grate, tread: grate,
      beam: steel(0x6b7280), post: steel(0x6b7280), stringer: steel(0x6b7280),
      rail: steel(0xe0a400), toe: steel(0xe0a400), // Geländer gelb (Sicherheitsfarbe)
    };
    glassMats = Object.fromEntries(Object.entries(mats).map(([k, m]) => {
      const g = m.clone(); g.transparent = true; g.opacity = 0.2; g.depthWrite = false; return [k, g];
    })) as Record<WalkPart, THREE.MeshStandardMaterial>;
  }
  return glass ? glassMats! : mats;
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), UP = new THREE.Vector3(0, 0, 1);
function barMesh(b: WalkBar, mat: THREE.Material): THREE.Mesh {
  const a = new THREE.Vector3(...b.a), e = new THREE.Vector3(...b.b);
  const l = a.distanceTo(e);
  X.subVectors(e, a).normalize();
  Y.crossVectors(UP, X);
  if (Y.lengthSq() < 1e-6) Y.set(1, 0, 0); // senkrechter Stab
  Y.normalize();
  Z.crossVectors(X, Y).normalize();
  const m = new THREE.Mesh(b.round ? TUBE : BOX, mat);
  m.matrixAutoUpdate = false;
  m.matrix.makeBasis(X, Y, Z).scale(new THREE.Vector3(l, b.w, b.h)).setPosition(a.add(e).multiplyScalar(0.5));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const PART_NAME: Record<WalkPart, string> = { grate: 'Gitterrost', tread: 'Stufe', beam: 'Träger', post: 'Stütze', stringer: 'Treppenwange', rail: 'Geländer', toe: 'Fußleiste' };

export function buildWalkObject(l: WalkLayout, o: { uid: string; tag?: string; glass?: boolean; ghost?: boolean; glassStairs?: Set<string> }): THREE.Group {
  const g = new THREE.Group();
  g.name = 'walkway';
  g.userData.uid = o.uid;
  const M = materials(!!o.glass);
  const MG = materials(true);
  const mat = (stair?: string) => (stair && o.glassStairs?.has(stair) ? MG : M);
  const ghost = o.ghost ? new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.4, depthWrite: false }) : null;
  if (ghost) ghost.userData.temp = true;
  for (const p of l.polys) {
    const shape = new THREE.Shape(p.pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1, p.z1 - p.z0), bevelEnabled: false });
    geo.translate(0, 0, p.z0);
    const m = new THREE.Mesh(geo, ghost ?? mat(p.stair).grate);
    m.name = PART_NAME.grate;
    m.userData.ownGeo = true;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  for (const b of l.bars) {
    const m = barMesh(b, ghost ?? mat(b.stair)[b.kind]);
    m.name = PART_NAME[b.kind];
    g.add(m);
  }
  if (o.tag) g.userData.tagPts = [{ uid: o.uid, text: o.tag, p: l.tagAt }];
  g.updateMatrixWorld(true);
  return g;
}

/** eigene Geometrien (Gitterrost-Flächen) freigeben – Würfel/Rohr sind geteilt */
export function disposeWalk(o: THREE.Object3D): void {
  const temp = new Set<THREE.Material>();
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.userData?.ownGeo) m.geometry?.dispose();
    if (m.isMesh && (m.material as THREE.Material)?.userData?.temp) temp.add(m.material as THREE.Material);
  });
  for (const t of temp) t.dispose();
}
