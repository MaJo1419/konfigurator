import { createProject, deleteProject, watchProjects } from '@/data/projects-repo';
import { navigate } from '@/core/router';
import { fail, openDialog } from '@/ui/dialog';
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
    new: () => openDialog({
      title: 'Neue Anlage',
      submitLabel: 'Anlegen',
      body: '<label>Name der Anlage <input name="name" placeholder="z. B. Kunde, Ort, Linie" required /></label>',
      onSubmit: async (form) => {
        const name = String(new FormData(form).get('name')).trim();
        if (!name) fail('Bitte einen Namen eingeben.');
        const p = await createProject(name);
        navigate(`/anlage?id=${p.id}`);
      },
    }),
    open: (el) => navigate(`/anlage?id=${el.dataset.id}`),
    del: (el) => { if (confirm('Anlage wirklich löschen?')) void deleteProject(el.dataset.id!); },
  });

  return watchProjects((projects) => {
    list.innerHTML = projects.map((p) => `
      <div class="list-row">
        <button type="button" class="grow linklike" data-action="open" data-id="${esc(p.id)}">
          <strong>${esc(p.name)}</strong><br />
          <span class="muted small">${p.items.length} Position(en) · zuletzt geändert ${new Date(p.updatedAt).toLocaleString('de-DE')}</span>
        </button>
        <button type="button" class="icon-btn" data-action="del" data-id="${esc(p.id)}" aria-label="Anlage löschen">🗑</button>
      </div>`).join('') || '<p class="muted">Noch keine Anlagen. Lege oben eine neue an.</p>';
  });
}
