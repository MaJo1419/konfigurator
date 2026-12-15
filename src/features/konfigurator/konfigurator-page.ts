import { copyProject, createFromTemplate, createProject, deleteProject, watchProjects } from '@/data/projects-repo';
import { watchLineFields, watchLineLayout } from '@/data/catalog-repo';
import { drawingIds } from '@/data/drawings-repo';
import { isLockActive, watchLocks, type Lock } from '@/data/locks-repo';
import { isReader } from '@/data/auth';
import { clientId } from './soft-lock';
import { navigate, routeParam } from '@/core/router';
import type { LineFieldDef, LineInfo, Project } from '@/domain/catalog';
import { bumpVersion, versionField } from '@/domain/line-vars';
import { openDialog } from '@/ui/dialog';
import { layoutFields, type LineLayout } from '@/domain/line-layout';
import { lineKinds, openLineDialog, type LineForm } from './line-info';
import { openPlantSuggest } from './plant-suggest';
import { esc, onAction, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { closeSheetFilter, compareCells, EMPTY, filterValues, openSheetFilter } from '@/ui/sheet-filter';

/** Spalte der Anlagentabelle (0.084) */
interface Col {
  id: string;
  label: string;
  unit?: string;
  num?: boolean;
  get: (p: Project) => string | number | undefined;
}

const SORT_KEY = 'konfigurator.anlagen-sortierung';
const fmtNum = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

/** Spalten = Verkaufs-Felder in der Reihenfolge des Layouts (0.085) + Positionen + geändert */
function columns(fields: LineFieldDef[], layout: LineLayout | null): Col[] {
  const cols: Col[] = layoutFields(layout, fields).map((f) => (f.fixed
    ? { id: f.key, label: f.short, unit: f.unit, num: f.type === 'number',
      get: (p: Project) => (f.key === 'name' ? p.name : (p.line as Record<string, unknown> | undefined)?.[f.key] as string | number | undefined) }
    : { id: `x_${f.key}`, label: f.label, unit: f.unit, num: f.type === 'number', get: (p: Project) => p.line?.extra?.[f.key] }));
  // 0.202 (Basti): vorne 🗑 und Schloss (eigene Spalte), dann das Datum, dann die Verkaufs-Felder
  return [
    { id: '_upd', label: 'Geändert', num: true, get: (p) => p.updatedAt },
    ...cols,
    { id: '_pos', label: 'Positionen', num: true, get: (p) => p.items.length },
  ];
}

function cellText(c: Col, p: Project): string {
  const v = c.get(p);
  if (v === undefined || v === null || v === '') return '';
  if (c.id === '_upd') return new Date(v as number).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  return typeof v === 'number' ? fmtNum(v) : String(v);
}

/** Übersicht der Anlagen als Tabelle wie in Excel (0.084) + neue Anlage anlegen. */
export function renderKonfiguratorPage(root: HTMLElement, opts: { home?: boolean } = {}): () => void {
  // 0.413: für Nutzer ist die Anlagenliste die Startseite (ohne Zurück); Admins kommen über die Kachel
  const main = renderLayout(root, opts.home ? { crumbs: [{ label: 'Anlagen' }] } : { back: '#/', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Anlagen' }] });
  main.classList.add('sheet-page');
  main.innerHTML = `
    <div class="toolbar">
      <h1 class="grow">Anlagen</h1>
      <span class="muted small" data-count></span>
      ${isReader() ? '' : '<button type="button" class="btn accent" data-action="new">+ Neue Anlage</button>'}
    </div>
    <div class="sheet-tools">
      <input type="search" data-search placeholder="🔍 In allen Spalten suchen …" aria-label="Anlagen durchsuchen" autocomplete="off" />
      <button type="button" class="btn" data-action="clear-all" hidden>✕ Alle Filter löschen</button>
    </div>
    <div class="sheet-wrap" data-wrap><p class="muted">Wird geladen …</p></div>
    <p class="muted small">Spaltenname anklicken = sortieren (nochmal = umgekehrt). <b>▾</b> neben dem Spaltennamen = filtern wie in Excel (Haken setzen). Das Suchfeld sucht in allen Spalten. Zeile anklicken = Anlage öffnen. Die Spalten und ihre Reihenfolge legt der Admin unter <b>Verkaufs-Infos</b> fest.</p>`;
  const wrap = main.querySelector<HTMLElement>('[data-wrap]')!;
  const count = main.querySelector<HTMLElement>('[data-count]')!;
  const search = main.querySelector<HTMLInputElement>('[data-search]')!;
  const clearAll = main.querySelector<HTMLButtonElement>('[data-action="clear-all"]')!;

  let all: Project[] = [];
  let fields: LineFieldDef[] = [];
  let layout: LineLayout | null = null;
  let cols: Col[] = columns([], null);
  let gotProjects = false;
  /** 0.097: Excel-Filter je Spalte = Menge der angehakten Werte (fehlt = kein Filter) */
  const filters: Record<string, Set<string>> = {};
  let query = '';
  const valueOf = (c: Col, p: Project) => cellText(c, p) || EMPTY;
  const passes = (p: Project, skip?: string) => cols.every((c) => c.id === skip || !filters[c.id] || filters[c.id].has(valueOf(c, p)));
  const matchesQuery = (p: Project) => {
    const q = query.trim().toLowerCase();
    return !q || cols.some((c) => cellText(c, p).toLowerCase().includes(q));
  };
  let sort: { id: string; dir: 1 | -1 } = { id: '_upd', dir: -1 };
  try { const s = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null'); if (s?.id) sort = s; } catch { /* egal */ }

  onAction(main, {
    // 0.072: neue Anlage = gleich die Verkaufs-Infos ausfüllen
    // 0.099: mit Fertig wird die Anlage angelegt und geöffnet; Abbrechen legt nichts an
    new: () => newPlant({ name: '', line: {} }),
    'open-drawing': (el) => navigate(`/anlage?id=${el.dataset.id}&zeichnung=1`),
    open: (el) => { const p = all.find((x) => x.id === el.dataset.id); if (p) openChoice(p); },
    // 0.200: Schloss in der Zeile – wer bearbeitet gerade, Nur lesen / Übernehmen anfragen
    lock: (el) => { const p = all.find((x) => x.id === el.dataset.id); if (p) openChoice(p); },
    del: (el) => { if (confirm('Anlage wirklich löschen?')) void deleteProject(el.dataset.id!, all.find((x) => x.id === el.dataset.id)); },
    sort: (el) => {
      const id = el.dataset.col!;
      sort = sort.id === id ? { id, dir: (sort.dir * -1) as 1 | -1 } : { id, dir: 1 };
      try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* egal */ }
      drawHead(); drawBody();
    },
    filter: (el) => openFilter(el),
    'clear-all': () => {
      for (const k of Object.keys(filters)) delete filters[k];
      query = ''; search.value = '';
      drawHead(); drawBody();
    },
  });

  search.addEventListener('input', () => { query = search.value; drawBody(); });

  const closeFilter = closeSheetFilter;

  /** 0.097: Filter-Menü wie in Excel: sortieren, Werte suchen, Werte an-/abhaken (0.198: gemeinsam mit dem Katalog) */
  const openFilter = (btn: HTMLElement) => {
    const id = btn.dataset.col!;
    const c = cols.find((x) => x.id === id);
    if (!c) return;
    // Werte aus den Zeilen, die die ANDEREN Filter durchlassen (wie Excel)
    const base = all.filter((p) => passes(p, id) && matchesQuery(p));
    openSheetFilter({
      btn, id, label: c.label, num: c.num,
      values: filterValues(base, (p) => cellText(c, p), (p) => c.get(p), filters[id]),
      current: filters[id],
      onSort: (dir) => {
        sort = { id, dir };
        try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* egal */ }
        drawHead(); drawBody();
      },
      onApply: (sel) => { if (sel) filters[id] = sel; else delete filters[id]; drawHead(); drawBody(); },
    });
  };

  /** Kopf (Überschriften mit Sortier- und Filterknopf) */
  const drawHead = () => {
    if (!gotProjects) return;
    if (!wrap.querySelector('table')) wrap.innerHTML = '<table class="sheet"><thead></thead><tbody></tbody></table>';
    // Filter für Spalten, die es nicht mehr gibt, verwerfen
    for (const k of Object.keys(filters)) if (!cols.some((c) => c.id === k)) delete filters[k];
    const arrow = (c: Col) => (sort.id === c.id ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
    wrap.querySelector('thead')!.innerHTML = `
      <tr><th class="act act-front"></th>${cols.map((c) => `<th class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}${filters[c.id] ? ' filtered' : ''}" aria-sort="${sort.id === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}">
        <div class="th-in"><button type="button" class="th-sort" data-action="sort" data-col="${esc(c.id)}">${esc(c.label)}${c.unit ? ` <span class="unit">${esc(c.unit)}</span>` : ''}${arrow(c)}</button><button type="button" class="th-filter" data-action="filter" data-col="${esc(c.id)}" aria-label="${esc(c.label)} filtern" title="${filters[c.id] ? 'Filter aktiv – ändern' : 'Filtern'}">${filters[c.id] ? '⏷' : '▾'}</button></div></th>`).join('')}</tr>`;
  };

  const drawBody = () => {
    const body = wrap.querySelector('tbody');
    if (!body) return;
    const rows = all.filter((p) => passes(p) && matchesQuery(p));
    clearAll.hidden = !query.trim() && !Object.keys(filters).length;
    const sc = cols.find((c) => c.id === sort.id) ?? cols[0];
    // 0.136: 📐 bei der Layoutnummer (fehlt die Spalte: bei der ersten)
    const drawCol = cols.some((c) => c.id === 'layout') ? 'layout' : cols[0]?.id;
    rows.sort((a, b) => compareCells(sc.get(a), sc.get(b), sort.dir));
    count.textContent = rows.length === all.length ? `${all.length} Anlage(n)` : `${rows.length} von ${all.length} Anlage(n)`;
    body.innerHTML = rows.map((p) => `
      <tr data-action="open" data-id="${esc(p.id)}" tabindex="0">
        <td class="act act-front">${isReader() ? '' : `<button type="button" class="icon-btn" data-action="del" data-id="${esc(p.id)}" aria-label="Anlage löschen">🗑</button>`}${lockBtn(p)}</td>
        ${cols.map((c) => `<td class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}">${esc(cellText(c, p))}${c.id === drawCol && drawings.has(p.id) ? ` <button type="button" class="drw-open" data-action="open-drawing" data-id="${esc(p.id)}" title="Zeichnung öffnen" aria-label="Zeichnung öffnen">📐</button>` : ''}</td>`).join('')}
      </tr>`).join('') || `<tr><td class="empty" colspan="${cols.length + 1}">${all.length ? 'Keine Anlage passt zu Suche/Filter.' : 'Noch keine Anlagen. Lege oben eine neue an.'}</td></tr>`;
  };

  /** 0.200: Schloss je Anlage; 0.201 (Basti): offen 🔓 = jemand bearbeitet sie gerade (aufgeschlossen), zu 🔒 = frei */
  function busyLock(p: Project): Lock | null {
    const l = locks.get(p.id) ?? null;
    return isLockActive(l) ? l : null;
  }
  const hhmm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  function lockBtn(p: Project): string {
    const l = busyLock(p);
    if (!l) return `<button type="button" class="icon-btn lock-ic free" data-action="lock" data-id="${esc(p.id)}" title="Frei – niemand bearbeitet diese Anlage gerade" aria-label="Frei – öffnen">🔒</button>`;
    const mine = l.holder === me;
    const t = mine ? `Von dir geöffnet (in einem anderen Fenster, seit ${hhmm(l.since)})` : `${l.user || 'Jemand'} bearbeitet diese Anlage gerade (seit ${hhmm(l.since)}) – antippen: Nur lesen oder Übernehmen anfragen`;
    return `<button type="button" class="icon-btn lock-ic busy${mine ? ' mine' : ''}" data-action="lock" data-id="${esc(p.id)}" title="${esc(t)}" aria-label="${esc(t)}">🔓<span class="lock-who">${esc(mine ? 'du' : l.user || 'Jemand')}</span></button>`;
  }

  // Tastatur: Enter auf einer Zeile öffnet die Anlage
  wrap.addEventListener('keydown', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-id]');
    const p = tr && all.find((x) => x.id === tr.dataset.id);
    if (e.key === 'Enter' && p && e.target === tr) openChoice(p);
  });

  /** 0.099 (Basti): beim Öffnen fragen – im aktuellen Stand weiterarbeiten oder gleich eine neue Version anlegen */
  function openChoice(p: Project) {
    // 0.457: Leser öffnen Anlagen immer nur zum Ansehen
    if (isReader()) { navigate(`/anlage?id=${p.id}&modus=lesen`); return; }
    const l = busyLock(p);
    const other = l && l.holder !== me ? l : null;
    // 0.200: belegt → wer bearbeitet, Nur lesen / Übernehmen anfragen statt „Weiter arbeiten“
    const who = other ? esc(other.user || 'Jemand') : '';
    const first = other ? `
          <p class="lock-note">🔓 <b>${who}</b> bearbeitet diese Anlage gerade (seit ${hhmm(other.since)}).</p>
          <button type="button" class="choice-btn" data-choice="read" autofocus>
            <span class="choice-ic" aria-hidden="true">👁</span>
            <span><b>Nur lesen</b><small>Anlage ansehen, alles live mitverfolgen, nichts ändern. ${who} merkt davon nichts.</small></span>
          </button>
          <button type="button" class="choice-btn" data-choice="ask">
            <span class="choice-ic" aria-hidden="true">✋</span>
            <span><b>Übernehmen anfragen</b><small>${who} bekommt eine Frage (60 Sekunden). Nimmt ${who} an, kannst du bearbeiten. Bis dahin Lesemodus.</small></span>
          </button>` : `
          <button type="button" class="choice-btn" data-choice="cont" autofocus>`;
    const dlg = openDialog({
      title: p.name,
      closeLabel: 'Abbrechen',
      body: `
        <div class="open-choice">${first}${other ? '' : `
            <span class="choice-ic" aria-hidden="true">▶</span>
            <span><b>Weiter arbeiten</b><small>Diese Anlage öffnen. Änderungen werden direkt hier gespeichert.</small></span>
          </button>`}
          <button type="button" class="choice-btn" data-choice="ver">
            <span class="choice-ic" aria-hidden="true">⧉</span>
            <span><b>Neue Version anlegen</b><small>Verkaufs-Infos vorausgefüllt prüfen (z. B. Version ändern), dann wird eine Kopie erzeugt und geöffnet. Diese Anlage bleibt wie sie ist.</small></span>
          </button>
        </div>`,
    });
    const go = (sel: string, fn: () => void) => dlg.querySelector(sel)?.addEventListener('click', () => { dlg.close(); dlg.remove(); fn(); });
    go('[data-choice=cont]', () => navigate(`/anlage?id=${p.id}`));
    go('[data-choice=read]', () => navigate(`/anlage?id=${p.id}&modus=lesen`));
    go('[data-choice=ask]', () => navigate(`/anlage?id=${p.id}&modus=anfrage`));
    dlg.querySelector('[data-choice=ver]')!.addEventListener('click', () => { dlg.close(); dlg.remove(); newVersion(p); });
  }

  /**
   * 0.072/0.099: neue Anlage = gleich die Verkaufs-Infos ausfüllen; Abbrechen legt nichts an.
   * 0.306 (Basti): danach die passendsten Bestandsanlagen vorschlagen – eine übernehmen (mit den neuen Werten) oder leer anlegen.
   */
  function newPlant(start: LineForm) {
    let form: LineForm | null = null;
    openLineDialog({
      title: 'Neue Anlage – Verkaufs-Infos',
      value: start,
      kinds: lineKinds(all),
      fields,
      layout,
      cancel: true,
      submitLabel: all.length ? 'Weiter: passende Anlagen →' : 'Anlage anlegen',
      note: all.length
        ? 'Mit <b>Weiter</b> werden die Bestandsanlagen mit diesen Werten verglichen. Du kannst eine davon übernehmen oder leer anlegen. Alles lässt sich später über <b>ℹ Verkaufs-Infos</b> ändern.'
        : 'Mit <b>Anlage anlegen</b> wird alles gespeichert und die Anlage geöffnet. Alles lässt sich später über <b>ℹ Verkaufs-Infos</b> ändern.',
      onSave: async (v) => { form = v; if (!all.length) { const c = await createProject(v.name, v.line); form = null; navigate(`/anlage?id=${c.id}`); } },
      onClose: () => {
        const v = form;
        if (!v) return;
        openPlantSuggest({
          name: v.name, line: v.line, projects: all, fields, layout,
          onPick: async (src) => {
            const c = await createFromTemplate(src, v.name, v.line, fields);
            toast(`„${v.name}“ aus „${src.name}“ übernommen`);
            navigate(`/anlage?id=${c.id}`);
          },
          onEmpty: async () => { const c = await createProject(v.name, v.line); navigate(`/anlage?id=${c.id}`); },
          onBack: () => newPlant(v),
        });
      },
    });
  }

  function newVersion(p: Project) {
    // Version eins weiterzählen (Feld „Version“), die Felder mit {Variablen} rechnen sich danach selbst neu aus
    const line: LineInfo = structuredClone(p.line ?? {});
    const vf = versionField(layoutFields(layout, fields));
    if (vf) {
      if (vf.fixed) (line as Record<string, unknown>)[vf.key] = bumpVersion((line as Record<string, unknown>)[vf.key]);
      else if (line.extra?.[vf.key] !== undefined) line.extra[vf.key] = bumpVersion(line.extra[vf.key]) as string | number;
    }
    let created: Project | null = null;
    openLineDialog({
      title: `Neue Version von „${p.name}“`,
      value: { name: p.name, line },
      kinds: lineKinds(all),
      fields,
      layout,
      cancel: true,
      submitLabel: 'Neue Version anlegen',
      note: `Alles ist aus „${esc(p.name)}“ übernommen${vf ? ` und <b>${esc(vf.label)}</b> schon um eins weitergezählt` : ''}. Felder mit <b>⚙ automatisch</b> passen sich an. Mit <b>Neue Version anlegen</b> wird eine Kopie mit allen Positionen erzeugt und geöffnet – das Original bleibt unverändert.`,
      onSave: async ({ name, line: l }) => { created = await copyProject(p, name, l); toast(`Neue Version „${name}“ angelegt`); },
      onClose: () => { if (created) navigate(`/anlage?id=${created.id}`); },
    });
  }

  /** 0.413: von der Startseite aus – ?neu=1 öffnet gleich „Neue Anlage“, ?oeffnen=<id> die Frage zur Anlage (einmal) */
  let wantNew = routeParam('neu') === '1';
  let wantOpen = routeParam('oeffnen');
  let gotFields = false;
  let gotLayout = false;
  const kick = () => {
    if (!(wantNew || wantOpen) || !gotProjects || !gotFields || !gotLayout) return;
    history.replaceState(null, '', '#/konfigurator');
    const p = wantOpen ? all.find((x) => x.id === wantOpen) : undefined;
    if (wantNew) newPlant({ name: '', line: {} });
    else if (p) openChoice(p);
    wantNew = false; wantOpen = null;
  };
  const stopFields = watchLineFields((f) => { fields = f; gotFields = true; cols = columns(f, layout); drawHead(); drawBody(); kick(); });
  const stopLayout = watchLineLayout((l) => { layout = l; gotLayout = true; cols = columns(fields, l); drawHead(); drawBody(); kick(); });
  /** 0.136: Anlagen mit Zeichnung (einmal beim Öffnen der Übersicht) */
  let drawings = new Set<string>();
  void drawingIds().then((ids) => { drawings = ids; drawBody(); }).catch(() => { /* ohne Zeichen weiter */ });
  /** 0.200: Sperren live; jede Minute prüfen, ob eine abgelaufen ist */
  const me = clientId();
  let locks = new Map<string, Lock>();
  const lockSig = () => all.map((p) => { const l = busyLock(p); return l ? `${p.id}:${l.holder}:${l.user}:${l.since}` : ''; }).join('|');
  let lastSig = '';
  const redrawLocks = () => { const sig = lockSig(); if (sig !== lastSig) { lastSig = sig; drawBody(); } };
  const stopLocks = watchLocks((m) => { locks = m; redrawLocks(); });
  const lockTimer = window.setInterval(redrawLocks, 60_000);
  const stopProjects = watchProjects((projects) => { all = projects.filter((p) => !p.groupDraft); // 0.251: 3D-Räume der Maschinengruppen nicht zeigen
    const first = !gotProjects; gotProjects = true; if (first || !wrap.querySelector('table')) drawHead(); drawBody(); kick(); });
  return () => { closeFilter(); stopLocks(); clearInterval(lockTimer); stopFields(); stopLayout(); stopProjects(); };
}
