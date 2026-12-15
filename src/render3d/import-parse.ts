import { Document, type Accessor, type Material } from '@gltf-transform/core';

/**
 * 0.378 fremde 3D-Daten: IFC (web-ifc) und STEP (OpenCascade) → einzelne Bauteile mit Weltkoordinaten
 * in doppelter Genauigkeit (mm, Z oben). Ohne Browser-Abhängigkeit, damit es auch im Test (Node) läuft.
 */
export interface RawPart {
  name: string;
  /** IFC-Typ (z. B. IFCBEAM), sonst leer */
  type: string;
  /** Farbe 0..1 (r, g, b, a) */
  color: [number, number, number, number];
  /** Punkte x,y,z in mm (Welt, Z oben) */
  pos: Float64Array;
  idx: Uint32Array;
}

/* ---------------- IFC ---------------- */

/** Ausschnitt der web-ifc-API, der hier gebraucht wird */
export interface IfcApiLike {
  OpenModel(data: Uint8Array, settings?: object): number;
  CloseModel(id: number): void;
  StreamAllMeshes(id: number, cb: (mesh: { expressID: number; geometries: { size(): number; get(i: number): IfcPlaced } }) => void): void;
  GetGeometry(id: number, geomId: number): { GetVertexData(): number; GetVertexDataSize(): number; GetIndexData(): number; GetIndexDataSize(): number; delete(): void };
  GetVertexArray(ptr: number, size: number): Float32Array;
  GetIndexArray(ptr: number, size: number): Uint32Array;
  GetLine(id: number, expressId: number): { Name?: { value?: string }; Tag?: { value?: string }; ObjectType?: { value?: string } } | null;
  GetLineType(id: number, expressId: number): number;
  GetNameFromTypeCode(type: number): string;
}
interface IfcPlaced { color: { x: number; y: number; z: number; w: number }; geomType?: number; geometryExpressID: number; flatTransformation: number[] }

/** IFC-Text dekodieren (\X2\00E4\X0\ → ä, \S\d → ä usw. reicht hier grob) */
export function ifcText(s: string | undefined): string {
  if (!s) return '';
  return s
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/gi, (_, h: string) => (h.match(/.{4}/g) ?? []).map((c) => String.fromCharCode(parseInt(c, 16))).join(''))
    .replace(/\\X\\([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) + 128))
    .trim();
}

export function readIfc(api: IfcApiLike, bytes: Uint8Array, progress?: (done: number) => void): RawPart[] {
  const model = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: false, CIRCLE_SEGMENTS: 12 });
  const byElem = new Map<number, { pos: number[]; idx: number[]; color: [number, number, number, number] }>();
  const order: number[] = [];
  try {
    let n = 0;
    api.StreamAllMeshes(model, (mesh) => {
      const geos = mesh.geometries;
      for (let g = 0; g < geos.size(); g++) {
        const pg = geos.get(g);
        if (pg.geomType !== undefined && pg.geomType !== 0) continue; // nur Dreiecke
        const geo = api.GetGeometry(model, pg.geometryExpressID);
        const v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
        const ix = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
        const m = pg.flatTransformation;
        let e = byElem.get(mesh.expressID);
        if (!e) {
          e = { pos: [], idx: [], color: [pg.color.x, pg.color.y, pg.color.z, pg.color.w] };
          byElem.set(mesh.expressID, e);
          order.push(mesh.expressID);
        }
        const off = e.pos.length / 3;
        // web-ifc liefert Meter, Y oben → Anlage: mm, Z oben (x, -z, y)
        for (let i = 0; i + 5 < v.length; i += 6) {
          const x = v[i], y = v[i + 1], z = v[i + 2];
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
          const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
          const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          e.pos.push(wx * 1000, -wz * 1000, wy * 1000);
        }
        for (let i = 0; i < ix.length; i++) e.idx.push(ix[i] + off);
        geo.delete();
      }
      progress?.(++n);
    });
    return order.map((id) => {
      const e = byElem.get(id)!;
      let type = '';
      let name = '';
      try { type = api.GetNameFromTypeCode(api.GetLineType(model, id)) ?? ''; } catch { /* unbekannt */ }
      try {
        const l = api.GetLine(model, id);
        name = ifcText(l?.Name?.value) || ifcText(l?.Tag?.value) || ifcText(l?.ObjectType?.value);
      } catch { /* kein Name */ }
      return { name: name || `#${id}`, type: type.toUpperCase(), color: e.color, pos: Float64Array.from(e.pos), idx: Uint32Array.from(e.idx) };
    }).filter((p) => p.idx.length >= 3);
  } finally {
    api.CloseModel(model);
  }
}

/* ---------------- STEP ---------------- */

export interface OcctMesh {
  name: string;
  color?: [number, number, number];
  attributes: { position: { array: ArrayLike<number> } };
  index: { array: ArrayLike<number> };
}
export interface OcctLike { ReadStepFile(content: Uint8Array, params: unknown): { success: boolean; meshes: OcctMesh[] } }

/** STEP (mm, Z oben) → Teile; Name ohne Name = „Teil n“ */
export function readStep(occt: OcctLike, bytes: Uint8Array): RawPart[] {
  const deflection = bytes.byteLength > 30e6 ? 0.004 : 0.002;
  const res = occt.ReadStepFile(bytes, { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: deflection });
  if (!res.success) throw new Error('Die STEP-Datei konnte nicht gelesen werden.');
  return res.meshes.map((m, i) => {
    const c = m.color ?? [0.69, 0.71, 0.73];
    return { name: (m.name ?? '').trim() || `Teil ${i + 1}`, type: '', color: [c[0], c[1], c[2], 1] as [number, number, number, number],
      pos: Float64Array.from(m.attributes.position.array), idx: Uint32Array.from(m.index.array) };
  }).filter((p) => p.idx.length >= 3);
}

/* ---------------- Teile → glTF ---------------- */

export interface PartsDoc {
  doc: Document;
  /** Bezugspunkt (Mitte unten) in Original-Koordinaten, mm Z oben */
  base: [number, number, number];
  /** Ausdehnung relativ zum Bezugspunkt */
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Teile in ein glTF-Dokument (m, Y oben – wie alle GLB der App), je Teil ein Knoten „p<n>“ mit
 * extras { i, n: Name, t: Typ }. Punkte relativ zum Bezugspunkt (doppelt genau gerechnet).
 */
export function partsToDocument(parts: RawPart[], doc = new Document()): PartsDoc {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    for (let i = 0; i < p.pos.length; i += 3) {
      for (let k = 0; k < 3; k++) { const v = p.pos[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    }
  }
  if (!Number.isFinite(lo[0])) throw new Error('In der Datei wurden keine darstellbaren Körper gefunden.');
  const base: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]];
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const mats = new Map<string, Material>();
  const material = (c: [number, number, number, number]) => {
    const key = c.map((v) => v.toFixed(3)).join(',');
    if (!mats.has(key)) {
      const m = doc.createMaterial(key).setBaseColorFactor([c[0], c[1], c[2], c[3] < 1 ? Math.max(0.15, c[3]) : 1]).setMetallicFactor(0.1).setRoughnessFactor(0.7);
      if (c[3] < 0.99) m.setAlphaMode('BLEND');
      m.setDoubleSided(true);
      mats.set(key, m);
    }
    return mats.get(key)!;
  };
  const acc = (type: 'VEC3' | 'SCALAR', arr: Float32Array | Uint32Array): Accessor => doc.createAccessor().setType(type).setArray(arr as never).setBuffer(buffer);
  parts.forEach((p, n) => {
    const f = new Float32Array(p.pos.length);
    for (let i = 0; i < p.pos.length; i += 3) {
      // Anlage (mm, Z oben) → glTF (m, Y oben): (x, z, -y) / 1000
      f[i] = (p.pos[i] - base[0]) / 1000;
      f[i + 1] = (p.pos[i + 2] - base[2]) / 1000;
      f[i + 2] = -(p.pos[i + 1] - base[1]) / 1000;
    }
    const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', f)).setIndices(acc('SCALAR', p.idx)).setMaterial(material(p.color));
    const node = doc.createNode(`p${n}`).setMesh(doc.createMesh(`p${n}`).addPrimitive(prim)).setExtras({ i: n, n: p.name, t: p.type });
    scene.addChild(node);
  });
  return {
    doc, base,
    min: [lo[0] - base[0], lo[1] - base[1], 0],
    max: [hi[0] - base[0], hi[1] - base[1], hi[2] - base[2]],
  };
}

/* ---------------- gleiche Datenblöcke zusammenlegen ---------------- */

/** Bytes eines Datenblocks (ohne Kopie) */
const bytesOf = (a: Accessor): Uint8Array | null => {
  const arr = a.getArray();
  return arr ? new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength) : null;
};
function sameBytes(x: Uint8Array, y: Uint8Array): boolean {
  if (x.byteLength !== y.byteLength) return false;
  for (let i = 0; i < x.byteLength; i++) if (x[i] !== y[i]) return false;
  return true;
}
/** schneller Fingerabdruck (FNV-1a, bei langen Blöcken mit Schrittweite – Gleichheit wird danach exakt geprüft) */
function fingerprint(u8: Uint8Array): number {
  let h = 0x811c9dc5;
  const step = u8.byteLength > 4096 ? Math.floor(u8.byteLength / 2048) : 1;
  for (let i = 0; i < u8.byteLength; i += step) { h ^= u8[i]; h = Math.imul(h, 0x01000193); }
  h ^= u8.byteLength;
  return h >>> 0;
}

/**
 * 0.462 Leistung (Basti: große Tekla-IFC dauern ewig): gleiche Datenblöcke (z. B. tausende gleiche Schrauben nach
 * dem Quantisieren) zu einem zusammenlegen. Ersetzt dedup() aus glTF-Transform, das alle Blöcke gleicher Länge
 * paarweise vergleicht – bei tausenden gleichen Schrauben quadratisch (Minuten). Hier über einen Fingerabdruck: linear.
 * Rückgabe: Anzahl ersetzter Blöcke. Danach prune() aufrufen, damit die übrigen Blöcke verschwinden.
 */
export function dedupAccessorsFast(doc: Document): number {
  const buckets = new Map<string, Accessor[]>();
  const canon = new Map<Accessor, Accessor>();
  let merged = 0;
  const find = (a: Accessor): Accessor => {
    const known = canon.get(a);
    if (known) return known;
    const u8 = bytesOf(a);
    if (!u8 || a.getSparse()) { canon.set(a, a); return a; }
    const key = `${a.getType()}|${a.getComponentType()}|${a.getNormalized()}|${a.getCount()}|${fingerprint(u8)}`;
    let list = buckets.get(key);
    if (!list) buckets.set(key, (list = []));
    const hit = list.find((b) => sameBytes(bytesOf(b)!, u8));
    const c = hit ?? a;
    if (!hit) list.push(a);
    canon.set(a, c);
    return c;
  };
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      for (const sem of prim.listSemantics()) {
        const a = prim.getAttribute(sem)!;
        const c = find(a);
        if (c !== a) { prim.setAttribute(sem, c); merged++; }
      }
      const ix = prim.getIndices();
      if (ix) {
        const c = find(ix);
        if (c !== ix) { prim.setIndices(c); merged++; }
      }
    }
  }
  return merged;
}
