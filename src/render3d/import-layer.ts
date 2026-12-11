import * as THREE from 'three';
import type { Import3d, Import3dPart } from '@/domain/import3d';
import { gltfLoader, gltfToApp } from './viewer';
import { setGlassObj } from './plant-scene';
import { batchImport, type ImportBatch } from './import-batch';

/**
 * 0.378 fremde 3D-Daten (IFC/STEP) im 3D: je Import eine Gruppe (userData.uid „imp:<id>“), darin je Bauteil
 * ein Netz (userData.part = Nummer). Wie die Halle: `visible` = im 3D, userData.inDrawing = in die Zeichnung.
 * Nicht anklickbar (stört beim Bauen nicht). Lage/Anzeige werden ohne Neuladen nachgeführt.
 */
export interface ImportLayer {
  group: THREE.Group;
  /** Liste abgleichen; `load` liefert das GLB (aus dem Speicher/Cache) */
  sync(list: Import3d[], load: (fileId: string) => Promise<ArrayBuffer>): void;
  /** Teile eines geladenen Imports (leer = noch nicht geladen) */
  parts(id: string): Import3dPart[];
  /** Gruppe eines Imports (null = noch nicht geladen) */
  object(id: string): THREE.Object3D | null;
  /** Bereich eines Imports in der Anlage (mm), leer = noch nicht geladen */
  box(id: string): THREE.Box3;
  /** wird aufgerufen, wenn ein Import fertig geladen ist (oder nicht geladen werden konnte) */
  onLoaded(cb: ((id: string, err?: Error) => void) | null): void;
  dispose(): void;
}

interface Entry {
  fileId: string;
  /** äußere Gruppe: Lage in der Anlage */
  frame: THREE.Group;
  meshes: THREE.Object3D[];
  parts: Import3dPart[];
  loading: boolean;
  glass: boolean;
  /** 0.453 Sammelnetze fürs Anzeigen (Teile gleicher Farbe = ein Netz) */
  batch: ImportBatch | null;
}

export function createImportLayer(): ImportLayer {
  const group = new THREE.Group();
  group.name = 'imports3d';
  const objs = new Map<string, Entry>();
  let loadedCb: ((id: string, err?: Error) => void) | null = null;
  let last: Import3d[] = [];

  function apply(e: Entry, it: Import3d) {
    const f = e.frame;
    f.position.set(it.x, it.y, it.z);
    f.rotation.set(0, 0, (it.rot * Math.PI) / 180);
    f.visible = !it.hide3d;
    f.userData.inDrawing = !it.hideDrawing;
    f.userData.name = it.name;
    const off = new Set(it.off ?? []);
    for (const m of e.meshes) m.visible = !off.has(m.userData.part as number);
    e.batch?.setOff(off);
    if (e.glass !== !!it.glass) { setGlassObj(f, !!it.glass); e.glass = !!it.glass; }
  }

  async function load(it: Import3d, e: Entry, get: (fileId: string) => Promise<ArrayBuffer>) {
    group.userData.pending = (group.userData.pending ?? 0) + 1;
    try {
      const glb = await get(it.fileId);
      const gltf = await gltfLoader().parseAsync(glb.slice(0), '');
      if (objs.get(it.id) !== e) return; // inzwischen gelöscht/ersetzt
      const meshes: THREE.Object3D[] = [];
      const parts: Import3dPart[] = [];
      gltf.scene.traverse((o) => {
        const x = o.userData as { i?: number; n?: string; t?: string };
        if (typeof x.i !== 'number') return;
        o.userData.part = x.i;
        parts[x.i] = { name: x.n ?? `Teil ${x.i + 1}`, type: x.t ?? '' };
        meshes.push(o);
      });
      for (let i = 0; i < parts.length; i++) parts[i] ??= { name: `Teil ${i + 1}`, type: '' };
      // 0.453: Anzeige über wenige Sammelnetze; Einzelteile bleiben unsichtbare Stellvertreter (Zeichnung, Kollision)
      e.batch = batchImport(gltf.scene, meshes);
      e.meshes = meshes;
      e.parts = parts;
      const inner = gltfToApp(gltf.scene);
      // feste Lage im Import: nicht jedes Bild für tausende Teile die Matrix neu bilden
      inner.updateMatrixWorld(true);
      inner.traverse((o) => { o.matrixAutoUpdate = false; });
      e.frame.add(inner);
      e.loading = false;
      e.glass = false;
      const cur = last.find((x) => x.id === it.id);
      if (cur) apply(e, cur);
      loadedCb?.(it.id);
    } catch (err) {
      e.loading = false;
      loadedCb?.(it.id, err as Error);
    } finally {
      group.userData.pending = Math.max(0, (group.userData.pending ?? 1) - 1);
    }
  }

  function drop(id: string) {
    const e = objs.get(id);
    if (!e) return;
    group.remove(e.frame);
    e.frame.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const orig = (m.userData.glassOrig ?? m.material) as THREE.Material | THREE.Material[];
      for (const x of [orig, m.material].flat()) (x as THREE.Material).dispose?.();
    });
    objs.delete(id);
  }

  return {
    group,
    sync(list, get) {
      last = list;
      const ids = new Set(list.map((x) => x.id));
      for (const id of [...objs.keys()]) if (!ids.has(id) || objs.get(id)!.fileId !== list.find((x) => x.id === id)?.fileId) drop(id);
      for (const it of list) {
        let e = objs.get(it.id);
        if (!e) {
          const frame = new THREE.Group();
          frame.name = it.name;
          frame.userData.uid = `imp:${it.id}`;
          group.add(frame);
          e = { fileId: it.fileId, frame, meshes: [], parts: [], loading: true, glass: false, batch: null };
          objs.set(it.id, e);
          void load(it, e, get);
        }
        apply(e, it);
      }
    },
    parts: (id) => objs.get(id)?.parts ?? [],
    object: (id) => { const e = objs.get(id); return e && !e.loading ? e.frame : null; },
    box(id) {
      const e = objs.get(id);
      if (!e || e.loading) return new THREE.Box3();
      e.frame.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(e.frame);
    },
    onLoaded(cb) { loadedCb = cb; },
    dispose() { for (const id of [...objs.keys()]) drop(id); },
  };
}
