import * as THREE from 'three';
import type { Asset, ModelFrame } from '@/domain/catalog';
import { autoPorts, handPorts, isDockFrame, type Port, type PortDef, type V3 } from '@/domain/ports';

/**
 * Alle Anschlusspunkte eines Assets in Asset-Koordinaten.
 * box = Außenmaße in Asset-Koordinaten, toAsset = Umrechnung Modell → Asset (Ausrichtung + Nullpunkt).
 */
export function assetPorts(
  a: Pick<Asset, 'noAutoPorts' | 'ports'> & { model?: { frames?: ModelFrame[] } },
  box: THREE.Box3 | null,
  toAsset: THREE.Matrix4 | null,
  hand?: PortDef[],
): Port[] {
  const out: Port[] = [];
  if (!a.noAutoPorts && box && !box.isEmpty()) out.push(...autoPorts(box.min.toArray() as V3, box.max.toArray() as V3));
  if (toAsset) out.push(...cadPorts(a.model?.frames, toAsset));
  out.push(...handPorts(hand ?? a.ports));
  return out;
}

/** Koordinatensysteme DOCK… aus Solid Edge: Ursprung = Punkt, Z-Achse = Richtung nach außen */
export function cadPorts(frames: ModelFrame[] | undefined, toAsset: THREE.Matrix4): Port[] {
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  return (frames ?? []).filter((f) => isDockFrame(f.name)).map((f) => {
    const p = new THREE.Vector3(...f.origin).applyMatrix4(toAsset);
    const d = new THREE.Vector3(...f.z).transformDirection(toAsset);
    return { name: f.name, source: 'cad', pos: p.toArray().map(r) as V3, dir: d.toArray().map((v) => Math.round(v * 1e4) / 1e4 + 0) as V3 };
  });
}

export const PORT_COLORS: Record<Port['source'], number> = { auto: 0x94a3b8, cad: 0x8b5cf6, hand: 0x16a34a };
