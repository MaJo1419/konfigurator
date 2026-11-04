/** Laufzeit-Konfiguration aus den Vite-Umgebungsvariablen (.env). */
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';

export const isConfigured = Boolean(firebaseConfig.projectId);

/**
 * Es gibt genau ein technisches Firebase-Konto. Auf der Startseite wird nur dessen
 * Passwort abgefragt, die Prüfung macht Firebase auf dem Server.
 */
export const accessEmail: string = import.meta.env.VITE_ACCESS_EMAIL ?? '';

/** Zweites technisches Konto für den Admin-Bereich (eigenes Passwort, darf den Katalog ändern). */
export const adminEmail: string = import.meta.env.VITE_ADMIN_EMAIL ?? '';
