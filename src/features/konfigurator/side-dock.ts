/**
 * 0.297 (Basti): Seitenfenster neu – schmale Icon-Leiste am Rand, die Fenster schweben als abgerundete Karten
 * über dem 3D (das 3D wird nicht mehr verschoben).
 *  - Maus darüber: Fenster fährt heraus und klappt beim Verlassen wieder ein (wie bisher)
 *  - Antippen/Klicken: Fenster bleibt offen, bis man das Icon noch einmal antippt, ✕ drückt oder Esc
 * Ersetzt die Laschen „Positionen“ und „Kapa / Animation“ und das Anheften 📌 (0.049/0.172).
 *
 * 0.299 (Basti): mehrere Karten gleichzeitig offen (liegen nebeneinander) und jede Karte lässt sich mit ⧉
 * auf ein eigenes Fenster abdocken – z. B. auf den zweiten Bildschirm. Fenster zu = Karte dockt wieder an.
 */
import { UI_ICONS } from '@/ui/icons';
import { esc, toast } from '@/ui/dom';
import { popout, type Popout } from '@/ui/popout';

export interface DockItem {
  id: string;
  label: string;
  icon: string;
  /** das Fenster (section.plant-pos) */
  el: HTMLElement;
  /** gerade beschäftigt (Eingabe, Menü, Ziehen) – dann nicht von selbst einklappen */
  busy?(): boolean;
  /** abgedockt: Ereignisse, die sonst weiter oben im Hauptfenster abgehört werden, im neuen Fenster anbinden */
  bridge?(doc: Document): (() => void) | void;
  /** Breite des eigenen Fensters beim ersten Abdocken */
  popWidth?: number;
}

export interface SideDock {
  add(item: DockItem): void;
  remove(id: string): void;
  /** Fenster öffnen (null = alle angedockten zu); 'hover' klappt beim Verlassen wieder ein, 'stay' bleibt */
  open(id: string | null, mode?: 'hover' | 'stay'): void;
  /** eine Karte einklappen */
  close(id: string): void;
  /** zuletzt geöffnete Karte einklappen (Esc); false = keine offen */
  closeLast(): boolean;
  /** wie Antippen des Icons */
  toggle(id: string): void;
  /** zuletzt geöffnete, sichtbare Karte (angedockt) */
  current(): string | null;
  /** offen – angedockt oder auf eigenem Fenster */
  isOpen(id: string): boolean;
  /** auf eigenem Fenster */
  isOut(id: string): boolean;
  undock(id: string): void;
  redock(id: string): void;
  setBadge(id: string, text: string): void;
  /** Leiste auf die andere Seite */
  flip(): void;
  dispose(): void;
}

const SIDE_KEY = 'konfigurator.seitenleiste-seite', OPEN_KEY = 'konfigurator.seitenleiste-offen';
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
/** schmaler Bildschirm (Handy): Fenster deckt fast alles ab – nur eine Karte zur Zeit, Tippen daneben klappt ein */
const narrowMq = () => window.matchMedia('(max-width: 700px)').matches;
const GAP = 12;

export function createSideDock(host: HTMLElement, onOpen?: (id: string) => void): SideDock {
  const rail = document.createElement('nav');
  rail.className = 'side-rail';
  rail.setAttribute('aria-label', 'Seitenfenster');
  host.append(rail);
  const items = new Map<string, DockItem>();
  // Seite: neu gemerkt, sonst wie früher die Positionen
  let side: 'left' | 'right' = (lsGet(SIDE_KEY) ?? lsGet('konfigurator.positionen-seite')) === 'left' ? 'left' : 'right';
  /** fest offene Karten in der Reihenfolge des Öffnens (die erste sitzt an der Leiste) */
  let stay: string[] = [];
  /** per Maus kurz gezeigte Karte */
  let peek: string | null = null;
  /** abgedockt auf eigenem Fenster */
  const out = new Map<string, { p: Popout; unbind?: () => void }>();
  /** beim Laden wieder öffnen: zuletzt offen gelassene; früher angeheftete Positionen (Standard) zählen als offen */
  let raw = lsGet(OPEN_KEY);
  if (raw === null) {
    const pin = lsGet('konfigurator.positionen-angeheftet');
    raw = (pin === null ? lsGet('konfigurator.positionen-offen') !== '0' : pin === '1') ? 'pos' : '';
  }
  const wanted = new Set(window.innerWidth <= 900 ? [] : raw.split(',').filter(Boolean));
  let openTimer = 0, closeTimer = 0;
  const over = new Set<string>();

  const btnOf = (id: string) => rail.querySelector<HTMLButtonElement>(`[data-rail="${CSS.escape(id)}"]`);
  const remember = () => lsSet(OPEN_KEY, [...stay, ...out.keys()].join(','));
  function layout() {
    rail.classList.toggle('left', side === 'left');
    for (const it of items.values()) it.el.classList.toggle('left', side === 'left' && !out.has(it.id));
    host.classList.toggle('rail-left', side === 'left');
    host.classList.toggle('rail-right', side === 'right');
    host.querySelectorAll<HTMLElement>('[data-dock-flip]').forEach((b) => {
      b.textContent = side === 'right' ? '⇤' : '⇥';
      b.title = side === 'right' ? 'Leiste links andocken' : 'Leiste rechts andocken';
      b.setAttribute('aria-label', b.title);
    });
    paint();
  }
  /** sichtbare Karten am Rand, in Reihenfolge */
  const shown = () => {
    const l = stay.filter((id) => items.has(id) && !out.has(id));
    if (peek && !l.includes(peek) && items.has(peek) && !out.has(peek)) l.push(peek);
    return l;
  };
  function paint() {
    const vis = shown();
    let shift = 0;
    for (const [id, it] of items) {
      const isOut = out.has(id);
      const on = vis.includes(id);
      if (!isOut) {
        it.el.classList.toggle('open', on);
        it.el.classList.toggle('stay', on && stay.includes(id));
      }
      const b = btnOf(id);
      b?.setAttribute('aria-pressed', String(on || isOut));
      b?.setAttribute('aria-expanded', String(on));
      b?.classList.toggle('out', isOut);
      if (b) b.title = isOut ? `${it.label} – liegt auf eigenem Fenster. Klicken holt es nach vorn`
        : `${it.label} – Maus darüber zeigt kurz, Klicken lässt offen`;
    }
    // nebeneinander: jede weitere Karte rückt um die Breite der vorigen weiter ins Bild
    for (const id of vis) {
      const el = items.get(id)!.el;
      el.style.setProperty('--dock-shift', `${shift}px`);
      shift += el.offsetWidth + GAP;
    }
    host.style.setProperty('--dock-used', `${Math.max(0, shift - GAP)}px`);
    host.classList.toggle('dock-open', vis.length > 0);
  }
  function open(id: string | null, m: 'hover' | 'stay' = 'stay') {
    clearTimeout(openTimer); clearTimeout(closeTimer);
    if (id === null) { stay = []; peek = null; remember(); paint(); return; }
    const it = items.get(id);
    if (!it) return;
    if (out.has(id)) { out.get(id)!.p.focus(); return; }
    const was = shown().includes(id);
    if (m === 'stay') {
      if (peek === id) peek = null;
      if (!stay.includes(id)) stay.push(id);
      if (narrowMq()) { stay = [id]; peek = null; }
      remember();
    } else if (!stay.includes(id)) peek = id;
    if (!was) onOpen?.(id);
    paint();
  }
  function close(id: string) {
    if (peek === id) peek = null;
    stay = stay.filter((x) => x !== id);
    remember();
    paint();
  }
  const busyOf = (id: string | null) => {
    const it = id ? items.get(id) : undefined;
    if (!it) return false;
    const a = it.el.ownerDocument.activeElement;
    const typing = !!a?.matches('input, textarea, select') && it.el.contains(a);
    return over.size > 0 || typing || !!it.busy?.();
  };
  function closeLater(ms = 450) {
    clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      if (!peek) return;
      if (busyOf(peek)) closeLater(400); else close(peek);
    }, ms);
  }
  function toggle(id: string) {
    if (out.has(id)) out.get(id)!.p.focus();
    else if (stay.includes(id)) close(id);
    else open(id, 'stay');
  }

  function undock(id: string) {
    const it = items.get(id);
    if (!it || out.has(id)) return;
    peek = peek === id ? null : peek;
    stay = stay.filter((x) => x !== id);
    over.delete('el:' + id);
    it.el.classList.remove('docked', 'left');
    it.el.classList.add('undocked', 'open', 'stay');
    it.el.style.removeProperty('--dock-shift');
    let unbind: (() => void) | undefined;
    const p = popout({
      key: id, title: `${it.label} – Anlagen-Konfigurator`, el: it.el, wrapClass: 'plant plant-undocked',
      width: it.popWidth, slot: out.size,
      onOpened: (doc) => {
        const offs = [it.bridge?.(doc)].filter((f): f is () => void => typeof f === 'function');
        unbind = () => offs.forEach((f) => f());
        return undefined;
      },
      onClosed: () => {
        try { unbind?.(); } catch { /* egal */ }
        out.delete(id);
        if (!items.has(id)) return; // Karte gibt es nicht mehr (z. B. Animation beendet)
        it.el.classList.remove('undocked');
        it.el.classList.add('docked');
        undockBtns(it.el, false);
        // Fenster zu = wieder angedockt und offen
        if (!disposed) { layout(); open(id, 'stay'); }
      },
    });
    if (!p) {
      it.el.classList.remove('undocked');
      it.el.classList.add('docked');
      toast('Der Browser hat das neue Fenster blockiert. Bitte oben in der Adresszeile „Pop-ups zulassen“ wählen und noch einmal ⧉ drücken.', 'err');
      open(id, 'stay');
      return;
    }
    out.set(id, { p, unbind: () => unbind?.() });
    undockBtns(it.el, true);
    remember();
    paint();
  }
  function redock(id: string) { out.get(id)?.p.close(); }
  /** Knopf ⧉ zeigt „abdocken“ bzw. im eigenen Fenster „wieder andocken“ */
  function undockBtns(el: HTMLElement, isOut: boolean) {
    el.querySelectorAll<HTMLElement>('[data-dock-undock]').forEach((b) => {
      b.title = isOut ? 'Wieder ans Hauptfenster andocken (oder einfach dieses Fenster schließen)' : 'Auf eigenes Fenster abdocken – z. B. auf den zweiten Bildschirm ziehen';
      b.setAttribute('aria-label', isOut ? 'Wieder andocken' : 'Abdocken');
      b.setAttribute('aria-pressed', String(isOut));
    });
  }

  let lastPointer = 'mouse';
  function add(it: DockItem) {
    items.get(it.id)?.el.classList.remove('docked');
    items.set(it.id, it);
    it.el.classList.add('docked');
    undockBtns(it.el, false);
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
        if (shown().includes(id) || out.has(id)) return;
        clearTimeout(openTimer);
        openTimer = window.setTimeout(() => open(id, 'hover'), 140);
      });
      b.addEventListener('pointerleave', (e) => {
        if (e.pointerType !== 'mouse') return;
        over.delete('btn:' + id);
        clearTimeout(openTimer);
        if (peek) closeLater();
      });
      b.addEventListener('click', () => {
        // mit der Maus ist die Karte durchs Darüberfahren oft schon offen – Klick lässt sie dann offen
        if (lastPointer === 'mouse' && peek === id) open(id, 'stay');
        else toggle(id);
      });
    }
    b.setAttribute('aria-label', it.label);
    b.innerHTML = `${it.icon}<b class="rail-badge" data-rail-badge hidden></b><i class="rail-out" aria-hidden="true">${UI_ICONS.window}</i><span class="rail-tip">${esc(it.label)}</span>`;
    it.el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !out.has(it.id)) { over.add('el:' + it.id); clearTimeout(closeTimer); } });
    it.el.addEventListener('pointerleave', (e) => {
      over.delete('el:' + it.id);
      if (e.pointerType !== 'mouse') return;
      if (peek === it.id) closeLater();
    });
    it.el.addEventListener('focusout', () => { if (peek === it.id) closeLater(); });
    it.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-dock-undock]')) { if (out.has(it.id)) redock(it.id); else undock(it.id); }
      else if (t.closest('[data-dock-close]')) { if (out.has(it.id)) redock(it.id); else close(it.id); }
      else if (t.closest('[data-dock-flip]')) flip();
      // in die Karte geklickt = man arbeitet darin → offen lassen
      else if (peek === it.id) open(it.id, 'stay');
    });
    if (wanted.has(it.id)) { wanted.delete(it.id); open(it.id, 'stay'); }
    layout();
  }
  function remove(id: string) {
    const it = items.get(id);
    if (!it) return;
    items.delete(id);
    out.get(id)?.p.close();
    it.el.classList.remove('docked', 'open', 'stay', 'undocked');
    btnOf(id)?.remove();
    if (peek === id) peek = null;
    stay = stay.filter((x) => x !== id);
    paint();
  }
  function flip() {
    side = side === 'right' ? 'left' : 'right';
    lsSet(SIDE_KEY, side);
    layout();
  }
  /** Tippen daneben: kurz gezeigte Karte (Maus) oder auf dem Handy klappt ein */
  const onDocDown = (e: PointerEvent) => {
    if (!peek && !(narrowMq() && stay.length)) return;
    const t = e.target as HTMLElement;
    if (t.closest('.side-rail, .plant-pos.docked, .anim-ctrl, [data-area-pop], dialog, .radial')) return;
    if (narrowMq()) open(null);
    else if (peek) close(peek);
  };
  document.addEventListener('pointerdown', onDocDown, true);
  // Breite der Karten kann sich ändern (Fensterbreite, Bereiche in der Liste) → Abstände nachziehen
  const onResize = () => paint();
  window.addEventListener('resize', onResize);
  let disposed = false;
  layout();
  return {
    add, remove, open, close, toggle, flip, undock, redock,
    closeLast() {
      const vis = shown();
      const last = peek && vis.includes(peek) ? peek : vis[vis.length - 1];
      if (!last) return false;
      close(last);
      return true;
    },
    current: () => { const v = shown(); return v[v.length - 1] ?? null; },
    isOpen: (id) => shown().includes(id) || out.has(id),
    isOut: (id) => out.has(id),
    setBadge(id, text) {
      const el = btnOf(id)?.querySelector<HTMLElement>('[data-rail-badge]');
      if (!el) return;
      el.textContent = text;
      el.hidden = !text;
    },
    dispose() {
      disposed = true;
      clearTimeout(openTimer); clearTimeout(closeTimer);
      for (const { p } of [...out.values()]) p.close();
      document.removeEventListener('pointerdown', onDocDown, true);
      window.removeEventListener('resize', onResize);
      rail.remove();
    },
  };
}

/** Kopf-Knöpfe einer Karte: abdocken, Seite wechseln, schließen */
export const dockHeadButtons = () =>
  `<button type="button" class="icon-btn dock-undock" data-dock-undock aria-pressed="false">${UI_ICONS.window}</button><button type="button" class="icon-btn dock-flip" data-dock-flip></button><button type="button" class="icon-btn dock-close" data-dock-close title="Schließen (Esc)" aria-label="Schließen">${UI_ICONS.close}</button>`;
