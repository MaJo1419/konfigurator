import {
  collection, doc, orderBy, query,
} from 'firebase/firestore';
import { deleteDoc, getDoc, getDocs, onSnapshot, setDoc } from './fs';
import type { LineFieldDef, LineInfo, Project } from '@/domain/catalog';
import { COLLECTIONS } from './collections';
import { getFirebase } from './firebase';
import { newId } from './catalog-repo';
import { copyDrawing } from './drawings-repo';
import { copyBackdrops, deleteBackdropLines } from './backdrop-storage';
import { copyImports, deleteImportGlb } from './import-storage';
import { copyClouds, deleteCloudFile } from './cloud-storage';
import { copyProjectPhoto, deleteProjectPhoto } from './model-storage';
import { adoptFromTemplate } from '@/domain/plant-match';

export function watchProjects(cb: (p: Project[]) => void): () => void {
  const q = query(collection(getFirebase().db, COLLECTIONS.projects), orderBy('updatedAt', 'desc'));
  return onSnapshot(q, (s) => cb(s.docs.map((d) => d.data() as Project)));
}

export function watchProject(id: string, cb: (p: Project | null) => void): () => void {
  return onSnapshot(doc(getFirebase().db, COLLECTIONS.projects, id), (s) => cb(s.exists() ? (s.data() as Project) : null));
}

/** Maschinencode-Liste (Admin): alle Anlagen einmal lesen */
export async function getProjects(): Promise<Project[]> {
  const s = await getDocs(collection(getFirebase().db, COLLECTIONS.projects));
  return s.docs.map((d) => d.data() as Project);
}

/** 0.251: eine Anlage einmal lesen (null = gibt es nicht) */
export async function getProject(id: string): Promise<Project | null> {
  const s = await getDoc(doc(getFirebase().db, COLLECTIONS.projects, id));
  return s.exists() ? (s.data() as Project) : null;
}

/** 0.251: 3D-Raum einer Maschinengruppe anlegen (erscheint nicht in der Anlagen-Übersicht) */
export async function createGroupDraft(name: string, items: Project['items'] = [], groupId?: string): Promise<Project> {
  const now = Date.now();
  const p: Project = { id: newId('anl'), name, items, groupDraft: groupId ? { groupId } : {}, createdAt: now, updatedAt: now };
  await setDoc(doc(getFirebase().db, COLLECTIONS.projects, p.id), p);
  return p;
}

export async function createProject(name: string, line?: LineInfo): Promise<Project> {
  const now = Date.now();
  const p: Project = { id: newId('anl'), name, items: [], ...(line ? { line } : {}), createdAt: now, updatedAt: now };
  await setDoc(doc(getFirebase().db, COLLECTIONS.projects, p.id), p);
  return p;
}

export const saveProject = (p: Project) =>
  setDoc(doc(getFirebase().db, COLLECTIONS.projects, p.id), { ...p, updatedAt: Date.now() });

export async function deleteProject(id: string, p?: Project): Promise<void> {
  await deleteDoc(doc(getFirebase().db, COLLECTIONS.projects, id));
  // 0.219: Hintergründe (DWG/DXF) mit weg
  for (const b of p?.backdrops ?? []) await deleteBackdropLines(b.fileId).catch(() => {});
  for (const it of p?.imports3d ?? []) await deleteImportGlb(it.fileId).catch(() => {}); // 0.378
  for (const c of p?.clouds ?? []) await deleteCloudFile(c.fileId).catch(() => {});
  if (p?.fencePhoto) await deleteProjectPhoto(p.fencePhoto); // 0.293
  // 0.131: Zeichnung der Anlage mit weg
  await deleteDoc(doc(getFirebase().db, COLLECTIONS.drawings, id)).catch(() => {});
}

/**
 * 0.099 „Neue Version anlegen“: Kopie einer Anlage mit allen Positionen und Bereichen,
 * neuem Namen und neuen Verkaufs-Infos. Das Original bleibt unverändert.
 */
export async function copyProject(src: Project, name: string, line: LineInfo): Promise<Project> {
  const now = Date.now();
  // 0.400 (Basti): neue Version = aktuelle Katalogpreise (Form usw. bleibt eingefroren) – beim ersten Öffnen
  const p: Project = { ...structuredClone(src), id: newId('anl'), name, line, reprice: true, createdAt: now, updatedAt: now };
  if (p.backdrops?.length) p.backdrops = await copyBackdrops(p.backdrops, p.id);
  if (p.imports3d?.length) p.imports3d = await copyImports(p.imports3d, p.id); // 0.378
  if (p.clouds?.length) p.clouds = await copyClouds(p.clouds, p.id);
  if (p.fencePhoto) { const ph = await copyProjectPhoto(p.fencePhoto, p.id); if (ph) p.fencePhoto = ph; else delete p.fencePhoto; } // 0.293
  await setDoc(doc(getFirebase().db, COLLECTIONS.projects, p.id), p);
  await copyDrawing(src.id, p.id);
  return p;
}

/**
 * 0.306 Anlagen-Vorschlag: neue Anlage aus einer Bestandsanlage – alle Positionen, Bereiche, Zaun, Hintergründe
 * und Zeichnung, aber mit den Verkaufs-Infos der NEUEN Anlage. Was an Max Holz usw. hängt, rechnet beim ersten Öffnen neu.
 */
export async function createFromTemplate(src: Project, name: string, line: LineInfo, fields: LineFieldDef[] = []): Promise<Project> {
  const now = Date.now();
  const { reline: _old, ...base } = structuredClone(src);
  const p: Project = { ...base, ...adoptFromTemplate(src, line, fields), id: newId('anl'), name, reprice: true, createdAt: now, updatedAt: now };
  // Punktwolken sind Scans der Kundenhalle – gehören nicht zur neuen Anlage (und sind groß)
  delete p.clouds;
  if (p.backdrops?.length) p.backdrops = await copyBackdrops(p.backdrops, p.id);
  if (p.imports3d?.length) p.imports3d = await copyImports(p.imports3d, p.id); // 0.378
  if (p.fencePhoto) { const ph = await copyProjectPhoto(p.fencePhoto, p.id); if (ph) p.fencePhoto = ph; else delete p.fencePhoto; }
  await setDoc(doc(getFirebase().db, COLLECTIONS.projects, p.id), p);
  await copyDrawing(src.id, p.id);
  return p;
}
