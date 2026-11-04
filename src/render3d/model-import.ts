import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import type { ModelFrame } from '@/domain/catalog';
import { gltfToApp } from './viewer';

/**
 * Einlesen von 3D-Dateien im Browser – ohne Server.
 *  - GLB: wird unverändert gespeichert.
 *  - STEP: wird mit OpenCascade (WebAssembly) trianguliert und als GLB gespeichert;
 *          die Originaldatei bleibt erhalten, benannte Koordinatensysteme werden ausgelesen.
 */
export interface ImportedModel {
  /** Objekt in App-Koordinaten (mm, Z oben) für Ansicht und Maße */
  object: THREE.Object3D;
  /** GLB nach glTF-Norm (m, Y oben) zum Speichern */
  glb: Blob;
  frames?: ModelFrame[];
}

export const ACCEPT = '.glb,.step,.stp';

export function kindOf(file: File): 'glb' | 'step' | null {
  const n = file.name.toLowerCase();
  if (n.endsWith('.glb')) return 'glb';
  if (n.endsWith('.step') || n.endsWith('.stp')) return 'step';
  return null;
}

export async function importModelFile(file: File): Promise<ImportedModel> {
  const kind = kindOf(file);
  if (kind === 'glb') return importGlb(file);
  if (kind === 'step') return importStep(file);
  throw new Error('Erlaubt sind nur GLB- und STEP-Dateien (.glb, .step, .stp).');
}

async function importGlb(file: File): Promise<ImportedModel> {
  const buf = await file.arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  return { object: gltfToApp(gltf.scene), glb: file };
}

// OpenCascade nur einmal laden (ca. 10 MB, nur im Admin-Bereich beim ersten STEP-Import)
type Occt = { ReadStepFile(content: Uint8Array, params: unknown): OcctResult };
interface OcctMesh {
  name: string;
  color?: [number, number, number];
  attributes: { position: { array: number[] }; normal?: { array: number[] } };
  index: { array: number[] };
}
interface OcctResult { success: boolean; meshes: OcctMesh[] }
let occtPromise: Promise<Occt> | null = null;
function loadOcct(): Promise<Occt> {
  occtPromise ??= import('occt-import-js').then((m) => {
    const factory = ((m as { default?: unknown }).default ?? m) as (opts: object) => Promise<Occt>;
    return factory({ locateFile: () => wasmUrl });
  });
  occtPromise.catch(() => { occtPromise = null; });
  return occtPromise;
}

async function importStep(file: File): Promise<ImportedModel> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const occt = await loadOcct();
  const res = occt.ReadStepFile(bytes, { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.002 });
  if (!res.success || !res.meshes.length) throw new Error('Die STEP-Datei konnte nicht gelesen werden.');

  // STEP-Koordinaten = App-Koordinaten (mm, Z oben)
  const obj = new THREE.Group();
  obj.name = file.name.replace(/\.(step|stp)$/i, '');
  for (const m of res.meshes) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
    if (m.attributes.normal) geo.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
    else geo.computeVertexNormals();
    geo.setIndex(m.index.array);
    const color = m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : new THREE.Color(0xb0b4ba);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, metalness: 0.1, roughness: 0.7 }));
    mesh.name = m.name;
    obj.add(mesh);
  }

  // Für die Ablage nach glTF-Norm umrechnen: mm → m, Z oben → Y oben
  const norm = new THREE.Group();
  norm.rotation.x = -Math.PI / 2;
  norm.scale.setScalar(0.001);
  norm.add(obj.clone());
  const exportRoot = new THREE.Scene();
  exportRoot.add(norm);
  const glbBuf = (await new GLTFExporter().parseAsync(exportRoot, { binary: true })) as ArrayBuffer;

  const text = new TextDecoder('latin1').decode(bytes);
  return { object: obj, glb: new Blob([glbBuf], { type: 'model/gltf-binary' }), frames: readStepFrames(text) };
}

/**
 * Liest benannte Koordinatensysteme (AXIS2_PLACEMENT_3D mit Namen) aus dem STEP-Text.
 * Hinweis: Werte gelten im Koordinatensystem der Datei. Ob Solid Edge die
 * Koordinatensysteme so exportiert, muss mit einem echten Modell geprüft werden.
 */
export function readStepFrames(text: string): ModelFrame[] {
  const ent = new Map<string, string>();
  for (const m of text.matchAll(/#(\d+)\s*=\s*([A-Z0-9_]+\s*\([^;]*\))\s*;/g)) ent.set(m[1], m[2]);
  const scale = lengthScale(text);
  const nums = (body: string) => (body.match(/\(([^()]*)\)\s*\)\s*$/)?.[1] ?? '').split(',').map((v) => Number(v));
  const vec = (id: string | undefined, s = 1): [number, number, number] | null => {
    const e = id && ent.get(id);
    if (!e) return null;
    const n = nums(e);
    return n.length >= 3 && n.every(Number.isFinite) ? [n[0] * s, n[1] * s, n[2] * s] : null;
  };
  const frames: ModelFrame[] = [];
  for (const body of ent.values()) {
    const m = body.match(/^AXIS2_PLACEMENT_3D\s*\(\s*'([^']*)'\s*,\s*#(\d+)\s*,\s*(#\d+|\$)\s*,\s*(#\d+|\$)\s*\)/);
    if (!m) continue;
    const name = m[1].trim();
    if (!name || /^(none|unnamed)$/i.test(name)) continue;
    const origin = vec(m[2], scale);
    if (!origin) continue;
    const z = vec(m[3].replace('#', '')) ?? [0, 0, 1];
    const x = vec(m[4].replace('#', '')) ?? [1, 0, 0];
    frames.push({ name, origin: origin.map(round) as [number, number, number], z: z.map(round4) as [number, number, number], x: x.map(round4) as [number, number, number] });
    if (frames.length >= 500) break;
  }
  return frames;
}

function lengthScale(text: string): number {
  if (/SI_UNIT\s*\(\s*\.MILLI\.\s*,\s*\.METRE\.\s*\)/.test(text)) return 1;
  if (/SI_UNIT\s*\(\s*\.CENTI\.\s*,\s*\.METRE\.\s*\)/.test(text)) return 10;
  if (/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(text)) return 25.4;
  if (/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\.\s*\)/.test(text)) return 1000;
  return 1;
}

const round = (v: number) => Math.round(v * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;
