import { renderLayout } from '@/ui/layout';

/** Admin-Bereich: hier entsteht die Pflege der Maschinen (Inhalt folgt). */
export function renderAdminPage(root: HTMLElement): void {
  const main = renderLayout(root, { title: 'Admin', back: true });
  main.innerHTML = `
    <h1>Admin</h1>
    <div class="card"><p class="muted">Hier werden später neue Maschinen angelegt und gepflegt.</p></div>`;
}
