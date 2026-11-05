import * as THREE from 'three';
import type { GlbStretch } from '@/domain/templates';

/**
 * GLB-Dateien als Bauteile von Vorlagen.
 * Die Dateien werden einmal geladen, in App-Koordinaten (mm, Z oben) umgerechnet und
 * zwischengespeichert. Der Aufbau des 3D-Modells ist danach ohne Warten möglich.
 */

interface Baked {
  meshes: { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] }[];
  box: THREE.Box3;
}

const baked = new Map<string, Baked>();
const loading = new Map<string, Promise<void>>();
const stretched = new Map<string, Baked>();

/** Datei laden (falls noch nicht geschehen). url liefert eine lokale Adresse der Datei. */
export function loadGlbParts(fileIds: string[], url: (id: string) => Promise<string>): Promise<void> {
  return Promise.all(fileIds.filter((id) => !baked.has(id)).map((id) => {
    if (!loading.has(id)) {
      const p = (async () => {
        const [{ gltfLoader, gltfToApp }, u] = await Promise.all([import('./viewer'), url(id)]);
        const gltf = await gltfLoader().loadAsync(u);
        addGlbPart(id, gltfToApp(gltf.scene));
      })();
      p.catch(() => loading.delete(id));
      loading.set(id, p);
    }
    return loading.get(id)!.catch(() => { /* Platzhalter wird gezeigt */ });
  })).then(() => {});
}

/** Bereits umgerechnetes Objekt (mm, Z oben) als Datei eintragen */
export function addGlbPart(id: string, root: THREE.Object3D): void {
  baked.set(id, bake(root));
}

/** GLB-Inhalt prüfen und umrechnen (beim Hochladen), ohne ihn zu speichern */
export async function parseGlb(data: ArrayBuffer): Promise<{ size: THREE.Vector3; triangles: number }> {
  const { gltfLoader, gltfToApp } = await import('./viewer');
  const gltf = await gltfLoader().parseAsync(data, '');
  const b = bake(gltfToApp(gltf.scene));
  const triangles = b.meshes.reduce((s, m) => s + (m.geo.index ? m.geo.index.count : m.geo.getAttribute('position').count) / 3, 0);
  b.meshes.forEach((m) => m.geo.dispose());
  return { size: b.box.getSize(new THREE.Vector3()), triangles };
}

/** Außenmaße der geladenen Datei in mm (undefined = noch nicht geladen) */
export function glbBox(fileId: string): THREE.Box3 | undefined {
  return baked.get(fileId)?.box;
}

/** Alle Meshes mit ihrer Lage in eine flache Liste übernehmen (Geometrie in mm, Z oben) */
function bake(root: THREE.Object3D): Baked {
  root.updateMatrixWorld(true);
  const meshes: Baked['meshes'] = [];
  const box = new THREE.Box3();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = (o.geometry as THREE.BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    geo.computeBoundingBox();
    box.union(geo.boundingBox!);
    meshes.push({ geo, mat: o.material });
  });
  if (box.isEmpty()) box.set(new THREE.Vector3(), new THREE.Vector3());
  return { meshes, box };
}

const AX = { x: 0, y: 1, z: 2 } as const;

/** Dehnzone anwenden: Punkte hinter der Zone verschieben, Punkte in der Zone gleichmäßig strecken */
function stretch(b: Baked, s: GlbStretch): Baked {
  const i = AX[s.axis];
  const lo = b.box.min.getComponent(i);
  const hi = b.box.max.getComponent(i);
  const zone = s.to - s.from;
  const delta = Math.max(s.len - (hi - lo), -zone * 0.99); // Zone höchstens auf 1 % stauchen
  const k = (zone + delta) / zone;
  const meshes = b.meshes.map(({ geo, mat }) => {
    const g = geo.clone();
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let n = 0; n < pos.count; n++) {
      const c = pos.getComponent(n, i);
      if (c > s.to) pos.setComponent(n, i, c + delta);
      else if (c > s.from) pos.setComponent(n, i, s.from + (c - s.from) * k);
    }
    pos.needsUpdate = true;
    // Normalen bleiben: achsparallele Flächen ändern beim Dehnen ihre Richtung nicht, Kanten bleiben scharf
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return { geo: g, mat };
  });
  const box = b.box.clone();
  if (hi > s.to) box.max.setComponent(i, hi + delta);
  else if (hi > s.from) box.max.setComponent(i, s.from + (hi - s.from) * k);
  return { meshes, box };
}

/** Ein Stück als 3D-Objekt (Nullpunkt der Datei im Ursprung). Noch nicht geladen: grauer Würfel als Platzhalter. */
export function glbObject(fileId: string, s?: GlbStretch): THREE.Group {
  const g = new THREE.Group();
  const b = baked.get(fileId);
  if (!b) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshStandardMaterial({ color: 0xbbbbbb, transparent: true, opacity: 0.5 }));
    m.position.z = 50;
    g.add(m);
    return g;
  }
  let src = b;
  if (s) {
    const key = `${fileId}|${s.axis}|${s.from}|${s.to}|${s.len}`;
    let hit = stretched.get(key);
    if (!hit) {
      if (stretched.size > 200) {
        stretched.forEach((x) => x.meshes.forEach((m) => m.geo.dispose()));
        stretched.clear();
      }
      hit = stretch(b, s);
      stretched.set(key, hit);
    }
    src = hit;
  }
  // Geometrie wird geteilt (nicht kopiert): viele Stücke derselben Datei kosten kaum Speicher
  for (const m of src.meshes) {
    const mesh = new THREE.Mesh(m.geo, m.mat);
    mesh.userData.shared = true;
    g.add(mesh);
  }
  return g;
}
