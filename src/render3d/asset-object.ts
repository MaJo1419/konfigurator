import * as THREE from 'three';
import type { Asset } from '@/domain/catalog';
import type { ParamValues } from '@/domain/parametric';
import { vorlageFileIds } from '@/domain/templates';
import { fileUrl } from '@/data/model-storage';
import { buildParametric } from './parametric';
import { loadGlbParts } from './glb-parts';
import { alignMatrix, defaultOrigin, originMatrix } from './origin';
import { gltfLoader, gltfToApp } from './viewer';

/**
 * 3D-Objekt eines Assets in Asset-Koordinaten (Nullpunkt = Ursprung, mm, Z oben, Y = Förderrichtung).
 * Reihenfolge: parametrisch → 3D-Modell → Quader in den Außenmaßen.
 */
export async function buildAssetObject(asset: Asset, params?: ParamValues): Promise<THREE.Object3D> {
  if (asset.parametric) {
    await loadGlbParts(vorlageFileIds(asset.parametric.template), fileUrl);
    return buildParametric(asset.parametric, params);
  }
  let content: THREE.Object3D | null = null;
  if (asset.model) {
    try { content = await modelClone(asset.model.glbPath); } catch { content = null; }
  }
  if (!content) content = box(asset);
  // wie in der Asset-Ansicht: erst ausrichten, dann Nullpunkt
  const def = asset.origin ?? defaultOrigin(asset.model?.frames);
  const holder = new THREE.Group();
  holder.add(content);
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(alignMatrix(def));
  holder.updateMatrixWorld(true);
  const raw = new THREE.Box3().setFromObject(holder, true);
  holder.matrix.copy(originMatrix(def, raw, asset.model?.frames));
  holder.updateMatrixWorld(true);
  const outer = new THREE.Group();
  outer.add(holder);
  return outer;
}

/** Ein Modell wird je Datei nur einmal geladen; jedes Element bekommt eine Kopie mit gemeinsamer Geometrie */
const models = new Map<string, Promise<THREE.Object3D>>();
async function modelClone(path: string): Promise<THREE.Object3D> {
  if (!models.has(path)) {
    const p = (async () => {
      const gltf = await gltfLoader().loadAsync(await fileUrl(path));
      const o = gltfToApp(gltf.scene);
      o.traverse((c) => { c.userData.shared = true; });
      return o;
    })();
    p.catch(() => models.delete(path));
    models.set(path, p);
  }
  const src = await models.get(path)!;
  const copy = src.clone(true);
  copy.traverse((c) => { c.userData.shared = true; });
  return copy;
}

/** Platzhalter-Quader (Unterkante auf 0, mittig in X und Y) */
function box(asset: Asset): THREE.Object3D {
  const d = asset.dims ?? asset.model?.measured ?? { breite: 1000, laenge: 1000, hoehe: 1000 };
  const [b, l, h] = [d.breite || 1000, d.laenge || 1000, d.hoehe || 1000];
  const geo = new THREE.BoxGeometry(b, l, h);
  const color = GROUP_COLORS[asset.category] ?? 0x94a3b8;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.55, roughness: 0.7 }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color }));
  const g = new THREE.Group();
  g.add(mesh, edges);
  g.position.z = h / 2;
  return g;
}

/** Farben wie im Design-System: Maschinen rot, Fördertechnik gelb, sonst grau */
const GROUP_COLORS: Record<string, number> = { MA: 0xef4444, FT: 0xeab308 };
