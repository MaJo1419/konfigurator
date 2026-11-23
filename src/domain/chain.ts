/**
 * Platzierung als Kette (0.041): jedes Element hängt an einem Vorgänger.
 * Die Maße X/Y/Z eines Elements sind der Abstand vom Anschlusspunkt des Vorgängers
 * zu seinem eigenen Einfügepunkt YE. Verschiebt man ein Element, wandern alle Nachfolger mit,
 * die Abstände zwischen den Nachfolgern bleiben gleich.
 * Gespeichert wird weiter die Lage jedes Elements (absolut), dazu der Vorgänger.
 * Reine Rechenregeln, keine Grafik. Welt in mm, Z oben, Y = Förderrichtung.
 */
import type { Placement, ProjectItem } from './catalog';
import { rotZ, toWorld, type WorldPort } from './docking';
import { normRot } from './placement';
import type { Port, V3 } from './ports';

type Linkable = Pick<ProjectItem, 'uid' | 'parent'>;

/**
 * Vorgänger jedes Elements (null = erstes Element, misst ab dem Nullpunkt der Anlage).
 * Ohne Angabe (ältere Anlagen) ist es das Element davor in der Positionsliste.
 * Ungültige Angaben (gelöscht, Schleife) werden wie „ohne Angabe“ behandelt.
 */
export function chainParents(items: Linkable[]): Map<string, string | null> {
  const uids = new Set(items.map((i) => i.uid));
  const out = new Map<string, string | null>();
  items.forEach((it, i) => {
    const own = it.parent === null ? null : it.parent && it.parent !== it.uid && uids.has(it.parent) ? it.parent : undefined;
    out.set(it.uid, own !== undefined ? own : i > 0 ? items[i - 1].uid : null);
  });
  // Schleifen auflösen: wer über seine Vorgänger wieder bei sich ankommt, hängt am Element davor (oder wird erstes)
  items.forEach((it, i) => {
    const seen = new Set<string>([it.uid]);
    let p = out.get(it.uid) ?? null;
    while (p) {
      if (seen.has(p)) { out.set(it.uid, i > 0 && !isAncestor(out, it.uid, items[i - 1].uid) ? items[i - 1].uid : null); break; }
      seen.add(p);
      p = out.get(p) ?? null;
    }
  });
  return out;
}

/** Ist `a` Vorgänger (auch über mehrere Stufen) von `b` – oder `b` selbst? */
function isAncestor(parents: Map<string, string | null>, a: string, b: string): boolean {
  const seen = new Set<string>();
  for (let p: string | null = b; p && !seen.has(p); p = parents.get(p) ?? null) {
    if (p === a) return true;
    seen.add(p);
  }
  return false;
}

/** Alle Nachfolger eines Elements (direkte und deren Nachfolger), in Reihenfolge der Positionsliste */
export function followers(uid: string, parents: Map<string, string | null>): string[] {
  const out: string[] = [];
  for (const u of parents.keys()) if (u !== uid && isAncestor(parents, uid, u)) out.push(u);
  return out;
}

/** Vorgänger fest in die Positionen schreiben (ältere Anlagen bekommen so ihre Kette) */
export function withParents<T extends Linkable>(items: T[]): T[] {
  const parents = chainParents(items);
  return items.map((it) => {
    const p = parents.get(it.uid) ?? null;
    return it.parent === p ? it : { ...it, parent: p };
  });
}

const r1 = (v: number) => Math.round(v * 10) / 10 + 0;

/** 0.255: Abstand in Förderrichtung (Y des Vorgängers) von seinem Nullpunkt bis zum Nullpunkt der Position, mm */
export function prevDistance(parent: Placement, item: Placement): number {
  const d = rotZ([item.x - parent.x, item.y - parent.y, 0], -parent.rot);
  return r1(d[1]);
}

/** Lage verschieben */
export const shiftPlace = (p: Placement, d: V3): Placement => ({ x: r1(p.x + d[0]), y: r1(p.y + d[1]), z: r1(p.z + d[2]), rot: p.rot });

/**
 * Starre Bewegung eines Elements auf die Nachfolger übertragen:
 * `from` → `to` ist die Bewegung des Elements (Drehung um seinen Nullpunkt + Verschiebung),
 * `f` die Lage eines Nachfolgers vorher. Ergebnis: Lage des Nachfolgers nachher.
 */
export function carry(from: Placement, to: Placement, f: Placement): Placement {
  const dr = normRot(to.rot - from.rot);
  const q = rotZ([f.x - from.x, f.y - from.y, 0], dr);
  return { x: r1(to.x + q[0]), y: r1(to.y + q[1]), z: r1(f.z + to.z - from.z), rot: normRot(f.rot + dr) };
}

/** Bezugspunkt eines Elements in der Welt: sein Einfügepunkt YE, sonst der Nullpunkt */
export function refPoint(ports: Port[], place: Placement): V3 {
  const ye = ports.find((p) => p.source === 'ins');
  return ye ? toWorld(ye, place).pos : [place.x, place.y, place.z];
}

/**
 * Anschlusspunkt des Vorgängers, von dem aus gemessen wird:
 * der gespeicherte (Name), sonst der Punkt, der dem Bezugspunkt des Nachfolgers am nächsten liegt.
 */
export function anchorPoint(ports: Port[], place: Placement, name: string | undefined, near: V3): { port: Port; wp: WorldPort } | null {
  const named = name ? ports.find((p) => p.name === name) : undefined;
  if (named) return { port: named, wp: toWorld(named, place) };
  let best: { port: Port; wp: WorldPort } | null = null, bd = Infinity;
  for (const p of ports) {
    if (p.source === 'ins') continue; // am eigenen Einlauf hängt kein Nachfolger
    const wp = toWorld(p, place);
    const d = Math.hypot(wp.pos[0] - near[0], wp.pos[1] - near[1], wp.pos[2] - near[2]);
    if (d < bd) { bd = d; best = { port: p, wp }; }
  }
  return best;
}

/** Abstand X/Y/Z vom Anschlusspunkt des Vorgängers zum Bezugspunkt (auf 0,1 mm) */
export const chainDims = (anchor: V3, ref: V3): V3 => [r1(ref[0] - anchor[0]), r1(ref[1] - anchor[1]), r1(ref[2] - anchor[2])];
