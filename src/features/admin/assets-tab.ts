import { errorText } from '@/core/errors';
import { PA_FAMILY_ID } from '@/domain/generators';
import type { Catalog } from '@/data/catalog-repo';
import { normalizeKurz } from '@/domain/placement';
import { readRules } from './rules-section';
import { readPorts } from './ports-section';
import { createAsset, deleteAsset, deleteLegacyTemplate, legacyBaukasten, patchAsset } from '@/data/catalog-repo';
import { deleteAllModelFiles, deleteFile, FREE_BYTES, modelStorageUsage } from '@/data/model-storage';
import {
  GROUP_CATEGORY, WW_SEITEN, asWwSeite, basePrice, choiceKey, defaultChoice, firstLine, templateAssignment, assetNgos, bestTemplate, type NgoChoice, type NgoOwner, createsCycle, formatEuro, isGroup, kennung, type Asset, type Component, type Ngo,
} from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { dimsFieldsHtml, modelSectionHtml, readDims, readOrigin } from './model-section';
import { navigate } from '@/core/router';
import { esc, num, onAction, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';
import { stepLabel } from '@/domain/simulation/process';

/** 0.153 (Basti): sieht man in der Liste, ob bei einer Maschine eine Bearbeitung (Animation) angelegt ist */
function processBadge(a: Asset): string {
  const steps = a.process?.steps ?? [];
  if (!steps.length) return '<span class="proc-badge none" title="Keine Bearbeitung angelegt (Reiter „Bearbeitung“)">– keine Bearbeitung</span>';
  const names = steps.map((x) => stepLabel(x.kind)).join(', ');
  return `<span class="proc-badge" title="Bearbeitung: ${esc(names)}">🪚 ${steps.length} ${steps.length === 1 ? 'Funktion' : 'Funktionen'}</span>`;
}

/**
 * 0.127: Zustand der Liste über das Neuzeichnen hinweg (jede Katalog-Änderung zeichnet neu):
 * Bearbeiten entsperrt, Suche, Filter und das Feld, in dem gerade getippt wird.
 */
const listState: Record<'assets' | 'groups', { edit: boolean; q: string; f: string; p: string; focus: string | null }> = {
  assets: { edit: false, q: '', f: '', p: '', focus: null },
  groups: { edit: false, q: '', f: '', p: '', focus: null },
};

/** Eine Zeile im Bearbeiten-Modus: Name, Kurzzeichen, WW-Seite, Eigenpreis, Info direkt änderbar */
function editRowHtml(a: Asset, groups: boolean, sub: string): string {
  const id = esc(a.id);
  const f = (field: string) => `data-edit-id="${id}" data-edit-field="${field}"`;
  return `<div class="list-row edit-row" data-edit-row="${id}">
    <div class="edit-head"><strong>${esc(a.id)}</strong><span class="muted small">${sub}</span></div>
    <div class="edit-fields${groups ? ' group' : ''}">
      <label>Name<input ${f('name')} value="${esc(a.name)}" autocomplete="off" /></label>
      ${groups ? '' : `<label>Kurzzeichen<input ${f('kurz')} value="${esc(a.kurz ?? '')}" maxlength="6" autocomplete="off" /></label>
      <label>WW-Seite<select ${f('wwSeite')}><option value="">keine</option>${WW_SEITEN.map((w) => `<option value="${w.id}" ${a.wwSeite === w.id ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}</select></label>`}
      ${a.gen || groups ? '' : `<label>Eigenpreis €<input ${f('price')} type="number" inputmode="decimal" step="any" min="0" value="${a.price ?? 0}" /></label>`}
      <label class="edit-info">Info<textarea ${f('description')} rows="${Math.min(4, Math.max(1, (a.description ?? '').split('\n').length))}">${esc(a.description ?? '')}</textarea></label>
    </div>
  </div>`;
}

/** 0.127: ein Feld aus der Liste speichern (liest frisch und ändert nur dieses Feld) */
async function saveListField(id: string, field: string, raw: string, el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): Promise<void> {
  let value: unknown;
  if (field === 'name') { value = raw.trim(); if (!value) { toast('Der Name darf nicht leer sein.', 'err'); return; } }
  else if (field === 'kurz') { value = normalizeKurz(raw); if (!value) { toast('Kurzzeichen: nur Buchstaben, z. B. ZD.', 'err'); return; } el.value = String(value); }
  else if (field === 'wwSeite') value = asWwSeite(raw);
  else if (field === 'price') value = Math.max(0, num(raw.replace(',', '.')));
  else if (field === 'description') value = raw.trim();
  else return;
  el.classList.add('saving');
  try {
    await patchAsset(id, (a) => {
      const next = { ...a } as Record<string, unknown>;
      if (value === undefined) delete next[field]; else next[field] = value;
      return next as unknown as Asset;
    });
    toast('Gespeichert');
  } catch (e) {
    toast(`Speichern fehlgeschlagen: ${errorText(e)}`, 'err');
  } finally { el.classList.remove('saving'); }
}

/** Liste der Einzel-Assets bzw. Maschinengruppen (groups = true). */
export function renderAssetsTab(panel: HTMLElement, c: Catalog, groups: boolean): void {
  const st = listState[groups ? 'groups' : 'assets'];
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const items = c.assets.filter((a) => isGroup(a) === groups);
  const cats = c.categories.filter((x) => (x.code === GROUP_CATEGORY) === groups);
  const catName = new Map(c.categories.map((x) => [x.code, x.name]));
  const typeName = new Map(c.types.map((t) => [t.id, t.name]));

  panel.innerHTML = `
    <div class="toolbar">
      <input type="search" class="grow" placeholder="Suchen nach ID, Name, WWR/WWL oder Info" aria-label="Suchen" data-search />
      ${!groups && cats.length > 1 ? `<select data-filter aria-label="Kategorie"><option value="">Alle Kategorien</option>${cats.map((x) => `<option value="${esc(x.code)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
      ${groups ? '' : `<select data-proc-filter aria-label="Bearbeitung"><option value="">Bearbeitung: alle</option><option value="mit">mit Bearbeitung</option><option value="ohne">ohne Bearbeitung</option></select>`}
      ${groups ? '' : '<button type="button" class="btn" data-action="new-pa" title="Parametrisches Bauteil: Variablen und Elemente (Quader, Zylinder) komplett hier anlegen">＋ Neue PA</button>'}
      <button type="button" class="btn edit-lock${st.edit ? ' on' : ''}" data-action="edit-lock" aria-pressed="${st.edit}"
        title="${st.edit ? 'Bearbeiten in der Liste beenden (sperren)' : 'Gesperrt – antippen: Name, Kurzzeichen, WW-Seite, Preis und Info direkt in der Liste ändern'}">${st.edit ? '🔓 Bearbeiten' : '🔒 Gesperrt'}</button>
      <button type="button" class="btn accent" data-action="new">+ ${groups ? 'Maschinengruppe' : 'Asset'}</button>
    </div>
    ${st.edit ? '<p class="small edit-note">🔓 Bearbeiten ist offen: Änderungen werden beim Verlassen eines Felds sofort gespeichert. Zum Sperren oben auf 🔓 tippen.</p>' : ''}
    ${groups ? '' : '<p class="small muted" data-storage>Speicher für 3D-Modelle wird ermittelt …</p>'}
    <div class="list" data-list></div>`;
  if (!groups) void drawStorage(panel.querySelector<HTMLElement>('[data-storage]')!, c);

  const list = panel.querySelector<HTMLElement>('[data-list]')!;
  const search = panel.querySelector<HTMLInputElement>('[data-search]')!;
  const filter = panel.querySelector<HTMLSelectElement>('[data-filter]');
  const pFilter = panel.querySelector<HTMLSelectElement>('[data-proc-filter]');
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const f = filter?.value ?? '', pf = pFilter?.value ?? '';
    const hasProc = (a: Asset) => !!a.process?.steps?.length;
    const rows = items.filter((a) => (!f || a.category === f) && (!pf || (pf === 'mit') === hasProc(a))
      && (!q || [kennung(a), a.description].some((x) => x.toLowerCase().includes(q))));
    st.q = search.value; st.f = filter?.value ?? ''; st.p = pf;
    const subOf = (a: Asset) => `${esc(catName.get(a.category) ?? a.category)} · ${esc(typeName.get(`${a.category}-${a.type}`) ?? a.type)}${groups ? ` · ${a.components?.length ?? 0} Bestandteile` : ''}`;
    if (st.edit) {
      list.innerHTML = rows.map((a) => `<div class="list-row-split">${editRowHtml(a, groups, subOf(a))}
        <button type="button" class="btn open-win" data-action="edit" data-id="${esc(a.id)}" title="Maschine öffnen" aria-label="${esc(kennung(a))} öffnen">✎</button></div>`).join('')
        || `<p class="muted">${items.length ? 'Nichts gefunden.' : 'Noch nichts angelegt.'}</p>`;
      if (st.focus) {
        const [fid, ff] = st.focus.split('|');
        list.querySelector<HTMLElement>(`[data-edit-id="${CSS.escape(fid)}"][data-edit-field="${CSS.escape(ff)}"]`)?.focus({ preventScroll: true });
      }
      return;
    }
    list.innerHTML = rows.map((a) => `
      <div class="list-row-split">
      <button type="button" class="list-row" data-action="edit" data-id="${esc(a.id)}">
        <span class="grow"><strong>${esc(kennung(a))}</strong><br /><span class="muted small">${esc(catName.get(a.category) ?? a.category)} · ${esc(typeName.get(`${a.category}-${a.type}`) ?? a.type)}${a.description ? ` · ${esc(a.description)}` : ''}${groups ? ` · ${a.components?.length ?? 0} Bestandteile` : ''}${a.ngoIds.length ? ` · ${a.ngoIds.length} NGO` : ''}</span>${groups ? '' : `<br />${processBadge(a)}`}</span>
        <strong class="price">${formatEuro(basePrice(a, byId))}</strong>
      </button>
      <button type="button" class="btn open-win" data-action="window" data-id="${esc(a.id)}" title="In eigenem Fenster öffnen (z. B. für den zweiten Bildschirm)" aria-label="${esc(kennung(a))} in eigenem Fenster öffnen">↗</button>
      </div>`).join('')
      || `<p class="muted">${items.length ? 'Nichts gefunden.' : groups ? 'Noch keine Maschinengruppen. Lege zuerst einzelne Assets an.' : 'Noch keine Assets.'}</p>`;
  };
  search.value = st.q;
  if (filter) filter.value = st.f;
  if (pFilter) pFilter.value = st.p;
  search.addEventListener('input', draw);
  filter?.addEventListener('change', draw);
  pFilter?.addEventListener('change', draw);
  draw();
  // 0.127: Bearbeiten in der Liste – speichern beim Verlassen des Felds (bzw. sofort bei der Auswahl), Enter = fertig, Esc = verwerfen
  list.addEventListener('focusin', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-edit-field]');
    st.focus = el ? `${el.dataset.editId}|${el.dataset.editField}` : null;
  });
  list.addEventListener('focusout', (e) => {
    const was = e.target as HTMLElement;
    // beim Neuzeichnen verschwindet das Feld – dann nichts vergessen; nur echtes Verlassen löscht den Merker
    setTimeout(() => {
      if (was.isConnected && !(document.activeElement as HTMLElement | null)?.closest?.('[data-edit-field]')) st.focus = null;
    }, 0);
  });
  list.addEventListener('change', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-edit-field]');
    // erst nach dem Fokuswechsel speichern, damit das Neuzeichnen das neue Feld wieder fokussiert
    if (el) setTimeout(() => void saveListField(el.dataset.editId!, el.dataset.editField!, el.value, el), 0);
  });
  list.addEventListener('keydown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement>('input[data-edit-field]');
    if (!el) return;
    if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
    else if (e.key === 'Escape') { el.value = el.defaultValue; el.blur(); }
  });

  onAction(panel, {
    'edit-lock': () => {
      st.edit = !st.edit;
      st.focus = null;
      renderAssetsTab(panel, c, groups);
    },
    new: () => newAssetDialog(c, groups),
    'new-pa': () => newAssetDialog(c, false, true),
    edit: (el) => navigate(assetHref(el.dataset.id!).slice(1)),
    window: (el) => openAssetWindow(el.dataset.id!),
  });
}

function componentRow(c: Catalog, selfId: string | null, comp?: Component): string {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const options = c.assets
    .filter((a) => !selfId || !createsCycle(selfId, a.id, byId))
    .map((a) => `<option value="${esc(a.id)}" ${comp?.assetId === a.id ? 'selected' : ''}>${esc(kennung(a))}</option>`)
    .join('');
  return `<div class="choice-row sortable">
    ${dragHandleHtml('Bestandteil verschieben')}
    <select name="comp-asset" aria-label="Asset"><option value="">– Asset oder Gruppe wählen –</option>${options}</select>
    <input name="comp-qty" type="number" inputmode="numeric" min="1" step="1" value="${comp?.qty ?? 1}" aria-label="Anzahl" />
    <button type="button" class="icon-btn" data-remove aria-label="Zeile entfernen">✕</button>
  </div>`;
}

/** Adresse der Asset-Seite */
export const assetHref = (id: string) => `#/admin/asset?id=${encodeURIComponent(id)}`;

/** Asset in einem eigenen Browserfenster öffnen (verschiebbar, auch auf einen zweiten Bildschirm) */
export function openAssetWindow(id: string): void {
  const w = Math.min(1600, screen.availWidth - 40);
  const h = Math.min(1000, screen.availHeight - 40);
  const win = window.open(`${location.pathname}${assetHref(id)}&fenster=1`, `asset-${id}`, `popup,width=${w},height=${h}`);
  win?.focus();
}

/** Bausteine des Asset-Formulars (für die Asset-Seite und das Anlegen-Fenster) */
export function assetFormParts(c: Catalog, a: Asset | null, group: boolean) {
  const cats = c.categories.filter((x) => (x.code === GROUP_CATEGORY) === group);
  const startCat = a?.category ?? cats[0]?.code ?? '';
  const typeOptions = (cat: string) => c.types.filter((t) => t.category === cat)
    .map((t) => `<option value="${esc(t.code)}" ${a?.type === t.code ? 'selected' : ''}>${esc(t.code)} – ${esc(t.name)}</option>`).join('');
  const usedIn = a ? c.assets.filter((x) => x.components?.some((k) => k.assetId === a.id)).map((x) => kennung(x)) : [];
  return {
    startCat, typeOptions, usedIn,
    ident: `
      <div class="grid2">
        ${group ? `<input type="hidden" name="category" value="${GROUP_CATEGORY}" />` : `
        <label>Kategorie
          <select name="category" ${a ? 'disabled' : ''}>${cats.map((x) => `<option value="${esc(x.code)}" ${x.code === startCat ? 'selected' : ''}>${esc(x.code)} – ${esc(x.name)}</option>`).join('')}</select>
        </label>`}
        <label>Maschinenart
          <select name="type" ${a ? 'disabled' : ''}>${typeOptions(startCat)}</select>
        </label>
      </div>
      <p class="muted small" data-type-hint></p>
      <p class="muted small">${a ? 'Nummer, Kategorie und Maschinenart sind fest.' : 'Die ID besteht aus einer fortlaufenden Nummer, Kurzzeichen, Maschinenname und Werkzeugwechselseite, z. B. 00001-ZD-VM10-WWR. Die Nummer wird beim Anlegen automatisch vergeben.'}</p>`,
    general: `
      <label>${group ? 'Name' : 'Maschinenname'} <input name="name" value="${esc(a?.name ?? '')}" required /></label>
      <div class="grid2">
        <label>Kurzzeichen <span class="muted small">${group ? 'z. B. ZE ergibt ZE1, ZE2 … in der Anlage' : 'z. B. ZD'}</span>
          <input name="kurz" value="${esc(a?.kurz ?? '')}" maxlength="6" ${group ? `placeholder="${esc(a?.type ?? '')}"` : 'required'} /></label>
        ${group ? '' : `<label>Werkzeugwechselseite
          <select name="wwSeite"><option value="">keine</option>${WW_SEITEN.map((w) => `<option value="${w.id}" ${a?.wwSeite === w.id ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}</select></label>`}
      </div>
      <label>Info <textarea name="description" rows="3">${esc(a?.description ?? '')}</textarea></label>
      <label>${group ? 'Eigenpreis der Gruppe in € (z. B. Montage), zusätzlich zu den Bestandteilen' : 'Preis in €'}
        <input name="price" type="number" inputmode="decimal" step="any" value="${a?.price ?? 0}" />
      </label>`,
    comps: group ? `
      <fieldset>
        <legend>Bestandteile (Assets oder andere Gruppen)</legend>
        <div class="components">${(a?.components?.length ? a.components : [undefined]).map((k) => componentRow(c, a?.id ?? null, k)).join('')}</div>
        <button type="button" class="btn" data-add-comp>+ Bestandteil</button>
        <p class="small">Gesamtpreis: <strong data-total></strong></p>
      </fieldset>` : '',
    infos: c.fields.length ? `<fieldset><legend>Infos</legend><div class="grid2">
        ${c.fields.map((f) => `<label>${esc(f.label)}${f.unit ? ` (${esc(f.unit)})` : ''}
          <input name="f-${esc(f.key)}" ${f.type === 'number' ? 'type="number" inputmode="decimal" step="any"' : ''} value="${esc(a?.fields?.[f.key] ?? '')}" /></label>`).join('')}
      </div></fieldset>` : '',
    dims: dimsFieldsHtml(a),
    ngo: !a ? `
      <fieldset>
        <legend>NGO (wählbar im Konfigurator)</legend>
        <p class="muted small">Die Maschine bekommt beim Anlegen die <strong>NGO-Vorlage, deren Name im Maschinennamen vorkommt</strong> (z. B. Vorlage „VZO“ für „VZO 2000“, Admin → Reiter „NGO-Vorlagen“). Danach kannst du im Reiter „Optionen (NGO)“ einzelne Einträge abwählen.</p>
      </fieldset>` : (() => {
      const ngos = assetNgos(a, c);
      const tpl = c.ngoTemplates.find((x) => x.id === a.ngoTemplate);
      return `
      <fieldset>
        <legend>NGO (wählbar im Konfigurator)</legend>
        <p class="muted small">${tpl ? `NGO-Vorlage: <strong>${esc(tpl.name)}</strong>. ` : ''}Haken = diese Maschine bekommt den Eintrag. Punkt rechts = <strong>Standard</strong> bei dieser Maschine (im Konfigurator vorausgewählt). Die Einträge selbst pflegst du in der NGO-Vorlage (Reiter „NGO-Vorlagen“).</p>
        ${ngos.length ? `${ngoToolbarHtml()}<div class="ngo-assign" data-ngo-list>${ngos.map((n) => ngoAssignHtml(n, a)).join('')}</div>
          <p class="muted small" data-ngo-empty hidden>Keine Option passt zum Filter.</p>`
          : '<p class="muted small">Dieser Maschine ist noch keine NGO-Vorlage zugeordnet. Zuordnen: Admin → Reiter „NGO-Vorlagen“ → Vorlage öffnen → unten in der Tabelle anhaken → Übernehmen.</p>'}
      </fieldset>`;
    })(),
    used: usedIn.length ? `<p class="muted small">Verwendet in: ${usedIn.map(esc).join(', ')}</p>` : '',
  };
}

/** Formulardaten → Asset-Daten (wirft verständliche Fehler bei fehlenden Angaben) */
export function readAssetForm(c: Catalog, a: Asset | null, group: boolean, form: HTMLFormElement) {
  const d = new FormData(form);
  const category = a?.category ?? String(d.get('category'));
  const type = a?.type ?? String(d.get('type') ?? '');
  const name = String(d.get('name')).trim();
  if (!category) fail('Bitte zuerst eine Kategorie anlegen.');
  if (!type) fail('Bitte eine Maschinenart wählen. Maschinenarten legst du im Reiter „Kategorien & Maschinenarten“ an.');
  if (!name) fail('Bitte einen Namen eingeben.');
  const kurz = normalizeKurz(String(d.get('kurz') ?? '')) || undefined;
  if (!group && !kurz) fail('Bitte ein Kurzzeichen eingeben (nur Buchstaben), z. B. ZD.');
  const fields: Record<string, string | number> = {};
  for (const f of c.fields) {
    const raw = String(d.get(`f-${f.key}`) ?? '').trim();
    if (raw !== '') fields[f.key] = f.type === 'number' ? num(raw) : raw;
  }
  let components: Component[] | undefined;
  if (group) {
    const ids = d.getAll('comp-asset').map(String);
    const qtys = d.getAll('comp-qty').map(num);
    components = ids.map((assetId, i) => ({ assetId, qty: Math.max(1, Math.round(qtys[i] || 1)) })).filter((x) => x.assetId);
    if (!components.length) fail('Eine Maschinengruppe braucht mindestens einen Bestandteil.');
  }
  // 0.087: neue Maschine = ganze NGO-Vorlage ihrer Maschinenart, sonst wie im Formular angehakt
  // 0.090: neue Maschine = Vorlage, deren Name im Maschinennamen vorkommt
  const tpl = a ? undefined : bestTemplate(name, c.ngoTemplates);
  const { ngoIds, ngoChoices, ngoDefaults } = a ? readNgoAssign(d, assetNgos(a, c)) : templateAssignment(tpl?.ngos ?? []);
  const wwSeite = group ? undefined : asWwSeite(d.get('wwSeite'));
  const description = String(d.get('description') ?? '').trim();
  return {
    category, type, name,
    kurz,
    wwSeite,
    description,
    price: num(d.get('price')),
    fields,
    ngoIds,
    ngoChoices,
    ngoDefaults,
    ...(tpl ? { ngoTemplate: tpl.id } : {}),
    dims: readDims(d),
    origin: readOrigin(d),
    ...readPorts(d),
    ...readRules(d),
    ...(group ? { components } : {}),
  };
}

/** Verhalten im Formular: NGO-Einträge, Typauswahl, Bestandteile mit Gesamtpreis */
export function bindAssetForm(scope: HTMLElement, form: HTMLFormElement, c: Catalog, a: Asset | null, parts: ReturnType<typeof assetFormParts>): void {
  // NGO-Liste: auf-/zuklappen, suchen, filtern, sortieren
  bindNgoList(scope, form);
  scope.querySelectorAll<HTMLButtonElement>('[data-all]').forEach((b) => b.addEventListener('click', () => {
    const boxes = [...scope.querySelectorAll<HTMLInputElement>(`input[name="ngoch-${CSS.escape(b.dataset.all!)}"]`)];
    const target = !boxes.every((x) => x.checked);
    boxes.forEach((x) => { x.checked = target; });
    form.dispatchEvent(new Event('input', { bubbles: true }));
  }));

  // Typauswahl folgt der Kategorie
  const catSel = scope.querySelector<HTMLSelectElement>('select[name=category]');
  const typeSel = scope.querySelector<HTMLSelectElement>('select[name=type]')!;
  const hint = scope.querySelector<HTMLElement>('[data-type-hint]')!;
  const syncTypes = () => {
    const cat = catSel?.value ?? parts.startCat;
    if (!a) typeSel.innerHTML = parts.typeOptions(cat);
    hint.textContent = typeSel.options.length ? '' : 'Für diese Kategorie gibt es noch keine Maschinenart. Lege sie im Reiter „Kategorien & Maschinenarten“ an.';
  };
  catSel?.addEventListener('change', syncTypes);
  syncTypes();

  // Bestandteile einer Gruppe
  const comps = scope.querySelector<HTMLElement>('.components');
  if (comps) {
    const byId = new Map(c.assets.map((x) => [x.id, x]));
    const total = scope.querySelector<HTMLElement>('[data-total]')!;
    const calc = () => {
      const d = new FormData(form);
      const ids = d.getAll('comp-asset').map(String);
      const qtys = d.getAll('comp-qty').map(num);
      let sum = num(d.get('price'));
      ids.forEach((id, i) => { const x = byId.get(id); if (x) sum += Math.max(1, qtys[i] || 1) * basePrice(x, byId); });
      total.textContent = formatEuro(sum);
    };
    scope.querySelector('[data-add-comp]')!.addEventListener('click', () => {
      comps.insertAdjacentHTML('beforeend', componentRow(c, a?.id ?? null));
      calc();
      form.dispatchEvent(new Event('input', { bubbles: true }));
    });
    comps.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-remove]');
      if (b && comps.children.length > 1) { b.parentElement!.remove(); calc(); form.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    makeSortable(comps, { item: '.choice-row', onChange: () => form.dispatchEvent(new Event('input', { bubbles: true })) });
    calc();
  }
}

/** Asset löschen (fragt bei 3D-Modellen nach). Wirft bei Abbruch oder Verwendung in Gruppen. */
export async function removeAsset(a: Asset, usedIn: string[]): Promise<void> {
  if (usedIn.length) fail(`Wird noch verwendet in: ${usedIn.join(', ')}`);
  if (a.model || a.modelHistory?.length) {
    if (!confirm('Das Asset hat 3D-Modelle. Diese werden mit allen Versionen endgültig gelöscht. Fortfahren?')) fail('Löschen abgebrochen.');
  }
  await deleteAllModelFiles(a);
  await deleteAsset(a.id);
}

/** Fenster zum Anlegen. Danach öffnet sich die Seite des neuen Assets. */
function newAssetDialog(c: Catalog, group: boolean, pa = false): void {
  const parts = assetFormParts(c, null, group);
  const dlg = openDialog({
    title: pa ? 'Neue PA (parametrisches Bauteil)' : group ? 'Neue Maschinengruppe' : 'Neue Maschine',
    wide: true,
    submitLabel: 'Anlegen',
    body: pa
      ? `<p class="muted small">Die PA wird eine normale Maschine im Katalog. Variablen und Elemente legst du danach im Reiter „Bauart“ an.</p>${parts.ident}${parts.general}${parts.infos}`
      : `${parts.ident}${parts.general}${parts.dims}${modelSectionHtml(null)}${parts.comps}${parts.infos}${parts.ngo}`,
    onSubmit: async (form) => {
      const data = readAssetForm(c, null, group, form);
      // 0.105: leere eigene PA, Nullpunkt = Ursprung der PA
      const created = await createAsset(pa ? { ...data, dims: undefined, origin: undefined, gen: { family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: { vars: [], elements: [] } } } : data);
      if (pa) try { localStorage.setItem('konfigurator.assetTab', 'bauart'); } catch { /* egal */ }
      navigate(assetHref(created.id).slice(1));
    },
  });
  bindAssetForm(dlg, dlg.querySelector('form')!, c, null, parts);
}

/** Angehakte NGO aus dem Formular (Haken „ngo“, Einträge „ngoch-…“, Standard „ngodef-…“) */
export function readNgoAssign(d: FormData, ngos: Ngo[]): Required<NgoOwner> {
  const ngoIds = d.getAll('ngo').map(String).filter((id) => ngos.some((n) => n.id === id));
  // Je Auswahllisten-NGO: welche Einträge angeboten werden
  const ngoChoices: Record<string, string[]> = {};
  const ngoDefaults: Record<string, string> = {};
  for (const id of ngoIds) {
    const n = ngos.find((x) => x.id === id);
    if (n?.kind !== 'choice') continue;
    const keys = d.getAll(`ngoch-${id}`).map(String);
    if (!keys.length) fail(`Bei „${n.name}“ bitte mindestens einen Eintrag anhaken.`);
    // Immer ausdrücklich speichern: neue Einträge der Vorlage kommen nicht automatisch dazu
    ngoChoices[id] = keys;
    const def = String(d.get(`ngodef-${id}`) ?? '');
    if (def && keys.includes(def)) ngoDefaults[id] = def;
  }
  return { ngoIds, ngoChoices, ngoDefaults };
}

/** Suche, Filter und Sortierung über der NGO-Liste */
export function ngoToolbarHtml(): string {
  return `<div class="ngo-tools">
    <input type="search" class="grow" placeholder="Suchen in Optionen und Einträgen" aria-label="Optionen durchsuchen" data-ngo-search />
    <select data-ngo-filter aria-label="Filter">
      <option value="">Alle Optionen</option>
      <option value="on">Nur zugeordnete</option>
      <option value="off">Nur nicht zugeordnete</option>
    </select>
    <select data-ngo-sort aria-label="Sortierung">
      <option value="name">Name A → Z</option>
      <option value="name-desc">Name Z → A</option>
      <option value="price">Aufpreis aufsteigend</option>
      <option value="price-desc">Aufpreis absteigend</option>
      <option value="catalog">Reihenfolge wie im Katalog</option>
    </select>
    <button type="button" class="btn small" data-ngo-expand="1">Alle aufklappen</button>
    <button type="button" class="btn small" data-ngo-expand="0">Alle zuklappen</button>
  </div>`;
}

/** Zuordnung einer NGO zum Asset; bei Auswahllisten zusätzlich die angebotenen Einträge (ein-/ausklappbar). */
export function ngoAssignHtml(n: Ngo, a: NgoOwner | null): string {
  const on = !!a?.ngoIds.includes(n.id);
  const price = n.kind === 'bool' ? n.surcharge : n.kind === 'number' ? n.unitPrice : 0;
  const info = n.kind === 'bool' ? `Ja/Nein${n.surcharge ? ` · + ${formatEuro(n.surcharge)}` : ''}`
    : n.kind === 'number' ? `Zahl${n.unit ? ` in ${esc(n.unit)}` : ''} · ${formatEuro(n.unitPrice)} je Einheit`
      : `${n.choices.length} Einträge`;
  const check = `<input type="checkbox" name="ngo" value="${esc(n.id)}" ${on ? 'checked' : ''} aria-label="${esc(n.name)} zuordnen" />`;
  if (n.kind !== 'choice') {
    return `<div class="ngo-item" data-ngo-item data-name="${esc(n.name)}" data-price="${price}">
      <div class="ngo-head"><span class="ngo-toggle-spacer"></span>${check}<strong class="grow">${esc(n.name)}</strong><span class="muted small">${info}</span></div>
    </div>`;
  }
  const allowed = a?.ngoChoices?.[n.id];
  // Noch nicht zugewiesen: nichts vorbelegt, Einträge wählst du selbst
  const isOn = (ch: NgoChoice) => on && (!allowed || allowed.includes(choiceKey(ch)));
  const std = on && a ? defaultChoice(n, a) : undefined;
  const stdKey = std ? choiceKey(std) : '';
  const maxPrice = Math.max(0, ...n.choices.map((ch) => ch.surcharge || 0));
  return `<div class="ngo-item" data-ngo-item data-name="${esc(n.name)}" data-price="${maxPrice}">
    <div class="ngo-head">
      <button type="button" class="ngo-toggle" data-ngo-toggle aria-expanded="false" aria-label="${esc(n.name)} auf- oder zuklappen">▸</button>
      ${check}
      <button type="button" class="ngo-name grow" data-ngo-toggle>${esc(n.name)}</button>
      <span class="muted small" data-ngo-count></span>
    </div>
    <div class="ngo-choices" data-ngo-choices="${esc(n.id)}" hidden>
      <div class="ngo-table-head">
        <button type="button" class="btn ghost small" data-all="${esc(n.id)}">alle / keine</button>
        <button type="button" class="ngo-col" data-col-sort="name">Eintrag <span data-arrow></span></button>
        <button type="button" class="ngo-col right" data-col-sort="price">Preis <span data-arrow></span></button>
        <span class="ngo-col right">Standard</span>
      </div>
      <div class="ngo-rows" data-ngo-rows>
        ${n.choices.map((ch, i) => `<div class="ngo-row" data-choice ${ch.isDefault ? 'data-tpl-std' : ''} data-name="${esc(firstLine(ch.label))}" data-search="${esc(`${ch.label} ${ch.info ?? ''}`)}" data-price="${ch.surcharge || 0}" data-idx="${i}">
          <label class="ngo-row-main">
            <input type="checkbox" name="ngoch-${esc(n.id)}" value="${esc(choiceKey(ch))}" ${isOn(ch) ? 'checked' : ''} aria-label="bei dieser Maschine anbieten" />
            <span class="grow"><span class="ngo-label">${esc(ch.label)}</span>${ch.info ? `<span class="ngo-info muted small">${esc(ch.info)}</span>` : ''}</span>
          </label>
          <span class="muted small right">${formatEuro(ch.surcharge || 0)}</span>
          <label class="ngo-std" title="Standard bei dieser Maschine"><input type="radio" name="ngodef-${esc(n.id)}" value="${esc(choiceKey(ch))}" ${choiceKey(ch) === stdKey ? 'checked' : ''} ${isOn(ch) ? '' : 'disabled'} aria-label="Standard bei dieser Maschine" /></label>
        </div>`).join('')}
      </div>
    </div>
  </div>`;
}

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/** Auf-/Zuklappen, Suche, Filter und Sortierung der NGO-Liste */
export function bindNgoList(scope: HTMLElement, form: HTMLFormElement): void {
  const list = scope.querySelector<HTMLElement>('[data-ngo-list]');
  if (!list) return;
  const search = scope.querySelector<HTMLInputElement>('[data-ngo-search]')!;
  const filter = scope.querySelector<HTMLSelectElement>('[data-ngo-filter]')!;
  const sortSel = scope.querySelector<HTMLSelectElement>('[data-ngo-sort]')!;
  const empty = scope.querySelector<HTMLElement>('[data-ngo-empty]')!;
  const items = [...list.querySelectorAll<HTMLElement>('[data-ngo-item]')];
  const catalogOrder = new Map(items.map((el, i) => [el, i]));
  const SORT_KEY = 'konfigurator.ngoSort';
  try { const v = localStorage.getItem(SORT_KEY); if (v && [...sortSel.options].some((o) => o.value === v)) sortSel.value = v; } catch { /* egal */ }

  const setOpen = (item: HTMLElement, open: boolean) => {
    const box = item.querySelector<HTMLElement>('[data-ngo-choices]');
    if (!box) return;
    box.hidden = !open;
    const t = item.querySelector<HTMLElement>('.ngo-toggle')!;
    t.textContent = open ? '▾' : '▸';
    t.setAttribute('aria-expanded', String(open));
  };
  /** Standard nur unter den angebotenen Einträgen; fällt er weg, wird der erste angebotene Standard */
  const syncStd = (item: HTMLElement) => {
    const rows = [...item.querySelectorAll<HTMLElement>('[data-choice]')];
    let checked: HTMLInputElement | undefined;
    let first: HTMLInputElement | undefined;
    for (const r of rows) {
      const box = r.querySelector<HTMLInputElement>('input[type=checkbox]')!;
      const radio = r.querySelector<HTMLInputElement>('input[type=radio]');
      if (!radio) continue;
      radio.disabled = !box.checked;
      if (!box.checked) radio.checked = false;
      if (box.checked && (!first || (r.hasAttribute('data-tpl-std') && !first.closest('[data-tpl-std]')))) first = radio;
      if (radio.checked) checked = radio;
    }
    if (!checked && first) first.checked = true;
  };
  const isOpen = (item: HTMLElement) => !item.querySelector<HTMLElement>('[data-ngo-choices]')?.hidden;
  const count = (item: HTMLElement) => {
    const el = item.querySelector<HTMLElement>('[data-ngo-count]');
    if (!el) return;
    const boxes = [...item.querySelectorAll<HTMLInputElement>('[data-choice] input[type=checkbox]')];
    const n = boxes.filter((b) => b.checked).length;
    el.textContent = n === boxes.length ? `alle ${boxes.length} Einträge` : `${n} von ${boxes.length} Einträgen`;
  };

  // Sortierung: Optionen und Einträge; Spaltenköpfe überschreiben die Auswahl (wie in Excel)
  const cmp = (mode: string) => (x: HTMLElement, y: HTMLElement) => {
    if (mode === 'catalog') return Number(x.dataset.idx ?? catalogOrder.get(x)) - Number(y.dataset.idx ?? catalogOrder.get(y));
    if (mode.startsWith('price')) {
      const d = Number(x.dataset.price) - Number(y.dataset.price);
      return (mode === 'price-desc' ? -d : d) || collator.compare(x.dataset.name!, y.dataset.name!);
    }
    const d = collator.compare(x.dataset.name!, y.dataset.name!);
    return mode === 'name-desc' ? -d : d;
  };
  const sortRows = (item: HTMLElement, mode: string) => {
    const rows = item.querySelector<HTMLElement>('[data-ngo-rows]');
    if (!rows) return;
    [...rows.children as HTMLCollectionOf<HTMLElement>].sort(cmp(mode)).forEach((r) => rows.append(r));
    item.dataset.sort = mode;
    item.querySelectorAll<HTMLElement>('[data-col-sort]').forEach((b) => {
      const col = b.dataset.colSort!;
      const active = mode === col || mode === `${col}-desc`;
      b.classList.toggle('on', active);
      b.querySelector('[data-arrow]')!.textContent = active ? (mode.endsWith('-desc') ? '▼' : '▲') : '';
    });
  };
  const sortAll = () => {
    const mode = sortSel.value;
    try { localStorage.setItem(SORT_KEY, mode); } catch { /* egal */ }
    items.slice().sort(cmp(mode)).forEach((el) => list.append(el));
    items.forEach((el) => sortRows(el, mode));
  };

  // Suche und Filter: Option sichtbar, wenn Name oder ein Eintrag passt; passende Einträge klappen auf
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    const f = filter.value;
    let shown = 0;
    for (const item of items) {
      const on = item.querySelector<HTMLInputElement>('input[name=ngo]')!.checked;
      const nameHit = !q || item.dataset.name!.toLowerCase().includes(q);
      const rows = [...item.querySelectorAll<HTMLElement>('[data-choice]')];
      let rowHits = 0;
      for (const r of rows) {
        const hit = nameHit || (r.dataset.search ?? r.dataset.name!).toLowerCase().includes(q);
        r.hidden = !hit;
        if (hit) rowHits++;
      }
      const visible = (nameHit || rowHits > 0) && (!f || (f === 'on') === on);
      item.hidden = !visible;
      if (visible) shown++;
      if (q && !nameHit && rowHits) setOpen(item, true);
    }
    empty.hidden = shown > 0;
  };

  list.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const item = t.closest<HTMLElement>('[data-ngo-item]');
    if (!item) return;
    if (t.closest('[data-ngo-toggle]')) { setOpen(item, !isOpen(item)); return; }
    const col = t.closest<HTMLElement>('[data-col-sort]');
    if (col) {
      const c = col.dataset.colSort!;
      sortRows(item, item.dataset.sort === c ? `${c}-desc` : c);
    }
  });
  list.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const item = t.closest<HTMLElement>('[data-ngo-item]');
    if (!item) return;
    count(item);
    syncStd(item);
    // Option neu zugeordnet → Einträge zeigen
    if (t.name === 'ngo' && t.checked) setOpen(item, true);
    if (filter.value) apply();
  });
  form.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).closest?.('[data-ngo-list]')) return;
    items.forEach((el) => { count(el); syncStd(el); }); // „alle / keine“ meldet sich über ein input-Ereignis am Formular
  });
  scope.querySelectorAll<HTMLButtonElement>('[data-ngo-expand]').forEach((b) => b.addEventListener('click', () => {
    items.forEach((el) => setOpen(el, b.dataset.ngoExpand === '1'));
  }));
  search.addEventListener('input', (e) => { e.stopPropagation(); apply(); });
  filter.addEventListener('change', (e) => { e.stopPropagation(); apply(); });
  sortSel.addEventListener('change', (e) => { e.stopPropagation(); sortAll(); });
  items.forEach(count);
  sortAll();
  apply();
}

const mbStr = (b: number) => (b < 1e6
  ? `${Math.max(1, Math.round(b / 1e3))} kB`
  : `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: b < 1e7 ? 1 : 0 })} MB`);

/** Anzeige: belegter Speicher der 3D-Modelle, nicht mehr verwendete Dateien aufräumen */
async function drawStorage(el: HTMLElement, c: Catalog): Promise<void> {
  try {
    const legacy = await legacyBaukasten(c.assets).catch(() => ({ assets: [] as Asset[], templateIds: [] as string[] }));
    const u = await modelStorageUsage(c.assets, c.parts);
    const pct = (u.used / FREE_BYTES) * 100;
    el.innerHTML = `3D-Modelle belegen <strong>${mbStr(u.used)}</strong> von 1 GB kostenlosem Speicher (${pct.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %).
      ${u.unused.length ? ` <button type="button" class="btn small" data-cleanup>Nicht verwendete Dateien löschen (${mbStr(u.unusedBytes)})</button>` : ''}
      ${legacy.assets.length || legacy.templateIds.length ? `<p class="legacy-note">Aus dem entfernten Baukasten sind noch ${legacy.assets.length} parametrische Assets und ${legacy.templateIds.length} Vorlagen gespeichert.
        <button type="button" class="btn small danger" data-legacy>Alte Baukasten-Daten löschen</button></p>` : ''}`;
    el.querySelector<HTMLButtonElement>('[data-cleanup]')?.addEventListener('click', async (e) => {
      if (!confirm(`${u.unused.length} Dateien gehören zu keinem Asset mehr (z. B. von gelöschten Assets). Endgültig löschen?`)) return;
      (e.currentTarget as HTMLButtonElement).disabled = true;
      for (const id of u.unused) await deleteFile(id);
      void drawStorage(el, c);
    });
    el.querySelector<HTMLButtonElement>('[data-legacy]')?.addEventListener('click', async (e) => {
      const names = legacy.assets.map((a) => a.id).join(', ');
      if (!confirm(`Endgültig löschen?\n\n${legacy.assets.length} parametrische Assets${names ? ` (${names})` : ''}, ${legacy.templateIds.length} Vorlagen und deren 3D-Dateien.`)) return;
      (e.currentTarget as HTMLButtonElement).disabled = true;
      for (const id of legacy.templateIds) await deleteLegacyTemplate(id);
      // Assets zuletzt: deren Löschen zeichnet die Liste neu
      for (const a of legacy.assets) { await deleteAllModelFiles(a); await deleteAsset(a.id); }
      const rest = c.assets.filter((a) => !legacy.assets.includes(a));
      for (const id of (await modelStorageUsage(rest, c.parts)).unused) await deleteFile(id);
      void drawStorage(el, { ...c, assets: rest });
    });
  } catch (e) {
    el.textContent = `Speicherbelegung konnte nicht ermittelt werden: ${errorText(e)}`;
  }
}
