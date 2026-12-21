/**
 * 0.483 VR-Begehung: leichte Kopie der Anlage für die Brille.
 *
 * Die Quest hat Handy-Leistung – jedes einzelne Teil als eigener Zeichenaufruf wäre zu viel. Darum werden alle
 * sichtbaren Netze (Maschinen, Halle, Zaun, Laufwege, Unterbau, Importe) EINMAL beim Start „eingebacken“:
 * je Farbe ein Sammelnetz (nur Lage + Normale), Kanten-Linien je Farbe ein Liniennetz, Punkte/Hilfsobjekte fallen weg.
 * Wird es zu groß, verkleinert meshoptimizer NUR schwere Einzelteile (Maschinen-Modelle, Importe) – erzeugte Teile
 * (PA, Zaun, Übergänge, Unterbau, Halle) bestehen aus wenigen Dreiecken und bleiben exakt (0.487).
 * Das Original bleibt unangetastet.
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
  /** 0.502: Netze/Linien je Ebene (`layers` der Optionen) – ein-/ausblendbar, gläsern */
  layers: Map<string, THREE.Object3D[]>;
  /** 0.502: Ebenen, deren Wurzel beim Start ausgeblendet war (trotzdem eingebacken, startet unsichtbar) */
  layersHidden: Set<string>;
}

export interface BakeOptions {
  /** höchstens so viele Dreiecke insgesamt (Quest 3: ~1 Mio. flüssig) */
  maxTris?: number;
  /**
   * 0.485: Netze dieser Besitzer (Maschinen-uid) bekommen ein eigenes Sammelnetz mit Farben je Ecke (ein Zeichenaufruf
   * je Maschine), damit eine Maschine allein aufgeschnitten werden kann. null = in die gemeinsamen Sammelnetze je Farbe.
   */
  owner?: (o: THREE.Object3D) => string | null;
  /**
   * 0.502: Ebene je Wurzel (gleiche Reihenfolge wie `roots`, '' = keine). Teile einer Ebene kommen in eigene
   * Sammelnetze, damit man sie in der Brille ein-/ausblenden oder gläsern schalten kann. Ausgeblendete Wurzeln
   * mit Ebene werden trotzdem eingebacken.
   */
  layers?: string[];
}

interface Bucket { mat: THREE.Material; parts: THREE.BufferGeometry[]; tris: number; owner?: string; uv: boolean; layer: string }
interface Job { geo: THREE.BufferGeometry; mx: THREE.Matrix4; gr?: { start: number; count: number }; mat: THREE.Material; owner: string | null; tris: number; layer: string }

const _inst = new THREE.Matrix4();

/** 0.487: Teile ab so vielen Dreiecken gelten als „schwer“ und dürfen verkleinert werden */
export const HEAVY_TRIS = 3000;
/** 0.487: höchstens so viele Kanten-Strecken (Linien sind 1 Pixel dünn, aber nicht gratis) */
const MAX_SEGMENTS = 400_000;
/** 0.487: fast deckende Flächen (Hallenboden 0,82) als deckend – durchsichtige Sammelnetze lassen sich nicht sortieren */
const OPAQUE_FROM = 0.6;

type Std = THREE.MeshStandardMaterial & { color?: THREE.Color; map?: THREE.Texture | null };

function opacityOf(m: THREE.Material): number {
  if (!m.transparent) return 1;
  return m.opacity >= OPAQUE_FROM ? 1 : m.opacity;
}

/** Material-Schlüssel: gleiche Art/Farbe/Durchsicht/Seite/Oberfläche/Bild → ein Sammelnetz */
function keyOf(m: THREE.Material): string | null {
  const x = m as Std;
  if (!m.visible || m.colorWrite === false) return null;
  const op = Math.round(opacityOf(m) * 20) / 20;
  if (op < 0.05) return null;
  const col = x.color ? x.color.getHexString() : 'cccccc';
  const basic = (m as THREE.MeshBasicMaterial).isMeshBasicMaterial ? 'b' : 's';
  const surf = basic === 's' ? `${Math.round((x.metalness ?? 0.1) * 10)}${Math.round((x.roughness ?? 0.65) * 10)}` : '';
  const map = x.map ? x.map.uuid : '';
  return `${basic}|${col}|${op}|${m.side}|${op < 1 && !m.depthWrite ? 0 : 1}|${surf}|${map}`;
}

/** VR-Material: wie das Original (Farbe, Metall/Rauheit, Bild), aber ohne Auswahl-Leuchten */
function vrMaterial(m: THREE.Material, opts: { vertexColors?: boolean } = {}): THREE.Material {
  const x = m as Std;
  const op = opacityOf(m);
  const common = {
    color: opts.vertexColors ? new THREE.Color(0xffffff) : x.color ? x.color.clone() : new THREE.Color(0xcccccc),
    transparent: op < 1, opacity: op, depthWrite: op >= 1 ? true : m.depthWrite,
    side: m.side, vertexColors: !!opts.vertexColors,
    map: opts.vertexColors ? null : x.map ?? null,
  };
  const out = (m as THREE.MeshBasicMaterial).isMeshBasicMaterial
    ? new THREE.MeshBasicMaterial(common)
    : new THREE.MeshStandardMaterial({
      ...common,
      roughness: opts.vertexColors ? 0.65 : x.roughness ?? 0.65,
      metalness: opts.vertexColors ? 0.1 : x.metalness ?? 0.1,
    });
  // geliehenes Bild (z. B. Gitterrost der Laufwege) gehört der normalen Ansicht – beim Beenden nicht freigeben
  if (common.map) out.userData.sharedMap = true;
  return out;
}

/** Attribut als Float32 (GLB-Modelle sind oft quantisiert: Int16/Int8 normalisiert) */
function toFloat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size = 3): THREE.BufferAttribute {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) {
    out[i * size] = a.getX(i); out[i * size + 1] = a.getY(i);
    if (size === 3) out[i * size + 2] = a.getZ(i);
  }
  return new THREE.BufferAttribute(out, size);
}

/** Index-Bereich eines Teils (Gruppe) als Uint32 – ohne Index fortlaufend */
function rangeOf(src: THREE.BufferGeometry, gr?: { start: number; count: number }): Uint32Array | null {
  const pos = src.getAttribute('position');
  const idx = src.getIndex();
  const start = gr?.start ?? 0;
  const count = Math.max(0, Math.min(gr ? gr.count : Infinity, (idx ? idx.count : pos.count) - start));
  if (count < 3) return null;
  const arr = new Uint32Array(count - (count % 3));
  if (idx) for (let i = 0; i < arr.length; i++) arr[i] = idx.getX(start + i);
  else for (let i = 0; i < arr.length; i++) arr[i] = start + i;
  return arr;
}

/** nur Lage + Normale (+ Bildkoordinaten), mit Index, schon in Weltkoordinaten */
function slim(src: THREE.BufferGeometry, matrix: THREE.Matrix4, index: Uint32Array, uv: boolean): THREE.BufferGeometry | null {
  const pos = src.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count < 3 || index.length < 3) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', toFloat(pos));
  const nrm = src.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (nrm && nrm.itemSize === 3) g.setAttribute('normal', toFloat(nrm));
  if (uv) {
    const u = src.getAttribute('uv') as THREE.BufferAttribute | undefined;
    g.setAttribute('uv', u && u.itemSize === 2 ? toFloat(u, 2) : new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  const arr = index.slice();
  g.setIndex(new THREE.BufferAttribute(arr, 1));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  // gespiegelte Teile (Determinante < 0): Dreiecke umdrehen, sonst zeigen die Flächen nach innen
  if (matrix.determinant() < 0) for (let i = 0; i + 2 < arr.length; i += 3) { const t = arr[i + 1]; arr[i + 1] = arr[i + 2]; arr[i + 2] = t; }
  return g;
}

function triCount(g: THREE.BufferGeometry): number {
  return Math.floor((g.getIndex()?.count ?? g.getAttribute('position').count) / 3);
}

type Simp = typeof import('meshoptimizer').MeshoptSimplifier;

/**
 * 0.487: EIN schweres Teil verkleinern, im eigenen Bezug (Fehler relativ zur Teilgröße, nicht zur ganzen Anlage).
 * Vorher wurden die fertigen Sammelnetze verkleinert – dabei zerfielen die erzeugten Teile (Kästen, Profile,
 * Zaunfelder): ihre Ecken sind nicht verbunden, und 2 % von 50 m Anlage sind 1 m Fehler.
 */
function reduce(simp: Simp, src: THREE.BufferGeometry, index: Uint32Array, ratio: number): Uint32Array {
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const positions = toFloat(pos).array as Float32Array;
  const target = Math.max(3, Math.floor((index.length * ratio) / 3) * 3);
  let [out] = simp.simplify(index, positions, 3, target, 0.01, []);
  if (out.length > target * 1.5) [out] = simp.simplifySloppy(index, positions, 3, null, target, 0.02);
  return out.length >= 3 && out.length < index.length ? out : index;
}

/** alle sichtbaren Netze unter `roots` als Sammelnetze je Farbe */
export async function bakeForVr(roots: (THREE.Object3D | null | undefined)[], opts: BakeOptions = {}): Promise<BakeResult> {
  const maxTris = opts.maxTris ?? 1_000_000;

  // 1. einsammeln: Flächen-Teile und Kanten-Linien
  const jobs: Job[] = [];
  const lines = new Map<string, { mat: THREE.LineBasicMaterial; parts: Float32Array[]; n: number; layer: string }>();
  let segments = 0;
  let layer = '';
  const addLine = (l: THREE.LineSegments) => {
    const mat = (Array.isArray(l.material) ? l.material[0] : l.material) as THREE.LineBasicMaterial;
    if (!mat || !mat.visible || !(mat as THREE.LineBasicMaterial).isLineBasicMaterial) return;
    const op = opacityOf(mat);
    if (op < 0.05) return;
    const pos = l.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) return;
    const idx = l.geometry.getIndex();
    const n = idx ? idx.count : pos.count;
    if (n < 2 || segments + n / 2 > MAX_SEGMENTS) return;
    const arr = new Float32Array((n - (n % 2)) * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < arr.length / 3; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(l.matrixWorld);
      arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
    }
    segments += arr.length / 6;
    const key = `${layer}|${mat.color.getHexString()}|${Math.round(op * 20)}`;
    let b = lines.get(key);
    if (!b) {
      b = { mat: new THREE.LineBasicMaterial({ color: mat.color.clone(), transparent: op < 1, opacity: op }), parts: [], n: 0, layer };
      lines.set(key, b);
    }
    b.parts.push(arr);
    b.n += arr.length;
  };
  const layersHidden = new Set<string>();
  for (let ri = 0; ri < roots.length; ri++) {
    const r = roots[ri];
    layer = opts.layers?.[ri] ?? '';
    if (!r || (!r.visible && !layer)) continue;
    const wasHidden = !r.visible;
    if (wasHidden) { layersHidden.add(layer); r.visible = true; }
    r.updateWorldMatrix(true, true);
    r.traverseVisible((o) => {
      if (o.userData.glow) return;
      const own = opts.owner?.(o) ?? null;
      const ls = o as THREE.LineSegments;
      // Kanten der erzeugten Teile (Zaun-Gitter, Platzhalter-Kästen …); Maschinen-Kanten nicht (beim Aufschneiden störend)
      if (ls.isLineSegments) { if (!own) addLine(ls); return; }
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      const geo = m.geometry;
      if (!geo?.getAttribute('position')) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const im = o as THREE.InstancedMesh;
      const matrices: THREE.Matrix4[] = [];
      if (im.isInstancedMesh) {
        for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, _inst); matrices.push(new THREE.Matrix4().multiplyMatrices(o.matrixWorld, _inst)); }
      } else matrices.push(o.matrixWorld.clone());
      const idxCount = geo.getIndex()?.count ?? geo.getAttribute('position').count;
      for (const mx of matrices) {
        if (Array.isArray(m.material) && geo.groups.length) {
          for (const gr of geo.groups) {
            const mat = mats[gr.materialIndex ?? 0];
            if (mat && keyOf(mat)) jobs.push({ geo, mx, gr, mat, owner: own, tris: Math.floor(Math.min(gr.count, idxCount - gr.start) / 3), layer });
          }
        } else if (mats[0] && keyOf(mats[0])) jobs.push({ geo, mx, mat: mats[0], owner: own, tris: Math.floor(idxCount / 3), layer });
      }
    });
    if (wasHidden) r.visible = false;
  }

  // 2. Budget: nur schwere Teile (mit verbundenen Ecken) verkleinern, leichte bleiben exakt
  const trisIn = jobs.reduce((s, j) => s + j.tris, 0);
  const heavy = (j: Job) => j.tris >= HEAVY_TRIS && !!j.geo.getIndex();
  const heavyTris = jobs.reduce((s, j) => s + (heavy(j) ? j.tris : 0), 0);
  const ratio = trisIn > maxTris && heavyTris > 0 ? Math.min(1, Math.max(0.03, (maxTris - (trisIn - heavyTris)) / heavyTris)) : 1;
  let simp: Simp | null = null;
  if (ratio < 1) {
    const mo = await import('meshoptimizer');
    await mo.MeshoptSimplifier.ready;
    simp = mo.MeshoptSimplifier;
  }
  // gleiche Geometrie (z. B. dieselbe Maschine mehrfach) nur einmal verkleinern
  const reduced = new Map<string, Uint32Array | null>();

  // 3. in Töpfe je Material verteilen
  const buckets = new Map<string, Bucket>();
  for (const j of jobs) {
    const k0 = keyOf(j.mat)!;
    const rk = `${j.geo.uuid}|${j.gr?.start ?? 0}|${j.gr?.count ?? ''}`;
    let index = reduced.get(rk);
    if (index === undefined) {
      index = rangeOf(j.geo, j.gr);
      if (index && simp && heavy(j)) index = reduce(simp, j.geo, index, ratio);
      reduced.set(rk, index);
    }
    if (!index) continue;
    // Maschine: undurchsichtige Teile in EIN Netz mit Farbe je Ecke, durchsichtige je Farbe
    const opaque = opacityOf(j.mat) >= 1;
    const vc = !!j.owner && opaque;
    const k = j.owner ? (vc ? `o:${j.owner}` : `o:${j.owner}|${k0}`) : `${j.layer}|${k0}`;
    const uv = !vc && !!(j.mat as Std).map;
    const g = slim(j.geo, j.mx, index, uv);
    if (!g) continue;
    if (vc) {
      const c = (j.mat as Std).color ?? new THREE.Color(0xcccccc);
      const n = g.getAttribute('position').count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    let b = buckets.get(k);
    if (!b) {
      b = { mat: vrMaterial(j.mat, { vertexColors: vc }), parts: [], tris: 0, owner: j.owner ?? undefined, uv, layer: j.owner ? '' : j.layer };
      buckets.set(k, b);
    }
    b.parts.push(g);
    b.tris += triCount(g);
  }

  // 4. zusammenfügen
  const group = new THREE.Group();
  group.name = 'vr-baked';
  let tris = 0;
  const owners = new Map<string, THREE.Mesh[]>();
  const layers = new Map<string, THREE.Object3D[]>();
  const inLayer = (key: string, o: THREE.Object3D) => { if (!key) return; o.userData.vrLayer = key; const l = layers.get(key) ?? []; l.push(o); layers.set(key, l); };
  for (const b of buckets.values()) {
    const merged = b.parts.length === 1 ? b.parts[0] : mergeGeometries(b.parts, false);
    if (b.parts.length > 1) for (const p of b.parts) p.dispose();
    if (!merged) continue;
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
    inLayer(b.layer, mesh);
    group.add(mesh);
    tris += triCount(merged);
  }
  for (const l of lines.values()) {
    const arr = new Float32Array(l.n);
    let o = 0;
    for (const p of l.parts) { arr.set(p, o); o += p.length; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    g.computeBoundingSphere();
    const seg = new THREE.LineSegments(g, l.mat);
    seg.matrixAutoUpdate = false;
    seg.userData.vrEdges = true;
    if (l.mat.transparent) seg.renderOrder = 1;
    inLayer(l.layer, seg);
    group.add(seg);
  }
  group.updateMatrixWorld(true);
  return { group, tris, trisIn, draws: group.children.length, owners, layers, layersHidden };
}
