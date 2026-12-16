import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { deleteCategory, deleteType, renameCategory, renameType, saveCategory, saveType } from '@/data/catalog-repo';
import { CODE_PATTERN, GROUP_CATEGORY, normalizeCode, sameCode, type AssetType, type Category } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, num, onAction, toast } from '@/ui/dom';
import { getGlobalColors } from '@/ui/color-picker';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

/** Kategorien (erster Teil der ID) und Typen (zweiter Teil der ID). */
export function renderCategoriesTab(panel: HTMLElement, c: Catalog): void {
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Die ID einer Maschine setzt sich zusammen aus <strong>Nummer-Kurzzeichen-Maschinenname-Werkzeugwechselseite</strong>, z. B. 00001-ZD-VM10-WWR. Die Nummer läuft über alle Maschinen fort und wird automatisch vergeben.</p>
      <button type="button" class="btn accent" data-action="new-cat">+ Kategorie</button>
    </div>
    <div class="cat-list" data-sort-list>
      ${c.categories.map((cat) => {
        const types = c.types.filter((t) => t.category === cat.code);
        return `
        <div class="card cat" data-code="${esc(cat.code)}">
          <div class="row">
            ${dragHandleHtml(`Kategorie ${esc(cat.name)} verschieben`)}
            <span class="code">${esc(cat.code)}</span>
            ${cat.color ? `<span class="cat-dot" style="background:${esc(cat.color)}"></span>` : ''}<strong class="grow">${esc(cat.name)}</strong>
            <button type="button" class="btn" data-action="edit-cat" data-id="${esc(cat.code)}">Bearbeiten</button>
          </div>
          <div class="chips">
            ${types.map((t) => `<button type="button" class="chip" data-action="edit-type" data-id="${esc(t.id)}"><span class="code">${esc(t.code)}</span> ${esc(t.name)}</button>`).join('')}
            <button type="button" class="chip add" data-action="new-type" data-id="${esc(cat.code)}">+ Maschinenart</button>
          </div>
        </div>`;
      }).join('') || '<p class="muted">Noch keine Kategorien.</p>'}
    </div>`;

  // Reihenfolge der Kategorien per Ziehen
  makeSortable(panel.querySelector<HTMLElement>('[data-sort-list]')!, {
    item: '.cat',
    onChange: async (cards) => {
      const byCode = new Map(c.categories.map((x) => [x.code, x]));
      try {
        await Promise.all(cards.map((el, i) => {
          const cat = byCode.get(el.dataset.code!);
          return cat && cat.sort !== (i + 1) * 10 ? saveCategory({ ...cat, sort: (i + 1) * 10 }) : undefined;
        }));
        toast('Reihenfolge gespeichert');
      } catch (e) { toast(`Reihenfolge nicht gespeichert: ${errorText(e)}`, 'err'); }
    },
  });

  onAction(panel, {
    'new-cat': () => categoryDialog(c, null),
    'edit-cat': (el) => categoryDialog(c, c.categories.find((x) => x.code === el.dataset.id) ?? null),
    'new-type': (el) => typeDialog(c, el.dataset.id!, null),
    'edit-type': (el) => {
      const t = c.types.find((x) => x.id === el.dataset.id);
      if (t) typeDialog(c, t.category, t);
    },
  });
}

function categoryDialog(c: Catalog, cat: Category | null): void {
  const isMg = cat?.code === GROUP_CATEGORY;
  const dlg = openDialog({
    title: cat ? `Kategorie ${cat.code}` : 'Neue Kategorie',
    body: `
      <label>Kürzel (1–6 Zeichen, Teil der ID)
        <input name="code" value="${esc(cat?.code ?? '')}" ${isMg ? 'readonly' : ''} maxlength="6" placeholder="z. B. MT" required />
      </label>
      <label>Bezeichnung <input name="name" value="${esc(cat?.name ?? '')}" required /></label>
      <label>Farbe in der Maschinen-Auswahl <input type="hidden" name="color" value="${esc(cat?.color ?? '')}" /></label>
      <div class="swatches cat-swatches" data-cat-sw>
        ${getGlobalColors().map(({ c, name }) => `<button type="button" class="${c === cat?.color ? 'on' : ''}" data-cp="${c}" style="--c:${c}" title="${esc(name || c)}" aria-label="${esc(name || c)}"></button>`).join('')}
        <button type="button" class="btn" data-cp="">Standard</button>
      </div>
      <label>Reihenfolge <input name="sort" type="number" inputmode="numeric" value="${cat?.sort ?? (c.categories.length + 1) * 10}" /></label>
      ${isMg ? '<p class="muted small">Das Kürzel MG der Maschinengruppen ist fest.</p>' : cat ? '<p class="muted small">Wird das Kürzel geändert, werden alle Maschinenarten und Maschinen dieser Kategorie automatisch mit umgestellt.</p>' : ''}`,
    danger: cat && !isMg ? {
      label: 'Löschen',
      onClick: async () => {
        if (c.types.some((t) => t.category === cat.code)) fail('Bitte zuerst alle Maschinenarten dieser Kategorie löschen.');
        await deleteCategory(cat.code);
      },
    } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const code = isMg ? GROUP_CATEGORY : normalizeCode(String(d.get('code')));
      const name = String(d.get('name')).trim();
      if (!CODE_PATTERN.test(code)) fail('Kürzel: 1–6 Buchstaben oder Ziffern.');
      if (!name) fail('Bitte eine Bezeichnung eingeben.');
      if (code !== cat?.code && (sameCode(code, GROUP_CATEGORY) || c.categories.some((x) => x.code !== cat?.code && sameCode(x.code, code)))) fail(`Kürzel ${code} gibt es schon.`);
      const color = String(d.get('color') ?? '').trim();
      const next: Category = { code, name, sort: num(d.get('sort')), ...(color ? { color } : {}) };
      if (cat && code !== cat.code) {
        await renameCategory(cat.code, next, c);
        toast(`Kürzel ${cat.code} → ${code} geändert`);
      } else await saveCategory(next);
    },
  });
  dlg.querySelector('[data-cat-sw]')?.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cp]');
    if (!b) return;
    dlg.querySelector<HTMLInputElement>('input[name="color"]')!.value = b.dataset.cp ?? '';
    dlg.querySelectorAll('[data-cat-sw] [data-cp]').forEach((x) => x.classList.toggle('on', x === b && !!b.dataset.cp));
  });
}

function typeDialog(c: Catalog, category: string, t: AssetType | null): void {
  const used = t ? c.assets.filter((a) => a.category === t.category && a.type === t.code).length : 0;
  openDialog({
    title: t ? `Maschinenart ${t.id}` : `Neue Maschinenart in ${category}`,
    body: `
      <label>Kürzel (1–6 Zeichen)
        <input name="code" value="${esc(t?.code ?? '')}" maxlength="6" placeholder="z. B. PS" required />
      </label>
      <label>Bezeichnung <input name="name" value="${esc(t?.name ?? '')}" placeholder="z. B. Profilspaner" required /></label>
      ${t ? `<p class="muted small">${used} Maschine(n) gehören zu dieser Maschinenart. Wird das Kürzel geändert, werden sie automatisch mit umgestellt.</p>
        <p class="muted small">NGO-Vorlage: ${t.ngos?.length ?? 0} NGO-Art(en). Bearbeiten im Reiter „NGO-Vorlagen“.</p>` : ''}`,
    danger: t ? {
      label: 'Löschen',
      onClick: async () => {
        if (used) fail('Zu dieser Maschinenart gibt es noch Maschinen.');
        await deleteType(t.id);
      },
    } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const code = normalizeCode(String(d.get('code')));
      const name = String(d.get('name')).trim();
      if (!CODE_PATTERN.test(code)) fail('Kürzel: 1–6 Buchstaben oder Ziffern.');
      if (!name) fail('Bitte eine Bezeichnung eingeben.');
      const id = `${category}-${code}`;
      if (id !== t?.id && c.types.some((x) => x.id !== t?.id && x.category === category && sameCode(x.code, code))) fail(`Maschinenart ${id} gibt es schon.`);
      const next: AssetType = { ...(t ?? {}), id, category, code, name, ...(t ? {} : { ngos: [] }) };
      if (t && code !== t.code) {
        await renameType(t, next, c);
        toast(`Kürzel ${t.code} → ${code} geändert`);
      } else await saveType(next);
    },
  });
}
