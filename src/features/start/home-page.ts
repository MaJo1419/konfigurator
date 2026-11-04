import { checkDatabase } from '@/data/health';
import { renderLayout } from '@/ui/layout';

/** Übersicht nach der Anmeldung: Auswahl zwischen Konfigurator und Admin. */
export function renderHomePage(root: HTMLElement): void {
  const main = renderLayout(root, {});
  main.innerHTML = `
    <h1>Was möchtest du tun?</h1>
    <div class="tiles">
      <a class="tile" href="#/konfigurator">
        <span class="tile-icon" aria-hidden="true">▦</span>
        <strong>Neue Anlage konfigurieren</strong>
        <span class="muted">Maschinen zusammenstellen, Zeichnung und Angebot erstellen</span>
      </a>
      <a class="tile" href="#/admin">
        <span class="tile-icon" aria-hidden="true">⚙</span>
        <strong>Admin</strong>
        <span class="muted">Maschinen anlegen und pflegen</span>
      </a>
    </div>
    <p class="muted small">Datenbank: <span id="db">wird geprüft …</span> · Version ${__APP_VERSION__}</p>`;

  const status = main.querySelector<HTMLSpanElement>('#db')!;
  checkDatabase().then((r) => {
    status.textContent = r === 'ok' ? 'verbunden' : `Fehler: ${r}`;
    status.className = r === 'ok' ? 'ok' : 'err';
  });
}
