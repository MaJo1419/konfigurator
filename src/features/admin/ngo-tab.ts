import type { Catalog } from '@/data/catalog-repo';
import { deleteNgo, newId, saveNgo } from '@/data/catalog-repo';
import { choiceKey, formatEuro, kennung, type Ngo, type NgoChoice } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, num, onAction } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

const KIND_LABEL = { choice: 'Liste (z. B. Motoren)', bool: 'Ja / Nein', number: 'Zahl' } as const;

function summary(n: Ngo): string {
  if (n.kind === 'choice') {
    const std = n.choices.filter((ch) => ch.isDefault).length;
    return `${n.choices.length} Einträge${std ? ` · ${std} Standard` : ''}`;
  }
  if (n.kind === 'bool') return `Aufpreis ${formatEuro(n.surcharge)}`;
  return `${formatEuro(n.unitPrice)} je ${n.unit || 'Stück'}`;
}

/** NGO = nicht grafische Optionen. Je NGO-Art eine globale Liste; zugewiesen wird beim jeweiligen Asset. */
export function renderNgoTab(panel: HTMLElement, c: Catalog): void {
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">NGO-Arten, z. B. „Motoren“, mit einer gemeinsamen Liste für alle Maschinen. Welche Einträge eine Maschine bekommt, legst du bei der Maschine im Reiter „Optionen (NGO)“ fest.</p>
      <button type="button" class="btn accent" data-action="new">+ NGO-Art</button>
    </div>
    <div class="list">
      ${c.ngos.map((n) => {
        const used = c.assets.filter((a) => a.ngoIds.includes(n.id)).length;
        return `
        <button type="button" class="list-row" data-action="edit" data-id="${esc(n.id)}">
          <strong class="grow">${esc(n.name)}</strong>
          <span class="muted">${KIND_LABEL[n.kind]} · ${esc(summary(n))} · bei ${used} Maschine(n)</span>
        </button>`;
      }).join('') || '<p class="muted">Noch keine NGO-Art angelegt.</p>'}
    </div>`;
  onAction(panel, {
    new: () => ngoDialog(c, null),
    edit: (el) => ngoDialog(c, c.ngos.find((n) => n.id === el.dataset.id) ?? null),
  });
}

/** Wie viele Maschinen bieten diesen Eintrag an? */
function usage(c: Catalog, ngoId: string, key: string): string[] {
  return c.assets
    .filter((a) => a.ngoIds.includes(ngoId) && (!a.ngoChoices?.[ngoId] || a.ngoChoices[ngoId].includes(key)))
    .map((a) => kennung(a));
}

function choiceRow(c: Catalog, ngoId: string | null, ch?: NgoChoice): string {
  const key = ch ? choiceKey(ch) : '';
  const used = ngoId && key ? usage(c, ngoId, key) : [];
  return `<div class="entry-row sortable" data-entry>
    ${dragHandleHtml('Eintrag verschieben')}
    <input type="hidden" data-f="id" value="${esc(ch?.id ?? (ch && ngoId ? key : ''))}" />
    <label class="entry-std" title="Standard: wird bei der Maschine vorausgewählt"><input type="checkbox" data-f="std" ${ch?.isDefault ? 'checked' : ''} /><span>Standard</span></label>
    <textarea data-f="label" rows="2" placeholder="Text fürs Angebot (Enter = neue Zeile)" aria-label="Bezeichnung (kommt ins Angebot)">${esc(ch?.label ?? '')}</textarea>
    <textarea data-f="info" rows="2" placeholder="Nur zur Info, kommt nicht ins Angebot" aria-label="Info (intern)">${esc(ch?.info ?? '')}</textarea>
    <label class="entry-price"><input data-f="price" type="number" inputmode="decimal" step="any" value="${ch?.surcharge ?? 0}" aria-label="Preis in €" /><span>€</span></label>
    <span class="entry-used muted small" title="${esc(used.join('\n'))}" data-used="${used.length}">${used.length ? `bei ${used.length} Masch.` : 'nicht zugewiesen'}</span>
    <span class="entry-btns">
      <button type="button" class="icon-btn" data-copy aria-label="Eintrag kopieren (z. B. gleicher Motor, anderer Preis)" title="Kopieren (gleiche Bezeichnung, anderer Preis)">⧉</button>
      <button type="button" class="icon-btn" data-remove aria-label="Eintrag entfernen" title="Entfernen">✕</button>
    </span>
  </div>`;
}

function ngoDialog(c: Catalog, n: Ngo | null): void {
  const kind = n?.kind ?? 'choice';
  const dlg = openDialog({
    title: n ? `NGO-Art „${n.name}“` : 'Neue NGO-Art',
    wide: true,
    body: `
      <label>Name der NGO-Art <input name="name" value="${esc(n?.name ?? '')}" placeholder="z. B. Motoren" required /></label>
      <label>Typ
        <select name="kind">
          ${(['choice', 'bool', 'number'] as const).map((k) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}
        </select>
      </label>
      <fieldset data-kind="choice">
        <legend>Einträge (gilt für alle Maschinen)</legend>
        <p class="muted small"><strong>Bezeichnung</strong> kommt ins Angebot, Enter macht eine neue Zeile. <strong>Info</strong> ist nur für dich und kommt nie ins Angebot.
          Gleiche Bezeichnung mit anderem Preis: Eintrag mit ⧉ kopieren und Preis ändern. <strong>Standard</strong> wird bei der Maschine vorausgewählt (meist 0,00 €).</p>
        <div class="entry-tools">
          <input type="search" class="grow" placeholder="Einträge durchsuchen (Bezeichnung oder Info)" aria-label="Einträge durchsuchen" data-entry-search />
          <span class="muted small" data-entry-count></span>
        </div>
        <div class="entry-head" aria-hidden="true"><span></span><span>Standard</span><span>Bezeichnung (Angebot)</span><span>Info (intern)</span><span>Preis</span><span>Verwendet</span><span></span></div>
        <div class="choices">${(n?.kind === 'choice' && n.choices.length ? n.choices : [undefined]).map((ch) => choiceRow(c, n?.id ?? null, ch)).join('')}</div>
        <button type="button" class="btn" data-add-choice>+ Eintrag</button>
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
        if (used.length) fail(`Diese NGO-Art ist noch bei ${used.length} Maschine(n) zugewiesen: ${used.join(', ')}`);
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
        const choices: NgoChoice[] = [...form.querySelectorAll<HTMLElement>('[data-entry]')].map((row) => {
          const f = (k: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${k}"]`)!;
          const label = f('label').value.replace(/\s+$/, '').replace(/^\s*\n/, '');
          const info = f('info').value.trim();
          return {
            id: f('id').value || newId('opt'), label, surcharge: num(f('price').value),
            ...(info ? { info } : {}), ...((f('std') as HTMLInputElement).checked ? { isDefault: true } : {}),
          };
        }).filter((x) => x.label.trim());
        if (!choices.length) fail('Bitte mindestens einen Eintrag mit Bezeichnung eintragen.');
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
  const search = dlg.querySelector<HTMLInputElement>('[data-entry-search]')!;
  const countEl = dlg.querySelector<HTMLElement>('[data-entry-count]')!;
  const grow = (t: HTMLTextAreaElement) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
  const filter = () => {
    const q = search.value.trim().toLowerCase();
    const rows = [...choices.querySelectorAll<HTMLElement>('[data-entry]')];
    let shown = 0;
    for (const r of rows) {
      const text = [...r.querySelectorAll('textarea')].map((t) => t.value).join(' ').toLowerCase();
      r.hidden = !!q && !text.includes(q);
      if (!r.hidden) shown++;
    }
    countEl.textContent = q ? `${shown} von ${rows.length} Einträgen` : `${rows.length} Einträge`;
  };
  const add = (html: string, after?: Element) => {
    if (after) after.insertAdjacentHTML('afterend', html); else choices.insertAdjacentHTML('beforeend', html);
    const row = (after ? after.nextElementSibling : choices.lastElementChild) as HTMLElement;
    row.querySelectorAll('textarea').forEach(grow);
    filter();
    return row;
  };
  dlg.querySelector('[data-add-choice]')!.addEventListener('click', () => {
    search.value = '';
    add(choiceRow(c, null)).querySelector<HTMLTextAreaElement>('[data-f="label"]')!.focus();
  });
  makeSortable(choices, { item: '.entry-row' });
  choices.addEventListener('input', (e) => { if (e.target instanceof HTMLTextAreaElement) grow(e.target); });
  choices.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const row = t.closest<HTMLElement>('[data-entry]');
    if (!row) return;
    if (t.closest('[data-copy]')) {
      const val = (k: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${k}"]`)!.value;
      const copy = add(choiceRow(c, null, { label: val('label'), info: val('info'), surcharge: num(val('price')) }), row);
      copy.querySelector<HTMLInputElement>('[data-f="price"]')!.select();
      return;
    }
    if (t.closest('[data-remove]')) {
      const used = Number(row.querySelector<HTMLElement>('[data-used]')!.dataset.used);
      if (used && !confirm(`Dieser Eintrag ist bei ${used} Maschine(n) zugewiesen und wird dort entfernt (erst beim Speichern). Trotzdem entfernen?`)) return;
      if (choices.querySelectorAll('[data-entry]').length > 1) row.remove();
      else row.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input[data-f="price"]').forEach((x) => { x.value = x.type === 'number' ? '0' : ''; });
      filter();
    }
  });
  search.addEventListener('input', filter);
  // Textfelder an den Inhalt anpassen, sobald das Fenster sichtbar ist
  requestAnimationFrame(() => choices.querySelectorAll('textarea').forEach(grow));
  filter();
}
