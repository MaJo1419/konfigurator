/**
 * 0.489 (Basti): Radialmenü in der VR – ein Ring aus runden Knöpfen über der linken Hand.
 *
 * Öffnen: linke Handfläche nach oben drehen (kurz halten) oder ◎ am linken Handgelenk / Taste X am Controller.
 * Wählen: mit der rechten Hand auf einen Knopf zeigen + Pinch (Controller: Abzug).
 *
 * Hier: Lage der Knöpfe im Ring, Zeichnen des Rings und die Erkennung „Handfläche zeigt nach oben“.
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

export interface PalmConfig {
  /** so weit muss die Handfläche nach oben zeigen (Anteil, 1 = genau senkrecht) */
  up: number;
  /** darunter gilt sie wieder als „nicht oben“ (Abstand gegen Flackern) */
  down: number;
  /** so lange (s) oben halten, bis das Menü aufgeht */
  hold: number;
  /** so lange (s) nach dem Wegdrehen bleibt das Menü noch offen */
  linger: number;
}

export const PALM_DEFAULTS: PalmConfig = { up: 0.75, down: 0.45, hold: 0.35, linger: 1.2 };

/**
 * Handfläche nach oben? Eingabe je Bild: Zeit (s) und wie weit die Handflächen-Normale nach oben zeigt
 * (−1 … 1, Y oben im Raum der Brille) bzw. null, wenn die Hand gerade nicht erkannt wird.
 * Ergebnis: soll das Menü offen sein?
 */
export class PalmUpDetector {
  private since = -1;
  private lastUp = -Infinity;
  private open = false;
  /** nach close(): erst wieder öffnen, wenn die Hand zwischendurch unten war */
  private blocked = false;
  constructor(private cfg: PalmConfig = PALM_DEFAULTS) {}

  /** `keep` = man zeigt gerade auf das Menü → nicht schließen */
  push(t: number, upness: number | null, keep = false): boolean {
    const c = this.cfg;
    if (this.blocked) {
      if (upness === null || upness < c.down) this.blocked = false;
      return false;
    }
    const isUp = upness !== null && upness >= (this.open ? c.down : c.up);
    if (isUp) {
      if (this.since < 0) this.since = t;
      this.lastUp = t;
      if (!this.open && t - this.since >= c.hold) this.open = true;
    } else {
      this.since = -1;
      if (keep && this.open) this.lastUp = t;
      if (this.open && t - this.lastUp > c.linger) this.open = false;
    }
    return this.open;
  }

  /** z. B. nach dem Wählen: zu, bis die Hand erneut hochgedreht wird */
  close(): void {
    this.open = false;
    this.since = -1;
    this.blocked = true;
  }

  get isOpen(): boolean { return this.open; }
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
  radialLayout(items.length, W, btn).forEach((q, i) => {
    const it = items[i]!;
    p.button({ id: it.id, x: q.x, y: q.y, w: btn, h: btn, label: it.icon, on: it.on, off: it.off, tone: it.tone, round: true });
  });
}
