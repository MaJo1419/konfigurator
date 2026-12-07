/**
 * 0.299 (Basti): ein Stück Oberfläche in ein eigenes Browserfenster „abdocken“ (z. B. auf den zweiten Bildschirm).
 *
 * Das Element wird nicht kopiert, sondern samt seinen Ereignissen in das neue Fenster umgehängt – es bleibt also
 * dasselbe Element mit demselben Programmzustand und ist dadurch immer live synchron mit dem Hauptfenster.
 * Schließt man das Fenster, wandert das Element an seinen alten Platz zurück.
 *
 *  - Lage und Größe des Fensters werden je Schlüssel gemerkt (localStorage konfigurator.abgedockt.<key>)
 *  - erstes Abdocken: liegt ein zweiter Bildschirm vor, geht das Fenster dorthin (Window Management API, Chrome/Edge –
 *    der Browser fragt einmal „Fenster auf allen Bildschirmen verwalten?“). Ohne Erlaubnis kann man es hinüberziehen.
 *  - Tasten wie Strg+Z, S/X (Animation) werden ans Hauptfenster weitergegeben
 *  - Schließt oder verlässt man das Hauptfenster, gehen die abgedockten Fenster mit zu
 */
import { trackActivity } from '@/core/activity';

export interface Popout {
  win: Window;
  focus(): void;
  /** Fenster schließen – das Element wandert zurück */
  close(): void;
}

export interface PopoutOpts {
  key: string;
  title: string;
  el: HTMLElement;
  /** Klasse des Rahmens im neuen Fenster (dort hängt das Element drin) */
  wrapClass?: string;
  /** Standardgröße beim ersten Mal */
  width?: number;
  /** wievieltes abgedocktes Fenster (0, 1 …) – nebeneinander auf dem zweiten Bildschirm */
  slot?: number;
  /** 0.401: ganzer (zweiter) Bildschirm statt halber Breite – für die Funktionszentrale */
  full?: boolean;
  /** im neuen Fenster: zusätzliche Ereignisse anbinden; Rückgabe = wieder lösen */
  onOpened?(doc: Document): (() => void) | void;
  /** Element ist wieder zurück im Hauptfenster */
  onClosed(): void;
}

interface Bounds { x: number; y: number; w: number; h: number }

const BOUNDS_KEY = (k: string) => `konfigurator.abgedockt.${k}`;
function loadBounds(k: string): Bounds | null {
  try {
    const b = JSON.parse(localStorage.getItem(BOUNDS_KEY(k)) ?? 'null') as Bounds | null;
    return b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 200 && b.h > 200 ? b : null;
  } catch { return null; }
}
function saveBounds(k: string, w: Window) {
  try {
    if (w.closed) return;
    const b: Bounds = { x: w.screenX, y: w.screenY, w: w.outerWidth, h: w.outerHeight };
    if (b.w > 200 && b.h > 200) localStorage.setItem(BOUNDS_KEY(k), JSON.stringify(b));
  } catch { /* egal */ }
}

/** Bildschirme (nur wenn es mehrere gibt und der Browser es kann) – fragt beim ersten Mal nach der Erlaubnis */
interface ScreenLike { availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary?: boolean; isInternal?: boolean }
async function otherScreen(): Promise<ScreenLike | null | 'same'> {
  const w = window as unknown as { getScreenDetails?: () => Promise<{ screens: ScreenLike[]; currentScreen: ScreenLike }> };
  const extended = (screen as unknown as { isExtended?: boolean }).isExtended;
  if (!w.getScreenDetails || extended === false) return null;
  try {
    const st = await navigator.permissions.query({ name: 'window-management' as PermissionName });
    if (st.state === 'denied') return null;
  } catch { /* ältere Browser kennen die Abfrage nicht – trotzdem versuchen */ }
  try {
    const d = await w.getScreenDetails();
    return d.screens.find((s) => s !== d.currentScreen) ?? 'same';
  } catch { return null; }
}

const open = new Set<Popout>();
let unloadBound = false;
function bindUnload() {
  if (unloadBound) return;
  unloadBound = true;
  // Hauptfenster geht zu / lädt neu → abgedockte Fenster mit schließen (sonst bleiben tote Fenster stehen)
  window.addEventListener('pagehide', () => { for (const p of [...open]) p.close(); });
}

/** abdocken; null = der Browser hat das Fenster blockiert */
export function popout(o: PopoutOpts): Popout | null {
  const saved = loadBounds(o.key);
  const w = saved?.w ?? Math.min(o.full ? screen.availWidth : o.width ?? 520, screen.availWidth - 40);
  const h = saved?.h ?? Math.min(screen.availHeight - 60, 980);
  const feat = [`popup=yes`, `width=${Math.round(w)}`, `height=${Math.round(h)}`];
  if (saved) feat.push(`left=${Math.round(saved.x)}`, `top=${Math.round(saved.y)}`);
  const win = window.open('', `konfigurator-${o.key}`, feat.join(','));
  if (!win) return null;
  bindUnload();
  const doc = win.document;
  // falls ein altes Fenster mit dem Namen noch da war: leer machen
  doc.head.replaceChildren();
  doc.body.replaceChildren();
  doc.documentElement.lang = document.documentElement.lang || 'de';
  const base = doc.createElement('base');
  base.href = document.baseURI;
  const meta = doc.createElement('meta');
  meta.name = 'viewport';
  meta.content = 'width=device-width, initial-scale=1';
  const cs = doc.createElement('meta');
  cs.setAttribute('charset', 'utf-8');
  doc.head.append(cs, base, meta);
  doc.title = o.title;
  // Aussehen 1:1 wie im Hauptfenster: alle Stylesheets mitnehmen
  document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style').forEach((n) => {
    const c = doc.importNode(n, true) as HTMLLinkElement | HTMLStyleElement;
    if (n instanceof HTMLLinkElement) (c as HTMLLinkElement).href = n.href;
    doc.head.append(c);
  });
  const ico = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (ico) { const c = doc.createElement('link'); c.rel = 'icon'; c.href = ico.href; doc.head.append(c); }
  // Hell/Dunkel mitziehen
  const copyTheme = () => {
    for (const a of [...doc.documentElement.attributes]) if (a.name !== 'lang') doc.documentElement.removeAttribute(a.name);
    for (const a of [...document.documentElement.attributes]) doc.documentElement.setAttribute(a.name, a.value);
  };
  copyTheme();
  const themeObs = new MutationObserver(copyTheme);
  themeObs.observe(document.documentElement, { attributes: true });

  const wrap = doc.createElement('div');
  wrap.className = o.wrapClass ?? '';
  doc.body.append(wrap);
  const mark = document.createComment(`abgedockt: ${o.key}`);
  o.el.before(mark);
  wrap.append(o.el);
  const unbind = o.onOpened?.(doc) || undefined;
  // 0.421: Bedienung im abgedockten Fenster zählt für die Admin-Abmeldung mit
  const untrack = trackActivity(win);

  // Tasten (Strg+Z, S, X …) gehen ans Hauptfenster, solange man nicht in ein Feld tippt
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.key === 'Escape') return;
    const t = e.target as Element | null;
    if (t?.closest?.('input, textarea, select, [contenteditable], dialog')) return;
    const fwd = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true });
    document.body.dispatchEvent(fwd);
    if (fwd.defaultPrevented) e.preventDefault();
  };
  win.addEventListener('keydown', onKey);

  let done = false;
  const back = () => {
    if (done) return;
    done = true;
    clearInterval(tick);
    saveBounds(o.key, win);
    themeObs.disconnect();
    try { unbind?.(); } catch { /* egal */ }
    try { untrack(); } catch { /* Fenster schon weg */ }
    try { win.removeEventListener('keydown', onKey); } catch { /* Fenster schon weg */ }
    if (mark.isConnected) mark.replaceWith(o.el); else mark.remove();
    open.delete(p);
    o.onClosed();
  };
  // Lage laufend merken (es gibt kein „Fenster verschoben“-Ereignis) und Schließen erkennen
  const tick = window.setInterval(() => { if (win.closed) back(); else saveBounds(o.key, win); }, 700);
  win.addEventListener('pagehide', back);
  win.addEventListener('resize', () => saveBounds(o.key, win));

  const p: Popout = {
    win,
    focus: () => { try { win.focus(); } catch { /* egal */ } },
    close: () => { back(); try { win.close(); } catch { /* egal */ } },
  };
  open.add(p);

  // auf den zweiten Bildschirm legen (nur beim ersten Mal – danach gilt die gemerkte Lage)
  void (async () => {
    const other = await otherScreen();
    if (done || win.closed || !other) return;
    try {
      if (saved) { win.moveTo(saved.x, saved.y); return; }
      if (other === 'same') return;
      const slot = o.slot ?? 0;
      if (o.full) {
        win.moveTo(other.availLeft, other.availTop);
        win.resizeTo(other.availWidth, other.availHeight);
        saveBounds(o.key, win);
        return;
      }
      const ww = Math.min(w, other.availWidth / 2);
      // erstes Fenster links, zweites rechts auf dem anderen Bildschirm
      win.moveTo(slot % 2 === 0 ? other.availLeft : other.availLeft + other.availWidth - ww, other.availTop);
      win.resizeTo(ww, other.availHeight);
      saveBounds(o.key, win);
    } catch { /* Browser lässt das Verschieben nicht zu – dann bleibt es, wo es ist */ }
  })();
  return p;
}
