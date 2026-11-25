import * as THREE from 'three';

/**
 * 0.298 (Basti): Rahmenauswahl wie in AutoCAD.
 * Rahmen von links nach rechts (durchgezogen) = nur, was ganz im Rahmen liegt („Fenster“);
 * von rechts nach links (gestrichelt) = alles, was den Rahmen berührt („Kreuzen“).
 * Im 3D zählt der Außenkasten jedes Elements, so wie er auf dem Bildschirm erscheint.
 */
export interface ScreenRect { x0: number; y0: number; x1: number; y1: number }

/** Rahmen aus Start- und Endpunkt (Bildschirm-Pixel) */
export function rectFrom(a: { x: number; y: number }, b: { x: number; y: number }): ScreenRect {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/** von rechts nach links aufgezogen = Kreuzen (berührt reicht) */
export const isCrossing = (start: { x: number }, end: { x: number }) => end.x < start.x;

export const inside = (a: ScreenRect, r: ScreenRect) => a.x0 >= r.x0 && a.y0 >= r.y0 && a.x1 <= r.x1 && a.y1 <= r.y1;
export const touches = (a: ScreenRect, r: ScreenRect) => a.x0 <= r.x1 && r.x0 <= a.x1 && a.y0 <= r.y1 && r.y0 <= a.y1;

/** Außenkasten (lokal) eines Elements → Fläche auf dem Bildschirm (Pixel ab linker oberer Ecke der Leinwand) */
export function screenBounds(box: THREE.Box3, matrixWorld: THREE.Matrix4, camera: THREE.Camera, w: number, h: number): ScreenRect | null {
  if (box.isEmpty()) return null;
  const v = new THREE.Vector3();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(matrixWorld).project(camera);
    const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
    x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
  }
  return { x0, y0, x1, y1 };
}

export interface BoxItem { uid: string; box: THREE.Box3; matrixWorld: THREE.Matrix4 }

/** Elemente im Rahmen: Fenster = ganz drin, Kreuzen = berührt */
export function boxHits(items: BoxItem[], r: ScreenRect, crossing: boolean, camera: THREE.Camera, w: number, h: number): string[] {
  const out: string[] = [];
  for (const it of items) {
    const s = screenBounds(it.box, it.matrixWorld, camera, w, h);
    if (s && (crossing ? touches(s, r) : inside(s, r))) out.push(it.uid);
  }
  return out;
}
