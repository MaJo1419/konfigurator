import * as THREE from 'three';
import { AR_GAP, AR_WALL, arShape } from '@/domain/generators/ar';
import type { GenContext, GenValues } from '@/domain/generators';

/**
 * 3D-Grundkörper Rollentransporteur „Ar“ (0.102) aus einfachen Körpern:
 * Rollen, Wangen links/rechts, Lager, Füße mit Querstreben, Antrieb (Getriebe, Motor hängt darunter),
 * Kettenschutz bzw. Riemenschutz je Antrieb. Generator-Koordinaten wie in domain/generators/ar.ts.
 * 0.103 Aufbau-Bausteine: Rollenform (zylindrisch/doppelkonisch), Rahmen (Wangen/Kasten),
 * Füße (Stützen/verstellbar/keine), Lage des Antriebs (seitlich/unten).
 */
export function buildAr(values: GenValues, ctx: GenContext): THREE.Object3D {
  const s = arShape(values, ctx);
  const g = new THREE.Group();
  const mat = {
    frame: new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.55, metalness: 0.15 }),
    panel: new THREE.MeshStandardMaterial({ color: 0xd9a406, roughness: 0.6, metalness: 0.1 }),
    roll: new THREE.MeshStandardMaterial({ color: 0xd5dbe3, roughness: 0.35, metalness: 0.25 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.3 }),
    motor: new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5, metalness: 0.4 }),
    guard: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6, metalness: 0.2 }),
  };
  const box = (w: number, l: number, h: number, x: number, y: number, z: number, m: THREE.Material) => {
    if (w <= 0 || l <= 0 || h <= 0) return;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, l, h), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  /** Zylinder quer (Achse X) */
  const cylX = (r: number, len: number, x: number, y: number, z: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 28), m);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  /** Zylinder stehend (Achse Z) */
  const cylZ = (r: number, len: number, x: number, y: number, z: number, m: THREE.Material) => {
    if (len <= 0) return;
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 24), m);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  /** Doppelkonische Rolle (V-Form): außen voller Ø, in der Mitte 60 % */
  const vRoll = (r: number, len: number, y: number, z: number) => {
    const h = len / 2;
    const pts = [new THREE.Vector2(0, -h), new THREE.Vector2(r, -h), new THREE.Vector2(r * 0.6, 0), new THREE.Vector2(r, h), new THREE.Vector2(0, h)];
    const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), mat.roll);
    mesh.rotation.z = Math.PI / 2; // Drehachse Y → X
    mesh.position.set(0, y, z);
    g.add(mesh);
  };

  const r = s.d / 2;
  const axisZ = s.hoehe - r;
  const yOf = (i: number) => s.anfang + i * s.teilung;
  const inner = s.breite / 2 + AR_GAP;         // Innenseite Wange
  const wallX = inner + AR_WALL / 2;            // Mitte Wange
  const outer = inner + AR_WALL;                // Außenseite Wange
  // Wange: Oberkante etwas über der Rollenachse, aber unter der Oberkante Rolle
  const wTop = Math.min(s.hoehe - 10, axisZ + Math.min(40, r * 0.5));
  const kasten = s.rahmen === 'kasten';
  const noFeet = !kasten && s.fuesse === 'keine';
  // ohne Füße steht der Rahmen mit seiner Unterkante auf dem Unterbau; Kasten reicht bis zum Boden
  const wH = kasten ? wTop : Math.min(Math.max(160, r * 1.2), wTop);
  const wBottom = wTop - wH;

  // Rollen mit Welle
  for (let i = 0; i < s.rollen; i++) {
    if (s.rolle === 'doppelkonisch') vRoll(r, s.breite, yOf(i), axisZ);
    else cylX(r, s.breite, 0, yOf(i), axisZ, mat.roll);
    cylX(Math.min(30, r * 0.3), 2 * outer + 80, 0, yOf(i), axisZ, mat.dark);
  }
  // Wangen (bzw. Kasten-Seitenwände) und Lager
  for (const sx of [-1, 1]) {
    box(AR_WALL, s.laenge, wH, sx * wallX, s.laenge / 2, wTop - wH / 2, kasten ? mat.panel : mat.frame);
    for (let i = 0; i < s.rollen; i++) box(60, Math.min(140, s.d * 0.6), Math.min(140, s.d * 0.6), sx * (outer + 30), yOf(i), axisZ, mat.dark);
  }
  if (kasten) {
    // Stirnwände vorne und hinten unter den Rollen, Sockelleiste
    const endH = Math.max(0, axisZ - r - 20);
    for (const y of [AR_WALL / 2, s.laenge - AR_WALL / 2]) box(2 * outer, AR_WALL, endH, 0, y, endH / 2, mat.panel);
    for (const sx of [-1, 1]) box(AR_WALL + 6, s.laenge, 60, sx * wallX, s.laenge / 2, 30, mat.dark);
  }

  // Füße: an beiden Enden, dazwischen höchstens alle 2500 mm
  const legW = 100;
  const ends = [Math.min(legW, s.laenge / 2), Math.max(s.laenge - legW, s.laenge / 2)];
  const fields = Math.max(1, Math.ceil((ends[1] - ends[0]) / 2500));
  const legYs = ends[1] - ends[0] < legW ? [s.laenge / 2] : Array.from({ length: fields + 1 }, (_, k) => ends[0] + ((ends[1] - ends[0]) * k) / fields);
  if (!kasten && !noFeet && wBottom > 0) for (const y of legYs) {
    for (const sx of [-1, 1]) {
      if (s.fuesse === 'verstellbar') {
        // Rohrstütze, Spindel und runder Teller
        const spindle = Math.min(180, wBottom * 0.4);
        box(legW * 0.7, legW * 0.7, wBottom - spindle, sx * wallX, y, spindle + (wBottom - spindle) / 2, mat.frame);
        cylZ(18, spindle, sx * wallX, y, spindle / 2, mat.dark);
        box(80, 80, 20, sx * wallX, y, spindle - 10, mat.dark); // Mutter
        cylZ(80, 14, sx * wallX, y, 7, mat.dark);
      } else {
        box(legW * 0.8, legW, wBottom, sx * wallX, y, wBottom / 2, mat.frame);
        box(legW * 1.8, legW * 1.8, 12, sx * wallX, y, 6, mat.dark); // Fußplatte
      }
    }
    const zq = Math.min(250, wBottom * 0.4);
    box(2 * wallX, 60, 60, 0, y, zq, mat.frame); // Querstrebe
  }
  if (noFeet) for (const y of legYs) box(2 * wallX, 80, 80, 0, y, wBottom + 40, mat.frame); // Traverse auf dem Unterbau

  // Antrieb: Kettenschutz über alle Rollen bzw. Riemenschutz je 3 Rollen außen an der Antriebsseite
  const guardX = s.side * (outer + 60 + 20);
  const guardH = Math.min(s.d * 0.9, 260);
  const span = (a: number, b: number) => box(40, yOf(b) - yOf(a) + s.d * 0.7, guardH, guardX, (yOf(a) + yOf(b)) / 2, axisZ, mat.guard);
  if (s.antrieb === 'kette') span(0, s.rollen - 1);
  else for (const i of s.drives) span(Math.max(0, i - 2), i);
  const gs = Math.min(260, Math.max(160, s.d));
  for (const i of s.drives) {
    if (s.antriebLage === 'unten') {
      // Getriebe unter dem Rahmen auf der Antriebsseite, Motor liegt quer zur Mitte hin
      const gz = Math.max(gs / 2 + 20, axisZ - r - 40 - gs / 2);
      const gx = s.side * (inner - gs / 2 - 20);
      box(gs, gs, gs, gx, yOf(i), gz, mat.dark);
      const len = Math.min(380, Math.max(0, inner * 2 - gs - 60));
      if (len > 60) cylX(95, len, gx - s.side * (gs / 2 + len / 2), yOf(i), gz, mat.motor);
      // Verbindung Getriebe → Welle (Kettenkasten senkrecht außen)
      box(40, gs * 0.6, axisZ - gz, guardX, yOf(i), (axisZ + gz) / 2, mat.guard);
    } else {
      const gx = s.side * (outer + 60 + 40 + 90);
      box(180, gs, gs, gx, yOf(i), axisZ, mat.dark);
      const len = Math.min(380, axisZ - gs / 2 - 30);
      if (len > 60) cylZ(95, len, gx, yOf(i), axisZ - gs / 2 - len / 2, mat.motor); // Motor hängt unter dem Getriebe
    }
  }
  return g;
}
