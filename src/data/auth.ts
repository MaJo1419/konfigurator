import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, type User,
} from 'firebase/auth';
import { accessEmail, adminEmail } from '@/core/config';
import { getFirebase } from './firebase';

/**
 * Zugang per gemeinsamem Passwort. Technisch ist das eine Anmeldung bei Firebase
 * Authentication mit einem festen Konto (accessEmail). Das Passwort steht nirgends im Code,
 * Firebase prüft es auf dem Server und begrenzt Fehlversuche.
 */
export type { User };

export function watchUser(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(getFirebase().auth, cb);
}

export async function login(password: string): Promise<void> {
  await signInWithEmailAndPassword(getFirebase().auth, accessEmail, password);
}

/** Admin-Passwort prüfen. Ersetzt die normale Anmeldung durch das Admin-Konto (mehr Rechte). */
export async function loginAdmin(password: string): Promise<void> {
  await signInWithEmailAndPassword(getFirebase().auth, adminEmail, password);
}

export function isAdmin(user: User | null = getFirebase().auth.currentUser): boolean {
  return !!user && !!adminEmail && user.email === adminEmail;
}

export async function logout(): Promise<void> {
  await signOut(getFirebase().auth);
}

/** Übersetzt Firebase-Fehlercodes in verständliche Meldungen. */
export function authErrorText(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Das Passwort ist falsch.';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Zugangskonto ist nicht konfiguriert (VITE_ACCESS_EMAIL).';
    case 'auth/too-many-requests':
      return 'Zu viele Versuche. Bitte kurz warten und erneut versuchen.';
    case 'auth/user-disabled':
      return 'Der Zugang ist gesperrt.';
    case 'auth/network-request-failed':
      return 'Keine Verbindung. Bitte Internet prüfen.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'Die Anmeldung ist in Firebase noch nicht aktiviert.';
    default:
      return 'Anmeldung fehlgeschlagen' + (code ? ` (${code})` : '') + '.';
  }
}
