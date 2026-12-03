import type { CloudKind, CloudResult, CwIn, CwOut } from './cloud-worker';

export { CLOUD_ACCEPT } from '@/domain/cloud';

/** Dateiart an der Endung */
export function cloudKind(name: string): CloudKind | null {
  const n = name.toLowerCase();
  if (n.endsWith('.e57')) return 'e57';
  if (n.endsWith('.las')) return 'las';
  if (n.endsWith('.laz')) return 'las';
  if (n.endsWith('.ply')) return 'ply';
  if (/\.(xyz|pts|txt|csv|asc)$/.test(n)) return 'xyz';
  return null;
}

/** Scan-Datei im Hintergrund-Prozess lesen und ausdünnen; `abort` bricht ab */
export function importCloudFile(file: File, onProgress: (text: string, frac: number) => void): { done: Promise<CloudResult>; abort(): void } {
  const kind = cloudKind(file.name);
  const worker = new Worker(new URL('./cloud-worker.ts', import.meta.url), { type: 'module' });
  let rejectFn: (e: Error) => void = () => {};
  const done = new Promise<CloudResult>((resolve, reject) => {
    rejectFn = reject;
    if (!kind) { reject(new Error('Erlaubt sind E57, LAS, PLY und XYZ/PTS/TXT.')); return; }
    worker.onmessage = (e: MessageEvent<CwOut>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.text, m.frac);
      else if (m.type === 'error') reject(new Error(m.message));
      else resolve(m.res);
    };
    worker.onerror = (e) => reject(new Error(e.message || 'Lesen abgebrochen (zu wenig Arbeitsspeicher?)'));
    worker.postMessage({ file, kind } satisfies CwIn);
  }).finally(() => worker.terminate());
  return { done, abort: () => { worker.terminate(); rejectFn(new Error('Abgebrochen.')); } };
}
