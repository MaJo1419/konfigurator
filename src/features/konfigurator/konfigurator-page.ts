import { renderLayout } from '@/ui/layout';

/** Konfigurator: hier entsteht die Zusammenstellung einer Anlage (Inhalt folgt). */
export function renderKonfiguratorPage(root: HTMLElement): void {
  const main = renderLayout(root, { title: 'Neue Anlage', back: true });
  main.innerHTML = `
    <h1>Neue Anlage konfigurieren</h1>
    <div class="card"><p class="muted">Hier wird später die Anlage zusammengestellt.</p></div>`;
}
