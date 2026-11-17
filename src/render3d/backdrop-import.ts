import type { Flattened } from '@/domain/backdrop';
import type { BdIn, BdOut } from './backdrop-worker';

/** 0.219: erlaubte Dateien für Hintergründe */
export const BACKDROP_ACCEPT = '.dwg,.dxf';

/** DWG/DXF im Hintergrund-Prozess lesen und in Linienstücke zerlegen */
export async function importBackdropFile(file: File, onProgress: (t: string) => void): Promise<Flattened> {
  const n = file.name.toLowerCase();
  const kind = n.endsWith('.dwg') ? 'dwg' : n.endsWith('.dxf') ? 'dxf' : null;
  if (!kind) throw new Error('Erlaubt sind nur DWG- und DXF-Dateien (.dwg, .dxf).');
  onProgress('Datei wird gelesen …');
  const bytes = await file.arrayBuffer();
  const worker = new Worker(new URL('./backdrop-worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Flattened>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<BdOut>) => {
        const m = e.data;
        if (m.type === 'progress') onProgress(m.text);
        else if (m.type === 'error') reject(new Error(m.message));
        else resolve(m.res);
      };
      worker.onerror = (e) => reject(new Error(e.message || 'Lesen abgebrochen (zu wenig Arbeitsspeicher?)'));
      worker.postMessage({ bytes, kind } satisfies BdIn, [bytes]);
    });
  } finally {
    worker.terminate();
  }
}
