/**
 * 0.489 (Basti): Radialmenü in der VR – ein Ring aus runden Knöpfen (0.499: zwischen den Händen).
 *
 * Öffnen: 0.499 beide Hände zusammen und auseinander „auffalten“ (zu: wieder zusammen), oder ☰ am linken Handgelenk / Taste X.
 * Wählen: mit der rechten Hand auf einen Knopf zeigen + Pinch (Controller: Abzug).
 *
 * Hier: Lage der Knöpfe im Ring, Zeichnen des Rings und die Falt-Geste.
 */
import type { VrPanel } from './vr-panel';

export interface RadialItem {
  id: string;
  icon: string;
  name: string;
  /** an (z. B. Animation läuft) */
  on?: boolean;
  off?: boolean;
  tone?: string;
}

/** Knöpfe gleichmäßig im Kreis, der erste oben, dann im Uhrzeigersinn. Pixel auf einer W×W-Leinwand. */
export function radialLayout(n: number, W: number, btn: number): { x: number; y: number }[] {
  const c = W / 2;
  const R = c - btn / 2 - 8;
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    out.push({ x: c + R * Math.cos(a) - btn / 2, y: c + R * Math.sin(a) - btn / 2 });
  }
  return out;
}

/** Ring zeichnen: runde Knöpfe außen, in der Mitte der Name des Knopfs, auf den man zeigt */
export function paintRadial(g: CanvasRenderingContext2D, p: VrPanel, items: RadialItem[], size: number): void {
  const W = p.W, c = W / 2;
  // viele Knöpfe → etwas kleiner, damit sie sich nicht berühren
  const btn = Math.min(size, Math.floor((2 * Math.PI * (c - size / 2 - 8)) / Math.max(1, items.length)) - 14);
  g.fillStyle = 'rgba(17,24,39,0.55)';
  g.beginPath(); g.arc(c, c, c - 2, 0, Math.PI * 2); g.arc(c, c, c - btn - 30, 0, Math.PI * 2, true); g.fill();
  g.fillStyle = 'rgba(17,24,39,0.9)';
  g.beginPath(); g.arc(c, c, 150, 0, Math.PI * 2); g.fill();
  const hov = items.find((i) => i.id === p.hover);
  const label = hov?.name ?? 'Menü';
  g.font = `bold ${hov ? 34 : 44}px system-ui, sans-serif`;
  g.fillStyle = hov ? '#fff' : '#94a3b8';
  const lines: string[] = [];
  for (const w of label.split(' ')) {
    const l = lines.length ? `${lines[lines.length - 1]} ${w}` : w;
    if (lines.length && g.measureText(l).width < 270) lines[lines.length - 1] = l; else lines.push(w);
  }
  lines.slice(0, 3).forEach((l, i, arr) => g.fillText(l, c - g.measureText(l).width / 2, c + 12 + (i - (arr.length - 1) / 2) * 42));
  if (!hov) {
    // 0.504: Mitte greifen = Ring verschieben
    g.font = '24px system-ui, sans-serif';
    g.fillStyle = '#64748b';
    const t = '✥ greifen = verschieben';
    g.fillText(t, c - g.measureText(t).width / 2, c + 66);
  }
  radialLayout(items.length, W, btn).forEach((q, i) => {
    const it = items[i]!;
    p.button({ id: it.id, x: q.x, y: q.y, w: btn, h: btn, label: it.icon, on: it.on, off: it.off, tone: it.tone, round: true });
  });
}

// ---------- 0.499 (Basti): Radialmenü mit beiden Händen – zusammen + auseinander = auf, wieder zusammen = zu ----------

export interface FoldConfig {
  /** Hände gelten als „zusammen“ unter diesem Abstand (m) */
  near: number;
  /** „aufgefaltet“ ab diesem Abstand (m) */
  far: number;
  /** so lange (s) müssen die Hände zusammen sein, bevor Auffalten zählt */
  hold: number;
  /** so schnell (s) muss das Auffalten danach gehen */
  window: number;
  /** Pause nach dem Schließen (s), damit es nicht gleich wieder aufgeht */
  rest: number;
}
export const FOLD_DEFAULTS: FoldConfig = { near: 0.12, far: 0.3, hold: 0.15, window: 1.2, rest: 1.0 };

/**
 * Erkennt die Falt-Geste aus dem Abstand der beiden Handflächen (m, null = nicht beide Hände erkannt).
 * Ergebnis je Bild: 'open' (eben aufgefaltet), 'close' (eben zusammengefaltet) oder null.
 */
export class FoldDetector {
  private together = -1;
  private armedUntil = -1;
  private open = false;
  private apart = false;
  private restUntil = -1;
  constructor(private cfg: FoldConfig = FOLD_DEFAULTS) {}

  get isOpen(): boolean { return this.open; }
  /** von außen geschlossen (z. B. Knopf gewählt) */
  reset(t: number): void { this.open = false; this.apart = false; this.together = -1; this.armedUntil = -1; this.restUntil = t + this.cfg.rest; }
  /** von außen geöffnet (☰ / Taste X) */
  setOpen(on: boolean): void { this.open = on; this.apart = on; }

  push(t: number, dist: number | null): 'open' | 'close' | null {
    const c = this.cfg;
    if (dist === null) { this.together = -1; return null; }
    if (this.open) {
      if (dist > c.far) this.apart = true;
      if (this.apart && dist < c.near) { this.reset(t); return 'close'; }
      return null;
    }
    if (t < this.restUntil) return null;
    if (dist < c.near) {
      if (this.together < 0) this.together = t;
      if (t - this.together >= c.hold) this.armedUntil = t + c.window;
      return null;
    }
    this.together = -1;
    if (dist > c.far && t <= this.armedUntil) {
      this.open = true; this.apart = true; this.armedUntil = -1;
      return 'open';
    }
    return null;
  }
}

// ---------- 0.503 (Basti): Radialmenü als „Buch“ – Hände zusammen (wie beten), dann aufklappen wie ein Buch ----------

export interface BookConfig {
  /** Handflächen gelten als „zusammen“ unter diesem Abstand (m) */
  near: number;
  /** so lange (s) zusammen, bevor Aufklappen zählt */
  hold: number;
  /** so schnell (s) muss das Aufklappen danach gehen */
  window: number;
  /** „aufgeklappt“: beide Handflächen zeigen mindestens so weit nach oben (Skalarprodukt mit oben, 0…1) */
  up: number;
  /** … und die Hände bleiben dabei beieinander (Buchrücken), höchstens so weit (m) */
  spine: number;
  /** Pause nach dem Schließen (s) */
  rest: number;
}
export const BOOK_DEFAULTS: BookConfig = { near: 0.1, hold: 0.15, window: 2.0, up: 0.55, spine: 0.32, rest: 1.0 };

/** Stand beider Hände je Bild: Abstand der Handflächen (m) und wie weit jede Handfläche nach oben zeigt (−1…1) */
export interface BookInput { dist: number; upA: number; upB: number }

/**
 * Erkennt die Buch-Geste: Handflächen zusammen → wie ein Buch aufklappen (beide Handflächen nach oben, Hände
 * bleiben beieinander) = 'open'; Buch wieder zuklappen (Handflächen zusammen) = 'close'.
 */
export class BookDetector {
  private together = -1;
  private armedUntil = -1;
  private open = false;
  private restUntil = -1;
  /** nach dem Öffnen erst wieder zuklappen, wenn die Hände einmal auseinander waren */
  private apart = false;
  constructor(private cfg: BookConfig = BOOK_DEFAULTS) {}

  get isOpen(): boolean { return this.open; }
  reset(t: number): void { this.open = false; this.apart = false; this.together = -1; this.armedUntil = -1; this.restUntil = t + this.cfg.rest; }
  setOpen(on: boolean): void { this.open = on; this.apart = false; }

  push(t: number, h: BookInput | null): 'open' | 'close' | null {
    const c = this.cfg;
    if (!h) { this.together = -1; return null; }
    const closed = h.dist < c.near && h.upA < c.up && h.upB < c.up;
    if (this.open) {
      if (!closed) this.apart = true;
      else if (this.apart) { this.reset(t); return 'close'; }
      return null;
    }
    if (t < this.restUntil) return null;
    if (closed) {
      if (this.together < 0) this.together = t;
      if (t - this.together >= c.hold) this.armedUntil = t + c.window;
      return null;
    }
    this.together = -1;
    if (t <= this.armedUntil && h.upA >= c.up && h.upB >= c.up && h.dist <= c.spine) {
      this.open = true; this.apart = true; this.armedUntil = -1;
      return 'open';
    }
    return null;
  }
}
