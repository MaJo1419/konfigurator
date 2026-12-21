/**
 * 0.483 VR-Begehung: Wisch-Geste für die 45°-Drehung (Handerkennung, ohne Controller).
 *
 * Rein rechnerisch (ohne three.js), damit es testbar ist. Eingabe: Handposition in Metern im Raum der Brille
 * (Y oben) und die Blickrichtung. Ein Wisch = offene Hand (kein Pinch) bewegt sich schnell seitlich:
 * mindestens 18 cm in höchstens 0,35 s, dabei kaum hoch/runter. Danach kurz Pause, damit das Zurückführen
 * der Hand nicht gleich die nächste Drehung auslöst.
 */

export interface SwipeSample { t: number; x: number; y: number; z: number }

export interface SwipeConfig {
  /** seitlicher Weg in m */
  minDist: number;
  /** Zeitfenster in s */
  window: number;
  /** höchstens so viel hoch/runter bzw. vor/zurück (Anteil des Seitwegs) */
  maxOffAxis: number;
  /** Pause nach einer Drehung in s (Hand zurückführen) */
  rest: number;
}

export const SWIPE_DEFAULTS: SwipeConfig = { minDist: 0.18, window: 0.35, maxOffAxis: 0.6, rest: 0.7 };

export class SwipeDetector {
  private hist: SwipeSample[] = [];
  private restUntil = 0;
  constructor(private cfg: SwipeConfig = SWIPE_DEFAULTS) {}

  reset(): void { this.hist = []; }

  /**
   * Neue Handposition. `rightX/rightZ` = Blick-Rechts waagrecht (Länge 1).
   * Ergebnis: +1 = nach rechts gewischt, -1 = nach links, 0 = nichts.
   */
  push(s: SwipeSample, rightX: number, rightZ: number, pinching: boolean): -1 | 0 | 1 {
    if (pinching || s.t < this.restUntil) { this.hist = []; return 0; }
    this.hist.push(s);
    while (this.hist.length && s.t - this.hist[0].t > this.cfg.window) this.hist.shift();
    if (this.hist.length < 3) return 0;
    const a = this.hist[0];
    const dx = s.x - a.x, dy = s.y - a.y, dz = s.z - a.z;
    const side = dx * rightX + dz * rightZ;
    // vor/zurück = waagrecht quer zum Rechts-Vektor
    const fwd = Math.abs(dx * -rightZ + dz * rightX);
    if (Math.abs(side) < this.cfg.minDist) return 0;
    if (Math.abs(dy) > Math.abs(side) * this.cfg.maxOffAxis || fwd > Math.abs(side) * this.cfg.maxOffAxis) return 0;
    this.hist = [];
    this.restUntil = s.t + this.cfg.rest;
    return side > 0 ? 1 : -1;
  }
}

/** Stick am Controller: einmal kippen = eine Drehung, erst nach Loslassen wieder */
export class StickTurn {
  private armed = true;
  push(x: number): -1 | 0 | 1 {
    if (Math.abs(x) < 0.3) { this.armed = true; return 0; }
    if (!this.armed || Math.abs(x) < 0.7) return 0;
    this.armed = false;
    return x > 0 ? 1 : -1;
  }
}
