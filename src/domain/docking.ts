/**
 * Andocken in der Anlage: Anschlusspunkte zweier Elemente aufeinanderlegen.
 * Reine Rechenregeln (keine Grafik). Welt und Asset in mm, Z oben, Y = Förderrichtung.
 * Elemente drehen nur um Z in 90°-Schritten.
 */
import type { Placement } from './catalog';
import type { Port, V3 } from './ports';
import { normRot } from './placement';

/** Vektor um Z drehen (Grad, Vielfache von 90° genau) */
export function rotZ(v: V3, rot: number): V3 {
  const r = normRot(rot);
  const [x, y, z] = v;
  if (r === 0) return [x, y, z];
  if (r === 90) return [-y, x, z];
  if (r === 180) return [-x, -y, z];
  if (r === 270) return [y, -x, z];
  const a = (r * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c, z];
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const r1 = (v: number) => Math.round(v * 10) / 10 + 0;

/** Anschlusspunkt in Welt-Koordinaten */
export interface WorldPort { pos: V3; dir: V3 }

export function toWorld(p: Pick<Port, 'pos' | 'dir'>, place: Placement): WorldPort {
  const q = rotZ(p.pos, place.rot);
  const d = rotZ(p.dir, place.rot);
  return { pos: [r1(q[0] + place.x), r1(q[1] + place.y), r1(q[2] + place.z)], dir: d.map((v) => Math.round(v * 1e4) / 1e4 + 0) as V3 };
}

const isVertical = (d: V3) => Math.abs(d[2]) > 0.7;

/** Zielpunkt um `gap` mm nach außen verschoben (Abstand aus dem Regelwerk) */
export function withGap(t: WorldPort, gap: number): WorldPort {
  if (!gap) return t;
  return { pos: [r1(t.pos[0] + t.dir[0] * gap), r1(t.pos[1] + t.dir[1] * gap), r1(t.pos[2] + t.dir[2] * gap)], dir: t.dir };
}

/**
 * Drehung, damit der eigene Punkt genau gegen den Zielpunkt zeigt.
 * Waagerecht: aus den vier 90°-Lagen die passende. Senkrecht (oben/unten): eigene Drehung bleibt.
 * null = passt nicht (z. B. waagerecht an senkrecht).
 */
export function dockRotation(own: V3, target: V3, currentRot = 0): number | null {
  const want: V3 = [-target[0], -target[1], -target[2]];
  if (isVertical(target) || isVertical(own)) {
    if (!isVertical(target) || !isVertical(own)) return null;
    return Math.sign(own[2]) === Math.sign(want[2]) ? normRot(currentRot) : null;
  }
  let best: number | null = null, score = 0.7;
  for (const r of [0, 90, 180, 270]) {
    const s = dot(rotZ(own, r), want);
    if (s > score) { score = s; best = r; }
  }
  return best;
}

/** Lage des Elements, sodass sein Punkt `own` auf dem Zielpunkt sitzt; null = passt nicht */
export function dockPlace(own: Pick<Port, 'pos' | 'dir'>, target: WorldPort, currentRot = 0): Placement | null {
  const rot = dockRotation(own.dir, target.dir, currentRot);
  if (rot === null) return null;
  const q = rotZ(own.pos, rot);
  return { x: r1(target.pos[0] - q[0]), y: r1(target.pos[1] - q[1]), z: r1(target.pos[2] - q[2]), rot };
}

/**
 * Eigene Punkte, die an einen Zielpunkt passen – der beste zuerst:
 * erst Punkte aus Solid Edge / Admin (echte Einläufe), dann automatische;
 * dabei bevorzugt der Einlauf (Richtung −Y), damit die Anlage in Richtung des Zielpunkts weiterläuft.
 */
export function matchingPorts(own: Port[], target: WorldPort): number[] {
  const idx = own.map((p, i) => ({ p, i })).filter(({ p }) => dockRotation(p.dir, target.dir) !== null);
  const pref = (p: Port) => {
    const src = p.source === 'auto' ? 1 : 0;
    const back = isVertical(target.dir) ? 0 : -dot(p.dir, [0, -1, 0]);
    return src * 10 + back;
  };
  return idx.sort((a, b) => pref(a.p) - pref(b.p) || a.i - b.i).map((x) => x.i);
}

/** Achsparalleler Quader in Welt-Koordinaten */
export interface WBox { min: V3; max: V3 }

/**
 * Ist ein Punkt frei? Belegt, wenn direkt davor (in Richtung nach außen) ein anderes Element steht,
 * oder er auf dem Boden nach unten zeigt.
 */
export function isPortFree(p: WorldPort, others: WBox[], probe = 30): boolean {
  if (p.dir[2] < -0.7 && p.pos[2] <= 1) return false;
  return portBlocker(p, others, probe) < 0;
}
/**
 * 0.482: welcher Nachbar (Index in `others`) einen Punkt belegt – -1 = keiner.
 * Der Boden (Punkt „Unten“ am Boden) zählt hier nicht: dort steht keine Maschine.
 */
export function portBlocker(p: WorldPort, others: WBox[], probe = 30): number {
  const q: V3 = [p.pos[0] + p.dir[0] * probe, p.pos[1] + p.dir[1] * probe, p.pos[2] + p.dir[2] * probe];
  // waagerechte Punkte liegen auf dem Boden: etwas anheben, sonst zählt der Boden des Nachbarn nicht
  if (!isVertical(p.dir)) q[2] += probe;
  return others.findIndex((b) => q[0] > b.min[0] + 1 && q[0] < b.max[0] - 1 && q[1] > b.min[1] + 1 && q[1] < b.max[1] - 1
    && q[2] > b.min[2] + 1 && q[2] < b.max[2] - 1);
}
