/**
 * 0.141: Fehlermeldungen verständlich auf Deutsch. Firebase meldet z. B. nur „Quota exceeded.“;
 * hier wird daraus ein Satz, der sagt, was los ist und was man tun kann.
 */
const FIREBASE_TEXT: Record<string, string> = {
  'resource-exhausted':
    'Das kostenlose Firebase-Kontingent ist aufgebraucht (Quota exceeded). Es wird nichts gespeichert. '
    + 'Das Tageskontingent ist jeden Morgen gegen 9 Uhr wieder frei; ist der Speicherplatz (1 GB) voll, bitte alte 3D-Modell-Versionen löschen.',
  'permission-denied': 'Keine Berechtigung zum Speichern. Bitte abmelden und mit dem Admin-Passwort neu anmelden.',
  unauthenticated: 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.',
  unavailable: 'Keine Verbindung zum Server. Bitte Internetverbindung prüfen und nochmal versuchen.',
  'deadline-exceeded': 'Der Server hat zu lange nicht geantwortet. Bitte nochmal versuchen.',
  'invalid-argument': 'Die Daten konnten nicht gespeichert werden (ungültiger Inhalt oder Eintrag zu groß, max. 1 MB).',
};

export function errorText(e: unknown): string {
  const code = String((e as { code?: unknown } | null)?.code ?? '').replace(/^firestore\//, '');
  const msg = e instanceof Error ? e.message : String(e);
  if (FIREBASE_TEXT[code]) return FIREBASE_TEXT[code];
  if (/quota exceeded/i.test(msg)) return FIREBASE_TEXT['resource-exhausted'];
  return msg;
}
