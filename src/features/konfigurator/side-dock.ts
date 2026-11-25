/**
 * 0.297 (Basti): Seitenfenster neu – schmale Icon-Leiste am Rand, die Fenster schweben als abgerundete Karten
 * über dem 3D (das 3D wird nicht mehr verschoben). Immer nur ein Fenster offen.
 *  - Maus darüber: Fenster fährt heraus und klappt beim Verlassen wieder ein (wie bisher)
 *  - Antippen/Klicken: Fenster bleibt offen, bis man das Icon noch einmal antippt, ✕ drückt oder Esc
 * Ersetzt die Laschen „Positionen“ und „Kapa / Animation“ und das Anheften 📌 (0.049/0.172).
 */
import { UI_ICONS } from '@/ui/icons';
import { esc } from '@/ui/dom';

export interface DockItem {
  id: string;
  label: string;
  icon: string;
  /** das Fenster (section.plant-pos) */
  el: HTMLElement;
  /** gerade beschäftigt (Eingabe, Menü, Ziehen) – dann nicht von selbst einklappen */
  busy?(): boolean;
}

export interface SideDock {
  add(item: DockItem): void;
  remove(id: string): void;
  /** Fenster öffnen (null = alle zu); 'hover' klappt beim Verlassen wieder ein, 'stay' bleibt */
  open(id: string | null, mode?: 'hover' | 'stay'): void;
  /** wie Antippen des Icons */
  toggle(id: string): void;
  current(): string | null;
  setBadge(id: string, text: string): void;
  /** Leiste auf die andere Seite */
  flip(): void;
  dispose(): void;
}

const SIDE_KEY = 'konfigurator.seitenleiste-seite', OPEN_KEY = 'konfigurator.seitenleiste-offen';
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
/** schmaler Bildschirm (Handy): Fenster deckt fast alles ab – Tippen daneben klappt es ein */
const narrowMq = () => window.matchMedia('(max-width: 700px)').matches;

export function createSideDock(host: HTMLElement, onOpen?: (id: string) => void): SideDock {
  const rail = document.createElement('nav');
  rail.className = 'side-rail';
  rail.setAttribute('aria-label', 'Seitenfenster');
  host.append(rail);
  const items = new Map<string, DockItem>();
  // Seite: neu gemerkt, sonst wie früher die Positionen
  let side: 'left' | 'right' = (lsGet(SIDE_KEY) ?? lsGet('konfigurator.positionen-seite')) === 'left' ? 'left' : 'right';
  let cur: string | null = null, mode: 'hover' | 'stay' = 'hover';
  /** beim Laden wieder öffnen: zuletzt offen gelassen; früher angeheftete Positionen (Standard) zählen als offen */
  let wanted: string | null = lsGet(OPEN_KEY);
  if (wanted === null) {
    const pin = lsGet('konfigurator.positionen-angeheftet');
    wanted = (pin === null ? lsGet('konfigurator.positionen-offen') !== '0' : pin === '1') ? 'pos' : '';
  }
  if (window.innerWidth <= 900) wanted = '';
  let openTimer = 0, closeTimer = 0;
  const over = new Set<string>();

  const btnOf = (id: string) => rail.querySelector<HTMLButtonElement>(`[data-rail="${CSS.escape(id)}"]`);
  function layout() {
    rail.classList.toggle('left', side === 'left');
    for (const it of items.values()) it.el.classList.toggle('left', side === 'left');
    host.classList.toggle('rail-left', side === 'left');
    host.classList.toggle('rail-right', side === 'right');
    host.querySelectorAll<HTMLElement>('[data-dock-flip]').forEach((b) => {
      b.textContent = side === 'right' ? '⇤' : '⇥';
      b.title = side === 'right' ? 'Leiste links andocken' : 'Leiste rechts andocken';
      b.setAttribute('aria-label', b.title);
    });
  }
  function paint() {
    for (const [id, it] of items) {
      const on = id === cur;
      it.el.classList.toggle('open', on);
      it.el.classList.toggle('stay', on && mode === 'stay');
      const b = btnOf(id);
      b?.setAttribute('aria-pressed', String(on));
      b?.setAttribute('aria-expanded', String(on));
    }
    host.classList.toggle('dock-open', !!cur);
  }
  function open(id: string | null, m: 'hover' | 'stay' = 'stay') {
    clearTimeout(openTimer); clearTimeout(closeTimer);
    if (id && !items.has(id)) id = null;
    const was = cur;
    cur = id; mode = m;
    if (id && id !== was) onOpen?.(id);
    if (m === 'stay' || !id) lsSet(OPEN_KEY, id ?? '');
    paint();
  }
  const busyNow = () => {
    const it = cur ? items.get(cur) : undefined;
    if (!it) return false;
    const a = document.activeElement;
    const typing = !!a?.matches('input, textarea, select') && it.el.contains(a);
    return over.size > 0 || typing || !!it.busy?.();
  };
  function closeLater(ms = 450) {
    clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      if (!cur || mode !== 'hover') return;
      if (busyNow()) closeLater(400); else open(null);
    }, ms);
  }
  function toggle(id: string) {
    if (cur === id && mode === 'stay') open(null);
    else open(id, 'stay');
  }

  let lastPointer = 'mouse';
  function add(it: DockItem) {
    items.get(it.id)?.el.classList.remove('docked');
    items.set(it.id, it);
    it.el.classList.add('docked');
    let b = btnOf(it.id);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'rail-btn';
      b.dataset.rail = it.id;
      rail.append(b);
      const id = it.id;
      b.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; });
      b.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        over.add('btn:' + id);
        clearTimeout(closeTimer);
        if (cur === id) return;
        // eine schon fest geöffnete Karte nicht durch bloßes Darüberfahren wechseln
        if (cur && mode === 'stay') return;
        clearTimeout(openTimer);
        openTimer = window.setTimeout(() => open(id, 'hover'), 140);
      });
      b.addEventListener('pointerleave', (e) => {
        if (e.pointerType !== 'mouse') return;
        over.delete('btn:' + id);
        clearTimeout(openTimer);
        if (cur && mode === 'hover') closeLater();
      });
      b.addEventListener('click', () => {
        // mit der Maus ist die Karte durchs Darüberfahren oft schon offen – Klick lässt sie dann offen
        if (lastPointer === 'mouse' && cur === id && mode === 'hover') open(id, 'stay');
        else toggle(id);
      });
    }
    b.title = `${it.label} – Maus darüber zeigt kurz, Klicken lässt offen`;
    b.setAttribute('aria-label', it.label);
    b.innerHTML = `${it.icon}<b class="rail-badge" data-rail-badge hidden></b><span class="rail-tip">${esc(it.label)}</span>`;
    it.el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { over.add('el:' + it.id); clearTimeout(closeTimer); } });
    it.el.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      over.delete('el:' + it.id);
      if (cur === it.id && mode === 'hover') closeLater();
    });
    it.el.addEventListener('focusout', () => { if (cur === it.id && mode === 'hover') closeLater(); });
    it.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-dock-close]')) open(null);
      else if (t.closest('[data-dock-flip]')) flip();
      // in die Karte geklickt = man arbeitet darin → offen lassen
      else if (cur === it.id && mode === 'hover') { mode = 'stay'; lsSet(OPEN_KEY, it.id); paint(); }
    });
    if (wanted === it.id) { wanted = null; open(it.id, 'stay'); }
    layout(); paint();
  }
  function remove(id: string) {
    const it = items.get(id);
    if (!it) return;
    items.delete(id);
    it.el.classList.remove('docked', 'open', 'stay');
    btnOf(id)?.remove();
    if (cur === id) { cur = null; paint(); }
  }
  function flip() {
    side = side === 'right' ? 'left' : 'right';
    lsSet(SIDE_KEY, side);
    layout();
  }
  /** Tippen daneben: kurz gezeigte Karte (Maus) oder auf dem Handy klappt ein */
  const onDocDown = (e: PointerEvent) => {
    if (!cur) return;
    const t = e.target as HTMLElement;
    if (t.closest('.side-rail, .plant-pos.docked, .anim-ctrl, [data-area-pop], dialog, .radial')) return;
    if (mode === 'hover' || narrowMq()) open(null);
  };
  document.addEventListener('pointerdown', onDocDown, true);
  layout();
  return {
    add, remove, open, toggle, flip,
    current: () => cur,
    setBadge(id, text) {
      const el = btnOf(id)?.querySelector<HTMLElement>('[data-rail-badge]');
      if (!el) return;
      el.textContent = text;
      el.hidden = !text;
    },
    dispose() {
      clearTimeout(openTimer); clearTimeout(closeTimer);
      document.removeEventListener('pointerdown', onDocDown, true);
      rail.remove();
    },
  };
}

/** Kopf-Knöpfe einer Karte: Seite wechseln + schließen */
export const dockHeadButtons = () =>
  `<button type="button" class="icon-btn" data-dock-flip></button><button type="button" class="icon-btn dock-close" data-dock-close title="Schließen (Esc)" aria-label="Schließen">${UI_ICONS.close}</button>`;
