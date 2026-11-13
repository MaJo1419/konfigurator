import { doc, getDoc, setDoc } from 'firebase/firestore';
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
