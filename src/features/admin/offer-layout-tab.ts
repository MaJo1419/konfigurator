import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import {
  dropUnusedOfferFile, getGlobalVars, getOfferTemplates, offerFile, saveGlobalVars, saveOfferTemplates, uploadOfferFile,
} from '@/data/offer-layout-repo';
import { layoutFields } from '@/domain/line-layout';
import {
  A4, BLOCK_KINDS, PAGE_KINDS, SYSTEM_VARS, buildVars, cleanGlobalVars, defaultOfferLayout, isContent, kindLabel, newBlockId, snap,
  unknownLayoutVars, findTemplate, templateFiles, TILE_BLOCK_KINDS, TILE_VARS, TABLE_COLS, blockLabel, defaultTile, defaultTable, type OfferTemplate, type OfferTemplates, type BlockKind, type FileRef, type GlobalVar, type LayoutBlock, type LayoutPage, type OfferLayout, type PageKind, type PaperKind,
} from '@/domain/offer-layout';
import { LANGS, type Lang } from '@/domain/offer-i18n';
import { esc, toast } from '@/ui/dom';
import { drawLangTab } from './offer-lang-tab';
import { pdfPageCount, pdfPageImage } from '@/ui/pdf-thumb';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

/**
 * 0.404 Angebots-Layout-Designer (Admin, Basti 2026-12-07).
 * Reiter „Seiten“: jede Seite des Angebots auf A4 gestalten – Bausteine ziehen, Größe am Eck ändern, Raster.
 * Reiter „Briefpapier & Logo“: Briefpapier (PDF A4, Erst-/Folgeseite), Logo, Ränder, Akzentfarbe.
 * Reiter „Globale Variablen“: eigene {Variablen} für alle Layouts (Firma, Adresse, Bank …).
 * Alles wird sofort gespeichert. Ohne Layout bleibt das Angebot wie bisher.
 */

type Sub = 'pages' | 'paper' | 'vars' | 'lang';
/** was gerade bearbeitet wird: eine Seite oder ein Rahmen */
type Target = { t: 'page'; id: string } | { t: 'frame'; which: 'first' | 'follow' } | { t: 'tile' } | { t: 'table' };

// Zustand bleibt beim Neuzeichnen des Admin-Bereichs (Katalog-Änderungen) erhalten
/** 0.405: alle Vorlagen; `layout` = die gerade bearbeitete */
let templates: OfferTemplates | null = null;
let curId = '';
let layout: OfferTemplate | null = null;
let globals: GlobalVar[] = [];
let loaded = false;
let sub: Sub = 'pages';
let target: Target = { t: 'page', id: '' };
let selected: string | null = null;
let grid = 5;
let saveTimer = 0;
let status: 'saved' | 'saving' | 'dirty' | 'error' = 'saved';
const undoStack: string[] = [];
const redoStack: string[] = [];
let detach: (() => void) | null = null;
let varsDirty = false;
/** 0.413: Sprache, in der Text-Bausteine bearbeitet/gezeigt werden */
let blockLang: Lang = 'de';

export function stopOfferLayoutTab(): void { detach?.(); detach = null; }

export function renderOfferLayoutTab(panel: HTMLElement, c: Catalog): void {
  detach?.();
  detach = null;
  if (!loaded) {
    panel.innerHTML = '<p class="muted">Angebots-Layout wird geladen …</p>';
    void Promise.all([getOfferTemplates(), getGlobalVars()]).then(([t, g]) => {
      templates = t; globals = g; loaded = true;
      if (panel.isConnected) renderOfferLayoutTab(panel, c);
    }).catch((e) => { panel.innerHTML = `<p class="err">Angebots-Layout konnte nicht geladen werden: ${esc(errorText(e))}</p>`; });
    return;
  }
  const lineViews = layoutFields(c.lineLayout, c.lineFields);
  const varMap = () => buildVars({
    system: Object.fromEntries([...SYSTEM_VARS, ...(target.t === 'tile' ? [...TILE_VARS, ...c.fields.map((f) => ({ name: f.label }))] : [])].map((v) => [v.name, ''])),
    line: lineViews.map((f) => ({ key: f.key, label: f.label, short: f.short, value: '' })), globals,
  });

  layout = findTemplate(templates, curId);
  if (layout) curId = layout.id;
  if (!layout) {
    panel.innerHTML = `<div class="card ol-intro">
      <h2>Angebots-Layout</h2>
      <p>Hier gestaltest du jede Seite des Angebots selbst: Deckblatt, Anschreiben, Textseiten wie Zahlungsbedingungen oder AGB,
        dazu Kopf- und Fußzeile, Briefpapier und Logo. Die Haken im Angebotsfenster der Anlage bleiben wie bisher.</p>
      <p class="muted">Solange hier kein Layout angelegt ist, sieht das Angebot aus wie bisher.</p>
      <button type="button" class="btn accent" data-ol="start">Mit Standard-Layout beginnen</button>
    </div>`;
    panel.querySelector('[data-ol="start"]')!.addEventListener('click', () => {
      templates = { items: [{ ...defaultOfferLayout(), id: 'standard', name: 'Standard' }], def: 'standard' };
      curId = 'standard';
      target = { t: 'page', id: templates.items[0].pages[0].id };
      void saveOfferTemplates(templates).catch((e) => toast(`Layout nicht gespeichert: ${errorText(e)}`, 'err'));
      renderOfferLayoutTab(panel, c);
    });
    return;
  }
  const L = layout;
  const T = templates!;
  if (target.t === 'page' && !L.pages.some((p) => p.id === (target as { id: string }).id)) target = L.pages[0] ? { t: 'page', id: L.pages[0].id } : { t: 'frame', which: 'first' };

  panel.innerHTML = `
    <div class="toolbar ol-tpl">
      <label class="ol-tpl-pick">Vorlage
        <select data-ol-tpl>${T.items.map((x) => `<option value="${esc(x.id)}"${x.id === L.id ? ' selected' : ''}>${esc(x.name)}${x.id === T.def ? ' ★' : ''}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-ol="tpl-new" title="Neue Vorlage mit Standard-Aufbau">+ Neu</button>
      <button type="button" class="btn" data-ol="tpl-copy" title="Diese Vorlage kopieren">⧉ Kopieren</button>
      <button type="button" class="btn" data-ol="tpl-rename">✎ Umbenennen</button>
      <button type="button" class="btn" data-ol="tpl-def"${L.id === T.def ? ' disabled' : ''} title="Diese Vorlage ist im Angebotsfenster vorausgewählt">★ Als Standard</button>
      <button type="button" class="btn ghost danger" data-ol="tpl-del"${T.items.length < 2 ? ' disabled title="Die letzte Vorlage kann nicht gelöscht werden"' : ''}>Löschen</button>
    </div>
    <div class="toolbar ol-top">
      <nav class="ol-sub" role="tablist">
        <button type="button" class="tab" data-ol-sub="pages" aria-selected="${sub === 'pages'}">Seiten</button>
        <button type="button" class="tab" data-ol-sub="paper" aria-selected="${sub === 'paper'}">Briefpapier, Logo &amp; Ränder</button>
        <button type="button" class="tab" data-ol-sub="vars" aria-selected="${sub === 'vars'}">Globale Variablen</button>
        <button type="button" class="tab" data-ol-sub="lang" aria-selected="${sub === 'lang'}">🌐 Sprachen</button>
      </nav>
      <span class="spacer"></span>
      <span class="small ol-status" data-ol-status></span>
      <button type="button" class="btn" data-ol="undo" title="Rückgängig (Strg+Z)">↶</button>
      <button type="button" class="btn" data-ol="redo" title="Wiederholen (Strg+Y)">↷</button>
      <button type="button" class="btn" data-ol="probe" title="Probe-PDF mit Platzhaltern statt echter Anlage">Probe-PDF</button>
      <button type="button" class="btn ghost" data-ol="reset" title="Alles auf das Standard-Layout zurücksetzen">Standard</button>
    </div>
    <div data-ol-body></div>`;
  const body = panel.querySelector<HTMLElement>('[data-ol-body]')!;
  const statusEl = panel.querySelector<HTMLElement>('[data-ol-status]')!;
  const showStatus = () => {
    statusEl.textContent = status === 'saving' ? 'speichert …' : status === 'dirty' ? 'ungespeichert …' : status === 'error' ? 'nicht gespeichert!' : '✓ gespeichert';
    statusEl.className = `small ol-status ${status === 'error' ? 'err' : 'muted'}`;
  };
  showStatus();

  /** Änderung merken (für Rückgängig) und speichern */
  function change(fn: () => void, redraw = true) {
    undoStack.push(JSON.stringify(L));
    if (undoStack.length > 80) undoStack.shift();
    redoStack.length = 0;
    fn();
    queueSave();
    if (redraw) draw();
  }
  function queueSave(delay = 500) {
    status = 'dirty'; showStatus();
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      if (!templates) return;
      status = 'saving'; showStatus();
      try { await saveOfferTemplates(templates); status = 'saved'; } catch (e) { status = 'error'; toast(`Layout nicht gespeichert: ${errorText(e)}`, 'err'); }
      if (statusEl.isConnected) showStatus();
    }, delay);
  }
  function restore(json: string) {
    const v = JSON.parse(json) as OfferLayout;
    Object.assign(L, v);
    queueSave();
    draw();
  }

  // ---------- Hilfen ----------
  const curPage = (): LayoutPage | null => (target.t === 'page' ? L.pages.find((p) => p.id === (target as { id: string }).id) ?? null : null);
  const curBlocks = (): LayoutBlock[] => (target.t === 'page' ? curPage()?.blocks ?? [] : target.t === 'frame' ? L[target.which] : target.t === 'tile' ? L.tile?.blocks ?? [] : []);
  const curPaper = (): PaperKind => (target.t === 'page' ? curPage()?.paper ?? 'follow' : target.t === 'frame' ? target.which : 'none');
  const innerW = () => A4.w - L.margins.left - L.margins.right;
  const findBlock = (id: string | null) => (id ? curBlocks().find((b) => b.id === id) ?? null : null);

  function draw() {
    panel.querySelectorAll<HTMLElement>('[data-ol-sub]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.olSub === sub)));
    if (sub === 'pages') drawPages();
    else if (sub === 'paper') drawPaper();
    else if (sub === 'lang') drawLangTab(body, {
      c, templates: () => T, saveTemplates: () => queueSave(),
      globals: () => globals,
      saveGlobals: async () => { const clean = cleanGlobalVars(globals); await saveGlobalVars(clean); globals = clean; varsDirty = false; },
    });
    else drawVars();
  }

  // ---------- Reiter Seiten ----------
  function drawPages() {
    const missing = PAGE_KINDS.filter((k) => k.kind !== 'text' && !L.pages.some((p) => p.kind === k.kind));
    const isT = (t: Target) => JSON.stringify(t) === JSON.stringify(target);
    const pg = curPage();
    body.innerHTML = `<div class="ol">
      <aside class="ol-list">
        <h3>Kopf &amp; Fuß</h3>
        <button type="button" class="ol-item${isT({ t: 'frame', which: 'first' }) ? ' on' : ''}" data-ol-frame="first"><span class="ol-ic">1</span><span class="grow">Erstseite</span></button>
        <button type="button" class="ol-item${isT({ t: 'frame', which: 'follow' }) ? ' on' : ''}" data-ol-frame="follow"><span class="ol-ic">2</span><span class="grow">Folgeseiten</span></button>
        <h3>Seiten in Reihenfolge</h3>
        <div class="ol-pages" data-ol-pages>
          ${L.pages.map((p) => `<div class="ol-item ol-page${target.t === 'page' && target.id === p.id ? ' on' : ''}${p.off ? ' off' : ''}" data-ol-page="${esc(p.id)}" role="button" tabindex="0">
            ${dragHandleHtml(`Seite ${esc(p.title)} verschieben`)}
            <span class="grow"><b>${esc(p.title)}</b><br /><span class="muted small">${esc(kindLabel(p.kind))}${isContent(p.kind) ? (p.own ? ' · eigene Bausteine' : ' · erzeugt') : ''}</span></span>
            <button type="button" class="icon-btn" data-ol-pageoff="${esc(p.id)}" title="${p.off ? 'Seite wieder ausgeben' : 'Seite vorübergehend nicht ausgeben'}" aria-label="an/aus">${p.off ? '◌' : '👁'}</button>
          </div>`).join('')}
        </div>
        <h3>Inhalte gestalten</h3>
        <button type="button" class="ol-item${isT({ t: 'tile' }) ? ' on' : ''}" data-ol-target="tile"><span class="ol-ic">▤</span><span class="grow">Positions-Kachel<br /><span class="muted small">${L.tile ? 'eigene' : 'bisheriger Kasten'} · Positionen im Detail</span></span></button>
        <button type="button" class="ol-item${isT({ t: 'table' }) ? ' on' : ''}" data-ol-target="table"><span class="ol-ic">▦</span><span class="grow">Positionsübersicht<br /><span class="muted small">${L.table ? 'eigene Tabelle' : 'bisherige Tabelle'}</span></span></button>
        <label class="small">Seite hinzufügen
          <select data-ol-add-page>
            <option value="">+ Seite …</option>
            <option value="text">Textseite (frei)</option>
            ${missing.map((k) => `<option value="${k.kind}">${esc(k.label)}</option>`).join('')}
          </select>
        </label>
      </aside>
      <section class="ol-stage">
        <div class="ol-tools">
          ${(target.t === 'table' ? [] : target.t === 'tile' ? (L.tile ? TILE_BLOCK_KINDS : []) : BLOCK_KINDS).map((b) => `<button type="button" class="btn small" data-ol-addblock="${b.kind}" title="${esc(b.label)} einfügen"><span aria-hidden="true">${b.icon}</span> ${esc(b.label)}</button>`).join('')}
          <span class="spacer"></span>
          <label class="small ol-grid">Raster <select data-ol-grid>
            ${[0, 1, 2, 5, 10].map((g) => `<option value="${g}"${g === grid ? ' selected' : ''}>${g ? `${g} mm` : 'aus'}</option>`).join('')}
          </select></label>
        </div>
        <div class="ol-sheet-wrap"><div class="ol-sheet" data-ol-sheet tabindex="0" aria-label="A4-Seite"></div></div>
        <p class="muted small">${target.t === 'tile' ? 'Die Kachel steht im Angebot einmal je Maschine untereinander. Optionen und lange Texte schieben alles darunter nach unten, die Kachel wächst mit.'
          : target.t === 'table' ? 'Vorschau mit Beispielzeilen. Spalten rechts auswählen, ziehen zum Sortieren, Breite 0 = Rest.'
          : target.t === 'frame'
          ? `Diese Bausteine liegen auf jeder ${target.which === 'first' ? 'Seite mit „Erstseite“' : 'Folgeseite'} (Kopf- und Fußzeile). {Seite} und {Seiten} zählen die Blätter.`
          : pg && isContent(pg.kind) && pg.own ? 'Selbst gestaltete Seite: ein Blatt, nur deine Bausteine. Summen als Variablen, z. B. {Summe netto}.'
          : pg && isContent(pg.kind) ? 'Die graue Fläche füllt der Konfigurator (läuft über so viele Blätter wie nötig). Eigene Bausteine stehen nur auf dem ersten Blatt.'
            : 'Klicken = auswählen · ziehen = verschieben · Eck unten rechts = Größe · Pfeiltasten = 1 mm (Umschalt 5 mm) · Entf = löschen · Strg+D = doppeln'}</p>
      </section>
      <aside class="ol-props" data-ol-props></aside>
    </div>`;
    makeSortable(body.querySelector<HTMLElement>('[data-ol-pages]')!, {
      item: '.ol-page',
      onChange: (rows) => change(() => { const ids = rows.map((r) => r.dataset.olPage); L.pages.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); }),
    });
    drawSheet();
    drawProps();
  }

  let pxmm = 2.5;
  function drawSheet() {
    const sheet = body.querySelector<HTMLElement>('[data-ol-sheet]');
    if (!sheet) return;
    const wrap = sheet.parentElement!;
    if (target.t === 'tile' || target.t === 'table') { drawInner(sheet, wrap); return; }
    sheet.classList.remove('ol-tile-sheet');
    // ganze Seite sichtbar: nach Breite und Höhe des Fensters einpassen
    const room = window.innerHeight - wrap.getBoundingClientRect().top - 50;
    pxmm = Math.max(1.6, Math.min(4, (wrap.clientWidth - 4) / A4.w || 2.5, room > 300 ? room / A4.h : 4));
    sheet.style.width = `${A4.w * pxmm}px`;
    sheet.style.height = `${A4.h * pxmm}px`;
    sheet.style.setProperty('--pxmm', String(pxmm));
    const paper = curPaper();
    const pg = curPage();
    const frame = target.t === 'page' ? (paper === 'first' ? L.first : paper === 'follow' ? L.follow : []) : [];
    const m = L.margins;
    let html = '<img class="ol-letter" data-ol-letter alt="" hidden />';
    if (pg && isContent(pg.kind) && !pg.own) {
      const top = Math.max(pg.top ?? m.top, 0);
      html += `<div class="ol-content" style="${box({ x: m.left, y: top, w: A4.w - m.left - m.right, h: A4.h - m.bottom - top })}"><span>${esc(kindLabel(pg.kind))}<br /><small>wird vom Konfigurator erzeugt</small></span></div>`;
    } else {
      html += `<div class="ol-margins" style="${box({ x: m.left, y: m.top, w: A4.w - m.left - m.right, h: A4.h - m.top - m.bottom })}"></div>`;
    }
    html += frame.map((b) => blockHtml(b, true)).join('');
    html += curBlocks().map((b) => blockHtml(b, false)).join('');
    sheet.innerHTML = html;
    void showLetter(sheet.querySelector<HTMLImageElement>('[data-ol-letter]')!, paper);
  }
  /** 0.406: Kachel (Bausteine) bzw. Tabellen-Vorschau statt A4-Blatt */
  function drawInner(sheet: HTMLElement, wrap: HTMLElement) {
    const w = innerW();
    pxmm = Math.max(1.6, Math.min(5, (wrap.clientWidth - 4) / w || 3));
    sheet.classList.add('ol-tile-sheet');
    sheet.style.width = `${w * pxmm}px`;
    if (target.t === 'tile') {
      if (!L.tile) {
        sheet.style.height = 'auto';
        sheet.innerHTML = `<div class="ol-empty"><p>Noch keine eigene Kachel – im Angebot steht der bisherige Kasten je Maschine.</p>
          <button type="button" class="btn accent" data-ol="tile-new">Eigene Kachel anlegen</button></div>`;
        return;
      }
      sheet.style.height = `${L.tile.h * pxmm}px`;
      sheet.innerHTML = L.tile.blocks.map((b) => blockHtml(b, false)).join('');
      void fillImages();
      return;
    }
    // Tabelle
    sheet.style.height = 'auto';
    const t = L.table ?? defaultTable();
    const sample = [
      { pic: '▣', pos: '010', label: 'ZD1', name: 'Zerspaner', kennung: '00012-ZD-Zerspaner-WWR', info: 'Kurzer Infotext der Maschine …', options: 'Motoren: 2 × 200 kW\nAbsaugung', machine: '120.000,00 €', optprice: '8.500,00 €', total: '128.500,00 €' },
      { pic: '▣', pos: '020', label: 'PS1', name: 'Profilspaner', kennung: '00031-PS-Profilspaner-WWL', info: 'Kurzer Infotext …', options: '', machine: '95.000,00 €', optprice: '0,00 €', total: '95.000,00 €' },
      { pic: '▣', pos: '030', label: 'Ar1', name: 'Rollengang', kennung: '00101-Ar-Rollengang', info: '', options: 'Antrieb links', machine: '12.400,00 €', optprice: '600,00 €', total: '13.000,00 €' },
    ] as Record<string, string>[];
    const fs = (t.size * ptpx()).toFixed(1);
    const al = (c: { key: string; align?: string }) => c.align ?? (['machine', 'optprice', 'total'].includes(c.key) ? 'right' : 'left');
    const fixed = t.cols.reduce((s2, c) => s2 + c.w, 0);
    const rest = Math.max(1, t.cols.filter((c) => !c.w).length);
    const cw = (c: { w: number }) => (c.w ? c.w : Math.max(8, (w - fixed) / rest)) * pxmm;
    sheet.innerHTML = `<table class="ol-tbl" style="font-size:${fs}px">
      <colgroup>${t.cols.map((c) => `<col style="width:${cw(c)}px" />`).join('')}</colgroup>
      <thead><tr>${t.cols.map((c) => `<th style="background:${t.headFill};color:${t.headColor};text-align:${al(c)}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${sample.map((r, i) => `<tr${t.zebra && i % 2 ? ' class="z"' : ''}>${t.cols.map((c) => `<td style="text-align:${al(c)}">${c.key === 'pic' ? `<span class="ol-tpic" style="height:${t.picH * pxmm}px"></span>` : esc(r[c.key] ?? (c.key.startsWith('field:') ? '55 kW' : '')).replace(/\n/g, '<br />')}</td>`).join('')}</tr>`).join('')}
      ${t.sum ? `<tr class="sum"><td colspan="${Math.max(1, t.cols.length - 1)}">Summe netto (3 Positionen)</td>${t.cols.length > 1 ? '<td style="text-align:right">236.500,00 €</td>' : ''}</tr>` : ''}</tbody></table>
      ${L.table ? '' : '<p class="muted small ol-tbl-note">So sieht die bisherige Tabelle aus. Rechts „Eigene Tabelle anlegen“, um sie anzupassen.</p>'}`;
  }
  const box = (b: { x: number; y: number; w: number; h: number }) => `left:${b.x * pxmm}px;top:${b.y * pxmm}px;width:${b.w * pxmm}px;height:${b.h * pxmm}px`;
  const ptpx = () => pxmm * 25.4 / 72;
  function blockHtml(b: LayoutBlock, ghost: boolean): string {
    const st = [box(b)];
    let inner = '';
    if (b.kind === 'text') {
      st.push(`font-size:${(b.size ?? 9.5) * ptpx()}px`, `text-align:${b.align ?? 'left'}`, `color:${b.color ?? '#1f2328'}`);
      if (b.bold) st.push('font-weight:700');
      if (b.italic) st.push('font-style:italic');
      if (b.fill) st.push(`background:${b.fill}`);
      inner = esc((blockLang !== 'de' && b.tr?.[blockLang]?.trim()) || (b.text ?? '')).replace(/\{([^{}]+)\}/g, '<span class="ol-var">{$1}</span>').replace(/\n/g, '<br />') || '<span class="muted">Text</span>';
    } else if (b.kind === 'rect') {
      st.push(`background:${b.fill ?? 'transparent'}`, b.color ? `outline:${(b.lw ?? 0.75) * ptpx()}px solid ${b.color};outline-offset:-${(b.lw ?? 0.75) * ptpx()}px` : '');
    } else if (b.kind === 'line') {
      const hor = b.w >= b.h;
      inner = `<i class="ol-line" style="${hor ? `top:50%;left:0;right:0;border-top:${Math.max(1, (b.lw ?? 0.75) * ptpx())}px solid ${b.color ?? '#1f2328'}` : `left:50%;top:0;bottom:0;border-left:${Math.max(1, (b.lw ?? 0.75) * ptpx())}px solid ${b.color ?? '#1f2328'}`}"></i>`;
    } else if (b.kind === 'options') {
      st.push(`font-size:${(b.size ?? 9) * ptpx()}px`, `color:${b.color ?? '#1f2328'}`);
      const row = (t: string, pr: string) => `<div class="ol-optrow"><span>${t}</span>${b.prices ? `<span>${pr}</span>` : ''}</div>`;
      inner = `<div class="ol-opts">${row('<b style="color:#2563eb">Me1</b> Motoren: 2 × 200 kW', '8.000,00 €')}${row('Absaugung', '500,00 €')}<div class="ol-optnote">☰ Optionen (so viele wie gewählt)</div></div>`;
    } else {
      const label = blockLabel(b.kind);
      inner = `<span class="ol-ph" data-ol-img="${b.kind === 'logo' ? 'logo' : b.kind === 'image' ? esc(b.file ?? '') : ''}" style="justify-content:${b.align === 'right' ? 'flex-end' : b.align === 'center' || (b.kind !== 'logo') ? 'center' : 'flex-start'}">${label.icon} ${esc(label.label)}</span>`;
    }
    return `<div class="ol-block k-${b.kind}${ghost ? ' ghost' : ''}${!ghost && b.id === selected ? ' sel' : ''}" ${ghost ? '' : `data-ol-block="${esc(b.id)}"`} style="${st.filter(Boolean).join(';')}">${inner}${ghost ? '' : '<i class="ol-rs" data-ol-rs title="Größe ändern"></i>'}</div>`;
  }
  async function showLetter(img: HTMLImageElement, paper: PaperKind) {
    // Logo- und Bild-Bausteine mit echtem Bild zeigen
    void fillImages();
    if (paper === 'none') return;
    const own = paper === 'first' ? L.letterFirst : L.letterFollow;
    const ref = own ?? (paper === 'follow' ? L.letterFirst : undefined);
    if (!ref) return;
    let url = await pdfPageImage(ref.path, () => offerFile(ref.path), paper === 'follow' && !own ? 1 : 0);
    if (!url && paper === 'follow' && !own) url = await pdfPageImage(ref.path, () => offerFile(ref.path), 0);
    if (url && img.isConnected) { img.src = url; img.hidden = false; }
  }
  const imgUrls = new Map<string, Promise<string | null>>();
  const fileUrlOf = (path: string) => {
    if (!imgUrls.has(path)) imgUrls.set(path, offerFile(path).then((b) => URL.createObjectURL(b)).catch(() => null));
    return imgUrls.get(path)!;
  };
  async function fillImages() {
    for (const el of body.querySelectorAll<HTMLElement>('[data-ol-img]')) {
      const key = el.dataset.olImg;
      const path = key === 'logo' ? L.logo?.path : key;
      if (!path) continue;
      const url = await fileUrlOf(path);
      if (url && el.isConnected) { el.innerHTML = `<img src="${url}" alt="" />`; el.classList.add('has'); }
    }
  }

  function drawProps() {
    const host = body.querySelector<HTMLElement>('[data-ol-props]');
    if (!host) return;
    const b = findBlock(selected);
    const pg = curPage();
    if (target.t === 'table') { host.innerHTML = tableProps(); bindTableSort(host); return; }
    if (!b && target.t === 'tile') {
      host.innerHTML = L.tile ? `<h3>Positions-Kachel</h3>
        <div class="ol-xywh"><label class="ol-n">Höhe (mm)<input type="number" min="5" max="280" step="1" data-ol-tile="h" value="${Math.round(L.tile.h)}" /></label>
          <label class="ol-n">Abstand (mm)<input type="number" min="0" max="50" step="1" data-ol-tile="gap" value="${L.tile.gap}" /></label></div>
        <label class="ol-check small"><input type="checkbox" data-ol-tileflag="noTitle"${L.tile.noTitle ? '' : ' checked'} /> Überschrift „Positionen im Detail“</label>
        <label class="ol-check small"><input type="checkbox" data-ol-tileflag="noSum"${L.tile.noSum ? '' : ' checked'} /> Summenzeile am Ende</label>
        <p class="muted small">Breite = Seite ohne Ränder (${Math.round(innerW())} mm). Baustein oben einfügen oder anklicken.</p>
        <p class="muted small">Variablen je Maschine: ${TILE_VARS.map((v) => `{${esc(v.name)}}`).join(', ')} und alle Infofelder.</p>
        <div class="row wrap"><button type="button" class="btn" data-ol="tile-reset">Kachel zurücksetzen</button>
          <button type="button" class="btn danger" data-ol="tile-del" title="Wieder den bisherigen Kasten verwenden">Eigene Kachel entfernen</button></div>`
        : '<h3>Positions-Kachel</h3><p class="muted small">Mit einer eigenen Kachel bestimmst du, wo Bild, Texte, Optionen und Preise je Maschine stehen.</p>';
      return;
    }
    if (!b) {
      if (target.t === 'frame') {
        host.innerHTML = `<h3>Kopf &amp; Fuß – ${target.which === 'first' ? 'Erstseite' : 'Folgeseiten'}</h3>
          <p class="muted small">Gilt für jede Seite, die im Seiten-Feld „${target.which === 'first' ? 'Erstseite' : 'Folgeseite'}“ eingestellt hat${target.which === 'follow' ? ', und für jedes weitere Blatt einer Inhaltsseite' : ''}.
          Das Briefpapier dazu stellst du unter „Briefpapier, Logo &amp; Ränder“ ein.</p>
          <p class="muted small">Baustein oben einfügen oder auf dem Blatt anklicken.</p>`;
        return;
      }
      if (!pg) { host.innerHTML = ''; return; }
      host.innerHTML = `<h3>Seite</h3>
        <label>Name <input type="text" data-ol-p="title" value="${esc(pg.title)}" maxlength="60" /></label>
        <label>Kopf/Fuß &amp; Briefpapier
          <select data-ol-p="paper">
            <option value="first"${pg.paper === 'first' ? ' selected' : ''}>Erstseite</option>
            <option value="follow"${pg.paper === 'follow' ? ' selected' : ''}>Folgeseite</option>
            <option value="none"${pg.paper === 'none' ? ' selected' : ''}>ohne (leeres Blatt)</option>
          </select></label>
        ${isContent(pg.kind) ? `<label class="ol-check small"><input type="checkbox" data-ol-p="own"${pg.own ? ' checked' : ''} /> Selbst gestalten: erzeugten Inhalt weglassen, nur eigene Bausteine</label>
          <p class="muted small">${pg.own ? 'Setze Texte mit Variablen wie {Summe netto}, {Summe Maschinen}, {Summe Optionen}, {Summe &lt;Bereich&gt;} oder {&lt;Liste&gt; gesamt}, Bilder, Linien und Flächen frei aufs Blatt.' : 'Haken setzen, um die Seite komplett selbst zu gestalten.'}</p>` : ''}
        ${isContent(pg.kind) && !pg.own ? `<label>Inhalt beginnt auf dem ersten Blatt bei (mm von oben)
          <input type="number" data-ol-p="top" min="0" max="270" step="1" value="${Math.round(pg.top ?? L.margins.top)}" /></label>` : ''}
        <p class="muted small">${esc(PAGE_KINDS.find((k) => k.kind === pg.kind)?.hint ?? '')}</p>
        ${pg.kind === 'cover' || isContent(pg.kind) ? '<p class="muted small">Ob die Seite ins Angebot kommt, entscheiden weiter die Haken im Angebotsfenster der Anlage.</p>' : '<p class="muted small">Textseiten kommen immer ins Angebot (außer ◌ aus).</p>'}
        <div class="row wrap"><button type="button" class="btn" data-ol="dup-page">Seite doppeln</button>
          <button type="button" class="btn danger" data-ol="del-page">Seite entfernen</button></div>`;
      return;
    }
    const n = (k: keyof LayoutBlock, label: string, step = 1, min = -50) =>
      `<label class="ol-n">${label}<input type="number" data-ol-b="${k}" step="${step}" min="${min}" value="${Math.round(((b[k] as number | undefined) ?? 0) * 10) / 10}" /></label>`;
    const col = (k: 'color' | 'fill', label: string, none = false) =>
      `<label class="ol-n">${label}<span class="row"><input type="color" data-ol-b="${k}" value="${esc(b[k] ?? (k === 'fill' ? '#ffffff' : '#1f2328'))}" />
        ${none ? `<label class="small"><input type="checkbox" data-ol-none="${k}"${b[k] ? '' : ' checked'} /> keine</label>` : ''}</span></label>`;
    const align = () => `<div class="ol-seg" role="group" aria-label="Ausrichtung">${(['left', 'center', 'right'] as const).map((a) =>
      `<button type="button" class="btn small${(b.align ?? (b.kind === 'text' || b.kind === 'logo' ? 'left' : 'center')) === a ? ' accent' : ''}" data-ol-align="${a}">${a === 'left' ? '⇤ links' : a === 'center' ? '↔ Mitte' : 'rechts ⇥'}</button>`).join('')}</div>`;
    const unknown = b.kind === 'text' ? unknownLayoutVars(b.text ?? '', varMap()) : [];
    host.innerHTML = `<h3>${esc(blockLabel(b.kind).label)}</h3>
      <div class="ol-xywh">${n('x', 'X')}${n('y', 'Y')}${n('w', 'Breite', 1, 0.2)}${n('h', 'Höhe', 1, 0.2)}</div>
      <p class="muted small">mm von links oben</p>
      ${b.kind === 'text' ? `
        <div class="ol-seg ol-langseg" role="group" aria-label="Sprache">${(['de', ...LANGS.map((l) => l.code)] as Lang[]).map((l) =>
          `<button type="button" class="btn small${blockLang === l ? ' accent' : ''}${l !== 'de' && b.tr?.[l]?.trim() ? ' has' : ''}" data-ol-blang="${l}" title="${l === 'de' ? 'Deutsch' : esc(LANGS.find((x) => x.code === l)!.name)}">${l.toUpperCase()}</button>`).join('')}</div>
        ${b.trOld !== undefined ? `<p class="small lt-old">⚠ Deutsch geändert – Übersetzungen prüfen (vorher: „${esc(b.trOld)}“) <button type="button" class="btn small" data-ol="tr-ok" title="Übersetzungen passen zum neuen Text">✓ passt</button></p>` : ''}
        ${blockLang === 'de' ? `<label>Text <textarea data-ol-b="text" rows="5">${esc(b.text ?? '')}</textarea></label>`
          : `<label>Text ${esc(LANGS.find((x) => x.code === blockLang)!.name)} <textarea data-ol-btr rows="5" placeholder="leer = deutscher Text bzw. Übersetzung aus dem Reiter „Sprachen“">${esc(b.tr?.[blockLang as 'en'] ?? '')}</textarea></label>
          <p class="muted small">Deutsch: ${esc(b.text ?? '').replace(/\n/g, '<br />')}</p>`}
        ${unknown.length ? `<p class="small err">Unbekannt: ${unknown.map((u) => `{${esc(u)}}`).join(', ')} – bleibt so im Angebot stehen.</p>` : ''}
        <label>Variable einfügen <select data-ol-var><option value="">{ … }</option>
          ${target.t === 'tile' ? `<optgroup label="Je Maschine">${TILE_VARS.map((v) => `<option value="${esc(v.name)}">${esc(v.name)} – ${esc(v.hint)}</option>`).join('')}</optgroup>
          <optgroup label="Infofelder">${c.fields.map((f) => `<option value="${esc(f.label)}">${esc(f.label)}</option>`).join('')}</optgroup>` : ''}
          <optgroup label="Summen technischer Listen">${c.fields.filter((f) => f.type === 'number').map((f) => `<option value="${esc(f.label)} gesamt">${esc(f.label)} gesamt</option>`).join('')}</optgroup>
          <optgroup label="Fest">${SYSTEM_VARS.map((v) => `<option value="${esc(v.name)}">${esc(v.name)} – ${esc(v.hint)}</option>`).join('')}</optgroup>
          <optgroup label="Verkaufs-Infos">${lineViews.map((f) => `<option value="${esc(f.label)}">${esc(f.label)}</option>`).join('')}</optgroup>
          <optgroup label="Globale Variablen">${globals.map((g) => `<option value="${esc(g.name)}">${esc(g.name)}</option>`).join('') || '<option disabled>keine – Reiter „Globale Variablen“</option>'}</optgroup>
        </select></label>
        <div class="ol-xywh">${n('size', 'Schrift pt', 0.5, 4)}
          <label class="ol-n">Stil<span class="row"><button type="button" class="btn small${b.bold ? ' accent' : ''}" data-ol-toggle="bold"><b>F</b></button>
          <button type="button" class="btn small${b.italic ? ' accent' : ''}" data-ol-toggle="italic"><i>K</i></button></span></label></div>
        ${align()}
        <div class="ol-xywh">${col('color', 'Schriftfarbe')}${col('fill', 'Hintergrund', true)}</div>` : ''}
      ${b.kind === 'rect' ? `<div class="ol-xywh">${col('fill', 'Füllung', true)}${col('color', 'Rand', true)}</div>${n('lw', 'Randstärke pt', 0.25, 0.1)}` : ''}
      ${b.kind === 'line' ? `<div class="ol-xywh">${col('color', 'Farbe')}${n('lw', 'Stärke pt', 0.25, 0.1)}</div><p class="muted small">Breiter als hoch = waagerecht, sonst senkrecht.</p>` : ''}
      ${b.kind === 'logo' ? `${align()}<p class="muted small">${L.logo ? `Logo: ${esc(L.logo.fileName)}` : 'Noch kein Logo – unter „Briefpapier, Logo &amp; Ränder“ hochladen.'} Wird eingepasst, Seitenverhältnis bleibt.</p>` : ''}
      ${b.kind === 'image' ? `${align()}<label class="btn file-btn">${b.file ? 'Anderes Bild …' : 'Bild hochladen …'}<input type="file" accept="image/png,image/jpeg,image/webp" data-ol-imgfile hidden /></label>
        <p class="muted small">PNG oder JPG, wird auf höchstens 1600 px verkleinert.</p>` : ''}
      ${b.kind === 'pic' ? `${align()}<p class="muted small">Bild der Maschine (Angebotsbild aus dem Katalog, sonst das 3D-Bild) – nur wenn im Angebotsfenster „Vorschaubilder“ an ist. Wird eingepasst.</p>` : ''}
      ${b.kind === 'options' ? `<div class="ol-xywh">${n('size', 'Schrift pt', 0.5, 4)}${col('color', 'Schriftfarbe')}</div>
        <label class="ol-check small"><input type="checkbox" data-ol-prices${b.prices ? ' checked' : ''} /> Preis je Option zeigen</label>
        <p class="muted small">Je gewählter Option eine Zeile (Kurzzeichen, Art: Bezeichnung). Bei vielen Optionen wird die Liste länger und schiebt alles darunter nach unten.</p>` : ''}
      ${b.kind === 'drawing' || b.kind === 'overview' ? `${align()}<p class="muted small">${b.kind === 'drawing' ? 'Die Anlage als Zeichnung (wie bisher auf dem Deckblatt).' : 'Bild der Anlage aus dem 3D mit Positionsnummern.'} Wird beim Erstellen des Angebots eingesetzt.</p>` : ''}
      <div class="row wrap ol-actions">
        <button type="button" class="btn small" data-ol="front" title="nach vorne">⤒ vorne</button>
        <button type="button" class="btn small" data-ol="back" title="nach hinten">⤓ hinten</button>
        <button type="button" class="btn small" data-ol="dup" title="Strg+D">⧉ doppeln</button>
        <button type="button" class="btn small danger" data-ol="del" title="Entf">🗑 löschen</button>
      </div>`;
  }

  // ---------- Reiter Briefpapier ----------
  function drawPaper() {
    const card = (k: 'letterFirst' | 'letterFollow', title: string, hint: string) => {
      const f = L[k];
      return `<div class="card ol-paper">
        <h3>${title}</h3>
        <div class="ol-thumb" data-ol-thumb="${k}">${f ? '<span class="muted small">Vorschau wird geladen …</span>' : '<span class="muted small">kein Briefpapier</span>'}</div>
        <p class="muted small">${hint}</p>
        ${f ? `<p class="small">📄 ${esc(f.fileName)} <span class="muted">· ${Math.max(1, Math.round(f.sizeBytes / 1e3))} kB</span></p>` : ''}
        <div class="row wrap"><label class="btn ${f ? '' : 'accent '}file-btn">${f ? 'Ersetzen …' : 'PDF hochladen …'}<input type="file" accept="application/pdf,.pdf" data-ol-letterfile="${k}" hidden /></label>
          ${f ? `<button type="button" class="btn ghost" data-ol-letterdel="${k}">Entfernen</button>` : ''}</div>
      </div>`;
    };
    const m = L.margins;
    body.innerHTML = `<div class="ol-paper-grid">
      ${card('letterFirst', 'Briefpapier Erstseite', 'PDF in A4 (210 × 297 mm), z. B. aus Word gespeichert. Hat das PDF 2 Seiten, gilt Seite 2 als Folgeseite.')}
      ${card('letterFollow', 'Briefpapier Folgeseiten (optional)', 'Fehlt es, nimmt das Angebot Seite 2 vom Erstseiten-PDF oder sonst die Erstseite.')}
      <div class="card ol-paper">
        <h3>Logo</h3>
        <div class="ol-thumb logo" data-ol-thumb="logo">${L.logo ? '' : '<span class="muted small">kein Logo</span>'}</div>
        <p class="muted small">PNG (gern mit durchsichtigem Hintergrund) oder JPG. Steht überall, wo ein Logo-Baustein liegt.</p>
        <div class="row wrap"><label class="btn ${L.logo ? '' : 'accent '}file-btn">${L.logo ? 'Ersetzen …' : 'Logo hochladen …'}<input type="file" accept="image/png,image/jpeg,image/webp" data-ol-logofile hidden /></label>
          ${L.logo ? '<button type="button" class="btn ghost" data-ol-logodel>Entfernen</button>' : ''}</div>
      </div>
      <div class="card ol-paper">
        <h3>Ränder für erzeugte Inhalte</h3>
        <p class="muted small">Innerhalb dieser Ränder laufen Zusammenfassung, Positionen usw. – so bleiben Kopf, Fuß und Briefpapier frei.</p>
        <div class="ol-xywh">
          ${(['top', 'bottom', 'left', 'right'] as const).map((k) => `<label class="ol-n">${{ top: 'oben', bottom: 'unten', left: 'links', right: 'rechts' }[k]} (mm)<input type="number" min="0" max="120" step="1" data-ol-margin="${k}" value="${Math.round(m[k] * 10) / 10}" /></label>`).join('')}
        </div>
        <h3>Akzentfarbe</h3>
        <p class="muted small">Überschriften und Kennzeichen in den erzeugten Seiten.</p>
        <input type="color" data-ol-accent value="${esc(L.accent)}" />
      </div>
    </div>`;
    for (const k of ['letterFirst', 'letterFollow'] as const) {
      const f = L[k];
      if (!f) continue;
      void pdfPageImage(f.path, () => offerFile(f.path), 0, 600).then((url) => {
        const el = body.querySelector(`[data-ol-thumb="${k}"]`);
        if (el) el.innerHTML = url ? `<img src="${url}" alt="Vorschau" />` : '<span class="err small">PDF konnte nicht gelesen werden</span>';
      });
    }
    if (L.logo) void fileUrlOf(L.logo.path).then((url) => { const el = body.querySelector('[data-ol-thumb="logo"]'); if (el && url) el.innerHTML = `<img src="${url}" alt="Logo" />`; });
  }

  // ---------- Reiter Globale Variablen ----------
  function drawVars() {
    body.innerHTML = `<div class="ol-vars">
      <div class="card">
        <div class="toolbar"><p class="muted grow">Eigene Variablen für alle Angebots-Layouts, z. B. <b>Firma</b>, <b>Anschrift</b>, <b>Bankverbindung</b>, <b>Zahlungsbedingungen</b>.
          Im Text schreibst du sie in geschweiften Klammern: <code>{Firma}</code>. Werte dürfen mehrzeilig sein.</p>
          <button type="button" class="btn" data-ol="var-add">+ Variable</button>
          <button type="button" class="btn accent" data-ol="var-save"${varsDirty ? '' : ' disabled'}>Speichern</button></div>
        <div class="ol-var-list">
          ${globals.map((g, i) => `<div class="ol-var-row" data-i="${i}">
            <input type="text" data-ol-vname value="${esc(g.name)}" placeholder="Name, z. B. Firma" maxlength="60" aria-label="Name" />
            <textarea data-ol-vval rows="${Math.min(6, Math.max(1, g.value.split('\n').length))}" placeholder="Wert" aria-label="Wert">${esc(g.value)}</textarea>
            <button type="button" class="icon-btn" data-ol-vdel title="Variable entfernen" aria-label="Variable entfernen">🗑</button>
            <details class="ol-var-tr"><summary class="small muted">${g.trOld !== undefined ? '<span class="lt-old" style="display:inline">⚠ prüfen · </span>' : ''}🌐 Übersetzungen (${LANGS.filter((l) => g.tr?.[l.code]?.trim()).length}/${LANGS.length}) – leer = deutscher Wert</summary>
              ${LANGS.map((l) => `<label class="small">${esc(l.name)}<textarea data-ol-vtr="${l.code}" rows="${Math.min(6, Math.max(1, (g.tr?.[l.code] ?? g.value).split('\n').length))}" placeholder="${esc(g.value)}">${esc(g.tr?.[l.code] ?? '')}</textarea></label>`).join('')}
            </details>
          </div>`).join('') || '<p class="muted">Noch keine globalen Variablen.</p>'}
        </div>
      </div>
      <div class="card">
        <h3>Alle Variablen</h3>
        <p class="muted small">Antippen = kopieren. Verkaufs-Infos füllt jede Anlage selbst (neue Felder im Reiter „Verkaufs-Infos (Layout)“ sind hier sofort dabei).</p>
        <h4>Fest</h4><div class="ol-chips">${SYSTEM_VARS.map((v) => `<button type="button" class="chip" data-ol-copy="${esc(v.name)}" title="${esc(v.hint)}">{${esc(v.name)}}</button>`).join('')}</div>
        <h4>Verkaufs-Infos</h4><div class="ol-chips">${lineViews.map((f) => `<button type="button" class="chip" data-ol-copy="${esc(f.label)}">{${esc(f.label)}}</button>`).join('')}</div>
        <h4>Global</h4><div class="ol-chips">${globals.filter((g) => g.name.trim()).map((g) => `<button type="button" class="chip" data-ol-copy="${esc(g.name)}">{${esc(g.name)}}</button>`).join('') || '<span class="muted small">–</span>'}</div>
      </div>
    </div>`;
  }

  // ---------- Ereignisse ----------
  const onClick = async (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const sb = t.closest<HTMLElement>('[data-ol-sub]');
    if (sb) { sub = sb.dataset.olSub as Sub; selected = null; draw(); return; }
    const fr = t.closest<HTMLElement>('[data-ol-frame]');
    if (fr) { target = { t: 'frame', which: fr.dataset.olFrame as 'first' | 'follow' }; selected = null; drawPages(); return; }
    const off = t.closest<HTMLElement>('[data-ol-pageoff]');
    if (off) { const p = L.pages.find((x) => x.id === off.dataset.olPageoff); if (p) change(() => { if (p.off) delete p.off; else p.off = true; }); return; }
    const pr = t.closest<HTMLElement>('[data-ol-page]');
    if (pr && !t.closest('[data-drag-handle]')) { target = { t: 'page', id: pr.dataset.olPage! }; selected = null; drawPages(); return; }
    const tg2 = t.closest<HTMLElement>('[data-ol-target]');
    if (tg2) { target = { t: tg2.dataset.olTarget as 'tile' | 'table' }; selected = null; drawPages(); return; }
    const tc = t.closest<HTMLElement>('[data-ol-tcol-del]');
    if (tc && L.table) { const k = tc.dataset.olTcolDel; change(() => { L.table!.cols = L.table!.cols.filter((x) => x.key !== k); }); return; }
    const ab = t.closest<HTMLElement>('[data-ol-addblock]');
    if (ab) { addBlock(ab.dataset.olAddblock as BlockKind); return; }
    const al = t.closest<HTMLElement>('[data-ol-align]');
    if (al) { const b = findBlock(selected); if (b) change(() => { b.align = al.dataset.olAlign as LayoutBlock['align']; }); return; }
    const bl = t.closest<HTMLElement>('[data-ol-blang]');
    if (bl) { blockLang = bl.dataset.olBlang as Lang; drawSheet(); drawProps(); return; }
    const tg = t.closest<HTMLElement>('[data-ol-toggle]');
    if (tg) { const b = findBlock(selected); const k = tg.dataset.olToggle as 'bold' | 'italic'; if (b) change(() => { if (b[k]) delete b[k]; else b[k] = true; }); return; }
    const cp = t.closest<HTMLElement>('[data-ol-copy]');
    if (cp) { void navigator.clipboard?.writeText(`{${cp.dataset.olCopy}}`).then(() => toast(`{${cp.dataset.olCopy}} kopiert`)).catch(() => {}); return; }
    const ld = t.closest<HTMLElement>('[data-ol-letterdel]');
    if (ld) { const k = ld.dataset.olLetterdel as 'letterFirst' | 'letterFollow'; const old = L[k]; change(() => { delete L[k]; }); void dropUnusedOfferFile(old?.path, T); return; }
    if (t.closest('[data-ol-logodel]')) { const old = L.logo; change(() => { delete L.logo; }); void dropUnusedOfferFile(old?.path, T); return; }
    if (t.closest('[data-ol-vdel]')) { const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i); globals = globals.filter((_, k) => k !== i); varsDirty = true; drawVars(); return; }
    // Klick auf leere Blattfläche = Auswahl aufheben
    if (t.closest('[data-ol-sheet]') && !t.closest('[data-ol-block]') && !t.closest('[data-ol]')) { if (selected) { selected = null; drawSheet(); drawProps(); } return; }
    const act = t.closest<HTMLElement>('[data-ol]')?.dataset.ol;
    if (!act) return;
    const b = findBlock(selected);
    const list = curBlocks();
    if (act.startsWith('tpl-')) { tplAction(act); return; }
    if (act === 'tile-new' || act === 'tile-reset') {
      if (act === 'tile-reset' && !confirm('Kachel auf den Vorschlag zurücksetzen?')) return;
      change(() => { L.tile = defaultTile(innerW()); selected = null; }); return;
    }
    if (act === 'tile-del') { if (confirm('Eigene Kachel entfernen? Im Angebot steht dann wieder der bisherige Kasten.')) change(() => { delete L.tile; selected = null; }); return; }
    if (act === 'table-new') { change(() => { L.table = defaultTable(); }); return; }
    if (act === 'table-del') { if (confirm('Eigene Tabelle entfernen? Im Angebot steht dann wieder die bisherige Positionsübersicht.')) change(() => { delete L.table; }); return; }
    if (act === 'tr-ok' && b) { change(() => { delete b.trOld; }); return; }
    if (act === 'undo') { const s = undoStack.pop(); if (s) { redoStack.push(JSON.stringify(L)); restore(s); } }
    else if (act === 'redo') { const s = redoStack.pop(); if (s) { undoStack.push(JSON.stringify(L)); restore(s); } }
    else if (act === 'reset') {
      if (!confirm('Diese Vorlage auf den Standard-Aufbau zurücksetzen? Eigene Seiten und Bausteine gehen verloren (Rückgängig ↶ geht danach noch).')) return;
      change(() => { const d = defaultOfferLayout(); Object.assign(L, { ...d, id: L.id, name: L.name, letterFirst: L.letterFirst, letterFollow: L.letterFollow, logo: L.logo }); selected = null; target = { t: 'page', id: d.pages[0].id }; });
    } else if (act === 'probe') void probePdf(t.closest('button'));
    else if (act === 'del' && b) change(() => { list.splice(list.indexOf(b), 1); selected = null; });
    else if (act === 'dup' && b) dupBlock(b);
    else if (act === 'front' && b) change(() => { list.splice(list.indexOf(b), 1); list.push(b); });
    else if (act === 'back' && b) change(() => { list.splice(list.indexOf(b), 1); list.unshift(b); });
    else if (act === 'del-page') {
      const p = curPage();
      if (!p || !confirm(`Seite „${p.title}“ aus dem Layout entfernen?${isContent(p.kind) || p.kind === 'cover' ? ' Sie kommt dann auch mit Haken nicht mehr ins Angebot (über „+ Seite“ wieder hinzufügen).' : ''}`)) return;
      change(() => { L.pages = L.pages.filter((x) => x !== p); selected = null; target = L.pages[0] ? { t: 'page', id: L.pages[0].id } : { t: 'frame', which: 'first' }; });
    } else if (act === 'dup-page') {
      const p = curPage();
      if (!p) return;
      if (p.kind !== 'text') { toast('Nur Textseiten lassen sich doppeln.'); return; }
      change(() => { const q: LayoutPage = { ...JSON.parse(JSON.stringify(p)) as LayoutPage, id: newBlockId('p'), title: `${p.title} (Kopie)` }; q.blocks.forEach((x) => { x.id = newBlockId(); }); L.pages.splice(L.pages.indexOf(p) + 1, 0, q); target = { t: 'page', id: q.id }; });
    } else if (act === 'var-add') {
      globals = [...globals, { name: '', value: '' }]; varsDirty = true; drawVars();
      body.querySelector<HTMLInputElement>('.ol-var-row:last-child [data-ol-vname]')?.focus();
    } else if (act === 'var-save') {
      const clean = cleanGlobalVars(globals);
      if (clean.length < globals.filter((g) => g.name.trim()).length) toast('Doppelte Namen wurden zusammengefasst');
      try { await saveGlobalVars(clean); globals = clean; varsDirty = false; toast('Variablen gespeichert'); drawVars(); } catch (err) { toast(`Nicht gespeichert: ${errorText(err)}`, 'err'); }
    }
  };

  const onInput = (e: Event) => {
    const t = e.target as HTMLInputElement;
    const b = findBlock(selected);
    if (t.dataset.olB && b) {
      const k = t.dataset.olB as keyof LayoutBlock;
      const first = !(t as HTMLElement & { _olEdit?: boolean })._olEdit;
      if (first) { undoStack.push(JSON.stringify(L)); redoStack.length = 0; (t as HTMLElement & { _olEdit?: boolean })._olEdit = true; }
      if (k === 'text') {
        // 0.415: übersetzter Baustein – geänderten deutschen Text zum Prüfen merken
        if (b.tr && b.trOld === undefined) b.trOld = b.text ?? '';
        b.text = t.value;
        if (b.trOld === b.text) delete b.trOld;
      }
      else if (k === 'color' || k === 'fill') { (b as unknown as Record<string, string>)[k] = t.value; const none = body.querySelector<HTMLInputElement>(`[data-ol-none="${k}"]`); if (none) none.checked = false; }
      else { const v = Number(t.value.replace(',', '.')); if (Number.isFinite(v)) (b as unknown as Record<string, number>)[k] = k === 'w' || k === 'h' ? Math.max(0.2, v) : v; }
      queueSave();
      drawSheet();
      return;
    }
    if (t.matches('[data-ol-btr]') && b && blockLang !== 'de') {
      const l = blockLang as 'en';
      const first = !(t as HTMLElement & { _olEdit?: boolean })._olEdit;
      if (first) { undoStack.push(JSON.stringify(L)); redoStack.length = 0; (t as HTMLElement & { _olEdit?: boolean })._olEdit = true; }
      if (t.value.trim()) b.tr = { ...b.tr, [l]: t.value };
      else if (b.tr) { delete b.tr[l]; if (!Object.keys(b.tr).length) delete b.tr; }
      queueSave(); drawSheet();
      return;
    }
    if (t.dataset.olP) {
      const p = curPage();
      if (!p) return;
      if (t.dataset.olP === 'title') { p.title = t.value; queueSave(); const row = body.querySelector(`[data-ol-page="${CSS.escape(p.id)}"] b`); if (row) row.textContent = t.value; }
      return;
    }
    if (t.dataset.olTile && L.tile) {
      const v = Number(t.value);
      if (Number.isFinite(v)) { L.tile[t.dataset.olTile as 'h' | 'gap'] = Math.max(t.dataset.olTile === 'h' ? 5 : 0, v); queueSave(); drawSheet(); }
      return;
    }
    if (t.dataset.olTcol && L.table) {
      const [k, f] = t.dataset.olTcol.split('|');
      const col = L.table.cols.find((x) => x.key === k);
      if (!col) return;
      if (f === 'label') col.label = t.value;
      if (f === 'w') { const v = Number(t.value); if (Number.isFinite(v)) col.w = Math.max(0, v); }
      queueSave(); drawSheet(); return;
    }
    if (t.dataset.olTset && L.table) {
      const k = t.dataset.olTset as 'size' | 'picH' | 'headFill' | 'headColor';
      if (k === 'headFill' || k === 'headColor') L.table[k] = t.value;
      else { const v = Number(t.value); if (Number.isFinite(v)) L.table[k] = v; }
      queueSave(); drawSheet(); return;
    }
    if (t.dataset.olMargin) {
      const v = Number(t.value);
      if (Number.isFinite(v)) { L.margins[t.dataset.olMargin as keyof OfferLayout['margins']] = Math.max(0, v); queueSave(); }
      return;
    }
    if (t.matches('[data-ol-accent]')) { L.accent = t.value; queueSave(); return; }
    if (t.matches('[data-ol-vtr]')) {
      const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i);
      const g = globals[i];
      if (!g) return;
      const l = t.dataset.olVtr as 'en';
      const tr = { ...g.tr };
      if (t.value.trim()) tr[l] = t.value; else delete tr[l];
      globals[i] = { ...g, tr };
      varsDirty = true;
      const btn = body.querySelector<HTMLButtonElement>('[data-ol="var-save"]'); if (btn) btn.disabled = false;
      return;
    }
    if (t.matches('[data-ol-vname], [data-ol-vval]')) {
      const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i);
      if (!globals[i]) return;
      if (t.matches('[data-ol-vname]')) globals[i] = { ...globals[i], name: t.value };
      else {
        // 0.415: übersetzte Variable – geänderten deutschen Wert zum Prüfen merken
        const g = globals[i];
        const trOld = g.tr ? (g.trOld ?? g.value) : undefined;
        globals[i] = { ...g, value: t.value, ...(trOld !== undefined && trOld !== t.value ? { trOld } : {}) };
        if (trOld === t.value) delete globals[i].trOld;
      }
      varsDirty = true;
      const btn = body.querySelector<HTMLButtonElement>('[data-ol="var-save"]'); if (btn) btn.disabled = false;
    }
  };

  const onChange = async (e: Event) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.matches('[data-ol-btr]')) { delete (t as HTMLElement & { _olEdit?: boolean })._olEdit; body.querySelector(`[data-ol-blang="${blockLang}"]`)?.classList.toggle('has', !!t.value.trim()); return; }
    if (t.matches('[data-ol-b]')) { delete (t as HTMLElement & { _olEdit?: boolean })._olEdit; if (t.dataset.olB === 'text') drawProps(); return; }
    if (t.matches('[data-ol-tpl]')) { switchTo(t.value); return; }
    if (t.matches('[data-ol-prices]')) { const b = findBlock(selected); if (b) change(() => { if ((t as HTMLInputElement).checked) b.prices = true; else delete b.prices; }); return; }
    if (t.matches('[data-ol-tflag]') && L.table) { const k = (t as HTMLInputElement).dataset.olTflag as 'zebra' | 'sum'; change(() => { L.table![k] = (t as HTMLInputElement).checked; }); return; }
    if (t.matches('[data-ol-talign]') && L.table) { const col = L.table.cols.find((x) => x.key === (t as HTMLSelectElement).dataset.olTalign); if (col) change(() => { col.align = t.value as LayoutBlock['align']; }); return; }
    if (t.matches('[data-ol-tadd]') && L.table) {
      const k = t.value; t.value = '';
      const def = TABLE_COLS.find((x) => x.key === k);
      const f = c.fields.find((x) => `field:${x.key}` === k);
      if (def || f) change(() => { L.table!.cols.push(def ? { key: def.key, label: def.label, w: def.w, ...(def.align ? { align: def.align } : {}) } : { key: k, label: f!.label, w: 20, align: 'right' }); });
      return;
    }
    if (t.matches('[data-ol-grid]')) { grid = Number(t.value); return; }
    if (t.matches('[data-ol-none]')) {
      const b = findBlock(selected); const k = (t as HTMLInputElement).dataset.olNone as 'color' | 'fill';
      if (b) change(() => { if ((t as HTMLInputElement).checked) delete b[k]; else b[k] = k === 'fill' ? '#eef2f7' : '#1f2328'; });
      return;
    }
    if (t.matches('[data-ol-var]')) {
      const name = t.value; t.value = '';
      const ta = body.querySelector<HTMLTextAreaElement>('textarea[data-ol-b="text"]');
      const b = findBlock(selected);
      if (!name || !ta || !b) return;
      const s = ta.selectionStart ?? ta.value.length, en = ta.selectionEnd ?? s;
      change(() => { b.text = `${ta.value.slice(0, s)}{${name}}${ta.value.slice(en)}`; });
      return;
    }
    if (t.matches('[data-ol-p="paper"]')) { const p = curPage(); if (p) change(() => { p.paper = t.value as PaperKind; }); return; }
    if (t.matches('[data-ol-p="own"]')) { const p = curPage(); if (p) change(() => { if ((t as HTMLInputElement).checked) p.own = true; else delete p.own; }); return; }
    if (t.matches('[data-ol-tileflag]') && L.tile) { const k = (t as HTMLInputElement).dataset.olTileflag as 'noTitle' | 'noSum'; change(() => { if ((t as HTMLInputElement).checked) delete L.tile![k]; else L.tile![k] = true; }); return; }
    if (t.matches('[data-ol-p="top"]')) { const p = curPage(); const v = Number(t.value); if (p && Number.isFinite(v)) change(() => { p.top = Math.max(0, v); }); return; }
    if (t.matches('[data-ol-add-page]')) {
      const kind = t.value as PageKind; t.value = '';
      if (!kind) return;
      change(() => {
        const p: LayoutPage = { id: newBlockId('p'), kind, title: kind === 'text' ? 'Neue Textseite' : kindLabel(kind), paper: L.pages.length ? 'follow' : 'first', blocks: [] };
        if (kind === 'text') p.blocks.push({ id: newBlockId(), kind: 'text', x: L.margins.left, y: L.margins.top + 10, w: A4.w - L.margins.left - L.margins.right, h: 12, text: 'Überschrift', size: 16, bold: true },
          { id: newBlockId(), kind: 'text', x: L.margins.left, y: L.margins.top + 26, w: A4.w - L.margins.left - L.margins.right, h: 80, text: 'Text …', size: 10 });
        if (kind === 'cover') L.pages.unshift(p); else L.pages.push(p);
        target = { t: 'page', id: p.id }; selected = null;
      });
      return;
    }
    if (t.matches('[data-ol-letterfile], [data-ol-logofile], [data-ol-imgfile]')) {
      const input = t as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try { await upload(input, file); } catch (err) { toast(errorText(err), 'err'); }
    }
  };

  async function upload(input: HTMLInputElement, file: File) {
    if (input.dataset.olLetterfile) {
      const k = input.dataset.olLetterfile as 'letterFirst' | 'letterFollow';
      if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) throw new Error(`„${file.name}“ ist kein PDF.`);
      if (file.size > 5 * 1024 * 1024) throw new Error('Das Briefpapier ist größer als 5 MB. Bitte kleiner speichern (z. B. Bilder komprimieren).');
      const pages = await pdfPageCount(file);
      if (!pages) throw new Error(`„${file.name}“ konnte nicht gelesen werden (geschützt oder beschädigt?).`);
      toast('Briefpapier wird hochgeladen …');
      const ref = await uploadOfferFile(file, 'application/pdf', file.name, k === 'letterFirst' ? 'brief1' : 'brief2');
      const old = L[k];
      change(() => { L[k] = ref; });
      void dropUnusedOfferFile(old?.path, T);
      toast(pages > 1 && k === 'letterFirst' && !L.letterFollow ? 'Briefpapier gespeichert – Seite 2 gilt als Folgeseite' : 'Briefpapier gespeichert');
      return;
    }
    const png = await toPng(file);
    if (input.matches('[data-ol-logofile]')) {
      const ref = await uploadOfferFile(png, 'image/png', file.name, 'logo');
      const old = L.logo;
      change(() => { L.logo = ref; });
      void dropUnusedOfferFile(old?.path, T);
      toast('Logo gespeichert');
      return;
    }
    const b = findBlock(selected);
    if (!b) return;
    const ref: FileRef = await uploadOfferFile(png, 'image/png', file.name, 'bild');
    const old = b.file;
    change(() => { b.file = ref.path; });
    void dropUnusedOfferFile(old, T);
  }

  /** 0.405 Vorlagen verwalten */
  function switchTo(id: string) {
    curId = id; selected = null; undoStack.length = 0; redoStack.length = 0;
    const t = findTemplate(T, id)!;
    target = t.pages[0] ? { t: 'page', id: t.pages[0].id } : { t: 'frame', which: 'first' };
    renderOfferLayoutTab(panel, c);
  }
  function tplAction(act: string) {
    const uniq = (n: string) => { let k = n, i = 2; while (T.items.some((x) => x.name === k)) k = `${n} ${i++}`; return k; };
    if (act === 'tpl-new' || act === 'tpl-copy') {
      const name = prompt('Name der neuen Vorlage (z. B. Kurzangebot):', uniq(act === 'tpl-copy' ? `${L.name} (Kopie)` : 'Neue Vorlage'));
      if (!name?.trim()) return;
      const base: OfferLayout = act === 'tpl-copy' ? JSON.parse(JSON.stringify(L)) as OfferLayout
        : { ...defaultOfferLayout(), letterFirst: L.letterFirst, letterFollow: L.letterFollow, logo: L.logo };
      const t: OfferTemplate = { ...base, id: newBlockId('v'), name: name.trim() };
      T.items.push(t);
      queueSave(0);
      switchTo(t.id);
      toast(`Vorlage „${t.name}“ angelegt`);
    } else if (act === 'tpl-rename') {
      const name = prompt('Neuer Name der Vorlage:', L.name);
      if (!name?.trim() || name.trim() === L.name) return;
      L.name = name.trim(); queueSave(0); renderOfferLayoutTab(panel, c);
    } else if (act === 'tpl-def') {
      T.def = L.id; queueSave(0); renderOfferLayoutTab(panel, c);
      toast(`„${L.name}“ ist jetzt im Angebotsfenster vorausgewählt`);
    } else if (act === 'tpl-del') {
      if (T.items.length < 2 || !confirm(`Vorlage „${L.name}“ endgültig löschen?`)) return;
      const files = [...templateFiles(L)];
      T.items = T.items.filter((x) => x !== L);
      if (T.def === L.id) T.def = T.items[0].id;
      queueSave(0);
      for (const f of files) void dropUnusedOfferFile(f, T);
      switchTo(T.def);
    }
  }

  /** 0.406 Einstellungen der Positionsübersicht */
  function tableProps(): string {
    if (!L.table) return `<h3>Positionsübersicht</h3><p class="muted small">Mit einer eigenen Tabelle bestimmst du Spalten, Reihenfolge, Breiten, Überschriften und Farben.</p>
      <button type="button" class="btn accent" data-ol="table-new">Eigene Tabelle anlegen</button>`;
    const t = L.table;
    const all = [...TABLE_COLS.map((x) => ({ key: x.key, label: x.label })), ...c.fields.map((f) => ({ key: `field:${f.key}`, label: `${f.label} (Infofeld)` }))];
    const unused = all.filter((x) => !t.cols.some((y) => y.key === x.key));
    return `<h3>Spalten</h3>
      <div class="ol-tcols" data-ol-tcols>
        ${t.cols.map((col) => `<div class="ol-tcol" data-key="${esc(col.key)}">
          ${dragHandleHtml(`Spalte ${esc(col.label)} verschieben`)}
          <span class="grow"><input type="text" data-ol-tcol="${esc(col.key)}|label" value="${esc(col.label)}" aria-label="Überschrift" title="Überschrift" />
            <span class="ol-tcol-sub"><span class="muted small">${esc(all.find((x) => x.key === col.key)?.label ?? col.key)}</span>
            <input type="number" min="0" max="200" step="1" data-ol-tcol="${esc(col.key)}|w" value="${col.w}" title="Breite in mm (0 = Rest)" aria-label="Breite in mm" />
            <select data-ol-talign="${esc(col.key)}" title="Ausrichtung" aria-label="Ausrichtung">${(['left', 'center', 'right'] as const).map((a) => `<option value="${a}"${(col.align ?? (['machine', 'optprice', 'total'].includes(col.key) ? 'right' : 'left')) === a ? ' selected' : ''}>${a === 'left' ? '⇤ links' : a === 'center' ? '↔ mitte' : '⇥ rechts'}</option>`).join('')}</select></span></span>
          <button type="button" class="icon-btn" data-ol-tcol-del="${esc(col.key)}" title="Spalte entfernen" aria-label="Spalte entfernen">✕</button>
        </div>`).join('')}
      </div>
      <label class="small">Spalte hinzufügen <select data-ol-tadd><option value="">+ Spalte …</option>${unused.map((x) => `<option value="${esc(x.key)}">${esc(x.label)}</option>`).join('')}</select></label>
      <h3>Aussehen</h3>
      <div class="ol-xywh">
        <label class="ol-n">Schrift pt<input type="number" min="5" max="20" step="0.5" data-ol-tset="size" value="${t.size}" /></label>
        <label class="ol-n">Bildhöhe mm<input type="number" min="4" max="60" step="1" data-ol-tset="picH" value="${t.picH}" /></label>
        <label class="ol-n">Kopf Hintergrund<input type="color" data-ol-tset="headFill" value="${esc(t.headFill)}" /></label>
        <label class="ol-n">Kopf Schrift<input type="color" data-ol-tset="headColor" value="${esc(t.headColor)}" /></label>
      </div>
      <label class="ol-check small"><input type="checkbox" data-ol-tflag="zebra"${t.zebra ? ' checked' : ''} /> jede zweite Zeile hinterlegt</label>
      <label class="ol-check small"><input type="checkbox" data-ol-tflag="sum"${t.sum ? ' checked' : ''} /> Summenzeile unten</label>
      <p class="muted small">Bilder erscheinen, wenn im Angebotsfenster „Vorschaubilder“ an ist. Mit Bereichen kommen Zwischensummen dazu.</p>
      <button type="button" class="btn danger" data-ol="table-del">Eigene Tabelle entfernen</button>`;
  }
  function bindTableSort(host: HTMLElement) {
    const list = host.querySelector<HTMLElement>('[data-ol-tcols]');
    if (!list || !L.table) return;
    makeSortable(list, { item: '.ol-tcol', onChange: (rows) => change(() => { const keys = rows.map((r) => r.dataset.key); L.table!.cols.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key)); }) });
  }

  function addBlock(kind: BlockKind) {
    if (target.t === 'tile') {
      const tw = innerW();
      const b: LayoutBlock = { id: newBlockId(), kind, x: 2, y: 2, w: kind === 'pic' ? 40 : kind === 'line' ? tw - 4 : kind === 'options' ? 90 : 60, h: kind === 'pic' ? 40 : kind === 'line' ? 1 : kind === 'options' ? 15 : 8 };
      if (kind === 'text') Object.assign(b, { text: '{Name}', size: 9.5 });
      if (kind === 'options') Object.assign(b, { size: 9, prices: true });
      if (kind === 'pic') b.align = 'center';
      if (kind === 'rect') b.fill = '#eef2f7';
      if (kind === 'line') Object.assign(b, { color: '#1f2328', lw: 0.75 });
      change(() => { L.tile?.blocks.push(b); selected = b.id; });
      return;
    }
    const m = L.margins;
    const w = kind === 'line' ? 80 : kind === 'logo' ? 45 : kind === 'text' ? 80 : 60;
    const h = kind === 'line' ? 2 : kind === 'logo' ? 16 : kind === 'text' ? 12 : 40;
    const b: LayoutBlock = { id: newBlockId(), kind, x: snap(m.left, grid || 1), y: snap(m.top + 10, grid || 1), w, h };
    if (kind === 'text') Object.assign(b, { text: 'Text', size: 10 });
    if (kind === 'rect') b.fill = '#eef2f7';
    if (kind === 'line') Object.assign(b, { color: '#1f2328', lw: 0.75 });
    if (kind === 'drawing' || kind === 'overview') Object.assign(b, { w: A4.w - m.left - m.right, h: 120, align: 'center' });
    change(() => { curBlocks().push(b); selected = b.id; });
    if (kind === 'text') body.querySelector<HTMLTextAreaElement>('textarea[data-ol-b="text"]')?.select();
  }
  function dupBlock(b: LayoutBlock) {
    const c2: LayoutBlock = { ...b, id: newBlockId(), x: b.x + 5, y: b.y + 5 };
    change(() => { curBlocks().push(c2); selected = c2.id; });
  }

  // Ziehen / Größe ändern auf dem Blatt
  const onDown = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-ol-block]');
    if (!el || e.button > 0) return;
    const b = findBlock(el.dataset.olBlock!);
    if (!b) return;
    e.preventDefault();
    const resize = !!(e.target as HTMLElement).closest('[data-ol-rs]');
    if (selected !== b.id) { selected = b.id; body.querySelectorAll('.ol-block.sel').forEach((x) => x.classList.remove('sel')); el.classList.add('sel'); drawProps(); }
    (body.querySelector('[data-ol-sheet]') as HTMLElement | null)?.focus({ preventScroll: true });
    const sx = e.clientX, sy = e.clientY;
    const start = { ...b };
    let moved = false;
    const before = JSON.stringify(L);
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / pxmm, dy = (ev.clientY - sy) / pxmm;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      moved = true;
      const g = ev.altKey ? 0 : grid;
      if (resize) { b.w = Math.max(1, snap(start.x + start.w + dx, g) - start.x); b.h = Math.max(1, snap(start.y + start.h + dy, g) - start.y); }
      else { b.x = snap(start.x + dx, g); b.y = snap(start.y + dy, g); }
      el.style.cssText = el.style.cssText.replace(/left:[^;]+;top:[^;]+;width:[^;]+;height:[^;]+/, box(b));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) return;
      undoStack.push(before); redoStack.length = 0;
      queueSave();
      drawProps();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onKey = (e: KeyboardEvent) => {
    if (sub !== 'pages' || !panel.isConnected) return;
    const inField = (e.target as HTMLElement).closest('input, textarea, select');
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !inField && e.key.toLowerCase() === 'z') { e.preventDefault(); panel.querySelector<HTMLElement>(`[data-ol="${e.shiftKey ? 'redo' : 'undo'}"]`)?.click(); return; }
    if (mod && !inField && e.key.toLowerCase() === 'y') { e.preventDefault(); panel.querySelector<HTMLElement>('[data-ol="redo"]')?.click(); return; }
    if (inField || (e.target as HTMLElement).closest('dialog')) return;
    const b = findBlock(selected);
    if (!b) return;
    const step = e.shiftKey ? 5 : 1;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (d[e.key]) { e.preventDefault(); change(() => { b.x += d[e.key][0]; b.y += d[e.key][1]; }); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); const l = curBlocks(); change(() => { l.splice(l.indexOf(b), 1); selected = null; }); return; }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); dupBlock(b); return; }
    if (e.key === 'Escape') { selected = null; drawSheet(); drawProps(); }
  };
  const onResize = () => { if (sub === 'pages') drawSheet(); };

  async function probePdf(btn: HTMLButtonElement | null) {
    if (btn) btn.disabled = true;
    toast('Probe-PDF wird erstellt …');
    try {
      const [{ downloadOfferPdf }, { imgOf }] = await Promise.all([import('@/features/konfigurator/offer-pdf'), import('@/features/konfigurator/offer-layout-assets')]);
      const sample = (s: string) => `‹${s}›`;
      const vars = buildVars({
        system: {
          Datum: new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }), Anlage: sample('Anlage'),
          'Summe netto': '123.456,00 €', 'Summe Maschinen': '110.000,00 €', 'Summe Optionen': '13.456,00 €', Bereiche: '2', Positionen: '12', Version: __APP_VERSION__,
        },
        line: lineViews.map((f) => ({ key: f.key, label: f.label, short: f.short, value: sample(f.label) })),
        globals,
      });
      const blob = async (p?: string) => (p ? offerFile(p).catch(() => null) : null);
      const bytes = async (p?: string) => { const b = await blob(p); return b ? new Uint8Array(await b.arrayBuffer()) : null; };
      const files = new Map<string, NonNullable<Awaited<ReturnType<typeof imgOf>>>>();
      for (const p of [...L.pages.flatMap((x) => x.blocks), ...L.first, ...L.follow, ...(L.tile?.blocks ?? [])]) {
        if (p.kind === 'image' && p.file && !files.has(p.file)) { const b = await blob(p.file); const i = b ? await imgOf(b) : null; if (i) files.set(p.file, i); }
      }
      const logoBlob = await blob(L.logo?.path);
      const ph = await imgOf(placeholderImage());
      await downloadOfferPdf({
        plantName: sample('Anlage'), head: { title: sample('Kunde'), layout: sample('Layoutnummer'), rows: lineViews.slice(0, 6).map((f) => ({ label: f.label, value: sample(f.label) })) },
        offer: { positions: [], total: 123456, missing: 0 } as never,
        parts: { cover: true, summary: true, table: true, picture: true, details: true, capa: false },
        drawing: null, overview: ph?.data ?? null, images: new Map(), lists: [],
        design: { layout: L, vars, logo: logoBlob ? await imgOf(logoBlob) : null, files, drawing: ph, overview: ph, letter: { first: await bytes(L.letterFirst?.path), follow: await bytes(L.letterFollow?.path) }, fields: c.fields },
      }, 'Probe-Angebot.pdf');
    } catch (err) {
      toast(`Probe-PDF fehlgeschlagen: ${errorText(err)}`, 'err');
    } finally { if (btn) btn.disabled = false; }
  }

  panel.addEventListener('click', onClick);
  panel.addEventListener('input', onInput);
  panel.addEventListener('change', onChange);
  panel.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  // 0.405: beim Neuzeichnen derselben Fläche (Vorlagenwechsel) die alten Handler wieder abmelden
  detach = () => {
    window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize);
    panel.removeEventListener('click', onClick); panel.removeEventListener('input', onInput);
    panel.removeEventListener('change', onChange); panel.removeEventListener('pointerdown', onDown);
  };
  draw();
}

/** Bild als PNG (durchsichtig bleibt durchsichtig), höchstens 1600 px */
async function toPng(file: File, max = 1600): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) throw new Error(`„${file.name}“ ist kein PNG-, JPG- oder WebP-Bild.`);
  if (file.size > 15 * 1024 * 1024) throw new Error(`„${file.name}“ ist größer als 15 MB.`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`„${file.name}“ konnte nicht gelesen werden.`)); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
    if (!b) throw new Error('Bild konnte nicht umgewandelt werden.');
    return b;
  } finally { URL.revokeObjectURL(url); }
}

/** Platzhalterbild für Zeichnung/Gesamtansicht im Probe-PDF */
function placeholderImage(): string {
  const c = document.createElement('canvas');
  c.width = 800; c.height = 500;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f1f5f9'; g.fillRect(0, 0, 800, 500);
  g.strokeStyle = '#94a3b8'; g.lineWidth = 4; g.strokeRect(2, 2, 796, 496);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(800, 500); g.moveTo(800, 0); g.lineTo(0, 500); g.stroke();
  g.fillStyle = '#475569'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center';
  g.fillText('Anlage (Platzhalter)', 400, 260);
  return c.toDataURL('image/png');
}
