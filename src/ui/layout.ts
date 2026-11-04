import { isAdmin, logout } from '@/data/auth';

/** Gemeinsamer Rahmen: Kopfzeile mit Titel, optional Zurück-Link, Abmelden. */
export function renderLayout(root: HTMLElement, opts: { title?: string; back?: boolean }): HTMLElement {
  root.innerHTML = `
    <header class="topbar">
      ${opts.back ? '<a class="back" href="#/">← Übersicht</a>' : ''}
      <strong>${opts.title ?? 'Anlagen-Konfigurator'}</strong>
      <span class="spacer"></span>
      ${isAdmin() ? '<span class="badge">Admin</span>' : ''}
      <button type="button" data-logout>Abmelden</button>
    </header>
    <main class="shell"></main>`;
  root.querySelector('[data-logout]')!.addEventListener('click', () => logout());
  return root.querySelector('main')!;
}
