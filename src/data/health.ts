import { errorText } from '@/core/errors';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getFirebase } from './firebase';
import { COLLECTIONS } from './collections';

/** Schreibt und liest ein Testdokument, um die Datenbankverbindung zu prüfen. */
export async function checkDatabase(): Promise<'ok' | string> {
  try {
    const { db } = getFirebase();
    const ref = doc(db, COLLECTIONS.system, 'health');
    await setDoc(ref, { lastCheck: serverTimestamp() }, { merge: true });
    const snap = await getDoc(ref);
    return snap.exists() ? 'ok' : 'Dokument nicht gefunden';
  } catch (e) {
    return errorText(e);
  }
}
