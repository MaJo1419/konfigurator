import * as THREE from 'three';

/**
 * 0.453 (Basti): große IFC/STEP-Importe ruckelten im 3D – je Bauteil ein eigenes Netz heißt bei Tekla-Hallen
 * 10.000+ Zeichenaufträge je Bild (mit Schatten doppelt). Fürs Anzeigen werden darum alle Teile gleicher Farbe
 * zu EINEM Netz zusammengefasst (wenige Zeichenaufträge). Die Einzelteile bleiben als unsichtbare Stellvertreter
 * (eigene Ebene PROXY_LAYER, nicht gezeichnet, nicht anklickbar) für Zeichnung je Teil und Kollisionsprüfung.
 * Teile ausblenden = Dreiecke dieses Teils aus dem Sammelnetz nehmen.
 */
export const PROXY_LAYER = 30;

export interface ImportBatch {
  /** Sammelnetze (je Material eins), liegen im Koordinatensystem von `root` */
  meshes: THREE.Mesh[];
  /** ausgeblendete Teile übernehmen (baut nur bei Änderung neu) */
  setOff(off: ReadonlySet<number>): void;
}

interface Range { part: number; start: number; count: number }
interface Bucket { material: THREE.Material; items: { part: number; mesh: THREE.Mesh }[] }

/**
 * `root`: geladenes glTF (Szene), `parts`: Objekte mit userData.part (Nummer). Die Netze der Teile werden zu
 * Stellvertretern (Ebene PROXY_LAYER), die Sammelnetze werden an `root` gehängt.
 */
export function batchImport(root: THREE.Object3D, parts: THREE.Object3D[]): ImportBatch {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<THREE.Material, Bucket>();
  for (const p of parts) {
    const part = p.userData.part as number;
    p.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry?.attributes.position) return;
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      let b = buckets.get(mat);
      if (!b) buckets.set(mat, (b = { material: mat, items: [] }));
      b.items.push({ part, mesh: m });
      m.layers.set(PROXY_LAYER);
      m.castShadow = false;
      m.receiveShadow = false;
    });
  }

  const meshes: THREE.Mesh[] = [];
  const all: { mesh: THREE.Mesh; full: Uint32Array; ranges: Range[] }[] = [];
  const v = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  for (const b of buckets.values()) {
    let nv = 0, ni = 0;
    for (const { mesh } of b.items) {
      const g = mesh.geometry;
      nv += g.attributes.position.count;
      ni += g.index ? g.index.count : g.attributes.position.count;
    }
    if (!ni) continue;
    const pos = new Float32Array(nv * 3);
    const full = new Uint32Array(ni);
    const ranges: Range[] = [];
    let vo = 0, io = 0;
    for (const { part, mesh } of b.items) {
      const g = mesh.geometry;
      const a = g.attributes.position;
      mat.multiplyMatrices(toRoot, mesh.matrixWorld);
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i).applyMatrix4(mat);
        pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
      }
      const start = io;
      if (g.index) for (let i = 0; i < g.index.count; i++) full[io++] = g.index.getX(i) + vo;
      else for (let i = 0; i < a.count; i++) full[io++] = i + vo;
      const last = ranges[ranges.length - 1];
      if (last && last.part === part && last.start + last.count === start) last.count += io - start;
      else ranges.push({ part, start, count: io - start });
      vo += a.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(full, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, b.material);
    mesh.name = 'import-sammelnetz';
    mesh.userData.batch = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meshes.push(mesh);
    all.push({ mesh, full, ranges });
    root.add(mesh);
  }

  let sig = '';
  return {
    meshes,
    setOff(off) {
      const s = [...off].sort((a, c) => a - c).join(',');
      if (s === sig) return;
      sig = s;
      for (const { mesh, full, ranges } of all) {
        const g = mesh.geometry;
        if (!off.size) { g.setIndex(new THREE.BufferAttribute(full, 1)); mesh.visible = true; continue; }
        let n = 0;
        for (const r of ranges) if (!off.has(r.part)) n += r.count;
        const ix = new Uint32Array(n);
        let o = 0;
        for (const r of ranges) if (!off.has(r.part)) { ix.set(full.subarray(r.start, r.start + r.count), o); o += r.count; }
        g.setIndex(new THREE.BufferAttribute(ix, 1));
        mesh.visible = n > 0;
      }
    },
  };
}
