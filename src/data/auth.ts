import { azureLogin, azureLogout, currentAzureUser, watchAzureUser, type AuthUser } from './azure/auth-azure';

/**
 * Anmeldung per Microsoft (Entra ID). Die Rolle (admin / editor / reader) kommt aus dem Anmelde-Token
 * und wird in Entra unter Unternehmensanwendungen → Konfigurator → Benutzer und Gruppen vergeben.
 */
/** Angemeldete Person (Microsoft-Konto mit Rolle) */
export type User = AuthUser;

export function watchUser(cb: (user: User | null) => void): () => void {
  void watchAzureUser(cb);
  return () => {};
}

/** Name der angemeldeten Person (für „wer bearbeitet gerade“) */
export function currentUserName(): string {
  return currentAzureUser()?.displayName?.trim() ?? '';
}

/** Microsoft-Anmeldung: geht zur Microsoft-Seite und kommt angemeldet zurück */
export const loginMicrosoft = azureLogin;

export function isAdmin(user: User | null = currentAzureUser()): boolean {
  return user?.role === 'admin';
}

/** Rolle „Leser“: darf alles ansehen, aber nichts ändern. */
export function isReader(user: User | null = currentAzureUser()): boolean {
  return user?.role === 'reader';
}

export const logout = azureLogout;

/** Fehlermeldung der Anmeldung als Text */
export function authErrorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Anmeldung fehlgeschlagen.';
}
