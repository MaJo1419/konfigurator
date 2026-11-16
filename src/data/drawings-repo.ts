import {
  collection, doc,
} from 'firebase/firestore';
import { getDoc, getDocs, setDoc } from './fs';
import { normalizeDrawing, type DrawingDoc } from '@/domain/drawing-sheet';
import { COLLECTIONS } from './collections';
import { getFirebase } from './firebase';

/** 0.131: Zeichnung einer Anlage (Dokument-ID = Anlagen-ID, jede Version ist eine eigene Anlage) */
export async function loadDrawing(projectId: string): Promise<DrawingDoc | null> {
  const s = await getDoc(doc(getFirebase().db, COLLECTIONS.drawings, projectId));
  return s.exists() ? normalizeDrawing(s.data(), projectId) : null;
}

export const saveDrawing = (d: DrawingDoc) =>
  setDoc(doc(getFirebase().db, COLLECTIONS.drawings, d.id), { ...d, updatedAt: Date.now() });

/** „Neue Version anlegen“: Zeichnungsstand mitnehmen (Fehler egal – die neue Version hat dann eine leere Zeichnung) */
export async function copyDrawing(fromId: string, toId: string): Promise<void> {
  try {
    const d = await loadDrawing(fromId);
    if (d) await saveDrawing({ ...d, id: toId });
  } catch { /* egal */ }
}

/** 0.136: IDs aller Anlagen, die eine Zeichnung haben (für das Zeichen in der Anlagenübersicht) */
export async function drawingIds(): Promise<Set<string>> {
  const snap = await getDocs(collection(getFirebase().db, COLLECTIONS.drawings));
  return new Set(snap.docs.map((d) => d.id));
}
