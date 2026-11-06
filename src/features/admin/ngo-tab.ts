import type { Catalog } from '@/data/catalog-repo';
import { deleteNgo, newId, saveNgo } from '@/data/catalog-repo';
import { choiceKey, formatEuro, kennung, type Ngo, type NgoChoice } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, num, onAction } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

const KIND_LABEL = { choice: 'Auswahlliste', bool: 'Ja / Nein', number: 'Zahl' } as const;

function summary(n: Ngo): string {
  if (n.kind === 'choice') return `${n.choices.length} Auswahlmöglichkeiten`;
  if (n.kind === 'bool') return `Aufpreis ${formatEuro(n.surcharge)}`;
  return `${formatEuro(n.unitPrice)} je ${n.unit || 'Stück'}`;
}

/** NGO = nicht grafische Optionen, die Assets zugeordnet und im Konfigurator gewählt werden. */
export function renderNgoTab(panel: HTMLElement, c: Catalog): void {
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Nicht grafische Optionen, z. B. Motorisierung. Zuordnen kannst du sie beim jeweiligen Asset.</p>
      <button type="button" class="btn accent" data-action="new">+ NGO</button>
    </div>
    <div class="list">
      ${c.ngos.map((n) => {
        const used = c.assets.filter((a) => a.ngoIds.includes(n.id)).length;
        return `
        <button type="button" class="list-row" data-action="edit" data-id="${esc(n.id)}">
          <strong class="grow">${esc(n.name)}</strong>
          <span class="muted">${KIND_LABEL[n.kind]} · ${esc(summary(n))} · ${used} Asset(s)</span>
        </button>`;
      }).join('') || '<p class="muted">Noch keine NGO angelegt.</p>'}
    </div>`;
  onAction(panel, {
    new: () => ngoDialog(c, null),
    edit: (el) => ngoDialog(c, c.ngos.find((n) => n.id === el.dataset.id) ?? null),
  });
}

function choiceRow(ch?: NgoChoice): string {
  const label = ch?.label ?? '';
  const surcharge = ch?.surcharge ?? 0;
  return `<div class="choice-row sortable">
    ${dragHandleHtml('Eintrag verschieben')}
    <input type="hidden" name="ch-id" value="${esc(ch ? choiceKey(ch) : '')}" />
    <input name="ch-label" value="${esc(label)}" placeholder="Bezeichnung, z. B. 5,5 kW" aria-label="Bezeichnung" />
    <input name="ch-price" type="number" inputmode="decimal" step="any" value="${surcharge}" aria-label="Aufpreis in €" />
    <button type="button" class="icon-btn" data-remove aria-label="Zeile entfernen">✕</button>
  </div>`;
}

function ngoDialog(c: Catalog, n: Ngo | null): void {
  const kind = n?.kind ?? 'choice';
  const dlg = openDialog({
    title: n ? 'NGO bearbeiten' : 'Neue NGO',
    wide: true,
    body: `
      <label>Bezeichnung <input name="name" value="${esc(n?.name ?? '')}" placeholder="z. B. Motorisierung" required /></label>
      <label>Art
        <select name="kind">
          ${(['choice', 'bool', 'number'] as const).map((k) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}
        </select>
      </label>
      <fieldset data-kind="choice">
        <legend>Auswahlmöglichkeiten und Aufpreis in €</legend>
        <p class="muted small">Die erste Zeile ist die Standardauswahl. Reihenfolge: am Griff ⠿ ziehen. Welche Einträge ein Asset anbietet, legst du beim Asset fest.</p>
        <div class="choices">${(n?.kind === 'choice' ? n.choices : [{ label: '', surcharge: 0 }]).map((ch) => choiceRow(ch.label ? ch : undefined)).join('')}</div>
        <button type="button" class="btn" data-add-choice>+ Auswahl</button>
      </fieldset>
      <fieldset data-kind="bool">
        <legend>Aufpreis bei „Ja“</legend>
        <label>Aufpreis in € <input name="surcharge" type="number" inputmode="decimal" step="any" value="${n?.kind === 'bool' ? n.surcharge : 0}" /></label>
      </fieldset>
      <fieldset data-kind="number">
        <legend>Zahl mit Preis je Einheit</legend>
        <div class="grid2">
          <label>Einheit <input name="unit" value="${esc(n?.kind === 'number' ? n.unit ?? '' : '')}" placeholder="z. B. m" /></label>
          <label>Preis je Einheit in € <input name="unitPrice" type="number" inputmode="decimal" step="any" value="${n?.kind === 'number' ? n.unitPrice : 0}" /></label>
          <label>Minimum <input name="min" type="number" inputmode="decimal" step="any" value="${n?.kind === 'number' ? n.min ?? '' : ''}" /></label>
          <label>Maximum <input name="max" type="number" inputmode="decimal" step="any" value="${n?.kind === 'number' ? n.max ?? '' : ''}" /></label>
          <label>Standardwert <input name="default" type="number" inputmode="decimal" step="any" value="${n?.kind === 'number' ? n.default ?? '' : ''}" /></label>
        </div>
      </fieldset>`,
    danger: n ? {
      label: 'Löschen',
      onClick: async () => {
        const used = c.assets.filter((a) => a.ngoIds.includes(n.id)).map((a) => kennung(a));
        if (used.length) fail(`NGO ist noch zugeordnet: ${used.join(', ')}`);
        await deleteNgo(n.id);
      },
    } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const name = String(d.get('name')).trim();
      if (!name) fail('Bitte eine Bezeichnung eingeben.');
      const id = n?.id ?? newId('ngo');
      const k = String(d.get('kind'));
      const optNum = (key: string) => (String(d.get(key) ?? '').trim() === '' ? undefined : num(d.get(key)));
      let ngo: Ngo;
      if (k === 'choice') {
        const ids = d.getAll('ch-id').map(String);
        const labels = d.getAll('ch-label').map((v) => String(v).trim());
        const prices = d.getAll('ch-price').map(num);
        const choices = labels
          .map((label, i) => ({ id: ids[i] || newId('opt'), label, surcharge: prices[i] ?? 0 }))
          .filter((x) => x.label);
        if (!choices.length) fail('Bitte mindestens eine Auswahlmöglichkeit eintragen.');
        if (new Set(choices.map((x) => x.label)).size !== choices.length) fail('Jede Auswahl braucht eine eigene Bezeichnung.');
        ngo = { id, name, kind: 'choice', choices };
      } else if (k === 'bool') {
        ngo = { id, name, kind: 'bool', surcharge: num(d.get('surcharge')) };
      } else {
        ngo = { id, name, kind: 'number', unit: String(d.get('unit')).trim() || undefined, unitPrice: num(d.get('unitPrice')),
          min: optNum('min'), max: optNum('max'), default: optNum('default') };
      }
      await saveNgo(ngo);
    },
  });

  const kindSel = dlg.querySelector<HTMLSelectElement>('[name=kind]')!;
  const sync = () => dlg.querySelectorAll<HTMLElement>('fieldset[data-kind]').forEach((f) => { f.hidden = f.dataset.kind !== kindSel.value; });
  kindSel.addEventListener('change', sync);
  sync();
  const choices = dlg.querySelector<HTMLElement>('.choices')!;
  dlg.querySelector('[data-add-choice]')!.addEventListener('click', () => choices.insertAdjacentHTML('beforeend', choiceRow()));
  makeSortable(choices, { item: '.choice-row' });
  choices.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('[data-remove]');
    if (b && choices.children.length > 1) b.parentElement!.remove();
  });
}
