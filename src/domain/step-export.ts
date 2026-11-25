/**
 * STEP-Export der ganzen Linie (AP214, ISO 10303-21) – reine Rechenregeln, keine Grafik, kein WASM.
 *
 * Aufbau der Datei:
 *  - Einheit Millimeter (SI_UNIT .MILLI. .METRE.), Winkel Radiant.
 *  - Nullpunkt = Nullpunkt der Anlage („Basis“), X quer, Y = Förderrichtung, Z = oben (wie im Konfigurator).
 *  - Oberste Baugruppe = die Anlage (Name der Anlage). Darunter je Maschine/Zaun ein Bauteil bzw. eine Unterbaugruppe,
 *    benannt nach dem Kurzzeichen, z. B. „RT1 Rollentisch 3 m“, mit Lage und Drehung als Einbaulage (keine
 *    verschobenen Punkte – die Teile selbst stehen im eigenen Nullpunkt).
 *  - Detailstufe „box“: je Maschine ein Volumenkörper (Quader in den Außenmaßen, echte B-Rep-Flächen).
 *  - Detailstufe „mesh“: Dreiecksflächen aus dem 3D-Modell (FACETED_BREP). Gleiche Modelle werden nur einmal
 *    geschrieben und mehrfach eingebaut (Unterbaugruppe „RT1 …“ enthält das gemeinsame Teil).
 */

/** Spalten-Matrix 4×4 wie bei three.js (`Matrix4.elements`): nur Drehung + Verschiebung, ohne Skalierung */
export type Mat4 = ArrayLike<number>;

export type StepShape =
  /** Quader in Teil-Koordinaten (mm) */
  | { kind: 'box'; min: [number, number, number]; max: [number, number, number] }
  /** Dreiecke in Teil-Koordinaten (mm): Punkte x,y,z … und je Dreieck drei Punktnummern */
  | { kind: 'mesh'; positions: ArrayLike<number>; indices: ArrayLike<number> };

/** Geometrie, die mehrfach eingebaut werden kann (z. B. dasselbe Asset-Modell) */
export interface StepDef {
  key: string;
  /** Name des Teils, z. B. Asset-Name */
  name: string;
  shapes: StepShape[];
}

export interface StepInstance {
  def: string;
  /** feste Kennung (Position der Anlage) – für IFC-GUIDs, damit Tekla das Modell beim erneuten Einlesen abgleichen kann */
  uid?: string;
  /** Kurzzeichen, z. B. „RT1“ */
  tag: string;
  /** Klartext, z. B. „Rollentisch 3 m“ */
  name: string;
  /** Lage in der Anlage (Teil-Koordinaten → Anlage) */
  matrix: Mat4;
}

export interface StepInput {
  /** Name der Anlage = Name der obersten Baugruppe */
  name: string;
  fileName: string;
  /** z. B. „Anlagen-Konfigurator 0.305“ */
  system: string;
  /** Zeitpunkt (ISO), für den Dateikopf */
  time: string;
  defs: StepDef[];
  instances: StepInstance[];
}

/** Zahl im STEP-Format: immer mit Punkt („1000.“, „-0.5“, „1.5E-07“) */
export function num(v: number): string {
  if (!Number.isFinite(v)) v = 0;
  let r = Math.round(v * 1e6) / 1e6;
  if (Object.is(r, -0) || Math.abs(r) < 1e-9) r = 0;
  const s = String(r).toUpperCase();
  if (s.includes('.')) return s;
  const e = s.indexOf('E');
  return e < 0 ? `${s}.` : `${s.slice(0, e)}.${s.slice(e)}`;
}

/** Text im STEP-Format: ' verdoppelt, \ verdoppelt, Umlaute & Co. als \X2\hhhh\X0\ */
export function str(t: string): string {
  let out = '';
  let wide = '';
  const flush = () => { if (wide) { out += `\\X2\\${wide}\\X0\\`; wide = ''; } };
  for (const ch of t.replace(/\s+/g, ' ').trim()) {
    const c = ch.codePointAt(0)!;
    if (c >= 32 && c <= 126) {
      flush();
      out += ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch;
    } else if (c <= 0xffff) wide += c.toString(16).toUpperCase().padStart(4, '0');
    else wide += '003F'; // „?“ für Zeichen außerhalb der Grundebene
  }
  flush();
  return `'${out}'`;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Ecken eines Quaders (Nummer = x + 2y + 4z) und seine Flächen, gegen den Uhrzeigersinn von außen gesehen */
const BOX_FACES = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];

class Writer {
  private lines: string[] = [];
  add(e: string): string { this.lines.push(e); return `#${this.lines.length}`; }
  text(): string { return this.lines.map((l, i) => `#${i + 1}=${l};`).join('\n'); }
  get count() { return this.lines.length; }
}

/** Fertige STEP-Datei als Text */
export function writeStep(input: StepInput): string {
  const w = new Writer();
  const pt = (p: V3) => w.add(`CARTESIAN_POINT('',(${num(p[0])},${num(p[1])},${num(p[2])}))`);
  const dir = (d: V3) => w.add(`DIRECTION('',(${num(d[0])},${num(d[1])},${num(d[2])}))`);
  const axis = (o: V3, z: V3, x: V3) => w.add(`AXIS2_PLACEMENT_3D('',${pt(o)},${dir(z)},${dir(x)})`);

  // Zusammenhang, Einheiten (mm), Genauigkeit
  const app = w.add(`APPLICATION_CONTEXT('automotive_design')`);
  w.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const pc = w.add(`PRODUCT_CONTEXT('',${app},'mechanical')`);
  const pdc = w.add(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const lu = w.add(`(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))`);
  const au = w.add(`(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))`);
  const su = w.add(`(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())`);
  const unc = w.add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(0.01),${lu},'distance_accuracy_value','Genauigkeit')`);
  const ctx = w.add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${lu},${au},${su}))REPRESENTATION_CONTEXT('Anlage','3D mm, Z oben, Y Foerderrichtung'))`);

  const usedIds = new Set<string>();
  const uniqueId = (raw: string) => {
    const base = raw.trim() || 'Teil';
    let id = base;
    for (let i = 2; usedIds.has(id); i++) id = `${base}_${i}`;
    usedIds.add(id);
    return id;
  };

  /** Produkt (Teil oder Baugruppe) mit Darstellung; `rep` bekommt Achse + Geometrie */
  const product = (id: string, name: string, items: string[], repType: string) => {
    const p = w.add(`PRODUCT(${str(id)},${str(name)},'',(${pc}))`);
    w.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${p}))`);
    const pdf = w.add(`PRODUCT_DEFINITION_FORMATION('','',${p})`);
    const pd = w.add(`PRODUCT_DEFINITION('design','',${pdf},${pdc})`);
    const pds = w.add(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
    const ax0 = axis([0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const rep: { pd: string; sr: string; ax0: string; items: string[]; repType: string; pds: string } = { pd, sr: '', ax0, items: [ax0, ...items], repType, pds };
    return rep;
  };
  /** Darstellung erst schreiben, wenn alle Einträge (Achsen der eingebauten Teile) bekannt sind */
  const close = (r: ReturnType<typeof product>) => {
    r.sr = w.add(`${r.repType}('',(${r.items.join(',')}),${ctx})`);
    w.add(`SHAPE_DEFINITION_REPRESENTATION(${r.pds},${r.sr})`);
    return r;
  };
  /** Teil `child` in Baugruppe `parent` einbauen (Lage = Matrix) */
  const place = (parent: ReturnType<typeof product>, child: ReturnType<typeof product>, m: Mat4, tag: string, name: string) => {
    const loc: V3 = [m[12], m[13], m[14]];
    const z = unit([m[8], m[9], m[10]]);
    const x = unit([m[0], m[1], m[2]]);
    const at = axis(loc, z, x);
    parent.items.push(at);
    const nauo = w.add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE(${str(tag)},${str(name)},'',${parent.pd},${child.pd},$)`);
    const pdsN = w.add(`PRODUCT_DEFINITION_SHAPE('Placement','Placement of an item',${nauo})`);
    const idt = w.add(`ITEM_DEFINED_TRANSFORMATION('','',${child.ax0},${at})`);
    // Verweis auf die Darstellung der Baugruppe kommt erst nach close(parent) – darum hier vormerken
    pending.push(() => {
      const rel = w.add(`(REPRESENTATION_RELATIONSHIP('','',${child.sr},${parent.sr})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${idt})SHAPE_REPRESENTATION_RELATIONSHIP())`);
      w.add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${rel},${pdsN})`);
    });
  };
  const pending: (() => void)[] = [];

  /** Geometrie einer Definition schreiben → Einträge für die Darstellung + Art der Darstellung */
  const geometry = (def: StepDef): { items: string[]; repType: string } => {
    const solids: string[] = [];
    const meshes = def.shapes.filter((s): s is Extract<StepShape, { kind: 'mesh' }> => s.kind === 'mesh');
    const boxes = def.shapes.filter((s): s is Extract<StepShape, { kind: 'box' }> => s.kind === 'box');
    if (meshes.length) {
      // je zusammenhängendes Stück ein eigener Körper – CAD-Programme lesen viele kleine geschlossene Hüllen
      // viel schneller und sauberer als eine große Hülle aus lauter getrennten Teilen
      for (const m of meshes) for (const piece of meshPieces(m)) { const s = facetedBrep(piece); if (s) solids.push(s); }
      return { items: solids, repType: 'FACETED_BREP_SHAPE_REPRESENTATION' };
    }
    for (const b of boxes) { const s = boxBrep(b); if (s) solids.push(s); }
    return { items: solids, repType: 'ADVANCED_BREP_SHAPE_REPRESENTATION' };
  };

  /** Quader als echter Volumenkörper (6 ebene Flächen, 12 Kanten) */
  const boxBrep = (b: Extract<StepShape, { kind: 'box' }>): string | null => {
    const s = sub(b.max, b.min);
    if (!(s[0] > 0.01 && s[1] > 0.01 && s[2] > 0.01)) return null;
    const P: V3[] = [];
    for (let i = 0; i < 8; i++) P.push([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
    const vp = P.map((p) => w.add(`VERTEX_POINT('',${pt(p)})`));
    const edges = new Map<string, string>();
    const edge = (a: number, c: number) => {
      const k = a < c ? `${a}-${c}` : `${c}-${a}`;
      let e = edges.get(k);
      if (!e) {
        const [i, j] = a < c ? [a, c] : [c, a];
        const d = sub(P[j], P[i]);
        const line = w.add(`LINE('',${pt(P[i])},${w.add(`VECTOR('',${dir(unit(d))},${num(len(d))})`)})`);
        e = w.add(`EDGE_CURVE('',${vp[i]},${vp[j]},${line},.T.)`);
        edges.set(k, e);
      }
      return w.add(`ORIENTED_EDGE('',*,*,${e},${a < c ? '.T.' : '.F.'})`);
    };
    const faces = BOX_FACES.map((f) => {
      const oe = f.map((a, i) => edge(a, f[(i + 1) % 4]));
      const loop = w.add(`EDGE_LOOP('',(${oe.join(',')}))`);
      const n = unit(cross(sub(P[f[1]], P[f[0]]), sub(P[f[2]], P[f[0]])));
      const plane = w.add(`PLANE('',${axis(P[f[0]], n, unit(sub(P[f[1]], P[f[0]])))})`);
      return w.add(`ADVANCED_FACE('',(${w.add(`FACE_OUTER_BOUND('',${loop},.T.)`)}),${plane},.T.)`);
    });
    const shell = w.add(`CLOSED_SHELL('',(${faces.join(',')}))`);
    return w.add(`MANIFOLD_SOLID_BREP('',${shell})`);
  };

  /** Dreiecksnetz als facettierter Körper (je Dreieck eine ebene Fläche) */
  const facetedBrep = (m: { positions: ArrayLike<number>; indices: ArrayLike<number> }): string | null => {
    const p = m.positions, idx = m.indices;
    const ids = new Map<number, string>();
    const point = (i: number) => {
      let id = ids.get(i);
      if (!id) { id = pt([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]); ids.set(i, id); }
      return id;
    };
    const faces: string[] = [];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
      const A: V3 = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], B: V3 = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]], C: V3 = [p[c * 3], p[c * 3 + 1], p[c * 3 + 2]];
      const n = cross(sub(B, A), sub(C, A));
      if (len(n) < 1e-6 || len(sub(B, A)) < 1e-4) continue; // entartetes Dreieck
      const loop = w.add(`POLY_LOOP('',(${point(a)},${point(b)},${point(c)}))`);
      // Fläche mit Ebene (FACE_SURFACE) – reine FACE ohne Ebene liest nicht jedes CAD
      const plane = w.add(`PLANE('',${w.add(`AXIS2_PLACEMENT_3D('',${point(a)},${dir(unit(n))},${dir(unit(sub(B, A)))})`)})`);
      faces.push(w.add(`FACE_SURFACE('',(${w.add(`FACE_OUTER_BOUND('',${loop},.T.)`)}),${plane},.T.)`));
    }
    if (!faces.length) return null;
    const shell = w.add(`CLOSED_SHELL('',(${faces.join(',')}))`);
    return w.add(`FACETED_BREP('',${shell})`);
  };

  // Oberste Baugruppe
  const root = product(uniqueId(input.name || 'Anlage'), input.name || 'Anlage', [], 'SHAPE_REPRESENTATION');
  const defs = new Map(input.defs.map((d) => [d.key, d]));
  const useCount = new Map<string, number>();
  for (const it of input.instances) useCount.set(it.def, (useCount.get(it.def) ?? 0) + 1);
  /** gemeinsame Teile (Netzmodelle, die mehrfach vorkommen) */
  const shared = new Map<string, ReturnType<typeof product>>();

  for (const it of input.instances) {
    const def = defs.get(it.def);
    if (!def) continue;
    const label = [it.tag, it.name].filter(Boolean).join(' ');
    const heavy = def.shapes.some((s) => s.kind === 'mesh');
    if (heavy && (useCount.get(def.key) ?? 0) > 1) {
      // Unterbaugruppe „RT1 …“ (Name = Kurzzeichen) mit dem gemeinsamen Teil im eigenen Nullpunkt
      let part = shared.get(def.key);
      if (!part) {
        const g = geometry(def);
        part = close(product(uniqueId(def.name), def.name, g.items, g.repType));
        shared.set(def.key, part);
      }
      const sub = product(uniqueId(it.tag || label), label, [], 'SHAPE_REPRESENTATION');
      place(sub, part, IDENTITY, it.tag, label);
      close(sub);
      place(root, sub, it.matrix, it.tag, label);
    } else {
      const g = geometry(def);
      const part = close(product(uniqueId(it.tag || label), label, g.items, g.repType));
      place(root, part, it.matrix, it.tag, label);
    }
  }
  close(root);
  for (const f of pending) f();

  const header = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION((${str(`Anlage ${input.name}: mm, Nullpunkt Basis, Y Foerderrichtung, Z oben`)}),'2;1');`,
    `FILE_NAME(${str(input.fileName)},${str(input.time)},(''),(''),${str(input.system)},${str(input.system)},'');`,
    `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));`,
    'ENDSEC;',
    'DATA;',
  ];
  return `${header.join('\n')}\n${w.text()}\nENDSEC;\nEND-ISO-10303-21;\n`;
}

/**
 * Dreiecksnetz in zusammenhängende Stücke teilen: erst gleiche Punkte zusammenlegen (auf 0,01 mm),
 * dann Dreiecke mit gemeinsamen Punkten zu einem Stück zählen. Punkte bleiben die gleichen (Nummern wie vorher).
 */
export function meshPieces(m: { positions: ArrayLike<number>; indices: ArrayLike<number> }): { positions: ArrayLike<number>; indices: number[] }[] {
  const p = m.positions, idx = m.indices;
  const nV = Math.floor(p.length / 3);
  const weld = new Int32Array(nV);
  const seen = new Map<string, number>();
  for (let i = 0; i < nV; i++) {
    const k = `${Math.round(p[i * 3] * 100)},${Math.round(p[i * 3 + 1] * 100)},${Math.round(p[i * 3 + 2] * 100)}`;
    const j = seen.get(k);
    if (j === undefined) { seen.set(k, i); weld[i] = i; } else weld[i] = j;
  }
  const parent = new Int32Array(nV);
  for (let i = 0; i < nV; i++) parent[i] = i;
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const tri: number[] = [];
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const a = weld[idx[t]], b = weld[idx[t + 1]], c = weld[idx[t + 2]];
    if (a === b || b === c || a === c) continue;
    tri.push(a, b, c);
    const ra = find(a), rb = find(b), rc = find(c);
    parent[rb] = ra; parent[find(rc)] = find(ra);
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < tri.length; t += 3) {
    const r = find(tri[t]);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = []));
    g.push(tri[t], tri[t + 1], tri[t + 2]);
  }
  return [...groups.values()].map((indices) => ({ positions: p, indices }));
}

const IDENTITY: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Lage aus Position (mm) und Drehung um Z (Grad, gegen den Uhrzeigersinn von oben) – wie `Placement` */
export function placementMatrix(x: number, y: number, z: number, rotDeg: number): number[] {
  const a = (rotDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}
