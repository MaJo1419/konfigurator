/// <reference lib="webworker" />
import { Document, Logger, WebIO, type Accessor, type Material } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { cloneDocument, dedup, flatten, join, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import { readStepFrames } from './step-frames';
import { dedupAccessorsFast } from './import-parse';
import { readGlbFrames } from './glb-frames';

/**
 * Hintergrund-Prozess für das Einlesen von 3D-Dateien (blockiert die Seite nicht).
 *  - STEP: mit OpenCascade triangulieren, benannte Koordinatensysteme auslesen (0.390: auch aus GLB)
 *  - GLB und STEP: Teile zusammenfassen, bei Bedarf vereinfachen, mit Meshopt komprimieren,
 *    bis die Datei unter die Größengrenze passt.
 * Ergebnis ist immer ein GLB nach glTF-Norm (Meter, Y oben).
 */
/** stepBytes: optionale STEP-Datei zu einem GLB, nur für Koordinatensysteme */
export type WorkerIn = { kind: 'step' | 'glb'; bytes: ArrayBuffer; maxBytes: number; stepBytes?: ArrayBuffer };
export type WorkerOut =
  | { type: 'progress'; text: string }
  | { type: 'done'; glb: ArrayBuffer; frames?: import('@/domain/catalog').ModelFrame[]; triangles: number; trianglesBefore: number; ratio: number; stored: number }
  | { type: 'error'; message: string };

/** Höchstzahl Dreiecke je Modell, damit auch eine ganze Anlage aus vielen Modellen flüssig bleibt */
export const MAX_TRIANGLES = 500_000;
const quiet = new Logger(Logger.Verbosity.WARN);

const post = (m: WorkerOut, t?: Transferable[]) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t ?? []);
const progress = (text: string) => post({ type: 'progress', text });

interface OcctMesh {
  name: string;
  color?: [number, number, number];
  attributes: { position: { array: number[] }; normal?: { array: number[] } };
  index: { array: number[] };
}
type Occt = { ReadStepFile(content: Uint8Array, params: unknown): { success: boolean; meshes: OcctMesh[] } };

async function loadOcct(): Promise<Occt> {
  const m = await import('occt-import-js');
  const factory = ((m as { default?: unknown }).default ?? m) as (opts: object) => Promise<Occt>;
  return factory({ locateFile: () => wasmUrl });
}

/** STEP (mm, Z oben) → glTF-Dokument (m, Y oben) */
async function stepToDocument(bytes: Uint8Array): Promise<Document> {
  progress('OpenCascade wird geladen …');
  const occt = await loadOcct();
  progress('STEP wird in Dreiecke umgewandelt … (bei großen Dateien einige Minuten)');
  // gröbere Auflösung bei großen Dateien, damit der Speicher reicht
  const deflection = bytes.byteLength > 30e6 ? 0.004 : 0.002;
  const res = occt.ReadStepFile(bytes, { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: deflection });
  if (!res.success || !res.meshes.length) throw new Error('Die STEP-Datei konnte nicht gelesen werden.');

  const doc = new Document().setLogger(quiet);
  const buffer = doc.createBuffer();
  const root = doc.createNode('modell').setRotation([-Math.SQRT1_2, 0, 0, Math.SQRT1_2]).setScale([0.001, 0.001, 0.001]);
  doc.createScene().addChild(root);
  const mats = new Map<string, Material>();
  const material = (c?: [number, number, number]) => {
    const rgb = c ?? [0.69, 0.71, 0.73];
    const key = rgb.map((v) => v.toFixed(3)).join(',');
    if (!mats.has(key)) mats.set(key, doc.createMaterial(key).setBaseColorFactor([rgb[0], rgb[1], rgb[2], 1]).setMetallicFactor(0.1).setRoughnessFactor(0.7));
    return mats.get(key)!;
  };
  const acc = (type: 'VEC3' | 'SCALAR', arr: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>): Accessor => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  for (const m of res.meshes) {
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', acc('VEC3', new Float32Array(m.attributes.position.array)))
      .setIndices(acc('SCALAR', new Uint32Array(m.index.array)))
      .setMaterial(material(m.color));
    if (m.attributes.normal) prim.setAttribute('NORMAL', acc('VEC3', new Float32Array(m.attributes.normal.array)));
    root.addChild(doc.createNode(m.name).setMesh(doc.createMesh(m.name).addPrimitive(prim)));
  }
  return doc;
}

const TRIANGLES = 4; // glTF-Zeichenmodus Dreiecke
const triangles = (doc: Document) => Math.round(doc.getRoot().listMeshes()
  .reduce((s, m) => s + m.listPrimitives().filter((p) => p.getMode() === TRIANGLES)
    .reduce((t, p) => t + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0) / 3, 0), 0));

/** Linien und Punkte (z. B. Skizzen, Achsen) entfernen – für die Anlage zählen nur Körper */
function dropNonTriangles(doc: Document) {
  for (const m of doc.getRoot().listMeshes()) {
    for (const p of m.listPrimitives()) if (p.getMode() !== TRIANGLES) { m.removePrimitive(p); p.dispose(); }
  }
}

async function gzipSize(b: Uint8Array): Promise<number> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(s).arrayBuffer()).byteLength;
}

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  try {
    const { kind, bytes, maxBytes, stepBytes } = e.data;
    await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
    const io = new WebIO().setLogger(quiet).registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

    let frames;
    let doc: Document;
    let diag = '';
    if (kind === 'step') {
      const u8 = new Uint8Array(bytes);
      progress('Koordinatensysteme werden gesucht …');
      const text = new TextDecoder('latin1').decode(u8);
      frames = readStepFrames(text);
      diag = stepDiagnosis(text);
      doc = await stepToDocument(u8);
    } else {
      doc = (await io.readBinary(new Uint8Array(bytes))).setLogger(quiet);
      // 0.390: Koordinatensysteme auch aus dem GLB (vor dem Zusammenlegen, das leere Knoten entfernt).
      // Mit STEP dazu: STEP zuerst (genauer), GLB-Systeme nur, wenn der Name dort fehlt.
      frames = readGlbFrames(doc);
      if (stepBytes) {
        progress('Koordinatensysteme werden aus der STEP-Datei gelesen …');
        const fromStep = readStepFrames(new TextDecoder('latin1').decode(new Uint8Array(stepBytes)));
        const known = new Set(fromStep.map((f) => f.name.toLowerCase()));
        frames = [...fromStep, ...frames.filter((f) => !known.has(f.name.toLowerCase()))];
      }
    }

    progress('Modell wird optimiert …');
    dropNonTriangles(doc);
    // gleiche Materialien zusammenfassen und Teile zusammenlegen: deutlich kleiner und schneller in der Ansicht
    // 0.462: gleiche Datenblöcke linear zusammenlegen (dedup() von glTF-Transform vergleicht sie paarweise – bei vielen Teilen Minuten)
    dedupAccessorsFast(doc);
    await doc.transform(dedup({ propertyTypes: ['Material', 'Mesh', 'Texture'] }), flatten(), join({ keepNamed: false }), weld(), prune());
    const before = triangles(doc);
    if (!before) {
      throw new Error(kind === 'step'
        ? (/[1-9]\d* Flächen/.test(diag)
          ? `Diese STEP-Datei ist zu umfangreich für die Umwandlung im Browser (Speichergrenze erreicht). Bitte zusätzlich als GLB umwandeln und dann GLB und STEP zusammen auswählen. ${diag}`
          : `In der STEP-Datei wurden keine darstellbaren Körper gefunden (0 Dreiecke). ${diag}`)
        : 'Die GLB-Datei enthält keine Geometrie.');
    }

    // so wenig wie nötig vereinfachen: erst auf die Dreiecks-Obergrenze, dann halbieren, bis die Datei passt
    const start = Math.min(1, MAX_TRIANGLES / Math.max(1, before));
    const steps = [0, 1, 2, 3, 4, 5].map((i) => start / 2 ** i).filter((r) => r > 0.005);
    for (const ratio of steps) {
      const error = Math.min(0.05, 0.0005 / ratio); // erlaubte Abweichung als Anteil der Modellgröße
      if (ratio < 1) progress(`Modell wird vereinfacht (auf ${Math.max(1, Math.round(ratio * 100))} % der Dreiecke) …`);
      const d = cloneDocument(doc);
      if (ratio < 1) await d.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error }), prune());
      await d.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16 }));
      const glb = await io.writeBinary(d);
      const stored = await gzipSize(glb);
      if (stored <= maxBytes) {
        const out = glb.slice().buffer;
        post({ type: 'done', glb: out, frames, triangles: triangles(d), trianglesBefore: before, ratio, stored }, [out]);
        return;
      }
    }
    throw new Error('Das Modell ist auch stark vereinfacht noch zu groß. Bitte in Solid Edge vereinfachen (siehe Hinweise).');
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) });
  }
};

/** Kurzbefund einer STEP-Datei für Fehlermeldungen: Schema und Art der enthaltenen Geometrie */
function stepDiagnosis(text: string): string {
  const schema = text.slice(0, 20000).match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/)?.[1] ?? 'unbekannt';
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const solids = count(/=\s*(MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS)\s*\(/g);
  const faces = count(/=\s*ADVANCED_FACE\s*\(/g);
  const tess = count(/=\s*(TRIANGULATED_FACE|COMPLEX_TRIANGULATED_FACE|TESSELLATED_SHELL|TESSELLATED_SOLID|TRIANGULATED_SURFACE_SET)\s*\(/g);
  const ext = count(/DOCUMENT_FILE\s*\(|EXTERNAL_SOURCE\s*\(/g);
  return `Befund: Schema ${schema}, ${solids} Volumenkörper, ${faces} Flächen, ${tess} tessellierte Flächen, ${ext} Verweise auf externe Dateien.`;
}
