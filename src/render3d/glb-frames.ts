import type { Document } from '@gltf-transform/core';
import { isZeroFrame, type ModelFrame } from '@/domain/catalog';

/**
 * 0.390: benannte Koordinatensysteme aus einem GLB lesen (z. B. „ksy-fliencky“ aus Solid Edge).
 * Ein Koordinatensystem ist im GLB ein leerer Knoten (ohne Geometrie und ohne Unterknoten) mit Namen;
 * „ksy-fliencky“ wird auch erkannt, wenn der Knoten Geometrie (z. B. Achsen-Striche) oder Unterknoten hat.
 * Lage und Achsen werden aus glTF (Meter, Y oben) in Modell-Koordinaten (mm, Z oben) umgerechnet –
 * genauso wie das Modell selbst beim Laden (gltfToApp: 90° um X, ×1000).
 */
export function readGlbFrames(doc: Document): ModelFrame[] {
  const out: ModelFrame[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const name = node.getName().trim();
    if (!name || ((node.getMesh() || node.listChildren().length) && !isZeroFrame(name))) continue;
    const e = node.getWorldMatrix();
    const app = (x: number, y: number, z: number): [number, number, number] => [x, -z, y]; // Y oben → Z oben
    const dir = (x: number, y: number, z: number) => {
      const l = Math.hypot(x, y, z) || 1;
      return app(x / l, y / l, z / l).map(round4) as [number, number, number];
    };
    out.push({
      name,
      origin: app(e[12] * 1000, e[13] * 1000, e[14] * 1000).map(round) as [number, number, number],
      x: dir(e[0], e[1], e[2]),
      z: dir(e[8], e[9], e[10]),
    });
    if (out.length >= 500) break;
  }
  return out;
}

const round = (v: number) => Math.round(v * 100) / 100 + 0;
const round4 = (v: number) => Math.round(v * 10000) / 10000 + 0;
