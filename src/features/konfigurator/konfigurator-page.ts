import { copyProject, createProject, deleteProject, watchProjects } from '@/data/projects-repo';
import { watchLineFields, watchLineLayout } from '@/data/catalog-repo';
import { navigate } from '@/core/router';
import type { LineFieldDef, LineInfo, Project } from '@/domain/catalog';
import { bumpVersion, versionField } from '@/domain/line-vars';
import { openDialog } from '@/ui/dialog';
import { layoutFields, type LineLayout } from '@/domain/line-layout';
import { lineKinds, openLineDialog } from './line-info';
import { esc, onAction, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';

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
  return [
    ...cols,
    { id: '_pos', label: 'Positionen', num: true, get: (p) => p.items.length },
    { id: '_upd', label: 'Geändert', num: true, get: (p) => p.updatedAt },
  ];
}

/** Wert für Suche und Filterliste: „Geändert“ nur mit Datum (sonst wäre jede Zeile ein eigener Wert) */
function filterText(c: Col, p: Project): string {
  if (c.id === '_upd') { const v = c.get(p); return v ? new Date(v as number).toLocaleDateString('de-DE') : ''; }
  return cellText(c, p);
}
const EMPTY = '\u0000leer';

function cellText(c: Col, p: Project): string {
  const v = c.get(p);
  if (v === undefined || v === null || v === '') return '';
  if (c.id === '_upd') return new Date(v as number).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  return typeof v === 'number' ? fmtNum(v) : String(v);
}

/** Übersicht der Anlagen als Tabelle wie in Excel (0.084) + neue Anlage anlegen. */
export function renderKonfiguratorPage(root: HTMLElement): () => void {
  const main = renderLayout(root, { title: 'Anlagen', back: true });
  main.classList.add('sheet-page');
  main.innerHTML = `
    <div class="toolbar">
      <h1 class="grow">Anlagen</h1>
      <label class="sheet-search"><span aria-hidden="true">🔍</span><input type="search" data-search placeholder="Suchen …" aria-label="In allen Spalten suchen" autocomplete="off" /></label>
      <button type="button" class="btn" data-action="clear-filters" data-clear hidden>✕ Alle Filter löschen</button>
      <span class="muted small" data-count></span>
      <button type="button" class="btn accent" data-action="new">+ Neue Anlage</button>
    </div>
    <div class="sheet-wrap" data-wrap><p class="muted">Wird geladen …</p></div>
    <p class="muted small">Spaltenkopf anklicken = sortieren (nochmal = umgekehrt). <b>▾</b> = filtern wie in Excel (Werte an-/abhaken). Das Suchfeld sucht in allen Spalten. Zeile anklicken = Anlage öffnen. Die Spalten und ihre Reihenfolge legt der Admin unter <b>Verkaufs-Infos</b> fest.</p>`;
  const wrap = main.querySelector<HTMLElement>('[data-wrap]')!;
  const count = main.querySelector<HTMLElement>('[data-count]')!;

  let all: Project[] = [];
  let fields: LineFieldDef[] = [];
  let layout: LineLayout | null = null;
  let cols: Col[] = columns([], null);
  let gotProjects = false;
  /** 0.096: Excel-Filter je Spalte = erlaubte Werte (fehlt = alle); dazu ein Suchfeld über alle Spalten */
  const filters: Record<string, Set<string>> = {};
  let search = '';
  const searchEl = main.querySelector<HTMLInputElement>('[data-search]')!;
  const clearEl = main.querySelector<HTMLElement>('[data-clear]')!;
  searchEl.addEventListener('input', () => { search = searchEl.value; drawBody(); });
  let sort: { id: string; dir: 1 | -1 } = { id: '_upd', dir: -1 };
  try { const s = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null'); if (s?.id) sort = s; } catch { /* egal */ }

  onAction(main, {
    // 0.072: neue Anlage = gleich die Verkaufs-Infos ausfüllen
    // 0.086: die Anlage wird angelegt, sobald ein Name da ist; danach speichert jede Eingabe automatisch
    // 0.096: mit Fertig wird die Anlage angelegt und geöffnet; Abbrechen legt nichts an
    new: () => {
      let created: Project | null = null;
      openLineDialog({
        title: 'Neue Anlage – Verkaufs-Infos',
        value: { name: '', line: {} },
        kinds: lineKinds(all),
        fields,
        layout,
        cancel: true,
        submitLabel: 'Anlage anlegen',
        note: 'Mit <b>Anlage anlegen</b> wird alles gespeichert und die Anlage geöffnet. Alles lässt sich später über <b>ℹ Verkaufs-Infos</b> ändern.',
        onSave: async ({ name, line }) => { created = await createProject(name, line); },
        onClose: () => { if (created) navigate(`/anlage?id=${created.id}`); },
      });
    },
    open: (el) => { const p = all.find((x) => x.id === el.dataset.id); if (p) openChoice(p); },
    del: (el) => { if (confirm('Anlage wirklich löschen?')) void deleteProject(el.dataset.id!); },
    sort: (el) => {
      const id = el.dataset.col!;
      sort = sort.id === id ? { id, dir: (sort.dir * -1) as 1 | -1 } : { id, dir: 1 };
      try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* egal */ }
      drawHead(); drawBody();
    },
    filter: (el) => openFilter(el, el.dataset.col!),
    'clear-filters': () => {
      for (const k of Object.keys(filters)) delete filters[k];
      search = ''; searchEl.value = '';
      drawHead(); drawBody();
    },
  });

  /** Kopf (Überschriften + Filterzeile) nur neu bauen, wenn sich die Spalten ändern – sonst verliert das Filterfeld den Fokus */
  const drawHead = () => {
    if (!gotProjects) return;
    if (!wrap.querySelector('table')) {
      wrap.innerHTML = '<table class="sheet"><thead></thead><tbody></tbody></table>';
    }
    const arrow = (c: Col) => (sort.id === c.id ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
    wrap.querySelector('thead')!.innerHTML = `
      <tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}" aria-sort="${sort.id === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}">
        <div class="th-in"><button type="button" class="th-sort" data-action="sort" data-col="${esc(c.id)}">${esc(c.label)}${c.unit ? ` <span class="unit">${esc(c.unit)}</span>` : ''}${arrow(c)}</button><button type="button" class="th-filter${filters[c.id] ? ' on' : ''}" data-action="filter" data-col="${esc(c.id)}" title="${filters[c.id] ? 'Gefiltert – antippen zum Ändern' : 'Filtern'}" aria-label="${esc(c.label)} filtern">${filters[c.id] ? '⧩' : '▾'}</button></div></th>`).join('')}<th class="act"></th></tr>`;
    clearEl.hidden = !Object.keys(filters).length && !search.trim();
  };

  const drawBody = () => {
    const body = wrap.querySelector('tbody');
    if (!body) return;
    const rows = visible();
    clearEl.hidden = !Object.keys(filters).length && !search.trim();
    const sc = cols.find((c) => c.id === sort.id) ?? cols[0];
    rows.sort((a, b) => {
      const va = sc.get(a), vb = sc.get(b);
      const ea = va === undefined || va === '', eb = vb === undefined || vb === '';
      if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1; // leere Zellen immer unten
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de', { numeric: true });
      return r * sort.dir;
    });
    count.textContent = rows.length === all.length ? `${all.length} Anlage(n)` : `${rows.length} von ${all.length} Anlage(n)`;
    body.innerHTML = rows.map((p) => `
      <tr data-action="open" data-id="${esc(p.id)}" tabindex="0">
        ${cols.map((c) => `<td class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}">${esc(cellText(c, p))}</td>`).join('')}
        <td class="act"><button type="button" class="icon-btn" data-action="del" data-id="${esc(p.id)}" aria-label="Anlage löschen">🗑</button></td>
      </tr>`).join('') || `<tr><td class="empty" colspan="${cols.length + 1}">${all.length ? 'Keine Anlage passt zu Suche oder Filter.' : 'Noch keine Anlagen. Lege oben eine neue an.'}</td></tr>`;
  };

  /** Anlagen, die zu Suche und allen Spaltenfiltern passen (`skip` = diesen Spaltenfilter nicht anwenden) */
  function visible(skip?: string): Project[] {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((p) => {
      for (const c of cols) {
        const f = filters[c.id];
        if (!f || c.id === skip) continue;
        const v = filterText(c, p);
        if (!f.has(v || EMPTY)) return false;
      }
      if (!words.length) return true;
      const hay = cols.map((c) => filterText(c, p)).join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  /** 0.096: Filter wie in Excel – Werte der Spalte zum An-/Abhaken, mit Suche, Alle auswählen und Sortieren */
  let pop: HTMLElement | null = null;
  const closePop = () => { pop?.remove(); pop = null; document.removeEventListener('pointerdown', onOutside, true); document.removeEventListener('keydown', onEsc, true); };
  const onOutside = (e: Event) => { if (pop && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest('.th-filter')) closePop(); };
  const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
  function openFilter(anchor: HTMLElement, id: string) {
    const again = pop?.dataset.col === id;
    closePop();
    if (again) return;
    const c = cols.find((x) => x.id === id);
    if (!c) return;
    // wie in Excel: angeboten werden die Werte, die nach den anderen Filtern noch übrig sind
    const base = visible(id);
    const counts = new Map<string, number>();
    for (const p of base) { const v = filterText(c, p) || EMPTY; counts.set(v, (counts.get(v) ?? 0) + 1); }
    for (const v of filters[id] ?? []) if (!counts.has(v)) counts.set(v, 0);
    const sample = new Map(base.map((p) => [filterText(c, p) || EMPTY, c.get(p)]));
    const vals = [...counts.keys()].sort((a, b) => {
      if (a === EMPTY || b === EMPTY) return a === b ? 0 : a === EMPTY ? 1 : -1;
      const va = sample.get(a), vb = sample.get(b);
      if (c.id === '_upd' && typeof va === 'number' && typeof vb === 'number') return vb - va;
      return typeof va === 'number' && typeof vb === 'number' ? va - vb : a.localeCompare(b, 'de', { numeric: true });
    });
    const cur = filters[id];
    const checked = new Set(cur ? vals.filter((v) => cur.has(v)) : vals);
    pop = document.createElement('div');
    pop.className = 'xf-pop';
    pop.dataset.col = id;
    pop.innerHTML = `
      <div class="xf-sort">
        <button type="button" data-xf="asc">↑ ${c.num ? 'Klein → Groß' : 'A → Z'} sortieren</button>
        <button type="button" data-xf="desc">↓ ${c.num ? 'Groß → Klein' : 'Z → A'} sortieren</button>
      </div>
      <button type="button" class="xf-clear" data-xf="clear"${cur ? '' : ' disabled'}>✕ Filter löschen aus „${esc(c.label)}“</button>
      <input type="search" class="xf-find" placeholder="Werte suchen …" aria-label="Werte suchen" autocomplete="off" />
      <div class="xf-list" role="group" aria-label="Werte">
        <label class="xf-all"><input type="checkbox" data-xf-all /> <b>(Alle auswählen)</b></label>
        ${vals.map((v, i) => `<label class="xf-row" data-text="${esc(v === EMPTY ? '(leer)' : v.toLowerCase())}"><input type="checkbox" data-xf-i="${i}"${checked.has(v) ? ' checked' : ''} /> <span class="grow">${v === EMPTY ? '<i>(Leer)</i>' : esc(v)}</span><span class="muted small">${counts.get(v)}</span></label>`).join('')}
      </div>
      <div class="xf-foot"><button type="button" class="btn" data-xf="cancel">Abbrechen</button><button type="button" class="btn accent" data-xf="ok">OK</button></div>`;
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    const w = Math.min(300, innerWidth - 16);
    pop.style.width = `${w}px`;
    pop.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
    pop.style.top = `${Math.min(r.bottom + 4, innerHeight - 200)}px`;
    pop.style.maxHeight = `${Math.max(220, innerHeight - r.bottom - 16)}px`;
    const boxes = [...pop.querySelectorAll<HTMLInputElement>('[data-xf-i]')];
    const allBox = pop.querySelector<HTMLInputElement>('[data-xf-all]')!;
    const shownBoxes = () => boxes.filter((b) => !(b.closest('label') as HTMLElement).hidden);
    const syncAll = () => {
      const sb = shownBoxes();
      const n = sb.filter((b) => b.checked).length;
      allBox.checked = n === sb.length && n > 0;
      allBox.indeterminate = n > 0 && n < sb.length;
    };
    syncAll();
    allBox.addEventListener('change', () => { for (const b of shownBoxes()) b.checked = allBox.checked; syncAll(); });
    boxes.forEach((b) => b.addEventListener('change', syncAll));
    const find = pop.querySelector<HTMLInputElement>('.xf-find')!;
    // wie in Excel: beim Suchen sind nur die Treffer angehakt
    find.addEventListener('input', () => {
      const q = find.value.trim().toLowerCase();
      for (const b of boxes) {
        const row = b.closest<HTMLElement>('label')!;
        row.hidden = !!q && !row.dataset.text!.includes(q);
        if (q) b.checked = !row.hidden;
      }
      syncAll();
    });
    const apply = () => {
      const on = boxes.filter((b) => b.checked && !(b.closest('label') as HTMLElement).hidden).map((b) => vals[Number(b.dataset.xfI)]);
      if (on.length === vals.length) delete filters[id];
      else filters[id] = new Set(on);
      closePop(); drawHead(); drawBody();
    };
    pop.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-xf]')?.dataset.xf;
      if (a === 'asc' || a === 'desc') {
        sort = { id, dir: a === 'asc' ? 1 : -1 };
        try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* egal */ }
        closePop(); drawHead(); drawBody();
      } else if (a === 'clear') { delete filters[id]; closePop(); drawHead(); drawBody(); }
      else if (a === 'cancel') closePop();
      else if (a === 'ok') apply();
    });
    find.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    setTimeout(() => { document.addEventListener('pointerdown', onOutside, true); document.addEventListener('keydown', onEsc, true); });
    find.focus();
  }

  // Tastatur: Enter auf einer Zeile öffnet die Anlage
  wrap.addEventListener('keydown', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-id]');
    const p = tr && all.find((x) => x.id === tr.dataset.id);
    if (e.key === 'Enter' && p && e.target === tr) openChoice(p);
  });

  /** 0.096 (Basti): beim Öffnen fragen – im aktuellen Stand weiterarbeiten oder gleich eine neue Version anlegen */
  function openChoice(p: Project) {
    const dlg = openDialog({
      title: p.name,
      closeLabel: 'Abbrechen',
      body: `
        <div class="open-choice">
          <button type="button" class="choice-btn" data-choice="cont" autofocus>
            <span class="choice-ic" aria-hidden="true">▶</span>
            <span><b>Weiter arbeiten</b><small>Diese Anlage öffnen. Änderungen werden direkt hier gespeichert.</small></span>
          </button>
          <button type="button" class="choice-btn" data-choice="ver">
            <span class="choice-ic" aria-hidden="true">⧉</span>
            <span><b>Neue Version anlegen</b><small>Verkaufs-Infos vorausgefüllt prüfen (z. B. Version ändern), dann wird eine Kopie erzeugt und geöffnet. Diese Anlage bleibt wie sie ist.</small></span>
          </button>
        </div>`,
    });
    dlg.querySelector('[data-choice=cont]')!.addEventListener('click', () => { dlg.close(); dlg.remove(); navigate(`/anlage?id=${p.id}`); });
    dlg.querySelector('[data-choice=ver]')!.addEventListener('click', () => { dlg.close(); dlg.remove(); newVersion(p); });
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

  const stopFields = watchLineFields((f) => { fields = f; cols = columns(f, layout); drawHead(); drawBody(); });
  const stopLayout = watchLineLayout((l) => { layout = l; cols = columns(fields, l); drawHead(); drawBody(); });
  const stopProjects = watchProjects((projects) => { all = projects; const first = !gotProjects; gotProjects = true; if (first || !wrap.querySelector('table')) drawHead(); drawBody(); });
  return () => { closePop(); stopFields(); stopLayout(); stopProjects(); };
}
