import * as THREE from 'three';
import type { Asset, ProjectItem } from '@/domain/catalog';
import { genDerive, genOf, PA_FAMILY_ID } from '@/domain/generators';
import { paPortDefs } from '@/domain/generators/pa';
import { buildGenerated, preloadGenerated } from './generators';
import { fileUrl } from '@/data/model-storage';
import { alignMatrix, defaultOrigin, originMatrix } from './origin';
import { gltfLoader, gltfToApp } from './viewer';
import { genTurnMatrix } from './ports';

/**
 * 3D-Objekt eines Assets in Asset-Koordinaten (Nullpunkt = Ursprung, mm, Z oben, Y = Förderrichtung).
 * Reihenfolge: Generator (0.102, mit den Maßen der Position) → 3D-Modell → Quader in den Außenmaßen.
 * Bei Generatoren steht in userData.portBox der Bezugskasten für Einfügepunkt und automatische Punkte,
 * in userData.portTurn (0.108) die Drehung, mit der die Punkte danach mitgedreht werden.
 */
export async function buildAssetObject(asset: Asset, item?: Pick<ProjectItem, 'gen'>): Promise<THREE.Object3D> {
  let content: THREE.Object3D | null = null;
  let portBox: THREE.Box3 | null = null;
  let turn: number[] | undefined;
  let hand: Asset['ports'];
  const g = genOf(asset, item);
  if (g) {
    const ctx = { wwSeite: asset.wwSeite };
    await preloadGenerated(g.cfg);
    content = buildGenerated(g.cfg, g.values, ctx);
    const d = content ? genDerive(g.cfg, g.values, ctx) : null;
    if (d) { portBox = new THREE.Box3(new THREE.Vector3(...d.portBox.min), new THREE.Vector3(...d.portBox.max)); turn = d.turn; }
    // 0.109: Handpunkte mit Formeln (eigene PA) mit den Maßen dieser Position
    if (g.cfg.family === PA_FAMILY_ID) hand = paPortDefs(asset.ports, g.cfg.pa, g.values);
  }
  if (!content && asset.model) {
    try { content = await modelClone(asset.model.glbPath); } catch { content = null; }
  }
  const fromModel = !!content && !portBox;
  if (!content) content = box(asset);
  // wie in der Asset-Ansicht: erst ausrichten, dann Nullpunkt
  const frames = portBox ? undefined : asset.model?.frames; // Koordinatensysteme gehören zum Modell, nicht zum Generator
  const zeroKs = asset.model?.zeroKs;
  const def = asset.origin ?? defaultOrigin(frames, !!portBox, zeroKs);
  const holder = new THREE.Group();
  holder.add(content);
  holder.matrixAutoUpdate = false;
  holder.matrix.copy(alignMatrix(def));
  holder.updateMatrixWorld(true);
  const raw = new THREE.Box3().setFromObject(holder, true);
  holder.matrix.copy(originMatrix(def, raw, frames, zeroKs));
  holder.updateMatrixWorld(true);
  const outer = new THREE.Group();
  outer.add(holder);
  // für Anschlusspunkte aus Solid Edge: Umrechnung Modell → Asset-Koordinaten
  outer.userData.toAsset = fromModel ? holder.matrix.clone() : null;
  outer.userData.portBox = portBox ? portBox.clone().applyMatrix4(holder.matrix) : null;
  // 0.108: Drehung des ganzen Bauteils um den Nullpunkt – die Punkte am ungedrehten Kasten werden damit mitgedreht
  outer.userData.portTurn = genTurnMatrix(turn, holder.matrix);
  outer.userData.handPorts = hand ?? null;
  // 0.112: Nullpunkt der eigenen PA (YE und Höhe der seitlichen Punkte)
  outer.userData.portPivot = g?.cfg.family === PA_FAMILY_ID ? new THREE.Vector3(0, 0, 0).applyMatrix4(holder.matrix).toArray() : null;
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

/**
 * 0.251 Maschinengruppe als ein Objekt (Ghost beim Ziehen / Vorschau am Punkt): die erste Maschine im Nullpunkt,
 * die übrigen in ihrer Lage relativ dazu. Anschlusspunkte und Einfügepunkt sind die der ersten Maschine.
 */
export async function buildGroupObject(parts: { asset: Asset; item: Pick<ProjectItem, 'gen'>; place: { x: number; y: number; z: number; rot: number } }[]): Promise<THREE.Object3D> {
  const [lead, ...rest] = await Promise.all(parts.map((p) => buildAssetObject(p.asset, p.item)));
  const root = new THREE.Group();
  if (!lead) return root;
  root.add(lead);
  lead.updateMatrixWorld(true);
  for (const k of ['toAsset', 'portTurn', 'handPorts', 'portPivot'] as const) root.userData[k] = lead.userData[k];
  root.userData.portBox = (lead.userData.portBox as THREE.Box3 | null) ?? new THREE.Box3().setFromObject(lead, true);
  rest.forEach((o, i) => {
    const p = parts[i + 1].place;
    o.position.set(p.x, p.y, p.z);
    o.rotation.set(0, 0, (p.rot * Math.PI) / 180);
    root.add(o);
  });
  return root;
}
