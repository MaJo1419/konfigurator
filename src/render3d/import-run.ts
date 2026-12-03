import type { Import3dKind } from '@/domain/import3d';
import type { ImportIn, ImportOut } from './import-worker';

export type ImportResult = Extract<ImportOut, { type: 'done' }>;

/** 0.378: eine IFC/STEP/GLB-Datei im Hintergrund-Prozess umwandeln (blockiert die Seite nicht) */
export async function runImport(file: File, kind: Import3dKind, maxBytes: number, onProgress: (t: string) => void): Promise<ImportResult> {
  onProgress('Datei wird gelesen …');
  const bytes = await file.arrayBuffer();
  const worker = new Worker(new URL('./import-worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<ImportResult>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<ImportOut>) => {
        const m = e.data;
        if (m.type === 'progress') onProgress(m.text);
        else if (m.type === 'error') reject(new Error(m.message));
        else resolve(m);
      };
      worker.onerror = (e) => reject(new Error(e.message || 'Umwandlung abgebrochen (zu wenig Arbeitsspeicher?)'));
      worker.postMessage({ kind, bytes, maxBytes } satisfies ImportIn, [bytes]);
    });
  } finally {
    worker.terminate();
  }
}
