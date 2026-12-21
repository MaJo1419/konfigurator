/**
 * 0.502 (Basti): Vorschau-Würfel in der VR – ein kleiner Glaswürfel mit der ganzen Anlage darin und einem roten
 * Punkt „hier stehe ich“. Auf eine Seite des Würfels zeigen + Pinch = von dieser Seite auf die Anlage schauen
 * (OBEN = darüber schweben, VORNE/HINTEN/LINKS/RECHTS = außen davor stehen).
 */
import * as THREE from 'three';

/** Seiten in der Reihenfolge der BoxGeometry-Gruppen: +X, −X, +Y, −Y, +Z, −Z */
export type CubeFace = 'right' | 'left' | 'back' | 'front' | 'top' | 'bottom';
const FACES: CubeFace[] = ['right', 'left', 'back', 'front', 'top', 'bottom'];
const FACE_LABEL: Record<CubeFace, string> = { right: 'RECHTS', left: 'LINKS', back: 'HINTEN', front: 'VORNE', top: 'OBEN', bottom: '' };

/** Kantenlänge des Würfels in mm */
export const CUBE_SIZE = 360;

function faceTexture(label: string, hover: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = hover ? 'rgba(34,211,238,0.45)' : 'rgba(148,163,184,0.12)';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = hover ? '#22d3ee' : 'rgba(226,232,240,0.7)';
  g.lineWidth = hover ? 14 : 6;
  g.strokeRect(3, 3, 250, 250);
  if (label) {
    g.font = 'bold 40px system-ui, sans-serif';
    g.fillStyle = hover ? '#ffffff' : 'rgba(255,255,255,0.85)';
    const w = g.measureText(label).width;
    g.fillText(label, 128 - w / 2, 46);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Ziel-Standort für eine Würfelseite: Füße `at` und Blickrichtung `yaw` (Winkel in der Anlage, 0 = +X).
 * `box` = Anlage (mm). Seiten: außen davor auf dem Boden; oben: über der Mitte.
 */
export function cubeView(face: CubeFace, box: THREE.Box3): { at: THREE.Vector3; yaw: number } | null {
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  const ext = Math.max(s.x, s.y);
  const dist = Math.max(3000, ext * 0.35);
  const floor = Math.min(0, box.min.z);
  switch (face) {
    case 'top': return { at: new THREE.Vector3(c.x, box.min.y - dist * 0.3, box.max.z + Math.max(4000, ext * 0.45)), yaw: Math.PI / 2 };
    case 'front': return { at: new THREE.Vector3(c.x, box.min.y - dist, floor), yaw: Math.PI / 2 };
    case 'back': return { at: new THREE.Vector3(c.x, box.max.y + dist, floor), yaw: -Math.PI / 2 };
    case 'left': return { at: new THREE.Vector3(box.min.x - dist, c.y, floor), yaw: 0 };
    case 'right': return { at: new THREE.Vector3(box.max.x + dist, c.y, floor), yaw: Math.PI };
    default: return null;
  }
}

export class ViewCube {
  readonly group = new THREE.Group();
  readonly box: THREE.Mesh;
  private mats: THREE.MeshBasicMaterial[];
  private model = new THREE.Group();
  private pairs: { src: THREE.Object3D; copy: THREE.Object3D }[] = [];
  private me: THREE.Mesh;
  private scale = 1;
  private center = new THREE.Vector3();
  private hover: CubeFace | null = null;

  /** `src` = eingebackene Netze (werden nur geteilt, nicht kopiert), `content` = Hüllquader der Anlage */
  constructor(src: THREE.Object3D[], private content: THREE.Box3) {
    this.mats = FACES.map((f) => new THREE.MeshBasicMaterial({ map: faceTexture(FACE_LABEL[f], false), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.box = new THREE.Mesh(new THREE.BoxGeometry(CUBE_SIZE, CUBE_SIZE, CUBE_SIZE), this.mats);
    this.box.renderOrder = 15;
    const s = content.getSize(new THREE.Vector3());
    this.scale = (CUBE_SIZE * 0.82) / Math.max(s.x, s.y, s.z, 1);
    content.getCenter(this.center);
    for (const o of src) {
      const m = o as THREE.Mesh;
      if (!m.isMesh) continue;
      const copy = new THREE.Mesh(m.geometry, m.material);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(m.matrix);
      this.model.add(copy);
      this.pairs.push({ src: m, copy });
    }
    this.model.scale.setScalar(this.scale);
    this.model.position.copy(this.center).multiplyScalar(-this.scale);
    this.me = new THREE.Mesh(new THREE.SphereGeometry(9, 12, 8), new THREE.MeshBasicMaterial({ color: 0xef4444, depthTest: false }));
    this.me.renderOrder = 16;
    this.group.add(this.model, this.box, this.me);
    this.group.visible = false;
  }

  /** je Bild: Sichtbarkeit/Lage der Teile übernehmen (Planen, ausgeblendet), Punkt „ich“ setzen */
  step(head: THREE.Vector3): void {
    if (!this.group.visible) return;
    for (const p of this.pairs) {
      p.copy.visible = p.src.visible;
      if (!p.copy.matrix.equals(p.src.matrix)) { p.copy.matrix.copy(p.src.matrix); p.copy.matrixWorldNeedsUpdate = true; }
    }
    const half = CUBE_SIZE / 2 - 10;
    this.me.position.set(
      THREE.MathUtils.clamp((head.x - this.center.x) * this.scale, -half, half),
      THREE.MathUtils.clamp((head.y - this.center.y) * this.scale, -half, half),
      THREE.MathUtils.clamp((head.z - this.center.z) * this.scale, -half, half),
    );
  }

  /** welche Seite trifft der Strahl? (Unterseite zählt nicht) */
  hit(ray: THREE.Ray): { face: CubeFace; dist: number } | null {
    if (!this.group.visible) return null;
    const rc = new THREE.Raycaster(ray.origin, ray.direction);
    this.box.updateMatrixWorld(true);
    const h = rc.intersectObject(this.box, false)[0];
    const f = h?.face ? FACES[h.face.materialIndex] : undefined;
    if (!h || !f || f === 'bottom') return null;
    return { face: f, dist: h.distance };
  }

  setHover(f: CubeFace | null): void {
    if (f === this.hover) return;
    const old = this.hover;
    this.hover = f;
    for (const x of [old, f]) {
      if (!x) continue;
      const m = this.mats[FACES.indexOf(x)]!;
      m.map?.dispose();
      m.map = faceTexture(FACE_LABEL[x], x === f);
      m.needsUpdate = true;
    }
  }

  view(face: CubeFace) { return cubeView(face, this.content); }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.mats) { m.map?.dispose(); m.dispose(); }
    this.box.geometry.dispose();
    this.me.geometry.dispose();
    (this.me.material as THREE.Material).dispose();
  }
}
