import { doc } from 'firebase/firestore';
import { cleanGlobalVars, cleanOfferLayout, type FileRef, type GlobalVar, type OfferLayout } from '@/domain/offer-layout';
import { COLLECTIONS } from './collections';
import { getFirebase } from './firebase';
import { getDoc, onSnapshot, setDoc } from './fs';
import { deleteFile, getFile, OFFER_FILE_PREFIX, putFile } from './model-storage';

/**
 * 0.404 Angebots-Layout (Admin): settings/offerLayout und globale Variablen settings/offerVars.
 * Dateien (Briefpapier-PDF, Logo, Bilder) liegen wie die 3D-Modelle kostenlos in Firestore (modelFiles),
 * Ids beginnen mit „offer_“. Lesen dürfen alle mit Zugang, schreiben nur der Admin (Regel für settings).
 */
const layoutRef = () => doc(getFirebase().db, COLLECTIONS.settings, 'offerLayout');
const varsRef = () => doc(getFirebase().db, COLLECTIONS.settings, 'offerVars');

export function watchOfferLayout(cb: (l: OfferLayout | null) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(layoutRef(), (s) => cb(s.exists() ? cleanOfferLayout(s.data()) : null), (e) => onError?.(e));
}
export function watchGlobalVars(cb: (l: GlobalVar[]) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(varsRef(), (s) => cb(cleanGlobalVars(s.data()?.list)), (e) => onError?.(e));
}
export async function getOfferLayout(): Promise<OfferLayout | null> {
  const s = await getDoc(layoutRef());
  return s.exists() ? cleanOfferLayout(s.data()) : null;
}
export async function getGlobalVars(): Promise<GlobalVar[]> {
  return cleanGlobalVars((await getDoc(varsRef())).data()?.list);
}
/** undefined-Felder entfernt Firestore nicht von selbst */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const saveOfferLayout = (l: OfferLayout) => setDoc(layoutRef(), plain({ ...cleanOfferLayout(l), updatedAt: Date.now() }));
export const saveGlobalVars = (list: GlobalVar[]) => setDoc(varsRef(), { list: cleanGlobalVars(list), updatedAt: Date.now() });

/** Datei fürs Layout hochladen (neue Id je Upload, Dateien ändern sich nie) */
export async function uploadOfferFile(blob: Blob, mime: string, fileName: string, kind: string): Promise<FileRef> {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg';
  const path = `${OFFER_FILE_PREFIX}${kind}_${stamp}${Math.random().toString(36).slice(2, 6)}.${ext}`;
  await putFile(path, blob, mime);
  return { path, fileName, sizeBytes: blob.size };
}
export const offerFile = (path: string): Promise<Blob> => getFile(path);
export const dropOfferFile = (path: string | undefined) => (path?.startsWith(OFFER_FILE_PREFIX) ? deleteFile(path).catch(() => {}) : Promise.resolve());
