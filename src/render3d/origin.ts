import * as THREE from 'three';
import { isBasisFrame, type ModelFrame, type OriginDef, type OriginPreset } from '@/domain/catalog';

/** Koordinatensystem „Basis“ suchen (Groß-/Kleinschreibung egal) */
export const findIns = (frames?: ModelFrame[]) => frames?.find((f) => isBasisFrame(f.name));

/** Standard, wenn nichts eingestellt ist: Koordinatensystem „Basis“, sonst unten Mitte */
export function defaultOrigin(frames?: ModelFrame[]): OriginDef {
  return { preset: findIns(frames) ? 'ins' : 'unten-mitte', offset: [0, 0, 0], rotZ: 0 };
}

/** Tatsächlich verwendete Vorgabe („Basis“ fällt auf „unten Mitte“ zurück, wenn es fehlt) */
export function effectivePreset(def: OriginDef, frames?: ModelFrame[]): OriginPreset {
  return def.preset === 'ins' && !findIns(frames) ? 'unten-mitte' : def.preset;
}

/**
 * Umrechnung Modell-Koordinaten (wie in Solid Edge, mm, Z oben) → Asset-Koordinaten
 * (Nullpunkt im Ursprung, Achsen wie beim Einfügen in die Anlage).
 */
export function originMatrix(def: OriginDef, box: THREE.Box3, frames?: ModelFrame[]): THREE.Matrix4 {
  const preset = effectivePreset(def, frames);
  const p = new THREE.Vector3();
  const rot = new THREE.Matrix4(); // Modell-Achsen → Asset-Achsen
  if (preset === 'ins') {
    const f = findIns(frames)!;
    const z = new THREE.Vector3(...f.z).normalize();
    const x = new THREE.Vector3(...f.x).normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    x.crossVectors(y, z).normalize();
    rot.makeBasis(x, y, z).transpose(); // Inverse einer Drehung = Transponierte
    p.set(...f.origin);
  } else if (preset === 'unten-mitte' && !box.isEmpty()) {
    p.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z);
  } else if (preset === 'unten-ecke' && !box.isEmpty()) {
    p.set(box.min.x, box.min.y, box.min.z);
  }
  const m = new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
  m.premultiply(rot);
  m.premultiply(new THREE.Matrix4().makeRotationZ((def.rotZ * Math.PI) / 180)); // Modell gegen den Uhrzeigersinn drehen (von oben gesehen)
  m.premultiply(new THREE.Matrix4().makeTranslation(-def.offset[0], -def.offset[1], -def.offset[2]));
  return m;
}
