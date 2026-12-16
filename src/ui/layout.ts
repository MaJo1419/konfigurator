import { isAdmin, isReader, logout } from '@/data/auth';
import { esc } from './dom';
import { bindThemeButton, sizeButtonHtml, themeButtonHtml } from './theme';
import { helpButtonHtml } from '@/features/hilfe/help';

/** 0.085: Versionsnummer – immer oben rechts in der Kopfzeile, auf jeder Seite. */
export function versionHtml(): string {
  return `<span class="ver-tag" title="Anlagen-Konfigurator · Version ${__APP_VERSION__}">v${__APP_VERSION__}</span>`;
}

/** 0.413: ein Schritt im Pfad oben (Start › Admin › Assets). Ohne href = aktuelle Seite. */
export interface Crumb { label: string; href?: string }

/**
 * Gemeinsamer Rahmen nach der Anmeldung:
 * Kopfzeile (Zurück, Pfad, Admin-Hinweis, Hell/Dunkel, Abmelden, Version), Inhalt.
 * 0.413: `back` darf ein Ziel sein (z. B. '#/admin'), `crumbs` zeigt den Pfad statt eines einzelnen Titels.
 */
export function renderLayout(root: HTMLElement, opts: { title?: string; back?: boolean | string; crumbs?: Crumb[] }): HTMLElement {
  const crumbs: Crumb[] = opts.crumbs ?? (opts.title ? [{ label: 'Start', href: '#/' }, { label: opts.title }] : []);
  const backHref = typeof opts.back === 'string' ? opts.back : '#/';
  const backLabel = [...crumbs].reverse().find((c) => c.href === backHref)?.label ?? 'Start';
  const path = crumbs.length
    ? `<nav class="crumbs" aria-label="Pfad">${crumbs.map((c, i) => (c.href && i < crumbs.length - 1
      ? `<a href="${c.href}">${esc(c.label)}</a>`
      : `<strong aria-current="page">${esc(c.label)}</strong>`)).join('<span class="crumb-sep" aria-hidden="true">›</span>')}</nav>`
    : '<strong>Anlagen-Konfigurator</strong>';
  root.innerHTML = `
    <div class="app">
      <header class="topbar">
        ${opts.back ? `<a class="btn ghost back-btn" href="${backHref}" aria-label="Zurück zu ${esc(backLabel)}" title="Zurück zu ${esc(backLabel)}">←</a>` : ''}
        <span class="title">${path}</span>
        <span class="spacer"></span>
        ${isAdmin() ? '<span class="badge">Admin</span>' : isReader() ? '<span class="badge">Leser</span>' : '<a class="btn ghost" href="#/admin" data-admin-login title="Als Admin anmelden">Admin</a>'}
        ${helpButtonHtml()}
        ${sizeButtonHtml()}${themeButtonHtml()}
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
      <header class="topbar plain"><span class="spacer"></span>${sizeButtonHtml()}${themeButtonHtml()}${versionHtml()}</header>
      <main class="content center"></main>
    </div>`;
  bindThemeButton(root);
  return root.querySelector('main')!;
}
