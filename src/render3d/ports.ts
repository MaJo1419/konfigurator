import * as THREE from 'three';
import type { Asset, ModelFrame } from '@/domain/catalog';
import { resolvePortFormulas } from '@/domain/port-formulas';
import { autoPorts, handPorts, insertPort, isDockFrame, portAxis, portClass, type AutoOffsets, type Port, type PortAxis, type PortDef, type V3 } from '@/domain/ports';

/**
 * Alle Anschlusspunkte eines Assets in Asset-Koordinaten.
 * box = Außenmaße in Asset-Koordinaten, toAsset = Umrechnung Modell → Asset (Ausrichtung + Nullpunkt).
 */
export function assetPorts(
  a: Pick<Asset, 'noAutoPorts' | 'ports' | 'insert' | 'insertOffset' | 'portInfo' | 'autoOffsets'> & { model?: { frames?: ModelFrame[] } },
  box: THREE.Box3 | null,
  toAsset: THREE.Matrix4 | null,
  hand?: PortDef[],
  insert: V3 | undefined | null = a.insert,
  insertOffset: V3 | undefined | null = a.insertOffset,
  /** 0.112 eigene PA: Nullpunkt der PA in Asset-Koordinaten – YE sitzt dort, seitliche Punkte auf seiner Höhe */
  pivot?: V3 | null,
  /** 0.254: verschobene automatische Punkte (fehlt = die des Assets) */
  autoOffsets: AutoOffsets | undefined | null = a.autoOffsets,
): Port[] {
  const out: Port[] = [];
  if (box && !box.isEmpty()) {
    const min = box.min.toArray() as V3, max = box.max.toArray() as V3;
    // Einfügepunkt YE ersetzt den automatischen Punkt „Hinten“ (gleiche Seite)
    out.push(insertPort(min, max, insert ?? undefined, insertOffset ?? undefined, pivot ?? undefined));
    if (!a.noAutoPorts) out.push(...autoPorts(min, max, pivot?.[2], autoOffsets ?? undefined).filter((p) => p.name !== 'Hinten'));
  }
  if (toAsset) out.push(...cadPorts(a.model?.frames, toAsset, a.portInfo));
  // 0.391: Formeln mit Punktnamen (z. B. „Vorne + 500“) gegen die Punkte davor ausrechnen
  out.push(...handPorts(resolvePortFormulas(hand ?? a.ports, out)));
  return out;
}

/** Koordinatensysteme DOCK… aus Solid Edge: Ursprung = Punkt, Z-Achse = Richtung nach außen */
export function cadPorts(frames: ModelFrame[] | undefined, toAsset: THREE.Matrix4, info?: Record<string, string>): Port[] {
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  return (frames ?? []).filter((f) => isDockFrame(f.name)).map((f) => {
    const p = new THREE.Vector3(...f.origin).applyMatrix4(toAsset);
    const d = new THREE.Vector3(...f.z).transformDirection(toAsset);
    const i = info?.[f.name];
    return { name: f.name, source: 'cad', pos: p.toArray().map(r) as V3, dir: d.toArray().map((v) => Math.round(v * 1e4) / 1e4 + 0) as V3, ...(i ? { info: i } : {}) };
  });
}

/** 0.102: Kasten (Generator-/Modell-Koordinaten) in Asset-Koordinaten umrechnen */
/** 0.112: Punkt (Generator-Koordinaten) in Asset-Koordinaten, auf 0,1 mm */
export function pointToAsset(p: V3, toAsset: THREE.Matrix4): V3 {
  const v = new THREE.Vector3(...p).applyMatrix4(toAsset);
  return [v.x, v.y, v.z].map((x) => Math.round(x * 10) / 10 + 0) as V3;
}

export function boxToAsset(min: V3, max: V3, toAsset: THREE.Matrix4): THREE.Box3 {
  return new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)).applyMatrix4(toAsset);
}

export const PORT_COLORS: Record<Port['source'], number> = { auto: 0x94a3b8, cad: 0x8b5cf6, hand: 0x16a34a, ins: 0xf97316 };

/**
 * 0.075 (Basti): automatische Punkte je Richtung eigene Farbe –
 * rechts/links (X) rot, vorne/hinten (Y) gelb, oben/unten (Z) grau (0.078 Basti). lila/grün/orange bleiben für Solid Edge/Hand/YE.
 */
export const AXIS_COLORS: Record<PortAxis, number> = { x: 0xdc2626, y: 0xeab308, z: 0x94a3b8 };
/** Farbe eines Punkts (automatische nach Richtung) */
export const portColor = (p: Pick<Port, 'dir' | 'source'>) => (p.source === 'auto' ? AXIS_COLORS[portAxis(p)] : PORT_COLORS[p.source]);
export { portClass };

/**
 * 0.108: Drehung eines Generator-Bauteils (GenDerived.turn, 3×3 in Generator-Koordinaten) als Matrix in Asset-Koordinaten:
 * toAsset · Drehung · toAsset⁻¹ (toAsset = Generator → Asset). null = keine Drehung.
 */
export function genTurnMatrix(turn: number[] | undefined, toAsset: THREE.Matrix4 | null): THREE.Matrix4 | null {
  if (!turn || turn.length !== 9) return null;
  const t = turn;
  const m = new THREE.Matrix4().set(t[0], t[1], t[2], 0, t[3], t[4], t[5], 0, t[6], t[7], t[8], 0, 0, 0, 0, 1);
  if (!toAsset) return m;
  return toAsset.clone().multiply(m).multiply(toAsset.clone().invert());
}

/** 0.108: Punkte mitdrehen (Lage und Richtung); m = null lässt sie, wie sie sind */
export function turnPorts(ports: Port[], m: THREE.Matrix4 | null): Port[] {
  if (!m) return ports;
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  const rd = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
  return ports.map((p) => {
    const pos = new THREE.Vector3(...p.pos).applyMatrix4(m);
    const dir = new THREE.Vector3(...p.dir).transformDirection(m);
    return { ...p, pos: [r(pos.x), r(pos.y), r(pos.z)] as V3, dir: [rd(dir.x), rd(dir.y), rd(dir.z)] as V3 };
  });
}

/** 0.424: Schlüssel eines Punkts fürs Ein-/Ausblenden (Art + Name, bleibt beim Verschieben gleich) */
export const portKey = (p: Pick<Port, 'source' | 'name'>) => `${p.source}:${p.name}`;
