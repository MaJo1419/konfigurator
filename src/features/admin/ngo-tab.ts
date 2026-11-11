import type { Catalog } from '@/data/catalog-repo';
import { deleteNgoTemplate, newId, patchAssets, purgeAllNgos, saveNgoTemplate } from '@/data/catalog-repo';
import { allowedChoices, choiceKey, defaultChoice, firstLine, formatEuro, isGroup, kennung, nameMatches, templateAssignment, type Asset, type Ngo, type NgoChoice, type NgoTemplate } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, num, onAction, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';
import { bindNgoList, ngoAssignHtml, ngoToolbarHtml, readNgoAssign } from './assets-tab';
const KIND_LABEL = { choice: 'Liste (z. B. Motoren)', bool: 'Ja / Nein', number: 'Zahl' } as const;

function summary(n: Ngo): string {
  if (n.kind === 'choice') {
    return `${n.choices.length} Einträge`;
  }
  if (n.kind === 'bool') return `Aufpreis ${formatEuro(n.surcharge)}`;
  return `${formatEuro(n.unitPrice)} je ${n.unit || 'Stück'}`;
}

const TYPE_KEY = 'konfigurator.ngoTemplate';

/** Maschinen einer Maschinenart */
/** 0.090: Maschinen, deren Name den Vorlagennamen enthält, und die, denen die Vorlage schon zugeordnet ist */
const membersOf = (c: Catalog, t: NgoTemplate): Asset[] =>
  c.assets.filter((a) => a.ngoTemplate === t.id || nameMatches(t.name, a.name)).sort((x, y) => x.id.localeCompare(y.id));
const saveTypeNgos = (t: NgoTemplate, ngos: Ngo[]) => saveNgoTemplate({ ...t, ngos });

/**
 * NGO-Vorlagen mit eigenem Namen, z. B. „VZO“ (0.090; 0.087–0.089 je Maschinenart).
 * Oben die Vorlage (Überschriften und Bausteine), darunter die Sammelansicht: alle Maschinen, deren Name
 * den Vorlagennamen enthält, auswählen, was sie bekommen, und mit einem Schritt übertragen.
 */
export function renderNgoTab(panel: HTMLElement, c: Catalog): void {
  let tplId = '';
  try { tplId = localStorage.getItem(TYPE_KEY) ?? ''; } catch { /* egal */ }
  const t = c.ngoTemplates.find((x) => x.id === tplId) ?? c.ngoTemplates[0];
  const purgeHtml = `<p class="muted small ngo-purge">Neu anfangen: <button type="button" class="btn small danger" data-action="purge">Alle NGO löschen…</button>
      Löscht alle Vorlagen, alle Zuweisungen bei den Maschinen und die gewählten Optionen in den Anlagen. Vorher wird eine Sicherung als Datei heruntergeladen.</p>`;
  const pickHtml = `<div class="toolbar">
      ${c.ngoTemplates.length ? `<label class="grow">NGO-Vorlage <select data-type-pick>${c.ngoTemplates.map((x) => `<option value="${esc(x.id)}" ${x === t ? 'selected' : ''}>${esc(x.name)} (${membersOf(c, x).length} Masch., ${x.ngos.length} Überschr.)</option>`).join('')}</select></label>` : '<p class="muted grow">Noch keine NGO-Vorlage. Lege eine an, z. B. „VZO“: sie passt zu allen Maschinen, deren Name „VZO“ enthält.</p>'}
      <button type="button" class="btn accent" data-action="new-tpl">+ Neue Vorlage</button>
    </div>`;
  const onTop = {
    'new-tpl': () => tplNameDialog(c, null, panel),
    purge: (el: HTMLElement) => void purge(c, el as HTMLButtonElement),
  };
  if (!t) { panel.innerHTML = pickHtml + purgeHtml; onAction(panel, onTop); return; }
  const ngos = t.ngos ?? [];
  const members = membersOf(c, t);
  panel.innerHTML = `
    ${pickHtml}
    <section class="card ngo-tpl">
      <div class="row wrap">
        <h2 class="grow">NGO-Vorlage „${esc(t.name)}“ <span class="muted small">passt zu ${members.length} Maschinen</span></h2>
        <button type="button" class="btn" data-action="rename-tpl">✎ Umbenennen / Löschen</button>
        <button type="button" class="btn" data-action="import">⧉ Von anderer Vorlage übernehmen…</button>
        <button type="button" class="btn" data-action="new" title="Option mit Ja/Nein oder Zahl (z. B. Meter)">+ Ja/Nein- oder Zahl-Option</button>
      </div>
      <p class="muted small">Die Vorlage passt zu allen Maschinen, deren <strong>Name „${esc(t.name)}“ enthält</strong>. <strong>Überschrift</strong> (z. B. „Motoren“) fasst die Bausteine darunter zusammen; im Konfigurator wird je Überschrift einer gewählt. <strong>Bezeichnung</strong> kommt ins Angebot, <strong>Info</strong> ist nur intern. <strong>Std.</strong> = Standard je Überschrift (darf 0,00 € kosten). Zeilen am Griff ⠿ ziehen zum Verschieben. Danach unten in der Sammelansicht auf die Maschinen übertragen.</p>
      ${templateEditorHtml(ngos, members)}
      ${ngos.some((n) => n.kind !== 'choice') ? `<h3>Weitere Optionen (Ja/Nein, Zahl)</h3><div class="list">
        ${ngos.filter((n) => n.kind !== 'choice').map((n) => {
          const used = members.filter((a) => a.ngoIds.includes(n.id)).length;
          return `<button type="button" class="list-row" data-action="edit" data-id="${esc(n.id)}">
            <strong class="grow">${esc(n.name)}</strong>
            <span class="muted">${KIND_LABEL[n.kind]} · ${esc(summary(n))} · bei ${used} von ${members.length} Maschinen</span>
          </button>`;
        }).join('')}</div>` : ''}
    </section>
    ${ngos.length && members.length ? matrixHtml(t, ngos, members) : ''}
    ${ngos.length && members.length ? `<section class="card ngo-bulk">
      <h2>Sammelansicht: alle Maschinen mit „${esc(t.name)}“ im Namen (${members.length})</h2>
      <p class="muted small">1. Oben anhaken, welche NGO und Einträge die Maschinen bekommen sollen, Punkt rechts = Standard. 2. Unten die Maschinen auswählen. 3. „Übertragen“: die ausgewählten Maschinen bekommen genau diese Auswahl (abgewählte NGO werden dort entfernt).</p>
      <form data-bulk-form novalidate>
        ${ngoToolbarHtml()}<div class="ngo-assign" data-ngo-list>${ngos.map((n) => ngoAssignHtml(n, templateAssignment(ngos))).join('')}</div>
        <p class="muted small" data-ngo-empty hidden>Keine Option passt zum Filter.</p>
        <h3>Maschinen</h3>
        <div class="pick-tools">
          <button type="button" class="btn small" data-bulk-all>☑ Alle</button>
          <button type="button" class="btn small" data-bulk-none>☐ Keine</button>
          <button type="button" class="btn small" data-bulk-load title="Auswahl oben von der ersten angehakten Maschine übernehmen">↥ Auswahl von erster angehakter laden</button>
          <span class="muted small" data-bulk-count></span>
        </div>
        <div class="pick-list">
          ${members.map((a) => `<label class="pick-row">
            <input type="checkbox" data-bulk-machine value="${esc(a.id)}" checked />
            <span class="pick-name">${esc(kennung(a))}${isGroup(a) ? ' <span class="muted small">(Gruppe)</span>' : ''}</span>
            <span class="muted small">${esc(machineSummary(a, ngos))}</span>
          </label>`).join('')}
        </div>
        <div class="row"><span class="spacer"></span><button type="submit" class="btn primary-inline" data-bulk-go>Übertragen</button></div>
      </form>
    </section>` : `<p class="muted">${ngos.length ? `Keine Maschine enthält „${esc(t.name)}“ im Namen.` : ''}</p>`}
    ${purgeHtml}`;

  panel.querySelector<HTMLSelectElement>('[data-type-pick]')!.addEventListener('change', (e) => {
    try { localStorage.setItem(TYPE_KEY, (e.target as HTMLSelectElement).value); } catch { /* egal */ }
    // frisches Element, damit sich Klick-Handler nicht stapeln
    const host = document.createElement('div');
    panel.replaceWith(host);
    renderNgoTab(host, c);
  });
  onAction(panel, {
    new: () => ngoDialog(c, t, null),
    edit: (el) => ngoDialog(c, t, ngos.find((n) => n.id === el.dataset.id) ?? null),
    import: () => importDialog(c, t),
    'rename-tpl': () => tplNameDialog(c, t, panel),
    ...onTop,
  });
  bindTemplateEditor(panel.querySelector<HTMLFormElement>('[data-tpl]')!, t, members);
  const form = panel.querySelector<HTMLFormElement>('[data-bulk-form]');
  if (form) bindBulk(form, t, ngos, members);
  const mx = panel.querySelector<HTMLFormElement>('[data-matrix]');
  if (mx) bindMatrix(mx, t, ngos, members);
}

// ---------- 0.089: Vorlagen-Editor mit Überschriften und Bausteinen ----------

function headRow(members: Asset[], n?: Ngo): string {
  const used = n ? members.filter((a) => a.ngoIds.includes(n.id)).length : 0;
  return `<div class="tpl-row tpl-head" data-kind="h" data-id="${esc(n?.id ?? '')}">
    ${dragHandleHtml('Überschrift verschieben')}
    <input data-f="name" value="${esc(n?.name ?? '')}" placeholder="Überschrift, z. B. Motoren" aria-label="Überschrift" />
    <span class="muted small">${n ? `bei ${used} von ${members.length} Masch.` : 'neu'}</span>
    <span class="entry-btns">
      <button type="button" class="btn small" data-add-here title="Baustein unter dieser Überschrift anfügen">+ Baustein</button>
      <button type="button" class="icon-btn" data-remove-head aria-label="Überschrift entfernen" title="Überschrift entfernen (Bausteine rutschen zur Überschrift darüber)">✕</button>
    </span>
  </div>`;
}

function templateEditorHtml(ngos: Ngo[], members: Asset[]): string {
  const rows = ngos.filter((n): n is Extract<Ngo, { kind: 'choice' }> => n.kind === 'choice')
    .map((n) => headRow(members, n) + n.choices.map((ch) => choiceRow(members, n.id, ch).replace('class="entry-row sortable"', 'class="entry-row sortable tpl-row" data-kind="e"')).join(''))
    .join('');
  return `<form class="tpl-editor" data-tpl novalidate>
    <div class="entry-head" aria-hidden="true"><span></span><span>Bezeichnung (Angebot)</span><span>Info (intern)</span><span>Std.</span><span>Preis</span><span>Verwendet</span><span></span></div>
    <div class="tpl-rows" data-tpl-rows>${rows || '<p class="muted" data-tpl-empty>Noch keine Bausteine. Leg zuerst eine Überschrift an, z. B. „Motoren“.</p>'}</div>
    <div class="row wrap tpl-foot">
      <button type="button" class="btn" data-tpl-add-head>+ Überschrift</button>
      <button type="button" class="btn" data-tpl-add>+ Baustein</button>
      <span class="spacer"></span>
      <span class="badge warn" data-tpl-dirty hidden>Nicht gespeichert</span>
      <button type="submit" class="btn primary-inline">Vorlage speichern</button>
    </div>
  </form>`;
}

function bindTemplateEditor(form: HTMLFormElement, t: NgoTemplate, members: Asset[]): void {
  const list = form.querySelector<HTMLElement>('[data-tpl-rows]')!;
  const dirty = form.querySelector<HTMLElement>('[data-tpl-dirty]')!;
  const grow = (x: HTMLTextAreaElement) => { x.style.height = 'auto'; x.style.height = `${x.scrollHeight + 2}px`; };
  const changed = () => { dirty.hidden = false; };
  const entryHtml = () => choiceRow(members, null).replace('class="entry-row sortable"', 'class="entry-row sortable tpl-row" data-kind="e"');
  const insert = (html: string, after?: Element | null) => {
    list.querySelector('[data-tpl-empty]')?.remove();
    if (after) after.insertAdjacentHTML('afterend', html); else list.insertAdjacentHTML('beforeend', html);
    const row = (after ? after.nextElementSibling : list.lastElementChild) as HTMLElement;
    row.querySelectorAll('textarea').forEach(grow);
    changed();
    return row;
  };
  /** letzte Zeile einer Gruppe (Überschrift + folgende Bausteine) */
  const groupEnd = (head: HTMLElement) => {
    let el: Element = head;
    while (el.nextElementSibling && (el.nextElementSibling as HTMLElement).dataset.kind === 'e') el = el.nextElementSibling;
    return el;
  };
  makeSortable(list, { item: '.tpl-row', onChange: changed });
  form.querySelector('[data-tpl-add-head]')!.addEventListener('click', () => {
    insert(headRow(members)).querySelector<HTMLInputElement>('[data-f=name]')!.focus();
  });
  form.querySelector('[data-tpl-add]')!.addEventListener('click', () => {
    if (!list.querySelector('[data-kind=h]')) insert(headRow(members));
    insert(entryHtml()).querySelector<HTMLTextAreaElement>('[data-f=label]')!.focus();
  });
  list.addEventListener('input', (e) => { if (e.target instanceof HTMLTextAreaElement) grow(e.target); changed(); });
  list.addEventListener('change', (e) => {
    const x = e.target as HTMLInputElement;
    changed();
    // Standard: nur einer je Überschrift
    if (x.dataset.f !== 'std' || !x.checked) return;
    const rows = [...list.querySelectorAll<HTMLElement>('.tpl-row')];
    let i = rows.indexOf(x.closest('.tpl-row')!);
    while (i > 0 && rows[i].dataset.kind === 'e') i--;
    for (let k = i + 1; k < rows.length && rows[k].dataset.kind === 'e'; k++) {
      const box = rows[k].querySelector<HTMLInputElement>('[data-f=std]')!;
      if (box !== x) box.checked = false;
    }
  });
  list.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const row = el.closest<HTMLElement>('.tpl-row');
    if (!row) return;
    if (el.closest('[data-add-here]')) {
      insert(entryHtml(), groupEnd(row)).querySelector<HTMLTextAreaElement>('[data-f=label]')!.focus();
    } else if (el.closest('[data-remove-head]')) {
      row.remove(); changed();
    } else if (el.closest('[data-copy]')) {
      const v = (k: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${k}"]`)!.value;
      insert(choiceRow(members, null, { label: v('label'), info: v('info'), surcharge: num(v('price')) })
        .replace('class="entry-row sortable"', 'class="entry-row sortable tpl-row" data-kind="e"'), row)
        .querySelector<HTMLInputElement>('[data-f=price]')!.select();
    } else if (el.closest('[data-remove]')) {
      const used = Number(row.querySelector<HTMLElement>('[data-used]')?.dataset.used ?? 0);
      if (used && !confirm(`Dieser Baustein ist bei ${used} Maschine(n) zugewiesen und wird dort entfernt (beim Speichern). Trotzdem entfernen?`)) return;
      row.remove(); changed();
    }
  });
  requestAnimationFrame(() => list.querySelectorAll('textarea').forEach(grow));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const old = new Map((t.ngos ?? []).map((n) => [n.id, n]));
    const groups: Extract<Ngo, { kind: 'choice' }>[] = [];
    let err = '';
    for (const row of list.querySelectorAll<HTMLElement>('.tpl-row')) {
      const f = (k: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${k}"]`);
      if (row.dataset.kind === 'h') {
        const name = f('name')!.value.trim();
        if (!name) { err = 'Bitte jeder Überschrift einen Namen geben.'; break; }
        const id = row.dataset.id || newId('ngo');
        row.dataset.id = id;
        groups.push({ ...(old.get(id) as Extract<Ngo, { kind: 'choice' }> | undefined ?? {}), id, name, kind: 'choice', choices: [] });
        continue;
      }
      const label = f('label')!.value.replace(/\s+$/, '').replace(/^\s*\n/, '');
      if (!label.trim()) continue;
      if (!groups.length) { err = 'Über dem ersten Baustein fehlt eine Überschrift.'; break; }
      const info = f('info')!.value.trim();
      const idEl = f('id') as HTMLInputElement;
      if (!idEl.value) idEl.value = newId('opt');
      groups[groups.length - 1].choices.push({
        id: idEl.value, label, surcharge: num(f('price')!.value),
        ...(info ? { info } : {}),
        ...((f('std') as HTMLInputElement).checked ? { isDefault: true } : {}),
      });
    }
    if (err) { toast(err, 'err'); return; }
    const empty = groups.filter((g) => !g.choices.length);
    if (empty.length) { toast(`Unter „${empty[0].name}“ steht noch kein Baustein.`, 'err'); return; }
    const others = (t.ngos ?? []).filter((n) => n.kind !== 'choice');
    try {
      await saveTypeNgos(t, [...groups, ...others]);
      dirty.hidden = true;
      toast('Vorlage gespeichert');
    } catch (ex) { toast(`Speichern fehlgeschlagen: ${(ex as Error).message}`, 'err'); }
  });
}

// ---------- 0.091: Matrix – je Maschine festlegen, welche Bausteine sie bekommt ----------

/** Hat die Maschine diese Vorlage? (sonst zählt ihre bisherige Auswahl nicht) */
const hasTpl = (a: Asset, t: NgoTemplate) => a.ngoTemplate === t.id;

function matrixHtml(t: NgoTemplate, ngos: Ngo[], members: Asset[]): string {
  const choiceNgos = ngos.filter((n): n is Extract<Ngo, { kind: 'choice' }> => n.kind === 'choice');
  const otherNgos = ngos.filter((n) => n.kind !== 'choice');
  const rowHead = (a: Asset) => `<th scope="row" class="mx-machine" title="${esc(kennung(a))}">${esc(a.name)}<small>${esc(a.id)}${hasTpl(a, t) ? '' : ' · noch ohne Vorlage'}</small></th>`;
  const table = (n: Extract<Ngo, { kind: 'choice' }>) => `
    <h3>${esc(n.name)}</h3>
    <div class="mx-scroll"><table class="mx" data-mx-ngo="${esc(n.id)}">
      <thead><tr><th></th>${n.choices.map((ch) => `<th><button type="button" class="mx-col" data-mx-col="${esc(choiceKey(ch))}" title="Bei allen an- oder abhaken">${esc(firstLine(ch.label))}<small>${formatEuro(ch.surcharge || 0)}</small></button></th>`).join('')}</tr></thead>
      <tbody>${members.map((a) => {
        const on = hasTpl(a, t) && a.ngoIds.includes(n.id);
        const allowed = new Set(on ? allowedChoices(n, a).map(choiceKey) : []);
        const std = on ? defaultChoice(n, a) : undefined;
        return `<tr data-mx-row="${esc(a.id)}">${rowHead(a)}${n.choices.map((ch) => {
          const k = choiceKey(ch);
          return `<td><label class="mx-cell">
            <input type="checkbox" data-mx-has value="${esc(k)}" ${allowed.has(k) ? 'checked' : ''} aria-label="${esc(firstLine(ch.label))} bei ${esc(a.name)}" />
            <input type="radio" name="std-${esc(n.id)}-${esc(a.id)}" data-mx-std value="${esc(k)}" ${std && choiceKey(std) === k ? 'checked' : ''} ${allowed.has(k) ? '' : 'disabled'} title="Standard bei dieser Maschine" aria-label="Standard" />
          </label></td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody>
    </table></div>`;
  const others = otherNgos.length ? `
    <h3>Weitere Optionen</h3>
    <div class="mx-scroll"><table class="mx" data-mx-other>
      <thead><tr><th></th>${otherNgos.map((n) => `<th><button type="button" class="mx-col" data-mx-col="${esc(n.id)}" title="Bei allen an- oder abhaken">${esc(n.name)}</button></th>`).join('')}</tr></thead>
      <tbody>${members.map((a) => `<tr data-mx-row="${esc(a.id)}">${rowHead(a)}${otherNgos.map((n) => `<td><label class="mx-cell"><input type="checkbox" data-mx-has value="${esc(n.id)}" ${hasTpl(a, t) && a.ngoIds.includes(n.id) ? 'checked' : ''} /></label></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>` : '';
  return `<section class="card ngo-matrix">
    <h2>Je Maschine: welche Bausteine? (${members.length} Maschinen)</h2>
    <p class="muted small">Haken = diese Maschine bekommt den Baustein. Punkt daneben = Standard bei dieser Maschine. Spaltenüberschrift anklicken = bei allen an-/abhaken. Danach „Speichern“.</p>
    <form data-matrix novalidate>
      ${choiceNgos.map(table).join('')}${others}
      <div class="row tpl-foot"><span class="spacer"></span><span class="badge warn" data-mx-dirty hidden>Nicht gespeichert</span><button type="submit" class="btn primary-inline">Speichern</button></div>
    </form>
  </section>`;
}

function bindMatrix(form: HTMLFormElement, t: NgoTemplate, ngos: Ngo[], members: Asset[]): void {
  const dirty = form.querySelector<HTMLElement>('[data-mx-dirty]')!;
  /** Standard folgt den Haken: nur angehakte, fehlt er, wird der erste angehakte Standard */
  const syncRow = (tr: HTMLElement) => {
    const cells = [...tr.querySelectorAll<HTMLElement>('.mx-cell')];
    let first: HTMLInputElement | undefined; let any = false;
    for (const c of cells) {
      const box = c.querySelector<HTMLInputElement>('[data-mx-has]')!;
      const r = c.querySelector<HTMLInputElement>('[data-mx-std]');
      if (!r) continue;
      r.disabled = !box.checked;
      if (!box.checked) r.checked = false;
      if (box.checked && !first) first = r;
      if (r.checked) any = true;
    }
    if (!any && first) first.checked = true;
  };
  form.addEventListener('change', (e) => {
    dirty.hidden = false;
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr');
    if (tr) syncRow(tr);
  });
  form.addEventListener('click', (e) => {
    const col = (e.target as HTMLElement).closest<HTMLElement>('[data-mx-col]');
    if (!col) return;
    const table = col.closest('table')!;
    const boxes = [...table.querySelectorAll<HTMLInputElement>(`[data-mx-has][value="${CSS.escape(col.dataset.mxCol!)}"]`)];
    const target = !boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = target; });
    table.querySelectorAll<HTMLElement>('tbody tr').forEach(syncRow);
    dirty.hidden = false;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector<HTMLButtonElement>('[type=submit]')!;
    const next = new Map<string, Pick<Asset, 'ngoIds' | 'ngoChoices' | 'ngoDefaults' | 'ngoTemplate'>>();
    for (const a of members) {
      const ngoIds: string[] = []; const ngoChoices: Record<string, string[]> = {}; const ngoDefaults: Record<string, string> = {};
      for (const n of ngos) {
        if (n.kind === 'choice') {
          const tr = form.querySelector<HTMLElement>(`table[data-mx-ngo="${CSS.escape(n.id)}"] tr[data-mx-row="${CSS.escape(a.id)}"]`);
          const keys = tr ? [...tr.querySelectorAll<HTMLInputElement>('[data-mx-has]:checked')].map((b) => b.value) : [];
          if (!keys.length) continue;
          ngoIds.push(n.id); ngoChoices[n.id] = keys;
          const std = tr!.querySelector<HTMLInputElement>('[data-mx-std]:checked')?.value;
          if (std && keys.includes(std)) ngoDefaults[n.id] = std;
        } else {
          const box = form.querySelector<HTMLInputElement>(`table[data-mx-other] tr[data-mx-row="${CSS.escape(a.id)}"] [data-mx-has][value="${CSS.escape(n.id)}"]`);
          if (box?.checked) ngoIds.push(n.id);
        }
      }
      const was = hasTpl(a, t) ? { ngoIds: a.ngoIds, ngoChoices: a.ngoChoices ?? {}, ngoDefaults: a.ngoDefaults ?? {} } : null;
      const now = { ngoIds, ngoChoices, ngoDefaults };
      // nur speichern, was sich geändert hat; Maschinen ohne Haken behalten ihre bisherige (andere) Vorlage
      if (!was && !ngoIds.length) continue;
      if (was && JSON.stringify(was) === JSON.stringify(now)) continue;
      next.set(a.id, { ...now, ngoTemplate: t.id });
    }
    if (!next.size) { toast('Nichts geändert'); dirty.hidden = true; return; }
    btn.disabled = true;
    try {
      await patchAssets([...next.keys()], (a) => ({ ...a, ...next.get(a.id)! }));
      toast(`${next.size} Maschine${next.size === 1 ? '' : 'n'} gespeichert`);
      dirty.hidden = true;
    } catch (err) { toast(`Speichern fehlgeschlagen: ${(err as Error).message}`, 'err'); }
    finally { btn.disabled = false; }
  });
}

/** 0.090: Vorlage anlegen, umbenennen oder löschen */
function tplNameDialog(c: Catalog, t: NgoTemplate | null, panel: HTMLElement): void {
  const used = t ? c.assets.filter((a) => a.ngoTemplate === t.id) : [];
  openDialog({
    title: t ? `NGO-Vorlage „${t.name}“` : 'Neue NGO-Vorlage',
    body: `<label>Name der Vorlage <input name="name" value="${esc(t?.name ?? '')}" placeholder="z. B. VZO" required /></label>
      <p class="muted small">Die Vorlage passt zu allen Maschinen, deren <strong>Maschinenname</strong> diesen Text enthält (Groß-/Kleinschreibung egal). Zugeordnet wird in der Sammelansicht.</p>
      ${t && used.length ? `<p class="muted small">${used.length} Maschine(n) haben diese Vorlage.</p>` : ''}`,
    danger: t ? {
      label: 'Vorlage löschen',
      onClick: async () => {
        if (!confirm(used.length ? `Vorlage „${t.name}“ löschen? Bei ${used.length} Maschine(n) werden die NGO entfernt.` : `Vorlage „${t.name}“ löschen?`)) fail('Löschen abgebrochen.');
        await deleteNgoTemplate(t.id);
        if (used.length) await patchAssets(used.map((a) => a.id), (a) => ({ ...a, ngoIds: [], ngoChoices: {}, ngoDefaults: {}, ngoTemplate: undefined }));
      },
    } : undefined,
    onSubmit: async (form) => {
      const name = String(new FormData(form).get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen eingeben, z. B. VZO.');
      if (c.ngoTemplates.some((x) => x.id !== t?.id && x.name.trim().toLowerCase() === name.toLowerCase())) fail(`Eine Vorlage „${name}“ gibt es schon.`);
      const next: NgoTemplate = t ? { ...t, name } : { id: newId('tpl'), name, ngos: [] };
      try { localStorage.setItem(TYPE_KEY, next.id); } catch { /* egal */ }
      await saveNgoTemplate(next);
      void panel;
    },
  });
}

/** 0.088: alle NGO löschen (mit Sicherungsdatei) */
async function purge(c: Catalog, btn: HTMLButtonElement): Promise<void> {
  if (!confirm('Wirklich ALLE NGO löschen?\n\nGelöscht werden alle NGO-Vorlagen, die alte NGO-Liste, alle NGO-Zuweisungen bei den Maschinen und die gewählten Optionen in allen Anlagen.\n\nVorher wird eine Sicherung als Datei heruntergeladen.')) return;
  btn.disabled = true;
  try {
    const { counts } = await purgeAllNgos(c, (backup) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `ngo-sicherung-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    });
    toast(`NGO gelöscht: ${counts.templates + counts.types} Vorlagen, ${counts.global} alte Listen, ${counts.assets} Maschinen, ${counts.projects} Anlagen. Sicherung heruntergeladen.`);
  } catch (e) {
    toast(`Löschen fehlgeschlagen: ${(e as Error).message}`, 'err');
    btn.disabled = false;
  }
}

/** Kurzinfo je Maschine: welche NGO sie hat */
function machineSummary(a: Asset, ngos: Ngo[]): string {
  const parts = ngos.filter((n) => a.ngoIds.includes(n.id)).map((n) =>
    n.kind === 'choice' ? `${n.name} ${allowedChoices(n, a).length}/${n.choices.length}` : n.name);
  return parts.length ? parts.join(' · ') : 'keine NGO';
}

function bindBulk(form: HTMLFormElement, t: NgoTemplate, ngos: Ngo[], members: Asset[]): void {
  bindNgoList(form, form);
  form.querySelectorAll<HTMLButtonElement>('[data-all]').forEach((b) => b.addEventListener('click', () => {
    const boxes = [...form.querySelectorAll<HTMLInputElement>(`input[name="ngoch-${CSS.escape(b.dataset.all!)}"]`)];
    const target = !boxes.every((x) => x.checked);
    boxes.forEach((x) => { x.checked = target; });
    form.dispatchEvent(new Event('input', { bubbles: true }));
  }));
  const boxes = [...form.querySelectorAll<HTMLInputElement>('[data-bulk-machine]')];
  const count = form.querySelector<HTMLElement>('[data-bulk-count]')!;
  const go = form.querySelector<HTMLButtonElement>('[data-bulk-go]')!;
  const update = () => {
    const n = boxes.filter((b) => b.checked).length;
    count.textContent = `${n} von ${boxes.length} angehakt`;
    go.textContent = `Auf ${n} Maschine${n === 1 ? '' : 'n'} übertragen`;
    go.disabled = !n;
  };
  boxes.forEach((b) => b.addEventListener('change', update));
  form.querySelector('[data-bulk-all]')!.addEventListener('click', () => { boxes.forEach((b) => { b.checked = true; }); update(); });
  form.querySelector('[data-bulk-none]')!.addEventListener('click', () => { boxes.forEach((b) => { b.checked = false; }); update(); });
  // Auswahl oben von einer Maschine übernehmen (z. B. eine fertig eingestellte als Muster)
  form.querySelector('[data-bulk-load]')!.addEventListener('click', () => {
    const a = members.find((m) => m.id === boxes.find((b) => b.checked)?.value);
    if (!a) { toast('Bitte zuerst eine Maschine anhaken.', 'err'); return; }
    for (const n of ngos) {
      const on = a.ngoIds.includes(n.id);
      const head = form.querySelector<HTMLInputElement>(`input[name=ngo][value="${CSS.escape(n.id)}"]`);
      if (head) head.checked = on;
      if (n.kind !== 'choice') continue;
      const allowed = new Set(allowedChoices(n, a).map(choiceKey));
      const std = a.ngoDefaults?.[n.id];
      form.querySelectorAll<HTMLInputElement>(`input[name="ngoch-${CSS.escape(n.id)}"]`).forEach((x) => { x.checked = on && allowed.has(x.value); });
      form.querySelectorAll<HTMLInputElement>(`input[name="ngodef-${CSS.escape(n.id)}"]`).forEach((x) => { x.checked = x.value === std; });
    }
    form.querySelectorAll<HTMLInputElement>('[data-ngo-list] input').forEach((x) => x.dispatchEvent(new Event('change', { bubbles: true })));
    toast(`Auswahl von ${kennung(a)} geladen`);
  });
  update();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ids = boxes.filter((b) => b.checked).map((b) => b.value);
    if (!ids.length) return;
    let pick: ReturnType<typeof readNgoAssign>;
    try { pick = readNgoAssign(new FormData(form), ngos); } catch (err) { toast((err as Error).message, 'err'); return; }
    if (!confirm(`${ids.length} Maschinen bekommen die Vorlage „${t.name}“ mit genau diese NGO-Auswahl (${pick.ngoIds.length} NGO-Arten). Bisherige Auswahl dieser Maschinen wird ersetzt. Übertragen?`)) return;
    go.disabled = true;
    try {
      await patchAssets(ids, (a) => ({ ...a, ...JSON.parse(JSON.stringify(pick)) as typeof pick, ngoTemplate: t.id }));
      toast(`NGO auf ${ids.length} Maschine${ids.length === 1 ? '' : 'n'} übertragen`);
    } catch (err) {
      toast(`Übertragen fehlgeschlagen: ${(err as Error).message}`, 'err');
      go.disabled = false;
    }
  });
}

/** NGO-Arten aus der Vorlage einer anderen Maschinenart kopieren (mit neuen ids) */
function importDialog(c: Catalog, t: NgoTemplate): void {
  const others = c.ngoTemplates.filter((x) => x.id !== t.id && x.ngos?.length);
  if (!others.length) { toast('Es gibt keine andere NGO-Vorlage.', 'err'); return; }
  openDialog({
    title: `Überschriften nach „${t.name}“ übernehmen`,
    wide: true,
    submitLabel: 'Übernehmen',
    body: `<p class="muted small">Haken = diese NGO-Art (mit allen Einträgen, Preisen und Standard) wird als Kopie in die Vorlage „${esc(t.name)}“ übernommen. Danach unabhängig änderbar.</p>
      ${others.map((o) => `<fieldset><legend>${esc(o.name)}</legend>
        ${(o.ngos ?? []).map((n) => `<label class="check"><input type="checkbox" name="imp" value="${esc(`${o.id}|${n.id}`)}" /> ${esc(n.name)} <span class="muted small">${esc(summary(n))}</span></label>`).join('')}
      </fieldset>`).join('')}`,
    onSubmit: async (form) => {
      const keys = new FormData(form).getAll('imp').map(String);
      if (!keys.length) fail('Bitte mindestens eine NGO-Art anhaken.');
      const copies = keys.map((k) => {
        const [oid, nid] = k.split('|');
        const n = c.ngoTemplates.find((x) => x.id === oid)!.ngos.find((x) => x.id === nid)!;
        const copy = JSON.parse(JSON.stringify(n)) as Ngo;
        copy.id = newId('ngo');
        if (copy.kind === 'choice') copy.choices = copy.choices.map((ch) => ({ ...ch, id: newId('opt') }));
        return copy;
      });
      await saveTypeNgos(t, [...(t.ngos ?? []), ...copies]);
      toast(`${copies.length} NGO-Art(en) übernommen`);
    },
  });
}

/** Welche Maschinen der Art bieten diesen Eintrag an? */
function usage(members: Asset[], ngoId: string, key: string): string[] {
  return members
    .filter((a) => a.ngoIds.includes(ngoId) && (!a.ngoChoices?.[ngoId] || a.ngoChoices[ngoId].includes(key)))
    .map((a) => kennung(a));
}

function choiceRow(members: Asset[], ngoId: string | null, ch?: NgoChoice): string {
  const key = ch ? choiceKey(ch) : '';
  const used = ngoId && key ? usage(members, ngoId, key) : [];
  return `<div class="entry-row sortable" data-entry>
    ${dragHandleHtml('Eintrag verschieben')}
    <input type="hidden" data-f="id" value="${esc(ch?.id ?? (ch && ngoId ? key : ''))}" />
    <textarea data-f="label" rows="2" placeholder="Text fürs Angebot (Enter = neue Zeile)" aria-label="Bezeichnung (kommt ins Angebot)">${esc(ch?.label ?? '')}</textarea>
    <textarea data-f="info" rows="2" placeholder="Nur zur Info, kommt nicht ins Angebot" aria-label="Info (intern)">${esc(ch?.info ?? '')}</textarea>
    <label class="entry-std" title="Standard in der Vorlage (gilt, wenn die Maschine keinen eigenen Standard hat)"><input type="checkbox" data-f="std" ${ch?.isDefault ? 'checked' : ''} aria-label="Standard" /></label>
    <label class="entry-price"><input data-f="price" type="number" inputmode="decimal" step="any" value="${ch?.surcharge ?? 0}" aria-label="Preis in €" /><span>€</span></label>
    <span class="entry-used muted small" title="${esc(used.join('\n'))}" data-used="${used.length}">${used.length ? `bei ${used.length} Masch.` : 'nicht zugewiesen'}</span>
    <span class="entry-btns">
      <button type="button" class="icon-btn" data-copy aria-label="Eintrag kopieren (z. B. gleicher Motor, anderer Preis)" title="Kopieren (gleiche Bezeichnung, anderer Preis)">⧉</button>
      <button type="button" class="icon-btn" data-remove aria-label="Eintrag entfernen" title="Entfernen">✕</button>
    </span>
  </div>`;
}

function ngoDialog(c: Catalog, t: NgoTemplate, n: Ngo | null): void {
  const members = membersOf(c, t);
  const kind = n?.kind ?? 'choice';
  const dlg = openDialog({
    title: n ? `„${n.name}“ · Vorlage ${t.name}` : `Neue Option für Vorlage ${t.name}`,
    wide: true,
    body: `
      <label>Name der NGO-Art <input name="name" value="${esc(n?.name ?? '')}" placeholder="z. B. Motoren" required /></label>
      <label>Typ
        <select name="kind">
          ${(['choice', 'bool', 'number'] as const).map((k) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}
        </select>
      </label>
      <fieldset data-kind="choice">
        <legend>Einträge (Vorlage „${esc(t.name)}“)</legend>
        <p class="muted small"><strong>Bezeichnung</strong> kommt ins Angebot, Enter macht eine neue Zeile. <strong>Info</strong> ist nur für dich und kommt nie ins Angebot.
          Gleiche Bezeichnung mit anderem Preis: Eintrag mit ⧉ kopieren und Preis ändern.
          Punkt <strong>Std.</strong> = Standard der Vorlage; eine Maschine kann im Reiter „Optionen (NGO)“ einen eigenen Standard haben.</p>
        <div class="entry-tools">
          <input type="search" class="grow" placeholder="Einträge durchsuchen (Bezeichnung oder Info)" aria-label="Einträge durchsuchen" data-entry-search />
          <span class="muted small" data-entry-count></span>
        </div>
        <div class="entry-head" aria-hidden="true"><span></span><span>Bezeichnung (Angebot)</span><span>Info (intern)</span><span>Std.</span><span>Preis</span><span>Verwendet</span><span></span></div>
        <div class="choices">${(n?.kind === 'choice' && n.choices.length ? n.choices : [undefined]).map((ch) => choiceRow(members, n?.id ?? null, ch)).join('')}</div>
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
        const used = members.filter((a) => a.ngoIds.includes(n.id));
        if (!confirm(used.length ? `„${n.name}“ aus der Vorlage löschen? Sie wird auch bei ${used.length} Maschine(n) entfernt.` : `„${n.name}“ aus der Vorlage löschen?`)) fail('Löschen abgebrochen.');
        await saveTypeNgos(t, (t.ngos ?? []).filter((x) => x.id !== n.id));
        if (used.length) await patchAssets(used.map((a) => a.id), (a) => ({ ...a, ngoIds: a.ngoIds.filter((x) => x !== n.id) }));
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
            ...(info ? { info } : {}),
            ...((f('std') as HTMLInputElement).checked ? { isDefault: true } : {}),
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
      const list = t.ngos ?? [];
      await saveTypeNgos(t, n ? list.map((x) => (x.id === n.id ? ngo : x)) : [...list, ngo]);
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
    add(choiceRow(members, null)).querySelector<HTMLTextAreaElement>('[data-f="label"]')!.focus();
  });
  makeSortable(choices, { item: '.entry-row' });
  choices.addEventListener('input', (e) => { if (e.target instanceof HTMLTextAreaElement) grow(e.target); });
  choices.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const row = t.closest<HTMLElement>('[data-entry]');
    if (!row) return;
    if (t.closest('[data-copy]')) {
      const val = (k: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${k}"]`)!.value;
      const copy = add(choiceRow(members, null, { label: val('label'), info: val('info'), surcharge: num(val('price')) }), row);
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
