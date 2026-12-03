/**
 * 0.383 (Basti): Radialmenü selbst zusammenstellen.
 * Links alle Funktionen (Suche, nach Gruppen), rechts der Ring als Vorschau – genau so, wie er später aussieht.
 *  - Funktion von links in den Ring ziehen (Maus; am Touch lange drücken, dann ziehen) oder antippen = hinten anhängen
 *  - im Ring Knöpfe herumziehen = Reihenfolge; aus dem Ring herausziehen oder ✕ = entfernen
 *  - 2 bis 10 Knöpfe, „Standard“ stellt die bisherigen 8 wieder her. Gemerkt je Browser.
 */
import { esc, toast } from '@/ui/dom';
import { UI_ICONS } from '@/ui/icons';
import { GROUP_LABEL, GROUP_ORDER, RADIAL_DEFAULT, RADIAL_MAX, RADIAL_MIN, type PlantFn } from './plant-functions';

/** wie im echten Radialmenü */
const R0 = 92, R8 = 108, B = 58;
/** Mitte der Vorschau */
const C = 170;

export function openRadialConfig(o: { fns: PlantFn[]; current: string[]; onSave(ids: string[] | null): void }): void {
  document.querySelector('.rcfg-back')?.remove();
  const byId = new Map(o.fns.map((f) => [f.id, f]));
  let sel = o.current.filter((id) => byId.has(id));
  let query = '';

  const back = document.createElement('div');
  back.className = 'rcfg-back';
  back.innerHTML = `
    <div class="rcfg" role="dialog" aria-modal="true" aria-labelledby="rcfg-h">
      <header class="rcfg-head">
        <span class="rcfg-hic" aria-hidden="true">${UI_ICONS.gear}</span>
        <h3 id="rcfg-h">Radialmenü anpassen</h3>
        <span class="rcfg-count" data-count></span>
        <span class="spacer"></span>
        <button type="button" class="icon-btn" data-x title="Schließen ohne Speichern (Esc)" aria-label="Schließen">${UI_ICONS.close}</button>
      </header>
      <div class="rcfg-body">
        <aside class="rcfg-side">
          <input type="search" data-q placeholder="Funktion suchen" aria-label="Funktion suchen" autocomplete="off" />
          <div class="rcfg-list" data-list role="list"></div>
        </aside>
        <div class="rcfg-stage">
          <div class="rcfg-ring" data-ring aria-label="Vorschau Radialmenü"></div>
          <p class="rcfg-hint muted small" data-hint></p>
        </div>
      </div>
      <footer class="rcfg-foot">
        <button type="button" class="btn ghost" data-reset title="Wieder die 8 Knöpfe wie am Anfang">Standard wiederherstellen</button>
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-cancel>Abbrechen</button>
        <button type="button" class="btn primary" data-save>Speichern</button>
      </footer>
    </div>`;
  document.body.append(back);
  const $ = <T extends HTMLElement>(q: string) => back.querySelector<T>(q)!;
  const listEl = $('[data-list]'), ringEl = $('[data-ring]'), hintEl = $('[data-hint]');
  const touchHint = window.matchMedia('(hover: none)').matches;

  // ── Ziehen ──
  interface Drag { id: string; fromRing: boolean; ghost: HTMLElement; idx: number; out: boolean }
  let drag: Drag | null = null;

  function renderList() {
    const q = query.trim().toLowerCase();
    const full = sel.length >= RADIAL_MAX;
    listEl.innerHTML = GROUP_ORDER.map((g) => {
      const fns = o.fns.filter((f) => f.group === g && (!q || f.label.toLowerCase().includes(q)));
      if (!fns.length) return '';
      return `<div class="rcfg-group">${esc(GROUP_LABEL[g])}</div>` + fns.map((f) => {
        const on = sel.includes(f.id);
        return `<button type="button" class="rcfg-row${on ? ' on' : ''}" role="listitem" data-fn-row="${esc(f.id)}" data-rad-id="${esc(f.id)}"
          ${!on && full ? 'aria-disabled="true"' : ''} title="${on ? 'Im Ring – antippen entfernt' : full ? `Ring ist voll (${RADIAL_MAX})` : 'Antippen hängt an, oder in den Ring ziehen'}">
          <span class="rcfg-ic">${f.icon}</span><span class="rcfg-lbl">${esc(f.label)}</span><span class="rcfg-state" aria-hidden="true">${on ? '✓' : '＋'}</span></button>`;
      }).join('');
    }).join('') || '<p class="muted small rcfg-none">Nichts gefunden.</p>';
  }

  /** Ring-Liste, wie sie gerade gezeigt wird (beim Ziehen mit Platzhalter) */
  function shownRing(): (string | null)[] {
    if (!drag || drag.idx < 0) return sel;
    const base = sel.filter((id) => id !== drag!.id);
    const l: (string | null)[] = [...base];
    l.splice(Math.min(drag.idx, base.length), 0, null);
    return l;
  }
  function renderRing() {
    const l = shownRing();
    const n = Math.max(l.length, 1);
    const R = n > 6 ? R8 : R0;
    ringEl.innerHTML = `<span class="rcfg-disc" aria-hidden="true" style="--rr:${R + B / 2 + 14}px"></span>
      <span class="rcfg-center" aria-hidden="true">Q</span>
      ${l.map((id, i) => {
        const a = (i / n) * Math.PI * 2;
        const x = C + Math.sin(a) * R, y = C - Math.cos(a) * R;
        if (id === null) {
          const f = byId.get(drag!.id)!;
          return `<span class="rcfg-slot ph" data-rad-id="${esc(f.id)}" style="left:${x}px;top:${y}px">${f.icon}</span>`;
        }
        const f = byId.get(id)!;
        const dragging = drag?.fromRing && drag.id === id;
        return `<div class="rcfg-slot${dragging ? ' gone' : ''}" data-ring-id="${esc(id)}" data-rad-id="${esc(id)}" style="left:${x}px;top:${y}px" title="${esc(f.label)} – ziehen = verschieben, herausziehen = entfernen">
          ${f.icon}<span class="rcfg-num">${i < 10 ? (i + 1) % 10 : ''}</span>
          <button type="button" class="rcfg-del" data-del="${esc(id)}" title="${esc(f.label)} entfernen" aria-label="${esc(f.label)} entfernen">${UI_ICONS.close}</button>
          <span class="rcfg-slbl">${esc(f.label)}</span></div>`;
      }).join('')}
      ${!l.length ? '<span class="rcfg-empty muted small">Funktionen hierher ziehen</span>' : ''}`;
  }
  function renderMeta() {
    $('[data-count]').textContent = `${sel.length} von ${RADIAL_MAX} Knöpfen`;
    $<HTMLButtonElement>('[data-save]').disabled = sel.length < RADIAL_MIN;
    hintEl.textContent = drag
      ? drag.out ? (drag.fromRing ? 'Loslassen = aus dem Ring entfernen' : 'In den Ring ziehen') : 'Loslassen = hier einsetzen'
      : sel.length < RADIAL_MIN ? `Mindestens ${RADIAL_MIN} Knöpfe auswählen`
        : touchHint ? 'Antippen hängt an · lange drücken und ziehen = einsetzen/verschieben · ✕ entfernt'
          : 'Von links in den Ring ziehen oder antippen · im Ring ziehen = Reihenfolge · ✕ oder herausziehen = entfernen';
  }
  function render() { renderList(); renderRing(); renderMeta(); }

  function add(id: string, at = sel.length) {
    if (sel.includes(id)) return;
    if (sel.length >= RADIAL_MAX) { toast(`Höchstens ${RADIAL_MAX} Knöpfe – erst einen entfernen`); return; }
    sel = [...sel.slice(0, at), id, ...sel.slice(at)];
  }
  function remove(id: string) { sel = sel.filter((x) => x !== id); }

  /** Platz im Ring unter dem Zeiger (-1 = außerhalb) */
  function slotAt(px: number, py: number): number {
    const r = ringEl.getBoundingClientRect();
    // Mitte aus der echten Lage (am Handy ist der Ring verkleinert)
    const dx = px - (r.left + r.width / 2), dy = py - (r.top + r.height / 2);
    const n0 = sel.filter((id) => id !== drag?.id).length + 1;
    const R = n0 > 6 ? R8 : R0;
    if (Math.hypot(dx, dy) > R + B + 10) return -1;
    const a = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
    return Math.round(a / (Math.PI * 2 / n0)) % n0;
  }

  function startDrag(id: string, fromRing: boolean, x: number, y: number) {
    if (!fromRing && !sel.includes(id) && sel.length >= RADIAL_MAX) { toast(`Höchstens ${RADIAL_MAX} Knöpfe – erst einen entfernen`); return; }
    const f = byId.get(id)!;
    const ghost = document.createElement('div');
    ghost.className = 'rcfg-ghost';
    ghost.dataset.radId = id;
    ghost.innerHTML = f.icon;
    back.append(ghost);
    drag = { id, fromRing: fromRing || sel.includes(id), ghost, idx: -1, out: true };
    back.classList.add('dragging');
    moveDrag(x, y);
  }
  function moveDrag(x: number, y: number) {
    if (!drag) return;
    drag.ghost.style.transform = `translate(${x - 26}px, ${y - 26}px)`;
    const idx = slotAt(x, y);
    drag.out = idx < 0;
    drag.ghost.classList.toggle('del', drag.out && drag.fromRing);
    if (idx !== drag.idx) { drag.idx = idx; renderRing(); }
    renderMeta();
  }
  function endDrag(cancel = false) {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.ghost.remove();
    back.classList.remove('dragging');
    if (!cancel) {
      if (d.idx >= 0) { remove(d.id); add(d.id, d.idx); }
      else if (d.fromRing && sel.length > 0) remove(d.id);
    }
    render();
  }

  // Zeiger: erst ab etwas Weg ziehen (Maus) bzw. nach langem Drücken (Touch, sonst scrollt die Liste)
  let press: { id: string; fromRing: boolean; x: number; y: number; touch: boolean; timer: number } | null = null;
  /** nach dem Ziehen kein Klick hinterher (sonst würde z. B. die Zeile gleich wieder entfernt) */
  let suppressClick = false;
  const cancelPress = () => { if (press) clearTimeout(press.timer); press = null; };
  back.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    suppressClick = false;
    const t = e.target as HTMLElement;
    if (t.closest('[data-del]')) return;
    const row = t.closest<HTMLElement>('[data-fn-row]'), slot = t.closest<HTMLElement>('[data-ring-id]');
    const id = row?.dataset.fnRow ?? slot?.dataset.ringId;
    if (!id) return;
    const touch = e.pointerType !== 'mouse';
    // Maus: kein Text markieren beim Ziehen
    if (!touch) e.preventDefault();
    press = { id, fromRing: !!slot, x: e.clientX, y: e.clientY, touch, timer: 0 };
    // im Ring sofort ziehbar (dort wird nicht gescrollt), in der Liste am Touch erst nach langem Drücken
    if (touch && row) press.timer = window.setTimeout(() => { if (press) { navigator.vibrate?.(15); startDrag(press.id, press.fromRing, press.x, press.y); suppressClick = true; } }, 330);
  });
  const onMove = (e: PointerEvent) => {
    if (drag) { e.preventDefault(); moveDrag(e.clientX, e.clientY); return; }
    if (!press) return;
    const far = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6;
    if (!far) return;
    if (press.touch && !press.fromRing) { cancelPress(); return; } // Liste scrollt
    const p = press;
    cancelPress();
    suppressClick = true;
    startDrag(p.id, p.fromRing, e.clientX, e.clientY);
  };
  const onUp = () => { cancelPress(); if (drag) endDrag(); };
  const onCancel = () => { cancelPress(); if (drag) endDrag(true); };
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  // Touch: während des Ziehens nicht scrollen
  const noScroll = (e: TouchEvent) => { if (drag) e.preventDefault(); };
  back.addEventListener('touchmove', noScroll, { passive: false });

  back.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (suppressClick) { suppressClick = false; return; }
    const del = t.closest<HTMLElement>('[data-del]');
    if (del) { remove(del.dataset.del!); render(); return; }
    const row = t.closest<HTMLElement>('[data-fn-row]');
    if (row) {
      const id = row.dataset.fnRow!;
      if (sel.includes(id)) remove(id); else add(id);
      render();
      return;
    }
    if (t.closest('[data-reset]')) { sel = RADIAL_DEFAULT.filter((id) => byId.has(id)); render(); return; }
    if (t.closest('[data-x]') || t.closest('[data-cancel]') || t === back) { close(); return; }
    if (t.closest('[data-save]')) {
      if (sel.length < RADIAL_MIN) return;
      const same = sel.length === RADIAL_DEFAULT.length && sel.every((id, i) => id === RADIAL_DEFAULT[i]);
      o.onSave(same ? null : [...sel]);
      close();
      toast('Radialmenü gespeichert');
    }
  });
  $<HTMLInputElement>('[data-q]').addEventListener('input', (e) => { query = (e.target as HTMLInputElement).value; renderList(); });
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (drag) endDrag(true); else close();
  };
  document.addEventListener('keydown', onKey, true);

  function close() {
    cancelPress();
    drag?.ghost.remove(); drag = null;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    document.removeEventListener('keydown', onKey, true);
    back.remove();
  }

  render();
  requestAnimationFrame(() => back.classList.add('show'));
  if (!touchHint) $<HTMLInputElement>('[data-q]').focus();
}
