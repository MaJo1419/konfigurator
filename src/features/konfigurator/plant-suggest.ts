import type { LineFieldDef, LineInfo, Project } from '@/domain/catalog';
import { resolveLineLayout, type LineLayout } from '@/domain/line-layout';
import { critValue, matchCriteria, rankProjects, type MatchCriterion, type MatchResult } from '@/domain/plant-match';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';
import { closeSheetFilter, compareCells, EMPTY, filterValues, openSheetFilter } from '@/ui/sheet-filter';

const COUNT_KEY = 'konfigurator.vorschlag-anzahl';
const fmt = (v: string | number | undefined, unit?: string) =>
  v === undefined || v === '' ? '' : typeof v === 'number' ? `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}` : v;

/** Spalte der Vorschlagstabelle */
interface Col { id: string; label: string; num?: boolean; get: (r: MatchResult) => string | number | undefined; text: (r: MatchResult) => string }

/**
 * 0.306 Anlagen-Vorschlag (Basti 2026-11-26): die am besten passenden Bestandsanlagen zur neuen Anlage.
 * Beste oben, Punkte „x von y“, Zellen grün (passt) / rot (weicht ab), Hinweise; Anzahl einstellbar,
 * jede Spalte filter- und sortierbar wie in Excel. Zeile antippen + Übernehmen → `onPick`; „Leer anlegen“ → `onEmpty`.
 */
export function openPlantSuggest(o: {
  name: string;
  line: LineInfo;
  projects: Project[];
  fields: LineFieldDef[];
  layout: LineLayout | null;
  onPick: (p: Project) => Promise<void>;
  onEmpty: () => Promise<void>;
  onBack: () => void;
}): void {
  const entries = resolveLineLayout(o.layout, o.fields).flatMap((e) => (e.kind === 'field' ? [{ item: e.item, field: e.field }] : []));
  const crits = matchCriteria(entries);
  const ranked = rankProjects(o.projects, o.line, crits);
  let count = 5;
  try { const n = Number(localStorage.getItem(COUNT_KEY)); if (n >= 1) count = Math.min(50, Math.round(n)); } catch { /* egal */ }
  let picked: string | null = null;
  let sort: { id: string; dir: 1 | -1 } | null = null;
  const filters: Record<string, Set<string>> = {};
  let action: 'pick' | 'empty' | 'back' = 'pick';
  let backOnClose = true;

  const cellOf = (r: MatchResult, c: MatchCriterion) => r.cells.find((x) => x.key === c.key);
  const cols: Col[] = [
    { id: '_rank', label: 'Rang', num: true, get: (r) => ranked.indexOf(r) + 1, text: (r) => String(ranked.indexOf(r) + 1) },
    { id: '_name', label: 'Anlage', get: (r) => r.project.line?.layout?.trim() || r.project.name, text: (r) => r.project.line?.layout?.trim() || r.project.name },
    { id: '_score', label: 'Treffer', num: true, get: (r) => (r.max ? r.score / r.max : 0), text: (r) => `${r.hits} von ${r.total}` },
    ...crits.map((c): Col => ({
      id: c.key, label: c.label, num: c.num,
      get: (r) => critValue(c, r.project.line),
      text: (r) => String(fmt(critValue(c, r.project.line), c.unit)),
    })),
  ];
  const valueOf = (c: Col, r: MatchResult) => c.text(r) || EMPTY;
  const passes = (r: MatchResult, skip?: string) => cols.every((c) => c.id === skip || !filters[c.id] || filters[c.id].has(valueOf(c, r)));

  const wantRow = crits.map((c) => {
    const v = critValue(c, o.line);
    return `<span class="ps-want${v === undefined ? ' open' : ''}"><b>${esc(c.label)}</b> ${esc(v === undefined ? 'offen' : String(fmt(v, c.unit)))}</span>`;
  }).join('');

  const dlg = openDialog({
    title: `Passende Anlagen für „${o.name}“`,
    wide: true,
    large: true,
    submitLabel: 'Übernehmen',
    body: `
      <div class="ps">
        <div class="ps-top">
          <label class="ps-count">Treffer anzeigen <input type="number" min="1" max="50" step="1" value="${count}" data-ps-count /></label>
          <span class="muted small grow" data-ps-info></span>
          <button type="button" class="btn" data-ps="clear" hidden>✕ Filter löschen</button>
          <button type="button" class="btn" data-ps="back">← Werte ändern</button>
          <button type="button" class="btn" data-ps="empty" title="Ohne Vorlage anlegen – mit leerer Linie starten">Leer anlegen</button>
        </div>
        <div class="ps-wants"><span class="muted small">Neue Anlage:</span> ${wantRow || '<span class="muted small">Keine Werte eingetragen.</span>'}</div>
        <div class="sheet-wrap ps-wrap" data-ps-wrap></div>
        <div class="ps-hints" data-ps-hints></div>
        <p class="muted small">Zeile antippen = auswählen, dann <b>Übernehmen</b> (oder Doppelklick). Die Anlage wird mit allen Positionen kopiert, aber mit den Werten der <b>neuen</b> Anlage. Was an Max Holz, Min Holz oder Geschwindigkeit hängt (z. B. Rollenanzahl über die Vorkonfiguration), rechnet beim Öffnen neu, die Maschinen dahinter rücken nach.
          <span class="ps-leg ok">grün</span> = passt, <span class="ps-leg bad">rot</span> = weicht ab, grau = bei der neuen Anlage offen (zählt nicht). Spaltenname = sortieren, <b>▾</b> = filtern (z. B. nur WWR).</p>
      </div>`,
    onSubmit: async () => {
      closeSheetFilter();
      if (action === 'empty') { backOnClose = false; await o.onEmpty(); return; }
      const r = ranked.find((x) => x.project.id === picked);
      if (!r) throw new Error('Bitte zuerst eine Anlage in der Tabelle antippen.');
      backOnClose = false;
      await o.onPick(r.project);
    },
    onClose: () => { closeSheetFilter(); if (backOnClose && action === 'back') o.onBack(); },
  });
  const form = dlg.querySelector('form')!;
  const wrap = dlg.querySelector<HTMLElement>('[data-ps-wrap]')!;
  const info = dlg.querySelector<HTMLElement>('[data-ps-info]')!;
  const hintsEl = dlg.querySelector<HTMLElement>('[data-ps-hints]')!;
  const clearBtn = dlg.querySelector<HTMLButtonElement>('[data-ps="clear"]')!;
  const countIn = dlg.querySelector<HTMLInputElement>('[data-ps-count]')!;

  const visible = () => {
    const rows = ranked.filter((r) => passes(r));
    if (sort) { const c = cols.find((x) => x.id === sort!.id); if (c) rows.sort((a, b) => compareCells(c.get(a), c.get(b), sort!.dir)); }
    return rows.slice(0, count);
  };

  function draw() {
    if (!ranked.length) {
      wrap.innerHTML = `<p class="muted ps-none">${o.projects.length ? 'Keine Bestandsanlage hat Werte in den Kriterien.' : 'Noch keine Anlagen vorhanden.'} Lege die Anlage leer an – sie dient später selbst als Vorlage.</p>`;
      info.textContent = '';
      return;
    }
    const rows = visible();
    const all = ranked.filter((r) => passes(r)).length;
    info.textContent = `${rows.length} von ${all}${all !== ranked.length ? ` (gefiltert aus ${ranked.length})` : ''} Anlage(n) · ${crits.length} Kriterien`;
    clearBtn.hidden = !Object.keys(filters).length && !sort;
    if (picked && !rows.some((r) => r.project.id === picked)) picked = null;
    const arrow = (c: Col) => (sort?.id === c.id ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
    const head = cols.map((c) => `<th class="${c.num ? 'num' : ''}${filters[c.id] ? ' filtered' : ''}"><div class="th-in">
      <button type="button" class="th-sort" data-sort="${esc(c.id)}">${esc(c.label)}${arrow(c)}</button>
      <button type="button" class="th-filter" data-filter="${esc(c.id)}" aria-label="${esc(c.label)} filtern">${filters[c.id] ? '⏷' : '▾'}</button></div></th>`).join('');
    const body = rows.map((r) => {
      const pct = r.max ? Math.round((r.score / r.max) * 100) : 0;
      const tds = cols.map((c) => {
        if (c.id === '_score') return `<td class="num ps-score"><span class="ps-bar"><i style="width:${pct}%"></i></span> <b>${r.hits} von ${r.total}</b>${r.max !== r.total ? ` <span class="muted small">(${r.score}/${r.max} P.)</span>` : ''}</td>`;
        const crit = crits.find((x) => x.key === c.id);
        const cell = crit && cellOf(r, crit);
        const cls = cell ? (cell.state === 'ok' ? ' ok' : cell.state === 'bad' ? ' bad' : ' skip') : '';
        return `<td class="${c.num ? 'num' : ''}${cls}"${cell?.hint ? ` title="${esc(cell.hint)}"` : ''}>${esc(c.text(r) || (cell?.state === 'bad' ? '–' : ''))}</td>`;
      }).join('');
      const on = picked === r.project.id;
      // Hinweise je Anlage in einer schmalen Zeile darunter (Basti: was bei Abweichungen zu beachten ist)
      const sub = `<tr data-pick="${esc(r.project.id)}" class="ps-sub${on ? ' picked' : ''}"><td colspan="${cols.length}">${r.hints.length
        ? `<span class="ps-sub-ic" aria-hidden="true">⚠</span> ${r.hints.map((h) => esc(h)).join(' <span class="muted">·</span> ')}`
        : '<span class="ps-ok-text">✓ passt in allen Punkten</span>'}</td></tr>`;
      return `<tr data-pick="${esc(r.project.id)}" tabindex="0" class="ps-main${on ? ' picked' : ''}" aria-selected="${on}">${tds}</tr>${sub}`;
    }).join('') || `<tr><td class="empty" colspan="${cols.length}">Keine Anlage passt zum Filter.</td></tr>`;
    wrap.innerHTML = `<table class="sheet ps-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    const sel = ranked.find((r) => r.project.id === picked);
    hintsEl.innerHTML = sel ? `<b>${esc(sel.project.name)}</b>: ${sel.hints.length ? `<ul>${sel.hints.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : 'passt in allen Punkten.'}
      <a href="#/anlage?id=${encodeURIComponent(sel.project.id)}&modus=lesen" target="_blank" rel="noopener">👁 Vorlage ansehen (neuer Tab, nur lesen)</a>` : '';
  }

  dlg.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const ps = t.closest<HTMLElement>('[data-ps]')?.dataset.ps;
    if (ps === 'empty') { action = 'empty'; form.requestSubmit(); action = 'pick'; return; }
    if (ps === 'back') { action = 'back'; dlg.querySelector<HTMLButtonElement>('[data-close]')?.click(); return; }
    if (ps === 'clear') { for (const k of Object.keys(filters)) delete filters[k]; sort = null; draw(); return; }
    const s = t.closest<HTMLElement>('[data-sort]')?.dataset.sort;
    if (s) { sort = sort?.id === s ? { id: s, dir: (sort.dir * -1) as 1 | -1 } : { id: s, dir: s === '_score' ? -1 : 1 }; draw(); return; }
    const fb = t.closest<HTMLElement>('[data-filter]');
    if (fb) { openFilter(fb); return; }
    const tr = t.closest<HTMLElement>('tr[data-pick]');
    if (tr) { picked = tr.dataset.pick!; draw(); }
  });
  dlg.addEventListener('dblclick', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-pick]');
    if (tr) { picked = tr.dataset.pick!; form.requestSubmit(); }
  });
  wrap.addEventListener('keydown', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-pick]');
    if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); picked = tr.dataset.pick!; draw(); wrap.querySelector<HTMLElement>(`tr[data-pick="${CSS.escape(picked)}"]`)?.focus(); }
  });
  countIn.addEventListener('input', () => {
    const n = Math.round(Number(countIn.value));
    if (!(n >= 1)) return;
    count = Math.min(50, n);
    try { localStorage.setItem(COUNT_KEY, String(count)); } catch { /* egal */ }
    draw();
  });

  function openFilter(btn: HTMLElement) {
    const id = btn.dataset.filter!;
    const c = cols.find((x) => x.id === id);
    if (!c) return;
    const base = ranked.filter((r) => passes(r, id));
    openSheetFilter({
      btn, id, label: c.label, num: c.num,
      values: filterValues(base, (r) => c.text(r), (r) => c.get(r), filters[id]),
      current: filters[id],
      onSort: (dir) => { sort = { id, dir }; draw(); },
      onApply: (sel) => { if (sel) filters[id] = sel; else delete filters[id]; draw(); },
    });
    // das Filter-Menü muss im Fenster liegen, sonst ist es hinter dem Fenster versteckt
    const pop = document.body.querySelector<HTMLElement>(':scope > .filter-pop');
    if (pop) dlg.append(pop);
  }

  draw();
  // beste Anlage gleich vorauswählen
  if (ranked.length) { picked = visible()[0]?.project.id ?? null; draw(); }
}
