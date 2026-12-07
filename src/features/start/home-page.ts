import { isAdmin } from '@/data/auth';
import { checkDatabase } from '@/data/health';
import { watchProjects } from '@/data/projects-repo';
import { esc } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { renderKonfiguratorPage } from '@/features/konfigurator/konfigurator-page';

const ic = (inner: string) =>
  `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

/**
 * Startseite nach der Anmeldung.
 * 0.410 (Basti): je nach Recht unterschiedlich –
 * Nutzer landen gleich in der großen Anlagentabelle,
 * Admins wählen: neue Anlage bauen, weiterarbeiten oder Admin-Bereich.
 */
export function renderHomePage(root: HTMLElement): void | (() => void) {
  if (!isAdmin()) return renderKonfiguratorPage(root, { home: true });

  const main = renderLayout(root, { crumbs: [{ label: 'Start' }] });
  main.classList.add('admin-home');
  main.innerHTML = `
    <h1>Was möchtest du tun?</h1>
    <div class="tiles big">
      <a class="tile" data-tone="teal" href="#/konfigurator?neu=1" data-home="new">
        <span class="tile-icon" aria-hidden="true">${ic('<path d="M12 5v14M5 12h14"/>')}</span>
        <strong>Neue Anlage bauen</strong>
        <span class="muted">Verkaufs-Infos eintragen, passende Bestandsanlage übernehmen oder leer starten</span>
      </a>
      <a class="tile" data-tone="blue" href="#/konfigurator" data-home="continue">
        <span class="tile-icon" aria-hidden="true">${ic('<rect x="2" y="13" width="6" height="7"/><rect x="9" y="8" width="7" height="12"/><rect x="17" y="15" width="5" height="5"/>')}</span>
        <strong>Weiterarbeiten</strong>
        <span class="muted">Alle Anlagen als Tabelle – suchen, filtern, öffnen</span>
        <span class="tile-recent" data-recent></span>
      </a>
      <a class="tile" data-tone="orange" href="#/admin">
        <span class="tile-icon" aria-hidden="true">${ic('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>')}</span>
        <strong>Admin-Bereich</strong>
        <span class="muted">Assets pflegen und Einstellungen für Verkauf, Angebot und Zeichnung</span>
      </a>
    </div>
    <p class="muted small">Datenbank: <span id="db">wird geprüft …</span></p>`;

  // Zuletzt geänderte Anlagen direkt in der Kachel „Weiterarbeiten“
  const recent = main.querySelector<HTMLElement>('[data-recent]')!;
  const stop = watchProjects((ps) => {
    const last = ps.filter((p) => !p.groupDraft).slice(0, 3);
    recent.innerHTML = last.length
      ? `<span class="tr-head">Zuletzt geändert</span>${last.map((p) => `<span class="tr-row" data-open="${esc(p.id)}" role="link" tabindex="0">${esc(p.name || 'Ohne Namen')}<small>${new Date(p.updatedAt).toLocaleDateString('de-DE')}</small></span>`).join('')}`
      : '';
  });
  // Klick auf eine der letzten Anlagen: in der Tabelle öffnen (dort kommt die gewohnte Frage weiterarbeiten / neue Version)
  const openRecent = (e: Event) => {
    const r = (e.target as HTMLElement).closest<HTMLElement>('[data-open]');
    if (!r) return;
    e.preventDefault();
    e.stopPropagation();
    location.hash = `/konfigurator?oeffnen=${encodeURIComponent(r.dataset.open!)}`;
  };
  recent.addEventListener('click', openRecent);
  recent.addEventListener('keydown', (e) => { if (e.key === 'Enter') openRecent(e); });

  const status = main.querySelector<HTMLSpanElement>('#db')!;
  checkDatabase().then((r) => {
    status.textContent = r === 'ok' ? 'verbunden' : `Fehler: ${r}`;
    status.className = r === 'ok' ? 'ok' : 'err';
  });
  return stop;
}
