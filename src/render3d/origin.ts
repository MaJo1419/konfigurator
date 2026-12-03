import * as THREE from 'three';
import { zeroFrameOf, type ModelFrame, type OriginDef, type OriginPreset } from '@/domain/catalog';

/**
 * Nullpunkt-Koordinatensystem suchen (Groß-/Kleinschreibung egal).
 * 0.390: `zeroKs` (Modell ab 0.390 hochgeladen) → nur „ksy-fliencky“; ältere Modelle → wie bisher „Basis“.
 */
export const findIns = zeroFrameOf;

/**
 * Standard, wenn nichts eingestellt ist: Nullpunkt-Koordinatensystem, sonst unten Mitte.
 * 0.102: parametrische Bauteile: Ursprung des Generators (Einlaufkante, Mitte, Boden).
 */
export function defaultOrigin(frames?: ModelFrame[], generated = false, zeroKs?: boolean): OriginDef {
  return { preset: generated ? 'cad' : findIns(frames, zeroKs) ? 'ins' : 'unten-mitte', offset: [0, 0, 0], rotZ: 0 };
}

/** Tatsächlich verwendete Vorgabe (Koordinatensystem fällt auf „unten Mitte“ zurück, wenn es fehlt) */
export function effectivePreset(def: OriginDef, frames?: ModelFrame[], zeroKs?: boolean): OriginPreset {
  return def.preset === 'ins' && !findIns(frames, zeroKs) ? 'unten-mitte' : def.preset;
}

/** Ausrichtung als Drehmatrix (Einheitsmatrix, wenn keine eingestellt ist) */
export function alignMatrix(def: Pick<OriginDef, 'align'>): THREE.Matrix4 {
  const a = def.align;
  const m = new THREE.Matrix4();
  if (!a || a.length !== 9 || !a.every(Number.isFinite)) return m;
  // Spalten wieder genau senkrecht und gleich lang machen (Rundung beim Speichern)
  const x = new THREE.Vector3(a[0], a[3], a[6]).normalize();
  const y = new THREE.Vector3(a[1], a[4], a[7]);
  y.addScaledVector(x, -y.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  if (!(z.lengthSq() > 0.5)) return m;
  return m.makeBasis(x, y, z);
}

/** Drehmatrix → gespeicherte Form (9 Zahlen, fast ganze Werte werden glatt gerundet); undefined = keine Drehung */
export function alignToDef(m: THREE.Matrix4): number[] | undefined {
  const e = m.elements;
  const rows = [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]].map((v) => {
    const r = Math.round(v);
    return Math.abs(v - r) < 1e-6 ? r + 0 : Math.round(v * 1e9) / 1e9;
  });
  const identity = rows.every((v, i) => v === (i % 4 === 0 ? 1 : 0));
  return identity ? undefined : rows;
}

/**
 * Umrechnung Modell-Koordinaten (wie in Solid Edge, mm, Z oben) → Asset-Koordinaten
 * (Nullpunkt im Ursprung, Achsen wie beim Einfügen in die Anlage).
 * `box`: Außenmaße des bereits ausgerichteten Modells (siehe alignMatrix).
 */
export function originMatrix(def: OriginDef, box: THREE.Box3, frames?: ModelFrame[], zeroKs?: boolean): THREE.Matrix4 {
  const preset = effectivePreset(def, frames, zeroKs);
  const A = alignMatrix(def);
  const p = new THREE.Vector3();
  const rot = new THREE.Matrix4(); // Modell-Achsen → Asset-Achsen
  if (preset === 'ins') {
    const f = findIns(frames, zeroKs)!;
    const z = new THREE.Vector3(...f.z).transformDirection(A);
    const x = new THREE.Vector3(...f.x).transformDirection(A);
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    x.crossVectors(y, z).normalize();
    rot.makeBasis(x, y, z).transpose(); // Inverse einer Drehung = Transponierte
    p.set(...f.origin).applyMatrix4(A);
  } else if (preset === 'unten-mitte' && !box.isEmpty()) {
    p.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z);
  } else if (preset === 'ya-mitte' && !box.isEmpty()) {
    p.set((box.min.x + box.max.x) / 2, box.max.y, box.min.z);
  } else if (preset === 'ye-mitte' && !box.isEmpty()) {
    p.set((box.min.x + box.max.x) / 2, box.min.y, box.min.z);
  } else if (preset === 'unten-ecke' && !box.isEmpty()) {
    p.set(box.min.x, box.min.y, box.min.z);
  }
  const m = new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z);
  m.premultiply(rot);
  m.premultiply(new THREE.Matrix4().makeRotationZ((def.rotZ * Math.PI) / 180)); // Modell gegen den Uhrzeigersinn drehen (von oben gesehen)
  m.premultiply(new THREE.Matrix4().makeTranslation(-def.offset[0], -def.offset[1], -def.offset[2]));
  return m.multiply(A);
}
