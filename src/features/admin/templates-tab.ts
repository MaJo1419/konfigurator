import { navigate } from '@/core/router';
import { newId, saveTemplate, type Catalog } from '@/data/catalog-repo';
import { exampleVorlage, type Vorlage } from '@/domain/templates';
import { fail, openDialog } from '@/ui/dialog';
import { esc, onAction } from '@/ui/dom';

export const templateHref = (id: string) => `#/admin/vorlage?id=${encodeURIComponent(id)}`;

/** Admin-Reiter „Vorlagen“: Liste der Vorlagen aus dem Baukasten */
export function renderTemplatesTab(panel: HTMLElement, c: Catalog): void {
  const used = (id: string) => c.assets.filter((a) => a.parametric?.template === id).length;
  panel.innerHTML = `
    <div class="toolbar">
      <p class="grow muted small">Vorlagen beschreiben Maschinentypen mit einstellbaren Werten (Parameter), Formeln, Preis und Bauteilen für das 3D-Modell. Assets nutzen sie über „+ Asset“ → Quelle.</p>
      <button type="button" class="btn accent" data-action="new">+ Vorlage</button>
    </div>
    <div class="list">
      ${c.templates.map((v) => `
        <button type="button" class="list-row" data-action="edit" data-id="${esc(v.id)}">
          <span class="grow"><strong>${esc(v.name)}</strong><br />
            <span class="muted small">${v.params.length} Parameter · ${v.formulas.length} Formeln${used(v.id) ? ` · in ${used(v.id)} Assets verwendet` : ''}${v.description ? ` · ${esc(v.description)}` : ''}</span></span>
          <span class="muted">›</span>
        </button>`).join('') || '<p class="muted">Noch keine Vorlagen. Tipp: Lege eine mit dem Beispiel an, dann siehst du, wie es geht.</p>'}
    </div>`;

  onAction(panel, {
    new: () => newTemplateDialog(c),
    edit: (el) => navigate(templateHref(el.dataset.id!).slice(1)),
  });
}

function newTemplateDialog(c: Catalog): void {
  openDialog({
    title: 'Neue Vorlage',
    submitLabel: 'Anlegen',
    body: `
      <label>Name <input name="name" required autofocus /></label>
      <label>Start
        <select name="start">
          <option value="beispiel">Mit Beispiel (Rollentransporteur: Parameter, Formeln, Preis, Bauteile)</option>
          <option value="leer">Leer</option>
        </select></label>`,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const name = String(d.get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen eingeben.');
      if (c.templates.some((t) => t.name.toLowerCase() === name.toLowerCase())) fail('Eine Vorlage mit diesem Namen gibt es schon.');
      const now = Date.now();
      const base = d.get('start') === 'beispiel' ? exampleVorlage() : { description: '', params: [], formulas: [], priceExpr: '' };
      const v: Vorlage = { id: newId('vorlage'), name, ...base, createdAt: now, updatedAt: now };
      await saveTemplate(v);
      navigate(templateHref(v.id).slice(1));
    },
  });
}
