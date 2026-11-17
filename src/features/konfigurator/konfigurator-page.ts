import { copyProject, createProject, deleteProject, watchProjects } from '@/data/projects-repo';
import { watchLineFields, watchLineLayout } from '@/data/catalog-repo';
import { drawingIds } from '@/data/drawings-repo';
import { isLockActive, watchLocks, type Lock } from '@/data/locks-repo';
import { clientId } from './soft-lock';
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
/** 0.097: Text für leere Zellen in der Filterliste */
const EMPTY = '(Leer)';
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
      <span class="muted small" data-count></span>
      <button type="button" class="btn accent" data-action="new">+ Neue Anlage</button>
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
  let pop: HTMLElement | null = null;
  let popCleanup: (() => void) | null = null;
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
    'open-drawing': (el) => navigate(`/anlage?id=${el.dataset.id}&zeichnung=1`),
    open: (el) => { const p = all.find((x) => x.id === el.dataset.id); if (p) openChoice(p); },
    // 0.198: Schloss in der Zeile – wer bearbeitet gerade, Nur lesen / Übernehmen anfragen
    lock: (el) => { const p = all.find((x) => x.id === el.dataset.id); if (p) openChoice(p); },
    del: (el) => { if (confirm('Anlage wirklich löschen?')) void deleteProject(el.dataset.id!); },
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

  const closeFilter = () => { popCleanup?.(); popCleanup = null; pop?.remove(); pop = null; };

  /** 0.097: Filter-Menü wie in Excel: sortieren, Werte suchen, Werte an-/abhaken */
  const openFilter = (btn: HTMLElement) => {
    const id = btn.dataset.col!;
    const wasOpen = pop?.dataset.col === id;
    closeFilter();
    if (wasOpen) return;
    const c = cols.find((x) => x.id === id);
    if (!c) return;
    // Werte aus den Zeilen, die die ANDEREN Filter durchlassen (wie Excel)
    const base = all.filter((p) => passes(p, id) && matchesQuery(p));
    const map = new Map<string, string | number | undefined>();
    for (const p of base) { const t = valueOf(c, p); if (!map.has(t)) map.set(t, c.get(p)); }
    for (const t of filters[id] ?? []) if (!map.has(t)) map.set(t, undefined);
    const values = [...map.entries()].sort(([ta, va], [tb, vb]) => {
      if (ta === EMPTY || tb === EMPTY) return ta === tb ? 0 : ta === EMPTY ? 1 : -1;
      return typeof va === 'number' && typeof vb === 'number' ? va - vb : ta.localeCompare(tb, 'de', { numeric: true });
    }).map(([t]) => t);
    const checked = new Set(filters[id] ?? values);

    pop = document.createElement('div');
    pop.className = 'filter-pop';
    pop.dataset.col = id;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', `${c.label} filtern`);
    pop.innerHTML = `
      <div class="fp-sort">
        <button type="button" class="btn" data-fp="asc">${c.num ? '1 → 9' : 'A → Z'} sortieren</button>
        <button type="button" class="btn" data-fp="desc">${c.num ? '9 → 1' : 'Z → A'} sortieren</button>
      </div>
      <input type="search" data-fp-q placeholder="Werte suchen …" autocomplete="off" />
      <div class="fp-list" data-fp-list></div>
      <div class="fp-foot">
        <button type="button" class="btn" data-fp="reset" ${filters[id] ? '' : 'disabled'}>Filter löschen</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-fp="cancel">Abbrechen</button>
        <button type="button" class="btn accent" data-fp="ok">OK</button>
      </div>`;
    document.body.appendChild(pop);
    const list = pop.querySelector<HTMLElement>('[data-fp-list]')!;
    const q = pop.querySelector<HTMLInputElement>('[data-fp-q]')!;
    const okBtn = pop.querySelector<HTMLButtonElement>('[data-fp="ok"]')!;
    const visible = () => { const t = q.value.trim().toLowerCase(); return t ? values.filter((v) => v.toLowerCase().includes(t)) : values; };
    const drawList = () => {
      const vis = visible();
      const allOn = vis.length > 0 && vis.every((v) => checked.has(v));
      const someOn = vis.some((v) => checked.has(v));
      list.innerHTML = vis.length ? `
        <label class="fp-item fp-all"><input type="checkbox" data-all ${allOn ? 'checked' : ''} /> <span>(${q.value.trim() ? 'Alle Treffer auswählen' : 'Alle auswählen'})</span></label>
        ${vis.map((v, i) => `<label class="fp-item"><input type="checkbox" data-i="${i}" ${checked.has(v) ? 'checked' : ''} /> <span class="${v === EMPTY ? 'muted' : ''}">${esc(v)}</span></label>`).join('')}`
        : '<p class="muted small fp-none">Keine Werte gefunden.</p>';
      const a = list.querySelector<HTMLInputElement>('[data-all]');
      if (a) a.indeterminate = !allOn && someOn;
      okBtn.disabled = !values.some((v) => checked.has(v));
    };
    list.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      const vis = visible();
      if (t.dataset.all !== undefined) for (const v of vis) { if (t.checked) checked.add(v); else checked.delete(v); }
      else if (t.dataset.i) { const v = vis[Number(t.dataset.i)]; if (t.checked) checked.add(v); else checked.delete(v); }
      drawList();
    });
    q.addEventListener('input', () => {
      // wie Excel: beim Suchen sind erst einmal nur die Treffer angehakt
      const t = q.value.trim().toLowerCase();
      checked.clear();
      for (const v of (t ? visible() : (filters[id] ?? values))) checked.add(v);
      drawList();
    });
    const apply = () => {
      const t = q.value.trim();
      const sel = t ? new Set(visible().filter((v) => checked.has(v))) : checked;
      if (!t && values.every((v) => sel.has(v))) delete filters[id];
      else filters[id] = new Set(sel);
      closeFilter(); drawHead(); drawBody();
    };
    pop.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-fp]');
      if (!b) return;
      const act = b.dataset.fp;
      if (act === 'asc' || act === 'desc') {
        sort = { id, dir: act === 'asc' ? 1 : -1 };
        try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* egal */ }
        closeFilter(); drawHead(); drawBody();
      } else if (act === 'reset') { delete filters[id]; closeFilter(); drawHead(); drawBody(); }
      else if (act === 'cancel') closeFilter();
      else if (act === 'ok') apply();
    });
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closeFilter(); btn.focus(); }
      if (e.key === 'Enter' && !okBtn.disabled) { e.preventDefault(); apply(); }
    });
    drawList();

    // unter dem Spaltenkopf anzeigen, aber immer im Bildschirm halten
    const place = () => {
      if (!pop) return;
      const r = btn.getBoundingClientRect();
      const w = pop.offsetWidth, h = pop.offsetHeight;
      const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
      let top = r.bottom + 4;
      if (top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - h - 8);
      pop.style.left = `${left}px`; pop.style.top = `${top}px`;
    };
    place();
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (pop && !pop.contains(t) && !btn.contains(t)) closeFilter();
    };
    const onScroll = (e: Event) => { if (pop && !pop.contains(e.target as Node)) place(); };
    setTimeout(() => document.addEventListener('pointerdown', outside), 0);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    popCleanup = () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
    if (matchMedia('(pointer: fine)').matches) q.focus();
  };

  /** Kopf (Überschriften mit Sortier- und Filterknopf) */
  const drawHead = () => {
    if (!gotProjects) return;
    if (!wrap.querySelector('table')) wrap.innerHTML = '<table class="sheet"><thead></thead><tbody></tbody></table>';
    // Filter für Spalten, die es nicht mehr gibt, verwerfen
    for (const k of Object.keys(filters)) if (!cols.some((c) => c.id === k)) delete filters[k];
    const arrow = (c: Col) => (sort.id === c.id ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
    wrap.querySelector('thead')!.innerHTML = `
      <tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}${filters[c.id] ? ' filtered' : ''}" aria-sort="${sort.id === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}">
        <div class="th-in"><button type="button" class="th-sort" data-action="sort" data-col="${esc(c.id)}">${esc(c.label)}${c.unit ? ` <span class="unit">${esc(c.unit)}</span>` : ''}${arrow(c)}</button><button type="button" class="th-filter" data-action="filter" data-col="${esc(c.id)}" aria-label="${esc(c.label)} filtern" title="${filters[c.id] ? 'Filter aktiv – ändern' : 'Filtern'}">${filters[c.id] ? '⏷' : '▾'}</button></div></th>`).join('')}<th class="act"></th></tr>`;
  };

  const drawBody = () => {
    const body = wrap.querySelector('tbody');
    if (!body) return;
    const rows = all.filter((p) => passes(p) && matchesQuery(p));
    clearAll.hidden = !query.trim() && !Object.keys(filters).length;
    const sc = cols.find((c) => c.id === sort.id) ?? cols[0];
    // 0.136: 📐 bei der Layoutnummer (fehlt die Spalte: bei der ersten)
    const drawCol = cols.some((c) => c.id === 'layout') ? 'layout' : cols[0]?.id;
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
        ${cols.map((c) => `<td class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}">${esc(cellText(c, p))}${c.id === drawCol && drawings.has(p.id) ? ` <button type="button" class="drw-open" data-action="open-drawing" data-id="${esc(p.id)}" title="Zeichnung öffnen" aria-label="Zeichnung öffnen">📐</button>` : ''}</td>`).join('')}
        <td class="act">${lockBtn(p)}<button type="button" class="icon-btn" data-action="del" data-id="${esc(p.id)}" aria-label="Anlage löschen">🗑</button></td>
      </tr>`).join('') || `<tr><td class="empty" colspan="${cols.length + 1}">${all.length ? 'Keine Anlage passt zu Suche/Filter.' : 'Noch keine Anlagen. Lege oben eine neue an.'}</td></tr>`;
  };

  /** 0.198: Schloss je Anlage – zu = jemand anderes bearbeitet sie gerade, offen = frei */
  function busyLock(p: Project): Lock | null {
    const l = locks.get(p.id) ?? null;
    return isLockActive(l) ? l : null;
  }
  const hhmm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  function lockBtn(p: Project): string {
    const l = busyLock(p);
    if (!l) return `<button type="button" class="icon-btn lock-ic free" data-action="lock" data-id="${esc(p.id)}" title="Frei – niemand bearbeitet diese Anlage gerade" aria-label="Frei – öffnen">🔓</button>`;
    const mine = l.holder === me;
    const t = mine ? `Von dir geöffnet (in einem anderen Fenster, seit ${hhmm(l.since)})` : `${l.user || 'Jemand'} bearbeitet diese Anlage gerade (seit ${hhmm(l.since)}) – antippen: Nur lesen oder Übernehmen anfragen`;
    return `<button type="button" class="icon-btn lock-ic busy${mine ? ' mine' : ''}" data-action="lock" data-id="${esc(p.id)}" title="${esc(t)}" aria-label="${esc(t)}">🔒<span class="lock-who">${esc(mine ? 'du' : l.user || 'Jemand')}</span></button>`;
  }

  // Tastatur: Enter auf einer Zeile öffnet die Anlage
  wrap.addEventListener('keydown', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-id]');
    const p = tr && all.find((x) => x.id === tr.dataset.id);
    if (e.key === 'Enter' && p && e.target === tr) openChoice(p);
  });

  /** 0.099 (Basti): beim Öffnen fragen – im aktuellen Stand weiterarbeiten oder gleich eine neue Version anlegen */
  function openChoice(p: Project) {
    const l = busyLock(p);
    const other = l && l.holder !== me ? l : null;
    // 0.198: belegt → wer bearbeitet, Nur lesen / Übernehmen anfragen statt „Weiter arbeiten“
    const who = other ? esc(other.user || 'Jemand') : '';
    const first = other ? `
          <p class="lock-note">🔒 <b>${who}</b> bearbeitet diese Anlage gerade (seit ${hhmm(other.since)}).</p>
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
  /** 0.136: Anlagen mit Zeichnung (einmal beim Öffnen der Übersicht) */
  let drawings = new Set<string>();
  void drawingIds().then((ids) => { drawings = ids; drawBody(); }).catch(() => { /* ohne Zeichen weiter */ });
  /** 0.198: Sperren live; jede Minute prüfen, ob eine abgelaufen ist */
  const me = clientId();
  let locks = new Map<string, Lock>();
  const lockSig = () => all.map((p) => { const l = busyLock(p); return l ? `${p.id}:${l.holder}:${l.user}:${l.since}` : ''; }).join('|');
  let lastSig = '';
  const redrawLocks = () => { const sig = lockSig(); if (sig !== lastSig) { lastSig = sig; drawBody(); } };
  const stopLocks = watchLocks((m) => { locks = m; redrawLocks(); });
  const lockTimer = window.setInterval(redrawLocks, 60_000);
  const stopProjects = watchProjects((projects) => { all = projects; const first = !gotProjects; gotProjects = true; if (first || !wrap.querySelector('table')) drawHead(); drawBody(); });
  return () => { closeFilter(); stopLocks(); clearInterval(lockTimer); stopFields(); stopLayout(); stopProjects(); };
}
