import * as THREE from 'three';
import type { ModelFrame } from '@/domain/catalog';
import { gltfLoader, gltfToApp } from './viewer';
import type { WorkerIn, WorkerOut } from './model-worker';

/**
 * Einlesen von 3D-Dateien im Browser – ohne Server, in einem Hintergrund-Prozess.
 *  - STEP: wird mit OpenCascade (WebAssembly) trianguliert, benannte Koordinatensysteme werden ausgelesen.
 *  - GLB und STEP werden optimiert und bei Bedarf vereinfacht, bis sie unter die Größengrenze passen.
 */
export interface ImportedModel {
  /** Objekt in App-Koordinaten (mm, Z oben) für Ansicht und Maße */
  object: THREE.Object3D;
  /** GLB nach glTF-Norm (m, Y oben, Meshopt-komprimiert) zum Speichern */
  glb: Blob;
  frames?: ModelFrame[];
  triangles: number;
  /** Anteil der Punkte, der nach dem Vereinfachen übrig ist (1 = nicht vereinfacht) */
  ratio: number;
}

export const ACCEPT = '.glb,.step,.stp';

export function kindOf(file: File): 'glb' | 'step' | null {
  const n = file.name.toLowerCase();
  if (n.endsWith('.glb')) return 'glb';
  if (n.endsWith('.step') || n.endsWith('.stp')) return 'step';
  return null;
}

/** step: optionale STEP-Datei zu einem GLB (liefert die Koordinatensysteme) */
export async function importModelFile(file: File, maxBytes: number, onProgress: (t: string) => void, step?: File): Promise<ImportedModel> {
  const kind = kindOf(file);
  if (!kind) throw new Error('Erlaubt sind nur GLB- und STEP-Dateien (.glb, .step, .stp).');
  onProgress('Datei wird gelesen …');
  const bytes = await file.arrayBuffer();
  const stepBytes = kind === 'glb' && step ? await step.arrayBuffer() : undefined;
  const worker = new Worker(new URL('./model-worker.ts', import.meta.url), { type: 'module' });
  try {
    const res = await new Promise<Extract<WorkerOut, { type: 'done' }>>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<WorkerOut>) => {
        const m = e.data;
        if (m.type === 'progress') onProgress(m.text);
        else if (m.type === 'error') reject(new Error(m.message));
        else resolve(m);
      };
      worker.onerror = (e) => reject(new Error(e.message || 'Umwandlung abgebrochen (zu wenig Arbeitsspeicher?)'));
      worker.postMessage({ kind, bytes, maxBytes, stepBytes } satisfies WorkerIn, stepBytes ? [bytes, stepBytes] : [bytes]);
    });
    const gltf = await gltfLoader().parseAsync(res.glb.slice(0), '');
    return {
      object: gltfToApp(gltf.scene), glb: new Blob([res.glb], { type: 'model/gltf-binary' }),
      frames: res.frames, triangles: res.triangles, ratio: res.ratio,
    };
  } finally {
    worker.terminate();
  }
}
