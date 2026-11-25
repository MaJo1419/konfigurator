import { isAdmin, logout } from '@/data/auth';
import { bindThemeButton, themeButtonHtml } from './theme';
import { helpButtonHtml } from '@/features/hilfe/help';

/** 0.085: Versionsnummer – immer oben rechts in der Kopfzeile, auf jeder Seite. */
export function versionHtml(): string {
  return `<span class="ver-tag" title="Anlagen-Konfigurator · Version ${__APP_VERSION__}">v${__APP_VERSION__}</span>`;
}

/**
 * Gemeinsamer Rahmen nach der Anmeldung:
 * Kopfzeile (Zurück, Titel, Admin-Hinweis, Hell/Dunkel, Abmelden, Version), Inhalt.
 */
export function renderLayout(root: HTMLElement, opts: { title?: string; back?: boolean }): HTMLElement {
  root.innerHTML = `
    <div class="app">
      <header class="topbar">
        ${opts.back ? '<a class="btn ghost" href="#/" aria-label="Zurück zur Übersicht">← <span class="hide-sm">Übersicht</span></a>' : ''}
        <strong class="title">${opts.title ?? 'Anlagen-Konfigurator'}</strong>
        <span class="spacer"></span>
        ${isAdmin() ? '<span class="badge">Admin</span>' : ''}
        ${helpButtonHtml()}
        ${themeButtonHtml()}
        <button type="button" class="btn" data-logout>Abmelden</button>
        ${versionHtml()}
      </header>
      <main class="content"></main>
    </div>`;
  root.querySelector('[data-logout]')!.addEventListener('click', () => logout());
  bindThemeButton(root);
  return root.querySelector('main')!;
}

/** Rahmen ohne Anmeldung (Passwortseite): nur Hell/Dunkel und Version oben rechts. */
export function renderPublicLayout(root: HTMLElement): HTMLElement {
  root.innerHTML = `
    <div class="app">
      <header class="topbar plain"><span class="spacer"></span>${themeButtonHtml()}${versionHtml()}</header>
      <main class="content center"></main>
    </div>`;
  bindThemeButton(root);
  return root.querySelector('main')!;
}
