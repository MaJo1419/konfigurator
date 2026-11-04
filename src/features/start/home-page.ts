import { logout } from '@/data/auth';
import { checkDatabase } from '@/data/health';

/** Einstieg in den Konfigurator nach der Anmeldung (Inhalt folgt). */
export function renderHomePage(root: HTMLElement): void {
  root.innerHTML = `
    <header class="topbar">
      <strong>Anlagen-Konfigurator</strong>
      <span class="spacer"></span>
      <button type="button" data-logout>Abmelden</button>
    </header>
    <main class="shell">
      <h1>Willkommen</h1>
      <p class="muted">Hier entsteht der Konfigurator.</p>
      <div class="card"><strong>Datenbank:</strong> <span id="db">wird geprüft …</span></div>
      <p class="muted small">Version ${__APP_VERSION__}</p>
    </main>`;

  root.querySelector('[data-logout]')!.addEventListener('click', () => logout());

  const status = root.querySelector<HTMLSpanElement>('#db')!;
  checkDatabase().then((r) => {
    status.textContent = r === 'ok' ? 'verbunden' : `Fehler: ${r}`;
    status.className = r === 'ok' ? 'ok' : 'err';
  });
}
