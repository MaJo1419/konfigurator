import { errorText } from '@/core/errors';
import { saveColors, watchColors } from '@/data/catalog-repo';
import { cleanColors, DEFAULT_COLORS, type NamedColor } from '@/domain/colors';
import { esc, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

let stopWatch: (() => void) | null = null;
export function stopColorsTab(): void { stopWatch?.(); stopWatch = null; }

/**
 * 0.335 (Basti): Standardfarben für alle Farbfelder im Programm – Farbe + Name, Reihenfolge per Ziehen.
 * Eigene Farben einer Anlage bleiben in der Anlage und ändern diese Liste nicht.
 */
export function renderColorsTab(panel: HTMLElement): void {
  stopWatch?.();
  let list: NamedColor[] = [];
  let saved = '';
  let loaded = false;
  const dirty = () => JSON.stringify(cleanColors(list)) !== saved;

  const draw = () => {
    panel.innerHTML = `
      <div class="toolbar">
        <p class="muted grow">Diese Farben stehen überall zur Auswahl, wo man eine Farbe einstellt (Bereiche, Zeichnung, Hintergründe …).
          Eigene Farben, die in einer Anlage angelegt werden, gelten nur in dieser Anlage und ändern diese Liste nicht.</p>
        <button type="button" class="btn" data-col-act="add">+ Farbe</button>
        <button type="button" class="btn" data-col-act="reset" title="Wieder die 12 eingebauten Farben">↺ Standard</button>
        <button type="button" class="btn accent" data-col-act="save"${dirty() ? '' : ' disabled'}>Speichern</button>
      </div>
      ${loaded ? '' : '<p class="muted">Farben werden geladen …</p>'}
      <div class="col-list" data-col-list>
        ${list.map((x, i) => `<div class="card col-row" data-i="${i}">
          ${dragHandleHtml(`Farbe ${esc(x.name || x.c)} verschieben`)}
          <input type="color" data-col-c value="${esc(x.c)}" aria-label="Farbe" title="Farbe ändern" />
          <code class="muted">${esc(x.c)}</code>
          <input type="text" class="grow" data-col-name value="${esc(x.name)}" maxlength="40" placeholder="Name, z. B. Blau" aria-label="Name" />
          <button type="button" class="icon-btn" data-col-act="del" title="Farbe entfernen" aria-label="Farbe entfernen">🗑</button>
        </div>`).join('')}
      </div>`;
    makeSortable(panel.querySelector<HTMLElement>('[data-col-list]')!, {
      item: '.col-row',
      onChange: (rows) => { list = rows.map((r) => list[Number(r.dataset.i)]); draw(); },
    });
  };
  const sync = () => { const b = panel.querySelector<HTMLButtonElement>('[data-col-act="save"]'); if (b) b.disabled = !dirty(); };

  panel.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i);
    if (!list[i]) return;
    if (t.matches('[data-col-c]')) { list[i] = { ...list[i], c: t.value.toLowerCase() }; const cd = t.nextElementSibling; if (cd) cd.textContent = t.value.toLowerCase(); }
    if (t.matches('[data-col-name]')) list[i] = { ...list[i], name: t.value };
    sync();
  });
  panel.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-col-act]');
    if (!b) return;
    const act = b.dataset.colAct;
    if (act === 'add') {
      const free = ['#2563eb', '#16a34a', '#dc2626', '#9333ea', '#ea580c', '#0891b2', '#64748b'].find((c) => !list.some((x) => x.c === c)) ?? '#888888';
      list = [...list, { c: free, name: '' }];
      draw();
      panel.querySelector<HTMLInputElement>('.col-row:last-child [data-col-name]')?.focus();
    } else if (act === 'del') {
      const i = Number(b.closest<HTMLElement>('[data-i]')?.dataset.i);
      list = list.filter((_, k) => k !== i);
      draw();
    } else if (act === 'reset') {
      list = DEFAULT_COLORS.map((x) => ({ ...x }));
      draw();
    } else if (act === 'save') {
      const clean = cleanColors(list);
      if (clean.length < list.length) toast('Doppelte Farben wurden zusammengefasst');
      b.disabled = true;
      try { await saveColors(clean); toast('Farben gespeichert'); } catch (err) { toast(`Nicht gespeichert: ${errorText(err)}`, 'err'); sync(); }
    }
  });

  const stop = watchColors((l) => {
    const fresh = l ?? DEFAULT_COLORS.map((x) => ({ ...x }));
    // ungespeicherte Änderungen nicht überschreiben
    if (loaded && dirty()) { saved = JSON.stringify(cleanColors(fresh)); sync(); return; }
    list = fresh.map((x) => ({ ...x }));
    saved = JSON.stringify(cleanColors(list));
    loaded = true;
    draw();
  }, (err) => { panel.innerHTML = `<p class="err">Farben konnten nicht geladen werden: ${esc(err.message)}</p>`; });
  stopWatch = stop;
  draw();
}
