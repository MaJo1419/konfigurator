import { asConveyMode, cleanConveyor, CONVEY_MODES, readSpeed } from '@/domain/loop';
import { errorText } from '@/core/errors';
import { PA_FAMILY_ID } from '@/domain/generators';
import type { Catalog } from '@/data/catalog-repo';
import { normalizeKurz } from '@/domain/placement';
import { readRules } from './rules-section';
import { assetCsvDialog } from './csv-import';
import { fencePartsDialog, walkPartsDialog } from './fence-parts';
import { laufArtFromName, laufArtOf, laufArtText, LAUF_ARTEN } from '@/domain/walkway';
import { fenceNameUnknown, fenceRoleOf, fenceRoleText, ZAUN_ARTEN, zaunArtValue } from '@/domain/fence';
import { readPorts } from './ports-section';
import { createAsset, deleteAsset, getAsset, deleteLegacyTemplate, legacyBaukasten, patchAsset, setAssetsActive } from '@/data/catalog-repo';
import { deleteAllModelFiles, deleteFile, filesUsedByOthers, FREE_BYTES, modelStorageUsage } from '@/data/model-storage';
import {
  GROUP_CATEGORY, WW_SEITEN, asWwSeite, basePrice, choiceKey, defaultChoice, defaultChoices, firstLine, templateAssignment, assetNgos, bestTemplate, type NgoChoice, type NgoOwner, createsCycle, formatEuro, ngoPriceText, isActive, isGroup, kennung, type Asset, type Component, type Ngo,
} from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { dimsFieldsHtml, modelSectionHtml, readDims, readOrigin } from './model-section';
import { navigate } from '@/core/router';
import { esc, num, onAction, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';
import { stepLabel } from '@/domain/simulation/process';
import { assetInput, buildCode } from '@/domain/machine-code';
import { closeSheetFilter, compareCells, EMPTY, filterValues, openSheetFilter } from '@/ui/sheet-filter';
import { isDockFrame, portInfoText, type PortDir } from '@/domain/ports';

/** 0.254: ein Anschlusspunkt in der Katalog-Tabelle (ohne 3D – die Lage der automatischen Punkte kennt erst das Modell) */
interface PortRow { name: string; cls: string; info: string }
const AUTO_SIDES: [PortDir, string, string][] = [['vorne', 'Vorne', 'y'], ['links', 'Links', 'x'], ['rechts', 'Rechts', 'x'], ['oben', 'Oben', 'z'], ['unten', 'Unten', 'z']];
/** eigene Punkte (Solid Edge lila, von Hand grün) */
export function ownPorts(a: Asset): PortRow[] {
  const out: PortRow[] = [];
  for (const f of a.model?.frames ?? []) if (isDockFrame(f.name)) out.push({ name: f.name, cls: 'cad', info: a.portInfo?.[f.name] ?? '' });
  for (const p of a.ports ?? []) out.push({ name: p.name, cls: 'hand', info: portInfoText(p) });
  return out;
}
/** alle Punkte: Einfügepunkt YE, eigene, automatische (Mitte jeder Seite) */
function catalogPorts(a: Asset): PortRow[] {
  const moved = (d: PortDir) => a.autoOffsets?.[d]?.some((v) => v !== 0);
  return [
    { name: 'YE', cls: 'ins', info: a.insert ? 'Einfügepunkt, von Hand gesetzt' : a.insertOffset ? 'Einfügepunkt, verschoben' : 'Einfügepunkt' },
    ...ownPorts(a),
    ...(a.noAutoPorts ? [] : AUTO_SIDES.map(([d, n, ax]) => ({ name: n, cls: `auto ax-${ax}`, info: moved(d) ? 'automatisch, verschoben' : 'automatisch' }))),
  ];
}
/** 0.254 (Basti): Spalte „Anschlusspunkte“ – eigene Punkte, bei mehreren zum Aufklappen (alle inkl. YE und automatische) */
function portsCell(a: Asset, open: boolean): string {
  const own = ownPorts(a);
  const all = catalogPorts(a);
  const dot = (r: PortRow) => `<span class="port-dot ${r.cls}"></span>`;
  const summary = own.length
    ? `${own.slice(0, 4).map(dot).join('')}<span class="cp-names">${esc(own.map((r) => r.name).join(', '))}</span>`
    : `<span class="muted">${a.noAutoPorts ? 'nur YE' : 'YE + automatisch'}</span>`;
  const list = open ? `<ul class="cp-list">${all.map((r) => `<li>${dot(r)}<b>${esc(r.name)}</b>${r.info ? ` <span class="muted">${esc(r.info)}</span>` : ''}</li>`).join('')}</ul>` : '';
  return `<button type="button" class="cp-toggle" data-action="ports-toggle" data-id="${esc(a.id)}" aria-expanded="${open}"
    title="${open ? 'Zuklappen' : `Alle ${all.length} Punkte zeigen (Einfügepunkt, eigene, automatische)`}"><span class="cp-arrow" aria-hidden="true">${open ? '▾' : '▸'}</span>${summary}${own.length > 1 ? `<span class="cp-count">${own.length}</span>` : ''}</button>${list}`;
}

/** 0.153 (Basti): sieht man in der Liste, ob bei einer Maschine eine Bearbeitung (Animation) angelegt ist */
function processBadge(a: Asset): string {
  const steps = a.process?.steps ?? [];
  if (!steps.length) return '<span class="proc-badge none" title="Keine Bearbeitung angelegt (Reiter „Bearbeitung“)">– keine Bearbeitung</span>';
  const names = steps.map((x) => stepLabel(x.kind)).join(', ');
  return `<span class="proc-badge" title="Bearbeitung: ${esc(names)}">🪚 ${steps.length} ${steps.length === 1 ? 'Funktion' : 'Funktionen'}</span>`;
}

/**
 * 0.127: Zustand der Liste über das Neuzeichnen hinweg (jede Katalog-Änderung zeichnet neu):
 * Bearbeiten entsperrt, Suche und das Feld, in dem gerade getippt wird.
 * 0.198: dazu Excel-Filter je Spalte (angehakte Werte) und Sortierung.
 */
interface ListState {
  edit: boolean; q: string; focus: string | null; filters: Record<string, Set<string>>; sort: { id: string; dir: 1 | -1 };
  /** 0.241: abgehakte Zeilen in der Auswahlspalte (für Sammelaktionen wie Löschen, Aktiv/Inaktiv) */
  sel: Set<string>;
  /** 0.254: aufgeklappte Anschlusspunkte je Zeile */
  ports: Set<string>;
  /** 0.254: ausgeblendete Spalten (im Browser gemerkt) */
  hide: Set<string>;
}
const listState: Record<'assets' | 'groups', ListState> = {
  assets: { edit: false, q: '', focus: null, filters: {}, sort: { id: 'nr', dir: 1 }, sel: new Set(), ports: new Set(), hide: new Set() },
  groups: { edit: false, q: '', focus: null, filters: {}, sort: { id: 'nr', dir: 1 }, sel: new Set(), ports: new Set(), hide: new Set() },
};
const COLS_KEY = (groups: boolean) => `konfigurator.katalog-spalten-aus${groups ? '-gruppen' : ''}`;
for (const g of [false, true]) {
  try { const s = JSON.parse(localStorage.getItem(COLS_KEY(g)) ?? 'null'); if (Array.isArray(s)) listState[g ? 'groups' : 'assets'].hide = new Set(s.map(String)); } catch { /* egal */ }
}
const SORT_KEY = (groups: boolean) => `konfigurator.katalog-sortierung${groups ? '-gruppen' : ''}`;
for (const g of [false, true]) {
  try { const s = JSON.parse(localStorage.getItem(SORT_KEY(g)) ?? 'null'); if (s?.id) listState[g ? 'groups' : 'assets'].sort = s; } catch { /* egal */ }
}

/** 0.198: Spalte der Katalog-Tabelle */
interface ACol {
  id: string;
  label: string;
  unit?: string;
  num?: boolean;
  /** Wert zum Sortieren */
  get: (a: Asset) => string | number | undefined;
  /** angezeigter Text (auch für Filter und Suche); fehlt = get */
  text?: (a: Asset) => string;
  /** eigene Darstellung in der Zelle (sonst text) */
  html?: (a: Asset) => string;
  /** im Bearbeiten-Modus direkt änderbar */
  edit?: (a: Asset) => string | null;
  cls?: string;
}

/** 0.127: ein Feld aus der Liste speichern (liest frisch und ändert nur dieses Feld) */
async function saveListField(id: string, field: string, raw: string, el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): Promise<void> {
  let value: unknown;
  let emptyKurz = false;
  if (field === 'name') { value = raw.trim(); if (!value) { toast('Der Name darf nicht leer sein.', 'err'); return; } }
  else if (field === 'kurz') {
    value = normalizeKurz(raw);
    if (raw.trim() && !value) { toast('Kurzzeichen: nur Buchstaben, z. B. ZD.', 'err'); return; }
    // 0.286 (Basti): bei Zaun-Teilen darf das Kurzzeichen leer bleiben (dann kein Kurzzeichen im Zaun)
    if (!value) { value = undefined; emptyKurz = true; } else el.value = String(value);
  }
  else if (field === 'wwSeite') value = asWwSeite(raw);
  else if (field === 'price') value = Math.max(0, num(raw.replace(',', '.')));
  else if (field === 'description') value = raw.trim();
  else if (field === 'zaunArt') value = raw || 'none';
  else if (field === 'laufArt') value = raw || 'none';
  else return;
  el.classList.add('saving');
  try {
    await patchAsset(id, (a) => {
      // 0.320 (Basti): auch Laufweg-Teile dürfen ohne Kurzzeichen sein
      if (emptyKurz && !fenceRoleOf(a) && !laufArtOf(a)) throw new Error('Kurzzeichen darf nur bei Zaun- und Laufweg-Teilen leer sein – bitte Buchstaben eingeben, z. B. ZD.');
      const next = { ...a } as Record<string, unknown>;
      if (value === undefined) delete next[field]; else next[field] = value;
      return next as unknown as Asset;
    });
    toast('Gespeichert');
  } catch (e) {
    toast(`Speichern fehlgeschlagen: ${errorText(e)}`, 'err');
  } finally { el.classList.remove('saving'); }
}

/** 0.198: Eingabefeld in einer Tabellenzelle (Bearbeiten-Modus) */
function cellInput(a: Asset, field: string): string {
  const f = `data-edit-id="${esc(a.id)}" data-edit-field="${field}" aria-label="${field}"`;
  if (field === 'wwSeite') return `<select class="cell-in" ${f}><option value="">keine</option>${WW_SEITEN.map((w) => `<option value="${w.id}" ${a.wwSeite === w.id ? 'selected' : ''}>${esc(w.id)}</option>`).join('')}</select>`;
  if (field === 'price') return `<input class="cell-in num" ${f} type="number" inputmode="decimal" step="any" min="0" value="${a.price ?? 0}" />`;
  if (field === 'description') return `<textarea class="cell-in info" ${f} rows="1">${esc(a.description ?? '')}</textarea>`;
  if (field === 'kurz') return `<input class="cell-in kurz" ${f} value="${esc(a.kurz ?? '')}" maxlength="6" autocomplete="off" />`;
  return `<input class="cell-in" ${f} value="${esc(a.name)}" autocomplete="off" />`;
}

const fmtNum = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** 0.236: Assets aktiv/inaktiv schalten und Bescheid geben */
async function setActive(ids: string[], on: boolean): Promise<void> {
  if (!ids.length) { toast(on ? 'Alle ausgewählten sind schon aktiv.' : 'Alle ausgewählten sind schon inaktiv.'); return; }
  try {
    await setAssetsActive(ids, on);
    toast(ids.length === 1 ? (on ? 'Aktiv – wird im Konfigurator angeboten' : 'Inaktiv – wird im Konfigurator nicht mehr angezeigt')
      : `${ids.length} ${on ? 'aktiviert' : 'inaktiv geschaltet'}`);
  } catch (e) {
    toast(`Speichern fehlgeschlagen: ${errorText(e)}`, 'err');
  }
}

/** Spalten der Tabelle: Assets bzw. Maschinengruppen (groups = true) */
function assetColumns(c: Catalog, groups: boolean): ACol[] {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const catName = new Map(c.categories.map((x) => [x.code, x.name]));
  const typeName = new Map(c.types.map((t) => [t.id, t.name]));
  const steps = (a: Asset) => a.process?.steps?.length ?? 0;
  const cols: (ACol | false)[] = [
    { id: 'nr', label: 'Nr.', get: (a) => a.id, cls: 'first' },
    // 0.236 (Basti): Haken = im Konfigurator angeboten; ohne Haken = inaktiv (nirgends mehr angezeigt)
    { id: 'active', label: 'Aktiv', get: (a) => (isActive(a) ? 'aktiv' : 'inaktiv'), cls: 'active-col',
      html: (a) => `<button type="button" class="active-box" role="checkbox" aria-checked="${isActive(a)}" data-action="toggle-active" data-id="${esc(a.id)}"
        title="${isActive(a) ? 'Aktiv – wird im Konfigurator angeboten. Antippen = inaktiv schalten' : 'Inaktiv – wird im Konfigurator nicht angezeigt. Antippen = wieder aktiv'}"
        aria-label="${esc(kennung(a))} aktiv">${isActive(a) ? '✓' : ''}</button>` },
    { id: 'kurz', label: 'Kurzzeichen', get: (a) => (a.kurz ?? '').trim() || (fenceRoleOf(a) || laufArtOf(a) ? '' : a.type), edit: groups ? undefined : () => 'kurz' },
    { id: 'name', label: groups ? 'Name' : 'Maschinenname', get: (a) => a.name, edit: () => 'name', cls: 'name' },
    // 0.284 (Basti): Zaun-Art als Auswahl (leer = kein Zaunteil); ohne Wahl aus dem Namen vorbelegt (blass)
    !groups && { id: 'zaun', label: 'Zaun-Art', get: (a) => fenceRoleText(fenceRoleOf(a)) || (fenceNameUnknown(a) ? 'Breite fehlt' : undefined), cls: 'zaun-col',
      html: (a) => {
        const v = zaunArtValue(a), auto = !a.zaunArt;
        const warn = fenceNameUnknown(a);
        return `<select class="cell-in zaun-sel${auto && v ? ' auto' : ''}" data-action="zaun-art" data-edit-id="${esc(a.id)}" data-edit-field="zaunArt" aria-label="Zaun-Art"
          title="${auto && v ? 'Aus dem Namen erkannt – auswählen legt es fest' : 'Was der Sicherheitszaun aus diesem Asset baut (leer = kein Zaunteil). Die Breite kommt aus der Zahl im Namen.'}">
          <option value="none">–</option>${ZAUN_ARTEN.map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${warn ? ' <span class="err small" title="Für eine Tür muss die Breite im Namen stehen, z. B. „Zaun Tür 900 Anschlag links“">⚠ Breite im Namen?</span>' : ''}`;
      } },
    // 0.314 (Basti): Laufweg-Art – Preisteil für Übergänge/Laufwege (leer = keins); ohne Wahl aus dem Namen vorbelegt (blass)
    !groups && { id: 'lauf', label: 'Laufweg-Art', get: (a) => laufArtText(laufArtOf(a)) || undefined, cls: 'zaun-col',
      html: (a) => {
        const v = a.laufArt && a.laufArt !== 'none' ? a.laufArt : a.laufArt === 'none' ? '' : laufArtFromName(a.name ?? '') ?? '';
        const auto = !a.laufArt;
        return `<select class="cell-in zaun-sel${auto && v ? ' auto' : ''}" data-action="zaun-art" data-edit-id="${esc(a.id)}" data-edit-field="laufArt" aria-label="Laufweg-Art"
          title="${auto && v ? 'Aus dem Namen erkannt – auswählen legt es fest' : 'Preisteil für Übergänge und Laufwege (Eigenpreis je m oder je Stück); leer = keins'}">
          <option value="none">–</option>${LAUF_ARTEN.map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      } },
    !groups && { id: 'ww', label: 'WW-Seite', get: (a) => a.wwSeite ?? '', edit: () => 'wwSeite' },
    !groups && { id: 'cat', label: 'Kategorie', get: (a) => catName.get(a.category) ?? a.category },
    { id: 'type', label: 'Maschinenart', get: (a) => typeName.get(`${a.category}-${a.type}`) ?? a.type },
    groups && { id: 'comps', label: 'Bestandteile', num: true, get: (a) => a.components?.length ?? 0 },
    !groups && { id: 'proc', label: 'Bearbeitung', num: true, get: steps,
      text: (a) => (steps(a) ? `${steps(a)} ${steps(a) === 1 ? 'Funktion' : 'Funktionen'}` : 'keine'), html: processBadge },
    !groups && { id: 'model', label: '3D-Modell', get: (a) => (a.model ? 'ja' : a.gen ? 'PA' : 'nein'),
      html: (a) => (a.model ? '✓ ja' : a.gen ? '<span class="muted">PA</span>' : '<span class="muted">–</span>') },
    // 0.254 (Basti): Anschlusspunkte, bei mehreren zum Aufklappen
    !groups && { id: 'ports', label: 'Anschlusspunkte', get: (a) => ownPorts(a).length, cls: 'ports-col',
      text: (a) => ownPorts(a).map((r) => r.name).join(', ') || 'keine eigenen' },
    { id: 'ngo', label: 'NGO', num: true, get: (a) => a.ngoIds.length || undefined },
    // Maschinencode (Basti 2026-12-08): welche Code-Vorlage gilt – leer = keine (Code ist nur das Kurzzeichen)
    // 0.440: Code-Regel im Asset – Spalte zeigt den Code der Grundausführung (leer = keine Regel)
    !groups && { id: 'codeTpl', label: 'Maschinencode', get: (a) => (a.codeParts?.some((p) => p.kind !== 'free') ? buildCode({ parts: a.codeParts }, assetInput(a, c)) : undefined),
      html: (a) => (a.codeParts?.some((p) => p.kind !== 'free') ? `<code>${esc(buildCode({ parts: a.codeParts }, assetInput(a, c)))}</code>` : '<span class="muted">–</span>') },
    ...c.fields.map((f): ACol => ({ id: `f_${f.key}`, label: f.label, unit: f.unit, num: f.type === 'number',
      get: (a) => { const v = a.fields?.[f.key]; return v === '' ? undefined : v; } })),
    { id: 'info', label: 'Info', get: (a) => a.description ?? '', edit: () => 'description', cls: 'info' },
    { id: 'price', label: 'Preis', num: true, get: (a) => basePrice(a, byId), text: (a) => formatEuro(basePrice(a, byId)),
      edit: (a) => (a.gen || groups ? null : 'price') },
  ];
  return cols.filter((x): x is ACol => !!x);
}

const colText = (k: ACol, a: Asset): string => {
  if (k.text) return k.text(a);
  const v = k.get(a);
  return v === undefined || v === null ? '' : typeof v === 'number' ? fmtNum(v) : String(v);
};

/** 0.198 (Basti): Katalog als Tabelle wie in Excel – Spalten sortieren (Kopf anklicken) und filtern (▾). */
export function renderAssetsTab(panel: HTMLElement, c: Catalog, groups: boolean): void {
  closeSheetFilter();
  const st = listState[groups ? 'groups' : 'assets'];
  const items = c.assets.filter((a) => isGroup(a) === groups);
  const allCols = assetColumns(c, groups);
  // 0.254 (Basti): Spalten ein-/ausblenden – Nr. bleibt immer
  const cols = allCols.filter((k) => k.id === 'nr' || !st.hide.has(k.id));
  for (const k of Object.keys(st.filters)) if (!cols.some((x) => x.id === k)) delete st.filters[k];

  panel.innerHTML = `
    <div class="toolbar">
      <input type="search" class="grow" placeholder="🔍 In allen Spalten suchen (Nr., Name, Kurzzeichen, Info …)" aria-label="Suchen" data-search autocomplete="off" />
      <button type="button" class="btn" data-action="clear-all" hidden>✕ Alle Filter löschen</button>
      <span class="muted small" data-count></span>
      <span class="col-pick">
        <button type="button" class="btn" data-action="cols" aria-expanded="false" aria-haspopup="true" title="Spalten ein- oder ausblenden">☰ Spalten${allCols.length - cols.length ? ` <span class="badge">${allCols.length - cols.length} aus</span>` : ''}</button>
        <div class="col-pop" data-col-pop hidden role="group" aria-label="Spalten ein- oder ausblenden">
          <p class="muted small">Haken = Spalte wird gezeigt</p>
          ${allCols.map((k) => `<label class="check"><input type="checkbox" data-col-on="${esc(k.id)}" ${k.id === 'nr' || !st.hide.has(k.id) ? 'checked' : ''} ${k.id === 'nr' ? 'disabled' : ''} /> ${esc(k.label)}</label>`).join('')}
          <div class="row"><button type="button" class="btn small" data-action="cols-all">Alle zeigen</button></div>
        </div>
      </span>
      ${groups ? '' : '<button type="button" class="btn" data-action="new-pa" title="Parametrisches Bauteil: Variablen und Elemente (Quader, Zylinder) komplett hier anlegen">＋ Neue PA</button>'}
      <button type="button" class="btn edit-lock${st.edit ? ' on' : ''}" data-action="edit-lock" aria-pressed="${st.edit}"
        title="${st.edit ? 'Bearbeiten in der Liste beenden (sperren)' : 'Gesperrt – antippen: Name, Kurzzeichen, WW-Seite, Preis und Info direkt in der Tabelle ändern'}">${st.edit ? '🔓 Bearbeiten' : '🔒 Gesperrt'}</button>
      ${groups ? '' : '<button type="button" class="btn" data-action="fence-parts" title="Fehlende Teile des Sicherheitszauns anlegen (Zaunelement, Türen, Hydraulik, Schiebetüren, Portal)">▦ Zaun-Standardteile</button>'}
      ${groups ? '' : '<button type="button" class="btn" data-action="walk-parts" title="Fehlende Preisteile für Übergänge und Laufwege anlegen (Laufsteg je m, Treppenstufe, Zwischenpodest, Geländer je m, Stütze)">▦ Laufweg-Standardteile</button>'}
      ${groups ? '' : '<button type="button" class="btn" data-action="csv-import" title="Viele Assets auf einmal aus einer CSV-Datei (Excel) anlegen: Name, Werkzeugwechselseite, Kurzzeichen">⇪ CSV-Import</button>'}
      <button type="button" class="btn accent" data-action="new">+ ${groups ? 'Maschinengruppe' : 'Asset'}</button>
    </div>
    <div class="sel-bar" role="region" aria-label="Sammelaktionen für die abgehakten Zeilen" data-sel-bar hidden>
      <span><b data-sel-count>0</b> ausgewählt<span class="muted small" data-sel-hidden></span></span>
      <button type="button" class="btn small" data-action="sel-active" title="Alle abgehakten aktiv schalten (werden im Konfigurator angeboten)">☑ Aktiv setzen</button>
      <button type="button" class="btn small" data-action="sel-inactive" title="Alle abgehakten inaktiv schalten (werden im Konfigurator nicht mehr angezeigt)">☐ Inaktiv setzen</button>
      <button type="button" class="btn small danger" data-action="sel-delete" title="Alle abgehakten endgültig löschen – vorher kommt eine Rückfrage mit allen Namen">🗑 Löschen</button>
      <span class="spacer"></span>
      <button type="button" class="btn small" data-action="sel-none" title="Alle Haken entfernen">✕ Auswahl aufheben</button>
    </div>
    ${st.edit ? '<p class="small edit-note">🔓 Bearbeiten ist offen: Änderungen werden beim Verlassen eines Felds sofort gespeichert. Zum Sperren oben auf 🔓 tippen.</p>' : ''}
    <div class="sheet-wrap cat-sheet" data-wrap><table class="sheet"><thead></thead><tbody data-list></tbody></table></div>
    <p class="muted small"><b>Auswahl</b> (Kästchen ganz links): Zeilen abhaken, dann oben eine Aktion wählen (Aktiv / Inaktiv setzen, Löschen). Das Kästchen im Spaltenkopf hakt alle Zeilen ab, die gerade zu sehen sind (Suche/Filter beachten), oder nimmt alle Haken wieder weg.</p>
    <p class="muted small"><b>Aktiv</b> ist der Status: ✓ = wird im Konfigurator angeboten, leer = inaktiv (schon verbaute bleiben in ihren Anlagen). Antippen schaltet um.</p>
    <p class="muted small">Spaltenname anklicken = sortieren (nochmal = umgekehrt). <b>▾</b> neben dem Spaltennamen = filtern wie in Excel (Haken setzen). Das Suchfeld sucht in allen Spalten. Zeile anklicken = Maschine öffnen, <b>↗</b> = in eigenem Fenster.</p>
    ${groups ? '' : '<p class="small muted" data-storage>Speicher für 3D-Modelle wird ermittelt …</p>'}`;
  if (!groups) void drawStorage(panel.querySelector<HTMLElement>('[data-storage]')!, c);

  const head = panel.querySelector<HTMLElement>('thead')!;
  const list = panel.querySelector<HTMLElement>('[data-list]')!;
  const search = panel.querySelector<HTMLInputElement>('[data-search]')!;
  const count = panel.querySelector<HTMLElement>('[data-count]')!;
  const clearAll = panel.querySelector<HTMLButtonElement>('[data-action="clear-all"]')!;
  const valueOf = (k: ACol, a: Asset) => colText(k, a) || EMPTY;
  const passes = (a: Asset, skip?: string) => cols.every((k) => k.id === skip || !st.filters[k.id] || st.filters[k.id].has(valueOf(k, a)));
  const matchesQuery = (a: Asset) => {
    const q = st.q.trim().toLowerCase();
    return !q || kennung(a).toLowerCase().includes(q) || cols.some((k) => colText(k, a).toLowerCase().includes(q));
  };

  const drawHead = () => {
    const arrow = (k: ACol) => (st.sort.id === k.id ? (st.sort.dir === 1 ? ' ▲' : ' ▼') : '');
    head.innerHTML = `<tr><th class="sel-col"><button type="button" class="active-box sel-box" role="checkbox" data-action="sel-all" data-sel-head aria-label="Alle angezeigten auswählen"></button></th>${cols.map((k) => `<th class="${k.num ? 'num' : ''}${k.cls ? ` ${k.cls}` : ''}${st.filters[k.id] ? ' filtered' : ''}" aria-sort="${st.sort.id === k.id ? (st.sort.dir === 1 ? 'ascending' : 'descending') : 'none'}">
      <div class="th-in"><button type="button" class="th-sort" data-action="sort" data-col="${esc(k.id)}">${esc(k.label)}${k.unit ? ` <span class="unit">${esc(k.unit)}</span>` : ''}${arrow(k)}</button><button type="button" class="th-filter" data-action="filter" data-col="${esc(k.id)}" aria-label="${esc(k.label)} filtern" title="${st.filters[k.id] ? 'Filter aktiv – ändern' : 'Filtern'}">${st.filters[k.id] ? '⏷' : '▾'}</button></div></th>`).join('')}<th class="act"></th></tr>`;
  };

  let shown: Asset[] = [];
  /** 0.241: Zähler, Sammelaktionen-Leiste und Kopf-Kästchen (keins / einige / alle angezeigten) */
  const drawSel = () => {
    const n = st.sel.size;
    const bar = panel.querySelector<HTMLElement>('[data-sel-bar]')!;
    bar.hidden = !n;
    panel.querySelector('[data-sel-count]')!.textContent = String(n);
    const shownIds = new Set(shown.map((a) => a.id));
    const hidden = [...st.sel].filter((id) => !shownIds.has(id)).length;
    panel.querySelector('[data-sel-hidden]')!.textContent = hidden ? ` (davon ${hidden} gerade ausgeblendet)` : '';
    const box = panel.querySelector<HTMLElement>('[data-sel-head]')!;
    const on = shown.filter((a) => st.sel.has(a.id)).length;
    const state = !on ? 'false' : on === shown.length ? 'true' : 'mixed';
    box.setAttribute('aria-checked', state);
    box.textContent = state === 'true' ? '✓' : state === 'mixed' ? '–' : '';
    box.title = state === 'true' ? 'Alle Haken entfernen' : 'Alle angezeigten auswählen (Suche/Filter beachten)';
  };
  const draw = () => {
    const rows = items.filter((a) => passes(a) && matchesQuery(a));
    shown = rows;
    const sc = cols.find((k) => k.id === st.sort.id) ?? cols[0];
    rows.sort((x, y) => compareCells(sc.get(x), sc.get(y), st.sort.dir) || x.id.localeCompare(y.id));
    clearAll.hidden = !st.q.trim() && !Object.keys(st.filters).length;
    const off = items.filter((a) => !isActive(a)).length;
    count.textContent = (rows.length === items.length ? `${items.length} ${groups ? 'Gruppe(n)' : 'Maschine(n)'}` : `${rows.length} von ${items.length}`)
      + (off ? ` · ${off} inaktiv` : '');
    const cell = (k: ACol, a: Asset) => {
      const field = st.edit ? k.edit?.(a) : null;
      const t = colText(k, a);
      const inner = field ? cellInput(a, field) : k.id === 'ports' ? portsCell(a, st.ports.has(a.id)) : k.html ? k.html(a) : esc(t);
      return `<td class="${k.num ? 'num' : ''}${k.cls ? ` ${k.cls}` : ''}${field ? ' editing' : ''}"${k.id === 'info' && t && !field ? ` title="${esc(t)}"` : ''}>${inner}</td>`;
    };
    for (const id of [...st.sel]) if (!items.some((a) => a.id === id)) st.sel.delete(id);
    const rowAttr = (a: Asset) => {
      const cls = `${isActive(a) ? '' : ' row-inactive'}`;
      const on = st.sel.has(a.id) ? ' sel-on' : '';
      return st.edit ? `class="edit-mode${cls}${on}"` : `data-action="edit" tabindex="0" class="${`${cls}${on}`.trim()}"`;
    };
    const copyBtn = (a: Asset) => `<button type="button" class="icon-btn" data-action="copy" data-id="${esc(a.id)}" title="Kopieren – neue Maschine mit allen Einstellungen, das 3D-Modell lässt sich danach tauschen" aria-label="${esc(kennung(a))} kopieren">⧉</button>`;
    list.innerHTML = rows.map((a) => `
      <tr ${rowAttr(a)} data-id="${esc(a.id)}">
        <td class="sel-col" data-action="sel" data-id="${esc(a.id)}" title="Abhaken für Sammelaktionen"><span class="active-box sel-box" role="checkbox" tabindex="0" aria-checked="${st.sel.has(a.id)}" aria-label="${esc(kennung(a))} auswählen">${st.sel.has(a.id) ? '✓' : ''}</span></td>
        ${cols.map((k) => cell(k, a)).join('')}
        <td class="act">${st.edit
          ? `<button type="button" class="icon-btn" data-action="edit" data-id="${esc(a.id)}" title="Maschine öffnen" aria-label="${esc(kennung(a))} öffnen">✎</button>${copyBtn(a)}`
          : `${copyBtn(a)}<button type="button" class="icon-btn" data-action="window" data-id="${esc(a.id)}" title="In eigenem Fenster öffnen (z. B. für den zweiten Bildschirm)" aria-label="${esc(kennung(a))} in eigenem Fenster öffnen">↗</button>`}</td>
      </tr>`).join('')
      || `<tr><td class="empty" colspan="${cols.length + 2}">${items.length ? 'Nichts passt zu Suche/Filter.' : groups ? 'Noch keine Maschinengruppen. Lege zuerst einzelne Assets an.' : 'Noch keine Assets.'}</td></tr>`;
    drawSel();
    if (st.edit && st.focus) {
      const [fid, ff] = st.focus.split('|');
      list.querySelector<HTMLElement>(`[data-edit-id="${CSS.escape(fid)}"][data-edit-field="${CSS.escape(ff)}"]`)?.focus({ preventScroll: true });
    }
  };

  const openFilter = (btn: HTMLElement) => {
    const id = btn.dataset.col!;
    const k = cols.find((x) => x.id === id);
    if (!k) return;
    // Werte aus den Zeilen, die die ANDEREN Filter durchlassen (wie Excel)
    const base = items.filter((a) => passes(a, id) && matchesQuery(a));
    openSheetFilter({
      btn, id, label: k.label, num: k.num,
      values: filterValues(base, (a) => colText(k, a), (a) => k.get(a), st.filters[id]),
      current: st.filters[id],
      onSort: (dir) => setSort({ id, dir }),
      onApply: (sel) => { if (sel) st.filters[id] = sel; else delete st.filters[id]; drawHead(); draw(); },
    });
  };
  const setSort = (s: ListState['sort']) => {
    st.sort = s;
    try { localStorage.setItem(SORT_KEY(groups), JSON.stringify(s)); } catch { /* egal */ }
    drawHead(); draw();
  };

  search.value = st.q;
  search.addEventListener('input', () => { st.q = search.value; draw(); });
  const saveCols = () => { try { localStorage.setItem(COLS_KEY(groups), JSON.stringify([...st.hide])); } catch { /* egal */ } };
  const colPop = panel.querySelector<HTMLElement>('[data-col-pop]')!;
  colPop.addEventListener('change', (e) => {
    const box = (e.target as HTMLElement).closest<HTMLInputElement>('[data-col-on]');
    if (!box) return;
    if (box.checked) st.hide.delete(box.dataset.colOn!); else st.hide.add(box.dataset.colOn!);
    saveCols();
    renderAssetsTab(panel, c, groups);
    // Auswahl bleibt offen, damit man mehrere Spalten nacheinander umschalten kann
    const pop = panel.querySelector<HTMLElement>('[data-col-pop]');
    if (pop) { pop.hidden = false; panel.querySelector('[data-action="cols"]')?.setAttribute('aria-expanded', 'true'); }
  });
  // daneben tippen schließt die Spaltenauswahl
  const closeCols = (e: PointerEvent) => {
    if (!panel.isConnected) { document.removeEventListener('pointerdown', closeCols, true); return; }
    const pop = panel.querySelector<HTMLElement>('[data-col-pop]');
    if (pop && !pop.hidden && !(e.target as HTMLElement).closest('.col-pick')) {
      pop.hidden = true;
      panel.querySelector('[data-action="cols"]')?.setAttribute('aria-expanded', 'false');
    }
  };
  offCols.get(panel)?.();
  document.addEventListener('pointerdown', closeCols, true);
  offCols.set(panel, () => document.removeEventListener('pointerdown', closeCols, true));
  drawHead();
  draw();
  // Tastatur: Enter auf einer Zeile öffnet die Maschine
  list.addEventListener('keydown', (e) => {
    const tr = e.target as HTMLElement;
    if (e.key === 'Enter' && tr.matches('tr[data-action="edit"]')) navigate(assetHref(tr.dataset.id!).slice(1));
    if ((e.key === 'Enter' || e.key === ' ') && tr.matches('.sel-box')) { e.preventDefault(); e.stopPropagation(); tr.click(); }
  });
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

  // 0.239: beim Neuzeichnen im selben Element (Bearbeiten/Löschen-Modus) die alten Klick-Handler lösen, sonst stapeln sie sich
  offActions.get(panel)?.();
  offActions.set(panel, onAction(panel, {
    'edit-lock': () => {
      st.edit = !st.edit;
      st.focus = null;
      renderAssetsTab(panel, c, groups);
    },
    new: () => newAssetDialog(c, groups),
    'csv-import': () => assetCsvDialog(c),
    'fence-parts': () => fencePartsDialog(c),
    'walk-parts': () => walkPartsDialog(c),
    'zaun-art': () => { /* Auswahl – gespeichert wird beim Ändern */ },
    'new-pa': () => newAssetDialog(c, false, true),
    edit: (el) => navigate(assetHref(el.dataset.id!).slice(1)),
    window: (el) => openAssetWindow(el.dataset.id!),
    sort: (el) => {
      const id = el.dataset.col!;
      setSort(st.sort.id === id ? { id, dir: (st.sort.dir * -1) as 1 | -1 } : { id, dir: 1 });
    },
    filter: (el) => openFilter(el),
    // 0.254: Anschlusspunkte einer Zeile auf-/zuklappen (öffnet nicht die Maschine)
    'ports-toggle': (el) => {
      const id = el.dataset.id!;
      if (st.ports.has(id)) st.ports.delete(id); else st.ports.add(id);
      const td = el.closest('td');
      const a = items.find((x) => x.id === id);
      if (td && a) td.innerHTML = portsCell(a, st.ports.has(id));
    },
    // 0.254: Spalten ein-/ausblenden
    cols: (el) => {
      const pop = panel.querySelector<HTMLElement>('[data-col-pop]')!;
      pop.hidden = !pop.hidden;
      el.setAttribute('aria-expanded', String(!pop.hidden));
    },
    'cols-all': () => { st.hide.clear(); saveCols(); renderAssetsTab(panel, c, groups); },
    // 0.239 (Basti): Asset kopieren (3D-Modell lässt sich danach tauschen)
    copy: (el) => { const a = c.assets.find((x) => x.id === el.dataset.id); if (a) copyAssetDialog(a); },
    // 0.241 (Basti): Auswahlspalte – abhaken, dann Sammelaktion (ersetzt den Löschen-Modus aus 0.239)
    sel: (el) => {
      const id = el.dataset.id!;
      if (st.sel.has(id)) st.sel.delete(id); else st.sel.add(id);
      const on = st.sel.has(id);
      el.closest('tr')?.classList.toggle('sel-on', on);
      const box = el.querySelector('.sel-box');
      if (box) { box.setAttribute('aria-checked', String(on)); box.textContent = on ? '✓' : ''; }
      drawSel();
    },
    'sel-all': () => {
      const all = shown.length > 0 && shown.every((a) => st.sel.has(a.id));
      if (all) st.sel.clear(); else for (const a of shown) st.sel.add(a.id);
      draw();
    },
    'sel-none': () => { st.sel.clear(); draw(); },
    'sel-active': () => void setActive(items.filter((a) => st.sel.has(a.id) && !isActive(a)).map((a) => a.id), true),
    'sel-inactive': () => void setActive(items.filter((a) => st.sel.has(a.id) && isActive(a)).map((a) => a.id), false),
    'sel-delete': () => {
      if (!st.sel.size) return;
      // Auswahl schon beim Start leeren: während des Löschens zeichnet die Liste mehrmals neu
      deleteManyDialog(c, [...st.sel], () => { st.sel.clear(); if (panel.isConnected) renderAssetsTab(panel, c, groups); });
    },
    'toggle-active': (el) => {
      const on = el.getAttribute('aria-checked') !== 'true';
      el.setAttribute('aria-checked', String(on));
      el.textContent = on ? '✓' : '';
      el.closest('tr')?.classList.toggle('row-inactive', !on);
      void setActive([el.dataset.id!], on);
    },
    'clear-all': () => {
      for (const k of Object.keys(st.filters)) delete st.filters[k];
      st.q = ''; search.value = '';
      drawHead(); draw();
    },
  }));
}
const offActions = new WeakMap<HTMLElement, () => void>();
const offCols = new WeakMap<HTMLElement, () => void>();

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
          <input name="kurz" value="${esc(a?.kurz ?? '')}" maxlength="6" ${group ? `placeholder="${esc(a?.type ?? '')}"` : a && (fenceRoleOf(a) || laufArtOf(a)) ? 'placeholder="leer = kein Kurzzeichen"' : 'required'} /></label>
        ${group ? '' : `<label>Werkzeugwechselseite
          <select name="wwSeite"><option value="">keine</option>${WW_SEITEN.map((w) => `<option value="${w.id}" ${a?.wwSeite === w.id ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}</select></label>
        <label title="Rundlauf: wie der Stamm auf diesem Förderer fährt – längs (Rollen, Band) oder quer (seitlich geschoben, Querförderer). Leer = kein Förderer im Kreis.">Förderart (Rundlauf)
          <select name="conveyMode"><option value="">–</option>${CONVEY_MODES.map((m) => `<option value="${m.id}" ${a?.conveyor?.mode === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></label>
        <label title="Rundlauf: Tempo dieses Förderers in m/min – in der Anlage änderbar. Leer = Vorschub der Linie.">Tempo m/min
          <input name="conveySpeed" inputmode="decimal" value="${a?.conveyor?.speed ?? ''}" placeholder="Linie" /></label>`}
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
        <p class="muted small">Die Maschine bekommt beim Anlegen die <strong>NGO-Vorlage, deren Name im Maschinennamen vorkommt</strong> (z. B. Vorlage „VZO“ für „VZO 2000“, Admin → Reiter „NGO-Vorlagen“). Danach kannst du im Reiter „NGO (nicht grafisch)“ einzelne Einträge abwählen.</p>
      </fieldset>` : (() => {
      const ngos = assetNgos(a, c);
      const tpl = c.ngoTemplates.find((x) => x.id === a.ngoTemplate);
      return `
      <fieldset>
        <legend>NGO (wählbar im Konfigurator)</legend>
        <p class="muted small">${tpl ? `NGO-Vorlage: <strong>${esc(tpl.name)}</strong>. ` : ''}Haken = diese Maschine bekommt den Eintrag. Punkt rechts = <strong>Standard</strong> bei dieser Maschine (im Konfigurator vorausgewählt). Die Einträge selbst pflegst du in der NGO-Vorlage (Reiter „NGO-Vorlagen“).</p>
        ${ngos.length ? `${ngoToolbarHtml()}<div class="ngo-assign" data-ngo-list>${ngos.map((n) => ngoAssignHtml(n, a)).join('')}</div>
          <p class="muted small" data-ngo-empty hidden>Keine NGO passt zum Filter.</p>`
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
  // 0.286 (Basti): Zaun-Teile dürfen ohne Kurzzeichen sein
  // 0.320 (Basti): Laufweg-Teile ebenso
  if (!group && !kurz && !fenceRoleOf({ name, zaunArt: a?.zaunArt }) && !laufArtOf({ name, laufArt: a?.laufArt })) fail('Bitte ein Kurzzeichen eingeben (nur Buchstaben), z. B. ZD.');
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
  const { ngoIds, ngoChoices, ngoDefaults, ngoDefaultSets, ngoLocked } = a ? readNgoAssign(d, assetNgos(a, c)) : templateAssignment(tpl?.ngos ?? []);
  const wwSeite = group ? undefined : asWwSeite(d.get('wwSeite'));
  const description = String(d.get('description') ?? '').trim();
  return {
    category, type, name,
    kurz,
    wwSeite,
    conveyor: group ? undefined : cleanConveyor({ mode: asConveyMode(d.get('conveyMode')), speed: readSpeed(d.get('conveySpeed')) }),
    description,
    price: num(d.get('price')),
    fields,
    ngoIds,
    ngoChoices,
    ngoDefaults,
    ngoDefaultSets,
    ngoLocked,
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

/**
 * 0.239 (Basti): mehrere Assets auf einmal löschen – zeigt vorher alle Namen. Assets, die noch in einer
 * Maschinengruppe stecken (die nicht mit gelöscht wird), werden übersprungen.
 */
function deleteManyDialog(c: Catalog, ids: string[], start: () => void): void {
  const set = new Set(ids);
  const list = c.assets.filter((a) => set.has(a.id)).sort((x, y) => x.id.localeCompare(y.id));
  const usedIn = (a: Asset) => c.assets.filter((x) => !set.has(x.id) && x.components?.some((k) => k.assetId === a.id)).map(kennung);
  const blocked = list.filter((a) => usedIn(a).length);
  const ok = list.filter((a) => !usedIn(a).length);
  const withModel = ok.filter((a) => a.model || a.modelHistory?.length).length;
  const li = (a: Asset, extra = '') => `<li><span class="mono">${esc(kennung(a))}</span>${extra}</li>`;
  openDialog({
    title: `${ok.length} ${ok.length === 1 ? 'Eintrag' : 'Einträge'} löschen`,
    submitLabel: ok.length ? `🗑 ${ok.length} endgültig löschen` : 'Nichts zu löschen',
    body: `
      ${ok.length ? `<p>Diese werden <b>endgültig</b> gelöscht (kann nicht rückgängig gemacht werden):</p>
        <ul class="del-list">${ok.map((a) => li(a, a.model || a.modelHistory?.length ? ' <span class="muted small">· mit 3D-Modell</span>' : '')).join('')}</ul>` : ''}
      ${withModel ? `<p class="small">${withModel === 1 ? 'Ein Asset hat' : `${withModel} Assets haben`} 3D-Modelle – die Dateien werden mit allen Versionen gelöscht. Nutzt eine Kopie dasselbe Modell, bleibt es für die Kopie erhalten.</p>` : ''}
      ${blocked.length ? `<p class="warn-note">Nicht gelöscht, weil noch in einer Maschinengruppe verwendet:</p>
        <ul class="del-list">${blocked.map((a) => li(a, ` <span class="muted small">· in ${esc(usedIn(a).join(', '))}</span>`)).join('')}</ul>` : ''}
      <p class="muted small">Tipp: Wer eine Maschine nur nicht mehr anbieten will, kann sie stattdessen in der Spalte „Aktiv“ inaktiv schalten.</p>`,
    onSubmit: async () => {
      if (!ok.length) return;
      const keep = await filesUsedByOthers(ok.map((a) => a.id));
      start();
      let n = 0;
      try {
        for (const a of ok) { await deleteAllModelFiles(a, keep); await deleteAsset(a.id); n++; }
      } catch (e) {
        toast(`${n} von ${ok.length} gelöscht, dann Fehler: ${errorText(e)}`, 'err');
        return;
      }
      toast(`${n} gelöscht${blocked.length ? ` · ${blocked.length} übersprungen (in Gruppe verwendet)` : ''}`);
    },
  });
}

/**
 * 0.239 (Basti): Asset kopieren. Die Kopie bekommt die nächste freie Nummer und übernimmt alles
 * (Maße, Nullpunkt, Anschlusspunkte, Regeln, NGO, Bearbeitung, Infos, Preis). Das 3D-Modell wird nicht
 * doppelt gespeichert – die Kopie zeigt auf dieselbe Datei, bis man im Reiter „3D-Datei“ ein neues hochlädt.
 */
export function copyAssetDialog(a: Asset, before?: () => void): void {
  const group = isGroup(a);
  const hasModel = !!a.model;
  openDialog({
    title: `${group ? 'Maschinengruppe' : 'Asset'} kopieren`,
    submitLabel: '⧉ Kopie anlegen',
    body: `
      <p class="muted small">Kopie von <b class="mono">${esc(kennung(a))}</b>. Alles wird übernommen${group ? ' (auch die Bestandteile)' : ' – Maße, Nullpunkt, Anschlusspunkte, Regeln, NGO, Bearbeitung, Infos und Preis'}. Die Kopie bekommt die nächste freie Nummer.</p>
      <label>Name der Kopie<input name="name" value="${esc(`${a.name} Kopie`)}" required autocomplete="off" /></label>
      ${group ? '' : `<label>Kurzzeichen<input name="kurz" value="${esc(a.kurz ?? '')}" maxlength="6" autocomplete="off" placeholder="${esc(a.type)}" /></label>`}
      ${hasModel ? `<label class="check"><input type="checkbox" name="swap" checked /> Danach gleich das 3D-Modell tauschen (öffnet den Reiter „3D-Datei“)</label>
        <p class="muted small">Bis ein neues Modell hochgeladen ist, zeigt die Kopie dasselbe 3D-Modell wie das Original (kein doppelter Speicher).</p>` : ''}`,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const name = String(d.get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen eingeben.');
      const rawKurz = String(d.get('kurz') ?? '').trim();
      const kurz = rawKurz ? normalizeKurz(rawKurz) : '';
      if (rawKurz && !kurz) fail('Kurzzeichen: nur Buchstaben, z. B. ZD.');
      before?.();
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      // frisch lesen: Kopiert wird der gespeicherte Stand (auch wenn die Liste/Seite älter ist)
      const src = await getAsset(a.id) ?? a;
      const { id, createdAt, updatedAt, modelHistory, ...rest } = structuredClone(src);
      const data = { ...rest, name } as Omit<Asset, 'id' | 'createdAt' | 'updatedAt'>;
      if (!group) { if (kurz) data.kurz = kurz; else delete data.kurz; }
      const created = await createAsset(data);
      toast(`Kopie ${kennung(created)} angelegt`);
      if (hasModel && d.get('swap')) try { localStorage.setItem('konfigurator.assetTab', 'datei'); } catch { /* egal */ }
      navigate(`${assetHref(created.id).slice(1)}${location.hash.includes('fenster=1') ? '&fenster=1' : ''}`);
    },
  });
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
  const ngoDefaultSets: Record<string, string[]> = {};
  const locks = new Set(d.getAll('ngolock').map(String));
  const ngoLocked = ngoIds.filter((id) => locks.has(id));
  for (const id of ngoIds) {
    const n = ngos.find((x) => x.id === id);
    if (n?.kind !== 'choice') continue;
    const keys = d.getAll(`ngoch-${id}`).map(String);
    if (!keys.length) fail(`Bei „${n.name}“ bitte mindestens einen Eintrag anhaken.`);
    // Immer ausdrücklich speichern: neue Einträge der Vorlage kommen nicht automatisch dazu
    ngoChoices[id] = keys;
    if (n.multi) {
      // 0.440: mehrere Standards – nur speichern, wenn anders als die Std.-Haken der Vorlage
      const stds = d.getAll(`ngodef-${id}`).map(String).filter((k) => keys.includes(k));
      const order = n.choices.map(choiceKey);
      stds.sort((x, y) => order.indexOf(x) - order.indexOf(y));
      const tplStds = n.choices.filter((ch) => ch.isDefault && keys.includes(choiceKey(ch))).map(choiceKey);
      if (stds.join('|') !== tplStds.join('|')) ngoDefaultSets[id] = stds;
      continue;
    }
    const def = String(d.get(`ngodef-${id}`) ?? '');
    if (def && keys.includes(def)) ngoDefaults[id] = def;
  }
  return { ngoIds, ngoChoices, ngoDefaults, ngoDefaultSets, ngoLocked };
}

/** Suche, Filter und Sortierung über der NGO-Liste */
export function ngoToolbarHtml(): string {
  return `<div class="ngo-tools">
    <input type="search" class="grow" placeholder="Suchen in NGO und Einträgen" aria-label="NGO durchsuchen" data-ngo-search />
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
  const info = n.kind === 'bool' ? `Ja/Nein${n.surcharge || n.surchargeF ? ` · + ${esc(ngoPriceText(n))}` : ''}`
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
  // 0.440: „mehrere wählbar“ = mehrere Standards (Haken)
  const stds = new Set(on && a ? (n.multi ? defaultChoices(n, a) : [defaultChoice(n, a)]).filter(Boolean).map((ch) => choiceKey(ch!)) : []);
  const locked = on && !!a?.ngoLocked?.includes(n.id);
  const maxPrice = Math.max(0, ...n.choices.map((ch) => ch.surcharge || 0));
  return `<div class="ngo-item" data-ngo-item data-name="${esc(n.name)}" data-price="${maxPrice}">
    <div class="ngo-head">
      <button type="button" class="ngo-toggle" data-ngo-toggle aria-expanded="false" aria-label="${esc(n.name)} auf- oder zuklappen">▸</button>
      ${check}
      <button type="button" class="ngo-name grow" data-ngo-toggle>${esc(n.name)}</button>
      <span class="muted small" data-ngo-count></span>
      <label class="ngo-lock" title="Gesperrt = im Konfigurator vorkonfiguriert: der Standard gilt fest und kann nicht geändert werden"><input type="checkbox" name="ngolock" value="${esc(n.id)}" ${locked ? 'checked' : ''} aria-label="${esc(n.name)} sperren (vorkonfiguriert)" /> 🔒</label>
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
          <span class="muted small right">${esc(ngoPriceText(ch))}</span>
          <label class="ngo-std" title="Standard bei dieser Maschine"><input type="${n.multi ? 'checkbox' : 'radio'}" name="ngodef-${esc(n.id)}" value="${esc(choiceKey(ch))}" ${stds.has(choiceKey(ch)) ? 'checked' : ''} ${isOn(ch) ? '' : 'disabled'} aria-label="Standard bei dieser Maschine" /></label>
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
      const box = r.querySelector<HTMLInputElement>('input[name^="ngoch-"]')!;
      const radio = r.querySelector<HTMLInputElement>('input[name^="ngodef-"]');
      if (!radio) continue;
      radio.disabled = !box.checked;
      if (!box.checked) radio.checked = false;
      if (radio.type === 'checkbox') continue; // 0.440: mehrere Standards dürfen auch leer sein
      if (box.checked && (!first || (r.hasAttribute('data-tpl-std') && !first.closest('[data-tpl-std]')))) first = radio;
      if (radio.checked) checked = radio;
    }
    if (!checked && first) first.checked = true;
  };
  const isOpen = (item: HTMLElement) => !item.querySelector<HTMLElement>('[data-ngo-choices]')?.hidden;
  const count = (item: HTMLElement) => {
    const el = item.querySelector<HTMLElement>('[data-ngo-count]');
    if (!el) return;
    const boxes = [...item.querySelectorAll<HTMLInputElement>('[data-choice] input[name^="ngoch-"]')];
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
