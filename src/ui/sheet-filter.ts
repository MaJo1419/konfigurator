import { esc } from './dom';

/** 0.097: Text für leere Zellen in der Filterliste */
export const EMPTY = '(Leer)';

/** Werte einer Spalte für die Filterliste: eindeutig, sortiert (Zahlen nach Wert, leer unten). */
export function filterValues<T>(rows: T[], text: (r: T) => string, raw: (r: T) => string | number | undefined, keep?: Set<string>): string[] {
  const map = new Map<string, string | number | undefined>();
  for (const r of rows) { const t = text(r) || EMPTY; if (!map.has(t)) map.set(t, raw(r)); }
  for (const t of keep ?? []) if (!map.has(t)) map.set(t, undefined);
  return [...map.entries()].sort(([ta, va], [tb, vb]) => {
    if (ta === EMPTY || tb === EMPTY) return ta === tb ? 0 : ta === EMPTY ? 1 : -1;
    return typeof va === 'number' && typeof vb === 'number' ? va - vb : ta.localeCompare(tb, 'de', { numeric: true });
  }).map(([t]) => t);
}

/** Zwei Zellwerte vergleichen (leere Zellen immer unten, Zahlen nach Wert, Text natürlich sortiert). */
export function compareCells(va: string | number | undefined, vb: string | number | undefined, dir: 1 | -1): number {
  const ea = va === undefined || va === '', eb = vb === undefined || vb === '';
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
  const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'de', { numeric: true });
  return r * dir;
}

let pop: HTMLElement | null = null;
let popCleanup: (() => void) | null = null;

/** Offenes Filter-Menü schließen (z. B. beim Neuzeichnen oder Verlassen der Seite). */
export function closeSheetFilter(): void { popCleanup?.(); popCleanup = null; pop?.remove(); pop = null; }

/**
 * 0.097 / 0.198: Filter-Menü wie in Excel unter einem Spaltenkopf: sortieren, Werte suchen, Werte an-/abhaken.
 * onApply bekommt die angehakten Werte – oder undefined, wenn alles angehakt ist (= kein Filter).
 */
export function openSheetFilter(opts: {
  btn: HTMLElement;
  id: string;
  label: string;
  num?: boolean;
  /** alle Werte (schon sortiert), die die anderen Filter durchlassen */
  values: string[];
  /** aktiver Filter dieser Spalte */
  current?: Set<string>;
  onSort: (dir: 1 | -1) => void;
  onApply: (sel: Set<string> | undefined) => void;
}): void {
  const { btn, id, values, current } = opts;
  const wasOpen = pop?.dataset.col === id && document.body.contains(pop);
  closeSheetFilter();
  if (wasOpen) return;
  const checked = new Set(current ?? values);

  pop = document.createElement('div');
  pop.className = 'filter-pop';
  pop.dataset.col = id;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `${opts.label} filtern`);
  pop.innerHTML = `
    <div class="fp-sort">
      <button type="button" class="btn" data-fp="asc">${opts.num ? '1 → 9' : 'A → Z'} sortieren</button>
      <button type="button" class="btn" data-fp="desc">${opts.num ? '9 → 1' : 'Z → A'} sortieren</button>
    </div>
    <input type="search" data-fp-q placeholder="Werte suchen …" autocomplete="off" />
    <div class="fp-list" data-fp-list></div>
    <div class="fp-foot">
      <button type="button" class="btn" data-fp="reset" ${current ? '' : 'disabled'}>Filter löschen</button>
      <span class="grow"></span>
      <button type="button" class="btn" data-fp="cancel">Abbrechen</button>
      <button type="button" class="btn accent" data-fp="ok">OK</button>
    </div>`;
  document.body.appendChild(pop);
  const me = pop;
  const list = me.querySelector<HTMLElement>('[data-fp-list]')!;
  const q = me.querySelector<HTMLInputElement>('[data-fp-q]')!;
  const okBtn = me.querySelector<HTMLButtonElement>('[data-fp="ok"]')!;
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
    for (const v of (t ? visible() : (current ?? values))) checked.add(v);
    drawList();
  });
  const apply = () => {
    const t = q.value.trim();
    const sel = t ? new Set(visible().filter((v) => checked.has(v))) : checked;
    closeSheetFilter();
    opts.onApply(!t && values.every((v) => sel.has(v)) ? undefined : new Set(sel));
  };
  me.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-fp]');
    if (!b) return;
    const act = b.dataset.fp;
    if (act === 'asc' || act === 'desc') { closeSheetFilter(); opts.onSort(act === 'asc' ? 1 : -1); }
    else if (act === 'reset') { closeSheetFilter(); opts.onApply(undefined); }
    else if (act === 'cancel') closeSheetFilter();
    else if (act === 'ok') apply();
  });
  me.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeSheetFilter(); btn.focus(); }
    if (e.key === 'Enter' && !okBtn.disabled) { e.preventDefault(); apply(); }
  });
  drawList();

  // unter dem Spaltenkopf anzeigen, aber immer im Bildschirm halten
  const place = () => {
    if (pop !== me) return;
    const r = btn.getBoundingClientRect();
    const w = me.offsetWidth, h = me.offsetHeight;
    const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
    let top = r.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, window.innerHeight - h - 8);
    me.style.left = `${left}px`; me.style.top = `${top}px`;
  };
  place();
  const outside = (e: PointerEvent) => {
    const t = e.target as Node;
    if (pop === me && !me.contains(t) && !btn.contains(t)) closeSheetFilter();
  };
  const onScroll = (e: Event) => { if (pop === me && !me.contains(e.target as Node)) place(); };
  const timer = setTimeout(() => document.addEventListener('pointerdown', outside), 0);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', onScroll, true);
  popCleanup = () => {
    clearTimeout(timer);
    document.removeEventListener('pointerdown', outside);
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', onScroll, true);
  };
  if (matchMedia('(pointer: fine)').matches) q.focus();
}
