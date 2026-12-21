/**
 * 0.496 (Basti): Planen in der VR – Maschine greifen, verschieben, drehen. Im Ring ✋ einschalten,
 * auf eine Maschine zeigen + Pinch halten = greifen, Hand bewegen = verschieben (waagrecht, 10-mm-Raster),
 * loslassen = abstellen. Danach Tafel mit Drehen ±15°/±90°. Nachfolger in der Kette wandern mit – wie am PC.
 * Gespeichert wird in der Anlage (am PC sofort sichtbar).
 */
import * as THREE from 'three';

/** Raster beim Verschieben (mm) */
export const PLAN_GRID = 10;

export const snapGrid = (v: number, g = PLAN_GRID): number => Math.round(v / g) * g;

/**
 * Bewegung als Matrix: erst um `pivot` (Nullpunkt der gegriffenen Maschine) um `rotDeg` drehen, dann um dx/dy schieben.
 * Passt zu domain/chain.ts carry() (Nachfolger drehen um den Nullpunkt des Vorgängers).
 */
export function planMatrix(dx: number, dy: number, rotDeg: number, pivot: { x: number; y: number }): THREE.Matrix4 {
  const r = (rotDeg * Math.PI) / 180;
  return new THREE.Matrix4().makeTranslation(pivot.x + dx, pivot.y + dy, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(r))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, 0));
}
