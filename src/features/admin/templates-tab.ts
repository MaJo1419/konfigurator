import { navigate } from '@/core/router';
import { newId, saveTemplate, type Catalog } from '@/data/catalog-repo';
import { RT_ID, rtVorlage } from '@/domain/rt-vorlage';
import { exampleVorlage, type Vorlage } from '@/domain/templates';
import { fail, openDialog } from '@/ui/dialog';
import { esc, onAction, toast } from '@/ui/dom';

export const templateHref = (id: string) => `#/admin/vorlage?id=${encodeURIComponent(id)}`;

/** Admin-Reiter „Vorlagen“: Liste der Vorlagen aus dem Baukasten */
export function renderTemplatesTab(panel: HTMLElement, c: Catalog): void {
  const used = (id: string) => c.assets.filter((a) => a.parametric?.template === id).length;
  panel.innerHTML = `
    <div class="toolbar">
      <p class="grow muted small">Vorlagen beschreiben Maschinentypen mit einstellbaren Werten (Parameter), Formeln, Preis und Bauteilen für das 3D-Modell. Assets nutzen sie über „+ Asset“ → Quelle.</p>
      <button type="button" class="btn accent" data-action="new">+ Vorlage</button>
    </div>
    ${c.templates.some((t) => t.id === RT_ID) ? '' : `<div class="card note">
      <p><strong>Rollentransporteur in den Baukasten übernehmen</strong><br />
        <span class="muted small">Der Rollentransporteur ist noch fest programmiert. Nach der Übernahme ist er eine Vorlage wie jede andere und lässt sich hier ändern (Parameter, Formeln, Preis, Bauteile).
        Alle Rollentransporteur-Assets${used(RT_ID) ? ` (${used(RT_ID)})` : ''} nutzen dann die Vorlage. Ihre Werte, Bereiche und Preise bleiben erhalten. Rückgängig: Vorlage löschen.</span></p>
      <button type="button" class="btn" data-action="take-rt">Rollentransporteur übernehmen</button>
    </div>`}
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
    'take-rt': async (el) => {
      (el as HTMLButtonElement).disabled = true;
      const now = Date.now();
      try {
        await saveTemplate({ ...rtVorlage(), createdAt: now, updatedAt: now });
        navigate(templateHref(RT_ID).slice(1));
      } catch (e) {
        (el as HTMLButtonElement).disabled = false;
        toast(`Nicht übernommen: ${e instanceof Error ? e.message : String(e)}`, 'err');
      }
    },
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
