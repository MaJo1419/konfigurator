/**
 * 0.280 Sicherheitszaun im 3D: Pfosten mit Grundplatte, Gitterfeld (Maschenweite 80 × 80), Hydraulik-Platte, Portal (0.281),
 * Tür mit Sturz und Schwenkbereich (Viertelkreis am Boden). Alles in Weltkoordinaten (mm, Z oben).
 * Maße siehe domain/fence.ts (FENCE).
 */
import * as THREE from 'three';
import { doorGeo, FENCE, fieldColor, slideGeo, fenceLayout, type Fence, type FenceField, type FencePt, type FenceXY } from '@/domain/fence';

const BOX = new THREE.BoxGeometry(1, 1, 1);

export interface FenceLook {
  post: THREE.MeshStandardMaterial;
  plate: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  hyd: THREE.MeshStandardMaterial;
  mesh: THREE.LineBasicMaterial;
  swing: THREE.MeshBasicMaterial;
  swingLine: THREE.LineBasicMaterial;
  pass: THREE.MeshStandardMaterial;
}

export function fenceLook(): FenceLook {
  return {
    post: new THREE.MeshStandardMaterial({ color: 0x3b4250, metalness: 0.3, roughness: 0.6 }),
    plate: new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.3, roughness: 0.7 }),
    frame: new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.3, roughness: 0.6 }),
    hyd: new THREE.MeshStandardMaterial({ color: 0x9aa3af, metalness: 0.2, roughness: 0.8 }),
    mesh: new THREE.LineBasicMaterial({ color: 0x4b5563, transparent: true, opacity: 0.85 }),
    swing: new THREE.MeshBasicMaterial({ color: 0x16a34a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
    swingLine: new THREE.LineBasicMaterial({ color: 0x16a34a }),
    pass: new THREE.MeshStandardMaterial({ color: 0xf97316, metalness: 0.2, roughness: 0.7 }),
  };
}

/** 0.429 (Basti): eingefärbtes Aussehen je Farbe (Pfosten, Rahmen, Gitter, Hydraulik-Platte) – einmal gebaut, geteilt */
const tinted = new Map<string, FenceLook>();
export function tintedLook(look: FenceLook, color: string): FenceLook {
  let t = tinted.get(color);
  if (!t) {
    const c = new THREE.Color(color);
    const m = (base: THREE.MeshStandardMaterial) => { const x = base.clone(); x.color.copy(c); return x; };
    const mesh = look.mesh.clone();
    mesh.color.copy(c);
    mesh.opacity = 1;
    t = { ...look, post: m(look.post), frame: m(look.frame), hyd: m(look.hyd), mesh };
    tinted.set(color, t);
  }
  return t;
}

/** Quader von a nach b (Grundriss), Querschnitt `t` (quer) × `h` (hoch), Unterkante z0 */
function bar(a: FencePt, b: FencePt, t: number, z0: number, h: number, mat: THREE.Material): THREE.Mesh {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(Math.max(1, len), t, h);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z0 + h / 2);
  m.rotation.z = Math.atan2(dy, dx);
  return m;
}

function block(p: FencePt, sx: number, sy: number, z0: number, h: number, rot: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(sx, sy, h);
  m.position.set(p[0], p[1], z0 + h / 2);
  m.rotation.z = rot;
  return m;
}

const lerp = (a: FencePt, b: FencePt, t: number): FencePt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * Gitterfeld zwischen a und b (Pfostenmitten): Rahmen 20 × 20 rundum, darin Drähte alle 80 mm (als Linien, sparsam).
 * `lines` sammelt die Drähte (x,y,z-Paare) für eine gemeinsame Linien-Geometrie.
 */
function gridPanel(g: THREE.Group, a: FencePt, b: FencePt, look: FenceLook, lines: number[], frameMat = look.frame, gz: number = FENCE.gridZ, gh: number = FENCE.gridH) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const gap = FENCE.post / 2 + 10;
  if (len <= gap * 2 + 20) return;
  const p0 = lerp(a, b, gap / len), p1 = lerp(a, b, 1 - gap / len);
  const z0 = gz, z1 = gz + gh, f = 20;
  g.add(bar(p0, p1, f, z0, f, frameMat));
  g.add(bar(p0, p1, f, z1 - f, f, frameMat));
  g.add(block(p0, f, f, z0, gh, Math.atan2(b[1] - a[1], b[0] - a[0]), frameMat));
  g.add(block(p1, f, f, z0, gh, Math.atan2(b[1] - a[1], b[0] - a[0]), frameMat));
  const w = len - gap * 2;
  for (let s = FENCE.mesh; s < w - 5; s += FENCE.mesh) {
    const q = lerp(p0, p1, s / w);
    lines.push(q[0], q[1], z0 + f, q[0], q[1], z1 - f);
  }
  for (let z = z0 + FENCE.mesh; z < z1 - 5; z += FENCE.mesh) lines.push(p0[0], p0[1], z, p1[0], p1[1], z);
}

/** Viertelkreis-Fläche + Bogen am Boden (Schwenkbereich der Tür) */
function swingArea(g: THREE.Group, hinge: FencePt, from: FencePt, to: FencePt, r: number, look: FenceLook) {
  const a0 = Math.atan2(from[1] - hinge[1], from[0] - hinge[0]);
  let a1 = Math.atan2(to[1] - hinge[1], to[0] - hinge[0]);
  let d = a1 - a0;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  a1 = a0 + d;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  const steps = 24;
  const arc: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = a0 + (d * i) / steps;
    shape.lineTo(Math.cos(t) * r, Math.sin(t) * r);
    arc.push(hinge[0] + Math.cos(t) * r, hinge[1] + Math.sin(t) * r, 3);
  }
  shape.lineTo(0, 0);
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), look.swing);
  fill.position.set(hinge[0], hinge[1], 2);
  fill.userData.glow = true; // nicht als Fläche in die Zeichnung (dort kommt der Bogen als Linie)
  fill.renderOrder = 2;
  g.add(fill);
  // Bogen + offener Flügel als Linien – in der Draufsicht der Zeichnung als Türbogen
  const seg: number[] = [];
  for (let i = 0; i + 5 < arc.length; i += 3) seg.push(arc[i], arc[i + 1], arc[i + 2], arc[i + 3], arc[i + 4], arc[i + 5]);
  seg.push(hinge[0], hinge[1], 3, to[0], to[1], 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const l = new THREE.LineSegments(geo, look.swingLine);
  l.userData.toDrawing = true;
  g.add(l);
}

/** Schiebeweg am Boden: Streifen vor dem Nachbarfeld + Umriss als Linien (auch in der Zeichnung) */
function slideArea(g: THREE.Group, from: [FencePt, FencePt], to: [FencePt, FencePt], out: FencePt, look: FenceLook) {
  const w = 60; // Streifenbreite quer
  const q = (p: FencePt, k: number): FencePt => [p[0] + out[0] * k, p[1] + out[1] * k];
  // Fläche über geschlossen + offen (die ganze Laufbahn)
  const ends = [from[0], from[1], to[0], to[1]];
  const d: FencePt = [from[1][0] - from[0][0], from[1][1] - from[0][1]];
  const L = Math.hypot(d[0], d[1]) || 1;
  const u: FencePt = [d[0] / L, d[1] / L];
  const proj = ends.map((p) => (p[0] - from[0][0]) * u[0] + (p[1] - from[0][1]) * u[1]);
  const t0 = Math.min(...proj), t1 = Math.max(...proj);
  const A: FencePt = [from[0][0] + u[0] * t0, from[0][1] + u[1] * t0], B: FencePt = [from[0][0] + u[0] * t1, from[0][1] + u[1] * t1];
  const c = [q(A, -w / 2), q(B, -w / 2), q(B, w / 2), q(A, w / 2)];
  const shape = new THREE.Shape(c.map((p) => new THREE.Vector2(p[0], p[1])));
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), look.swing);
  fill.position.z = 2;
  fill.userData.glow = true;
  fill.renderOrder = 2;
  g.add(fill);
  // offener Flügel als Umriss + Pfeil in Schieberichtung
  const seg: number[] = [];
  const o0 = q(to[0], -w / 2), o1 = q(to[1], -w / 2), o2 = q(to[1], w / 2), o3 = q(to[0], w / 2);
  for (const [a, b] of [[o0, o1], [o1, o2], [o2, o3], [o3, o0]] as [FencePt, FencePt][]) seg.push(a[0], a[1], 3, b[0], b[1], 3);
  const m0: FencePt = [(from[0][0] + from[1][0]) / 2, (from[0][1] + from[1][1]) / 2], m1: FencePt = [(to[0][0] + to[1][0]) / 2, (to[0][1] + to[1][1]) / 2];
  const dl = Math.hypot(m1[0] - m0[0], m1[1] - m0[1]) || 1, v: FencePt = [(m1[0] - m0[0]) / dl, (m1[1] - m0[1]) / dl];
  const head = Math.min(150, dl / 4);
  seg.push(m0[0], m0[1], 3, m1[0], m1[1], 3);
  for (const s of [1, -1]) seg.push(m1[0], m1[1], 3, m1[0] - v[0] * head + out[0] * head * 0.6 * s, m1[1] - v[1] * head + out[1] * head * 0.6 * s, 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const l = new THREE.LineSegments(geo, look.swingLine);
  l.userData.toDrawing = true;
  g.add(l);
}

export interface FenceBuild {
  group: THREE.Group;
  /** Mesh → Feldnummer (fürs Anklicken) */
  fields: FenceField[];
}

/**
 * Zaun bauen. `pts` = Eckpunkte wie heute (mitgewandert), `center` = Mitte der Anlage (Innenseite bei offenen Zäunen).
 * Jedes Teil trägt userData.fence (id) und userData.field (Feldnummer, Pfosten = Feld, zu dem er gehört).
 */
export function buildFence(f: Fence, pts: FenceXY[], center: FencePt | null, look0: FenceLook, o: {
  showPass?: boolean; tags?: Map<string, string>;
  /** 0.429: Farben aus dem Zaun anwenden (nicht bei gläsern/Vorschau) */
  colors?: boolean;
  /** 0.429: an diesen Enden steht schon der Pfosten eines anderen Zauns – hier keinen eigenen */
  skipStart?: boolean; skipEnd?: boolean;
} = {}): FenceBuild {
  const fx: Fence = { ...f, pts };
  const lay = fenceLayout(fx);
  const g = new THREE.Group();
  g.name = `fence:${f.id}`;
  g.userData.uid = `fence:${f.id}`;
  /** Drähte je Aussehen (eingefärbte Felder bekommen eigene Linien) */
  const lineSets = new Map<FenceLook, number[]>();
  const linesOf = (l: FenceLook) => { let a = lineSets.get(l); if (!a) lineSets.set(l, (a = [])); return a; };
  /** 0.429: Farbe je Feld (Schlüssel) für die Zeichnung */
  const colorByField: (string | undefined)[] = [];
  g.userData.fieldColors = colorByField;
  /** 0.286: Kurzzeichen je Einsatz (SHy1 …) – Punkt oben mittig auf dem Feld, für das Schild im 3D und die Zeichnung */
  const tagPts: FenceTagPt[] = [];
  g.userData.tagPts = tagPts;
  const tag = (o3: THREE.Object3D, field: number) => { o3.traverse((c) => { c.userData.fence = f.id; c.userData.field = field; }); };
  lay.fields.forEach((x, i) => {
    const part = new THREE.Group();
    const col = o.colors ? fieldColor(f, x) : undefined;
    colorByField.push(col);
    const look = col ? tintedLook(look0, col) : look0;
    const lines = linesOf(look);
    part.userData.color = col;
    const rot = Math.atan2(x.b[1] - x.a[1], x.b[0] - x.a[0]);
    // Pfosten + Grundplatte am Anfang des Elements (0.429: nicht, wenn dort schon der Pfosten eines anderen Zauns steht)
    if (!(i === 0 && o.skipStart)) {
      part.add(block(x.a, FENCE.post, FENCE.post, FENCE.plateT, FENCE.postH - FENCE.plateT, rot, look.post));
      part.add(block(x.a, FENCE.plate, FENCE.plate, 0, FENCE.plateT, rot, look.plate));
    }
    if (x.kind === 'std' || x.kind === 'pass') {
      gridPanel(part, x.a, x.b, look, lines, x.kind === 'pass' && o.showPass ? look.pass : look.frame);
    } else if (x.kind === 'slide') {
      // Schiebetür: Sturz wie die Tür, Flügel außen vor der Öffnung, Schiebeweg am Boden
      part.add(bar(x.a, x.b, FENCE.post, FENCE.postH, FENCE.lintel, look.post));
      const s = slideGeo(fx, x, center);
      gridPanel(part, s.closed[0], s.closed[1], look, lines);
      slideArea(part, s.closed, s.open, s.out, look);
    } else if (x.kind === 'portal') {
      // Portal: Gitter nur 600 hoch ab 1200 (darunter frei zum Durchfahren)
      gridPanel(part, x.a, x.b, look, lines, look.frame, FENCE.portalZ, FENCE.portalH);
    } else if (x.kind === 'hyd') {
      const len = x.width, gap = FENCE.post / 2 + 10;
      if (len > gap * 2) part.add(bar(lerp(x.a, x.b, gap / len), lerp(x.a, x.b, 1 - gap / len), FENCE.hydT, FENCE.gridZ, FENCE.gridH, look.hyd));
    } else if (x.kind === 'door') {
      // Sturz oben auf den Pfosten, darunter 2000 mm Durchgang
      part.add(bar(x.a, x.b, FENCE.post, FENCE.postH, FENCE.lintel, look.post));
      const d = doorGeo(fx, x, center);
      // Türflügel geschlossen (Gitter wie das Zaunelement), Bänder am Anschlag
      gridPanel(part, d.hinge, d.closedEnd, look, lines);
      swingArea(part, d.hinge, d.closedEnd, d.openEnd, d.leaf, look);
    }
    tag(part, i);
    g.add(part);
    const t = x.insert ? o.tags?.get(x.insert.id) : undefined;
    if (x.insert && t) tagPts.push({ uid: `fenceins:${x.insert.id}`, text: t, p: [(x.a[0] + x.b[0]) / 2, (x.a[1] + x.b[1]) / 2, FENCE.postH + FENCE.lintel] });
  });
  if (lay.endPost && !o.skipEnd) {
    const x = lay.fields[lay.fields.length - 1];
    const col = o.colors ? fieldColor(f, x) : undefined;
    const look = col ? tintedLook(look0, col) : look0;
    const rot = Math.atan2(x.b[1] - x.a[1], x.b[0] - x.a[0]);
    const end = new THREE.Group();
    end.add(block(x.b, FENCE.post, FENCE.post, FENCE.plateT, FENCE.postH - FENCE.plateT, rot, look.post));
    end.add(block(x.b, FENCE.plate, FENCE.plate, 0, FENCE.plateT, rot, look.plate));
    end.userData.color = col;
    tag(end, lay.fields.length - 1);
    g.add(end);
  }
  for (const [lk, lines] of lineSets) {
    if (!lines.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const l = new THREE.LineSegments(geo, lk.mesh);
    l.userData.fence = f.id;
    l.userData.meshLines = true;
    g.add(l);
  }
  return { group: g, fields: lay.fields };
}

/** 0.286: Kurzzeichen-Punkt eines Einsatzes (Koordinaten der Zaun-Gruppe) */
export interface FenceTagPt { uid: string; text: string; p: [number, number, number] }

/** gebaute Geometrie freigeben (Kasten-Geometrie und Materialien sind geteilt und bleiben) */
export function disposeFence(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && m.geometry !== BOX) m.geometry.dispose();
  });
}
