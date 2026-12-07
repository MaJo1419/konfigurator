/**
 * 0.297 (Basti): Seitenfenster neu – schmale Icon-Leiste am Rand, die Fenster schweben als abgerundete Karten
 * über dem 3D (das 3D wird nicht mehr verschoben).
 *  - Maus darüber: Fenster fährt heraus und klappt beim Verlassen wieder ein (wie bisher)
 *  - Antippen/Klicken: Fenster bleibt offen, bis man das Icon noch einmal antippt, ✕ drückt oder Esc
 * Ersetzt die Laschen „Positionen“ und „Kapa / Animation“ und das Anheften 📌 (0.049/0.172).
 *
 * 0.299 (Basti): mehrere Karten gleichzeitig offen (liegen nebeneinander) und jede Karte lässt sich mit ⧉
 * auf ein eigenes Fenster abdocken – z. B. auf den zweiten Bildschirm. Fenster zu = Karte dockt wieder an.
 *
 * 0.300 (Basti): die Leiste kann an 6 Stellen stehen – in allen vier Ecken des 3D und jeweils mittig links/rechts.
 * Am Griff ⠿ ziehen (rastet an der nächsten Stelle ein, Zielmarken werden gezeigt) oder Griff antippen → Stelle wählen.
 * Karten öffnen immer auf der Seite der Leiste. Gemerkt je Browser.
 *
 * 0.383 (Basti): ALLE Funktionen auch hier – nicht nur Karten, sondern auch Knöpfe (Messen, Anzeige, Angebot …),
 * in Gruppen mit Trennstrich (Reihenfolge aus plant-functions.ts). Zu wenig Platz → die Leiste lässt sich scrollen;
 * der Name beim Darüberfahren ist darum ein eigenes schwebendes Schild (würde sonst abgeschnitten).
 *
 * 0.401 (Basti): Funktionszentrale – EIN eigenes Fenster (zweiter Bildschirm, Vollbild möglich) mit ALLEN Karten als
 * Reiter oben; man schaltet zentral hin und her, das 3D im Hauptfenster ändert sich live. Die Karten werden wie beim
 * Abdocken nicht kopiert, sondern umgehängt. Nur der aktive Reiter gilt als „offen“ (Zaun zeichnen usw. wie bisher).
 * Knöpfe ohne Karte (Messen, Angebot …) stehen rechts in der Zentrale und wirken im Hauptfenster.
 * Fenster zu oder „Zurück“ = alles wieder an der Seitenleiste wie vorher. Ohne Zentrale ändert sich nichts.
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
  /** Fenster öffnen (null = alle angedockten zu); 'hover' klappt beim Verlassen wieder ein, 'stay' bleibt */
  open(id: string | null, mode?: 'hover' | 'stay'): void;
  /** eine Karte einklappen */
  close(id: string): void;
  /** zuletzt geöffnete Karte einklappen (Esc); false = keine offen */
  closeLast(): boolean;
  /**
   * 0.303 (Basti): Klick ins 3D – alle angedockten Karten zu, außer beschäftigten (Menü offen, Ziehen) und der,
   * in der gerade getippt wurde (`typingIn`). Abgedockte Karten (eigenes Fenster) bleiben offen.
   */
  closeIdle(typingIn?: Element | null): void;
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
  /** 0.401: Funktionszentrale öffnen bzw. nach vorn holen (offen = schließen, wenn `toggle`) */
  hub(toggle?: boolean): void;
  /** 0.401: Funktionszentrale offen */
  hubOpen(): boolean;
  /** Leiste auf die andere Seite (gleiche Höhe) */
  flip(): void;
  /** 0.300: Leiste an eine der 6 Stellen setzen */
  setPos(p: RailPos): void;
  /** 0.383: Knopf ohne Karte (führt `run` aus). Hat später eine Karte dieselbe id, ersetzt die Karte den Knopf. */
  addAction(a: RailAction): void;
  /** 0.383: Reihenfolge der Knöpfe, je Gruppe (Trennstrich dazwischen) */
  setOrder(groups: string[][]): void;
  /** 0.383: an/aus und gesperrt der Knöpfe ohne Karte neu lesen */
  refresh(): void;
  dispose(): void;
}

export interface RailAction {
  id: string;
  label: string;
  icon: string;
  run(): void;
  on?(): boolean;
  disabled?(): boolean;
}

const SIDE_KEY = 'konfigurator.seitenleiste-seite', OPEN_KEY = 'konfigurator.seitenleiste-offen', POS_KEY = 'konfigurator.seitenleiste-stelle';
/** 0.300: Stelle der Leiste – t/m/b = oben/Mitte/unten, l/r = links/rechts */
export type RailPos = 'tl' | 'ml' | 'bl' | 'tr' | 'mr' | 'br';
const RAIL_POS: RailPos[] = ['tl', 'tr', 'ml', 'mr', 'bl', 'br'];
const POS_NAME: Record<RailPos, string> = { tl: 'oben links', ml: 'Mitte links', bl: 'unten links', tr: 'oben rechts', mr: 'Mitte rechts', br: 'unten rechts' };
const isPos = (v: unknown): v is RailPos => RAIL_POS.includes(v as RailPos);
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
  const rail = document.createElement('nav');
  rail.className = 'side-rail';
  rail.setAttribute('aria-label', 'Seitenfenster');
  host.append(rail);
  const items = new Map<string, DockItem>();
  // Stelle: neu gemerkt (0.300), sonst Seite wie 0.297–0.299 bzw. wie früher die Positionen – mittig
  const savedPos = lsGet(POS_KEY);
  let pos: RailPos = isPos(savedPos) ? savedPos
    : (lsGet(SIDE_KEY) ?? lsGet('konfigurator.positionen-seite')) === 'left' ? 'ml' : 'mr';
  let side: 'left' | 'right' = pos[1] === 'l' ? 'left' : 'right';
  // Griff zum Versetzen + Auswahl der Stelle
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'rail-grip';
  grip.innerHTML = `<svg viewBox="0 0 24 12" aria-hidden="true"><g fill="currentColor"><circle cx="6" cy="3" r="1.6"/><circle cx="12" cy="3" r="1.6"/><circle cx="18" cy="3" r="1.6"/><circle cx="6" cy="9" r="1.6"/><circle cx="12" cy="9" r="1.6"/><circle cx="18" cy="9" r="1.6"/></g></svg>`;
  grip.title = 'Leiste versetzen – ziehen oder antippen';
  grip.setAttribute('aria-label', 'Leiste versetzen');
  grip.setAttribute('aria-haspopup', 'true');
  // 0.383: Knöpfe in eigener Spalte, die scrollen kann; der Griff bleibt immer sichtbar
  const scroller = document.createElement('div');
  scroller.className = 'rail-scroll';
  rail.append(scroller, grip);
  const actions = new Map<string, RailAction>();
  let order: string[][] = [];
  // Name beim Darüberfahren: ein Schild für alle, schwebt neben der Leiste (wird beim Scrollen nicht abgeschnitten)
  const tip = document.createElement('div');
  tip.className = 'rail-tipf';
  tip.setAttribute('aria-hidden', 'true');
  document.body.append(tip);
  const hideTip = () => tip.classList.remove('show');
  const showTip = (b: HTMLElement) => {
    if (narrowMq() || host.classList.contains('dock-open') || host.classList.contains('rail-dragging')) return;
    tip.textContent = b.getAttribute('aria-label') ?? '';
    const r = b.getBoundingClientRect();
    tip.classList.toggle('left', side === 'left');
    tip.style.top = `${r.top + r.height / 2}px`;
    if (side === 'right') { tip.style.left = ''; tip.style.right = `${window.innerWidth - r.left + 12}px`; }
    else { tip.style.right = ''; tip.style.left = `${r.right + 12}px`; }
    tip.classList.add('show');
  };
  scroller.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = (e.target as HTMLElement).closest<HTMLElement>('.rail-btn');
    if (b) showTip(b); else hideTip();
  });
  scroller.addEventListener('pointerleave', hideTip);
  scroller.addEventListener('scroll', hideTip, { passive: true });
  scroller.addEventListener('click', hideTip);
  /** fest offene Karten in der Reihenfolge des Öffnens (die erste sitzt an der Leiste) */
  let stay: string[] = [];
  /** per Maus kurz gezeigte Karte */
  let peek: string | null = null;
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
  let openTimer = 0, closeTimer = 0;
  const over = new Set<string>();

  const btnOf = (id: string) => rail.querySelector<HTMLButtonElement>(`[data-rail="${CSS.escape(id)}"]`);
  const remember = () => lsSet(OPEN_KEY, [...stay, ...out.keys()].join(','));
  function layout() {
    side = pos[1] === 'l' ? 'left' : 'right';
    rail.dataset.pos = pos;
    host.dataset.railPos = pos;
    rail.classList.toggle('left', side === 'left');
    for (const it of items.values()) it.el.classList.toggle('left', side === 'left' && !out.has(it.id) && !inHub(it.id));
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
    const l = stay.filter((id) => items.has(id) && !out.has(id) && !inHub(id));
    if (peek && !l.includes(peek) && items.has(peek) && !out.has(peek) && !inHub(peek)) l.push(peek);
    return l;
  };
  function paint() {
    const vis = shown();
    let shift = 0;
    for (const [id, it] of items) {
      if (inHub(id)) {
        const on = hub!.active === id;
        it.el.classList.toggle('open', on);
        it.el.classList.toggle('stay', on);
        it.el.classList.toggle('hub-on', on);
        const b = btnOf(id);
        b?.setAttribute('aria-pressed', String(on));
        b?.setAttribute('aria-expanded', 'false');
        b?.classList.add('out');
        if (b) b.title = `${it.label} – in der Funktionszentrale. Klicken zeigt es dort`;
        continue;
      }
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
    if (inHub(id)) { hubShow(id); return; }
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
    if (inHub(id)) hubShow(id);
    else if (out.has(id)) out.get(id)!.p.focus();
    else if (stay.includes(id)) close(id);
    else open(id, 'stay');
  }

  function undock(id: string) {
    const it = items.get(id);
    if (!it || out.has(id) || inHub(id)) return;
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

  // ── 0.401 (Basti): Funktionszentrale ──
  /** Karten der Zentrale in der Reihenfolge der Leiste */
  function hubIds(): string[] {
    const ids = [...scroller.querySelectorAll<HTMLElement>('.rail-btn')].map((b) => b.dataset.rail!).filter((id) => inHub(id));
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
    btnOf(id)?.classList.remove('out');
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
    clearTimeout(openTimer); clearTimeout(closeTimer);
    const keepOpen = [...stay];
    stay = []; peek = null;
    const el = document.createElement('div');
    el.className = 'hub';
    el.innerHTML = `<header class="hub-bar">
        <strong class="hub-title">${UI_ICONS.hub}<span>Funktionszentrale</span></strong>
        <nav class="hub-tabs" role="tablist" aria-label="Fenster"></nav>
        <div class="hub-acts" aria-label="Werkzeuge und Ausgabe"></div>
        <button type="button" class="icon-btn" data-hub-full title="Vollbild an/aus (F11 geht auch)" aria-label="Vollbild">${UI_ICONS.fullscreen}</button>
        <button type="button" class="btn hub-back" data-hub-close title="Zentrale schließen – alle Fenster wieder an die Seitenleiste">Zurück ins Hauptfenster</button>
      </header>
      <div class="hub-stage"></div>
      <p class="hub-empty" hidden>Noch keine Fenster da.</p>`;
    host.append(el);
    hub = { p: null, el, stage: el.querySelector('.hub-stage')!, tabs: el.querySelector('.hub-tabs')!, acts: el.querySelector('.hub-acts')!, active: null, marks: new Map(), unbinds: new Map(), doc: null };
    for (const id of hubOrder()) { const it = items.get(id); if (it) hubMove(it); }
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
  /** Reihenfolge wie die Leiste */
  const hubOrder = () => [...scroller.querySelectorAll<HTMLElement>('.rail-btn')].map((b) => b.dataset.rail!).filter((id) => items.has(id));
  function closeHub() { hub?.p?.close(); }

  let lastPointer = 'mouse';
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
    let b = btnOf(it.id);
    // 0.383: bisher nur Knopf (z. B. Kapa, bevor die Animation geladen ist) → wird zur Karte
    if (b?.dataset.railAct) { b.remove(); b = null; }
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'rail-btn';
      b.dataset.rail = it.id;
      scroller.append(b);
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
    b.innerHTML = `${it.icon}<b class="rail-badge" data-rail-badge hidden></b><i class="rail-out" aria-hidden="true">${UI_ICONS.window}</i>`;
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
    if (hub) { wanted.delete(it.id); hubMove(it); }
    else if (wanted.has(it.id)) { wanted.delete(it.id); open(it.id, 'stay'); }
    sortRail();
    layout();
    hubRender();
  }
  /** 0.383: Knopf ohne Karte */
  function mountAction(a: RailAction) {
    let b = btnOf(a.id);
    if (b && !b.dataset.railAct) return; // Karte hat Vorrang
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'rail-btn act';
      b.dataset.rail = a.id;
      b.dataset.railAct = '1';
      scroller.append(b);
      b.addEventListener('click', () => { const x = actions.get(a.id); if (x && !x.disabled?.()) x.run(); });
    }
    b.setAttribute('aria-label', a.label);
    b.title = a.label;
    b.innerHTML = a.icon;
  }
  function addAction(a: RailAction) {
    actions.set(a.id, a);
    mountAction(a);
    sortRail();
    refresh();
    hubRender();
  }
  function refresh() {
    for (const a of actions.values()) {
      const b = btnOf(a.id);
      if (!b?.dataset.railAct) continue;
      const on = !!a.on?.(), dis = !!a.disabled?.();
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
      if (b.disabled !== dis) b.disabled = dis;
    }
    hub?.acts.querySelectorAll<HTMLButtonElement>('[data-hub-act]').forEach((b) => {
      const a = actions.get(b.dataset.hubAct!);
      if (!a) return;
      const on = !!a.on?.(), dis = !!a.disabled?.();
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
      if (b.disabled !== dis) b.disabled = dis;
    });
  }
  /** Knöpfe nach Gruppen sortieren, Trennstrich zwischen den Gruppen; Unbekanntes hinten an */
  function sortRail() {
    scroller.querySelectorAll('.rail-sep').forEach((x) => x.remove());
    const placed = new Set<string>();
    let first = true;
    for (const g of order) {
      const btns = g.map((id) => btnOf(id)).filter((b): b is HTMLButtonElement => !!b);
      if (!btns.length) continue;
      if (!first) { const hr = document.createElement('hr'); hr.className = 'rail-sep'; scroller.append(hr); }
      first = false;
      for (const b of btns) { scroller.append(b); placed.add(b.dataset.rail!); }
    }
    scroller.querySelectorAll<HTMLButtonElement>('.rail-btn').forEach((b) => { if (!placed.has(b.dataset.rail!)) scroller.append(b); });
  }
  function remove(id: string) {
    const it = items.get(id);
    if (!it) return;
    if (inHub(id)) hubBack(id);
    items.delete(id);
    out.get(id)?.p.close();
    it.el.classList.remove('docked', 'open', 'stay', 'undocked');
    btnOf(id)?.remove();
    // 0.383: Funktion bleibt als Knopf erreichbar (z. B. Kapa öffnet die Animation neu)
    const act = actions.get(id);
    if (act) { mountAction(act); sortRail(); refresh(); }
    if (peek === id) peek = null;
    stay = stay.filter((x) => x !== id);
    if (hub && hub.active === id) hub.active = hubIds()[0] ?? null;
    paint();
    hubRender();
  }
  function setPos(p: RailPos) {
    pos = p;
    lsSet(POS_KEY, p);
    lsSet(SIDE_KEY, p[1] === 'l' ? 'left' : 'right');
    layout();
  }
  /** Seite wechseln, Höhe bleibt */
  function flip() { setPos(`${pos[0]}${pos[1] === 'l' ? 'r' : 'l'}` as RailPos); }

  // ── 0.300: Leiste versetzen (Ziehen mit Einrasten, oder Antippen → Auswahl) ──
  let picker: HTMLElement | null = null;
  function closePicker() {
    picker?.remove(); picker = null;
    grip.setAttribute('aria-expanded', 'false');
  }
  function openPicker() {
    closePicker();
    picker = document.createElement('div');
    picker.className = 'rail-picker';
    picker.setAttribute('role', 'dialog');
    picker.setAttribute('aria-label', 'Stelle der Leiste');
    picker.innerHTML = `<b>Leiste an …</b><div class="rail-picker-map">${RAIL_POS.map((p) =>
      `<button type="button" data-rail-pos="${p}" class="${p === pos ? 'on' : ''}" title="${POS_NAME[p]}" aria-label="${POS_NAME[p]}" aria-pressed="${p === pos}"><i></i></button>`).join('')}</div>
      <small>Tipp: am Griff ziehen geht auch</small>`;
    host.append(picker);
    grip.setAttribute('aria-expanded', 'true');
    // neben die Leiste, Richtung Bildmitte
    const hr = host.getBoundingClientRect(), r = rail.getBoundingClientRect(), pr = picker.getBoundingClientRect();
    let x = side === 'right' ? r.left - hr.left - pr.width - 10 : r.right - hr.left + 10;
    let y = grip.getBoundingClientRect().top - hr.top + 22 - pr.height / 2;
    x = Math.max(8, Math.min(hr.width - pr.width - 8, x));
    y = Math.max(8, Math.min(hr.height - pr.height - 8, y));
    picker.style.left = `${x}px`;
    picker.style.top = `${y}px`;
    picker.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rail-pos]');
      if (!b) return;
      setPos(b.dataset.railPos as RailPos);
      closePicker();
      grip.focus();
    });
    picker.querySelector<HTMLElement>('.on')?.focus();
  }
  let drag: { id: number; x: number; y: number; moved: boolean; targets: HTMLElement[]; best: RailPos } | null = null;
  function nearest(): RailPos {
    const r = rail.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = pos, d = Infinity;
    for (const t of drag?.targets ?? []) {
      const tr = t.getBoundingClientRect();
      const dd = (tr.left + tr.width / 2 - cx) ** 2 + (tr.top + tr.height / 2 - cy) ** 2;
      if (dd < d) { d = dd; best = t.dataset.pos as RailPos; }
    }
    return best;
  }
  function startDrag() {
    if (!drag) return;
    drag.moved = true;
    closePicker();
    clearTimeout(openTimer);
    if (peek) close(peek);
    const w = rail.offsetWidth, h = rail.offsetHeight;
    drag.targets = RAIL_POS.map((p) => {
      const t = document.createElement('div');
      t.className = 'rail-target';
      t.dataset.pos = p;
      t.style.width = `${w}px`;
      t.style.height = `${h}px`;
      t.innerHTML = `<span>${POS_NAME[p]}</span>`;
      host.append(t);
      return t;
    });
    host.classList.add('rail-dragging');
    rail.classList.add('dragging');
  }
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, targets: [], best: pos };
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) startDrag();
    rail.style.translate = `${dx}px ${dy}px`;
    drag.best = nearest();
    for (const t of drag.targets) t.classList.toggle('hot', t.dataset.pos === drag.best);
  });
  const endDrag = (e: PointerEvent, cancel = false) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) { if (!cancel) { if (picker) closePicker(); else openPicker(); } return; }
    d.targets.forEach((t) => t.remove());
    host.classList.remove('rail-dragging');
    rail.classList.remove('dragging');
    rail.style.translate = '';
    if (!cancel && d.best !== pos) {
      setPos(d.best);
      toast(`Leiste steht jetzt ${POS_NAME[d.best]}`);
    }
  };
  grip.addEventListener('pointerup', (e) => endDrag(e));
  grip.addEventListener('pointercancel', (e) => endDrag(e, true));
  // Tastatur: Enter/Leertaste öffnet die Auswahl (Klick ohne Zeiger)
  grip.addEventListener('click', (e) => { if (e.detail === 0) { if (picker) closePicker(); else openPicker(); } });
  const onPickerDown = (e: PointerEvent) => {
    if (!picker) return;
    const t = e.target as HTMLElement;
    if (t.closest('.rail-picker, .rail-grip')) return;
    closePicker();
  };
  const onPickerKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && picker) { e.stopPropagation(); e.preventDefault(); closePicker(); grip.focus(); }
  };
  document.addEventListener('pointerdown', onPickerDown, true);
  document.addEventListener('keydown', onPickerKey, true);
  /** Tippen daneben: kurz gezeigte Karte (Maus) oder auf dem Handy klappt ein */
  const onDocDown = (e: PointerEvent) => {
    if (!peek && !(narrowMq() && stay.length)) return;
    const t = e.target as HTMLElement;
    if (t.closest('.side-rail, .plant-pos.docked, .anim-ctrl, [data-area-pop], dialog, .radial, .rail-picker')) return;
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
    add, remove, open, close, toggle, flip, setPos, undock, redock, addAction, refresh,
    setOrder(groups) { order = groups; sortRail(); },
    closeIdle(typingIn) {
      clearTimeout(openTimer);
      const keep = (id: string) => {
        const it = items.get(id);
        return !!it && (!!it.busy?.() || (!!typingIn && it.el.contains(typingIn)));
      };
      const vis = shown();
      if (!vis.length) return;
      stay = stay.filter((id) => out.has(id) || keep(id));
      if (peek && !keep(peek)) peek = null;
      remember();
      paint();
    },
    closeLast() {
      const vis = shown();
      const last = peek && vis.includes(peek) ? peek : vis[vis.length - 1];
      if (!last) return false;
      close(last);
      return true;
    },
    current: () => { const v = shown(); return v[v.length - 1] ?? null; },
    isOpen: (id) => shown().includes(id) || out.has(id) || (!!hub && hub.active === id),
    isOut: (id) => out.has(id) || (!!hub && hub.active === id),
    hub(t) { if (hub && t) closeHub(); else openHub(); },
    hubOpen: () => !!hub,
    setBadge(id, text) {
      const el = btnOf(id)?.querySelector<HTMLElement>('[data-rail-badge]');
      if (!el) return;
      el.textContent = text;
      el.hidden = !text;
    },
    dispose() {
      disposed = true;
      sizeObs?.disconnect();
      clearTimeout(openTimer); clearTimeout(closeTimer);
      for (const { p } of [...out.values()]) p.close();
      closeHub();
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('pointerdown', onPickerDown, true);
      document.removeEventListener('keydown', onPickerKey, true);
      window.removeEventListener('resize', onResize);
      closePicker();
      rail.remove();
      tip.remove();
    },
  };
}

/** Kopf-Knöpfe einer Karte: abdocken, Seite wechseln, schließen */
export const dockHeadButtons = () =>
  `<button type="button" class="icon-btn dock-undock" data-dock-undock aria-pressed="false">${UI_ICONS.window}</button><button type="button" class="icon-btn dock-flip" data-dock-flip></button><button type="button" class="icon-btn dock-close" data-dock-close title="Schließen (Esc)" aria-label="Schließen">${UI_ICONS.close}</button>`;
