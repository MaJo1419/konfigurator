import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import { BACKEND, accessEmail, adminEmail } from '@/core/config';
import { getFirebase } from './firebase';
import { azureLogin, azureLogout, currentAzureUser, watchAzureUser, type AuthUser } from './azure/auth-azure';

/**
 * Zugang per gemeinsamem Passwort. Technisch ist das eine Anmeldung bei Firebase
 * Authentication mit einem festen Konto (accessEmail). Das Passwort steht nirgends im Code,
 * Firebase prüft es auf dem Server und begrenzt Fehlversuche.
 */
/** Angemeldete Person (Firebase-Konto oder Microsoft-Konto mit Rolle) */
export type User = AuthUser;
const az = BACKEND === 'azure';

export function watchUser(cb: (user: User | null) => void): () => void {
  if (az) { void watchAzureUser(cb); return () => {}; }
  return onAuthStateChanged(getFirebase().auth, cb);
}

/** Name der angemeldeten Person (für „wer bearbeitet gerade“) */
export function currentUserName(): string {
  return (az ? currentAzureUser()?.displayName : getFirebase().auth.currentUser?.displayName)?.trim() ?? '';
}

/** Microsoft-Anmeldung (nur Azure-Modus): geht zur Microsoft-Seite und kommt angemeldet zurück */
export const loginMicrosoft = azureLogin;

export async function login(password: string): Promise<void> {
  if (az) throw new Error('Bitte mit Microsoft anmelden.');
  await signInWithEmailAndPassword(getFirebase().auth, accessEmail, password);
}

/** Admin-Passwort prüfen. Ersetzt die normale Anmeldung durch das Admin-Konto (mehr Rechte). */
export async function loginAdmin(password: string): Promise<void> {
  if (az) throw new Error('Der Admin-Bereich braucht die Rolle „Admin“. Sie wird in Microsoft Entra vergeben.');
  await signInWithEmailAndPassword(getFirebase().auth, adminEmail, password);
}

export function isAdmin(user: User | null = az ? currentAzureUser() : getFirebase().auth.currentUser): boolean {
  if (az) return user?.role === 'admin';
  return !!user && !!adminEmail && user.email === adminEmail;
}

/** 0.457: Rolle „Leser“ (nur Azure/Entra): darf alles ansehen, aber nichts ändern. Firebase kennt diese Rolle nicht. */
export function isReader(user: User | null = az ? currentAzureUser() : null): boolean {
  return az && user?.role === 'reader';
}

export async function logout(): Promise<void> {
  if (az) return azureLogout();
  await signOut(getFirebase().auth);
}

/** Übersetzt Firebase-Fehlercodes in verständliche Meldungen. */
export function authErrorText(e: unknown): string {
  if (az && e instanceof Error) return e.message;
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
