/**
 * 0.483 (Basti): VR-Begehung der Anlage – Stufe 1.
 *
 * Knopf „In VR ansehen“ öffnet die Anlage per WebXR in der Brille (Meta Quest 3/3S im Quest-Browser).
 * - frei herumlaufen (6DoF, echte Kopf-/Körperbewegung)
 * - Teleport: mit der Hand auf den Boden zeigen, Daumen+Zeigefinger zusammen (Pinch) halten → Ziel-Ring,
 *   loslassen = hinspringen. Mit Controller: Abzug halten/loslassen.
 * - 45°-Drehung: offene Hand schnell nach rechts/links wischen. Mit Controller: Stick kurz nach rechts/links.
 *
 * Aufbau: eigene, leichte VR-Szene (vr-bake.ts: Sammelnetze je Farbe) – die Szene am PC bleibt unverändert.
 * Die Anlage ist in mm mit Z oben, WebXR rechnet in m mit Y oben: der „Rig“ (Standort des Betrachters) ist darum
 * um 1000 vergrößert und um X gekippt. Teleport/Drehen verschieben nur den Rig.
 */
import * as THREE from 'three';
import { XRHandModelFactory } from 'three/examples/jsm/webxr/XRHandModelFactory.js';
import { bakeForVr } from './vr-bake';
import { StickTurn, SwipeDetector } from './vr-gestures';
import { findTarget, prepareTargets, type VrTarget } from './vr-target';

export interface VrStart {
  /** Standpunkt auf dem Boden (mm, Anlagen-Koordinaten) */
  at: THREE.Vector3;
  /** Blickrichtung waagrecht (Anlagen-Koordinaten, X/Y) */
  dir: THREE.Vector2;
}

export interface VrWalkOptions {
  renderer: THREE.WebGLRenderer;
  /** was in VR zu sehen ist (wird eingebacken) */
  roots: (THREE.Object3D | null | undefined)[];
  start: VrStart;
  /** 0.484: Maschinen zum Anzeigen (Hüllquader in Weltkoordinaten) – darauf zeigen + Pinch = Infotafel */
  machines?: { uid: string; box: THREE.Box3 }[];
  /** 0.484: Inhalt der Infotafel einer Maschine */
  info?(uid: string): VrInfo | null;
  onEnd(): void;
  onStatus?(text: string, kind?: 'ok' | 'err'): void;
}

export interface VrWalk { end(): void }

/** 0.484 Infotafel in VR (wie ⓘ am Bildschirm) */
export interface VrInfo {
  title: string;
  sub?: string;
  lines: string[];
  /** Bild (z. B. Datenblatt als Bild) – URL wird erst bei Bedarf geholt */
  image?(): Promise<string | null>;
}

/** Kann dieses Gerät/dieser Browser VR? (nur in der Brille bzw. mit PC-VR + Chrome/Edge) */
export async function vrSupported(): Promise<boolean> {
  const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
  if (!xr || !window.isSecureContext) return false;
  try { return await xr.isSessionSupported('immersive-vr'); } catch { return false; }
}

const MAX_JUMP = 40_000; // mm – weiter springt man nicht auf einmal
const RIG_SCALE = 1000; // m (Brille) → mm (Anlage)
const Z_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const Z = new THREE.Vector3(0, 0, 1);

/**
 * VR starten. MUSS direkt aus dem Klick heraus aufgerufen werden (der Browser verlangt eine Nutzeraktion
 * für requestSession) – darum ist die Anfrage das Erste, was hier passiert.
 */
export async function startVrWalk(o: VrWalkOptions): Promise<VrWalk> {
  const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
  if (!xr) throw new Error('kein WebXR');
  const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });

  const { renderer } = o;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdde4ec);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, -2, 3);
  scene.add(sun);

  // Boden: helle Fläche mit 1-m-Raster (Maßstab fürs Auge)
  const floor = makeFloor(renderer);
  scene.add(floor);

  // Anlage einbacken (Quest = Handy-Leistung)
  let baked: Awaited<ReturnType<typeof bakeForVr>>;
  try {
    baked = await bakeForVr(o.roots, { maxTris: 1_000_000 });
  } catch (e) {
    await session.end().catch(() => undefined);
    throw e;
  }
  scene.add(baked.group);
  // 0.484: begehbare Flächen (Sägeboden, Stege, Treppen …) für das Teleport-Ziel
  const bakedMeshes = baked.group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
  prepareTargets(bakedMeshes);
  floor.updateMatrixWorld(true);
  const walkable: THREE.Object3D[] = [...bakedMeshes, floor];
  const machines = o.machines ?? [];
  if (baked.trisIn > baked.tris) o.onStatus?.(`VR: Anlage vereinfacht (${fmtK(baked.trisIn)} → ${fmtK(baked.tris)} Dreiecke)`);

  // Betrachter-Standort („Rig“): Brille, Hände, Controller hängen daran
  const rig = new THREE.Group();
  rig.scale.setScalar(RIG_SCALE);
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 3000);
  rig.add(cam);
  scene.add(rig);
  setYaw(rig, Math.atan2(-o.start.dir.x, o.start.dir.y));
  rig.position.set(o.start.at.x, o.start.at.y, o.start.at.z);

  // Ziel-Ring für den Teleport
  const marker = new THREE.Mesh(new THREE.RingGeometry(180, 260, 40), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }));
  marker.renderOrder = 10;
  marker.visible = false;
  scene.add(marker);
  // 0.484: Maschine, auf die man zeigt – Rahmen
  const pickBox = new THREE.Box3();
  const pickHelper = new THREE.Box3Helper(pickBox, 0x22d3ee);
  pickHelper.visible = false;
  scene.add(pickHelper);
  // 0.484: Infotafel
  let panel: THREE.Mesh | null = null;
  const closePanel = () => {
    if (!panel) return;
    scene.remove(panel);
    panel.geometry.dispose();
    const mt = panel.material as THREE.MeshBasicMaterial;
    mt.map?.dispose();
    mt.dispose();
    panel = null;
  };
  function showInfo(uid: string) {
    const info = o.info?.(uid);
    closePanel();
    if (!info) return;
    const p = makeInfoPanel(info);
    // 1,1 m vor dem Kopf, leicht unter Augenhöhe, zum Betrachter gedreht
    const h = headPos();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    f.z = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 1, 0);
    f.normalize();
    p.position.copy(h).addScaledVector(f, 1100);
    p.position.z = h.z - 150;
    p.quaternion.setFromAxisAngle(Z, Math.atan2(-f.x, f.y)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    scene.add(p);
    panel = p;
  }

  // kurzes Abdunkeln beim Springen/Drehen (angenehmer für den Magen)
  const fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false }));
  fade.renderOrder = 20;
  fade.visible = false;
  cam.add(fade);
  let fadeT = 0;
  const flash = () => { fadeT = 0.22; };

  // Hinweis-Tafel vor dem Startpunkt
  const hint = makeHint();
  scene.add(hint);
  placeHint(hint, rig);
  let hintUntil = performance.now() + 25_000;

  // Hände + Controller (beide Wege gleichzeitig – je nachdem, was die Brille gerade erkennt)
  const handFactory = new XRHandModelFactory();
  interface Input {
    ctrl: THREE.XRTargetRaySpace;
    grip: THREE.XRGripSpace;
    hand: THREE.XRHandSpace;
    source: XRInputSource | null;
    aiming: boolean;
    target: VrTarget | null;
    /** 0.484: zeigt auf diese Maschine (Pinch loslassen = Infotafel) */
    machine: string | null;
    ray: THREE.Line;
    swipe: SwipeDetector;
    stick: StickTurn;
    off: (() => void)[];
  }
  const inputs: Input[] = [];
  for (let i = 0; i < 2; i++) {
    const ctrl = renderer.xr.getController(i);
    const grip = renderer.xr.getControllerGrip(i);
    const hand = renderer.xr.getHand(i);
    const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    ray.scale.z = 0.6;
    ray.visible = false;
    ctrl.add(ray);
    const handModel = handFactory.createHandModel(hand, 'spheres');
    hand.add(handModel);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.1), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 }));
    pad.visible = false;
    grip.add(pad);
    rig.add(ctrl, grip, hand);
    const inp: Input = { ctrl, grip, hand, source: null, aiming: false, target: null, machine: null, ray, swipe: new SwipeDetector(), stick: new StickTurn(), off: [] };
    const on = <K extends string>(t: THREE.Object3D, type: K, fn: (e: { data?: XRInputSource }) => void) => {
      const f = fn as unknown as THREE.EventListener<object, string, THREE.Object3D>;
      (t as unknown as THREE.EventDispatcher).addEventListener(type as never, f as never);
      inp.off.push(() => (t as unknown as THREE.EventDispatcher).removeEventListener(type as never, f as never));
    };
    on(ctrl, 'connected', (e) => { inp.source = e.data ?? null; ray.visible = true; pad.visible = !e.data?.hand; });
    on(ctrl, 'disconnected', () => { inp.source = null; inp.aiming = false; ray.visible = false; pad.visible = false; });
    // Pinch (Hand) bzw. Abzug (Controller): halten = zielen, loslassen = springen
    on(ctrl, 'selectstart', () => { inp.aiming = true; });
    on(ctrl, 'selectend', () => {
      if (inp.aiming && inp.machine) showInfo(inp.machine);
      else if (inp.aiming && inp.target) jumpTo(inp.target.at);
      inp.aiming = false;
      inp.target = null;
      inp.machine = null;
    });
    inputs.push(inp);
  }

  const head = new THREE.Vector3();
  const headPos = () => cam.getWorldPosition(head);
  function jumpTo(p: THREE.Vector3) {
    const h = headPos();
    rig.position.x += p.x - h.x;
    rig.position.y += p.y - h.y;
    rig.position.z = p.z; // 0.484: auch auf Sägeboden, Stege, Treppen
    closePanel();
    flash();
    hintUntil = Math.min(hintUntil, performance.now() + 4000);
  }
  /** um 45° drehen, um den Kopf herum (man bleibt an der Stelle stehen) */
  function turn(sign: -1 | 1) {
    const h = headPos();
    const q = new THREE.Quaternion().setFromAxisAngle(Z, -sign * Math.PI / 4);
    const d = rig.position.clone().sub(h).applyQuaternion(q);
    rig.position.set(h.x + d.x, h.y + d.y, rig.position.z);
    rig.quaternion.premultiply(q);
    flash();
  }

  const origin = new THREE.Vector3(), dir = new THREE.Vector3(), right = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const ray3 = new THREE.Ray(), hitP = new THREE.Vector3();
  const update = (time: number, dt: number) => {
    right.set(1, 0, 0).applyQuaternion(cam.quaternion); // Blick-Rechts im Raum der Brille (Y oben)
    const rl = Math.hypot(right.x, right.z) || 1;
    marker.visible = false;
    pickHelper.visible = false;
    for (const inp of inputs) {
      const src = inp.source;
      if (!src) continue;
      // Ziel suchen: Maschine (→ Infos) oder begehbare Fläche (→ springen)
      if (inp.aiming) {
        inp.ctrl.getWorldPosition(origin);
        dir.set(0, 0, -1).transformDirection(inp.ctrl.matrixWorld);
        const h = headPos();
        inp.target = findTarget(walkable, origin, dir, h, MAX_JUMP);
        inp.machine = null;
        const surf = inp.target ? origin.distanceTo(inp.target.at) : Infinity;
        if (o.info && machines.length) {
          ray3.set(origin, dir);
          let best = Infinity;
          for (const m of machines) {
            const p = ray3.intersectBox(m.box, hitP);
            if (!p) continue;
            const d = p.distanceTo(origin);
            // Kopf steht in der Maschine (z. B. auf dem Rand) → nicht wählen
            if (d < best && d < surf + 1 && !m.box.containsPoint(origin)) { best = d; inp.machine = m.uid; pickBox.copy(m.box); }
          }
        }
        const len = inp.machine ? 0 : inp.target ? surf : 3 * RIG_SCALE;
        if (inp.machine) {
          pickHelper.visible = true;
          inp.ray.scale.z = (Number.isFinite(surf) ? Math.min(surf, origin.distanceTo(pickBox.getCenter(hitP))) : origin.distanceTo(pickBox.getCenter(hitP))) / RIG_SCALE;
        } else if (inp.target) {
          marker.position.set(inp.target.at.x, inp.target.at.y, inp.target.at.z + 5);
          (marker.material as THREE.MeshBasicMaterial).color.setHex(inp.target.up ? 0x3b82f6 : 0x22c55e);
          marker.visible = true;
          inp.ray.scale.z = len / RIG_SCALE;
        } else inp.ray.scale.z = 3;
        (inp.ray.material as THREE.LineBasicMaterial).color.setHex(inp.machine ? 0x22d3ee : inp.target ? (inp.target.up ? 0x3b82f6 : 0x22c55e) : 0xef4444);
        (inp.ray.material as THREE.LineBasicMaterial).opacity = 0.9;
      } else {
        inp.ray.scale.z = 0.6;
        (inp.ray.material as THREE.LineBasicMaterial).color.setHex(0xffffff);
        (inp.ray.material as THREE.LineBasicMaterial).opacity = 0.45;
      }
      // Controller-Stick: 45° drehen
      const ax = src.gamepad?.axes;
      if (ax && ax.length) {
        const x = ax.length >= 4 ? ax[2] : ax[0];
        const s = inp.stick.push(x);
        if (s) turn(s);
      }
      // Hand: Wischen = 45° drehen
      if (src.hand) {
        const j = (inp.hand.joints as Record<string, THREE.Object3D | undefined>)['wrist'];
        if (j?.visible) {
          wrist.copy(j.position);
          const pinching = inp.aiming || !!(inp.hand as unknown as { inputState?: { pinching: boolean } }).inputState?.pinching;
          const s = inp.swipe.push({ t: time / 1000, x: wrist.x, y: wrist.y, z: wrist.z }, right.x / rl, right.z / rl, pinching);
          if (s) turn(s);
        }
      }
    }
    if (fadeT > 0) {
      fadeT = Math.max(0, fadeT - dt);
      fade.visible = fadeT > 0;
      (fade.material as THREE.MeshBasicMaterial).opacity = Math.min(1, fadeT / 0.22) * 0.85;
    }
    if (hint.visible && performance.now() > hintUntil) hint.visible = false;
  };

  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  try {
    await renderer.xr.setSession(session);
  } catch (e) {
    cleanup();
    await session.end().catch(() => undefined);
    throw e;
  }

  let last = 0;
  renderer.setAnimationLoop((time) => {
    const dt = last ? Math.min(0.1, (time - last) / 1000) : 0;
    last = time;
    update(time, dt);
    renderer.render(scene, cam);
  });

  let ended = false;
  function cleanup() {
    if (ended) return;
    ended = true;
    renderer.setAnimationLoop(null);
    renderer.xr.enabled = false;
    for (const inp of inputs) {
      for (const f of inp.off) f();
      inp.ctrl.remove(inp.ray);
      inp.grip.clear();
      inp.hand.clear();
      rig.remove(inp.ctrl, inp.grip, inp.hand);
    }
    scene.traverse((x) => {
      const m = x as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mt of mats) { (mt as THREE.MeshBasicMaterial).map?.dispose(); mt.dispose(); }
    });
    o.onEnd();
  }
  session.addEventListener('end', cleanup);
  return { end: () => { void session.end().catch(cleanup); } };
}

function setYaw(rig: THREE.Object3D, yaw: number) {
  rig.quaternion.setFromAxisAngle(Z, yaw).multiply(Z_UP);
}

function fmtK(n: number) { return n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} Mio.` : `${Math.round(n / 1000)} Tsd.`; }

function makeFloor(renderer: THREE.WebGLRenderer): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#eef1f5';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#b8c2cf';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  const size = 400_000; // 400 m
  tex.repeat.set(size / 1000, size / 1000);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.z = -3;
  return m;
}

function makeHint(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 460;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(17,24,39,0.86)';
  g.beginPath(); g.roundRect(0, 0, 1024, 460, 36); g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 50px system-ui, sans-serif';
  g.fillText('VR-Begehung', 48, 82);
  g.font = '38px system-ui, sans-serif';
  const lines = [
    'Springen: auf Boden/Sägeboden zeigen, Pinch halten,',
    '   loslassen = hin (blau = hoch durch die Decke)',
    'Infos: auf eine Maschine zeigen, Pinch + loslassen',
    'Drehen 45°: offene Hand schnell zur Seite wischen',
    'Controller: Abzug = springen/Infos, Stick = drehen',
  ];
  lines.forEach((l, i) => g.fillText(l, 48, 158 + i * 62));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1024 * 1.4, 460 * 1.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
  m.renderOrder = 15;
  return m;
}

/** Tafel 2 m vor dem Startpunkt, auf Augenhöhe, zum Betrachter gedreht */
function placeHint(hint: THREE.Mesh, rig: THREE.Object3D) {
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(rig.quaternion);
  fwd.z = 0;
  fwd.normalize();
  hint.position.copy(rig.position).addScaledVector(fwd, 2000);
  hint.position.z = 1500;
  // Ebene steht senkrecht (XZ) und schaut zum Betrachter
  hint.quaternion.setFromAxisAngle(Z, Math.atan2(-fwd.x, fwd.y)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
}

/** 0.484 Infotafel: Leinwand 1024 px breit, ca. 0,9 m in der Brille; Bild wird nachgeladen */
function makeInfoPanel(info: VrInfo): THREE.Mesh {
  const W = 1024, PAD = 44;
  const c = document.createElement('canvas');
  const lineH = 50;
  const IMG_H = info.image ? 420 : 0;
  const H = PAD * 2 + 70 + (info.sub ? 52 : 0) + 20 + info.lines.length * lineH + (IMG_H ? IMG_H + 24 : 0) + 56;
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const draw = (img?: HTMLImageElement) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(17,24,39,0.92)';
    g.beginPath(); g.roundRect(0, 0, W, H, 32); g.fill();
    g.fillStyle = '#22d3ee';
    g.fillRect(0, 0, 14, H);
    let y = PAD + 52;
    g.fillStyle = '#fff';
    g.font = 'bold 54px system-ui, sans-serif';
    g.fillText(fit(g, info.title, W - PAD * 2), PAD, y);
    if (info.sub) { y += 52; g.font = '34px system-ui, sans-serif'; g.fillStyle = '#94a3b8'; g.fillText(fit(g, info.sub, W - PAD * 2), PAD, y); }
    y += 20;
    g.font = '38px system-ui, sans-serif';
    g.fillStyle = '#e5e7eb';
    for (const l of info.lines) { y += lineH; g.fillText(fit(g, l, W - PAD * 2), PAD, y); }
    if (IMG_H) {
      y += 24;
      if (img) {
        const k = Math.min((W - PAD * 2) / img.width, IMG_H / img.height);
        const w = img.width * k, h = img.height * k;
        g.fillStyle = '#fff';
        g.fillRect(PAD, y, w, h);
        g.drawImage(img, PAD, y, w, h);
      } else { g.fillStyle = '#64748b'; g.font = '30px system-ui, sans-serif'; g.fillText('Datenblatt wird geladen …', PAD, y + 40); }
      y += IMG_H;
    }
    g.fillStyle = '#64748b';
    g.font = '28px system-ui, sans-serif';
    g.fillText('Schließt beim nächsten Sprung oder mit der nächsten Maschine', PAD, H - PAD + 10);
  };
  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const S = 0.9; // mm je Pixel → 1024 px ≈ 0,92 m
  const m = new THREE.Mesh(new THREE.PlaneGeometry(W * S, H * S), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
  m.renderOrder = 16;
  void info.image?.().then((url) => {
    if (!url) return;
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => { draw(im); tex.needsUpdate = true; };
    im.onerror = () => { draw(); };
    im.src = url;
  }).catch(() => undefined);
  return m;
}

function fit(g: CanvasRenderingContext2D, t: string, w: number): string {
  if (g.measureText(t).width <= w) return t;
  let s = t;
  while (s.length > 1 && g.measureText(`${s}…`).width > w) s = s.slice(0, -1);
  return `${s}…`;
}
