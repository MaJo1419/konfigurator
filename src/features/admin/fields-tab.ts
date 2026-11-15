import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { deleteField, saveField } from '@/data/catalog-repo';
import type { FieldDef } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, num, onAction, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

/** Zusätzliche Infofelder für alle Assets (Gewicht, Schmierstellen …). */
export function renderFieldsTab(panel: HTMLElement, c: Catalog): void {
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Beschreibung und Preis hat jedes Asset immer. Hier legst du weitere Felder an. Reihenfolge: am Griff ⠿ ziehen.</p>
      <button type="button" class="btn accent" data-action="new">+ Infofeld</button>
    </div>
    <div class="list" data-sort-list>
      ${c.fields.map((f) => `
        <div class="sort-row" data-key="${esc(f.key)}">
        ${dragHandleHtml(`${esc(f.label)} verschieben`)}
        <button type="button" class="list-row" data-action="edit" data-id="${esc(f.key)}">
          <strong class="grow">${esc(f.label)}</strong>
          <span class="muted">${f.type === 'number' ? 'Zahl' : 'Text'}${f.unit ? ` · ${esc(f.unit)}` : ''}${f.per ? ` · je ${esc(c.fields.find((x) => x.key === f.per)?.label ?? '?')}` : ''}</span>
        </button></div>`).join('') || '<p class="muted">Noch keine Infofelder.</p>'}
    </div>`;
  // Reihenfolge per Ziehen: neue Positionen 10, 20, 30 … speichern
  makeSortable(panel.querySelector<HTMLElement>('[data-sort-list]')!, {
    item: '.sort-row',
    onChange: async (rows) => {
      const byKey = new Map(c.fields.map((f) => [f.key, f]));
      try {
        await Promise.all(rows.map((r, i) => {
          const f = byKey.get(r.dataset.key!);
          return f && f.sort !== (i + 1) * 10 ? saveField({ ...f, sort: (i + 1) * 10 }) : undefined;
        }));
        toast('Reihenfolge gespeichert');
      } catch (e) { toast(`Reihenfolge nicht gespeichert: ${errorText(e)}`, 'err'); }
    },
  });
  onAction(panel, {
    new: () => fieldDialog(c, null),
    edit: (el) => fieldDialog(c, c.fields.find((f) => f.key === el.dataset.id) ?? null),
  });
}

function slug(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function fieldDialog(c: Catalog, f: FieldDef | null): void {
  openDialog({
    title: f ? 'Infofeld bearbeiten' : 'Neues Infofeld',
    body: `
      <label>Bezeichnung <input name="label" value="${esc(f?.label ?? '')}" placeholder="z. B. Anschlussleistung" required /></label>
      <label>Art
        <select name="type">
          <option value="number" ${f?.type !== 'text' ? 'selected' : ''}>Zahl</option>
          <option value="text" ${f?.type === 'text' ? 'selected' : ''}>Text</option>
        </select>
      </label>
      <label>Einheit (optional) <input name="unit" value="${esc(f?.unit ?? '')}" placeholder="z. B. kW" /></label>
      <label>Wert gilt je Stück von (optional)
        <select name="per">
          <option value="">– nein, Wert gilt einmal –</option>
          ${c.fields.filter((x) => x.type === 'number' && x.key !== f?.key && !x.per).map((x) => `<option value="${esc(x.key)}" ${f?.per === x.key ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}
        </select>
        <span class="muted small">Beispiel: „Motorleistung“ je „Anzahl Motoren“. Dann trägst du 200 (kW je Motor) und 2 (Motoren) ein; die Liste im Angebot zeigt Anzahl, je Motor und gesamt (400).</span>
      </label>
      <label>Reihenfolge <input name="sort" type="number" inputmode="numeric" value="${f?.sort ?? (c.fields.length + 1) * 10}" /></label>`,
    danger: f ? { label: 'Löschen', onClick: () => deleteField(f.key) } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const label = String(d.get('label')).trim();
      if (!label) fail('Bitte eine Bezeichnung eingeben.');
      const key = f?.key ?? slug(label);
      if (!key) fail('Bezeichnung ungültig.');
      if (!f && c.fields.some((x) => x.key === key)) fail('Ein Feld mit dieser Bezeichnung gibt es schon.');
      await saveField({
        key, label, type: d.get('type') === 'text' ? 'text' : 'number',
        unit: String(d.get('unit')).trim() || undefined, sort: num(d.get('sort')),
        ...(d.get('type') !== 'text' && String(d.get('per') ?? '') ? { per: String(d.get('per')) } : {}),
      });
    },
  });
}
