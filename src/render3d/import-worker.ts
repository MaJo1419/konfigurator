/// <reference lib="webworker" />
import { Logger, WebIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { cloneDocument, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import occtWasm from 'occt-import-js/dist/occt-import-js.wasm?url';
import ifcWasm from 'web-ifc/web-ifc.wasm?url';
import { dedupAccessorsFast, partsToDocument, readIfc, readStep, type IfcApiLike, type OcctLike, type RawPart } from './import-parse';
import type { Import3dKind, Import3dPart } from '@/domain/import3d';

/**
 * 0.378 Hintergrund-Prozess: fremde IFC/STEP/GLB → verkleinertes GLB mit je Bauteil einem Knoten.
 * Blockiert die Seite nicht; Ergebnis in glTF-Norm (m, Y oben), relativ zum Bezugspunkt.
 */
export type ImportIn = { kind: Import3dKind; bytes: ArrayBuffer; maxBytes: number };
export type ImportOut =
  | { type: 'progress'; text: string }
  | { type: 'done'; glb: ArrayBuffer; base: [number, number, number]; min: [number, number, number]; max: [number, number, number];
      parts: Import3dPart[]; triangles: number; trianglesBefore: number; ratio: number; stored: number }
  | { type: 'error'; message: string };

/** Höchstzahl Dreiecke je Import (eine ganze Halle bleibt so flüssig) */
const MAX_TRIANGLES = 600_000;
const quiet = new Logger(Logger.Verbosity.WARN);
const post = (m: ImportOut, t?: Transferable[]) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t ?? []);
const progress = (text: string) => post({ type: 'progress', text });

async function loadIfc(): Promise<IfcApiLike> {
  const { IfcAPI } = await import('web-ifc');
  const api = new IfcAPI();
  await api.Init(() => ifcWasm, true);
  return api as unknown as IfcApiLike;
}
async function loadOcct(): Promise<OcctLike> {
  const m = await import('occt-import-js');
  const factory = ((m as { default?: unknown }).default ?? m) as (opts: object) => Promise<OcctLike>;
  return factory({ locateFile: () => occtWasm });
}

/** GLB (m, Y oben) → Teile in mm, Z oben (je Knoten mit Netz ein Teil) */
function glbParts(doc: Document): RawPart[] {
  const out: RawPart[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const w = node.getWorldMatrix();
    const pos: number[] = [], idx: number[] = [];
    let color: [number, number, number, number] = [0.69, 0.71, 0.73, 1];
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const a = p.getAttribute('POSITION');
      if (!a) continue;
      const off = pos.length / 3;
      const v = [0, 0, 0];
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, v);
        const x = w[0] * v[0] + w[4] * v[1] + w[8] * v[2] + w[12];
        const y = w[1] * v[0] + w[5] * v[1] + w[9] * v[2] + w[13];
        const z = w[2] * v[0] + w[6] * v[1] + w[10] * v[2] + w[14];
        pos.push(x * 1000, -z * 1000, y * 1000);
      }
      const ix = p.getIndices();
      if (ix) for (let i = 0; i < ix.getCount(); i++) idx.push(ix.getScalar(i) + off);
      else for (let i = 0; i < a.getCount(); i++) idx.push(i + off);
      const c = p.getMaterial()?.getBaseColorFactor();
      if (c) color = [c[0], c[1], c[2], c[3]];
    }
    if (idx.length >= 3) out.push({ name: node.getName() || mesh.getName() || `Teil ${out.length + 1}`, type: '', color, pos: Float64Array.from(pos), idx: Uint32Array.from(idx) });
  }
  return out;
}

const triangles = (doc: Document) => Math.round(doc.getRoot().listMeshes()
  .reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0));

async function gzipSize(b: Uint8Array): Promise<number> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return (await new Response(s).arrayBuffer()).byteLength;
}

self.onmessage = async (e: MessageEvent<ImportIn>) => {
  try {
    const { kind, bytes, maxBytes } = e.data;
    await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);
    const io = new WebIO().setLogger(quiet).registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
    const u8 = new Uint8Array(bytes);
    let raw: RawPart[];
    if (kind === 'ifc') {
      progress('IFC-Leser wird geladen …');
      const api = await loadIfc();
      progress('IFC wird gelesen …');
      let last = 0;
      raw = readIfc(api, u8, (n) => { const t = performance.now(); if (t - last > 500) { last = t; progress(`IFC wird gelesen … ${n.toLocaleString('de-DE')} Bauteile`); } });
    } else if (kind === 'step') {
      progress('OpenCascade wird geladen …');
      const occt = await loadOcct();
      progress('STEP wird in Dreiecke umgewandelt … (bei großen Dateien einige Minuten)');
      raw = readStep(occt, u8);
    } else {
      progress('GLB wird gelesen …');
      raw = glbParts((await io.readBinary(u8)).setLogger(quiet));
    }
    if (!raw.length) throw new Error('In der Datei wurden keine darstellbaren Körper gefunden (0 Bauteile).');
    progress(`${raw.length.toLocaleString('de-DE')} Bauteile gefunden – Modell wird optimiert …`);
    const { doc, base, min, max } = partsToDocument(raw);
    doc.setLogger(quiet);
    const parts: Import3dPart[] = raw.map((p) => ({ name: p.name, type: p.type }));
    raw.length = 0;
    // 0.462: kein dedup() von glTF-Transform – vergleicht tausende gleich große Schrauben paarweise (Minuten).
    // Farben sind in partsToDocument schon zusammengelegt, gleiche Datenblöcke legt dedupAccessorsFast linear zusammen.
    await doc.transform(weld(), prune({ keepLeaves: true, keepExtras: true }));
    const before = triangles(doc);
    const start = Math.min(1, MAX_TRIANGLES / Math.max(1, before));
    const steps = [0, 1, 2, 3, 4, 5].map((i) => start / 2 ** i).filter((r) => r > 0.005);
    for (const ratio of steps) {
      const error = Math.min(0.05, 0.0005 / ratio);
      if (ratio < 1) progress(`Modell wird vereinfacht (auf ${Math.max(1, Math.round(ratio * 100))} % der Dreiecke) …`);
      const d = cloneDocument(doc);
      if (ratio < 1) await d.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error }), prune({ keepLeaves: true, keepExtras: true }));
      await d.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, cleanup: false }));
      dedupAccessorsFast(d);
      await d.transform(prune({ propertyTypes: ['Accessor'], keepLeaves: true, keepExtras: true, keepAttributes: true, keepIndices: true }));
      const glb = await io.writeBinary(d);
      const stored = await gzipSize(glb);
      if (stored <= maxBytes) {
        const out = glb.slice().buffer;
        post({ type: 'done', glb: out, base, min, max, parts, triangles: triangles(d), trianglesBefore: before, ratio, stored }, [out]);
        return;
      }
    }
    throw new Error('Das Modell ist auch stark vereinfacht noch zu groß. Bitte in Tekla/Solid Edge nur den nötigen Teil exportieren.');
  } catch (err) {
    post({ type: 'error', message: (err as Error)?.message ?? String(err) });
  }
};
