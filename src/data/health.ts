import { errorText } from '@/core/errors';
import {
  db,
  doc, serverTimestamp,
} from './fs';
import { getDoc, setDoc } from './fs';
import { COLLECTIONS } from './collections';

/** Schreibt und liest ein Testdokument, um die Datenbankverbindung zu prüfen. */
export async function checkDatabase(): Promise<'ok' | string> {
  try {
    const ref = doc(db, COLLECTIONS.system, 'health');
    await setDoc(ref, { lastCheck: serverTimestamp() }, { merge: true });
    const snap = await getDoc(ref);
    return snap.exists() ? 'ok' : 'Dokument nicht gefunden';
  } catch (e) {
    return errorText(e);
  }
}
