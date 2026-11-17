import { COLLECTIONS } from './collections';
import { deleteFile, getFile, putFile } from './model-storage';
import type { Backdrop } from '@/domain/backdrop';

/**
 * 0.219 Hintergründe (DWG/DXF): die Linienliste (Float32 x1,y1,x2,y2 …) wird wie die 3D-Modelle
 * gzip-komprimiert in Stücken < 1 MB in Firestore abgelegt (backdropFiles/{id}/chunks) – kostenlos, kein Storage nötig.
 * Dateien ändern sich nie (neues Einfügen = neue ID), darum werden sie im Browser gemerkt.
 */
const MIME = 'application/x-konfigurator-lines';
const mem = new Map<string, Promise<Float32Array>>();

const newFileId = (projectId: string) =>
  `${projectId}_${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}_${Math.random().toString(36).slice(2, 7)}`;

/** Linien speichern; liefert Datei-ID und gespeicherte Größe */
export async function saveBackdropLines(projectId: string, data: Float32Array): Promise<{ fileId: string; bytes: number }> {
  const fileId = newFileId(projectId);
  const bytes = await putFile(fileId, new Blob([data.buffer as ArrayBuffer]), MIME, data.byteLength, COLLECTIONS.backdropFiles);
  mem.set(fileId, Promise.resolve(data));
  return { fileId, bytes };
}

export function loadBackdropLines(fileId: string): Promise<Float32Array> {
  if (!mem.has(fileId)) {
    const p = getFile(fileId, COLLECTIONS.backdropFiles).then(async (b) => new Float32Array(await b.arrayBuffer()));
    p.catch(() => mem.delete(fileId));
    mem.set(fileId, p);
  }
  return mem.get(fileId)!;
}

export async function deleteBackdropLines(fileId: string): Promise<void> {
  mem.delete(fileId);
  await deleteFile(fileId, COLLECTIONS.backdropFiles);
}

/** 0.219: beim Kopieren einer Anlage bekommt die Kopie eigene Dateien (sonst löscht man sie sich gegenseitig weg) */
export async function copyBackdrops(list: Backdrop[] | undefined, projectId: string): Promise<Backdrop[] | undefined> {
  if (!list?.length) return list;
  const out: Backdrop[] = [];
  for (const b of list) {
    try {
      const data = await loadBackdropLines(b.fileId);
      const { fileId, bytes } = await saveBackdropLines(projectId, data);
      out.push({ ...b, fileId, bytes });
    } catch { /* Datei fehlt – Hintergrund fällt weg */ }
  }
  return out;
}
