/**
 * 0.483 VR-Begehung: leichte Kopie der Anlage für die Brille.
 *
 * Die Quest hat Handy-Leistung – jedes einzelne Teil als eigener Zeichenaufruf wäre zu viel. Darum werden alle
 * sichtbaren Netze (Maschinen, Halle, Zaun, Laufwege, Unterbau, Importe) EINMAL beim Start „eingebacken“:
 * je Farbe ein Sammelnetz (nur Lage + Normale), Linien/Punkte/Hilfsobjekte fallen weg. Wird es trotzdem zu groß,
 * verkleinert meshoptimizer die Sammelnetze auf ein Dreiecks-Budget. Das Original bleibt unangetastet.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BakeResult {
  group: THREE.Group;
  /** Dreiecke nach dem Verkleinern */
  tris: number;
  /** Dreiecke vorher */
  trisIn: number;
  /** Zeichenaufrufe (Sammelnetze) */
  draws: number;
  /** 0.485: Netze je Maschine (uid) – einzeln ausblendbar/aufschneidbar */
  owners: Map<string, THREE.Mesh[]>;
}

export interface BakeOptions {
  /** höchstens so viele Dreiecke insgesamt (Quest 3: ~1 Mio. flüssig) */
  maxTris?: number;
  /**
   * 0.485: Netze dieser Besitzer (Maschinen-uid) bekommen ein eigenes Sammelnetz mit Farben je Ecke (ein Zeichenaufruf
   * je Maschine), damit eine Maschine allein aufgeschnitten werden kann. null = in die gemeinsamen Sammelnetze je Farbe.
   */
  owner?: (o: THREE.Object3D) => string | null;
}

interface Bucket { mat: THREE.MeshStandardMaterial; parts: THREE.BufferGeometry[]; tris: number; owner?: string }

const _m = new THREE.Matrix4();
const _inst = new THREE.Matrix4();

/** Material-Schlüssel: gleiche Farbe/Durchsicht/Seite → ein Sammelnetz */
function keyOf(m: THREE.Material): string | null {
  const x = m as THREE.MeshStandardMaterial & { color?: THREE.Color };
  if (!m.visible || m.colorWrite === false) return null;
  const op = m.transparent ? Math.round(m.opacity * 20) / 20 : 1;
  if (op < 0.05) return null;
  const col = x.color ? x.color.getHexString() : 'cccccc';
  return `${col}|${op}|${m.side}|${m.depthWrite ? 1 : 0}`;
}

function vrMaterial(m: THREE.Material): THREE.MeshStandardMaterial {
  const x = m as THREE.MeshStandardMaterial;
  const op = m.transparent ? m.opacity : 1;
  return new THREE.MeshStandardMaterial({
    color: x.color ? x.color.clone() : new THREE.Color(0xcccccc),
    roughness: 0.65, metalness: 0.1,
    transparent: op < 1, opacity: op, depthWrite: op >= 1 ? true : m.depthWrite,
    side: m.side,
  });
}

/** Attribut als Float32 (GLB-Modelle sind oft quantisiert: Int16/Int8 normalisiert) */
function toFloat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const out = new Float32Array(a.count * 3);
  for (let i = 0; i < a.count; i++) { out[i * 3] = a.getX(i); out[i * 3 + 1] = a.getY(i); out[i * 3 + 2] = a.getZ(i); }
  return new THREE.BufferAttribute(out, 3);
}

/** nur Lage + Normale, mit Index, schon in Weltkoordinaten */
function slim(src: THREE.BufferGeometry, matrix: THREE.Matrix4, group?: { start: number; count: number }): THREE.BufferGeometry | null {
  const pos = src.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count < 3) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', toFloat(pos));
  const nrm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (nrm && nrm.itemSize === 3) g.setAttribute('normal', toFloat(nrm));
  const idx = src.getIndex();
  const start = group?.start ?? 0;
  const count = Math.max(0, Math.min(group ? group.count : Infinity, (idx ? idx.count : pos.count) - start));
  if (count < 3) return null;
  const arr = new Uint32Array(count);
  if (idx) for (let i = 0; i < count; i++) arr[i] = idx.getX(start + i);
  else for (let i = 0; i < count; i++) arr[i] = start + i;
  g.setIndex(new THREE.BufferAttribute(arr, 1));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  // gespiegelte Teile (Determinante < 0): Dreiecke umdrehen, sonst zeigen die Flächen nach innen
  if (matrix.determinant() < 0) for (let i = 0; i + 2 < count; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; }
  return g;
}

function triCount(g: THREE.BufferGeometry): number {
  return Math.floor((g.getIndex()?.count ?? g.getAttribute('position').count) / 3);
}

/** alle sichtbaren Netze unter `roots` als Sammelnetze je Farbe */
export async function bakeForVr(roots: (THREE.Object3D | null | undefined)[], opts: BakeOptions = {}): Promise<BakeResult> {
  const maxTris = opts.maxTris ?? 1_000_000;
  const buckets = new Map<string, Bucket>();
  const add = (mat: THREE.Material, g: THREE.BufferGeometry | null, owner: string | null) => {
    if (!g) return;
    const k0 = keyOf(mat);
    if (!k0) { g.dispose(); return; }
    // Maschine: undurchsichtige Teile in EIN Netz mit Farbe je Ecke, durchsichtige je Farbe
    const opaque = !mat.transparent || mat.opacity >= 1;
    const k = owner ? (opaque ? `o:${owner}` : `o:${owner}|${k0}`) : k0;
    if (owner && opaque) {
      const c = (mat as THREE.MeshStandardMaterial).color ?? new THREE.Color(0xcccccc);
      const n = g.getAttribute('position').count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    let b = buckets.get(k);
    if (!b) {
      const m = vrMaterial(mat);
      if (owner && opaque) { m.vertexColors = true; m.color.set(0xffffff); }
      b = { mat: m, parts: [], tris: 0, owner: owner ?? undefined };
      buckets.set(k, b);
    }
    b.parts.push(g);
    b.tris += triCount(g);
  };
  for (const r of roots) {
    if (!r || !r.visible) continue;
    r.updateWorldMatrix(true, true);
    r.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || o.userData.glow || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      const geo = m.geometry;
      if (!geo?.getAttribute('position')) return;
      const own = opts.owner?.(o) ?? null;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const im = o as THREE.InstancedMesh;
      const matrices: THREE.Matrix4[] = [];
      if (im.isInstancedMesh) {
        for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, _inst); matrices.push(new THREE.Matrix4().multiplyMatrices(o.matrixWorld, _inst)); }
      } else matrices.push(_m.copy(o.matrixWorld).clone());
      for (const mx of matrices) {
        if (Array.isArray(m.material) && geo.groups.length) {
          for (const gr of geo.groups) { const mat = mats[gr.materialIndex ?? 0]; if (mat) add(mat, slim(geo, mx, gr), own); }
        } else if (mats[0]) add(mats[0], slim(geo, mx), own);
      }
    });
  }

  const trisIn = [...buckets.values()].reduce((s, b) => s + b.tris, 0);
  const group = new THREE.Group();
  group.name = 'vr-baked';
  let tris = 0;
  const owners = new Map<string, THREE.Mesh[]>();
  const ratio = trisIn > maxTris ? maxTris / trisIn : 1;
  let simp: typeof import('meshoptimizer').MeshoptSimplifier | null = null;
  if (ratio < 1) {
    const mo = await import('meshoptimizer');
    await mo.MeshoptSimplifier.ready;
    simp = mo.MeshoptSimplifier;
  }
  for (const b of buckets.values()) {
    const merged = b.parts.length === 1 ? b.parts[0] : mergeGeometries(b.parts, false);
    if (b.parts.length > 1) for (const p of b.parts) p.dispose();
    if (!merged) continue;
    if (simp) shrink(simp, merged, ratio);
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.matrixAutoUpdate = false;
    if (b.mat.transparent) mesh.renderOrder = 1;
    if (b.owner) {
      mesh.userData.uid = b.owner;
      const l = owners.get(b.owner) ?? [];
      l.push(mesh);
      owners.set(b.owner, l);
    }
    group.add(mesh);
    tris += triCount(merged);
  }
  group.updateMatrixWorld(true);
  return { group, tris, trisIn, draws: group.children.length, owners };
}

/** Sammelnetz auf `ratio` der Dreiecke verkleinern – nur der Index wird ersetzt */
function shrink(simp: typeof import('meshoptimizer').MeshoptSimplifier, g: THREE.BufferGeometry, ratio: number): void {
  const idx = g.getIndex();
  if (!idx || idx.count < 300) return;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const positions = pos.array instanceof Float32Array ? pos.array : new Float32Array(pos.array);
  const indices = new Uint32Array(idx.array);
  const target = Math.max(3, Math.floor((idx.count * ratio) / 3) * 3);
  // Fehler relativ zur Netzgröße: 2 % – CAD-Kanten bleiben, kleine Details fallen weg
  let [out] = simp.simplify(indices, positions, 3, target, 0.02, []);
  if (out.length > target * 1.3) [out] = simp.simplifySloppy(indices, positions, 3, null, target, 0.05);
  if (out.length >= 3 && out.length < idx.count) g.setIndex(new THREE.BufferAttribute(out, 1));
}
