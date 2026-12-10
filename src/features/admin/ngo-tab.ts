import { normalizeKurz } from '@/domain/placement';
import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { moveTranslations } from '@/data/offer-layout-repo';
import { ngoMoves } from '@/domain/offer-i18n';
import { resetLangTab } from './offer-lang-tab';
import { deleteNgoTemplate, newId, patchAssets, purgeAllNgos, saveNgoTemplate } from '@/data/catalog-repo';
import { allowedChoices, choiceKey, defaultChoice, defaultChoices, firstLine, formatEuro, isGroup, kennung, nameMatches, ngoPriceInput, ngoPriceText, readNgoPrice, type Asset, type FieldDef, type InfoValues, type Ngo, type NgoChoice, type NgoTemplate } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, num, onAction, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';
import { LINE_VARS, familyOf, genValues } from '@/domain/generators';
import { ngoCsvDialog } from './csv-import';

/** 0.205/0.206: Variablen der Maschinen dieser Vorlage (für NGO-Preisformeln), als Knöpfe zum Einsetzen */
function varHint(members: Asset[]): string {
  const names = new Map<string, { name: string; std: string; at: string[] }>();
  for (const a of members) {
    if (!a.gen) continue;
    const vals = genValues(a.gen);
    const list = a.gen.pa ? a.gen.pa.vars.map((v) => ({ n: v.name, u: v.angle ? '°' : v.unit ?? '', k: v.id, t: !!v.toggle }))
      : (familyOf(a.gen)?.params ?? []).filter((p) => p.kind === 'number').map((p) => ({ n: p.label, u: p.unit ?? '', k: p.key, t: false }));
    for (const v of list) {
      const n = v.n.trim();
      if (!n) continue;
      const key = n.toLowerCase();
      const e = names.get(key) ?? { name: n, std: v.t ? 'ja = 1 / nein = 0' : `${(Number(vals[v.k]) || 0).toLocaleString('de-DE')}${v.u ? ` ${v.u}` : ''}`, at: [] };
      e.at.push(kennung(a));
      names.set(key, e);
    }
  }
  // 0.253: Linienwerte aus den Verkaufs-Infos gehen bei jeder Maschine
  for (const l of LINE_VARS) if (!names.has(l.name.toLowerCase())) names.set(l.name.toLowerCase(), { name: l.name, std: `Linie, Test ${l.test.toLocaleString('de-DE')} ${l.unit}`, at: [] });
  const vs = [...names.values()];
  return `<div class="pf-vars ngo-vars">
    <span class="small"><strong>Variablen für Preisformeln</strong> <span class="muted">(Maschinen dieser Vorlage · erst ins Preisfeld klicken, dann Variable antippen)</span></span>
    ${vs.length ? `<div class="pf-chips">${vs.map((v) => `<button type="button" class="pf-chip" data-ngo-var="${esc(v.name)}" title="${v.at.length ? `Bei: ${esc(v.at.join(', '))}` : 'aus den Verkaufs-Infos der Anlage'}"><b>${esc(v.name)}</b><i>${v.at.length ? `Standard ${esc(v.std)} · bei ${v.at.length} Masch.` : esc(v.std)}</i></button>`).join('')}</div>`
      : '<span class="muted small">Keine Maschine dieser Vorlage hat Variablen (nur Bauart „Eigene PA“ oder Generator haben welche).</span>'}
    <span class="muted small">Preis = Zahl in € <strong>oder Formel</strong>. Rechnen mit + − * / und Klammern; <strong>runden(…)</strong> rundet ab ,5 auf, <strong>abrunden(…)</strong> / <strong>aufrunden(…)</strong> auf ganze Zahlen; <strong>max(a; b)</strong> / <strong>min(a; b)</strong> = größerer / kleinerer Wert. Beispiel: runden(Länge / 500) * 2500. Hat eine Maschine die Variable nicht, kostet der Eintrag dort 0 €.</span>
  </div>`;
}

/** 0.206: Variablen-Knopf setzt den Namen ins zuletzt angeklickte Preisfeld (Vorlage und NGO-Fenster) */
let lastPrice: HTMLInputElement | null = null;
let varsBound = false;
function bindVarChips(): void {
  if (varsBound) return;
  varsBound = true;
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && t.matches('[data-f="price"], input[name="surcharge"]')) lastPrice = t;
  });
  document.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('[data-ngo-var]')) e.preventDefault(); });
  document.addEventListener('click', (e) => {
    const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-ngo-var]');
    if (!chip) return;
    const scope = chip.closest('dialog, .ngo-tpl');
    const f = lastPrice && lastPrice.isConnected && scope?.contains(lastPrice) ? lastPrice : null;
    if (!f) { toast('Erst in ein Preisfeld klicken, dann die Variable antippen.'); return; }
    const name = chip.dataset.ngoVar!;
    let v = f.value;
    if (/^\s*-?\d+([.,]\d+)?\s*$/.test(v) && Number(v.replace(',', '.')) === 0) v = ''; // 0 durch die Variable ersetzen
    const a = v === f.value ? f.selectionStart ?? v.length : 0, b = v === f.value ? f.selectionEnd ?? v.length : 0;
    const before = v.slice(0, a), after = v.slice(b);
    const ins = `${before && !/[\s(]$/.test(before) ? ' ' : ''}${name}${after && !/^[\s)]/.test(after) ? ' ' : ''}`;
    f.value = before + ins + after;
    f.focus();
    f.setSelectionRange(a + ins.length, a + ins.length);
    f.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const KIND_LABEL = { choice: 'Liste (z. B. Motoren)', bool: 'Ja / Nein', number: 'Zahl' } as const;

function summary(n: Ngo): string {
  if (n.kind === 'choice') {
    return `${n.choices.length} Einträge`;
  }
  if (n.kind === 'bool') return `Aufpreis ${ngoPriceText(n)}`;
  return `${formatEuro(n.unitPrice)} je ${n.unit || 'Stück'}`;
}

/** 0.129: Infofelder des Katalogs – je Baustein eintragbar (z. B. Motorleistung), fürs Angebot */
let FIELDS: FieldDef[] = [];

/** 0.129: eingetragene Infowerte eines Bausteins lesen (leer = keine) */
function readFields(row: Element): InfoValues | undefined {
  const out: InfoValues = {};
  row.querySelectorAll<HTMLInputElement>('[data-ff]').forEach((x) => {
    const v = x.value.trim();
    if (v !== '') out[x.dataset.ff!] = x.type === 'number' ? num(v) : v;
  });
  return Object.keys(out).length ? out : undefined;
}

/** 0.129: Eingabefelder für die Infowerte (Name `prefix` + key, sonst data-ff) */
function fieldInputs(values: InfoValues | undefined, prefix?: string): string {
  return FIELDS.map((f) => `<label>${esc(f.label)}${f.unit ? ` (${esc(f.unit)})` : ''}
    <input ${prefix ? `name="${prefix}${esc(f.key)}"` : `data-ff="${esc(f.key)}"`} ${f.type === 'number' ? 'type="number" inputmode="decimal" step="any"' : ''} value="${esc(values?.[f.key] ?? '')}" /></label>`).join('');
}

/** 0.129: Infowerte-Feld eines Bausteins ein-/ausklappen */
function toggleFields(row: Element): void {
  const box = row.querySelector<HTMLElement>('.entry-fields');
  if (!box) return;
  box.hidden = !box.hidden;
  if (!box.hidden) box.querySelector<HTMLInputElement>('input')?.focus();
}

/** 0.092: welche Vorlage gerade offen ist (leer = Liste); gilt bis zum Neuladen */
let openTplId = '';
/** 0.093: eingeklappte Überschriften (Bausteine: NGO-id, Matrix: „mx:“ + id); gilt bis zum Neuladen */
const FOLDED = new Set<string>();

/** 0.090: Maschinen, deren Name den Vorlagennamen enthält, und die, denen die Vorlage schon zugeordnet ist */
const membersOf = (c: Catalog, t: NgoTemplate): Asset[] =>
  c.assets.filter((a) => a.ngoTemplate === t.id || nameMatches(t.name, a.name)).sort((x, y) => x.id.localeCompare(y.id));
const saveTypeNgos = async (t: NgoTemplate, ngos: Ngo[]) => {
  await saveNgoTemplate({ ...t, ngos });
  // 0.415: geänderte Namen/Einträge → Übersetzungen fürs Angebot mitnehmen (zu prüfen)
  const moves = ngoMoves(t.ngos ?? [], ngos);
  if (moves.length) void moveTranslations(moves).then((n) => { if (n) { resetLangTab(); toast('Übersetzungen zum geänderten Text übernommen – bitte prüfen (⚠)'); } }).catch(() => {});
};
const bausteine = (t: NgoTemplate) => (t.ngos ?? []).reduce((s, n) => s + (n.kind === 'choice' ? n.choices.length : 1), 0);

/** neu zeichnen (frisches Element, damit sich Klick-Handler nicht stapeln) */
function rerender(panel: HTMLElement, c: Catalog): void {
  const host = document.createElement('div');
  panel.replaceWith(host);
  renderNgoTab(host, c);
}

/**
 * 0.092: Einstieg = Liste aller NGO-Vorlagen (anlegen, öffnen, löschen).
 * Offene Vorlage: Bausteine mit Überschriften bearbeiten, darunter die Matrix zum Zuordnen.
 */
export function renderNgoTab(panel: HTMLElement, c: Catalog): void {
  FIELDS = c.fields;
  bindVarChips();
  const t = c.ngoTemplates.find((x) => x.id === openTplId);
  if (!t) { openTplId = ''; renderList(panel, c); return; }
  const ngos = t.ngos ?? [];
  const members = membersOf(c, t);
  panel.innerHTML = `
    <div class="toolbar"><button type="button" class="btn" data-action="back">← Alle NGO-Vorlagen</button></div>
    <section class="card ngo-tpl">
      <div class="row wrap">
        <h2 class="grow">NGO-Vorlage „${esc(t.name)}“ <span class="muted small">passt zu ${members.length} Maschinen</span></h2>
        <button type="button" class="btn" data-action="rename-tpl">✎ Umbenennen</button>
        <button type="button" class="btn" data-action="import">⧉ Von anderer Vorlage übernehmen…</button>
        <button type="button" class="btn" data-action="csv-import" title="Viele Bausteine auf einmal aus einer CSV-Datei (Excel) in diese Vorlage: Überschrift, Baustein, Kurzzeichen">⇪ CSV-Import</button>
        <button type="button" class="btn" data-action="new" title="NGO mit Ja/Nein oder Zahl (z. B. Meter)">+ NGO Ja/Nein oder Zahl</button>
        <button type="button" class="btn danger" data-action="delete-tpl">🗑 Vorlage löschen</button>
      </div>
      <p class="muted small"><strong>1. Bausteine:</strong> <strong>Überschrift</strong> (z. B. „Motoren“) fasst die Bausteine darunter zusammen; im Konfigurator wird je Überschrift einer gewählt (Haken „mehrere wählbar“ = mehrere gleichzeitig). <strong>Bezeichnung</strong> kommt ins Angebot, <strong>Info</strong> ist nur intern. <strong>Std.</strong> = Standard je Überschrift (darf 0,00 € kosten). Zeilen am Griff ⠿ ziehen zum Verschieben. Danach „Vorlage speichern“.</p>
      ${templateEditorHtml(ngos, members)}
      ${ngos.some((n) => n.kind !== 'choice') ? `<h3>Weitere NGO (Ja/Nein, Zahl)</h3><div class="list">
        ${ngos.filter((n) => n.kind !== 'choice').map((n) => {
          const used = members.filter((a) => a.ngoIds.includes(n.id)).length;
          return `<button type="button" class="list-row" data-action="edit" data-id="${esc(n.id)}">
            <strong class="grow">${esc(n.name)}</strong>
            <span class="muted">${KIND_LABEL[n.kind]} · ${esc(summary(n))} · bei ${used} von ${members.length} Maschinen</span>
          </button>`;
        }).join('')}</div>` : ''}
    </section>
    ${ngos.length && members.length ? matrixHtml(t, ngos, members)
      : `<p class="muted">${ngos.length ? `Keine Maschine enthält „${esc(t.name)}“ im Namen.` : 'Leg oben zuerst Bausteine an, dann erscheint hier die Tabelle zum Zuordnen.'}</p>`}`;

  onAction(panel, {
    back: () => { openTplId = ''; rerender(panel, c); },
    new: () => ngoDialog(c, t, null),
    edit: (el) => ngoDialog(c, t, ngos.find((n) => n.id === el.dataset.id) ?? null),
    import: () => importDialog(c, t),
    'csv-import': () => ngoCsvDialog(c, t),
    'rename-tpl': () => tplNameDialog(c, t),
    'delete-tpl': () => void deleteTpl(c, t),
  });
  bindTemplateEditor(panel.querySelector<HTMLFormElement>('[data-tpl]')!, t, members);
  const mx = panel.querySelector<HTMLFormElement>('[data-matrix]');
  if (mx) bindMatrix(mx, t, ngos, members);
}

/** 0.092: Übersicht aller NGO-Vorlagen */
function renderList(panel: HTMLElement, c: Catalog): void {
  const list = [...c.ngoTemplates].sort((x, y) => x.name.localeCompare(y.name, 'de'));
  panel.innerHTML = `
    <section class="card ngo-list">
      <div class="row wrap">
        <h2 class="grow">NGO-Vorlagen <span class="muted small">${list.length}</span></h2>
        <button type="button" class="btn" data-action="csv-import" title="Viele Bausteine auf einmal aus einer CSV-Datei (Excel) anlegen: Vorlage, Überschrift, Baustein, Kurzzeichen">⇪ CSV-Import</button>
        <button type="button" class="btn accent" data-action="new-tpl">+ Neue Vorlage</button>
      </div>
      <p class="muted small">Eine Vorlage (z. B. „VZO“) passt zu allen Maschinen, deren <strong>Maschinenname</strong> den Vorlagennamen enthält. Zeile anklicken zum Bearbeiten.</p>
      ${list.length ? `<div class="mx-scroll"><table class="tpl-table">
        <thead><tr><th>Name</th><th>Überschriften</th><th>Bausteine</th><th>Maschinen zugeordnet</th><th></th></tr></thead>
        <tbody>${list.map((t) => {
          const members = membersOf(c, t);
          const assigned = members.filter((a) => a.ngoTemplate === t.id).length;
          return `<tr data-action="open" data-id="${esc(t.id)}" tabindex="0">
            <th scope="row">${esc(t.name)}</th>
            <td>${(t.ngos ?? []).filter((n) => n.kind === 'choice').map((n) => esc(n.name)).join(', ') || '<span class="muted">–</span>'}</td>
            <td>${bausteine(t)}</td>
            <td>${assigned} von ${members.length}</td>
            <td class="tpl-table-btns">
              <button type="button" class="btn small" data-action="open" data-id="${esc(t.id)}">✎ Bearbeiten</button>
              <button type="button" class="btn small danger" data-action="delete-tpl" data-id="${esc(t.id)}">🗑 Löschen</button>
            </td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>` : '<p class="muted">Noch keine NGO-Vorlage. Leg eine an, z. B. „VZO“.</p>'}
    </section>
    <p class="muted small ngo-purge">Neu anfangen: <button type="button" class="btn small danger" data-action="purge">Alle NGO löschen…</button>
      Löscht alle Vorlagen, alle Zuweisungen bei den Maschinen und die gewählten Optionen in den Anlagen. Vorher wird eine Sicherung als Datei heruntergeladen.</p>`;
  const byId = (el: HTMLElement) => c.ngoTemplates.find((x) => x.id === el.dataset.id);
  onAction(panel, {
    'new-tpl': () => tplNameDialog(c, null),
    'csv-import': () => ngoCsvDialog(c),
    open: (el) => { openTplId = el.dataset.id ?? ''; rerender(panel, c); },
    'delete-tpl': (el) => { const t = byId(el); if (t) void deleteTpl(c, t); },
    purge: (el: HTMLElement) => void purge(c, el as HTMLButtonElement),
  });
  panel.querySelectorAll<HTMLElement>('tr[data-action=open]').forEach((tr) => tr.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') tr.click();
  }));
}

/** 0.092: Vorlage löschen; Maschinen mit dieser Vorlage verlieren ihre NGO */
async function deleteTpl(c: Catalog, t: NgoTemplate): Promise<void> {
  const used = c.assets.filter((a) => a.ngoTemplate === t.id);
  if (!confirm(used.length ? `Vorlage „${t.name}“ löschen?\n\nBei ${used.length} Maschine(n) werden die zugeordneten Bausteine entfernt.` : `Vorlage „${t.name}“ löschen?`)) return;
  try {
    await deleteNgoTemplate(t.id);
    if (used.length) await patchAssets(used.map((a) => a.id), (a) => ({ ...a, ngoIds: [], ngoChoices: {}, ngoDefaults: {}, ngoTemplate: undefined }));
    if (openTplId === t.id) openTplId = '';
    toast(`Vorlage „${t.name}“ gelöscht`);
  } catch (e) { toast(`Löschen fehlgeschlagen: ${errorText(e)}`, 'err'); }
}

// ---------- 0.089: Vorlagen-Editor mit Überschriften und Bausteinen ----------

function headRow(members: Asset[], n?: Ngo): string {
  const used = n ? members.filter((a) => a.ngoIds.includes(n.id)).length : 0;
  return `<div class="tpl-row tpl-head" data-kind="h" data-id="${esc(n?.id ?? '')}">
    <button type="button" class="icon-btn tpl-fold" data-fold aria-expanded="true" title="Bausteine ein- oder ausklappen">▾</button>
    ${dragHandleHtml('Überschrift verschieben')}
    <input data-f="name" value="${esc(n?.name ?? '')}" placeholder="Überschrift, z. B. Motoren" aria-label="Überschrift" />
    <label class="check small tpl-multi" title="Im Konfigurator mehrere Bausteine dieser Überschrift gleichzeitig wählbar (Haken statt Auswahlpunkt); Std. darf dann bei mehreren stehen"><input type="checkbox" data-f="multi" ${n?.kind === 'choice' && n.multi ? 'checked' : ''} /> mehrere wählbar</label>
    <label class="check small tpl-multi" title="Nur bei „mehrere wählbar“: im Konfigurator muss mindestens ein Baustein angehakt sein"><input type="checkbox" data-f="required" ${n?.kind === 'choice' && n.required ? 'checked' : ''} /> mindestens eins</label>
    <span class="muted small"><span data-fold-count></span>${n ? `bei ${used} von ${members.length} Masch.` : 'neu'}</span>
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
    ${varHint(members)}
    <div class="entry-head" aria-hidden="true"><span></span><span>Bezeichnung</span><span>Info (intern)</span><span title="Leer = Bezeichnung">Text fürs Angebot</span><span>Std.</span><span title="Kurzzeichen in der Anlage, z. B. Me → Me1, Me2 …">Kurzz.</span><span>Preis</span><span>Verwendet</span><span></span></div>
    <div class="tpl-rows" data-tpl-rows>${rows || '<p class="muted" data-tpl-empty>Noch keine Bausteine. Leg zuerst eine Überschrift an, z. B. „Motoren“.</p>'}</div>
    <div class="row wrap tpl-foot">
      <button type="button" class="btn" data-tpl-add-head>+ Überschrift</button>
      <button type="button" class="btn" data-tpl-add>+ Baustein</button>
      <button type="button" class="btn small" data-fold-all="1">▸ Alle einklappen</button>
      <button type="button" class="btn small" data-fold-all="0">▾ Alle ausklappen</button>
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
  // 0.093: Überschriften ein-/ausklappen; eingeklappte Bausteine wandern beim Ziehen mit ihrer Überschrift
  const folded = new Map<HTMLElement, HTMLElement[]>();
  const entriesOf = (head: HTMLElement) => {
    const r: HTMLElement[] = [];
    let el = head.nextElementSibling as HTMLElement | null;
    while (el && el.dataset.kind === 'e') { r.push(el); el = el.nextElementSibling as HTMLElement | null; }
    return r;
  };
  const setFold = (head: HTMLElement, fold: boolean) => {
    if (fold === folded.has(head)) return;
    if (fold) {
      const es = entriesOf(head);
      folded.set(head, es);
      es.forEach((x) => x.classList.add('is-folded'));
    } else {
      folded.get(head)?.forEach((x) => x.classList.remove('is-folded'));
      folded.delete(head);
    }
    head.classList.toggle('folded', fold);
    const btn = head.querySelector<HTMLElement>('[data-fold]')!;
    btn.textContent = fold ? '▸' : '▾';
    btn.setAttribute('aria-expanded', String(!fold));
    const n = fold ? folded.get(head)!.length : 0;
    head.querySelector<HTMLElement>('[data-fold-count]')!.textContent = fold ? `${n} Baustein${n === 1 ? '' : 'e'} · ` : '';
    const id = head.dataset.id;
    if (id) { if (fold) FOLDED.add(id); else FOLDED.delete(id); }
  };
  const reattach = () => {
    for (const [head, es] of folded) {
      if (!head.isConnected) { folded.delete(head); continue; }
      let after: Element = head;
      for (const x of es) { if (x.isConnected) { after.after(x); after = x; } }
    }
  };
  list.querySelectorAll<HTMLElement>('.tpl-head').forEach((h) => { if (h.dataset.id && FOLDED.has(h.dataset.id)) setFold(h, true); });
  form.querySelectorAll<HTMLElement>('[data-fold-all]').forEach((b) => b.addEventListener('click', () => {
    list.querySelectorAll<HTMLElement>('.tpl-head').forEach((h) => setFold(h, b.dataset.foldAll === '1'));
  }));
  // Überschrift ziehen = ganze Gruppe ziehen: Bausteine kurz einklappen, nach dem Loslassen wieder auf
  list.addEventListener('pointerdown', (e) => {
    const head = (e.target as HTMLElement).closest('[data-drag-handle]')?.closest<HTMLElement>('.tpl-head');
    if (!head || folded.has(head) || e.button > 0) return;
    setFold(head, true);
    window.addEventListener('pointerup', () => { reattach(); setFold(head, false); }, { once: true });
  }, { capture: true });
  makeSortable(list, { item: '.tpl-row', onChange: () => { reattach(); changed(); } });
  form.querySelector('[data-tpl-add-head]')!.addEventListener('click', () => {
    insert(headRow(members)).querySelector<HTMLInputElement>('[data-f=name]')!.focus();
  });
  form.querySelector('[data-tpl-add]')!.addEventListener('click', () => {
    if (!list.querySelector('[data-kind=h]')) insert(headRow(members));
    const heads = list.querySelectorAll<HTMLElement>('.tpl-head');
    setFold(heads[heads.length - 1], false);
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
    // 0.435: „mehrere wählbar“ – mehrere Standards erlaubt
    if (rows[i]?.querySelector<HTMLInputElement>('[data-f=multi]')?.checked) return;
    for (let k = i + 1; k < rows.length && rows[k].dataset.kind === 'e'; k++) {
      const box = rows[k].querySelector<HTMLInputElement>('[data-f=std]')!;
      if (box !== x) box.checked = false;
    }
  });
  list.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const row = el.closest<HTMLElement>('.tpl-row');
    if (!row) return;
    if (el.closest('[data-fold]')) {
      setFold(row, !folded.has(row));
    } else if (el.closest('[data-add-here]')) {
      setFold(row, false);
      insert(entryHtml(), groupEnd(row)).querySelector<HTMLTextAreaElement>('[data-f=label]')!.focus();
    } else if (el.closest('[data-remove-head]')) {
      setFold(row, false);
      row.remove(); changed();
    } else if (el.closest('[data-ff-toggle]')) {
      toggleFields(row);
    } else if (el.closest('[data-copy]')) {
      const v = (k: string) => row.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-f="${k}"]`)!.value;
      insert(choiceRow(members, null, { label: v('label'), info: v('info'), kurz: v('kurz'), ...readNgoPrice(v('price')), fields: readFields(row) })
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
        const { multi: _m, required: _r, ...was } = (old.get(id) as Extract<Ngo, { kind: 'choice' }> | undefined) ?? ({} as Partial<Extract<Ngo, { kind: 'choice' }>>);
        const multi = (f('multi') as HTMLInputElement | null)?.checked;
        const required = multi && (f('required') as HTMLInputElement | null)?.checked;
        groups.push({ ...was, id, name, kind: 'choice', choices: [], ...(multi ? { multi: true } : {}), ...(required ? { required: true } : {}) });
        continue;
      }
      const label = f('label')!.value.replace(/\s+$/, '').replace(/^\s*\n/, '');
      if (!label.trim()) continue;
      if (!groups.length) { err = 'Über dem ersten Baustein fehlt eine Überschrift.'; break; }
      const info = f('info')!.value.trim();
      const offerText = f('offer')?.value.replace(/\s+$/, '').replace(/^\s*\n/, '') ?? '';
      const idEl = f('id') as HTMLInputElement;
      if (!idEl.value) idEl.value = newId('opt');
      const fields = readFields(row);
      const kurz = normalizeKurz(f('kurz')?.value ?? '');
      groups[groups.length - 1].choices.push({
        id: idEl.value, label, ...readNgoPrice(f('price')!.value),
        ...(info ? { info } : {}),
        ...(offerText.trim() ? { offerText } : {}),
        ...(kurz ? { kurz } : {}),
        ...(fields ? { fields } : {}),
        ...((f('std') as HTMLInputElement).checked ? { isDefault: true } : {}),
      });
    }
    if (err) { toast(err, 'err'); return; }
    const empty = groups.filter((g) => !g.choices.length);
    if (empty.length) { toast(`Unter „${empty[0].name}“ steht noch kein Baustein.`, 'err'); return; }
    const others = (t.ngos ?? []).filter((n) => n.kind !== 'choice');
    // 0.094: Standard in der Vorlage geändert → gilt wieder für alle Maschinen dieser Vorlage (deren eigener Standard fällt weg)
    const stdOf = (n?: Ngo) => (n?.kind === 'choice' ? n.choices.filter((ch) => ch.isDefault).map((ch) => ch.id).join('|') : undefined);
    const changed = groups.filter((g) => stdOf(g) !== stdOf(old.get(g.id))).map((g) => g.id);
    const reset = changed.length ? members.filter((a) => hasTpl(a, t) && changed.some((id) => a.ngoDefaults?.[id] !== undefined || a.ngoDefaultSets?.[id] !== undefined)) : [];
    try {
      await saveTypeNgos(t, [...groups, ...others]);
      if (reset.length) await patchAssets(reset.map((a) => a.id), (a) => {
        const ngoDefaults = { ...(a.ngoDefaults ?? {}) };
        const ngoDefaultSets = { ...(a.ngoDefaultSets ?? {}) };
        changed.forEach((id) => { delete ngoDefaults[id]; delete ngoDefaultSets[id]; });
        return { ...a, ngoDefaults, ngoDefaultSets };
      });
      dirty.hidden = true;
      toast('Vorlage gespeichert');
    } catch (ex) { toast(`Speichern fehlgeschlagen: ${errorText(ex)}`, 'err'); }
  });
}

// ---------- 0.091: Matrix – je Maschine festlegen, welche Bausteine sie bekommt ----------

/** Hat die Maschine diese Vorlage? (sonst zählt ihre bisherige Auswahl nicht) */
const hasTpl = (a: Asset, t: NgoTemplate) => a.ngoTemplate === t.id;

function matrixHtml(t: NgoTemplate, ngos: Ngo[], members: Asset[]): string {
  const choiceNgos = ngos.filter((n): n is Extract<Ngo, { kind: 'choice' }> => n.kind === 'choice');
  const otherNgos = ngos.filter((n) => n.kind !== 'choice');
  const rowHead = (a: Asset) => `<th scope="row" class="mx-machine"><button type="button" class="mx-col mx-rowbtn" data-mx-rowtoggle title="${esc(kennung(a))}: alle Bausteine dieser Tabelle an- oder abhaken">${esc(a.name)}<small>${esc(a.id)}${hasTpl(a, t) ? '' : ' · noch ohne Vorlage'}${isGroup(a) ? ' · Gruppe' : ''}</small></button></th>`;
  const tools = `<div class="pick-tools mx-tools"><button type="button" class="btn small" data-mx-all="1">☑ Alle an</button><button type="button" class="btn small" data-mx-all="0">☐ Alle ab</button></div>`;
  const group = (key: string, title: string, count: number) => `<details class="mx-group" data-mx-group="${esc(key)}" ${FOLDED.has(`mx:${key}`) ? '' : 'open'}>
    <summary class="mx-title"><h3 class="grow">${esc(title)} <span class="muted small">${count} Baustein${count === 1 ? '' : 'e'}</span></h3>${tools}</summary>`;
  const table = (n: Extract<Ngo, { kind: 'choice' }>) => `
    ${group(n.id, n.name, n.choices.length)}
    <div class="mx-scroll"><table class="mx" data-mx-ngo="${esc(n.id)}">
      <thead><tr><th class="mx-machine"></th>${n.choices.map((ch) => `<th><button type="button" class="mx-col" data-mx-col="${esc(choiceKey(ch))}" title="Bei allen an- oder abhaken">${esc(firstLine(ch.label))}<small>${esc(ngoPriceText(ch))}</small></button></th>`).join('')}<th class="mx-lock-col" title="Gesperrt = im Konfigurator vorkonfiguriert: der Standard gilt fest und kann nicht geändert werden">🔒</th></tr></thead>
      <tbody>${members.map((a) => {
        const on = hasTpl(a, t) && a.ngoIds.includes(n.id);
        const allowed = new Set(on ? allowedChoices(n, a).map(choiceKey) : []);
        // 0.440: „mehrere wählbar“ = mehrere Standards (Haken), sonst einer (Punkt)
        const stds = new Set(on ? (n.multi ? defaultChoices(n, a) : [defaultChoice(n, a)]).filter(Boolean).map((ch) => choiceKey(ch!)) : []);
        const locked = on && !!a.ngoLocked?.includes(n.id);
        return `<tr data-mx-row="${esc(a.id)}" ${locked ? 'class="mx-locked"' : ''}>${rowHead(a)}${n.choices.map((ch) => {
          const k = choiceKey(ch);
          return `<td><label class="mx-cell">
            <input type="checkbox" data-mx-has value="${esc(k)}" ${allowed.has(k) ? 'checked' : ''} aria-label="${esc(firstLine(ch.label))} bei ${esc(a.name)}" />
            <input type="${n.multi ? 'checkbox' : 'radio'}" ${n.multi ? '' : `name="std-${esc(n.id)}-${esc(a.id)}"`} class="mx-std${n.multi ? ' multi' : ''}" data-mx-std ${ch.isDefault ? 'data-tpl-std' : ''} value="${esc(k)}" ${stds.has(k) ? 'checked' : ''} ${allowed.has(k) ? '' : 'disabled'} title="Standard bei dieser Maschine" aria-label="Standard" />
          </label></td>`;
        }).join('')}<td class="mx-lock-cell"><button type="button" class="mx-lock" data-mx-lock aria-pressed="${locked}" ${allowed.size ? '' : 'disabled'} title="${locked ? 'Gesperrt: im Konfigurator vorkonfiguriert (Standard fest) – klicken zum Entsperren' : 'Offen: im Konfigurator frei wählbar – klicken zum Sperren (Standard gilt dann fest)'}">${locked ? '🔒' : '🔓'}</button></td></tr>`;
      }).join('')}</tbody>
    </table></div></details>`;
  const others = otherNgos.length ? `
    ${group('other', 'Weitere NGO', otherNgos.length)}
    <div class="mx-scroll"><table class="mx" data-mx-other>
      <thead><tr><th class="mx-machine"></th>${otherNgos.map((n) => `<th><button type="button" class="mx-col" data-mx-col="${esc(n.id)}" title="Bei allen an- oder abhaken">${esc(n.name)}</button></th>`).join('')}</tr></thead>
      <tbody>${members.map((a) => `<tr data-mx-row="${esc(a.id)}">${rowHead(a)}${otherNgos.map((n) => `<td><label class="mx-cell"><input type="checkbox" data-mx-has value="${esc(n.id)}" ${hasTpl(a, t) && a.ngoIds.includes(n.id) ? 'checked' : ''} /></label></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div></details>` : '';
  return `<section class="card ngo-matrix">
    <h2>2. Zuordnen: welche Maschine bekommt welche Bausteine? (${members.length} Maschinen)</h2>
    <p class="muted small">Haken = diese Maschine bekommt den Baustein. Punkt daneben = Standard bei dieser Maschine (bei „mehrere wählbar“ ein kleiner Haken – dann dürfen mehrere Standard sein). <strong>🔒</strong> hinten = gesperrt: im Konfigurator vorkonfiguriert, der Standard gilt fest. <strong>Baustein</strong> (Spaltenkopf) anklicken = bei allen Maschinen an-/abhaken. <strong>Maschinenname</strong> anklicken = alle Bausteine dieser Maschine an-/abhaken. Danach „Übernehmen“.</p>
    <form data-matrix novalidate>
      ${choiceNgos.map(table).join('')}${others}
      <div class="row tpl-foot"><button type="button" class="btn small" data-mx-tplstd title="Bei allen Maschinen den Standard aus der Vorlage (Bausteine) setzen, wo der Baustein angehakt ist">★ Standards aus Vorlage</button><span class="spacer"></span><span class="badge warn" data-mx-dirty hidden>Nicht übernommen</span><button type="submit" class="btn primary-inline">Übernehmen</button></div>
    </form>
  </section>`;
}

function bindMatrix(form: HTMLFormElement, t: NgoTemplate, ngos: Ngo[], members: Asset[]): void {
  form.querySelectorAll<HTMLDetailsElement>('details[data-mx-group]').forEach((d) => d.addEventListener('toggle', () => {
    const k = `mx:${d.dataset.mxGroup}`;
    if (d.open) FOLDED.delete(k); else FOLDED.add(k);
  }));
  const dirty = form.querySelector<HTMLElement>('[data-mx-dirty]')!;
  /** Standard folgt den Haken: nur angehakte, fehlt er, wird der erste angehakte Standard */
  const syncRow = (tr: HTMLElement) => {
    const cells = [...tr.querySelectorAll<HTMLElement>('.mx-cell')];
    let first: HTMLInputElement | undefined; let tpl: HTMLInputElement | undefined; let any = false;
    let multi = false;
    for (const c of cells) {
      const box = c.querySelector<HTMLInputElement>('[data-mx-has]')!;
      const r = c.querySelector<HTMLInputElement>('[data-mx-std]');
      if (!r) continue;
      if (r.type === 'checkbox') multi = true;
      r.disabled = !box.checked;
      if (!box.checked) r.checked = false;
      if (box.checked && !first) first = r;
      if (box.checked && r.hasAttribute('data-tpl-std')) tpl = r;
      if (r.checked) any = true;
    }
    // 0.094: fehlt der Standard, gilt der Standard aus der Vorlage (sonst der erste angehakte); bei „mehrere wählbar“ darf er leer sein
    if (!multi && !any && (tpl ?? first)) (tpl ?? first)!.checked = true;
    // 0.440: Schloss nur, wenn die Maschine Bausteine dieser Überschrift hat
    const lock = tr.querySelector<HTMLButtonElement>('[data-mx-lock]');
    if (lock) {
      lock.disabled = !first;
      if (!first) setLock(lock, false);
    }
  };
  const setLock = (lock: HTMLButtonElement, on: boolean) => {
    lock.setAttribute('aria-pressed', String(on));
    lock.textContent = on ? '🔒' : '🔓';
    lock.title = on ? 'Gesperrt: im Konfigurator vorkonfiguriert (Standard fest) – klicken zum Entsperren' : 'Offen: im Konfigurator frei wählbar – klicken zum Sperren (Standard gilt dann fest)';
    lock.closest('tr')?.classList.toggle('mx-locked', on);
  };
  form.addEventListener('change', (e) => {
    dirty.hidden = false;
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr');
    if (tr) syncRow(tr);
  });
  /** Haken setzen: ohne Ziel umschalten (alle an, wenn nicht schon alle an sind) */
  const setAll = (boxes: HTMLInputElement[], table: Element, target = !boxes.every((b) => b.checked)) => {
    boxes.forEach((b) => { b.checked = target; });
    table.querySelectorAll<HTMLElement>('tbody tr').forEach(syncRow);
    dirty.hidden = false;
  };
  form.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    const all = el.closest<HTMLElement>('[data-mx-all]');
    if (all) {
      e.preventDefault(); // Knopf in der Überschrift: nicht ein-/ausklappen
      const table = all.closest('details')!.querySelector('table')!;
      setAll([...table.querySelectorAll<HTMLInputElement>('[data-mx-has]')], table, all.dataset.mxAll === '1');
      return;
    }
    const lock = el.closest<HTMLButtonElement>('[data-mx-lock]');
    if (lock) {
      setLock(lock, lock.getAttribute('aria-pressed') !== 'true');
      dirty.hidden = false;
      return;
    }
    if (el.closest('[data-mx-tplstd]')) {
      form.querySelectorAll<HTMLInputElement>('[data-mx-std]').forEach((r) => {
        const has = r.closest('.mx-cell')!.querySelector<HTMLInputElement>('[data-mx-has]')!.checked;
        if (r.type === 'checkbox') r.checked = has && r.hasAttribute('data-tpl-std');
        else if (has && r.hasAttribute('data-tpl-std')) r.checked = true;
      });
      dirty.hidden = false;
      toast('Standards aus der Vorlage gesetzt – bitte „Übernehmen“');
      return;
    }
    const row = el.closest<HTMLElement>('[data-mx-rowtoggle]');
    if (row) {
      const tr = row.closest('tr')!;
      setAll([...tr.querySelectorAll<HTMLInputElement>('[data-mx-has]')], tr.closest('table')!);
      return;
    }
    const col = el.closest<HTMLElement>('[data-mx-col]');
    if (!col) return;
    const table = col.closest('table')!;
    setAll([...table.querySelectorAll<HTMLInputElement>(`[data-mx-has][value="${CSS.escape(col.dataset.mxCol!)}"]`)], table);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector<HTMLButtonElement>('[type=submit]')!;
    const next = new Map<string, Pick<Asset, 'ngoIds' | 'ngoChoices' | 'ngoDefaults' | 'ngoDefaultSets' | 'ngoLocked' | 'ngoTemplate'>>();
    for (const a of members) {
      const ngoIds: string[] = []; const ngoChoices: Record<string, string[]> = {}; const ngoDefaults: Record<string, string> = {};
      const ngoDefaultSets: Record<string, string[]> = {}; const ngoLocked: string[] = [];
      for (const n of ngos) {
        if (n.kind === 'choice') {
          const tr = form.querySelector<HTMLElement>(`table[data-mx-ngo="${CSS.escape(n.id)}"] tr[data-mx-row="${CSS.escape(a.id)}"]`);
          const keys = tr ? [...tr.querySelectorAll<HTMLInputElement>('[data-mx-has]:checked')].map((b) => b.value) : [];
          if (!keys.length) continue;
          ngoIds.push(n.id); ngoChoices[n.id] = keys;
          if (tr!.querySelector('[data-mx-lock]')?.getAttribute('aria-pressed') === 'true') ngoLocked.push(n.id);
          if (n.multi) {
            // 0.440: mehrere Standards – nur speichern, wenn anders als die Std.-Haken der Vorlage
            const stds = [...tr!.querySelectorAll<HTMLInputElement>('[data-mx-std]:checked')].map((r) => r.value).filter((k) => keys.includes(k));
            const tplStds = n.choices.filter((ch) => ch.isDefault && keys.includes(choiceKey(ch))).map(choiceKey);
            if (stds.join('|') !== tplStds.join('|')) ngoDefaultSets[n.id] = stds;
            continue;
          }
          const std = tr!.querySelector<HTMLInputElement>('[data-mx-std]:checked')?.value;
          // 0.094: nur eigener Standard wird gespeichert; gleich wie in der Vorlage = Vorlage gilt
          const tplStd = n.choices.find((ch) => ch.isDefault);
          if (std && keys.includes(std) && std !== (tplStd && choiceKey(tplStd))) ngoDefaults[n.id] = std;
        } else {
          const box = form.querySelector<HTMLInputElement>(`table[data-mx-other] tr[data-mx-row="${CSS.escape(a.id)}"] [data-mx-has][value="${CSS.escape(n.id)}"]`);
          if (box?.checked) ngoIds.push(n.id);
        }
      }
      const was = hasTpl(a, t) ? { ngoIds: a.ngoIds, ngoChoices: a.ngoChoices ?? {}, ngoDefaults: a.ngoDefaults ?? {}, ngoDefaultSets: a.ngoDefaultSets ?? {}, ngoLocked: a.ngoLocked ?? [] } : null;
      const now = { ngoIds, ngoChoices, ngoDefaults, ngoDefaultSets, ngoLocked };
      // nur speichern, was sich geändert hat; Maschinen ohne Haken behalten ihre bisherige (andere) Vorlage
      if (!was && !ngoIds.length) continue;
      if (was && JSON.stringify(was) === JSON.stringify(now)) continue;
      next.set(a.id, { ...now, ngoTemplate: t.id });
    }
    if (!next.size) { toast('Nichts geändert'); dirty.hidden = true; return; }
    btn.disabled = true;
    try {
      await patchAssets([...next.keys()], (a) => ({ ...a, ...next.get(a.id)! }));
      toast(`Zuordnung übernommen: ${next.size} Maschine${next.size === 1 ? '' : 'n'} geändert`);
      dirty.hidden = true;
    } catch (err) { toast(`Speichern fehlgeschlagen: ${errorText(err)}`, 'err'); }
    finally { btn.disabled = false; }
  });
}

/** 0.090: Vorlage anlegen oder umbenennen (0.092: Löschen über eigenen Knopf) */
function tplNameDialog(c: Catalog, t: NgoTemplate | null): void {
  openDialog({
    title: t ? `NGO-Vorlage „${t.name}“ umbenennen` : 'Neue NGO-Vorlage',
    body: `<label>Name der Vorlage <input name="name" value="${esc(t?.name ?? '')}" placeholder="z. B. VZO" required /></label>
      <p class="muted small">Die Vorlage passt zu allen Maschinen, deren <strong>Maschinenname</strong> diesen Text enthält (Groß-/Kleinschreibung egal).</p>`,
    onSubmit: async (form) => {
      const name = String(new FormData(form).get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen eingeben, z. B. VZO.');
      if (c.ngoTemplates.some((x) => x.id !== t?.id && x.name.trim().toLowerCase() === name.toLowerCase())) fail(`Eine Vorlage „${name}“ gibt es schon.`);
      const next: NgoTemplate = t ? { ...t, name } : { id: newId('tpl'), name, ngos: [] };
      openTplId = next.id; // neue Vorlage gleich öffnen
      await saveNgoTemplate(next);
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
    toast(`Löschen fehlgeschlagen: ${errorText(e)}`, 'err');
    btn.disabled = false;
  }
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
  const nf = Object.keys(ch?.fields ?? {}).length;
  return `<div class="entry-row sortable" data-entry>
    ${dragHandleHtml('Eintrag verschieben')}
    <input type="hidden" data-f="id" value="${esc(ch?.id ?? (ch && ngoId ? key : ''))}" />
    <textarea data-f="label" rows="2" placeholder="Bezeichnung (Enter = neue Zeile)" aria-label="Bezeichnung (im Angebot, wenn kein eigener Angebotstext)">${esc(ch?.label ?? '')}</textarea>
    <textarea data-f="info" rows="2" placeholder="Nur zur Info, kommt nicht ins Angebot" aria-label="Info (intern)">${esc(ch?.info ?? '')}</textarea>
    <textarea data-f="offer" rows="2" placeholder="Leer = Bezeichnung" aria-label="Text fürs Angebot (statt der Bezeichnung)" title="0.443: steht im Angebot statt der Bezeichnung – leer = Bezeichnung">${esc(ch?.offerText ?? '')}</textarea>
    <label class="entry-std" title="Standard in der Vorlage (gilt, wenn die Maschine keinen eigenen Standard hat)"><input type="checkbox" data-f="std" ${ch?.isDefault ? 'checked' : ''} aria-label="Standard" /></label>
    <input class="entry-kurz" data-f="kurz" value="${esc(ch?.kurz ?? '')}" maxlength="6" autocomplete="off" spellcheck="false" placeholder="–" aria-label="Kurzzeichen" title="Kurzzeichen dieses Bausteins, z. B. Me (Höhenüberwachung) – in der Anlage Me1, Me2 …, zählt mit Maschinen gleichen Kurzzeichens. Leer = keins" />
    <label class="entry-price"><input data-f="price" value="${esc(ngoPriceInput(ch))}" spellcheck="false" autocomplete="off" aria-label="Preis in € oder Formel" title="Preis in € oder Formel mit den Variablen der Maschine, z. B. Anzahl Rollen * 300" /><span>€</span></label>
    <span class="entry-used muted small" title="${esc(used.join('\n'))}" data-used="${used.length}">${used.length ? `bei ${used.length} Masch.` : 'nicht zugewiesen'}</span>
    <span class="entry-btns">
      ${FIELDS.length ? `<button type="button" class="icon-btn${nf ? ' has-fields' : ''}" data-ff-toggle aria-label="Infowerte (technische Listen im Angebot)" title="Infowerte für die technischen Listen im Angebot (z. B. Motorleistung)${nf ? ` · ${nf} eingetragen` : ''}">ℹ${nf ? `<small>${nf}</small>` : ''}</button>` : ''}
      <button type="button" class="icon-btn" data-copy aria-label="Eintrag kopieren (z. B. gleicher Motor, anderer Preis)" title="Kopieren (gleiche Bezeichnung, anderer Preis)">⧉</button>
      <button type="button" class="icon-btn" data-remove aria-label="Eintrag entfernen" title="Entfernen">✕</button>
    </span>
    ${FIELDS.length ? `<div class="entry-fields" hidden><span class="muted small">Infowerte dieses Bausteins – kommen in die technischen Listen im Angebot (leer = nichts):</span>${fieldInputs(ch?.fields)}</div>` : ''}
  </div>`;
}

function ngoDialog(c: Catalog, t: NgoTemplate, n: Ngo | null): void {
  FIELDS = c.fields;
  const members = membersOf(c, t);
  const kind = n?.kind ?? 'choice';
  const dlg = openDialog({
    title: n ? `„${n.name}“ · Vorlage ${t.name}` : `Neue NGO für Vorlage ${t.name}`,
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
          Punkt <strong>Std.</strong> = Standard der Vorlage; eine Maschine kann im Reiter „NGO (nicht grafisch)“ einen eigenen Standard haben.</p>
        ${varHint(members)}
        <div class="entry-tools">
          <input type="search" class="grow" placeholder="Einträge durchsuchen (Bezeichnung oder Info)" aria-label="Einträge durchsuchen" data-entry-search />
          <span class="muted small" data-entry-count></span>
        </div>
        <div class="entry-head" aria-hidden="true"><span></span><span>Bezeichnung</span><span>Info (intern)</span><span title="Leer = Bezeichnung">Text fürs Angebot</span><span>Std.</span><span title="Kurzzeichen in der Anlage, z. B. Me → Me1, Me2 …">Kurzz.</span><span>Preis</span><span>Verwendet</span><span></span></div>
        <div class="choices">${(n?.kind === 'choice' && n.choices.length ? n.choices : [undefined]).map((ch) => choiceRow(members, n?.id ?? null, ch)).join('')}</div>
        <button type="button" class="btn" data-add-choice>+ Eintrag</button>
      </fieldset>
      <fieldset data-kind="bool">
        <legend>Aufpreis bei „Ja“</legend>
        <label>Kurzzeichen <span class="muted small">z. B. Me – bei „Ja“ in der Anlage Me1, Me2 … (leer = keins)</span><input name="kurzBool" value="${esc(n?.kind === 'bool' ? n.kurz ?? '' : '')}" maxlength="6" autocomplete="off" spellcheck="false" /></label>
        ${varHint(members)}
        <label>Aufpreis in € oder Formel <span class="muted small">z. B. 500 oder Anzahl Rollen * 300</span><input name="surcharge" value="${esc(ngoPriceInput(n?.kind === 'bool' ? n : undefined))}" spellcheck="false" autocomplete="off" title="Preis in € oder Formel mit den Variablen der Maschine, z. B. Anzahl Rollen * 300" /></label>
        ${FIELDS.length ? `<p class="muted small">Infowerte bei „Ja“ – kommen in die technischen Listen im Angebot (leer = nichts):</p><div class="grid2">${fieldInputs(n?.kind === 'bool' ? n.fields : undefined, 'bf-')}</div>` : ''}
      </fieldset>
      <fieldset data-kind="number">
        <legend>Zahl mit Preis je Einheit</legend>
        <div class="grid2">
          <label>Kurzzeichen <span class="muted small">bei Zahl &gt; 0, leer = keins</span><input name="kurzNum" value="${esc(n?.kind === 'number' ? n.kurz ?? '' : '')}" maxlength="6" autocomplete="off" spellcheck="false" /></label>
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
          const offerText = row.querySelector<HTMLTextAreaElement>('[data-f="offer"]')?.value.replace(/\s+$/, '').replace(/^\s*\n/, '') ?? '';
          const fields = readFields(row);
          const kurz = normalizeKurz(row.querySelector<HTMLInputElement>('[data-f="kurz"]')?.value ?? '');
          return {
            id: f('id').value || newId('opt'), label, ...readNgoPrice(f('price').value),
            ...(info ? { info } : {}),
            ...(offerText.trim() ? { offerText } : {}),
            ...(kurz ? { kurz } : {}),
            ...(fields ? { fields } : {}),
            ...((f('std') as HTMLInputElement).checked ? { isDefault: true } : {}),
          };
        }).filter((x) => x.label.trim());
        if (!choices.length) fail('Bitte mindestens einen Eintrag mit Bezeichnung eintragen.');
        ngo = { id, name, kind: 'choice', choices };
      } else if (k === 'bool') {
        const fields: InfoValues = {};
        for (const fd of FIELDS) {
          const raw = String(d.get(`bf-${fd.key}`) ?? '').trim();
          if (raw !== '') fields[fd.key] = fd.type === 'number' ? num(raw) : raw;
        }
        const kurz = normalizeKurz(String(d.get('kurzBool') ?? ''));
        ngo = { id, name, kind: 'bool', ...(kurz ? { kurz } : {}), ...readNgoPrice(String(d.get('surcharge') ?? '')), ...(Object.keys(fields).length ? { fields } : {}) };
      } else {
        const kurz = normalizeKurz(String(d.get('kurzNum') ?? ''));
        ngo = { id, name, kind: 'number', ...(kurz ? { kurz } : {}), unit: String(d.get('unit')).trim() || undefined, unitPrice: num(d.get('unitPrice')),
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
      const copy = add(choiceRow(members, null, { label: val('label'), info: val('info'), kurz: val('kurz'), ...readNgoPrice(val('price')), fields: readFields(row) }), row);
      copy.querySelector<HTMLInputElement>('[data-f="price"]')!.select();
      return;
    }
    if (t.closest('[data-ff-toggle]')) { toggleFields(row); return; }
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
