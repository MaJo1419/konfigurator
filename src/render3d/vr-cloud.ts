/**
 * 0.493 (Basti): Punktwolken (3D-Scans der Halle) auch in der VR. Die Wolken am PC bleiben unverändert –
 * hier entstehen leichte Kopien: Punkte teilen sich die Daten, nur bei sehr vielen Punkten wird ausgedünnt
 * (jeder n-te Punkt), weil die Brille ein Handy-Chip ist.
 */
import * as THREE from 'three';

/** so viele Punkte zeigt die Brille höchstens (alle Wolken zusammen) */
export const VR_CLOUD_BUDGET = 3_000_000;

/** jeden wievielten Punkt nehmen, damit `total` ins Budget passt */
export function cloudStride(total: number, budget = VR_CLOUD_BUDGET): number {
  return total <= budget ? 1 : Math.ceil(total / budget);
}

/** sichtbare Wolken aus `root` (Gruppe der Punktwolken) für die VR-Szene */
export function vrClouds(root: THREE.Object3D | null | undefined): { group: THREE.Group; points: number; stride: number; shown: number } {
  const group = new THREE.Group();
  group.name = 'vr-clouds';
  if (!root) return { group, points: 0, stride: 1, shown: 0 };
  root.updateMatrixWorld(true);
  const src: THREE.Points[] = [];
  // 0.506 (Basti): auch am PC ausgeblendete Wolken mitnehmen (in der Brille über ☁ einschaltbar); rote Kollisionspunkte nicht
  let shown = 0;
  const walk = (o: THREE.Object3D) => {
    if (o.name === 'cloud-clash') return;
    if ((o as THREE.Points).isPoints && (o as THREE.Points).geometry?.getAttribute('position')) { src.push(o as THREE.Points); if (o.visible) shown++; }
    for (const c of o.children) walk(c);
  };
  walk(root);
  const total = src.reduce((n, p) => n + (p.geometry.getAttribute('position')?.count ?? 0), 0);
  const stride = cloudStride(total);
  let points = 0;
  for (const p of src) {
    const g0 = p.geometry;
    const pos = g0.getAttribute('position') as THREE.BufferAttribute;
    if (!pos) continue;
    let g: THREE.BufferGeometry;
    if (stride === 1) g = g0; // Daten teilen
    else {
      g = new THREE.BufferGeometry();
      const n = Math.floor(pos.count / stride);
      for (const [name, a] of Object.entries(g0.attributes) as [string, THREE.BufferAttribute][]) {
        const Arr = a.array.constructor as new (n: number) => THREE.TypedArray;
        const out = new Arr(n * a.itemSize);
        for (let i = 0; i < n; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.array[i * stride * a.itemSize + c];
        g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
      }
      g.userData.vrOwn = true;
    }
    const m0 = p.material as THREE.PointsMaterial;
    const m = m0.clone();
    // in der Brille etwas dicker, sonst flimmern einzelne Pixel
    m.size = Math.max(3, m0.size + 1);
    const q = new THREE.Points(g, m);
    q.matrixAutoUpdate = false;
    q.matrix.copy(p.matrixWorld);
    q.matrixWorldNeedsUpdate = true;
    q.renderOrder = p.renderOrder;
    q.raycast = () => {};
    group.add(q);
    points += g.getAttribute('position').count;
  }
  return { group, points, stride, shown };
}

/** VR-Kopie wieder freigeben (geteilte Daten bleiben) */
export function disposeVrClouds(group: THREE.Group): void {
  for (const c of group.children) {
    const p = c as THREE.Points;
    if (p.geometry.userData.vrOwn) p.geometry.dispose();
    (p.material as THREE.Material).dispose();
  }
  group.removeFromParent();
  group.clear();
}
