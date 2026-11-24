/**
 * 0.277 (Basti): Willkommen – auf der Passwortseite wird oben (zwei Drittel der Seite) ein Stamm in Perspektive
 * bearbeitet, in Dauerschleife:
 *   Rundholz → Spanen (Hackschnitzel) → Drehen 90° → Spanen + 2 Seitenbretter → Drehen 90°
 *   → Spanen + 2 Seitenbretter → Hauptware auftrennen → fertige Bretter laufen ab.
 * Vereinfacht wie in der Animation: der Querschnitt wechselt an der Werkzeugebene, die hier am Stamm entlangfährt.
 *
 * Sparsam: three.js wird erst nach dem Passwortfeld nachgeladen, höchstens 30 Bilder/s, Pixeldichte begrenzt,
 * Stillbild bei „Bewegung reduzieren“, steht im Hintergrund-Tab. Ohne WebGL bleibt nur der Verlauf.
 */
import type * as T from 'three';

/** Querschnitt (Y waagrecht, Z oben) als konvexes Vieleck; bark[i] = Kante i → i+1 ist Rinde */
interface Piece { pts: [number, number][]; bark: boolean[] }

type Op = { chip?: number; saw?: number[]; side?: number };
interface Phase { k: 'in' | 'sweep' | 'turn' | 'spread' | 'hold' | 'out'; d: number; cap: string; op?: Op }

const LEN = 10;                     // Stammlänge
const PHASES: Phase[] = [
  { k: 'in', d: 2.4, cap: 'Rundholz' },
  { k: 'sweep', d: 3.4, cap: 'Spanen', op: { chip: 0.8 } },
  { k: 'turn', d: 1.5, cap: 'Drehen 90°' },
  { k: 'sweep', d: 3.6, cap: 'Spanen + 2 Seitenbretter', op: { chip: 0.8, saw: [-0.52, 0.52], side: 0.52 } },
  { k: 'turn', d: 1.5, cap: 'Drehen 90°' },
  { k: 'sweep', d: 3.6, cap: 'Spanen + 2 Seitenbretter', op: { chip: 0.7, saw: [-0.44, 0.44], side: 0.44 } },
  { k: 'sweep', d: 3.4, cap: 'Hauptware auftrennen', op: { saw: [-0.147, 0.147] } },
  { k: 'spread', d: 1.2, cap: 'Hauptware' },
  { k: 'hold', d: 1.6, cap: 'Hauptware' },
  { k: 'out', d: 2.4, cap: '' },
];

// ---------- Querschnitte rechnen (rein geometrisch) ----------
function circle(r: number, n = 72): Piece {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, w = 1 + 0.02 * Math.sin(a * 3 + 0.6) + 0.012 * Math.sin(a * 7 + 1.3);
    pts.push([Math.cos(a) * r * w, Math.sin(a) * r * w]);
  }
  return { pts, bark: pts.map(() => true) };
}
/** Vieleck an der Geraden y = c abschneiden; keep = +1 behält y ≥ c, −1 behält y ≤ c. Neue Kante = Holz. */
function clipY(p: Piece, c: number, keep: 1 | -1): Piece | null {
  const inside = (q: [number, number]) => (q[0] - c) * keep >= -1e-9;
  const out: [number, number][] = [], bark: boolean[] = [];
  const n = p.pts.length;
  for (let i = 0; i < n; i++) {
    const a = p.pts[i], b = p.pts[(i + 1) % n], ia = inside(a), ib = inside(b);
    if (ia) { out.push(a); bark.push(ib ? p.bark[i] : p.bark[i]); }
    if (ia !== ib) {
      const t = (c - a[0]) / (b[0] - a[0]);
      out.push([c, a[1] + t * (b[1] - a[1])]);
      // ab dem Schnittpunkt: hinein → Rest der alten Kante, hinaus → Schnittkante (Holz)
      bark.push(ib ? p.bark[i] : false);
    }
  }
  return out.length >= 3 ? { pts: out, bark } : null;
}
function applyOp(pieces: Piece[], op: Op): Piece[] {
  let res = pieces;
  if (op.chip != null) {
    const a = op.chip;
    res = res.map((p) => clipY(p, -a, 1)).filter(Boolean).map((p) => clipY(p!, a, -1)).filter(Boolean) as Piece[];
  }
  for (const c of op.saw ?? []) {
    const next: Piece[] = [];
    for (const p of res) {
      const lo = clipY(p, c, -1), hi = clipY(p, c, 1);
      if (lo) next.push(lo);
      if (hi) next.push(hi);
    }
    res = next;
  }
  return res;
}
const turn = (p: Piece): Piece => ({ pts: p.pts.map(([y, z]) => [-z, y] as [number, number]), bark: p.bark });
const centerY = (p: Piece) => p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length;
const centerZ = (p: Piece) => p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length;

/** Startet den Hintergrund in `host`. Räumt sich selbst auf, sobald `host` aus der Seite verschwindet. */
export async function startLoginBackdrop(host: HTMLElement, caption?: HTMLElement): Promise<void> {
  let THREE: typeof T;
  try { THREE = await import('three'); } catch { return; }
  if (!host.isConnected) return;

  const canvas = document.createElement('canvas');
  let renderer: T.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch { return; }
  renderer.localClippingEnabled = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);
  camera.up.set(0, 0, 1);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x6b5a48, 1.6);
  const sun = new THREE.DirectionalLight(0xffffff, 2.3);
  sun.position.set(4, -8, 12);
  const rim = new THREE.DirectionalLight(0xbcd2ff, 0.9);
  rim.position.set(-8, 10, 4);
  scene.add(hemi, sun, rim);

  // ---------- Texturen ----------
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const tex = (w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(c.getContext('2d')!);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  // Mantel-UV: u = Umfang, v = Länge → Fasern längs = entlang v (senkrecht im Bild der Textur)
  const bark = tex(256, 256, (g) => {
    g.fillStyle = '#6a4e33'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 120; i++) {
      const x = rnd() * 256;
      g.strokeStyle = `rgba(${25 + rnd() * 30},${18 + rnd() * 14},8,${0.35 + rnd() * 0.45})`;
      g.lineWidth = 1 + rnd() * 4;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 8 * (rnd() - 0.5), 90, x + 8 * (rnd() - 0.5), 170, x, 256); g.stroke();
    }
    for (let i = 0; i < 50; i++) {
      g.fillStyle = `rgba(150,120,90,${0.15 + rnd() * 0.2})`;
      g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 6 + rnd() * 20);
    }
  });
  const wood = tex(256, 256, (g) => {
    g.fillStyle = '#e4c590'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const x = rnd() * 256;
      g.strokeStyle = `rgba(165,112,52,${0.06 + rnd() * 0.16})`;
      g.lineWidth = 1 + rnd() * 2.5;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (rnd() - 0.5) * 12, 256); g.stroke();
    }
  });
  // Hirnholz mit Jahrringen; Querschnitt-Koordinaten −1…1 → UV 0…1
  const rings = tex(512, 512, (g) => {
    g.fillStyle = '#ebcf9c'; g.fillRect(0, 0, 512, 512);
    for (let r = 6; r < 370; r += 9 + rnd() * 7) {
      g.strokeStyle = `rgba(170,115,55,${0.22 + rnd() * 0.25})`;
      g.lineWidth = 1.5 + rnd() * 2.5;
      g.beginPath(); g.arc(256, 256, r, 0, Math.PI * 2); g.stroke();
    }
  });

  // ---------- Prisma aus Querschnitt ----------
  function prism(p: Piece): T.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    const idx: number[][] = [[], [], []]; // 0 Stirn, 1 Holz, 2 Rinde
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number) => {
      pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, w); return pos.length / 3 - 1;
    };
    const n = p.pts.length, x0 = -LEN / 2, x1 = LEN / 2;
    // Stirnflächen (konvex → Fächer)
    for (const [x, s] of [[x0, -1], [x1, 1]] as const) {
      const base = p.pts.map(([y, z]) => v(x, y, z, s, 0, 0, y * 0.5 + 0.5, z * 0.5 + 0.5));
      for (let i = 1; i < n - 1; i++) {
        if (s > 0) idx[0].push(base[0], base[i], base[i + 1]); else idx[0].push(base[0], base[i + 1], base[i]);
      }
    }
    // Mantel je Kante; Rinde mit runden Normalen
    let u = 0;
    const ccw = p.pts.reduce((s, q, i) => { const r = p.pts[(i + 1) % n]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const a = p.pts[i], b = p.pts[(i + 1) % n];
      const ey = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ey, ez) || 1;
      let na: [number, number] = [ (ez / el) * ccw, (-ey / el) * ccw ];
      let nb = na;
      if (p.bark[i]) {
        const la = Math.hypot(a[0], a[1]) || 1, lb = Math.hypot(b[0], b[1]) || 1;
        na = [a[0] / la, a[1] / la]; nb = [b[0] / lb, b[1] / lb];
      }
      const s = 0.35, u1 = u + el;
      const g = p.bark[i] ? 2 : 1;
      const q0 = v(x0, a[0], a[1], 0, na[0], na[1], u * s, x0 * 0.12);
      const q1 = v(x0, b[0], b[1], 0, nb[0], nb[1], u1 * s, x0 * 0.12);
      const q2 = v(x1, b[0], b[1], 0, nb[0], nb[1], u1 * s, x1 * 0.12);
      const q3 = v(x1, a[0], a[1], 0, na[0], na[1], u * s, x1 * 0.12);
      if (ccw > 0) idx[g].push(q0, q1, q2, q0, q2, q3); else idx[g].push(q0, q2, q1, q0, q3, q2);
      u = u1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const all = [...idx[0], ...idx[1], ...idx[2]];
    geo.setIndex(all);
    geo.addGroup(0, idx[0].length, 0);
    geo.addGroup(idx[0].length, idx[1].length, 1);
    geo.addGroup(idx[0].length + idx[1].length, idx[2].length, 2);
    return geo;
  }

  // ---------- Werkstoffe: ohne Schnitt / vor dem Werkzeug / hinter dem Werkzeug ----------
  const before = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0); // sichtbar x < Werkzeug
  const after = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);   // sichtbar x > Werkzeug
  const endGrain = new THREE.Color('#dcb67c');
  const matSet = (clip: T.Plane[]) => ({
    front: [
      new THREE.MeshStandardMaterial({ map: rings, roughness: 0.85, clippingPlanes: clip }),
      new THREE.MeshStandardMaterial({ map: wood, roughness: 0.9, clippingPlanes: clip }),
      new THREE.MeshStandardMaterial({ map: bark, roughness: 1, clippingPlanes: clip }),
    ],
    // Innenseite = Schnittfläche am Werkzeug (wirkt wie volles Holz)
    back: new THREE.MeshBasicMaterial({ color: endGrain, side: THREE.BackSide, clippingPlanes: clip }),
  });
  const sets = { none: matSet([]), before: matSet([before]), after: matSet([after]) };

  const log = new THREE.Group();     // dreht beim „Drehen“, fährt ein und aus
  scene.add(log);
  const meshFor = (p: Piece, set: keyof typeof sets, parent: T.Object3D) => {
    const g = prism(p);
    const m = new THREE.Mesh(g, sets[set].front);
    parent.add(m);
    if (set !== 'none') parent.add(new THREE.Mesh(g, sets[set].back));
    return m;
  };
  const clearLog = () => {
    for (const c of [...log.children]) { (c as T.Mesh).geometry?.dispose(); log.remove(c); }
  };

  // Abfallende Seitenbretter
  interface Fly { obj: T.Group; age: number; dir: number }
  const flying: Fly[] = [];
  const dropBoards = (boards: Piece[]) => {
    for (const p of boards) {
      const pivot = new THREE.Group();
      const cy = centerY(p), cz = centerZ(p);
      pivot.position.set(0, cy, cz);
      const inner = new THREE.Group();
      inner.position.set(0, -cy, -cz);
      meshFor(p, 'none', inner);
      pivot.add(inner);
      scene.add(pivot);
      flying.push({ obj: pivot, age: 0, dir: Math.sign(cy) || 1 });
    }
  };
  const disposeObj = (o: T.Object3D) => o.traverse((c) => (c as T.Mesh).geometry?.dispose());

  // ---------- Werkzeuge ----------
  const accentMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.6, depthWrite: false });
  const toolMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  const tool = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.016, 8, 96), accentMat);
  ring.rotation.y = Math.PI / 2;
  tool.add(ring);
  const bladeGeo = new THREE.CircleGeometry(1.05, 48);
  const chipperGeo = new THREE.CylinderGeometry(0.32, 0.32, 1.5, 32, 1, true);
  const toolParts = new THREE.Group();
  tool.add(toolParts);
  scene.add(tool);
  const setTool = (op?: Op) => {
    toolParts.clear();
    if (!op) { tool.visible = false; return; }
    tool.visible = true;
    if (op.chip != null) for (const s of [1, -1]) {
      const c = new THREE.Mesh(chipperGeo, toolMat);
      c.rotation.x = Math.PI / 2; // Achse senkrecht
      c.position.set(0, s * (op.chip + 0.34), 0);
      toolParts.add(c);
    }
    for (const y of op.saw ?? []) {
      const b = new THREE.Mesh(bladeGeo, toolMat);
      b.rotation.x = Math.PI / 2; // Blatt in der X/Z-Ebene
      b.position.set(0, y, -0.15);
      toolParts.add(b);
    }
  };

  // ---------- Späne / Hackschnitzel ----------
  const mkPoints = (n: number, size: number, color: number) => {
    const pos = new Float32Array(n * 3).fill(-99), vel = new Float32Array(n * 3), age = new Float32Array(n).fill(99);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size, transparent: true, opacity: 0.9, depthWrite: false }));
    pts.frustumCulled = false;
    scene.add(pts);
    let next = 0;
    return {
      pts,
      spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
        const i = next; next = (next + 1) % n;
        pos.set([x, y, z], i * 3); vel.set([vx, vy, vz], i * 3); age[i] = 0;
      },
      step(dt: number) {
        for (let i = 0; i < n; i++) {
          if (age[i] > 1.6) { pos[i * 3 + 2] = -99; continue; }
          age[i] += dt;
          vel[i * 3 + 2] -= 4 * dt;
          pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        }
        geo.attributes.position.needsUpdate = true;
      },
    };
  };
  const chips = mkPoints(400, 0.11, 0xc99b5c);  // Hackschnitzel
  const dust = mkPoints(300, 0.05, 0xe2c79a);   // Sägespäne

  // ---------- Ablauf ----------
  let pieces: Piece[] = [circle(1)];
  let afterPieces: Piece[] = [];
  let phase = 0, tIn = 0;
  const ease = (t: number) => t * t * (3 - 2 * t);
  const sweepX = (t: number) => LEN / 2 + 0.3 - t * (LEN + 0.6); // Werkzeug fährt vom Kopf zum Ende

  const enter = (i: number) => {
    phase = i; tIn = 0;
    const ph = PHASES[i];
    if (caption) caption.textContent = ph.cap;
    if (i === 0) { pieces = [circle(1)]; }
    clearLog();
    log.rotation.x = 0;
    log.position.set(0, 0, 0);
    if (ph.k === 'sweep') {
      afterPieces = applyOp(pieces, ph.op!);
      pieces.forEach((p) => meshFor(p, 'before', log));
      afterPieces.forEach((p) => meshFor(p, 'after', log));
      setTool(ph.op);
    } else {
      pieces.forEach((p) => meshFor(p, 'none', log));
      setTool();
    }
  };
  const finish = () => {
    const ph = PHASES[phase];
    if (ph.k === 'sweep') {
      const side = ph.op!.side;
      if (side != null) {
        dropBoards(afterPieces.filter((p) => Math.abs(centerY(p)) > side));
        pieces = afterPieces.filter((p) => Math.abs(centerY(p)) <= side);
      } else pieces = afterPieces;
    }
    if (ph.k === 'turn') pieces = pieces.map(turn);
    if (ph.k === 'spread') {
      // auseinandergezogen „backen“
      pieces = pieces.map((p) => { const dy = Math.sign(centerY(p)) * 0.12; return { pts: p.pts.map(([y, z]) => [y + dy, z] as [number, number]), bark: p.bark }; });
    }
    enter((phase + 1) % PHASES.length);
  };

  const update = (dt: number) => {
    const ph = PHASES[phase];
    tIn += dt;
    const t = Math.min(tIn / ph.d, 1);
    if (ph.k === 'in') log.position.x = -(1 - ease(t)) * 22;
    if (ph.k === 'out') log.position.x = ease(t) * 24;
    if (ph.k === 'turn') log.rotation.x = ease(t) * Math.PI / 2;
    if (ph.k === 'spread') log.children.forEach((c, i) => {
      const p = pieces[i]; if (p) c.position.y = Math.sign(centerY(p)) * 0.12 * ease(t);
    });
    if (ph.k === 'sweep') {
      const x = sweepX(t);
      before.constant = x; after.constant = -x;
      tool.position.x = x;
      if (x < LEN / 2 && x > -LEN / 2) {
        const op = ph.op!;
        if (op.chip != null && rnd() < dt * 120) for (const s of [1, -1]) {
          const y = s * (op.chip + rnd() * 0.15);
          chips.spawn(x, y, (rnd() - 0.4) * 1.0, 0.6 + rnd() * 0.8, s * (1.2 + rnd() * 1.6), 1.2 + rnd() * 1.8);
        }
        for (const y of op.saw ?? []) if (rnd() < dt * 50) {
          dust.spawn(x, y, -0.6 - rnd() * 0.3, 0.8 + rnd(), (rnd() - 0.5) * 0.8, -0.5 - rnd());
        }
      }
    }
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i];
      f.age += dt;
      const a = f.age;
      f.obj.position.y = centerYOf(f) + f.dir * (0.25 * Math.min(a / 0.4, 1) + 0.1 * a);
      if (a > 0.35) {
        const fall = a - 0.35;
        f.obj.position.z = centerZOf(f) - 2.2 * fall * fall;
        f.obj.rotation.x = f.dir * Math.min(fall * 1.6, Math.PI / 2);
      }
      if (a > 2.6) { scene.remove(f.obj); disposeObj(f.obj); flying.splice(i, 1); }
    }
    chips.step(dt); dust.step(dt);
    if (t >= 1) finish();
  };
  const startPos = new WeakMap<T.Object3D, [number, number]>();
  const centerYOf = (f: Fly) => { if (!startPos.has(f.obj)) startPos.set(f.obj, [f.obj.position.y, f.obj.position.z]); return startPos.get(f.obj)![0]; };
  const centerZOf = (f: Fly) => { centerYOf(f); return startPos.get(f.obj)![1]; };

  /** Stillbild: mitten im zweiten Spanen (Rundholz und gespanter Stamm mit Seitenbrettern in einem Bild) */
  const showStill = () => {
    pieces = [circle(1)];
    enter(0);
    for (const i of [1, 2]) { enter(i); tIn = PHASES[i].d; finish(); }
    // jetzt in Phase 3: hinten Rundholz mit Rinde, vorn gespant mit Seitenbrettern
    tIn = PHASES[3].d * 0.55;
    flying.splice(0).forEach((f) => { scene.remove(f.obj); disposeObj(f.obj); });
    update(0);
    if (caption) caption.textContent = '';
    tool.visible = true;
    renderer.render(scene, camera);
  };

  // ---------- Farben je Hell/Dunkel ----------
  const applyColors = () => {
    const css = getComputedStyle(document.documentElement);
    const bg = new THREE.Color(css.getPropertyValue('--bg').trim() || '#f4f4f5');
    const accent = new THREE.Color(css.getPropertyValue('--accent').trim() || '#2563eb');
    const dark = document.documentElement.dataset.theme === 'dark';
    scene.fog = new THREE.Fog(bg, 16, 34);
    accentMat.color.copy(accent); toolMat.color.copy(accent);
    toolMat.opacity = dark ? 0.24 : 0.16;
    hemi.intensity = dark ? 1.15 : 1.6;
    sun.intensity = dark ? 1.8 : 2.3;
  };
  applyColors();
  const themeObs = new MutationObserver(() => { applyColors(); if (still) renderer.render(scene, camera); });
  themeObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------- Kamera + Größe ----------
  const resize = () => {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const portrait = w / h < 1.1;
    // Schräg von vorn-rechts oben auf den Kopf (Querschnitt sichtbar); Hochformat: mehr von vorn, damit der Stamm hineinpasst
    if (portrait) {
      camera.fov = 36;
      camera.position.set(19, -10, 10);
      camera.lookAt(-0.4, 0, -0.6);
    } else {
      camera.fov = 26;
      camera.position.set(14, -13.5, 8.5);
      camera.lookAt(0.2, 0, -0.5);
    }
    camera.updateProjectionMatrix();
    if (still) renderer.render(scene, camera);
  };
  const ro = new ResizeObserver(resize);

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let still = reduce.matches;
  let raf = 0, last = 0;
  const loop = (t: number) => {
    raf = requestAnimationFrame(loop);
    if (!host.isConnected) { dispose(); return; }
    if (last && t - last < 1000 / 30 - 2) return; // höchstens ~30 Bilder/s
    const dt = last ? Math.min((t - last) / 1000, 0.1) : 0;
    last = t;
    update(dt);
    renderer.render(scene, camera);
  };
  const onMotion = () => {
    still = reduce.matches;
    cancelAnimationFrame(raf); last = 0;
    if (still) showStill(); else { enter(0); raf = requestAnimationFrame(loop); }
  };
  reduce.addEventListener('change', onMotion);

  // Seite gewechselt (angemeldet) → aufräumen, auch im Stillbild
  const gone = new MutationObserver(() => { if (!host.isConnected) dispose(); });
  gone.observe(document.body, { childList: true, subtree: true });

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(raf);
    ro.disconnect(); themeObs.disconnect(); gone.disconnect();
    reduce.removeEventListener('change', onMotion);
    scene.traverse((o) => {
      const m = o as T.Mesh;
      m.geometry?.dispose();
      const mm = m.material as T.Material | T.Material[] | undefined;
      (Array.isArray(mm) ? mm : mm ? [mm] : []).forEach((x) => x.dispose());
    });
    [bark, wood, rings].forEach((t) => t.dispose());
    renderer.dispose();
    canvas.remove();
  }

  ro.observe(host);
  resize();
  onMotion();
  requestAnimationFrame(() => canvas.classList.add('on'));
}

/** nur für Tests */
export const _test = { circle, clipY, applyOp, turn };
