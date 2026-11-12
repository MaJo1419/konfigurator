import * as THREE from 'three';
import { Brush, Evaluator, SUBTRACTION } from 'three-bvh-csg';
import { filletOf, PLANE_AXES, paInstances, type PaAxis, type PaDef, type PaInstance, type PaSketch } from '@/domain/generators/pa';
import type { GenValues } from '@/domain/generators';
import { partObject } from './pa-parts';

/**
 * 3D einer eigenen PA: je Stück ein Körper in seiner Farbe, gedreht um den Mittelpunkt.
 * 0.106 Quader mit gerundeten/gefasten Kanten, 0.106 Ausschnitte (CSG), 0.106 Kette als Schlaufe.
 * Jedes Mesh trägt userData.paEl = Kennung des Elements (Klick-Auswahl im Admin), das erste Stück des
 * gewählten Elements userData.paGizmo (Ziehen im 3D).
 * 0.115 Extrusion: Skizze (Umriss mit Rundungen) in die Tiefe gezogen, auch als Ausschnitt.
 * 0.108: Drehung der ganzen PA um den Nullpunkt steckt in jedem Stück (PaInstance.turn).
 * `selected` hebt ein Element hervor, `editor` zeigt die Ausschnitte als rote, durchsichtige Körper.
 */
export function buildPa(def: PaDef | undefined, values: GenValues, opts: { selected?: string; editor?: boolean } = {}): THREE.Object3D {
  const g = new THREE.Group();
  if (!def) return g;
  const mats = new Map<string, THREE.Material>();
  const matOf = (color: string, sel: boolean) => {
    const key = `${color}|${sel}`;
    let m = mats.get(key);
    if (!m) {
      const c = new THREE.Color(/^#[0-9a-f]{6}$/i.test(color) ? color : '#94a3b8');
      m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.15, emissive: sel ? new THREE.Color(0x2563eb) : new THREE.Color(0), emissiveIntensity: sel ? 0.45 : 0 });
      mats.set(key, m);
    }
    return m;
  };
  const list = paInstances(def, values);
  const cutters = list.filter((i) => i.cut);
  const evaluator = cutters.length ? new Evaluator() : null;
  if (evaluator) { evaluator.attributes = ['position', 'normal']; evaluator.useGroups = false; }
  const cutBrushes = cutters.map((i) => {
    // Lage fest in die Geometrie (alle Körper im selben Bezug, Ergebnis ohne eigene Matrix)
    const b = new Brush(geometryOf(i).toNonIndexed().applyMatrix4(placeMatrix(i)));
    b.updateMatrixWorld(true);
    return { i, brush: b, box: new THREE.Box3().setFromObject(b) };
  });
  const gizmoDone = new Set<string>();

  for (const i of list) {
    if (i.cut) {
      if (!opts.editor) continue;
      const sel = opts.selected === i.el.id;
      const mesh = new THREE.Mesh(geometryOf(i), new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: sel ? 0.35 : 0.12, depthWrite: false }));
      mesh.applyMatrix4(placeMatrix(i));
      mesh.userData.paEl = i.el.id;
      mesh.userData.paCut = true;
      if (sel && !gizmoDone.has(i.el.id)) { gizmoDone.add(i.el.id); mesh.userData.paGizmo = true; }
      g.add(mesh);
      continue;
    }
    // 0.113: Baustein aus der Bibliothek (Modell vorher mit preloadPaParts geladen, sonst grauer Platzhalter)
    if (i.form === 'baustein') {
      const sel = opts.selected === i.el.id;
      const model = partObject(i.partId);
      const holder = new THREE.Group();
      if (model) holder.add(model);
      else holder.add(new THREE.Mesh(new THREE.BoxGeometry(...i.size.map((v) => Math.max(v, 1)) as [number, number, number]), matOf('#94a3b8', sel)));
      if (sel && model) {
        const helper = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(...i.size.map((v) => -v / 2)), new THREE.Vector3(...i.size.map((v) => v / 2))), 0x2563eb);
        holder.add(helper);
      }
      holder.applyMatrix4(placeMatrix(i));
      holder.traverse((x) => { x.userData.paEl = i.el.id; });
      if (sel && !gizmoDone.has(i.el.id)) { gizmoDone.add(i.el.id); holder.userData.paGizmo = true; }
      g.add(holder);
      continue;
    }
    const geo = geometryOf(i);
    if (!geo) continue;
    let mesh = new THREE.Mesh(geo, matOf(i.el.color, opts.selected === i.el.id));
    mesh.applyMatrix4(placeMatrix(i));
    // Ausschnitte: alle passenden Schneidkörper abziehen, die das Stück berühren
    const mine = cutBrushes.filter((c) => (!c.i.el.cuts?.length ? i.part !== 'kette' : c.i.el.cuts.includes(i.el.id)));
    if (evaluator && mine.length) {
      mesh.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      const hit = mine.filter((c) => c.box.intersectsBox(box));
      if (hit.length) {
        try {
          let res = new Brush(mesh.geometry.toNonIndexed().applyMatrix4(mesh.matrix), mesh.material);
          res.updateMatrixWorld(true);
          for (const c of hit) { res = evaluator.evaluate(res, c.brush, SUBTRACTION) as Brush; res.updateMatrixWorld(true); }
          const m2 = new THREE.Mesh(res.geometry, mesh.material);
          mesh.geometry.dispose();
          mesh = m2;
        } catch { /* Schnitt nicht möglich: Stück bleibt ganz */ }
      }
    }
    mesh.userData.paEl = i.el.id;
    if (opts.selected === i.el.id && !gizmoDone.has(i.el.id)) { gizmoDone.add(i.el.id); mesh.userData.paGizmo = true; }
    g.add(mesh);
  }
  return g;
}

/** Lage eines Stücks: Drehung um den Mittelpunkt, dann (0.108) Drehung der ganzen PA, dann verschieben (center ist schon gedreht) */
function placeMatrix(i: PaInstance): THREE.Matrix4 {
  const e = new THREE.Euler(...(i.rot.map((d) => (d * Math.PI) / 180) as [number, number, number]), 'XYZ');
  const m = new THREE.Matrix4().makeRotationFromEuler(e);
  if (i.turn) {
    const t = i.turn;
    m.premultiply(new THREE.Matrix4().set(t[0][0], t[0][1], t[0][2], 0, t[1][0], t[1][1], t[1][2], 0, t[2][0], t[2][1], t[2][2], 0, 0, 0, 0, 1));
  }
  return m.setPosition(...i.center);
}

/** Achsen-Umrechnung: Form in (u, v) gezeichnet, entlang w gezogen → Welt */
const BASIS: Record<PaAxis, THREE.Matrix4> = {
  z: new THREE.Matrix4(), // u = X, v = Y, w = Z
  x: new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)), // u = Y, v = Z, w = X
  y: new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)), // u = Z, v = X, w = Y
};

/** Geometrie eines Stücks um seinen Mittelpunkt (null = Maß 0) */
function geometryOf(i: PaInstance): THREE.BufferGeometry {
  const [sx, sy, sz] = i.size.map((v) => Math.max(v, 0.1));
  if (i.form === 'extrusion' && i.ext) return extrusionGeometry(i.ext);
  if (i.form === 'zylinder') {
    const geo = new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 40);
    // CylinderGeometry steht in Y
    if (i.axis === 'x') geo.rotateZ(Math.PI / 2);
    else if (i.axis === 'z') geo.rotateX(Math.PI / 2);
    return geo;
  }
  if (i.form === 'schlaufe' && i.band) return loopGeometry(i.band, i.axis);
  if (i.edge) {
    const a = i.edge.axis;
    // Querschnitt (u, v) und Tiefe w je nach Achse der gerundeten Kanten
    const [u, v, w] = a === 'z' ? [sx, sy, sz] : a === 'x' ? [sy, sz, sx] : [sz, sx, sy];
    const r = Math.min(i.edge.r, u / 2 - 0.01, v / 2 - 0.01);
    if (r > 0.01) {
      const shape = i.edge.kind === 'rund' ? roundRect(u, v, r) : chamferRect(u, v, r);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 8 });
      geo.translate(0, 0, -w / 2);
      geo.applyMatrix4(BASIS[a]);
      return geo;
    }
  }
  return new THREE.BoxGeometry(sx, sy, sz);
}

function roundRect(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function chamferRect(w: number, h: number, c: number): THREE.Shape {
  const x = -w / 2, y = -h / 2;
  return new THREE.Shape([
    new THREE.Vector2(x + c, y), new THREE.Vector2(x + w - c, y), new THREE.Vector2(x + w, y + c), new THREE.Vector2(x + w, y + h - c),
    new THREE.Vector2(x + w - c, y + h), new THREE.Vector2(x + c, y + h), new THREE.Vector2(x, y + h - c), new THREE.Vector2(x, y + c),
  ]);
}

/** Kette/Riemen als Schlaufe: Stadion-Ring (außen R + h/2, innen R − h/2) in der Ebene Laufrichtung/Z, Breite b */
function loopGeometry(band: { L: number; R: number; b: number; h: number }, along: PaAxis): THREE.BufferGeometry {
  const { L, R, b, h } = band;
  const stadium = (rad: number, path: THREE.Path) => {
    path.moveTo(-L / 2, -rad);
    path.lineTo(L / 2, -rad);
    path.absarc(L / 2, 0, rad, -Math.PI / 2, Math.PI / 2, false);
    path.lineTo(-L / 2, rad);
    path.absarc(-L / 2, 0, rad, Math.PI / 2, Math.PI * 1.5, false);
    return path;
  };
  const outer = stadium(R + h / 2, new THREE.Shape()) as THREE.Shape;
  const inner = R - h / 2 > 0.5 ? stadium(R - h / 2, new THREE.Path()) : null;
  if (inner) outer.holes.push(inner);
  const geo = new THREE.ExtrudeGeometry(outer, { depth: b, bevelEnabled: false, curveSegments: 24 });
  geo.translate(0, 0, -b / 2);
  // u = Laufrichtung, v = Z, w = quer (rechtshändig)
  const m = along === 'x'
    ? new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0))
    : new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0));
  geo.applyMatrix4(m);
  return geo;
}

/** 0.115 Umriss als three.js-Pfad: gerade Kanten, Ecken mit Rundung als Bogen; um (du, dv) verschoben */
function sketchPath<T extends THREE.Path>(path: T, pts: [number, number][], r: number[] | undefined, du: number, dv: number): T {
  const n = pts.length;
  const P = pts.map(([u, v]) => [u - du, v - dv] as [number, number]);
  for (let k = 0; k < n; k++) {
    const p = P[k], a = P[(k + n - 1) % n], b = P[(k + 1) % n];
    const f = filletOf(a, p, b, Math.max(0, Number(r?.[k]) || 0));
    if (!f) { if (k === 0) path.moveTo(p[0], p[1]); else path.lineTo(p[0], p[1]); continue; }
    if (k === 0) path.moveTo(f.t0[0], f.t0[1]); else path.lineTo(f.t0[0], f.t0[1]);
    path.absarc(f.c[0], f.c[1], f.r, f.a0, f.a1, f.a1 < f.a0);
  }
  path.closePath();
  return path;
}

/** 0.115 Körper einer Extrusion um ihren Mittelpunkt */
function extrusionGeometry(ext: { sketch: PaSketch; du: number; dv: number; w0: number; w1: number }): THREE.BufferGeometry {
  const { sketch: s, du, dv, w0, w1 } = ext;
  // Umriss gegen den Uhrzeigersinn (Rundungen laufen mit)
  const cw = THREE.ShapeUtils.isClockWise(s.pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const o = cw ? { pts: [...s.pts].reverse(), r: s.r ? [...s.r].reverse() : s.r } : { pts: s.pts, r: s.r };
  const shape = sketchPath(new THREE.Shape(), o.pts, o.r, du, dv);
  const depth = Math.max(0.1, w1 - w0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 12 });
  geo.translate(0, 0, w0);
  const ax = PLANE_AXES[s.plane] ?? PLANE_AXES.xy;
  const unit = (a: PaAxis, sign = 1) => new THREE.Vector3(a === 'x' ? sign : 0, a === 'y' ? sign : 0, a === 'z' ? sign : 0);
  geo.applyMatrix4(new THREE.Matrix4().makeBasis(unit(ax.u), unit(ax.v), unit(ax.n, ax.nSign)));
  return geo;
}
