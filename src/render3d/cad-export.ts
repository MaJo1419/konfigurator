/**
 * 0.305 STEP/IFC-Export der ganzen Linie: 3D-Objekte der Anlage → Eingabe für domain/step-export.ts bzw. ifc-export.ts.
 * Wird erst beim Export nachgeladen (eigener Teil des Programms, lädt nicht beim Start).
 */
import * as THREE from 'three';
import type { StepDef, StepInput, StepInstance, StepShape } from '@/domain/step-export';

export type CadFormat = 'step' | 'ifc';
/** Quader in den Außenmaßen oder Dreiecksnetz aus dem 3D-Modell */
export type CadDetail = 'box' | 'mesh';

export interface CadPart {
  uid: string;
  key: string;
  frame: THREE.Object3D;
  content: THREE.Object3D;
  /** Kurzzeichen, z. B. „RT1“ */
  tag: string;
  /** Klartext, z. B. Asset-Name */
  name: string;
  /** Zäune: Pfosten/Felder sind gedreht – immer als Netz (ein Quader um den ganzen Zaun wäre falsch) */
  forceMesh?: boolean;
}

/**
 * höchstens so viele Dreiecke je Modell. STEP-Netze sind groß (~300 Byte je Dreieck) und CAD-Programme lesen sie
 * langsam (OpenCascade: 6000 Dreiecke ≈ 10 s, steigt stark an) → grob halten; IFC ist ~10× kleiner und schnell.
 */
export const TRI_LIMIT: Record<CadFormat, number> = { step: 5000, ifc: 50000 };

/** Dreiecke eines Objekts in Bezugs-Koordinaten (mm) – ohne Linien, Hilfsflächen und Ausgeblendetes */
export function collectMesh(frame: THREE.Object3D, content: THREE.Object3D): { positions: Float32Array; indices: Uint32Array } {
  frame.updateMatrixWorld(true);
  const inv = frame.matrixWorld.clone().invert();
  const pos: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const visit = (o: THREE.Object3D) => {
    if (!o.visible) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !o.userData.glow && !isHelper(mesh)) {
      const g = mesh.geometry as THREE.BufferGeometry;
      const p = g.getAttribute('position');
      if (p && p.count) {
        m.multiplyMatrices(inv, mesh.matrixWorld);
        const base = pos.length / 3;
        for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); pos.push(v.x, v.y, v.z); }
        const ix = g.getIndex();
        const mirrored = m.determinant() < 0; // gespiegelt: Umlaufsinn umdrehen, damit die Flächen nach außen zeigen
        const n = ix ? ix.count : p.count;
        for (let t = 0; t + 2 < n; t += 3) {
          const a = ix ? ix.getX(t) : t, b = ix ? ix.getX(t + 1) : t + 1, c = ix ? ix.getX(t + 2) : t + 2;
          if (mirrored) idx.push(base + a, base + c, base + b); else idx.push(base + a, base + b, base + c);
        }
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(content);
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/** Schwenkbereich der Tür, Schnitt-Vorschau u. ä.: halbdurchsichtige Flächen ohne Tiefe – gehören nicht ins Modell */
function isHelper(mesh: THREE.Mesh): boolean {
  const mat = (mesh.userData.glassOrig ?? mesh.material) as THREE.Material | THREE.Material[];
  const list = Array.isArray(mat) ? mat : [mat];
  return list.every((x) => (x as THREE.MeshBasicMaterial).isMeshBasicMaterial && x.depthWrite === false);
}

function boxOf(positions: Float32Array): StepShape | null {
  if (!positions.length) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) for (let k = 0; k < 3; k++) {
    const x = positions[i + k];
    if (x < min[k]) min[k] = x;
    if (x > max[k]) max[k] = x;
  }
  return { kind: 'box', min, max };
}

/** Netz auf höchstens `limit` Dreiecke verkleinern (meshoptimizer, wird nur dafür geladen) */
async function reduce(mesh: { positions: Float32Array; indices: Uint32Array }, limit: number) {
  if (mesh.indices.length / 3 <= limit) return mesh;
  const { MeshoptSimplifier } = await import('meshoptimizer');
  await MeshoptSimplifier.ready;
  const target = Math.floor(limit) * 3;
  let [out] = MeshoptSimplifier.simplify(mesh.indices, mesh.positions, 3, target, 0.01, []);
  // viele getrennte Einzelteile (typisch für CAD-Modelle) lassen sich so kaum verkleinern → grob zusammenfassen
  if (out.length > target * 1.2) [out] = MeshoptSimplifier.simplifySloppy(mesh.indices, mesh.positions, 3, null, target, 1);
  return { positions: mesh.positions, indices: out };
}

/** Eingabe für den Export aufbauen */
export async function buildCadInput(parts: CadPart[], o: { name: string; format: CadFormat; detail: CadDetail; system: string; fileName: string }): Promise<StepInput> {
  const defs = new Map<string, StepDef>();
  const instances: StepInstance[] = [];
  for (const p of parts) {
    const mesh = o.detail === 'mesh' || p.forceMesh;
    const key = `${p.key}|${mesh ? 'mesh' : 'box'}`;
    if (!defs.has(key)) {
      const raw = collectMesh(p.frame, p.content);
      let shapes: StepShape[] = [];
      if (mesh) {
        const r = await reduce(raw, TRI_LIMIT[o.format]);
        if (r.indices.length) shapes = [{ kind: 'mesh', positions: r.positions, indices: r.indices }];
      } else {
        const b = boxOf(raw.positions);
        if (b) shapes = [b];
      }
      if (!shapes.length) continue;
      defs.set(key, { key, name: p.name, shapes });
    }
    p.frame.updateMatrixWorld(true);
    instances.push({ def: key, uid: p.uid, tag: p.tag, name: p.name, matrix: Array.from(p.frame.matrixWorld.elements) });
  }
  return { name: o.name, fileName: o.fileName, system: o.system, time: new Date().toISOString().slice(0, 19), defs: [...defs.values()], instances };
}

/** Fertige Datei (Text) im gewählten Format */
export async function writeCad(input: StepInput, format: CadFormat, projectKey: string): Promise<string> {
  if (format === 'ifc') { const { writeIfc } = await import('@/domain/ifc-export'); return writeIfc({ ...input, projectKey }); }
  const { writeStep } = await import('@/domain/step-export');
  return writeStep(input);
}

/**
 * 0.330 (Basti): GLB-Export der ganzen Linie – je Teil ein eigenes Objekt (Name = Kurzzeichen + Klartext, z. B.
 * „Fundament Unterbau 1“, „Stahlbau …“, „Querlage …“). glTF-üblich in Metern mit Y oben (Z der Anlage → Y).
 */
export async function writeGlb(parts: CadPart[], plantName: string): Promise<ArrayBuffer> {
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const root = new THREE.Group();
  root.name = plantName;
  root.rotation.x = -Math.PI / 2; // Z oben → Y oben
  root.scale.setScalar(0.001); // mm → m
  for (const p of parts) {
    p.content.updateMatrixWorld(true);
    const node = new THREE.Group();
    node.name = [p.tag, p.name].filter(Boolean).join(' ') || p.uid;
    node.matrixAutoUpdate = false;
    node.matrix.copy(p.content.matrixWorld);
    const copy = (src: THREE.Object3D, into: THREE.Object3D) => {
      for (const c of src.children) {
        if (!c.visible || c.userData.glow) continue;
        const m = c as THREE.Mesh;
        if (m.isMesh && isHelper(m)) continue;
        if (!m.isMesh && !(c as THREE.Group).isGroup && c.type !== 'Object3D') continue; // Linien, Sprites …
        const k = m.isMesh ? new THREE.Mesh(m.geometry, (m.userData.glassOrig as THREE.Material | undefined) ?? m.material) : new THREE.Group();
        k.name = c.name;
        k.matrixAutoUpdate = false;
        if (c.matrixAutoUpdate) c.updateMatrix();
        k.matrix.copy(c.matrix);
        into.add(k);
        copy(c, k);
      }
    };
    if ((p.content as THREE.Mesh).isMesh) {
      const m = p.content as THREE.Mesh;
      node.add(new THREE.Mesh(m.geometry, m.material));
    } else copy(p.content, node);
    root.add(node);
  }
  const scene = new THREE.Scene();
  scene.add(root);
  scene.updateMatrixWorld(true);
  return await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true }) as ArrayBuffer;
}
