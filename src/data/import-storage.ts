import { COLLECTIONS } from './collections';
import { deleteFile, getFile, putFile } from './model-storage';
import type { Import3d } from '@/domain/import3d';

/**
 * 0.378 fremde 3D-Daten (IFC/STEP): das umgewandelte GLB liegt wie die Hintergründe gzip-komprimiert
 * in Stücken < 1 MB in Firestore (backdropFiles/{id}/chunks – gleiche Freigabe für Zugang und Admin, kostenlos).
 * Dateien ändern sich nie (neuer Import = neue ID), darum werden sie im Browser gemerkt.
 */
const MIME = 'model/gltf-binary';
const mem = new Map<string, Promise<ArrayBuffer>>();

const newFileId = (projectId: string) =>
  `imp_${projectId}_${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}_${Math.random().toString(36).slice(2, 7)}`;

export async function saveImportGlb(projectId: string, glb: ArrayBuffer): Promise<{ fileId: string; bytes: number }> {
  const fileId = newFileId(projectId);
  const bytes = await putFile(fileId, new Blob([glb], { type: MIME }), MIME, glb.byteLength, COLLECTIONS.backdropFiles);
  mem.set(fileId, Promise.resolve(glb));
  return { fileId, bytes };
}

export function loadImportGlb(fileId: string): Promise<ArrayBuffer> {
  if (!mem.has(fileId)) {
    const p = getFile(fileId, COLLECTIONS.backdropFiles).then((b) => b.arrayBuffer());
    p.catch(() => mem.delete(fileId));
    mem.set(fileId, p);
  }
  return mem.get(fileId)!;
}

export async function deleteImportGlb(fileId: string): Promise<void> {
  mem.delete(fileId);
  await deleteFile(fileId, COLLECTIONS.backdropFiles);
}

/** beim Kopieren einer Anlage bekommt die Kopie eigene Dateien (sonst löscht man sie sich gegenseitig weg) */
export async function copyImports(list: Import3d[] | undefined, projectId: string): Promise<Import3d[] | undefined> {
  if (!list?.length) return list;
  const out: Import3d[] = [];
  for (const it of list) {
    try {
      const glb = await loadImportGlb(it.fileId);
      const { fileId, bytes } = await saveImportGlb(projectId, glb);
      out.push({ ...it, fileId, bytes });
    } catch { /* Datei fehlt – Import fällt weg */ }
  }
  return out;
}
