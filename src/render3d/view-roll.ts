import * as THREE from 'three';

/**
 * Drehung der Ansicht um die Hochachse Z (0.048) – nur Anzeige, Koordinaten bleiben gleich.
 * Standard (0): Förderrichtung Y läuft auf dem Bildschirm von links nach rechts
 * (Grundriss/„Oben“: +Y nach rechts, +X nach unten; „Schräg“ von vorne rechts).
 * Mit ⟲/⟳ am Würfel in 90°-Schritten drehbar; gemerkt je Browser für alle 3D-Fenster.
 */
const KEY = 'konfigurator.ansichtDrehung';
const Z = new THREE.Vector3(0, 0, 1);
let quarter = read();

function read(): number {
  try { const v = Number(localStorage.getItem(KEY)); return Number.isInteger(v) ? ((v % 4) + 4) % 4 : 0; } catch { return 0; }
}

/** Gedrehte Viertel (0–3) */
export const rollQuarter = () => quarter;

/** um ±1 Viertel weiterdrehen und merken; liefert den Drehwinkel um Z (rad) für die Kamera */
export function stepRoll(delta: 1 | -1): number {
  quarter = (((quarter + delta) % 4) + 4) % 4;
  try { localStorage.setItem(KEY, String(quarter)); } catch { /* ohne Speicher: nur bis zum Neuladen */ }
  return (delta * Math.PI) / 2;
}

/** Richtung (Standard-Lage) auf die aktuelle Drehung umrechnen */
const rolled = (v: THREE.Vector3) => v.applyAxisAngle(Z, (quarter * Math.PI) / 2);

/** Blickrichtung (Kamera vom Ziel aus) für „Schräg“ */
export const homeDir = () => rolled(new THREE.Vector3(1.8, -1.4, 1.1)).normalize();

/** senkrecht von oben/unten: minimal zur Seite kippen, damit Y nach rechts zeigt (bei Drehung entsprechend) */
export const plumbDir = (sign: number) => rolled(new THREE.Vector3(1e-4, 0, 0)).setZ(Math.sign(sign) || 1).normalize();
