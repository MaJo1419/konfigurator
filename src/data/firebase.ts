import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { BACKEND, firebaseConfig, useEmulators } from '@/core/config';
import { azDb } from './azure/compat';

/**
 * Zentrale Firebase-Initialisierung. Alle anderen Module holen sich
 * Firestore/Storage nur über diese Datei.
 */
export interface FirebaseServices { app: FirebaseApp; auth: Auth; db: Firestore; storage: FirebaseStorage }

let services: FirebaseServices | undefined;

export function getFirebase(): FirebaseServices {
  if (services) return services;
  // Azure-Modus: Firebase wird gar nicht gestartet; `db` ist nur ein Platzhalter für doc(db, …)
  if (BACKEND === 'azure') return (services = { app: undefined, auth: undefined, db: azDb, storage: undefined } as unknown as FirebaseServices);
  const projectId = useEmulators && !firebaseConfig.projectId ? 'demo-konfigurator' : firebaseConfig.projectId;
  const app = initializeApp({ ...firebaseConfig, projectId });
  // Offline-Cache, damit die PWA auch ohne Netz weiterarbeitet und später synchronisiert.
  const db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  const storage = getStorage(app);
  const auth = getAuth(app);
  auth.languageCode = 'de';
  if (useEmulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
  }
  services = { app, auth, db, storage };
  return services;
}
