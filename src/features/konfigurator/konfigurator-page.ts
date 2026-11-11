import { createProject, deleteProject, saveProject, watchProjects } from '@/data/projects-repo';
import { watchLineFields, watchLineLayout } from '@/data/catalog-repo';
import { navigate } from '@/core/router';
import type { LineFieldDef, Project } from '@/domain/catalog';
import { layoutFields, type LineLayout } from '@/domain/line-layout';
import { lineKinds, openLineDialog } from './line-info';
import { esc, onAction } from '@/ui/dom';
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

/** Spalten = Linien-Felder in der Reihenfolge des Layouts (0.085) + Positionen + geändert */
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
    <div class="sheet-wrap" data-wrap><p class="muted">Wird geladen …</p></div>
    <p class="muted small">Spaltenkopf anklicken = sortieren (nochmal = umgekehrt). In der Zeile darunter filtern. Zeile anklicken = Anlage öffnen. Die Spalten und ihre Reihenfolge legt der Admin unter <b>Linien-Infos</b> fest.</p>`;
  const wrap = main.querySelector<HTMLElement>('[data-wrap]')!;
  const count = main.querySelector<HTMLElement>('[data-count]')!;

  let all: Project[] = [];
  let fields: LineFieldDef[] = [];
  let layout: LineLayout | null = null;
  let cols: Col[] = columns([], null);
  let gotProjects = false;
  const filters: Record<string, string> = {};
  let sort: { id: string; dir: 1 | -1 } = { id: '_upd', dir: -1 };
  try { const s = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null'); if (s?.id) sort = s; } catch { /* egal */ }

  onAction(main, {
    // 0.072: neue Anlage = gleich die Linien-Infos ausfüllen
    // 0.086: die Anlage wird angelegt, sobald ein Name da ist; danach speichert jede Eingabe automatisch
    new: () => {
      let created: Project | null = null;
      openLineDialog({
        title: 'Neue Anlage – Linien-Infos',
        value: { name: '', line: {} },
        kinds: lineKinds(all),
        fields,
        layout,
        note: 'Die Anlage wird angelegt, sobald ein Name eingetragen ist. Mit <b>Fertig</b> geht es in die Anlage. Alles lässt sich später über <b>ℹ Linien-Infos</b> ändern.',
        onSave: async ({ name, line }) => {
          if (!created) created = await createProject(name, line);
          else { created = { ...created, name, line }; await saveProject(created); }
        },
        onClose: () => { if (created) navigate(`/anlage?id=${created.id}`); },
      });
    },
    open: (el) => navigate(`/anlage?id=${el.dataset.id}`),
    del: (el) => { if (confirm('Anlage wirklich löschen?')) void deleteProject(el.dataset.id!); },
    sort: (el) => {
      const id = el.dataset.col!;
      sort = sort.id === id ? { id, dir: (sort.dir * -1) as 1 | -1 } : { id, dir: 1 };
      try { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); } catch { /* egal */ }
      drawHead(); drawBody();
    },
  });

  /** Kopf (Überschriften + Filterzeile) nur neu bauen, wenn sich die Spalten ändern – sonst verliert das Filterfeld den Fokus */
  const drawHead = () => {
    if (!gotProjects) return;
    if (!wrap.querySelector('table')) {
      wrap.innerHTML = '<table class="sheet"><thead></thead><tbody></tbody></table>';
      wrap.querySelector('thead')!.addEventListener('input', (e) => {
        const t = e.target as HTMLInputElement;
        if (t.dataset.filter) { filters[t.dataset.filter] = t.value; drawBody(); }
      });
    }
    const arrow = (c: Col) => (sort.id === c.id ? (sort.dir === 1 ? ' ▲' : ' ▼') : '');
    wrap.querySelector('thead')!.innerHTML = `
      <tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}${c.id === 'name' ? ' first' : ''}" aria-sort="${sort.id === c.id ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}">
        <button type="button" data-action="sort" data-col="${esc(c.id)}">${esc(c.label)}${c.unit ? ` <span class="unit">${esc(c.unit)}</span>` : ''}${arrow(c)}</button></th>`).join('')}<th class="act"></th></tr>
      <tr class="filters">${cols.map((c) => `<th class="${c.id === 'name' ? 'first' : ''}"><input data-filter="${esc(c.id)}" value="${esc(filters[c.id] ?? '')}" placeholder="Filter" size="4" aria-label="${esc(c.label)} filtern" autocomplete="off" /></th>`).join('')}<th class="act"></th></tr>`;
  };

  const drawBody = () => {
    const body = wrap.querySelector('tbody');
    if (!body) return;
    const active = cols.filter((c) => filters[c.id]?.trim());
    const rows = all.filter((p) => active.every((c) => cellText(c, p).toLowerCase().includes(filters[c.id].trim().toLowerCase())));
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
      </tr>`).join('') || `<tr><td class="empty" colspan="${cols.length + 1}">${all.length ? 'Keine Anlage passt zum Filter.' : 'Noch keine Anlagen. Lege oben eine neue an.'}</td></tr>`;
  };

  // Tastatur: Enter auf einer Zeile öffnet die Anlage
  wrap.addEventListener('keydown', (e) => {
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-id]');
    if (e.key === 'Enter' && tr && e.target === tr) navigate(`/anlage?id=${tr.dataset.id}`);
  });

  const stopFields = watchLineFields((f) => { fields = f; cols = columns(f, layout); drawHead(); drawBody(); });
  const stopLayout = watchLineLayout((l) => { layout = l; cols = columns(fields, l); drawHead(); drawBody(); });
  const stopProjects = watchProjects((projects) => { all = projects; const first = !gotProjects; gotProjects = true; if (first || !wrap.querySelector('table')) drawHead(); drawBody(); });
  return () => { stopFields(); stopLayout(); stopProjects(); };
}
