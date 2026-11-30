/**
 * 0.330 Fundament & Stahlunterbau im 3D: Wandscheiben (Beton), Längsträger und Stützen (Stahlbau), Querlage – als
 * echte I-Profile. Je Unterbau eine Gruppe mit drei Kindern „Fundament“, „Stahlbau“, „Querlage“
 * (userData.uid „sub:<id>:fund|steel|cross“ → eigene Objekte im STEP/IFC/GLB-Export und in der Zeichnung).
 * Jedes Mesh trägt userData.sub = { part, seg, idx } zum Anklicken.
 */
import * as THREE from 'three';
import type { Profile, SubLayout } from '@/domain/substructure';

const profGeo = new Map<string, THREE.BufferGeometry>();
/** I-Profil: Querschnitt in X (Breite) × Y (Höhe), Länge 1 entlang Z (0…1) */
function iProfile(p: Profile): THREE.BufferGeometry {
  let g = profGeo.get(p.name);
  if (g) return g;
  const b = p.b / 2, h = p.h / 2, tw = p.tw / 2, tf = p.tf;
  const s = new THREE.Shape([
    new THREE.Vector2(-b, -h), new THREE.Vector2(b, -h), new THREE.Vector2(b, -h + tf), new THREE.Vector2(tw, -h + tf),
    new THREE.Vector2(tw, h - tf), new THREE.Vector2(b, h - tf), new THREE.Vector2(b, h), new THREE.Vector2(-b, h),
    new THREE.Vector2(-b, h - tf), new THREE.Vector2(-tw, h - tf), new THREE.Vector2(-tw, -h + tf), new THREE.Vector2(-b, -h + tf),
  ]);
  g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  profGeo.set(p.name, g);
  return g;
}

type Part = 'fund' | 'steel' | 'cross' | 'sel';
let mats: Record<Part, THREE.MeshStandardMaterial> | null = null;
let glassMats: Record<Part, THREE.MeshStandardMaterial> | null = null;
function materials(glass: boolean) {
  if (!mats) {
    mats = {
      fund: new THREE.MeshStandardMaterial({ color: 0xb9bdc3, metalness: 0, roughness: 0.9 }), // Beton
      steel: new THREE.MeshStandardMaterial({ color: 0x5b7fa6, metalness: 0.4, roughness: 0.55 }),
      cross: new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.4, roughness: 0.55 }),
      sel: new THREE.MeshStandardMaterial({ color: 0x2563eb, emissive: 0x1d4ed8, emissiveIntensity: 0.5, metalness: 0.2, roughness: 0.5 }),
    };
    glassMats = Object.fromEntries(Object.entries(mats).map(([k, m]) => {
      const g = m.clone(); g.transparent = true; g.opacity = 0.22; g.depthWrite = false; return [k, g];
    })) as Record<Part, THREE.MeshStandardMaterial>;
  }
  return glass ? glassMats! : mats;
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), AX = new THREE.Vector3(), UP = new THREE.Vector3(), LAT = new THREE.Vector3();

export interface SubSel { part: 'fund' | 'beam' | 'post' | 'cross'; seg: number; idx?: number }

export function buildSubObject(l: SubLayout, o: { id: string; name: string; glass?: boolean; ghost?: boolean; sel?: SubSel | null }): THREE.Group {
  const g = new THREE.Group();
  g.name = o.name;
  g.userData.subId = o.id;
  const M = materials(!!o.glass);
  const ghost = o.ghost ? new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.35, depthWrite: false }) : null;
  if (ghost) ghost.userData.temp = true;
  const kid = (key: 'fund' | 'steel' | 'cross', name: string) => {
    const c = new THREE.Group();
    c.name = name;
    c.userData.uid = `sub:${o.id}:${key}`;
    g.add(c);
    return c;
  };
  const fund = kid('fund', 'Fundament'), steel = kid('steel', 'Stahlbau'), cross = kid('cross', 'Querlage');
  const isSel = (part: SubSel['part'], seg: number, idx?: number) => !!o.sel && o.sel.part === part && o.sel.seg === seg && (o.sel.idx === undefined || o.sel.idx === idx);

  for (const s of l.solids) {
    const shape = new THREE.Shape(s.pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(1, s.z1 - s.z0), bevelEnabled: false });
    geo.translate(0, 0, s.z0);
    const m = new THREE.Mesh(geo, ghost ?? (isSel('fund', s.seg) ? M.sel : M.fund));
    m.name = 'Wandscheibe';
    m.userData.ownGeo = true;
    m.userData.sub = { part: 'fund', seg: s.seg };
    m.castShadow = m.receiveShadow = true;
    fund.add(m);
  }
  for (const b of l.bars) {
    A.set(...b.a); B.set(...b.b);
    const len = A.distanceTo(B);
    if (len < 1) continue;
    AX.subVectors(B, A).normalize();
    UP.set(...b.up).normalize();
    LAT.crossVectors(UP, AX);
    if (LAT.lengthSq() < 1e-6) continue;
    LAT.normalize();
    UP.crossVectors(AX, LAT).normalize();
    const part = b.part === 'cross' ? 'cross' : b.part;
    const sel = b.part === 'beam' ? isSel('beam', b.seg) : isSel(b.part, b.seg, b.idx);
    const m = new THREE.Mesh(iProfile(b.prof), ghost ?? (sel ? M.sel : b.part === 'cross' ? M.cross : M.steel));
    m.name = `${b.part === 'beam' ? 'Träger' : b.part === 'post' ? 'Stütze' : 'Querlage'} ${b.prof.name}`;
    m.matrixAutoUpdate = false;
    m.matrix.makeBasis(LAT, UP, AX.clone().multiplyScalar(len)).setPosition(A);
    m.userData.sub = { part, seg: b.seg, idx: b.idx };
    m.castShadow = m.receiveShadow = true;
    (b.part === 'cross' ? cross : steel).add(m);
  }
  for (const c of [fund, steel, cross]) if (!c.children.length) g.remove(c);
  g.updateMatrixWorld(true);
  return g;
}

/** eigene Geometrien (Scheiben) und Vorschau-Materialien freigeben – Profile sind geteilt */
export function disposeSub(o: THREE.Object3D): void {
  const temp = new Set<THREE.Material>();
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.userData?.ownGeo) m.geometry?.dispose();
    if (m.isMesh && (m.material as THREE.Material)?.userData?.temp) temp.add(m.material as THREE.Material);
  });
  for (const t of temp) t.dispose();
}
