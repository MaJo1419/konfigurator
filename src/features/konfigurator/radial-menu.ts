/**
 * 0.297 (Basti): Radialmenü in der Anlage – Ring mit wenigen großen Knöpfen rund um den Zeiger.
 * Öffnen: rechte Maustaste auf dem leeren 3D-Hintergrund halten, Taste Q, am Touch lange drücken.
 * Wählen (Basti): bei gehaltener rechter Taste in Richtung des Knopfs ziehen und loslassen = ausführen.
 * Sonst Knopf anklicken/antippen, Zifferntaste – oder die Maus in Richtung des Knopfs bewegen und klicken.
 * Bewusst schlank halten (Basti): Positionen, Kapa/Animation, Zaun, Hintergründe, Anzeige, Messen –
 * 0.318 dazu Halle und Übergänge/Laufwege (alle Karten der Seitenleiste).
 * 0.383 (Basti): Knöpfe stellt sich jeder selbst zusammen (⚙ unter der Mitte → radial-config.ts), 2 bis 10.
 */
import { UI_ICONS } from '@/ui/icons';
import { esc } from '@/ui/dom';

export interface RadialItem {
  id: string;
  label: string;
  icon: string;
  /** Modus/Fenster gerade an */
  on?(): boolean;
  disabled?(): boolean;
  run(): void;
}

export interface RadialMenu {
  /** `hold` = rechte Maustaste wird gehalten: Zeiger-Richtung wählt, release() führt aus */
  open(x: number, y: number, hold?: boolean): void;
  /** rechte Taste losgelassen: gewählten Knopf ausführen; ohne Wahl bleibt das Menü zum Anklicken offen */
  release(x: number, y: number): void;
  close(): void;
  isOpen(): boolean;
  dispose(): void;
}

/** Abstand der Knöpfe von der Mitte */
const R0 = 92;
/** 0.318: ab 7 Knöpfen etwas weiter außen, damit sie nicht zusammenstoßen */
const R8 = 108;
/** Knopfgröße */
const B = 58;

export function createRadialMenu(items: () => RadialItem[], opts: { onConfigure?(): void } = {}): RadialMenu {
  let root: HTMLElement | null = null, list: RadialItem[] = [], cx = 0, cy = 0, hi = -1, openedAt = 0, R = R0;

  function close() {
    if (!root) return;
    const r = root;
    root = null; hi = -1;
    r.classList.remove('show');
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointermove', onHoldMove, true);
    window.removeEventListener('resize', close);
    holdMode = false;
    setTimeout(() => r.remove(), 160);
  }
  function choose(i: number) {
    const it = list[i];
    if (!it || it.disabled?.()) return;
    close();
    // erst nach dem Schließen, damit der Klick nicht auch das neue Fenster trifft
    setTimeout(() => it.run(), 0);
  }
  function highlight(i: number) {
    hi = i;
    root?.querySelectorAll<HTMLElement>('[data-rad]').forEach((b) => b.classList.toggle('hi', Number(b.dataset.rad) === i));
  }
  /** Knopf in Richtung des Zeigers (ab etwas Abstand zur Mitte) */
  function sectorAt(x: number, y: number): number {
    const dx = x - cx, dy = y - cy;
    const d = Math.hypot(dx, dy);
    if (d < 48 || d > R + B * 1.6) return -1;
    const n = list.length;
    // 0 = oben, im Uhrzeigersinn
    const a = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
    return Math.round(a / (Math.PI * 2 / n)) % n;
  }
  function onKey(e: KeyboardEvent) {
    if (!root) return;
    const n = list.length;
    if (e.key === 'Escape' || (e.code === 'KeyQ' && !e.repeat && performance.now() - openedAt > 150)) { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    // 1 … 9, 0 = zehnter Knopf
    const num = e.key === '0' ? 10 : Number(e.key);
    if (num >= 1 && num <= n) { e.preventDefault(); e.stopImmediatePropagation(); choose(num - 1); return; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); highlight((hi + 1 + n) % n); root.querySelector<HTMLElement>(`[data-rad="${hi}"]`)?.focus(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); highlight((hi - 1 + n) % n); root.querySelector<HTMLElement>(`[data-rad="${hi}"]`)?.focus(); }
    else if ((e.key === 'Enter' || e.key === ' ') && hi >= 0) { e.preventDefault(); e.stopImmediatePropagation(); choose(hi); }
  }

  let holdMode = false;
  /** gehaltene Taste: die Leinwand hält den Zeiger fest, darum am Fenster mitlesen */
  function onHoldMove(e: PointerEvent) { if (root && holdMode) highlight(sectorAt(e.clientX, e.clientY)); }
  function release(x: number, y: number) {
    if (!root || !holdMode) return;
    holdMode = false;
    window.removeEventListener('pointermove', onHoldMove, true);
    root.classList.remove('holding');
    const i = hi >= 0 ? hi : sectorAt(x, y);
    if (i >= 0) choose(i);
  }
  function open(x: number, y: number, hold = false) {
    // zweites Auslösen (z. B. Loslassen + „contextmenu“) nicht doppelt
    if (root && performance.now() - openedAt < 600) return;
    close();
    list = items();
    const n = list.length;
    R = n > 6 ? R8 : R0;
    // schmaler Bildschirm: Beschriftung unter die Knöpfe, damit nichts über den Rand ragt
    const narrow = window.innerWidth < 560;
    const pad = R + B / 2 + 26, padX = narrow ? R + B / 2 + 30 : R + B / 2 + 120;
    cx = Math.min(Math.max(x, padX), window.innerWidth - padX);
    cy = Math.min(Math.max(y, pad), window.innerHeight - pad);
    openedAt = performance.now();
    const r = document.createElement('div');
    r.className = 'radial';
    r.setAttribute('role', 'menu');
    r.setAttribute('aria-label', 'Schnellmenü');
    r.innerHTML = `<div class="radial-ring${n > 6 ? ' many' : ''}" style="left:${cx}px;top:${cy}px">
      <span class="radial-shadow" aria-hidden="true"></span>
      <span class="radial-disc" aria-hidden="true"></span>
      <button type="button" class="radial-center" data-rad-close title="Schließen (Esc oder Q)" aria-label="Schließen">✕</button>
      ${opts.onConfigure ? `<button type="button" class="radial-cfg" data-rad-cfg title="Radialmenü anpassen – Knöpfe selbst zusammenstellen" aria-label="Radialmenü anpassen">${UI_ICONS.gear}</button>` : ''}
      ${list.map((it, i) => {
        const a = (i / n) * Math.PI * 2;
        const bx = Math.sin(a) * R, by = -Math.cos(a) * R;
        // Beschriftung außen am Knopf, je nach Lage links/rechts/oben/unten
        const pos = narrow ? (Math.abs(bx) < 20 && by < 0 ? 'top' : 'bottom') : Math.abs(bx) < 20 ? (by < 0 ? 'top' : 'bottom') : bx > 0 ? 'right' : 'left';
        return `<button type="button" role="menuitem" class="radial-btn${it.on?.() ? ' on' : ''}" data-rad="${i}" data-rad-id="${esc(it.id)}" style="--x:${bx.toFixed(1)}px;--y:${by.toFixed(1)}px;--d:${i * 18}ms"
          ${it.disabled?.() ? 'disabled' : ''} aria-label="${esc(it.label)}" title="${esc(it.label)}">${it.icon}<span class="radial-lbl ${pos}">${esc(it.label)}</span></button>`;
      }).join('')}
    </div>`;
    document.body.append(r);
    root = r;
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    r.addEventListener('pointermove', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-rad-cfg], [data-rad-close]')) { highlight(-1); return; }
      const b = t.closest<HTMLElement>('[data-rad]');
      highlight(b ? Number(b.dataset.rad) : sectorAt(e.clientX, e.clientY));
    });
    r.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-rad-close]')) { close(); return; }
      if (t.closest('[data-rad-cfg]')) { close(); setTimeout(() => opts.onConfigure?.(), 0); return; }
      const b = t.closest<HTMLElement>('[data-rad]');
      if (b) { choose(Number(b.dataset.rad)); return; }
      // daneben: in Richtung eines Knopfs = diesen wählen, sonst schließen
      const i = sectorAt(e.clientX, e.clientY);
      if (i >= 0) choose(i); else close();
    });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    holdMode = hold;
    if (hold) { r.classList.add('holding'); window.addEventListener('pointermove', onHoldMove, true); }
    requestAnimationFrame(() => r.classList.add('show'));
  }

  return { open, release, close, isOpen: () => !!root, dispose: close };
}
