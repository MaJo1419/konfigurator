import * as THREE from 'three';

/**
 * Zeichnungsansicht: Modell weiß, nur schwarze Linien wie auf einer technischen Zeichnung.
 * Gezeigt werden die echten Körperkanten (Knick > KANTEN_WINKEL, offene Ränder) und die
 * Umrisslinien runder Flächen (z. B. Mantel einer Welle), die je nach Blickrichtung neu berechnet werden.
 * Verdeckte Linien werden vom weißen Modell verdeckt.
 */
const KANTEN_WINKEL = 25; // Grad
const LINIE = 0x111111;

interface MeshLines {
  mesh: THREE.Mesh;
  material: THREE.Material | THREE.Material[];
  feature: THREE.LineSegments;
  outline: THREE.LineSegments;
  /** glatte Kanten: je 6 Zahlen Punkte a, b und 6 Zahlen Flächennormalen n1, n2 (Mesh-Koordinaten) */
  smooth: Float32Array;
  normals: Float32Array;
  buf: Float32Array;
}

export interface Drawing {
  /** Umrisslinien zur aktuellen Blickrichtung berechnen (bei jeder Drehung der Ansicht) */
  update(camera: THREE.Camera): void;
  /** Ursprüngliche Darstellung wiederherstellen */
  dispose(): void;
}

export function createDrawing(content: THREE.Object3D): Drawing {
  const fill = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    // Fläche etwas nach hinten schieben, damit die Linien darauf sichtbar bleiben
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  const lineMat = new THREE.LineBasicMaterial({ color: LINIE });
  const items: MeshLines[] = [];
  const cos = Math.cos((KANTEN_WINKEL * Math.PI) / 180);

  content.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    const { feature, smooth, normals } = edgesOf(mesh.geometry, cos);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(feature, 3));
    const fl = new THREE.LineSegments(fg, lineMat);
    const buf = new Float32Array(smooth.length);
    const og = new THREE.BufferGeometry();
    og.setAttribute('position', new THREE.BufferAttribute(buf, 3).setUsage(THREE.DynamicDrawUsage));
    og.setDrawRange(0, 0);
    const ol = new THREE.LineSegments(og, lineMat);
    ol.frustumCulled = false;
    fl.raycast = () => {}; ol.raycast = () => {}; // Linien nicht anklickbar (Messen trifft das Modell)
    mesh.add(fl, ol);
    items.push({ mesh, material: mesh.material, feature: fl, outline: ol, smooth, normals, buf });
    mesh.material = fill;
  });

  const dir = new THREE.Vector3();
  const inv = new THREE.Matrix4();
  let last = '';
  return {
    update(camera) {
      camera.getWorldDirection(dir);
      const key = dir.toArray().map((v) => v.toFixed(5)).join();
      if (key === last) return;
      last = key;
      for (const it of items) {
        // Blickrichtung in Mesh-Koordinaten (Parallelprojektion: überall gleich)
        inv.copy(it.mesh.matrixWorld).invert();
        const d = dir.clone().transformDirection(inv);
        const { smooth: s, normals: n, buf } = it;
        let k = 0;
        for (let i = 0; i < n.length; i += 6) {
          const a = n[i] * d.x + n[i + 1] * d.y + n[i + 2] * d.z;
          const b = n[i + 3] * d.x + n[i + 4] * d.y + n[i + 5] * d.z;
          if ((a < 0) !== (b < 0)) { for (let j = 0; j < 6; j++) buf[k + j] = s[i + j]; k += 6; }
        }
        const g = it.outline.geometry;
        (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        g.setDrawRange(0, k / 3);
      }
    },
    dispose() {
      for (const it of items) {
        it.mesh.material = it.material;
        it.mesh.remove(it.feature, it.outline);
        it.feature.geometry.dispose();
        it.outline.geometry.dispose();
      }
      fill.dispose();
      lineMat.dispose();
    },
  };
}

/** Kanten eines Netzes einteilen: Körperkanten (fest) und glatte Kanten mit ihren beiden Flächennormalen */
export function edgesOf(geometry: THREE.BufferGeometry, cos: number) {
  // gleiche Punkte zusammenführen (Normalen/UV trennen sonst die Flächen)
  const attr = geometry.attributes.position;
  const src = geometry.index;
  const nIdx = src ? src.count : attr.count;
  const remap = new Int32Array(attr.count);
  const ids = new Map<string, number>();
  const posArr: number[] = [];
  const box = new THREE.Box3().setFromBufferAttribute(attr as THREE.BufferAttribute);
  const eps = Math.max(box.getSize(new THREE.Vector3()).length() * 1e-7, 1e-12);
  for (let i = 0; i < attr.count; i++) {
    const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i);
    const k = `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;
    let id = ids.get(k);
    if (id === undefined) { id = ids.size; ids.set(k, id); posArr.push(x, y, z); }
    remap[i] = id;
  }
  const pos = new Float32Array(posArr);
  const idx = new Uint32Array(nIdx);
  for (let i = 0; i < nIdx; i++) idx[i] = remap[src ? src.getX(i) : i];
  const nTri = Math.floor(nIdx / 3);
  const nV = ids.size;

  const fn = new Float32Array(nTri * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < nTri; t++) {
    a.fromArray(pos, idx[t * 3] * 3); b.fromArray(pos, idx[t * 3 + 1] * 3); c.fromArray(pos, idx[t * 3 + 2] * 3);
    c.sub(b); a.sub(b); c.cross(a);
    const l = c.length();
    if (l > 0) c.divideScalar(l);
    fn[t * 3] = c.x; fn[t * 3 + 1] = c.y; fn[t * 3 + 2] = c.z;
  }

  const open = new Map<number, number>(); // Kante → erstes Dreieck
  const feature: number[] = [];
  const smooth: number[] = [];
  const normals: number[] = [];
  const push = (out: number[], v1: number, v2: number) => {
    out.push(pos[v1 * 3], pos[v1 * 3 + 1], pos[v1 * 3 + 2], pos[v2 * 3], pos[v2 * 3 + 1], pos[v2 * 3 + 2]);
  };
  for (let t = 0; t < nTri; t++) {
    for (let e = 0; e < 3; e++) {
      const v1 = idx[t * 3 + e], v2 = idx[t * 3 + ((e + 1) % 3)];
      if (v1 === v2) continue;
      const key = v1 < v2 ? v1 * nV + v2 : v2 * nV + v1;
      const t2 = open.get(key);
      if (t2 === undefined) { open.set(key, t); continue; }
      open.delete(key);
      const d = fn[t * 3] * fn[t2 * 3] + fn[t * 3 + 1] * fn[t2 * 3 + 1] + fn[t * 3 + 2] * fn[t2 * 3 + 2];
      if (d < cos) push(feature, v1, v2);
      else if (d < 0.99999) { // ebene Flächen haben nie eine Umrisslinie in der Mitte
        push(smooth, v1, v2);
        normals.push(fn[t * 3], fn[t * 3 + 1], fn[t * 3 + 2], fn[t2 * 3], fn[t2 * 3 + 1], fn[t2 * 3 + 2]);
      }
    }
  }
  // offene Ränder (nur ein Dreieck) sind ebenfalls sichtbare Kanten
  for (const key of open.keys()) push(feature, Math.floor(key / nV), key % nV);
  return { feature: new Float32Array(feature), smooth: new Float32Array(smooth), normals: new Float32Array(normals) };
}
