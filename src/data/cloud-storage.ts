import { COLLECTIONS } from './collections';
import { deleteFile, getFile, putFile } from './model-storage';
import type { PointCloud } from '@/domain/cloud';

/**
 * Punktwolken: die ausgedünnten Punkte (Format „PCL1“, siehe domain/cloud.ts) liegen wie die Hintergründe
 * gzip-komprimiert in Stücken < 1 MB in Firestore (backdropFiles/{id}/chunks) – kostenlos, kein Storage nötig.
 * Dateien ändern sich nie (neues Einfügen = neue ID), darum merkt sie sich der Browser.
 */
const MIME = 'application/x-konfigurator-cloud';
const mem = new Map<string, Promise<Uint8Array>>();

const newFileId = (projectId: string) =>
  `${projectId}_cloud_${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}_${Math.random().toString(36).slice(2, 7)}`;

/** schon komprimierte Punkte speichern (gzip passiert im Hintergrund-Prozess); liefert Datei-ID und Größe */
export async function saveCloudFile(projectId: string, gz: Uint8Array, rawBytes: number, raw?: Uint8Array): Promise<{ fileId: string; bytes: number }> {
  const fileId = newFileId(projectId);
  const bytes = await putFile(fileId, gz, MIME, rawBytes, COLLECTIONS.backdropFiles);
  if (raw) mem.set(fileId, Promise.resolve(raw));
  return { fileId, bytes };
}

/** Punkte laden (Format „PCL1“, entpackt) */
export function loadCloudFile(fileId: string): Promise<Uint8Array> {
  if (!mem.has(fileId)) {
    const p = getFile(fileId, COLLECTIONS.backdropFiles).then(async (b) => new Uint8Array(await b.arrayBuffer()));
    p.catch(() => mem.delete(fileId));
    mem.set(fileId, p);
  }
  return mem.get(fileId)!;
}

export async function deleteCloudFile(fileId: string): Promise<void> {
  mem.delete(fileId);
  await deleteFile(fileId, COLLECTIONS.backdropFiles);
}

async function gzip(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

/** beim Kopieren einer Anlage bekommt die Kopie eigene Dateien (sonst löscht man sie sich gegenseitig weg) */
export async function copyClouds(list: PointCloud[] | undefined, projectId: string): Promise<PointCloud[] | undefined> {
  if (!list?.length) return list;
  const out: PointCloud[] = [];
  for (const c of list) {
    try {
      const raw = await loadCloudFile(c.fileId);
      const { fileId, bytes } = await saveCloudFile(projectId, await gzip(raw), raw.byteLength, raw);
      out.push({ ...c, fileId, bytes });
    } catch { /* Datei fehlt – Punktwolke fällt weg */ }
  }
  return out;
}
