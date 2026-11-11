import type { Catalog } from '@/data/catalog-repo';
import { deleteLineField, saveLineField } from '@/data/catalog-repo';
import { FIXED_LINE_FIELDS, type LineFieldDef, type LineFieldType } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, onAction, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

const TYPE_TEXT: Record<LineFieldType, string> = { text: 'Freitext', number: 'Zahl', select: 'Dropdown' };

/**
 * 0.084 Linien-Info Designer: welche Felder die Linien-Infos einer Anlage haben.
 * Die festen Felder sind immer da; eigene Felder (TSM, TPM, TSE …) kommen dahinter,
 * im Linien-Infos-Dialog und als Spalten in der Anlagenübersicht.
 */
export function renderLineFieldsTab(panel: HTMLElement, c: Catalog): void {
  const fields = c.lineFields;
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Diese Felder werden bei jeder Anlage unter <b>ℹ Linien-Infos</b> ausgefüllt und sind die Spalten der Anlagenübersicht. Eigene Felder: am Griff ⠿ ziehen zum Sortieren.</p>
      <button type="button" class="btn accent" data-action="new">+ Linien-Feld</button>
    </div>
    <h3>Feste Felder</h3>
    <div class="list">
      ${FIXED_LINE_FIELDS.map((f) => `
        <div class="list-row fixed-row">
          <strong class="grow">${esc(f.label)}</strong>
          <span class="muted">${f.key === 'ww' ? 'WWR / WWL' : TYPE_TEXT[f.type]}${f.unit ? ` · ${esc(f.unit)}` : ''} · fest</span>
        </div>`).join('')}
    </div>
    <h3>Eigene Felder</h3>
    <div class="list" data-sort-list>
      ${fields.map((f) => `
        <div class="sort-row" data-key="${esc(f.key)}">
        ${dragHandleHtml(`${esc(f.label)} verschieben`)}
        <button type="button" class="list-row" data-action="edit" data-id="${esc(f.key)}">
          <strong class="grow">${esc(f.label)}</strong>
          <span class="muted">${typeInfo(f)}</span>
        </button></div>`).join('') || '<p class="muted">Noch keine eigenen Felder. Oben mit „+ Linien-Feld“ anlegen.</p>'}
    </div>`;
  makeSortable(panel.querySelector<HTMLElement>('[data-sort-list]')!, {
    item: '.sort-row',
    onChange: async (rows) => {
      const byKey = new Map(fields.map((f) => [f.key, f]));
      try {
        await Promise.all(rows.map((r, i) => {
          const f = byKey.get(r.dataset.key!);
          return f && f.sort !== (i + 1) * 10 ? saveLineField({ ...f, sort: (i + 1) * 10 }) : undefined;
        }));
        toast('Reihenfolge gespeichert');
      } catch (e) { toast(`Reihenfolge nicht gespeichert: ${(e as Error).message}`, 'err'); }
    },
  });
  onAction(panel, {
    new: () => lineFieldDialog(c, null),
    edit: (el) => lineFieldDialog(c, fields.find((f) => f.key === el.dataset.id) ?? null),
  });
}

function typeInfo(f: LineFieldDef): string {
  if (f.type === 'select') {
    const n = f.options?.length ?? 0;
    return n ? `Dropdown · ${n} Wert${n === 1 ? '' : 'e'}` : '<span class="err">Dropdown · noch keine Werte</span>';
  }
  return `${TYPE_TEXT[f.type]}${f.unit ? ` · ${esc(f.unit)}` : ''}`;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function lineFieldDialog(c: Catalog, f: LineFieldDef | null): void {
  const type = f?.type ?? 'select';
  const opt = (v: LineFieldType) => `<option value="${v}" ${type === v ? 'selected' : ''}>${TYPE_TEXT[v]}</option>`;
  const dlg = openDialog({
    title: f ? `Linien-Feld „${f.label}“` : 'Neues Linien-Feld',
    body: `
      <label>Bezeichnung <input name="label" value="${esc(f?.label ?? '')}" required autocomplete="off" /></label>
      <label>Was wird eingetragen?
        <select name="type">${opt('select')}${opt('text')}${opt('number')}</select>
      </label>
      <label data-for="number">Einheit (optional) <input name="unit" value="${esc(f?.unit ?? '')}" autocomplete="off" /></label>
      <label data-for="select">Auswahlwerte – ein Wert pro Zeile
        <textarea name="options" rows="8">${esc((f?.options ?? []).join('\n'))}</textarea>
      </label>
      <p class="muted small" data-for="select">Die Reihenfolge hier ist die Reihenfolge im Dropdown. Wird ein Wert entfernt, behalten Anlagen, die ihn schon haben, ihn trotzdem.</p>
      ${f ? '<p class="muted small">Löschen: das Feld verschwindet aus Linien-Infos und Übersicht. Schon eingetragene Werte bleiben in den Anlagen gespeichert und sind wieder da, wenn ein Feld mit gleicher Bezeichnung neu angelegt wird.</p>' : ''}`,
    danger: f ? { label: 'Löschen', onClick: () => deleteLineField(f.key) } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const label = String(d.get('label') ?? '').trim();
      if (!label) fail('Bitte eine Bezeichnung eingeben.');
      const t = String(d.get('type')) as LineFieldType;
      const key = f?.key ?? slug(label);
      if (!key) fail('Bezeichnung ungültig.');
      if (!f && c.lineFields.some((x) => x.key === key)) fail('Ein Linien-Feld mit dieser Bezeichnung gibt es schon.');
      if (!f && FIXED_LINE_FIELDS.some((x) => slug(x.label) === key || slug(x.short) === key)) fail('Dieses Feld gibt es schon als festes Feld.');
      const next: LineFieldDef = { key, label, type: t, sort: f?.sort ?? ((c.lineFields.at(-1)?.sort ?? 0) + 10) };
      if (t === 'number') {
        const unit = String(d.get('unit') ?? '').trim();
        if (unit) next.unit = unit;
      }
      if (t === 'select') {
        const seen = new Set<string>();
        next.options = String(d.get('options') ?? '').split('\n').map((s) => s.trim())
          .filter((s) => s && !seen.has(s) && seen.add(s));
      }
      await saveLineField(next);
      toast('Linien-Feld gespeichert');
    },
  });
  const sel = dlg.querySelector<HTMLSelectElement>('select[name=type]')!;
  const sync = () => dlg.querySelectorAll<HTMLElement>('[data-for]').forEach((el) => { el.hidden = el.dataset.for !== sel.value; });
  sel.addEventListener('change', sync);
  sync();
  dlg.querySelector<HTMLInputElement>('input[name=label]')?.focus();
}
