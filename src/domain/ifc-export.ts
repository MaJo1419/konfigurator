/**
 * IFC-Export der ganzen Linie (IFC4, ISO 10303-21) – für Tekla & Co. (Referenzmodell, Kollisionsprüfung).
 * Gleiche Eingabe wie der STEP-Export (siehe step-export.ts), gleiches Koordinatensystem:
 * Einheit mm, Nullpunkt = Nullpunkt der Anlage („Basis“), Y = Förderrichtung, Z = oben.
 *
 * Aufbau: IfcProject → IfcSite → IfcBuilding → IfcBuildingStorey (alle im Nullpunkt) → je Maschine/Zaun ein
 * IfcBuildingElementProxy mit Name = Kurzzeichen (z. B. „RT1“), Beschreibung = Klartext, Lage + Drehung als
 * IfcLocalPlacement, Eigenschaften im Satz „Konfigurator“ (Kurzzeichen, Bezeichnung, Asset).
 *  - Quader → IfcExtrudedAreaSolid (Rechteck hochgezogen, „SweptSolid“)
 *  - Dreiecksnetz → IfcTriangulatedFaceSet („Tessellation“); gleiche Modelle nur einmal als IfcRepresentationMap,
 *    eingebaut per IfcMappedItem.
 * GUIDs werden aus Anlage + Position berechnet → beim erneuten Export gleich (Tekla erkennt geänderte Teile).
 */
import { num, str, type StepDef, type StepInput, type StepShape } from './step-export';

const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/** 128 Bit aus einem Text (vier verschiedene 32-Bit-FNV-Hashes) */
function hash128(text: string): number[] {
  const out: number[] = [];
  for (let k = 0; k < 4; k++) {
    let h = (0x811c9dc5 ^ Math.imul(k + 1, 0x9e3779b9)) >>> 0;
    const t = `${k}|${text}`;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    // gut durchmischen (Murmur-Abschluss), damit ähnliche Texte ganz verschiedene GUIDs geben
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
    out.push(h >>> 0);
  }
  return out;
}

/** IFC-GUID (22 Zeichen) aus einem Text – immer gleich für denselben Text */
export function ifcGuid(text: string): string {
  const w = hash128(text);
  const bytes: number[] = [];
  for (const x of w) bytes.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255);
  // erstes Zeichen: 2 Bit, danach 21 Zeichen à 6 Bit = 128 Bit
  let big = 0n;
  for (const b of bytes) big = (big << 8n) | BigInt(b);
  let s = '';
  for (let i = 0; i < 22; i++) { s = B64[Number(big & 63n)] + s; big >>= 6n; }
  return s;
}

export function writeIfc(input: StepInput & { projectKey?: string }): string {
  const lines: string[] = [];
  const add = (e: string) => { lines.push(e); return `#${lines.length}`; };
  const key = input.projectKey ?? input.name;
  const guid = (what: string) => `'${ifcGuid(`${key}|${what}`)}'`;
  const p3 = (x: number, y: number, z: number) => add(`IFCCARTESIANPOINT((${num(x)},${num(y)},${num(z)}))`);
  const d3 = (x: number, y: number, z: number) => add(`IFCDIRECTION((${num(x)},${num(y)},${num(z)}))`);
  const ax3 = (o: [number, number, number], z?: [number, number, number], x?: [number, number, number]) =>
    add(`IFCAXIS2PLACEMENT3D(${p3(...o)},${z ? d3(...z) : '$'},${x ? d3(...x) : '$'})`);

  const origin = ax3([0, 0, 0]);
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${origin},$)`);
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`);
  const units = add(`IFCUNITASSIGNMENT((${add(`IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)`)},${add(`IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)`)},${add(`IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)`)},${add(`IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)`)}))`);
  const name = input.name || 'Anlage';
  const project = add(`IFCPROJECT(${guid('project')},$,${str(name)},${str('Export Anlagen-Konfigurator')},$,$,$,(${ctx}),${units})`);
  const sitePl = add(`IFCLOCALPLACEMENT($,${ax3([0, 0, 0])})`);
  const site = add(`IFCSITE(${guid('site')},$,'Standort',$,$,${sitePl},$,$,.ELEMENT.,$,$,$,$,$)`);
  const bldPl = add(`IFCLOCALPLACEMENT(${sitePl},${ax3([0, 0, 0])})`);
  const bld = add(`IFCBUILDING(${guid('building')},$,${str(name)},$,$,${bldPl},$,$,.ELEMENT.,$,$,$)`);
  const stPl = add(`IFCLOCALPLACEMENT(${bldPl},${ax3([0, 0, 0])})`);
  const storey = add(`IFCBUILDINGSTOREY(${guid('storey')},$,'Anlage (Nullpunkt Basis)',$,$,${stPl},$,$,.ELEMENT.,0.)`);
  add(`IFCRELAGGREGATES(${guid('agg1')},$,$,$,${project},(${site}))`);
  add(`IFCRELAGGREGATES(${guid('agg2')},$,$,$,${site},(${bld}))`);
  add(`IFCRELAGGREGATES(${guid('agg3')},$,$,$,${bld},(${storey}))`);

  /** Geometrie-Einträge einer Definition + Art der Darstellung */
  const items = (def: StepDef): { items: string[]; type: string } => {
    const meshes = def.shapes.filter((s): s is Extract<StepShape, { kind: 'mesh' }> => s.kind === 'mesh');
    if (meshes.length) return { items: meshes.map(faceSet).filter((x): x is string => !!x), type: 'Tessellation' };
    const boxes = def.shapes.filter((s): s is Extract<StepShape, { kind: 'box' }> => s.kind === 'box');
    return { items: boxes.map(extruded).filter((x): x is string => !!x), type: 'SweptSolid' };
  };
  const extruded = (b: Extract<StepShape, { kind: 'box' }>): string | null => {
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], h = b.max[2] - b.min[2];
    if (!(sx > 0.01 && sy > 0.01 && h > 0.01)) return null;
    const c2 = add(`IFCAXIS2PLACEMENT2D(${add(`IFCCARTESIANPOINT((${num((b.min[0] + b.max[0]) / 2)},${num((b.min[1] + b.max[1]) / 2)}))`)},$)`);
    const prof = add(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${c2},${num(sx)},${num(sy)})`);
    return add(`IFCEXTRUDEDAREASOLID(${prof},${ax3([0, 0, b.min[2]])},${d3(0, 0, 1)},${num(h)})`);
  };
  const faceSet = (m: Extract<StepShape, { kind: 'mesh' }>): string | null => {
    const p = m.positions, idx = m.indices;
    const map = new Map<number, number>();
    const pts: string[] = [];
    const tris: string[] = [];
    const at = (i: number) => {
      let n = map.get(i);
      if (n === undefined) { pts.push(`(${num(p[i * 3])},${num(p[i * 3 + 1])},${num(p[i * 3 + 2])})`); n = pts.length; map.set(i, n); }
      return n;
    };
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      if (a === b || b === c || a === c) continue;
      tris.push(`(${at(a)},${at(b)},${at(c)})`);
    }
    if (!tris.length) return null;
    const list = add(`IFCCARTESIANPOINTLIST3D((${pts.join(',')}))`);
    return add(`IFCTRIANGULATEDFACESET(${list},$,$,(${tris.join(',')}),$)`);
  };

  const defs = new Map(input.defs.map((d) => [d.key, d]));
  const useCount = new Map<string, number>();
  for (const it of input.instances) useCount.set(it.def, (useCount.get(it.def) ?? 0) + 1);
  const maps = new Map<string, string>();
  const elems: string[] = [];
  input.instances.forEach((it, i) => {
    const def = defs.get(it.def);
    if (!def) return;
    const heavy = def.shapes.some((s) => s.kind === 'mesh');
    let rep: string;
    if (heavy && (useCount.get(def.key) ?? 0) > 1) {
      let map = maps.get(def.key);
      if (!map) {
        const g = items(def);
        const r = add(`IFCSHAPEREPRESENTATION(${body},'Body','${g.type}',(${g.items.join(',')}))`);
        map = add(`IFCREPRESENTATIONMAP(${ax3([0, 0, 0])},${r})`);
        maps.set(def.key, map);
      }
      const op = add(`IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,${p3(0, 0, 0)},1.,$)`);
      rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','MappedRepresentation',(${add(`IFCMAPPEDITEM(${map},${op})`)}))`);
    } else {
      const g = items(def);
      rep = add(`IFCSHAPEREPRESENTATION(${body},'Body','${g.type}',(${g.items.join(',')}))`);
    }
    const pds = add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${rep}))`);
    const m = it.matrix;
    const zl = Math.hypot(m[8], m[9], m[10]) || 1, xl = Math.hypot(m[0], m[1], m[2]) || 1;
    const pl = add(`IFCLOCALPLACEMENT(${stPl},${ax3([m[12], m[13], m[14]], [m[8] / zl, m[9] / zl, m[10] / zl], [m[0] / xl, m[1] / xl, m[2] / xl])})`);
    const uid = it.uid ?? `${it.tag}|${i}`;
    const el = add(`IFCBUILDINGELEMENTPROXY(${guid(`item|${uid}`)},$,${str(it.tag || it.name)},${str(it.name)},${str(def.name)},${pl},${pds},${str(it.tag)},.ELEMENT.)`);
    elems.push(el);
    const props = [
      add(`IFCPROPERTYSINGLEVALUE('Kurzzeichen',$,IFCLABEL(${str(it.tag)}),$)`),
      add(`IFCPROPERTYSINGLEVALUE('Bezeichnung',$,IFCLABEL(${str(it.name)}),$)`),
      add(`IFCPROPERTYSINGLEVALUE('Asset',$,IFCLABEL(${str(def.name)}),$)`),
    ];
    const pset = add(`IFCPROPERTYSET(${guid(`pset|${uid}`)},$,'Konfigurator',$,(${props.join(',')}))`);
    add(`IFCRELDEFINESBYPROPERTIES(${guid(`rdp|${uid}`)},$,$,$,(${el}),${pset})`);
  });
  if (elems.length) add(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${guid('contained')},$,$,$,(${elems.join(',')}),${storey})`);

  const header = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');`,
    `FILE_NAME(${str(input.fileName)},${str(input.time)},(''),(''),${str(input.system)},${str(input.system)},'');`,
    `FILE_SCHEMA(('IFC4'));`,
    'ENDSEC;',
    'DATA;',
  ];
  return `${header.join('\n')}\n${lines.map((l, i) => `#${i + 1}=${l};`).join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
}
