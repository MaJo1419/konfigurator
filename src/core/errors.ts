/**
 * Fehlermeldungen verständlich auf Deutsch. Die API schickt ihre Meldungen schon auf Deutsch
 * („Nicht angemeldet“, „Kein Zugriff: …“); der Browser meldet bei fehlender Verbindung nur „Failed to fetch“.
 */
export function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed/i.test(msg)) {
    return 'Keine Verbindung zum Server. Bitte Internetverbindung prüfen und nochmal versuchen.';
  }
  return msg;
}
