import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';

/**
 * Fangen (Einrasten) beim Messen.
 * Vorbereitet werden die echten Körperkanten (Knick zwischen Flächen > KANTEN_WINKEL) – nicht die
 * Dreieckskanten mitten auf ebenen Flächen. Gesucht wird auf dem Bildschirm in der Nähe des Zeigers:
 * Ecke (Kanten-Endpunkt) vor Kantenmitte vor Kante vor Fläche. Verdeckte Punkte werden übersprungen.
 */
export type SnapKind = 'Ecke' | 'Kreismitte' | 'Bogenmitte' | 'Kantenmitte' | 'Kante' | 'Fläche';
export interface SnapResult {
  point: THREE.Vector3;
  kind: SnapKind;
  /** Anzeigetext, z. B. „Kreismitte · Ø 20“ */
  label: string;
}

const KANTEN_WINKEL = 25; // Grad
const PX = { Ecke: 14, Mitte: 12, Kantenmitte: 12, Kante: 9 } as const;
const PRIO: Record<SnapKind, number> = { Ecke: 0, Kreismitte: 1, Bogenmitte: 1, Kantenmitte: 2, Kante: 3, Fläche: 4 };
const zahl = (v: number) => (Math.round(v * 10) / 10 + 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** Kreis oder Kreisbogen aus den Körperkanten (Modell-Koordinaten) */
interface Circle { c: THREE.Vector3; r: number; full: boolean; n: THREE.Vector3 }

export interface Snapper {
  query(clientX: number, clientY: number): SnapResult | null;
  dispose(): void;
}

/**
 * @param content  Modell (liegt in `holder`, dessen Matrix den Nullpunkt trägt)
 */
export function createSnapper(content: THREE.Object3D, holder: THREE.Object3D, camera: () => THREE.Camera, dom: HTMLCanvasElement): Snapper {
  holder.updateMatrixWorld(true);
  const holderInv = holder.matrixWorld.clone().invert();
  const meshes: THREE.Mesh[] = [];
  const segParts: Float32Array[] = [];
  const v = new THREE.Vector3();
  content.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    meshes.push(m);
    // schnelles Treffen auch bei sehr vielen Dreiecken
    const g = m.geometry as THREE.BufferGeometry & { boundsTree?: unknown; computeBoundsTree?: typeof computeBoundsTree };
    if (!g.boundsTree) { g.computeBoundsTree = computeBoundsTree; g.computeBoundsTree(); }
    m.raycast = acceleratedRaycast;
    // Körperkanten in Modell-Koordinaten (ohne Nullpunkt)
    const edges = new THREE.EdgesGeometry(m.geometry, KANTEN_WINKEL);
    const pos = edges.attributes.position;
    const rel = holderInv.clone().multiply(m.matrixWorld);
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(rel);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    segParts.push(out);
    edges.dispose();
  });
  const segs = new Float32Array(segParts.reduce((n, a) => n + a.length, 0));
  segParts.reduce((o, a) => { segs.set(a, o); return o + a.length; }, 0);
  const nPts = segs.length / 3;
  const { circles, segCircle, arcInner } = findCircles(segs);
  const sx = new Float32Array(nPts);
  const sy = new Float32Array(nPts);

  const ray = new THREE.Raycaster();
  const M = new THREE.Matrix4();
  const ndc = new THREE.Vector2();

  /** erster Treffer auf dem Modell unter einem Bildschirmpunkt */
  function hitAt(px: number, py: number, rect: DOMRect) {
    ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera());
    ray.firstHitOnly = true;
    let best: THREE.Intersection | null = null;
    for (const m of meshes) {
      const h = ray.intersectObject(m, false)[0];
      if (h && (!best || h.distance < best.distance)) best = h;
    }
    return best;
  }

  function query(clientX: number, clientY: number): SnapResult | null {
    const rect = dom.getBoundingClientRect();
    const cx = clientX - rect.left;
    const cy = clientY - rect.top;
    const cam = camera();
    cam.updateMatrixWorld();
    M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(holder.matrixWorld);
    const e = M.elements;
    const w2 = rect.width / 2, h2 = rect.height / 2;
    // alle Kantenpunkte auf den Bildschirm rechnen (Parallelprojektion: w = 1)
    for (let i = 0; i < nPts; i++) {
      const x = segs[i * 3], y = segs[i * 3 + 1], z = segs[i * 3 + 2];
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      sx[i] = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) * w2;
      sy[i] = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * h2;
    }
    // c >= 0: Mittelpunkt von Kreis c; i/t: Punkt auf der Kante (für die Sichtprüfung)
    const cands: { kind: SnapKind; d: number; i: number; t: number; c: number }[] = [];
    const nearCircle = new Map<number, number>(); // Kreis -> Index in cands
    const addCircle = (ci: number, d: number, i: number, t: number) => {
      const k = nearCircle.get(ci);
      if (k !== undefined) { if (d < cands[k].d) Object.assign(cands[k], { d, i, t }); return; }
      nearCircle.set(ci, cands.length);
      cands.push({ kind: circles[ci].full ? 'Kreismitte' : 'Bogenmitte', d, i, t, c: ci });
    };
    for (let s = 0; s < nPts; s += 2) {
      const ax = sx[s], ay = sy[s], bx = sx[s + 1], by = sy[s + 1];
      // schneller Ausschluss: Kante weit weg
      if (Math.min(ax, bx) - PX.Ecke > cx || Math.max(ax, bx) + PX.Ecke < cx || Math.min(ay, by) - PX.Ecke > cy || Math.max(ay, by) + PX.Ecke < cy) continue;
      const ci = segCircle[s >> 1];
      const da = Math.hypot(ax - cx, ay - cy);
      const db = Math.hypot(bx - cx, by - cy);
      // Punkte mitten auf einer Rundung sind keine echten Ecken
      if (da < PX.Ecke && !arcInner[s]) cands.push({ kind: 'Ecke', d: da, i: s, t: 0, c: -1 });
      if (db < PX.Ecke && !arcInner[s + 1]) cands.push({ kind: 'Ecke', d: db, i: s, t: 1, c: -1 });
      if (ci < 0) {
        const dm = Math.hypot((ax + bx) / 2 - cx, (ay + by) / 2 - cy);
        if (dm < PX.Kantenmitte) cands.push({ kind: 'Kantenmitte', d: dm, i: s, t: 0.5, c: -1 });
      }
      const lx = bx - ax, ly = by - ay;
      const l2 = lx * lx + ly * ly;
      if (l2 > 1e-6) {
        const t = Math.max(0, Math.min(1, ((cx - ax) * lx + (cy - ay) * ly) / l2));
        const dk = Math.hypot(ax + lx * t - cx, ay + ly * t - cy);
        if (ci >= 0 && dk < PX.Mitte) addCircle(ci, dk, s, t);
        else if (dk < PX.Kante) cands.push({ kind: 'Kante', d: dk, i: s, t, c: -1 });
      }
    }
    // Zeiger direkt auf einem Mittelpunkt
    for (let ci = 0; ci < circles.length; ci++) {
      const o = circles[ci].c;
      const w = e[3] * o.x + e[7] * o.y + e[11] * o.z + e[15];
      const px = ((e[0] * o.x + e[4] * o.y + e[8] * o.z + e[12]) / w + 1) * w2;
      const py = (1 - (e[1] * o.x + e[5] * o.y + e[9] * o.z + e[13]) / w) * h2;
      const d = Math.hypot(px - cx, py - cy);
      if (d < PX.Ecke) addCircle(ci, d, -1, 0);
    }
    cands.sort((a, b) => PRIO[a.kind] - PRIO[b.kind] || a.d - b.d);
    const tol = Math.max(1e-3, worldPerPx(cam, rect) * 3);
    for (const c of cands.slice(0, 24)) {
      const p = c.i < 0 ? circles[c.c].c.clone() : new THREE.Vector3(
        segs[c.i * 3] + (segs[c.i * 3 + 3] - segs[c.i * 3]) * c.t,
        segs[c.i * 3 + 1] + (segs[c.i * 3 + 4] - segs[c.i * 3 + 1]) * c.t,
        segs[c.i * 3 + 2] + (segs[c.i * 3 + 5] - segs[c.i * 3 + 2]) * c.t,
      );
      p.applyMatrix4(holder.matrixWorld);
      // verdeckt? Dann trifft der Strahl zu diesem Punkt vorher etwas anderes
      const s = p.clone().project(cam);
      const h = hitAt((s.x + 1) * w2, (1 - s.y) * h2, rect);
      const camDist = p.clone().sub(ray.ray.origin).dot(ray.ray.direction);
      if (h && h.distance < camDist - tol) continue;
      if (c.c < 0) return { point: p, kind: c.kind, label: c.kind };
      const k = circles[c.c];
      return {
        point: k.c.clone().applyMatrix4(holder.matrixWorld),
        kind: c.kind,
        label: k.full ? `Kreismitte · Ø ${zahl(k.r * 2)}` : `Bogenmitte · R ${zahl(k.r)}`,
      };
    }
    const h = hitAt(cx, cy, rect);
    return h ? { point: h.point.clone(), kind: 'Fläche', label: 'Fläche' } : null;
  }

  return {
    query,
    dispose() {
      for (const m of meshes) {
        const g = m.geometry as THREE.BufferGeometry & { disposeBoundsTree?: () => void; boundsTree?: unknown };
        g.boundsTree = undefined;
      }
    },
  };
}

/** Größe eines Bildschirmpunkts in mm (Parallelprojektion) */
export function worldPerPx(cam: THREE.Camera, rect: DOMRect): number {
  const c = cam as THREE.OrthographicCamera;
  return c.isOrthographicCamera ? (c.top - c.bottom) / c.zoom / rect.height : 1;
}

/**
 * Kreise und Kreisbögen in den Körperkanten finden.
 * Eine Rundung ist im Modell ein Vieleck aus gleich langen, gleichmäßig abknickenden Kanten.
 * Solche Ketten werden gesucht und auf einen Kreis geprüft (eben, gleicher Abstand zur Mitte).
 */
export function findCircles(segs: Float32Array): { circles: Circle[]; segCircle: Int32Array; arcInner: Uint8Array } {
  const nSeg = segs.length / 6;
  const segCircle = new Int32Array(nSeg).fill(-1);
  const arcInner = new Uint8Array(nSeg * 2); // Kantenpunkt liegt mitten auf einem Bogen
  const circles: Circle[] = [];
  if (!nSeg) return { circles, segCircle, arcInner };

  // gleiche Punkte zusammenführen (Raster 0,001 mm)
  const key = (i: number) => `${Math.round(segs[i * 3] * 1000)},${Math.round(segs[i * 3 + 1] * 1000)},${Math.round(segs[i * 3 + 2] * 1000)}`;
  const ids = new Map<string, number>();
  const vOf = new Int32Array(nSeg * 2);
  const pos: number[] = [];
  for (let i = 0; i < nSeg * 2; i++) {
    const k = key(i);
    let id = ids.get(k);
    if (id === undefined) { id = ids.size; ids.set(k, id); pos.push(segs[i * 3], segs[i * 3 + 1], segs[i * 3 + 2]); }
    vOf[i] = id;
  }
  const nV = ids.size;
  // Nachbarschaft (doppelte Kanten nur einmal)
  const adj: number[][] = Array.from({ length: nV }, () => []);
  const seen = new Set<string>();
  for (let k = 0; k < nSeg; k++) {
    const a = vOf[k * 2], b = vOf[k * 2 + 1];
    if (a === b) continue;
    const sk = a < b ? `${a},${b}` : `${b},${a}`;
    if (seen.has(sk)) continue;
    seen.add(sk);
    adj[a].push(k); adj[b].push(k);
  }
  const other = (k: number, v: number) => (vOf[k * 2] === v ? vOf[k * 2 + 1] : vOf[k * 2]);
  const P = (v: number) => new THREE.Vector3(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);

  // Ketten über Punkte mit genau zwei Kanten
  const used = new Uint8Array(nSeg);
  const chains: { vs: number[]; ks: number[]; closed: boolean }[] = [];
  const walk = (start: number, k0: number) => {
    const vs = [start], ks: number[] = [];
    let v = start, k = k0;
    while (!used[k]) {
      used[k] = 1;
      ks.push(k);
      v = other(k, v);
      vs.push(v);
      if (v === start || adj[v].length !== 2) break;
      k = adj[v][0] === k ? adj[v][1] : adj[v][0];
    }
    if (ks.length) chains.push({ vs, ks, closed: v === start && adj[start].length === 2 });
  };
  for (let v = 0; v < nV; v++) if (adj[v].length !== 2) for (const k of adj[v]) walk(v, k);
  for (let v = 0; v < nV; v++) for (const k of adj[v]) if (!used[k]) walk(v, k); // geschlossene Ringe

  const MIN = (0.2 * Math.PI) / 180, MAX = (50 * Math.PI) / 180;
  const d1 = new THREE.Vector3(), d2 = new THREE.Vector3(), nPrev = new THREE.Vector3(), nCur = new THREE.Vector3();

  /** passen die Kanten ks[j-1] und ks[j] (Knick am Punkt vs[j]) zu einem Bogen? */
  const joint = (vs: number[], j: number, jPrev: number | null): boolean => {
    const a = P(vs[j - 1]), b = P(vs[j]), c = P(vs[j + 1]);
    d1.subVectors(b, a); d2.subVectors(c, b);
    const l1 = d1.length(), l2 = d2.length();
    if (l1 < 1e-6 || l2 < 1e-6 || Math.max(l1, l2) / Math.min(l1, l2) > 2) return false;
    const ang = d1.angleTo(d2);
    if (ang < MIN || ang > MAX) return false;
    nCur.crossVectors(d1, d2).normalize();
    if (jPrev !== null) {
      const a0 = P(vs[jPrev - 1]), b0 = P(vs[jPrev]), c0 = P(vs[jPrev + 1]);
      nPrev.crossVectors(b0.clone().sub(a0), c0.clone().sub(b0)).normalize();
      if (nPrev.dot(nCur) < 0.9) return false; // Richtungswechsel (S-Kurve) oder nicht eben
    }
    return true;
  };

  const fit = (pts: THREE.Vector3[]): Circle | null => {
    const a = pts[0], b = pts[Math.floor(pts.length / 2)], c = pts[pts.length - 1].equals(a) ? pts[Math.floor(pts.length / 4)] : pts[pts.length - 1];
    const ab = b.clone().sub(a), ac = c.clone().sub(a);
    const n = ab.clone().cross(ac);
    const n2 = n.lengthSq();
    if (n2 < 1e-12) return null;
    // Umkreismittelpunkt
    const center = a.clone().add(
      n.clone().cross(ab).multiplyScalar(ac.lengthSq()).add(ac.clone().cross(n).multiplyScalar(ab.lengthSq())).divideScalar(2 * n2),
    );
    const r = center.distanceTo(a);
    if (!(r > 1e-4) || r > 1e6) return null;
    n.normalize();
    const tol = Math.max(r * 0.02, 0.05);
    for (const p of pts) {
      if (Math.abs(p.distanceTo(center) - r) > tol) return null;
      if (Math.abs(p.clone().sub(center).dot(n)) > tol) return null;
    }
    return { c: center, r, full: false, n };
  };

  const arcs: { vs: number[]; ks: number[] }[] = [];
  const take = (vs: number[], ks: number[], closed: boolean) => {
    if (ks.length < 3) return;
    let circle = fit(vs.map(P));
    // offener Bogen: evtl. hängt am Ende noch ein kurzes gerades Stück dran
    for (const [a, b] of [[1, 0], [0, 1], [1, 1]]) {
      if (circle || closed || ks.length - a - b < 3) break;
      const v2 = vs.slice(a, vs.length - b);
      circle = fit(v2.map(P));
      if (circle) { vs = v2; ks = ks.slice(a, ks.length - b); }
    }
    if (!circle) return;
    const pts = vs.map(P);
    // überstrichener Winkel
    let sweep = 0;
    for (let i = 0; i + 1 < pts.length; i++) sweep += pts[i].clone().sub(circle.c).angleTo(pts[i + 1].clone().sub(circle.c));
    circle.full = closed || sweep > (300 * Math.PI) / 180;
    const ci = circles.length;
    circles.push(circle);
    arcs.push({ vs, ks });
    for (const k of ks) segCircle[k] = ci;
    // innere Punkte des Bogens (beim Vollkreis alle)
    const inner = new Set(circle.full ? vs : vs.slice(1, -1));
    for (const k of ks) {
      if (inner.has(vOf[k * 2])) arcInner[k * 2] = 1;
      if (inner.has(vOf[k * 2 + 1])) arcInner[k * 2 + 1] = 1;
    }
  };

  for (const ch of chains) {
    let { vs, ks } = ch;
    const m = ks.length;
    if (m < 3) continue;
    if (ch.closed) {
      // vs[0] === vs[m]; Knick j sitzt am Punkt vs[j] zwischen ks[j-1] und ks[j]
      const ring = [vs[m - 1], ...vs, vs[1]];
      const ok: boolean[] = [];
      for (let j = 0; j < m; j++) ok.push(joint(ring, j + 1, j > 0 && ok[j - 1] ? j : null));
      if (ok.every(Boolean)) { take(vs, ks, true); continue; }
      // an einer Bruchstelle aufschneiden und wie eine offene Kette behandeln
      const br = ok.indexOf(false);
      vs = [...vs.slice(br, m), ...vs.slice(0, br + 1)];
      ks = [...ks.slice(br), ...ks.slice(0, br)];
    }
    // offene Kette in Bogen-Abschnitte teilen
    let start = 0;
    let prev: number | null = null;
    for (let j = 1; j <= ks.length; j++) {
      const good = j < ks.length && joint(vs, j, prev);
      if (good) { prev = j; continue; }
      if (j - start >= 3) take(vs.slice(start, j + 1), ks.slice(start, j), false);
      start = j;
      prev = null;
    }
  }
  return mergeArcs(circles, arcs, segCircle, arcInner, P);
}

/**
 * Teilbögen desselben Kreises zusammenfassen (z. B. eine Bohrung, deren Rand in mehrere Stücke geteilt ist).
 * Ergibt sich zusammen ein ganzer Umfang, ist es ein Vollkreis.
 */
function mergeArcs(circles: Circle[], arcs: { vs: number[]; ks: number[] }[], segCircle: Int32Array, arcInner: Uint8Array,
  P: (v: number) => THREE.Vector3) {
  const order = circles.map((_, i) => i).sort((a, b) => circles[a].r - circles[b].r);
  const root = circles.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let x = 0; x < order.length; x++) {
    const A = circles[order[x]];
    const tol = Math.max(A.r * 0.02, 0.05);
    for (let y = x + 1; y < order.length && circles[order[y]].r - A.r <= tol; y++) {
      const B = circles[order[y]];
      if (A.c.distanceTo(B.c) <= tol && Math.abs(A.n.dot(B.n)) > 0.99) root[find(order[y])] = find(order[x]);
    }
  }
  const groups = new Map<number, number[]>();
  circles.forEach((_, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), i]); });

  const out: Circle[] = [];
  const BINS = 36;
  for (const members of groups.values()) {
    const ni = out.length;
    const c = new THREE.Vector3(), n = circles[members[0]].n;
    let r = 0;
    for (const m of members) { c.add(circles[m].c); r += circles[m].r; }
    c.divideScalar(members.length); r /= members.length;
    let full = members.some((m) => circles[m].full);
    if (!full && members.length > 1) {
      // überdeckte Winkel in 10°-Schritten zählen
      const u = P(arcs[members[0]].vs[0]).sub(c).projectOnPlane(n).normalize();
      const w = n.clone().cross(u);
      const ang = (v: number) => { const d = P(v).sub(c); return Math.atan2(d.dot(w), d.dot(u)); };
      const bins = new Uint8Array(BINS);
      for (const m of members) {
        const vs = arcs[m].vs;
        for (let i = 0; i + 1 < vs.length; i++) {
          let a = ang(vs[i]), b = ang(vs[i + 1]);
          if (b - a > Math.PI) b -= 2 * Math.PI; else if (a - b > Math.PI) a -= 2 * Math.PI;
          for (let t = 0; t <= 4; t++) {
            const x = a + ((b - a) * t) / 4;
            bins[((Math.floor(((x + Math.PI) / (2 * Math.PI)) * BINS) % BINS) + BINS) % BINS] = 1;
          }
        }
      }
      full = bins.reduce((s, x) => s + x, 0) >= BINS - 2;
    }
    out.push({ c, r, full, n });
    for (const m of members) {
      for (const k of arcs[m].ks) {
        segCircle[k] = ni;
        if (full) { arcInner[k * 2] = 1; arcInner[k * 2 + 1] = 1; } // ganzer Kreis: keine Ecken darauf
      }
    }
  }
  return { circles: out, segCircle, arcInner };
}
