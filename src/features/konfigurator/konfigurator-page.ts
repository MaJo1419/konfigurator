import { createProject, deleteProject, watchProjects } from '@/data/projects-repo';
import { navigate } from '@/core/router';
import type { Project } from '@/domain/catalog';
import { lineKinds, openLineDialog } from './line-info';
import { esc, onAction } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';

/** Übersicht der Anlagen + neue Anlage anlegen. */
export function renderKonfiguratorPage(root: HTMLElement): () => void {
  const main = renderLayout(root, { title: 'Anlagen', back: true });
  main.innerHTML = `
    <div class="toolbar">
      <h1 class="grow">Anlagen</h1>
      <button type="button" class="btn accent" data-action="new">+ Neue Anlage</button>
    </div>
    <div class="list" data-list><p class="muted">Wird geladen …</p></div>`;
  const list = main.querySelector<HTMLElement>('[data-list]')!;

  onAction(main, {
    // 0.072: neue Anlage = gleich die Linien-Infos ausfüllen
    new: () => openLineDialog({
      title: 'Neue Anlage – Linien-Infos',
      submitLabel: 'Anlegen',
      value: { name: '', line: {} },
      kinds: lineKinds(all),
      onSave: async ({ name, line }) => {
        const p = await createProject(name, line);
        navigate(`/anlage?id=${p.id}`);
      },
    }),
    open: (el) => navigate(`/anlage?id=${el.dataset.id}`),
    del: (el) => { if (confirm('Anlage wirklich löschen?')) void deleteProject(el.dataset.id!); },
  });

  let all: Project[] = [];
  return watchProjects((projects) => {
    all = projects;
    list.innerHTML = projects.map((p) => `
      <div class="list-row">
        <button type="button" class="grow linklike" data-action="open" data-id="${esc(p.id)}">
          <strong>${esc(p.name)}</strong><br />
          <span class="muted small">${[p.line?.customer, p.line?.layout ? `Layout ${p.line.layout}` : '', p.line?.ww].filter(Boolean).map((t) => `${esc(String(t))} · `).join('')}${p.items.length} Position(en) · zuletzt geändert ${new Date(p.updatedAt).toLocaleString('de-DE')}</span>
        </button>
        <button type="button" class="icon-btn" data-action="del" data-id="${esc(p.id)}" aria-label="Anlage löschen">🗑</button>
      </div>`).join('') || '<p class="muted">Noch keine Anlagen. Lege oben eine neue an.</p>';
  });
}

