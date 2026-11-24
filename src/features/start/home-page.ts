import { checkDatabase } from '@/data/health';
import { renderLayout } from '@/ui/layout';

/** Übersicht nach der Anmeldung: Auswahl zwischen Konfigurator und Admin. */
export function renderHomePage(root: HTMLElement): void {
  const main = renderLayout(root, {});
  main.innerHTML = `
    <h1>Was möchtest du tun?</h1>
    <div class="tiles">
      <a class="tile" data-tone="blue" href="#/konfigurator">
        <span class="tile-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="2" y="13" width="6" height="7"/><rect x="9" y="8" width="7" height="12"/><rect x="17" y="15" width="5" height="5"/></svg></span>
        <strong>Neue Anlage konfigurieren</strong>
        <span class="muted">Maschinen zusammenstellen, Zeichnung und Angebot erstellen</span>
      </a>
      <a class="tile" data-tone="orange" href="#/admin">
        <span class="tile-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></span>
        <strong>Admin</strong>
        <span class="muted">Maschinen anlegen und pflegen</span>
      </a>
    </div>
    <p class="muted small">Datenbank: <span id="db">wird geprüft …</span></p>`;

  const status = main.querySelector<HTMLSpanElement>('#db')!;
  checkDatabase().then((r) => {
    status.textContent = r === 'ok' ? 'verbunden' : `Fehler: ${r}`;
    status.className = r === 'ok' ? 'ok' : 'err';
  });
}
