import * as THREE from 'three';
import { paBounds, type PaDef } from '@/domain/generators/pa';
import type { Part } from '@/domain/catalog';

/**
 * 0.113: 3D-Modelle der Bausteine (Bibliothek) für eigene PA.
 * Vor dem Aufbau einer PA lädt `preloadPaParts` die Modelle (je Baustein einmal je Modellstand);
 * `partObject` gibt danach sofort eine Kopie, mittig um den Ursprung (Position eines Elements = Mittelpunkt).
 * Fehlt ein Modell (noch nicht geladen, gelöscht), zeichnet die PA an seiner Stelle einen grauen Quader.
 * 0.114: selbst gebaute Bausteine werden aus ihren Elementen aufgebaut (auch verschachtelt, höchstens 4 Ebenen).
 */
const byPath = new Map<string, Promise<THREE.Object3D | null>>();
const ready = new Map<string, THREE.Object3D>();
/** Baustein → aktuelle GLB-Datei (vom letzten Laden) */
const pathOf = new Map<string, string>();
/**
 * 0.465 (Basti): Anlage mit eingefrorenen Bausteinen (Project.frozenParts) – deren Stand gilt statt des Katalogs.
 * Die Anlagen-Seite setzt beim Öffnen einen Getter und beim Verlassen wieder null.
 */
let override: (() => Record<string, Part> | undefined) | null = null;
export function setPartOverride(get: (() => Record<string, Part> | undefined) | null): void { override = get; }

export async function preloadPaParts(def: PaDef | undefined, depth = 0): Promise<void> {
  const ids = [...new Set((def?.elements ?? []).filter((e) => e.shape === 'baustein' && e.part?.id).map((e) => e.part!.id))];
  if (!ids.length || depth > 4) return;
  const [{ getPart }, { fileUrl }, { gltfLoader, gltfToApp }] = await Promise.all([
    import('@/data/catalog-repo'), import('@/data/model-storage'), import('../viewer'),
  ]);
  await Promise.all(ids.map(async (id) => {
    try {
      const part = override?.()?.[id] ?? await getPart(id);
      if (part?.build) {
        await preloadPaParts(part.build.def, depth + 1);
        const key = `build:${id}:${part.updatedAt}`;
        pathOf.set(id, key);
        if (!ready.has(key)) {
          const { buildPa } = await import('./pa');
          const o = buildPa(part.build.def, {});
          const b = paBounds(part.build.def, {});
          if (b) o.position.set(...([0, 1, 2].map((a) => -(b.min[a] + b.max[a]) / 2) as [number, number, number]));
          const holder = new THREE.Group();
          holder.add(o);
          holder.updateMatrixWorld(true);
          holder.traverse((x) => { x.userData.shared = true; });
          ready.set(key, holder);
        }
        return;
      }
      const path = part?.model?.glbPath;
      if (!path) { pathOf.delete(id); return; }
      pathOf.set(id, path);
      if (!byPath.has(path)) {
        const p = (async () => {
          const gltf = await gltfLoader().loadAsync(await fileUrl(path));
          const o = gltfToApp(gltf.scene);
          // mittig um den Ursprung
          const holder = new THREE.Group();
          holder.add(o);
          holder.updateMatrixWorld(true);
          const c = new THREE.Box3().setFromObject(holder, true).getCenter(new THREE.Vector3());
          o.position.sub(c);
          holder.updateMatrixWorld(true);
          holder.traverse((x) => { x.userData.shared = true; });
          ready.set(path, holder);
          return holder;
        })().catch(() => { byPath.delete(path); return null; });
        byPath.set(path, p);
      }
      await byPath.get(path);
    } catch { /* ohne Modell: Platzhalter */ }
  }));
}

/** Kopie des geladenen Modells eines Bausteins (Geometrie geteilt); null = (noch) nicht da */
export function partObject(id: string | undefined): THREE.Object3D | null {
  const path = id ? pathOf.get(id) : undefined;
  const o = path ? ready.get(path) : undefined;
  return o ? o.clone(true) : null;
}
