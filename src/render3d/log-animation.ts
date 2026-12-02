/**
 * Animation (0.144): zeigt die Stämme auf dem Weg durch die Anlage.
 * Was wo ist, rechnet domain/simulation (Weg, Takt, Querschnitte) – hier wird nur gezeichnet.
 * Vereinfacht (Basti, 2026-11-16): an jeder Werkzeugebene wechselt der Querschnitt, keine bewegten Werkzeuge.
 * Welt in mm, Z oben.
 */
import * as THREE from 'three';
import { axisAt, pointAt, type FlowPath, type LogPose, type SimSettings } from '@/domain/simulation/flow';
import { centroid, ejected, movesTime, poseAfter, type MovePose, sections, sortedSteps, type Move, type P2, type ProcessDef, type Section, type StepKind } from '@/domain/simulation/process';

/** Werkzeugebene auf dem Weg */
export interface ToolMark { s: number; kind: StepKind; /** Ende der Position, zu der das Werkzeug gehört */ end: number; moves?: Move[]; /** 0.166: Position und Schritt (zum Ziehen) */ uid?: string; stepId?: string }

export interface LogAnimation {
  group: THREE.Group;
  /** Weg und Bearbeitung je Position (uid → Bearbeitung) setzen */
  setLine(path: FlowPath, process: Map<string, ProcessDef | undefined>, s: SimSettings, height: number): void;
  /** Stämme zeichnen */
  draw(logs: LogPose[]): void;
  /** 0.166: Fläche unter dem Sichtstrahl (Position + Schritt), null = keine (oder Flächen ausgeblendet) */
  pickPlane(ray: THREE.Ray): { uid: string; stepId: string } | null;
  /** Rundlauf: Versatz der Abzug-Stelle am Querförderer `uid` (mm in Stammrichtung) unter dem Sichtstrahl */
  xferAlong(ray: THREE.Ray, uid: string): number | null;
  /** 0.367: Höhe (Welt-Z) des Zeigers über der Höhen-Fläche dieses Förderers, minus `minus` */
  levelAt(ray: THREE.Ray, uid: string, minus: number): number | null;
  /** 0.166: Stelle auf dem Weg (mm ab Anfang), die dem Sichtstrahl am nächsten liegt */
  sAlong(ray: THREE.Ray): number | null;
  /** Mitte des Stamms `n` (für „Kamera folgt“), null = nicht auf dem Weg */
  centerOf(logs: LogPose[], n: number): THREE.Vector3 | null;
  /** so viel mm müssen Stämme über das Ende des Wegs hinaus „leben“, damit abgeworfene Bretter ihren Weg zu Ende fahren */
  extraLength(): number;
  dispose(): void;
}

function canvasTex(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Rinde: dunkle Längsfurchen */
const barkTex = () => canvasTex(128, 256, (g) => {
  g.fillStyle = '#80603f'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(${30 + Math.random() * 30},${20 + Math.random() * 15},10,${0.4 + Math.random() * 0.4})`;
    g.lineWidth = 1 + Math.random() * 3;
    const x = Math.random() * 128;
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, 80, x - 6, 170, x + 2, 256); g.stroke();
  }
});
/** Holz längs: feine helle Fasern */
const woodTex = () => canvasTex(128, 256, (g) => {
  g.fillStyle = '#e3c48f'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 50; i++) {
    g.strokeStyle = `rgba(160,110,50,${0.08 + Math.random() * 0.15})`;
    g.lineWidth = 1 + Math.random() * 2;
    const x = Math.random() * 128;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (Math.random() - 0.5) * 10, 256); g.stroke();
  }
});
/** Stirnseite: Jahresringe */
const ringTex = () => canvasTex(256, 256, (g) => {
  g.fillStyle = '#ecd3a2'; g.fillRect(0, 0, 256, 256);
  for (let r = 4; r < 128; r += 5 + Math.random() * 4) {
    g.strokeStyle = `rgba(150,100,45,${0.25 + Math.random() * 0.25})`;
    g.lineWidth = 1.2;
    g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
  }
});

/** Zusätzlicher Abstand je weiterem Seitenbrett (mm), wenn „auseinanderziehen“ an ist */
const SPREAD = 60;
/** 0.151: abgetrennte Seitenware rückt so weit vom Stamm ab (mm), läuft aber mit, bis sie abgeworfen wird */
const RIDE = 40;
/** nach dem Ende der Bewegungen bleibt ein abgeworfenes Brett noch so lange liegen (s) */
const LINGER = 1.5;
/** 0.155: Abstand zwischen flach gelegten Brettern (mm) */
const GAP_FLAT = 40;

/**
 * Prisma der Länge 1 (z 0…1) über einem Querschnitt. Gruppen: 0 = Stirnseiten, 1 = Schnittflächen, 2 = Rinde.
 * `bark[k]` sagt, ob die Kante k → k+1 noch Rinde ist.
 */
function prismGeometry(pts: [number, number][], bark: boolean[]): THREE.BufferGeometry {
  let p = pts, b = bark;
  const ccw = THREE.ShapeUtils.area(p.map((q) => new THREE.Vector2(q[0], q[1]))) > 0;
  if (!ccw) { p = [...p].reverse(); b = p.map((_, k) => bark[(pts.length - 2 - k + pts.length) % pts.length]); }
  const pos: number[] = [];
  const tri = THREE.ShapeUtils.triangulateShape(p.map((q) => new THREE.Vector2(q[0], q[1])), []);
  for (const t of tri) {
    const [a, c, d] = t.map((i) => p[i]);
    const up = (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) > 0;
    const [x, y] = up ? [c, d] : [d, c];
    pos.push(a[0], a[1], 1, x[0], x[1], 1, y[0], y[1], 1); // vorne
    pos.push(a[0], a[1], 0, y[0], y[1], 0, x[0], x[1], 0); // hinten
  }
  const capCount = pos.length / 3;
  const quads: number[][] = [[], []];
  p.forEach((q, k) => {
    const n = p[(k + 1) % p.length];
    quads[b[k] ? 1 : 0].push(q[0], q[1], 0, n[0], n[1], 0, n[0], n[1], 1, q[0], q[1], 0, n[0], n[1], 1, q[0], q[1], 1);
  });
  pos.push(...quads[0], ...quads[1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.addGroup(0, capCount, 0);
  g.addGroup(capCount, quads[0].length / 3, 1);
  g.addGroup(capCount + quads[0].length / 3, quads[1].length / 3, 2);
  g.computeVertexNormals();
  return g;
}

interface Curtain { s: number; field: THREE.MeshBasicMaterial; beam: THREE.MeshBasicMaterial; on?: boolean }

export function createLogAnimation(): LogAnimation {
  const group = new THREE.Group();
  group.name = 'log-animation';
  const logs = new THREE.Group();
  const tools = new THREE.Group();
  /** 0.370 (Basti): Steuerkreuz (grüne/blaue Pfeile) eigene Gruppe – getrennt von den Flächen ausblendbar */
  const cross = new THREE.Group();
  group.add(tools, cross, logs);
  const texs = [barkTex(), woodTex(), ringTex()];
  const mBark = new THREE.MeshStandardMaterial({ map: texs[0], roughness: 0.95 });
  const mWood = new THREE.MeshStandardMaterial({ map: texs[1], roughness: 0.8 });
  const mCut = new THREE.MeshStandardMaterial({ color: 0xf0d9a8, roughness: 0.7 });
  const mSide = new THREE.MeshStandardMaterial({ color: 0xd9b57a, roughness: 0.75 });
  // gespante Flächen: ohne Bild (die Koordinaten der Prismen sind mm, ein Bild würde sich jeden mm wiederholen)
  const mFlat = new THREE.MeshStandardMaterial({ color: 0xe2c287, roughness: 0.8 });
  const mRing = new THREE.MeshStandardMaterial({ map: texs[2], roughness: 0.8 });
  const mTool = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  const mMess = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  const mXfer = new THREE.MeshBasicMaterial({ color: 0x16a34a, transparent: true, opacity: 0.9, depthTest: false });
  const mLvl = new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.9, depthTest: false });
  const mGrip = new THREE.MeshBasicMaterial({ visible: false });
  const mDrop = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  /** 0.152: Rinde auf den Mantelflächen bearbeiteter Stücke (ohne Bild, Prismen sind in der Länge gestreckt) */
  const mBarkFlat = new THREE.MeshStandardMaterial({ color: 0x6f5237, roughness: 0.95 });
  const mPost = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.6 });
  const mats = [mXfer, mLvl, mGrip, mPost, mBark, mWood, mCut, mSide, mFlat, mRing, mTool, mMess, mDrop, mBarkFlat];

  let path: FlowPath | null = null;
  let sim: SimSettings | null = null;
  let lift = 0;
  let marks: ToolMark[] = [];
  let states: Section[] = [];
  /** Prismen-Geometrien je Zustand und Stück, Länge 1 (werden je Abschnitt in der Länge gestreckt) */
  let prisms: (THREE.BufferGeometry | null)[][] = [];
  let ranks: number[][] = [];
  /** 0.151: je Werkzeug „Abtransport“ (Nummer in marks) die abgeworfenen Stücke des Zustands davor */
  let ejects = new Map<number, number[]>();
  /** 0.155: so weit rückt ein abgeworfenes Brett beim Flachlegen (Kippen) zusätzlich nach außen, damit es nicht auf dem Nachbarn liegt */
  let flatSep = new Map<string, number>();
  /** 0.160: Bewegungen je Abwurf-Werkzeug und Brett (siehe boardMoves) */
  let queues = new Map<number, Map<number, Move[]>>();
  const frameGeoms: THREE.BufferGeometry[] = [];
  /** 0.157: Lichtvorhänge der Messungen (eigenes Material, damit jeder für sich aufleuchtet) */
  let curtains: Curtain[] = [];

  function clearPrisms() { for (const row of prisms) for (const g of row) g?.dispose(); prisms = []; }

  function setLine(p: FlowPath, process: Map<string, ProcessDef | undefined>, s: SimSettings, height: number) {
    path = p; sim = s; lift = height;
    // alle Werkzeuge der Linie in Reihenfolge – ein Stamm kommt an allen nacheinander vorbei
    const all: { s: number; end: number; uid: string; step: NonNullable<ProcessDef>['steps'][number] }[] = [];
    for (const st of p.stations) {
      for (const step of sortedSteps(process.get(st.uid)?.steps ?? [])) all.push({ s: st.s0 + step.at, end: Math.max(st.s1, st.s0 + step.at), uid: st.uid, step });
    }
    all.sort((a, b) => a.s - b.s);
    marks = all.map((x) => ({ s: x.s, kind: x.step.kind, end: x.end, moves: x.step.moves, uid: x.uid, stepId: x.step.id }));
    tools.visible = s.planes !== false;
    cross.visible = s.cross !== false;
    const steps = all.map((x, i) => ({ ...x.step, at: i }));
    states = sections(steps, (s.diaButt + s.diaTop) / 2);
    ejects = new Map();
    steps.forEach((st, k) => { if (st.kind === 'abtransport') ejects.set(k, ejected(states[k], st)); });
    flatSep = new Map();
    queues = new Map();
    for (const [m, list] of ejects) {
      const groups = new Map<string, { j: number; c: number; h: number }[]>();
      for (const j of list) {
        const pts = states[m].pieces[j].pts, [cx, cy] = centroid(pts);
        const i = Math.abs(cx) >= Math.abs(cy) ? 0 : 1, o = 1 - i;
        const g = `${i}${Math.sign(i === 0 ? cx : cy)}`;
        const h = Math.max(...pts.map((q) => q[o])) - Math.min(...pts.map((q) => q[o]));
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push({ j, c: Math.abs(i === 0 ? cx : cy), h });
      }
      for (const g of groups.values()) {
        g.sort((a, b) => a.c - b.c); // von innen nach außen
        let extra = 0;
        g.forEach((b, k) => {
          if (k > 0) {
            const prev = g[k - 1];
            const have = b.c - prev.c + (s.spread !== false ? SPREAD : 0);
            extra += Math.max(0, (prev.h + b.h) / 2 + GAP_FLAT - have);
          }
          flatSep.set(`${m}:${b.j}`, extra);
        });
      }
    }
    // 0.148: Rang jeder Seitenware auf ihrer Seite (0 = innen) – mehrere Bretter einer Seite gehen auseinander
    ranks = states.map((st) => {
      const r = st.pieces.map(() => 0);
      const cen = st.pieces.map((pc) => [pc.pts.reduce((t, q) => t + q[0], 0) / pc.pts.length, pc.pts.reduce((t, q) => t + q[1], 0) / pc.pts.length]);
      const groups = new Map<string, number[]>();
      st.pieces.forEach((pc, j) => {
        if (pc.kind !== 'side') return;
        const [cx, cy] = cen[j], i = Math.abs(cx) >= Math.abs(cy) ? 0 : 1;
        const g = `${i}${Math.sign(cen[j][i])}`;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(j);
      });
      for (const [g, list] of groups) {
        const i = Number(g[0]);
        list.sort((x, y) => Math.abs(cen[x][i]) - Math.abs(cen[y][i])).forEach((j, k) => { r[j] = k; });
      }
      return r;
    });
    clearPrisms();
    prisms = states.map((st) => st.round ? [] : st.pieces.map((pc) => {
      let pts = pc.pts;
      if (pc.kind !== 'main') {
        // Bretter etwas kleiner zeichnen, damit die Sägefugen sichtbar sind
        const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
        pts = pts.map((q) => [cx + (q[0] - cx) * 0.97, cy + (q[1] - cy) * 0.97]);
      }
      // 0.152 (Basti): Mantelflächen, die noch auf dem runden Stamm liegen, bleiben Rinde (dunkel)
      const r = (s.diaButt + s.diaTop) / 4;
      const bark = pc.pts.map((q, k) => {
        const n = pc.pts[(k + 1) % pc.pts.length];
        return st.bark && Math.hypot((q[0] + n[0]) / 2, (q[1] + n[1]) / 2) > r * 0.995;
      });
      return prismGeometry(pts, bark);
    }));
    drawTools();
  }

  function frameAt(s: number) {
    const a = pointAt(path!, s);
    // Rundlauf: Stammachse aus dem Fahrweg (quer geschoben bleibt der Stamm parallel, rückwärts behält er die Lage)
    const ax = axisAt(path!, s);
    const f = ax ? new THREE.Vector3(ax[0], ax[1], 0) : new THREE.Vector3(a.dir[0], a.dir[1], 0);
    if (f.lengthSq() < 1e-6) f.set(0, 1, 0);
    f.normalize();
    const up = new THREE.Vector3(0, 0, 1);
    const right = new THREE.Vector3().crossVectors(f, up).normalize();
    return { pos: new THREE.Vector3(a.pos[0], a.pos[1], a.pos[2]), f, up, right };
  }

  function drawTools() {
    for (const gr of [tools, cross]) for (const c of [...gr.children]) { c.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); gr.remove(c); }
    if (!path || !sim) return;
    const size = sim.diaButt * 1.5;
    const g = new THREE.PlaneGeometry(size, size);
    for (const c of curtains) { c.field.dispose(); c.beam.dispose(); }
    curtains = [];
    for (const m of marks) {
      const fr = frameAt(m.s);
      // Ebene senkrecht zur Förderrichtung: Plane-Normale (Z) → f
      const at = new THREE.Matrix4().makeBasis(fr.right, fr.up, fr.f).setPosition(fr.pos.clone().add(new THREE.Vector3(0, 0, lift + sim.diaButt / 2)));
      const n0 = tools.children.length;
      if (m.kind === 'messung') lightCurtain(at, size, m.s);
      else {
        const mesh = new THREE.Mesh(g.clone(), m.kind === 'abtransport' ? mDrop : mTool);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(at);
        tools.add(mesh);
      }
      // 0.166: jede Fläche weiß, zu welchem Werkzeug sie gehört (zum Ziehen)
      for (const c of tools.children.slice(n0)) { c.userData.mark = marks.indexOf(m); c.matrixWorldNeedsUpdate = true; }
    }
    // Rundlauf, 0.367 (Basti): Steuerkreuz je Förderer – grüner Pfeil = Stamm seitlich (am Querförderer: Abzug-Stelle),
    // blauer Pfeil = Höhe, auf der der Stamm dort liegt. Beide ziehbar.
    const r = sim.diaButt / 2;
    const arrow = (len: number, mat: THREE.Material, tag: Record<string, string>) => {
      const a = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, len, 10), mat);
      a.add(shaft);
      for (const sgn of [1, -1]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(80, 200, 14), mat);
        cone.position.y = sgn * (len / 2 + 100);
        if (sgn < 0) cone.rotation.z = Math.PI;
        a.add(cone);
      }
      // dicker, unsichtbarer Griff – leichter zu treffen
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(120, 120, len + 400, 8), mGrip);
      a.add(grip);
      a.traverse((o) => { Object.assign(o.userData, tag); o.renderOrder = 30; });
      return a;
    };
    for (const st of path.stations) {
      const x = st.xfer, l = st.lvl;
      if (x) {
        const pos = new THREE.Vector3(x.c[0] + x.dir[0] * x.shift, x.c[1] + x.dir[1] * x.shift, x.c[2] + lift + r);
        const a = arrow(1000, mXfer, { xfer: x.uid });
        a.position.copy(pos);
        a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x.dir[0], x.dir[1], 0).normalize());
        cross.add(a);
      }
      if (l) {
        const a = arrow(700, mLvl, { lvl: l.uid });
        a.position.set(l.c[0], l.c[1], l.c[2] + lift + r);
        a.rotation.x = Math.PI / 2;
        cross.add(a);
      }
    }
    g.dispose();
  }

  function levelAt(ray: THREE.Ray, uid: string, minus: number) {
    const l = path?.stations.find((st) => st.lvl?.uid === uid)?.lvl;
    if (!l) return null;
    const a = new THREE.Vector3(l.c[0], l.c[1], -20000), b = new THREE.Vector3(l.c[0], l.c[1], 30000), on = new THREE.Vector3();
    ray.distanceSqToSegment(a, b, undefined, on);
    return on.z - minus;
  }

  function pickPlane(ray: THREE.Ray) {
    const pick = [...(tools.visible ? tools.children : []), ...(cross.visible ? cross.children : [])];
    if (!pick.length) return null;
    group.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(ray.origin, ray.direction);
    const hit = rc.intersectObjects(pick, true)[0];
    if (hit?.object.userData.xfer) return { uid: hit.object.userData.xfer as string, stepId: '@xfer' };
    if (hit?.object.userData.lvl) return { uid: hit.object.userData.lvl as string, stepId: '@lvl' };
    const m = hit ? marks[hit.object.userData.mark as number] : undefined;
    return m?.uid && m.stepId ? { uid: m.uid, stepId: m.stepId } : null;
  }

  function xferAlong(ray: THREE.Ray, uid: string) {
    const x = path?.stations.find((st) => st.xfer?.uid === uid)?.xfer;
    if (!x || !sim) return null;
    const c = new THREE.Vector3(x.c[0], x.c[1], x.c[2] + lift + sim.diaButt / 2), d = new THREE.Vector3(x.dir[0], x.dir[1], 0).normalize();
    const on = new THREE.Vector3();
    ray.distanceSqToSegment(c.clone().addScaledVector(d, -30000), c.clone().addScaledVector(d, 30000), undefined, on);
    return on.sub(c).dot(d);
  }

  function sAlong(ray: THREE.Ray) {
    if (!path || !sim || path.pts.length < 2) return null;
    const up = new THREE.Vector3(0, 0, lift + sim.diaButt / 2);
    let best = Infinity, s = 0;
    const onSeg = new THREE.Vector3();
    for (let i = 0; i + 1 < path.pts.length; i++) {
      const a = new THREE.Vector3(...path.pts[i]).add(up), b = new THREE.Vector3(...path.pts[i + 1]).add(up);
      const d = ray.distanceSqToSegment(a, b, undefined, onSeg);
      if (d < best) { best = d; s = path.cum[i] + onSeg.distanceTo(a); }
    }
    return s;
  }

  /** 0.157: Messung als Lichtvorhang – zwei Pfosten, senkrechte rote Lichtstrahlen, leuchtet auf solange ein Stamm durchläuft */
  function lightCurtain(at: THREE.Matrix4, size: number, s: number) {
    const field = mMess.clone(), beam = mMess.clone();
    const c: Curtain = { s, field, beam };
    curtains.push(c);
    glow(c, false);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(at).multiply(new THREE.Matrix4().makeTranslation(x, 0, 0));
      tools.add(mesh);
    };
    add(new THREE.PlaneGeometry(size, size), field, 0);
    const n = 11, w = Math.max(3, size / 120);
    for (let i = 0; i < n; i++) add(new THREE.PlaneGeometry(w, size), beam, -size / 2 + (size * (i + 0.5)) / n);
    const post = Math.max(20, size / 25);
    for (const x of [-size / 2 - post / 2, size / 2 + post / 2]) add(new THREE.BoxGeometry(post, size * 1.05, post), mPost, x);
  }
  function glow(c: Curtain, on: boolean) {
    if (c.on === on) return;
    c.on = on;
    c.field.opacity = on ? 0.32 : 0.08;
    c.beam.opacity = on ? 0.95 : 0.45;
    c.beam.color.setHex(on ? 0xff2a2a : 0xef4444);
  }

  const transportOn = () => sim!.transport !== false;
  /** Versatz eines mitlaufenden Seitenbretts (quer, hoch) – leicht vom Stamm weg, mehrere einer Seite auseinander */
  function ride(pts: P2[], from: number | undefined, rank: number, at: number): [number, number] {
    if (from === undefined) return [0, 0];
    const past = Math.max(0, at - (marks[from]?.s ?? at));
    const [cx, cy] = centroid(pts);
    let out = Math.min(RIDE, past * 0.1);
    if (sim!.spread !== false) out += rank * SPREAD * Math.min(1, past / 1500);
    const d = Math.hypot(cx, cy) || 1;
    return [(cx / d) * out, (cy / d) * out];
  }

  /** Zustand (Anzahl passierter Werkzeuge) an der Stelle `s` des Wegs */
  const stateAt = (s: number) => { let k = 0; while (k < marks.length && marks[k].s < s) k++; return k; };

  function draw(list: LogPose[]) {
    for (const g of frameGeoms) g.dispose();
    frameGeoms.length = 0;
    logs.clear();
    if (!path || !sim) return;
    const L = sim.length, rB = sim.diaButt / 2, rT = sim.diaTop / 2;
    for (const c of curtains) glow(c, list.some((l) => l.head > c.s && l.head - L < c.s));
    for (const log of list) {
      const tail = log.head - L;
      // 0.151: Stamm ist schon ganz durch – nur noch seine abgeworfenen Bretter
      if (tail > path.length) { if (transportOn()) drawEjected(tail); continue; }
      // starrer Stamm: Richtung in der Mitte, Achse auf Förderhöhe + halber Durchmesser (Stockende liegt auf)
      const fr = frameAt(tail + L / 2);
      const axis0 = fr.pos.clone().add(new THREE.Vector3(0, 0, lift + rB)).addScaledVector(fr.f, -L / 2);
      // Abschnitte zwischen den Werkzeugebenen, die gerade im Stamm liegen
      const cuts = [tail, ...marks.map((m) => m.s).filter((s) => s > tail && s < log.head), log.head];
      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i], b = cuts[i + 1], len = b - a;
        if (len < 1) continue;
        const st = states[stateAt((a + b) / 2)] ?? states[0];
        const za = a - tail, zb = b - tail; // ab Ende des Stamms
        if (st.round) {
          // Kegelstumpf: Stockende hinten, Zopf vorne (Zopf voraus)
          const ra = rB + (rT - rB) * (za / L), rb = rB + (rT - rB) * (zb / L);
          const geo = new THREE.CylinderGeometry(rb, ra, len, 32, 1, false);
          frameGeoms.push(geo);
          const side = st.bark ? mBark : mWood;
          const mesh = new THREE.Mesh(geo, [side, i === cuts.length - 2 ? mRing : side, i === 0 ? mRing : side]);
          mesh.matrixAutoUpdate = false;
          mesh.matrix.makeBasis(fr.right, fr.f, fr.up).setPosition(axis0.clone().addScaledVector(fr.f, za + len / 2));
          logs.add(mesh);
        } else {
          const k = states.indexOf(st), mid = (a + b) / 2;
          const piece = (kk: number, j: number) => {
            const pc = states[kk].pieces[j], geo = prisms[kk]?.[j];
            if (!geo) return;
            if (pc.kind === 'side' && pc.from !== undefined && !transportOn() && mid > (marks[pc.from]?.end ?? Infinity)) return; // 0.151: ausgeblendet
            const mesh = new THREE.Mesh(geo, [mCut, pc.kind === 'side' ? mSide : mFlat, mBarkFlat]);
            const at = axis0.clone().addScaledVector(fr.f, za);
            if (pc.kind === 'side') {
              const [dx, dy] = ride(pc.pts, pc.from, ranks[kk]?.[j] ?? 0, mid);
              at.addScaledVector(fr.right, dx).addScaledVector(fr.up, dy);
            }
            mesh.matrixAutoUpdate = false;
            mesh.matrix.makeBasis(fr.right, fr.up, fr.f).scale(new THREE.Vector3(1, 1, len)).setPosition(at);
            logs.add(mesh);
          };
          st.pieces.forEach((_, j) => piece(k, j));
          // 0.151: schon „abgeworfene“ Bretter laufen weiter mit, bis das Stammende an der Abwurfstelle vorbei ist
          if (transportOn()) for (const [m, list] of ejects) if (marks[m].s < mid && tail < marks[m].s && !states[m].round) list.forEach((j) => piece(m, j));
        }
      }
      if (transportOn()) drawEjected(tail);
    }
  }

  /** 0.151: abgeworfene Bretter eines Stamms (Stammende ist an der Abwurfstelle vorbei) fahren ihre Bewegungen ab */
  function drawEjected(tail: number) {
    const v = sim!.feed * 1000 / 60, rB = sim!.diaButt / 2;
    for (const [m, list] of ejects) {
      const mk = marks[m];
      if (tail < mk.s || states[m].round) continue;
      const t = (tail - mk.s) / v;
      const own = boardMoves(m);
      if (t > Math.max(...list.map((j) => movesTime(own.get(j)))) + LINGER) continue;
      const fr = frameAt(mk.s);
      const B = new THREE.Matrix4().makeBasis(fr.right, fr.up, fr.f)
        .setPosition(fr.pos.clone().add(new THREE.Vector3(0, 0, lift + rB)));
      for (const j of list) {
        const geo = prisms[m]?.[j];
        if (!geo) continue;
        // 0.192: auch Hauptware kann abgezogen werden – behält ihre Farbe
        const mesh = new THREE.Mesh(geo, [mCut, states[m].pieces[j].kind === 'side' ? mSide : mFlat, mBarkFlat]);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(B).multiply(boardLocal(m, j, poseAfter(own.get(j), t)));
        logs.add(mesh);
      }
    }
  }

  /** Lage eines abgeworfenen Bretts (Stück j vor Werkzeug m) bezogen auf die Maschine */
  function boardLocal(m: number, j: number, pose: MovePose): THREE.Matrix4 {
    const L = sim!.length, pc = states[m].pieces[j];
    const [cx, cy] = centroid(pc.pts);
    const [dx, dy] = ride(pc.pts, pc.from, ranks[m]?.[j] ?? 0, marks[m].s + L / 2);
    const side = Math.sign(cx) || 1;
    // 0.189 (Basti): Kippen auf der Unterlage – die Unterkante bleibt liegen (sonst landen verschieden hohe Bretter
    // nach dem Kippen auf verschiedenen Höhen, obwohl sie vorher auf einer Höhe lagen)
    const phi = (-side * pose.tilt * Math.PI) / 180, sn = Math.sin(phi), cs = Math.cos(phi);
    let lo0 = Infinity, lo1 = Infinity;
    for (const [x, y] of pc.pts) { lo0 = Math.min(lo0, y - cy); lo1 = Math.min(lo1, (x - cx) * sn + (y - cy) * cs); }
    const keep = pose.tilt && Number.isFinite(lo0) ? lo0 - lo1 : 0;
    return new THREE.Matrix4()
      .makeTranslation(dx + side * (pose.out + (flatSep.get(`${m}:${j}`) ?? 0) * Math.abs(Math.sin((pose.tilt * Math.PI) / 180))) + pose.right + cx,
        dy + pose.up + cy + keep, pose.ahead + L / 2)
      .multiply(new THREE.Matrix4().makeRotationY((pose.turn * Math.PI) / 180))
      .multiply(new THREE.Matrix4().makeRotationZ((-side * pose.tilt * Math.PI) / 180))
      .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -L / 2))
      .multiply(new THREE.Matrix4().makeScale(1, 1, L));
  }

  /**
   * 0.160 (Basti): „Quer alle nach links/rechts“ – alle Bretter fahren bis auf dieselbe Achse (Mitte des äußersten
   * Bretts auf der Abzugseite + eingestellter Weg), damit sie danach z. B. längs auf einem Band in einer Reihe liegen.
   * Jedes fährt mit der eingestellten Geschwindigkeit, innere Bretter brauchen also länger – dadurch vereinzeln sie sich.
   * Ergebnis je Brett: eigene Bewegungsliste (quer-Wege angepasst, alles danach entsprechend später).
   */
  function boardMoves(m: number): Map<number, Move[]> {
    const hit = queues.get(m);
    if (hit) return hit;
    const ms = marks[m].moves ?? [], list = ejects.get(m) ?? [];
    const own = new Map(list.map((j) => [j, ms.map((x) => ({ ...x }))]));
    ms.forEach((mv, i) => {
      if (mv.kind !== 'quer' || (mv.dir !== 'links' && mv.dir !== 'rechts') || list.length < 2) return;
      const items = list.map((j) => {
        const M = boardLocal(m, j, poseAfter(own.get(j)!.slice(0, i), Infinity));
        const xs = states[m].pieces[j].pts.flatMap((q) => [0, 1].map((z) => new THREE.Vector3(q[0], q[1], z).applyMatrix4(M).x));
        const lo = Math.min(...xs), hi = Math.max(...xs);
        return { j, lo, hi, c: (lo + hi) / 2 };
      });
      const links = mv.dir === 'links';
      const lead = links ? items.reduce((a, b) => (b.lo < a.lo ? b : a)) : items.reduce((a, b) => (b.hi > a.hi ? b : a));
      const target = lead.c + (links ? -mv.d : mv.d);
      for (const it of items) own.get(it.j)![i].d = Math.max(0, links ? it.c - target : target - it.c);
    });
    // 0.185 (Basti): Fallen je Teil oder auf eine Höhe – Teile nach Höhe (Unterkante) geordnet, Teil 1 = unten
    ms.forEach((mv, i) => {
      if (mv.kind !== 'fallen' || !mv.fall || !list.length) return;
      const items = list.map((j) => {
        const M = boardLocal(m, j, poseAfter(own.get(j)!.slice(0, i), Infinity));
        const ys = states[m].pieces[j].pts.flatMap((q) => [0, 1].map((z) => new THREE.Vector3(q[0], q[1], z).applyMatrix4(M).y));
        return { j, lo: Math.min(...ys) };
      });
      const levels: number[] = [];
      for (const y of items.map((x) => x.lo).sort((a, b) => a - b)) if (!levels.length || y - levels[levels.length - 1] > 1) levels.push(y);
      // 0.187 (Basti): „auf eine Höhe“ = Landehöhe in mm über Boden (Unterkante), gleich für alle Teile und Maschinen
      const floor = mv.d - lift - sim!.diaButt / 2;
      for (const it of items) {
        const k = levels.findIndex((y) => Math.abs(y - it.lo) <= 1 || y > it.lo);
        const d = mv.fall === 'ebene' ? Math.max(0, it.lo - floor) : mv.ds?.[Math.max(0, k)] ?? mv.ds?.[mv.ds.length - 1] ?? mv.d;
        own.get(it.j)![i] = { kind: 'fallen', d, ...(mv.v !== undefined ? { v: mv.v } : {}) };
      }
    });
    queues.set(m, own);
    return own;
  }

  function extraLength() {
    if (!sim || !transportOn()) return 0;
    let t = 0;
    for (const [m, list] of ejects) for (const j of list) t = Math.max(t, movesTime(boardMoves(m).get(j)) + LINGER);
    return t * sim.feed * 1000 / 60;
  }

  function centerOf(list: LogPose[], n: number) {
    const log = list.find((l) => l.n === n);
    if (!log || !path || !sim) return null;
    return frameAt(log.head - sim.length / 2).pos.add(new THREE.Vector3(0, 0, lift + sim.diaButt / 2));
  }

  return {
    group, setLine, draw, centerOf, extraLength, pickPlane, sAlong, xferAlong, levelAt,
    dispose() {
      for (const g of frameGeoms) g.dispose();
      clearPrisms();
      for (const c of [...tools.children, ...cross.children]) c.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      for (const c of curtains) { c.field.dispose(); c.beam.dispose(); }
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
      group.removeFromParent();
    },
  };
}
