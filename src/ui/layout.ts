import { isAdmin, logout } from '@/data/auth';
import { bindThemeButton, themeButtonHtml } from './theme';

/** Fußzeile mit Versionsnummer – auf jeder Seite. */
export function footerHtml(): string {
  return `<footer class="footer">Anlagen-Konfigurator · Version ${__APP_VERSION__}</footer>`;
}

/**
 * Gemeinsamer Rahmen nach der Anmeldung:
 * Kopfzeile (Zurück, Titel, Admin-Hinweis, Hell/Dunkel, Abmelden), Inhalt, Fußzeile.
 */
export function renderLayout(root: HTMLElement, opts: { title?: string; back?: boolean }): HTMLElement {
  root.innerHTML = `
    <div class="app">
      <header class="topbar">
        ${opts.back ? '<a class="btn ghost" href="#/" aria-label="Zurück zur Übersicht">← <span class="hide-sm">Übersicht</span></a>' : ''}
        <strong class="title">${opts.title ?? 'Anlagen-Konfigurator'}</strong>
        <span class="spacer"></span>
        ${isAdmin() ? '<span class="badge">Admin</span>' : ''}
        ${themeButtonHtml()}
        <button type="button" class="btn" data-logout>Abmelden</button>
      </header>
      <main class="content"></main>
      ${footerHtml()}
    </div>`;
  root.querySelector('[data-logout]')!.addEventListener('click', () => logout());
  bindThemeButton(root);
  return root.querySelector('main')!;
}

/** Rahmen ohne Anmeldung (Passwortseite): nur Hell/Dunkel oben rechts und Fußzeile. */
export function renderPublicLayout(root: HTMLElement): HTMLElement {
  root.innerHTML = `
    <div class="app">
      <header class="topbar plain"><span class="spacer"></span>${themeButtonHtml()}</header>
      <main class="content center"></main>
      ${footerHtml()}
    </div>`;
  bindThemeButton(root);
  return root.querySelector('main')!;
}
