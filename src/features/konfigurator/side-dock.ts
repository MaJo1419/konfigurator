/**
 * 0.297 (Basti): Seitenfenster – die Fenster schweben als abgerundete Karten über dem 3D (das 3D wird nicht verschoben).
 * Antippen/Klicken des Knopfs oben: Fenster bleibt offen, bis man ihn noch einmal antippt, ✕ drückt oder Esc.
 *
 * 0.299 (Basti): mehrere Karten gleichzeitig offen (liegen nebeneinander) und jede Karte lässt sich mit ⧉
 * auf ein eigenes Fenster abdocken – z. B. auf den zweiten Bildschirm. Fenster zu = Karte dockt wieder an.
 *
 * 0.401 (Basti): Funktionszentrale – EIN eigenes Fenster (zweiter Bildschirm, Vollbild möglich) mit ALLEN Karten als
 * Reiter oben; man schaltet zentral hin und her, das 3D im Hauptfenster ändert sich live. Die Karten werden wie beim
 * Abdocken nicht kopiert, sondern umgehängt. Nur der aktive Reiter gilt als „offen“ (Zaun zeichnen usw. wie bisher).
 * Knöpfe ohne Karte (Messen, Angebot …) stehen rechts in der Zentrale und wirken im Hauptfenster.
 * Fenster zu oder „Zurück“ = alles wieder im Hauptfenster wie vorher. Ohne Zentrale ändert sich nichts.
 *
 * 0.464 (Basti): die Icon-Seitenleiste am Rand ist weg (0.297–0.463). Karten öffnen über die Knopfleiste oben,
 * das Radialmenü, die Hilfe-Suche (Strg+K) und die Funktionszentrale. Mit ⇤/⇥ in der Karte wechseln sie die Seite.
 */
import { UI_ICONS } from '@/ui/icons';
import { esc, toast } from '@/ui/dom';
import { popout, type Popout } from '@/ui/popout';
import { setDialogDoc } from '@/ui/dialog';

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
  /** Fenster öffnen (null = alle angedockten zu) */
  open(id: string | null, mode?: 'stay'): void;
  /** eine Karte einklappen */
  close(id: string): void;
  /** zuletzt geöffnete Karte einklappen (Esc); false = keine offen */
  closeLast(): boolean;
  /**
   * 0.303 (Basti): Klick ins 3D – alle angedockten Karten zu, außer beschäftigten (Menü offen, Ziehen) und der,
   * in der gerade getippt wurde (`typingIn`). Abgedockte Karten (eigenes Fenster) bleiben offen.
   */
  closeIdle(typingIn?: Element | null): void;
  /** wie Antippen des Knopfs */
  toggle(id: string): void;
  /** zuletzt geöffnete, sichtbare Karte (angedockt) */
  current(): string | null;
  /** offen – angedockt oder auf eigenem Fenster */
  isOpen(id: string): boolean;
  /** auf eigenem Fenster */
  isOut(id: string): boolean;
  undock(id: string): void;
  redock(id: string): void;
  /** 0.401: Funktionszentrale öffnen bzw. nach vorn holen (offen = schließen, wenn `toggle`) */
  hub(toggle?: boolean): void;
  /** 0.401: Funktionszentrale offen */
  hubOpen(): boolean;
  /** Karten auf die andere Seite des 3D */
  flip(): void;
  /** 0.383: Knopf ohne Karte (führt `run` aus) – erscheint in der Funktionszentrale */
  addAction(a: DockAction): void;
  /** 0.383: Reihenfolge (Reiter und Knöpfe der Funktionszentrale), je Gruppe */
  setOrder(groups: string[][]): void;
  /** 0.383: an/aus und gesperrt der Knöpfe ohne Karte neu lesen */
  refresh(): void;
  dispose(): void;
}

export interface DockAction {
  id: string;
  label: string;
  icon: string;
  run(): void;
  on?(): boolean;
  disabled?(): boolean;
}

const SIDE_KEY = 'konfigurator.seitenleiste-seite', OPEN_KEY = 'konfigurator.seitenleiste-offen', OLD_POS_KEY = 'konfigurator.seitenleiste-stelle';
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
/** schmaler Bildschirm (Handy): Fenster deckt fast alles ab – nur eine Karte zur Zeit, Tippen daneben klappt ein */
const narrowMq = () => window.matchMedia('(max-width: 700px)').matches;
const GAP = 12;
const HUB_TAB_KEY = 'konfigurator.zentrale-reiter';

interface Hub {
  p: Popout | null;
  el: HTMLElement;
  stage: HTMLElement;
  tabs: HTMLElement;
  acts: HTMLElement;
  /** sichtbarer Reiter */
  active: string | null;
  /** Platzhalter im Hauptfenster je Karte (dorthin geht sie zurück) */
  marks: Map<string, Comment>;
  unbinds: Map<string, () => void>;
  doc: Document | null;
}

export function createSideDock(host: HTMLElement, onOpen?: (id: string) => void): SideDock {
  const items = new Map<string, DockItem>();
  // Seite der Karten: gemerkt; sonst wie die frühere Leiste (0.300 „Stelle“) bzw. die alten Positionen
  const oldPos = lsGet(OLD_POS_KEY);
  let side: 'left' | 'right' = (lsGet(SIDE_KEY) ?? (oldPos ? (oldPos.endsWith('l') ? 'left' : 'right') : lsGet('konfigurator.positionen-seite'))) === 'left' ? 'left' : 'right';
  const actions = new Map<string, DockAction>();
  let order: string[][] = [];
  /** offene Karten in der Reihenfolge des Öffnens (die erste sitzt am Rand) */
  let stay: string[] = [];
  /** abgedockt auf eigenem Fenster */
  const out = new Map<string, { p: Popout; unbind?: () => void }>();
  /** 0.401: Funktionszentrale (alle Karten in einem Fenster, Reiter oben) */
  let hub: Hub | null = null;
  const inHub = (id: string) => !!hub?.marks.has(id);
  /** beim Laden wieder öffnen: zuletzt offen gelassene; früher angeheftete Positionen (Standard) zählen als offen */
  let raw = lsGet(OPEN_KEY);
  if (raw === null) {
    const pin = lsGet('konfigurator.positionen-angeheftet');
    raw = (pin === null ? lsGet('konfigurator.positionen-offen') !== '0' : pin === '1') ? 'pos' : '';
  }
  const wanted = new Set(window.innerWidth <= 900 ? [] : raw.split(',').filter(Boolean));

  const remember = () => lsSet(OPEN_KEY, [...stay, ...out.keys()].join(','));
  function layout() {
    for (const it of items.values()) it.el.classList.toggle('left', side === 'left' && !out.has(it.id) && !inHub(it.id));
    host.classList.toggle('rail-left', side === 'left');
    host.classList.toggle('rail-right', side === 'right');
    host.querySelectorAll<HTMLElement>('[data-dock-flip]').forEach((b) => {
      b.textContent = side === 'right' ? '⇤' : '⇥';
      b.title = side === 'right' ? 'Fenster links anzeigen' : 'Fenster rechts anzeigen';
      b.setAttribute('aria-label', b.title);
    });
    paint();
  }
  /** sichtbare Karten am Rand, in Reihenfolge */
  const shown = () => stay.filter((id) => items.has(id) && !out.has(id) && !inHub(id));
  function paint() {
    const vis = shown();
    let shift = 0;
    for (const [id, it] of items) {
      if (inHub(id)) {
        const on = hub!.active === id;
        it.el.classList.toggle('open', on);
        it.el.classList.toggle('stay', on);
        it.el.classList.toggle('hub-on', on);
        continue;
      }
      if (!out.has(id)) {
        const on = vis.includes(id);
        it.el.classList.toggle('open', on);
        it.el.classList.toggle('stay', on);
      }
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
  function open(id: string | null) {
    if (id === null) { stay = []; remember(); paint(); return; }
    const it = items.get(id);
    if (!it) return;
    if (inHub(id)) { hubShow(id); return; }
    if (out.has(id)) { out.get(id)!.p.focus(); return; }
    const was = shown().includes(id);
    if (!stay.includes(id)) stay.push(id);
    if (narrowMq()) stay = [id];
    remember();
    if (!was) onOpen?.(id);
    paint();
  }
  function close(id: string) {
    stay = stay.filter((x) => x !== id);
    remember();
    paint();
  }
  function toggle(id: string) {
    if (inHub(id)) hubShow(id);
    else if (out.has(id)) out.get(id)!.p.focus();
    else if (stay.includes(id)) close(id);
    else open(id);
  }

  function undock(id: string) {
    const it = items.get(id);
    if (!it || out.has(id) || inHub(id)) return;
    stay = stay.filter((x) => x !== id);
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
        if (!disposed) { layout(); open(id); }
      },
    });
    if (!p) {
      it.el.classList.remove('undocked');
      it.el.classList.add('docked');
      toast('Der Browser hat das neue Fenster blockiert. Bitte oben in der Adresszeile „Pop-ups zulassen“ wählen und noch einmal ⧉ drücken.', 'err');
      open(id);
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

  // ── 0.401 (Basti): Funktionszentrale ──
  /** Karten in der Reihenfolge der Funktionsliste (setOrder), Unbekanntes hinten an */
  const ordered = () => {
    const ids = order.flat().filter((id) => items.has(id));
    for (const id of items.keys()) if (!ids.includes(id)) ids.push(id);
    return ids;
  };
  function hubIds(): string[] {
    const ids = ordered().filter((id) => inHub(id));
    for (const id of hub?.marks.keys() ?? []) if (!ids.includes(id)) ids.push(id);
    return ids;
  }
  function hubMove(it: DockItem) {
    if (!hub || hub.marks.has(it.id)) return;
    const mark = document.createComment(`zentrale: ${it.id}`);
    it.el.before(mark);
    hub.marks.set(it.id, mark);
    it.el.classList.remove('docked', 'left');
    it.el.classList.add('undocked', 'hub-card');
    it.el.style.removeProperty('--dock-shift');
    hub.stage.append(it.el);
    if (hub.doc) hubBridge(it, hub.doc);
    if (!hub.active) hub.active = it.id;
  }
  function hubBridge(it: DockItem, doc: Document) {
    if (!hub || !it.bridge) return;
    const off = it.bridge(doc);
    if (typeof off === 'function') hub.unbinds.set(it.id, off);
  }
  function hubBack(id: string) {
    if (!hub) return;
    const mark = hub.marks.get(id);
    const it = items.get(id);
    hub.marks.delete(id);
    try { hub.unbinds.get(id)?.(); } catch { /* egal */ }
    hub.unbinds.delete(id);
    if (!it) { mark?.remove(); return; }
    if (mark?.isConnected) mark.replaceWith(it.el); else { mark?.remove(); host.append(it.el); }
    it.el.classList.remove('undocked', 'hub-card', 'hub-on', 'open', 'stay');
    it.el.classList.add('docked');
  }
  function hubShow(id: string) {
    if (!hub || !inHub(id)) return;
    const was = hub.active;
    hub.active = id;
    lsSet(HUB_TAB_KEY, id);
    paint();
    hubRender();
    if (was !== id) onOpen?.(id);
    hub.p?.focus();
  }
  /** Reiter (Karten) und Knöpfe (ohne Karte) der Zentrale neu zeichnen */
  function hubRender() {
    if (!hub) return;
    const ids = hubIds();
    hub.tabs.innerHTML = ids.map((id, i) => {
      const it = items.get(id)!;
      const on = hub!.active === id;
      return `<button type="button" class="hub-tab${on ? ' on' : ''}" role="tab" aria-selected="${on}" data-hub-tab="${id}" data-rail="${id}" title="${esc(it.label)}${i < 9 ? ` (Alt+${i + 1})` : ''}">${it.icon}<span>${esc(it.label)}</span></button>`;
    }).join('');
    const acts: string[] = [];
    let last = '';
    for (const g of order) {
      const list = g.filter((id) => actions.has(id) && !items.has(id) && id !== 'hub');
      if (!list.length) continue;
      if (last) acts.push('<i class="hub-sep" aria-hidden="true"></i>');
      last = g[0];
      for (const id of list) { const a = actions.get(id)!; acts.push(`<button type="button" class="icon-btn hub-act" data-hub-act="${id}" data-rail="${id}" title="${esc(a.label)}" aria-label="${esc(a.label)}">${a.icon}</button>`); }
    }
    hub.acts.innerHTML = acts.join('');
    refresh();
    const d = hub.doc;
    if (d) d.title = `${hub.active ? `${items.get(hub.active)?.label ?? ''} · ` : ''}Funktionszentrale – Anlagen-Konfigurator`;
  }
  function openHub() {
    if (hub) { hub.p?.focus(); return; }
    // einzeln abgedockte Karten erst zurückholen – danach liegt alles in der Zentrale
    for (const id of [...out.keys()]) redock(id);
    const keepOpen = [...stay];
    stay = [];
    const el = document.createElement('div');
    el.className = 'hub';
    el.innerHTML = `<header class="hub-bar">
        <strong class="hub-title">${UI_ICONS.hub}<span>Funktionszentrale</span></strong>
        <nav class="hub-tabs" role="tablist" aria-label="Fenster"></nav>
        <div class="hub-acts" aria-label="Werkzeuge und Ausgabe"></div>
        <button type="button" class="icon-btn" data-hub-full title="Vollbild an/aus (F11 geht auch)" aria-label="Vollbild">${UI_ICONS.fullscreen}</button>
        <button type="button" class="btn hub-back" data-hub-close title="Zentrale schließen – alle Fenster wieder ins Hauptfenster">Zurück ins Hauptfenster</button>
      </header>
      <div class="hub-stage"></div>
      <p class="hub-empty" hidden>Noch keine Fenster da.</p>`;
    host.append(el);
    hub = { p: null, el, stage: el.querySelector('.hub-stage')!, tabs: el.querySelector('.hub-tabs')!, acts: el.querySelector('.hub-acts')!, active: null, marks: new Map(), unbinds: new Map(), doc: null };
    for (const id of ordered()) { const it = items.get(id); if (it) hubMove(it); }
    const want = lsGet(HUB_TAB_KEY) ?? '';
    // zuletzt gewählter Reiter, sonst die zuletzt offene Karte, sonst der erste
    hub.active = inHub(want) ? want : keepOpen.reverse().find((id) => inHub(id)) ?? hubIds()[0] ?? null;
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const tab = t.closest<HTMLElement>('[data-hub-tab]');
      if (tab) { hubShow(tab.dataset.hubTab!); return; }
      const act = t.closest<HTMLElement>('[data-hub-act]');
      if (act) { const a = actions.get(act.dataset.hubAct!); if (a && !a.disabled?.()) { a.run(); refresh(); } return; }
      if (t.closest('[data-hub-close]')) { closeHub(); return; }
      if (t.closest('[data-hub-full]')) {
        const d = el.ownerDocument;
        if (d.fullscreenElement) void d.exitFullscreen().catch(() => undefined);
        else void d.documentElement.requestFullscreen?.().catch(() => undefined);
      }
    });
    const p = popout({
      key: 'zentrale', title: 'Funktionszentrale – Anlagen-Konfigurator', el, wrapClass: 'plant plant-undocked plant-hub', full: true,
      onOpened: (doc) => {
        if (!hub) return undefined;
        hub.doc = doc;
        setDialogDoc(doc); // 0.403: Fenster (Einstellungen, Angebot, Export …) gehen in der Zentrale auf
        for (const id of hub.marks.keys()) { const it = items.get(id); if (it) hubBridge(it, doc); }
        // Alt+1 … Alt+9 = Reiter wechseln; Strg+Bild↑/↓ = vorheriger/nächster
        const onKey = (e: KeyboardEvent) => {
          if (!hub) return;
          const ids = hubIds();
          let to: string | undefined;
          if (e.altKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code)) to = ids[Number(e.code.slice(5)) - 1];
          else if (e.ctrlKey && (e.key === 'PageDown' || e.key === 'PageUp')) {
            const i = Math.max(0, ids.indexOf(hub.active ?? ''));
            to = ids[(i + (e.key === 'PageDown' ? 1 : ids.length - 1)) % ids.length];
          }
          if (!to) return;
          e.preventDefault();
          e.stopPropagation();
          hubShow(to);
        };
        const onFs = () => el.querySelector('[data-hub-full]')!.innerHTML = doc.fullscreenElement ? UI_ICONS.fullscreenExit : UI_ICONS.fullscreen;
        doc.addEventListener('keydown', onKey, true);
        doc.addEventListener('fullscreenchange', onFs);
        return () => { doc.removeEventListener('keydown', onKey, true); doc.removeEventListener('fullscreenchange', onFs); };
      },
      onClosed: () => {
        const h = hub;
        if (!h) return;
        setDialogDoc(null);
        for (const id of [...h.marks.keys()]) hubBack(id);
        hub = null;
        el.remove();
        if (disposed) return;
        layout();
        refresh();
        remember();
      },
    });
    if (!p) {
      for (const id of [...hub.marks.keys()]) hubBack(id);
      hub = null;
      el.remove();
      layout();
      toast('Der Browser hat das neue Fenster blockiert. Bitte oben in der Adresszeile „Pop-ups zulassen“ wählen und die Funktionszentrale noch einmal öffnen.', 'err');
      return;
    }
    hub.p = p;
    remember();
    paint();
    hubRender();
    if (hub.active) onOpen?.(hub.active);
  }
  function closeHub() { hub?.p?.close(); }

  /**
   * 0.314 (Basti: Ansichtswürfel kaputt): Karten werden nach dem Öffnen noch breiter (Inhalt kommt nach, Breite +60 px),
   * dann stimmte --dock-used nicht mehr und der Würfel rutschte halb unter die Karte. Bei jeder Größenänderung neu messen.
   */
  let lastW = '';
  const sizeObs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    const w = shown().map((id) => items.get(id)?.el.offsetWidth ?? 0).join(',');
    if (w !== lastW) { lastW = w; paint(); }
  });
  function add(it: DockItem) {
    if (inHub(it.id)) hubBack(it.id);
    const old = items.get(it.id)?.el;
    old?.classList.remove('docked');
    if (old) sizeObs?.unobserve(old);
    items.set(it.id, it);
    it.el.classList.add('docked');
    sizeObs?.observe(it.el);
    undockBtns(it.el, false);
    it.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-dock-undock]')) { if (out.has(it.id)) redock(it.id); else undock(it.id); }
      else if (t.closest('[data-dock-close]')) { if (out.has(it.id)) redock(it.id); else close(it.id); }
      else if (t.closest('[data-dock-flip]')) flip();
    });
    if (hub) { wanted.delete(it.id); hubMove(it); }
    else if (wanted.has(it.id)) { wanted.delete(it.id); open(it.id); }
    layout();
    hubRender();
  }
  function addAction(a: DockAction) {
    actions.set(a.id, a);
    hubRender();
  }
  function refresh() {
    hub?.acts.querySelectorAll<HTMLButtonElement>('[data-hub-act]').forEach((b) => {
      const a = actions.get(b.dataset.hubAct!);
      if (!a) return;
      const on = !!a.on?.(), dis = !!a.disabled?.();
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
      if (b.disabled !== dis) b.disabled = dis;
    });
  }
  function remove(id: string) {
    const it = items.get(id);
    if (!it) return;
    if (inHub(id)) hubBack(id);
    items.delete(id);
    out.get(id)?.p.close();
    it.el.classList.remove('docked', 'open', 'stay', 'undocked');
    stay = stay.filter((x) => x !== id);
    if (hub && hub.active === id) hub.active = hubIds()[0] ?? null;
    paint();
    hubRender();
  }
  /** Karten auf die andere Seite */
  function flip() {
    side = side === 'left' ? 'right' : 'left';
    lsSet(SIDE_KEY, side);
    layout();
  }

  /** Handy: Tippen neben die Karte klappt sie ein (Knopfleiste oben schaltet selbst um) */
  const onDocDown = (e: PointerEvent) => {
    if (!(narrowMq() && stay.length)) return;
    const t = e.target as HTMLElement;
    if (t.closest('.plant-top, .plant-pos.docked, .anim-ctrl, [data-area-pop], dialog, .radial')) return;
    open(null);
  };
  document.addEventListener('pointerdown', onDocDown, true);
  // Breite der Karten kann sich ändern (Fensterbreite, Bereiche in der Liste) → Abstände nachziehen
  const onResize = () => paint();
  window.addEventListener('resize', onResize);
  let disposed = false;
  layout();
  return {
    add, remove, open, close, toggle, flip, undock, redock, addAction, refresh,
    setOrder(groups) { order = groups; hubRender(); },
    closeIdle(typingIn) {
      const keep = (id: string) => {
        const it = items.get(id);
        return !!it && (!!it.busy?.() || (!!typingIn && it.el.contains(typingIn)));
      };
      if (!shown().length) return;
      stay = stay.filter((id) => out.has(id) || keep(id));
      remember();
      paint();
    },
    closeLast() {
      const vis = shown();
      const last = vis[vis.length - 1];
      if (!last) return false;
      close(last);
      return true;
    },
    current: () => { const v = shown(); return v[v.length - 1] ?? null; },
    isOpen: (id) => shown().includes(id) || out.has(id) || (!!hub && hub.active === id),
    isOut: (id) => out.has(id) || (!!hub && hub.active === id),
    hub(t) { if (hub && t) closeHub(); else openHub(); },
    hubOpen: () => !!hub,
    dispose() {
      disposed = true;
      sizeObs?.disconnect();
      for (const { p } of [...out.values()]) p.close();
      closeHub();
      document.removeEventListener('pointerdown', onDocDown, true);
      window.removeEventListener('resize', onResize);
    },
  };
}

/** Kopf-Knöpfe einer Karte: abdocken, Seite wechseln, schließen */
export const dockHeadButtons = () =>
  `<button type="button" class="icon-btn dock-undock" data-dock-undock aria-pressed="false">${UI_ICONS.window}</button><button type="button" class="icon-btn dock-flip" data-dock-flip></button><button type="button" class="icon-btn dock-close" data-dock-close title="Schließen (Esc)" aria-label="Schließen">${UI_ICONS.close}</button>`;
