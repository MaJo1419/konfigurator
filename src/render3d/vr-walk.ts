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
  onEnd(): void;
  onStatus?(text: string, kind?: 'ok' | 'err'): void;
}

export interface VrWalk { end(): void }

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
  if (baked.trisIn > baked.tris) o.onStatus?.(`VR: Anlage vereinfacht (${fmtK(baked.trisIn)} → ${fmtK(baked.tris)} Dreiecke)`);

  // Betrachter-Standort („Rig“): Brille, Hände, Controller hängen daran
  const rig = new THREE.Group();
  rig.scale.setScalar(RIG_SCALE);
  const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 3000);
  rig.add(cam);
  scene.add(rig);
  setYaw(rig, Math.atan2(-o.start.dir.x, o.start.dir.y));
  rig.position.set(o.start.at.x, o.start.at.y, 0);

  // Ziel-Ring für den Teleport
  const marker = new THREE.Mesh(new THREE.RingGeometry(180, 260, 40), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }));
  marker.renderOrder = 10;
  marker.visible = false;
  scene.add(marker);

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
    target: THREE.Vector3 | null;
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
    const inp: Input = { ctrl, grip, hand, source: null, aiming: false, target: null, ray, swipe: new SwipeDetector(), stick: new StickTurn(), off: [] };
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
      if (inp.aiming && inp.target) jumpTo(inp.target);
      inp.aiming = false;
      inp.target = null;
    });
    inputs.push(inp);
  }

  const head = new THREE.Vector3();
  const headPos = () => cam.getWorldPosition(head);
  function jumpTo(p: THREE.Vector3) {
    const h = headPos();
    rig.position.x += p.x - h.x;
    rig.position.y += p.y - h.y;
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
  const update = (time: number, dt: number) => {
    right.set(1, 0, 0).applyQuaternion(cam.quaternion); // Blick-Rechts im Raum der Brille (Y oben)
    const rl = Math.hypot(right.x, right.z) || 1;
    marker.visible = false;
    for (const inp of inputs) {
      const src = inp.source;
      if (!src) continue;
      // Ziel auf dem Boden (Z = 0) suchen
      if (inp.aiming) {
        inp.ctrl.getWorldPosition(origin);
        dir.set(0, 0, -1).transformDirection(inp.ctrl.matrixWorld);
        inp.target = null;
        if (dir.z < -0.03) {
          const t = -origin.z / dir.z;
          const p = origin.clone().addScaledVector(dir, t);
          const h = headPos();
          if (Math.hypot(p.x - h.x, p.y - h.y) <= MAX_JUMP) inp.target = p;
        }
        if (inp.target) {
          marker.position.set(inp.target.x, inp.target.y, 5);
          marker.visible = true;
          inp.ray.scale.z = origin.distanceTo(inp.target) / RIG_SCALE;
        } else inp.ray.scale.z = 3;
        (inp.ray.material as THREE.LineBasicMaterial).color.setHex(inp.target ? 0x22c55e : 0xef4444);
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
  c.width = 1024; c.height = 400;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(17,24,39,0.86)';
  g.beginPath(); g.roundRect(0, 0, 1024, 400, 36); g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 50px system-ui, sans-serif';
  g.fillText('VR-Begehung', 48, 82);
  g.font = '38px system-ui, sans-serif';
  const lines = [
    'Springen: auf den Boden zeigen, Pinch halten,',
    '               loslassen = hin',
    'Drehen 45°: offene Hand schnell zur Seite wischen',
    'Controller: Abzug = springen, Stick = drehen',
  ];
  lines.forEach((l, i) => g.fillText(l, 48, 158 + i * 62));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1024 * 1.4, 400 * 1.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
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
