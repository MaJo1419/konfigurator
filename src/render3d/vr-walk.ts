/**
 * 0.483 (Basti): VR-Begehung der Anlage.
 *
 * Knopf „In VR ansehen“ öffnet die Anlage per WebXR in der Brille (Meta Quest 3/3S im Quest-Browser).
 * - frei herumlaufen (6DoF, echte Kopf-/Körperbewegung)
 * - Teleport: auf Boden/Sägeboden/Steg zeigen, Pinch halten → Ziel-Ring, loslassen = hin (0.484: alle begehbaren
 *   Flächen, aus dem Keller an die Unterseite zeigen = hoch). Mit Controller: Abzug.
 * - 45°-Drehung: offene Hand schnell nach rechts/links wischen. Mit Controller: Stick.
 * - 0.484: auf eine Maschine zeigen + Pinch = Infotafel; 0.485: mit Preis, NGO/GO, Datenblättern, Videos, Aufschneiden
 * - 0.485: Menü am linken Handgelenk (☰): Animation Start/Pause/Stop/Tempo, Kapa der Anlage, VR beenden
 * - 0.489: Radialmenü (vr-radial.ts): linke Handfläche nach oben = Ring mit Funktionen über der Hand;
 *   ☰ am Handgelenk / Taste X öffnet ihn auch. Die große Tafel (Kapa) geht über den Knopf 📊 auf.
 * - 0.490: 📏 Messen (vr-measure.ts) – zwei Punkte per Pinch, rastet auf Ecken/Kanten ein
 * - 0.491: rechte Hand springt nur (durch Maschinen durch), linke Hand öffnet Maschinen-Infos
 * - 0.500: Messen – Anzeige groß vor einem mit „Messen beenden“, Schilder wachsen mit der Entfernung
 * - 0.499: Ring mit beiden Händen auf-/zufalten (FoldDetector), links Pinch = Daten ein/aus (kein Springen), Mitfahren tiefer + Knopf Beenden
 * - 0.498: 👥 mehrere Personen gleichzeitig (vr-people.ts, API /api/presence) – Figuren mit Namen, zu Person springen
 * - 0.497: Mixed Reality (Passthrough, mode 'ar') + 🔍 Miniatur auf dem Tisch (Gruppe `world`)
 * - 0.496: ✋ Planen – Maschinen greifen/verschieben/drehen (vr-plan.ts), Nachfolger wandern mit
 * - 0.494: 📝 Notizen/Fotos anheften (vr-note.ts), am PC unter „VR-Notizen“
 * - 0.493: Punktwolken (vr-cloud.ts), bei sehr vielen Punkten ausgedünnt
 * - 0.492: 🪵 mit dem Stamm mitfahren (Ring 🎬 ▸ 🪵), Springen beendet es
 * - 0.491: Ring mit Unter-Ringen; 🚩 Rundgang (Stationen merken/anspringen, in der Anlage gespeichert); 👔 Kundenmodus
 *
 * Aufbau: eigene, leichte VR-Szene (vr-bake.ts) – die Szene am PC bleibt unverändert. Nur die Animation (Stämme)
 * hängt live darin. Die Anlage ist in mm mit Z oben, WebXR rechnet in m mit Y oben: der „Rig“ (Standort des
 * Betrachters) ist darum um 1000 vergrößert und um X gekippt. Teleport/Drehen verschieben nur den Rig.
 */
import * as THREE from 'three';
import { XRHandModelFactory } from 'three/examples/jsm/webxr/XRHandModelFactory.js';
import { bakeForVr } from './vr-bake';
import { PositionsPanel, VrVisibility, type VrPosData } from './vr-layers';
import { ViewCube, type CubeFace } from './vr-cube';
import { StickTurn, SwipeDetector } from './vr-gestures';
import { findTarget, groundBelow, prepareTargets, type VrTarget } from './vr-target';
import { VrPanel, faceHead, panelBg, text } from './vr-panel';
import { InfoPanel, type CutMode, type VrInfo } from './vr-info';
import { BookDetector, paintRadial, type RadialItem } from './vr-radial';
import { VrMeasure, fmtMm } from './vr-measure';
import { disposeVrClouds, vrClouds } from './vr-cloud';
import { NotePanel, NotePins, vrSnapshot } from './vr-note';
import type { VrNote, VrNoteTag } from '@/domain/vr-notes';
import type { VrMeasureRec } from '@/domain/vr-measures';
import { firstHit } from './vr-target';
import { planMatrix, snapGrid } from './vr-plan';
import { VrPeople, type PeopleSync } from './vr-people';
import type { VrStation } from '@/domain/vr-tour';

export type { VrInfo, VrMedia } from './vr-info';
export type { VrStation } from '@/domain/vr-tour';
export type { VrNote, VrNoteTag } from '@/domain/vr-notes';

export interface VrStart {
  /** Standpunkt (mm, Anlagen-Koordinaten; Z = Standhöhe) */
  at: THREE.Vector3;
  /** Blickrichtung waagrecht (Anlagen-Koordinaten, X/Y) */
  dir: THREE.Vector2;
}

/** 0.485: Animation aus der VR steuern */
export interface VrAnim {
  playing(): boolean;
  play(on: boolean): void;
  /** Stop = anhalten und zurück auf Anfang */
  reset(): void;
  tempo(): number;
  step(d: 1 | -1): void;
  /** 0.492: mit dem Stamm mitfahren */
  ride?(on: boolean): void;
  riding?(): boolean;
  rideAt?(): THREE.Vector3 | null;
  /** 0.495: Einstellungen (Stamm, Förderung) */
  settings?(): { k: string; label: string; value: string }[];
  nudge?(k: string, d: 1 | -1): void;
}

/** 0.485: was die Seite der VR mitgibt */
export interface VrHooks {
  /** 0.491: `customer` = Kundenmodus (ohne Preise/Codes) */
  info?(uid: string, o?: { customer?: boolean }): VrInfo | null;
  /** Animation, falls geladen */
  anim?(): VrAnim | null;
  /** Animation laden (wie Knopf Kapa/Animation) */
  animOpen?(): void;
  /** Kapa der Anlage – Kennzahlen (wie Reiter 📊) */
  capa?(): { label: string; value: string }[] | null;
  /** 0.491: Rundgang – gespeicherte Stationen der Anlage */
  tour?(): VrStation[];
  /** 0.491: Stationen speichern (fehlt = Lesemodus) */
  saveTour?(list: VrStation[]): void;
  /** 0.496: Planen – Maschinen verschieben/drehen (fehlt = Lesemodus) */
  plan?: {
    /** Nachfolger in der Kette (wandern mit) */
    followers(uid: string): string[];
    /** aktuelle Lage (mm, Grad) */
    place(uid: string): { x: number; y: number; z: number; rot: number } | null;
    /** verschieben um dx/dy (mm) und drehen um rot (Grad) um den eigenen Nullpunkt; Nachfolger wandern mit */
    move(uid: string, dx: number, dy: number, rot: number): void;
  };
  /** 0.498: mehrere Personen – Stand austauschen; fehlt = allein */
  people?: { sync: PeopleSync; name: string };
  /** 0.494: Notizen der Anlage */
  notes?(): VrNote[];
  /** 0.494: Notiz anlegen (Foto als JPEG); fehlt = Lesemodus */
  addNote?(n: { at: [number, number, number]; tag: VrNoteTag; text: string; photo: Blob | null }): Promise<void>;
  /** 0.501: Notiz ändern (Art, Text, ausblenden, neues Foto); fehlt = Lesemodus */
  updateNote?(id: string, patch: { tag?: VrNoteTag; text?: string; hidden?: boolean; photo?: Blob | null }): Promise<void>;
  /** 0.501: Notiz löschen */
  deleteNote?(id: string): Promise<void>;
  /** 0.501: gespeicherte Maße der Anlage */
  measures?(): VrMeasureRec[];
  /** 0.501: Maße speichern; fehlt = nur für diese Sitzung */
  saveMeasures?(list: VrMeasureRec[]): void;
  /** 0.502: Positionsmanager – Bereiche und Maschinen mit Namen */
  positions?(): VrPosData;
}

export interface VrWalkOptions {
  renderer: THREE.WebGLRenderer;
  /** was in VR zu sehen ist (wird eingebacken) */
  roots: (THREE.Object3D | null | undefined)[];
  start: VrStart;
  /** Maschinen (Hüllquader in Weltkoordinaten) – darauf zeigen + Pinch = Infotafel */
  machines?: { uid: string; box: THREE.Box3 }[];
  /** 0.485: Besitzer eines Netzes (Maschinen-uid) – eigene Netze je Maschine (Aufschneiden) */
  owner?(o: THREE.Object3D): string | null;
  /** 0.493: Punktwolken (Gruppe am PC) – werden als leichte Kopie gezeigt */
  clouds?: THREE.Object3D | null;
  /** 0.502: Ebene je Wurzel (wie `roots`, '' = keine) – in der Brille ein-/ausblendbar und gläsern */
  layers?: string[];
  /** 0.502: Maschinen, die am PC aus bzw. gläsern sind (werden trotzdem eingebacken, Start wie am PC) */
  startHidden?: string[];
  startGlass?: string[];
  /** 0.502: direkt vor dem Einbacken (z. B. ausgeblendete Maschinen kurz zeigen); Rückgabe = danach zurückstellen */
  prepareBake?(): () => void;
  /** 0.485: lebende Ebene (Animation) – wird nicht eingebacken, sondern in die VR-Szene gehängt */
  live?(): THREE.Object3D | null;
  /** 0.485: je Bild (Animation weiterrechnen) */
  onFrame?(dt: number): void;
  hooks?: VrHooks;
  /** 0.497: 'ar' = Mixed Reality (Passthrough: echte Umgebung sichtbar, Anlage darüber) */
  mode?: 'vr' | 'ar';
  onEnd(): void;
  onStatus?(text: string, kind?: 'ok' | 'err'): void;
}

export interface VrWalk { end(): void }

/** Kann dieses Gerät/dieser Browser VR? (nur in der Brille bzw. mit PC-VR + Chrome/Edge) */
export async function vrSupported(mode: 'vr' | 'ar' = 'vr'): Promise<boolean> {
  const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
  if (!xr || !window.isSecureContext) return false;
  try { return await xr.isSessionSupported(mode === 'ar' ? 'immersive-ar' : 'immersive-vr'); } catch { return false; }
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
  const ar = o.mode === 'ar';
  const session = await xr.requestSession(ar ? 'immersive-ar' : 'immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });

  const { renderer } = o;
  const hooks = o.hooks ?? {};
  const scene = new THREE.Scene();
  // 0.497: Mixed Reality – kein Himmel, kein Boden-Raster: die echte Umgebung ist zu sehen
  scene.background = ar ? null : new THREE.Color(0xdde4ec);
  const clearAlpha = renderer.getClearAlpha();
  if (ar) renderer.setClearAlpha(0);
  // 0.497: „Welt“ = Anlage samt Animation, Wolken, Notizen – lässt sich als Miniatur verkleinern (Tisch-Modell)
  const world = new THREE.Group();
  world.name = 'vr-world';
  world.matrixAutoUpdate = false;
  scene.add(world);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1, -2, 3);
  scene.add(sun);

  // Boden: helle Fläche mit 1-m-Raster (Maßstab fürs Auge)
  const floor = makeFloor(renderer);
  scene.add(floor);
  floor.visible = !ar;

  // Anlage einbacken (Quest = Handy-Leistung)
  let baked: Awaited<ReturnType<typeof bakeForVr>>;
  try {
    const restore = o.prepareBake?.();
    try { baked = await bakeForVr(o.roots, { maxTris: 1_000_000, owner: o.owner, layers: o.layers }); } finally { restore?.(); }
  } catch (e) {
    await session.end().catch(() => undefined);
    throw e;
  }
  world.add(baked.group);
  // 0.484: begehbare Flächen (Sägeboden, Stege, Treppen …) für das Teleport-Ziel
  const bakedMeshes = baked.group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
  prepareTargets(bakedMeshes);
  floor.updateMatrixWorld(true);
  floor.userData.vrAlwaysHit = true; // auch in Mixed Reality (unsichtbar) springen
  const walkable: THREE.Object3D[] = [...bakedMeshes, floor];
  // 0.491 (Basti): rechte Hand springt durch Maschinen hindurch (z. B. darunter) – nur Boden, Bühnen, Stege, Halle …
  const machineMeshes = new Set([...baked.owners.values()].flat());
  const walkThrough: THREE.Object3D[] = [...bakedMeshes.filter((m) => !machineMeshes.has(m)), floor];
  const machines = o.machines ?? [];
  // 0.493: Punktwolken (Scan der Halle) – nicht eingebacken, nur zum Ansehen
  // 0.502: am PC ausgeblendete Punktwolke trotzdem mitnehmen (in der Brille einschaltbar)
  // 0.506: Punktwolken laden nach dem Öffnen der Anlage noch nach – kurz warten (höchstens 20 s)
  for (let i = 0; i < 80 && (o.clouds?.userData.pending ?? 0) > 0; i++) {
    if (i === 0) o.onStatus?.('VR: Punktwolke lädt noch …');
    await new Promise((r) => setTimeout(r, 250));
  }
  const clouds = vrClouds(o.clouds);
  // Start wie am PC: Wolken aus, wenn am PC alle bzw. die ganze Ebene aus sind
  const cloudsOff = !!o.clouds && (!o.clouds.visible || clouds.shown === 0);
  if (clouds.points) {
    world.add(clouds.group);
    if (clouds.stride > 1) o.onStatus?.(`VR: Punktwolke ausgedünnt (jeder ${clouds.stride}. Punkt, ${fmtK(clouds.points)} Punkte)`);
  }
  // 0.502: Positionsmanager – Maschinen/Ebenen ein-/ausblenden, gläsern (vor den Tafeln, die zeichnen sofort)
  const layerObjs = new Map<string, THREE.Object3D[]>(baked.layers);
  if (clouds.points) layerObjs.set('cloud', [clouds.group]);
  const vis = new VrVisibility(baked.owners, layerObjs, {
    hidden: [...(o.startHidden ?? []), ...[...baked.layersHidden].map((k) => `L:${k}`), ...(cloudsOff && clouds.points ? ['L:cloud'] : [])],
    glass: o.startGlass ?? [],
  });
  let posPanel: PositionsPanel | null = null;
  let cube: ViewCube | null = null;
  let cubeHover: CubeFace | null = null;
  if (baked.trisIn > baked.tris) o.onStatus?.(`VR: Anlage vereinfacht (${fmtK(baked.trisIn)} → ${fmtK(baked.tris)} Dreiecke)`);

  // Betrachter-Standort („Rig“): Brille, Hände, Controller hängen daran
  const rig = new THREE.Group();
  rig.scale.setScalar(RIG_SCALE);
  // 0.487: enger Tiefenbereich → kein Flimmern bei dicht beieinander liegenden Flächen
  const cam = new THREE.PerspectiveCamera(70, 1, 0.1, 800);
  rig.add(cam);
  scene.add(rig);
  setYaw(rig, Math.atan2(-o.start.dir.x, o.start.dir.y));
  rig.position.set(o.start.at.x, o.start.at.y, o.start.at.z);

  const head = new THREE.Vector3();
  const headPos = () => cam.getWorldPosition(head);
  /** Punkt `dist` mm vor dem Kopf (waagrecht), `dz` unter Augenhöhe */
  const before = (dist: number, dz: number) => {
    const h = headPos().clone();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    f.z = 0;
    if (f.lengthSq() < 1e-6) f.set(0, 1, 0);
    f.normalize();
    // rechts vom Blick (waagrecht)
    const side = new THREE.Vector3(f.y, -f.x, 0);
    return { at: h.clone().addScaledVector(f, dist).setZ(h.z - dz), h, side };
  };

  // Ziel-Ring für den Teleport
  const marker = new THREE.Mesh(new THREE.RingGeometry(180, 260, 40), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }));
  marker.renderOrder = 10;
  marker.visible = false;
  scene.add(marker);
  // Maschine, auf die man zeigt – Rahmen
  const pickBox = new THREE.Box3();
  const pickHelper = new THREE.Box3Helper(pickBox, 0x22d3ee);
  pickHelper.visible = false;
  world.add(pickHelper);

  // ---------- Aufschneiden (0.485) ----------
  const cutPlane = new Map<string, THREE.Plane>();
  function setCut(uid: string, mode: CutMode) {
    const meshes = baked.owners.get(uid) ?? [];
    const m = machines.find((x) => x.uid === uid);
    if (!m) return;
    const c = m.box.getCenter(new THREE.Vector3());
    const h = headPos();
    let plane: THREE.Plane | null = null;
    // die Hälfte zum Betrachter hin fällt weg – man schaut ins Innere
    if (mode === 'long') plane = new THREE.Plane(new THREE.Vector3(h.x > c.x ? -1 : 1, 0, 0), h.x > c.x ? c.x : -c.x);
    else if (mode === 'cross') plane = new THREE.Plane(new THREE.Vector3(0, h.y > c.y ? -1 : 1, 0), h.y > c.y ? c.y : -c.y);
    if (plane) cutPlane.set(uid, plane); else cutPlane.delete(uid);
    for (const me of meshes) {
      const mt = me.material as THREE.MeshStandardMaterial;
      mt.clippingPlanes = plane ? [plane] : null;
      // Hüllen sind innen hohl: Rückseiten zeigen, sonst sieht man durch
      mt.side = plane ? THREE.DoubleSide : THREE.FrontSide;
      mt.needsUpdate = true;
    }
  }
  renderer.localClippingEnabled = true;

  // ---------- Tafeln ----------
  let info: InfoPanel | null = null;
  const closeInfo = () => { info?.dispose(); info = null; };
  const cutOf = new Map<string, CutMode>();
  function showInfo(uid: string) {
    const data = hooks.info?.(uid, { customer });
    closeInfo();
    if (!data) return;
    const p = new InfoPanel(uid, data, (id) => {
      if (id === 'close') closeInfo();
      else if (id.startsWith('cut-')) {
        const mode: CutMode = id === 'cut-long' ? 'long' : id === 'cut-cross' ? 'cross' : 'none';
        p.cut = mode;
        cutOf.set(uid, mode);
        setCut(uid, mode);
      }
    });
    p.cut = cutOf.get(uid) ?? 'none';
    p.panel.redraw();
    // 0.486 (Basti): nicht mittig, sondern rechts oben im Blickfeld – die Maschine bleibt frei sichtbar
    const { at, h, side } = before(1200, 0);
    at.addScaledVector(side, 600);
    at.z = h.z + 300 - (p.panel.H * p.panel.mmPerPx) / 2; // Oberkante 30 cm über Augenhöhe
    faceHead(p.mesh, at, h);
    scene.add(p.mesh);
    info = p;
  }

  // Menü (☰ am linken Handgelenk): Animation, Kapa, Beenden
  let menuOpen = false;
  const menu = new VrPanel(900, 1000, 0.75, (g, p) => drawMenu(g, p));
  menu.mesh.visible = false;
  scene.add(menu.mesh);
  function drawMenu(g: CanvasRenderingContext2D, p: VrPanel) {
    const W = p.W, X = 40;
    panelBg(g, W, p.H, '#a855f7');
    text(g, 'Menü', X, 92, 54, '#fff', true);
    p.button({ id: 'close', x: W - 110, y: 28, w: 80, h: 70, label: '✕' });
    let y = 150;
    text(g, 'Animation', X, y, 38, '#a855f7', true);
    y += 24;
    const a = hooks.anim?.() ?? null;
    if (!a) {
      p.button({ id: 'anim-open', x: X, y, w: W - 2 * X, h: 90, label: '🪵 Animation laden', off: !hooks.animOpen });
      y += 110;
      text(g, 'Lädt die Stämme wie „Kapa / Animation“ am Bildschirm.', X, y + 10, 28, '#94a3b8');
      y += 40;
    } else {
      const bw = (W - 2 * X - 3 * 16) / 4;
      p.button({ id: 'anim-play', x: X, y, w: bw, h: 90, label: a.playing() ? '⏸ Pause' : '▶ Start', on: a.playing(), tone: '#16a34a' });
      p.button({ id: 'anim-stop', x: X + (bw + 16), y, w: bw, h: 90, label: '⏹ Stop' });
      p.button({ id: 'anim-slow', x: X + 2 * (bw + 16), y, w: bw, h: 90, label: '− langsamer' });
      p.button({ id: 'anim-fast', x: X + 3 * (bw + 16), y, w: bw, h: 90, label: '+ schneller' });
      y += 130;
      text(g, `Tempo: ${String(a.tempo()).replace('.', ',')}×`, X, y, 34, '#e5e7eb');
      y += 30;
    }
    y += 40;
    text(g, 'Kapa der Anlage', X, y, 38, '#a855f7', true);
    const k = hooks.capa?.() ?? null;
    if (!k?.length) { y += 50; text(g, a ? 'Noch keine Kapa – Linie prüfen' : 'erst Animation laden', X, y, 30, '#94a3b8'); }
    else for (const r of k.slice(0, 8)) {
      y += 50;
      text(g, r.label, X, y, 30, '#cbd5e1', false, 520);
      text(g, r.value, X + 540, y, 32, '#fff', true, W - X - 560);
    }
    p.button({ id: 'help', x: X, y: p.H - 120, w: 380, h: 84, label: 'Hinweise zeigen' });
    p.button({ id: 'exit', x: W - X - 380, y: p.H - 120, w: 380, h: 84, label: 'VR beenden', tone: '#dc2626', on: true });
  }
  function toggleMenu(force?: boolean) {
    menuOpen = force ?? !menuOpen;
    menu.mesh.visible = menuOpen;
    if (menuOpen) {
      const { at, h } = before(900, 350);
      faceHead(menu.mesh, at, h);
      menu.redraw();
    }
  }
  function menuAction(id: string) {
    const a = hooks.anim?.() ?? null;
    if (id === 'close') toggleMenu(false);
    else if (id === 'anim-open') hooks.animOpen?.();
    else if (id === 'anim-play' && a) a.play(!a.playing());
    else if (id === 'anim-stop' && a) a.reset();
    else if (id === 'anim-slow' && a) a.step(-1);
    else if (id === 'anim-fast' && a) a.step(1);
    else if (id === 'help') { hint.visible = true; faceHead(hint, before(2000, 100).at, headPos()); hintUntil = performance.now() + 25_000; }
    else if (id === 'exit') void session.end().catch(() => undefined);
    menu.redraw();
  }
  /** 0.489: Ring offen (für ☰ – der Knopf entsteht vor dem Ring) */
  let radialOpen = false;
  // ☰-Knopf am Handgelenk (Hand oder linker Controller)
  const wristBtn = new VrPanel(140, 140, 0.4, (g, p) => {
    g.fillStyle = 'rgba(17,24,39,0.9)';
    g.beginPath(); g.arc(70, 70, 66, 0, Math.PI * 2); g.fill();
    p.button({ id: 'menu', x: 12, y: 12, w: 116, h: 116, label: '☰', on: radialOpen, tone: '#a855f7' });
  });
  wristBtn.mesh.visible = false;
  scene.add(wristBtn.mesh);

  // ---------- Radialmenü (0.489) ----------
  let human: THREE.Group | null = null; // vor der Tafel: die zeichnet sofort
  /** 0.501: alle Maße der Anlage (gespeichert, bleiben stehen); `measure` = gerade im Messmodus */
  const measures = new VrMeasure(walkable, hooks.measures?.() ?? [], hooks.saveMeasures);
  let measure: VrMeasure | null = null;
  /** 0.501: Notiz-Fähnchen zeigen (Schalter im Ring) */
  let notesShown = true;
  const noteCount = () => hooks.notes?.().length ?? 0;
  /** 0.494: Notiz-Modus – Pinch (rechts) auf eine Stelle öffnet die Notiz-Tafel */
  let noteMode = false;
  /** 0.496: Planen – Pinch auf Maschine = greifen */
  let planMode = false;
  /** 0.497: Miniatur (Tisch-Modell) – Maßstab 1 : mini, 0 = aus (echte Größe) */
  let mini = 0;
  /** 0.498: andere Personen (vor der Tafel, die zeichnet sofort) */
  let people: VrPeople | null = null;
  const peopleCount = () => people?.count ?? 0;
  let personIdx = -1;
  let notePanel: NotePanel | null = null;
  // 0.491 Rundgang – vor der Tafel, die zeichnet sofort
  let tourIdx = -1;
  const stations = (): VrStation[] => hooks.tour?.() ?? [];
  /** 0.491: Seiten des Rings – Hauptring und Unter-Ringe (Animation, Rundgang) */
  let radialPage: 'main' | 'anim' | 'tour' | 'mini' = 'main';
  const BACK: RadialItem = { id: 'back', icon: '⬅', name: 'zurück' };
  /** 0.491: Kundenmodus – Infotafel ohne Preise und Maschinencodes */
  let customer = false;
  const RB = 156;
  const radial = new VrPanel(720, 720, 0.42, (g, p) => drawRadial(g, p));
  radial.mesh.visible = false;
  scene.add(radial.mesh);
  // 0.503 (Basti): Ring mit beiden Händen wie ein Buch – Handflächen zusammen, aufklappen = auf; zuklappen = zu
  const fold = new BookDetector();
  /** zuletzt waren beide Hände nah beieinander (s) – dann kein Wisch-Drehen */
  let handsTogetherAt = -10;
  function radialItems(): RadialItem[] {
    const a = hooks.anim?.() ?? null;
    const can = !!a || !!hooks.animOpen;
    if (radialPage === 'anim') return [
      BACK,
      { id: 'anim-play', icon: a?.playing() ? '⏸' : '▶', name: a ? (a.playing() ? 'Pause' : 'Animation starten') : 'Animation laden', on: !!a?.playing(), off: !can, tone: '#16a34a' },
      { id: 'anim-fast', icon: '⏩', name: a ? `schneller (${fmtTempo(a.tempo())})` : 'schneller', off: !a },
      { id: 'anim-slow', icon: '⏪', name: a ? `langsamer (${fmtTempo(a.tempo())})` : 'langsamer', off: !a },
      { id: 'anim-stop', icon: '⏹', name: 'Stop (an den Anfang)', off: !a },
      { id: 'anim-set', icon: '⚙', name: 'Einstellungen (Stamm, Vorschub)', on: simPanel.mesh.visible, off: !a?.settings, tone: '#64748b' },
      { id: 'anim-ride', icon: '🪵', name: a?.riding?.() ? 'Mitfahren beenden' : 'mit dem Stamm mitfahren', on: !!a?.riding?.(), off: !a?.ride || !!mini, tone: '#b45309' },
    ];
    if (radialPage === 'tour') {
      const st = stations();
      const cur = tourIdx >= 0 && tourIdx < st.length ? ` (${tourIdx + 1}/${st.length})` : '';
      return [
        BACK,
        { id: 'tour-next', icon: '⏭', name: st.length ? `nächste Station${cur}` : 'noch keine Station', off: !st.length, tone: '#0ea5e9', on: false },
        { id: 'tour-add', icon: '📍', name: 'hier Station merken', off: !hooks.saveTour },
        { id: 'tour-del', icon: '🗑', name: tourIdx >= 0 && tourIdx < st.length ? `Station ${tourIdx + 1} löschen` : 'letzte Station löschen', off: !st.length || !hooks.saveTour },
        { id: 'tour-prev', icon: '⏮', name: st.length ? `vorige Station${cur}` : 'noch keine Station', off: !st.length },
      ];
    }
    if (radialPage === 'mini') return [
      BACK,
      { id: 'mini-toggle', icon: mini ? '↔' : '🔍', name: mini ? 'echte Größe (1:1)' : 'als Miniatur auf den Tisch', on: !!mini, tone: '#db2777' },
      { id: 'mini-here', icon: '📍', name: 'Modell hierhin (vor mich)', off: !mini },
      { id: 'mini-bigger', icon: '➕', name: `größer${mini ? ` (jetzt 1:${mini})` : ''}`, off: !mini || mini <= MINI_STEPS[0]! },
      { id: 'mini-smaller', icon: '➖', name: `kleiner${mini ? ` (jetzt 1:${mini})` : ''}`, off: !mini || mini >= MINI_STEPS[MINI_STEPS.length - 1]! },
      { id: 'mini-rot', icon: '⟳', name: 'Modell drehen 15°', off: !mini },
    ];
    const m1 = !!mini; // in der Miniatur geht nur Ansehen, Animation und Infos
    return [
      { id: 'page-mini', icon: ar ? '🥽' : '🔍', name: ar ? 'Mixed Reality ▸ (Miniatur / 1:1)' : 'Miniatur ▸', on: m1, tone: '#db2777' },
      { id: 'page-anim', icon: '🎬', name: 'Animation ▸', on: !!a?.playing(), tone: '#16a34a' },
      { id: 'measure', icon: '📏', name: measure ? 'Messen beenden (Maße bleiben)' : 'Messen', on: !!measure, off: m1, tone: '#eab308' },
      ...(measures.count ? [{ id: 'measure-show', icon: '📐', name: measures.showAll ? `Maße ausblenden (${measures.count})` : `Maße einblenden (${measures.count})`, on: measures.showAll, tone: '#ca8a04' }] : []),
      { id: 'page-tour', icon: '🚩', name: `Rundgang ▸${stations().length ? ` (${stations().length} Stationen)` : ''}`, off: m1, tone: '#0ea5e9' },
      { id: 'plan', icon: '✋', name: planMode ? 'Planen aus' : 'Planen: Maschinen verschieben/drehen', on: planMode, off: !hooks.plan || m1, tone: '#7c3aed' },
      { id: 'note', icon: '📝', name: noteMode ? 'Notizen aus' : 'Notiz / Foto anheften', on: noteMode, off: !hooks.addNote || m1, tone: '#0ea5e9' },
      ...(noteCount() ? [{ id: 'notes-show', icon: '📌', name: notesShown ? `Notizen ausblenden (${noteCount()})` : `Notizen einblenden (${noteCount()})`, on: notesShown, tone: '#0284c7' }] : []),
      { id: 'people', icon: '👥', name: peopleCount() ? `zu ${peopleCount() === 1 ? 'der anderen Person' : 'nächster Person'} springen (${peopleCount()} da)` : 'niemand sonst in der Anlage', off: !peopleCount() || m1, tone: '#2563eb' },
      { id: 'positions', icon: '📋', name: 'Positionen: Bereiche, Maschinen, Halle … ein/aus, gläsern', on: !!posPanel?.mesh.visible, tone: '#64748b' },
      ...(layerObjs.has('cloud') ? [{ id: 'cloud', icon: '☁', name: vis.shown('L:cloud') ? 'Punktwolke ausblenden' : 'Punktwolke einblenden', on: vis.shown('L:cloud'), tone: '#0891b2' }] : []),
      { id: 'cube', icon: '🧊', name: 'Vorschau-Würfel (Seite antippen = Ansicht)', on: !!cube?.group.visible, off: m1, tone: '#0ea5e9' },
      { id: 'customer', icon: '👔', name: customer ? 'Kundenmodus aus (Preise zeigen)' : 'Kundenmodus (ohne Preise)', on: customer, tone: '#0d9488' },
      { id: 'human', icon: '🧍', name: 'Mensch 1,80 m', on: !!human, off: m1, tone: '#f59e0b' },
      { id: 'kapa', icon: '📊', name: 'Kapa / Menü', tone: '#a855f7' },
      { id: 'home', icon: '🏠', name: 'zurück zum Start', off: m1 },
      { id: 'help', icon: '❓', name: 'Hinweise' },
      { id: 'exit', icon: '✕', name: 'VR beenden', tone: '#dc2626' },
    ];
  }
  function drawRadial(g: CanvasRenderingContext2D, p: VrPanel) { paintRadial(g, p, radialItems(), RB); }
  function showRadial(on: boolean) {
    if (radial.mesh.visible === on) return;
    radial.mesh.visible = on;
    radialOpen = on;
    wristBtn.redraw();
    if (!on) radialPage = 'main';
    if (on) radial.redraw();
  }
  /** ☰ / Taste X: Ring vor einem auf bzw. zu */
  function toggleRadial() {
    if (radial.mesh.visible) { showRadial(false); fold.reset(performance.now() / 1000); return; }
    const { at, h } = before(650, 300);
    faceHead(radial.mesh, at, h);
    showRadial(true);
    fold.setOpen(true);
  }
  function radialAction(id: string) {
    const a = hooks.anim?.() ?? null;
    let keep = false;
    if (id === 'back') { radialPage = 'main'; keep = true; }
    else if (id === 'page-anim') { radialPage = 'anim'; keep = true; }
    else if (id === 'page-tour') { radialPage = 'tour'; keep = true; }
    else if (id === 'page-mini') { radialPage = 'mini'; keep = true; }
    else if (id === 'mini-toggle') { setMini(mini ? 0 : 50); keep = true; }
    else if (id === 'mini-here') { setMini(mini); keep = true; }
    else if (id === 'mini-bigger') { setMini(MINI_STEPS[Math.max(0, MINI_STEPS.indexOf(mini) - 1)]!, true); keep = true; }
    else if (id === 'mini-smaller') { setMini(MINI_STEPS[Math.min(MINI_STEPS.length - 1, MINI_STEPS.indexOf(mini) + 1)]!, true); keep = true; }
    else if (id === 'mini-rot') { miniYaw += Math.PI / 12; placeWorld(); keep = true; }
    else if (id === 'anim-play') { if (a) a.play(!a.playing()); else hooks.animOpen?.(); keep = true; }
    else if (id === 'anim-stop' && a) { a.reset(); keep = true; }
    else if (id === 'anim-set') { toggleSim(); keep = true; }
    else if (id === 'anim-ride' && a?.ride) {
      const on = !a.riding?.();
      if (on) { rideFrom = { at: rig.position.clone(), q: rig.quaternion.clone() }; if (!a.playing()) a.play(true); }
      a.ride(on);
      if (!on) stopRide(true);
      else { closeInfo(); o.onStatus?.('VR: Mitfahren – im Ring 🎬 ▸ 🪵 wieder beenden'); }
    }
    else if (id === 'anim-fast' && a) { a.step(1); keep = true; }
    else if (id === 'anim-slow' && a) { a.step(-1); keep = true; }
    else if (id === 'tour-next') { goStation(1); keep = true; }
    else if (id === 'tour-prev') { goStation(-1); keep = true; }
    else if (id === 'tour-add') { addStation(); keep = true; }
    else if (id === 'tour-del') { delStation(); keep = true; }
    else if (id === 'people') { jumpToPerson(); keep = true; }
    else if (id === 'customer') { customer = !customer; if (info) showInfo(info.uid); keep = true; }
    else if (id === 'kapa') toggleMenu(true);
    else if (id === 'human') toggleHuman();
    else if (id === 'measure') { toggleMeasure(); if (measure) { noteMode = false; planMode = false; closePlan(); } }
    else if (id === 'note') { noteMode = !noteMode; pinTick = 1; if (noteMode) { planMode = false; if (measure) toggleMeasure(); } }
    else if (id === 'plan') { planMode = !planMode; if (planMode) { noteMode = false; if (measure) toggleMeasure(); closeInfo(); } else closePlan(); }
    else if (id === 'positions') togglePositions();
    else if (id === 'cloud') { vis.setHidden(['L:cloud'], vis.shown('L:cloud')); posPanel?.panel.redraw(); keep = true; }
    else if (id === 'cube') toggleCube();
    else if (id === 'measure-show') { measures.showAll = !measures.showAll; keep = true; }
    else if (id === 'notes-show') { notesShown = !notesShown; pinTick = 1; keep = true; }
    else if (id === 'home') jumpHome();
    else if (id === 'help') { hint.visible = true; faceHead(hint, before(2000, 100).at, headPos()); hintUntil = performance.now() + 25_000; }
    else if (id === 'exit') void session.end().catch(() => undefined);
    if (keep) { radial.redraw(); return; }
    showRadial(false);
    fold.reset(performance.now() / 1000);
  }

  // ---------- 🪵 Mitfahren (0.492): man steht auf dem Stamm und fährt mit durch die Linie ----------
  let rideFrom: { at: THREE.Vector3; q: THREE.Quaternion } | null = null;
  /** Augen so hoch über der Stamm-Mitte (mm) */
  const RIDE_EYE = 450;
  // 0.499 (Basti): Knopf „Mitfahren beenden“ schwebt beim Mitfahren immer vor einem (unten im Blick)
  const rideBtn = new VrPanel(520, 130, 0.6, (_g, p) => {
    p.button({ id: 'ride-stop', x: 0, y: 0, w: p.W, h: p.H, label: '⏹ Mitfahren beenden', on: true, tone: '#b45309' });
  });
  rideBtn.mesh.visible = false;
  scene.add(rideBtn.mesh);
  const rideTo = new THREE.Vector3();
  function endRide() {
    hooks.anim?.()?.ride?.(false);
    stopRide(true);
  }
  function stopRide(back: boolean) {
    if (back && rideFrom) { rig.position.copy(rideFrom.at); rig.quaternion.copy(rideFrom.q); flash(); }
    rideFrom = null;
  }
  function rideStep(dt: number) {
    const a = hooks.anim?.() ?? null;
    rideBtn.mesh.visible = !!rideFrom;
    if (!rideFrom) return;
    if (!a?.riding?.()) { stopRide(false); return; }
    // Knopf 60 cm vor einem, 35 cm unter den Augen
    { const { at, h } = before(600, 350); faceHead(rideBtn.mesh, at, h); }
    const c = a.rideAt?.();
    if (!c) return;
    // 0.499 (Basti): Augen knapp über dem Stamm (vorher stand man darauf – zu hoch); weich nachziehen
    const h = headPos();
    const eye = h.z - rig.position.z; // Augenhöhe über dem Boden der Brille
    rideTo.set(c.x - h.x, c.y - h.y, c.z + RIDE_EYE - eye - rig.position.z);
    const k = Math.min(1, dt * 6);
    rig.position.x += rideTo.x * k;
    rig.position.y += rideTo.y * k;
    rig.position.z += rideTo.z * k;
  }

  // ---------- 🔍 Miniatur / Mixed Reality (0.497) ----------
  const content = new THREE.Box3().setFromObject(baked.group);
  if (content.isEmpty()) content.set(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
  const MINI_STEPS = [10, 20, 50, 100, 200];
  let miniAnchor = new THREE.Vector3();
  let miniYaw = 0;
  /** Lage der Welt: echte Größe = unverändert; Miniatur = Mitte der Anlage auf Tischhöhe vor einem */
  function placeWorld() {
    if (!mini) { world.matrix.identity(); world.matrixWorldNeedsUpdate = true; return; }
    const c = content.getCenter(new THREE.Vector3()).setZ(content.min.z);
    world.matrix.makeTranslation(miniAnchor.x, miniAnchor.y, miniAnchor.z)
      .multiply(new THREE.Matrix4().makeRotationZ(miniYaw))
      .multiply(new THREE.Matrix4().makeScale(1 / mini, 1 / mini, 1 / mini))
      .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
    world.matrixWorldNeedsUpdate = true;
  }
  /** `keepAnchor` = nur Maßstab ändern, Modell bleibt stehen */
  function setMini(k: number, keepAnchor = false) {
    const was = mini;
    mini = k;
    if (k) {
      if (measure) toggleMeasure();
      noteMode = false; planMode = false; closePlan(); closeNote();
      if (rideFrom) { hooks.anim?.()?.ride?.(false); stopRide(false); }
      if (!keepAnchor || !was) {
        // Tischhöhe ≈ 85 cm unter den Augen, 70 cm vor einem; Länge der Anlage quer zum Blick
        const { at, h } = before(700, 850);
        miniAnchor = at.setZ(Math.max(rig.position.z + 300, h.z - 850));
        const f = new THREE.Vector2(at.x - h.x, at.y - h.y);
        const sz = content.getSize(new THREE.Vector3());
        miniYaw = Math.atan2(f.y, f.x) + (sz.x >= sz.y ? Math.PI / 2 : 0);
      }
    }
    closeInfo();
    placeWorld();
  }

  // ---------- 👥 Mehrere Personen (0.498) ----------
  if (hooks.people) { people = new VrPeople(hooks.people.sync, hooks.people.name); world.add(people.group); }
  const handPos = (i: Input): [number, number, number] | null => {
    if (!i.source) return null;
    const j = i.source.hand ? (i.hand.joints as Record<string, THREE.Object3D | undefined>)['wrist'] : i.grip;
    if (!j || j.visible === false) return null;
    const p = j.getWorldPosition(new THREE.Vector3());
    return [Math.round(p.x), Math.round(p.y), Math.round(p.z)];
  };
  const myPose = () => {
    const h = headPos();
    return { head: [Math.round(h.x), Math.round(h.y), Math.round(h.z), headYaw()] as [number, number, number, number], hands: inputs.map(handPos) };
  };
  function jumpToPerson() {
    const l = people?.list() ?? [];
    if (!l.length) return;
    personIdx = (personIdx + 1) % l.length;
    const p = l[personIdx]!;
    // 1,5 m vor die Person, mit Blick zu ihr
    const at = p.at.clone().add(new THREE.Vector3(Math.cos(p.yaw) * 1500, Math.sin(p.yaw) * 1500, 0));
    at.z = groundBelow(walkable, at.clone().setZ(p.at.z));
    const h = headPos();
    const want = Math.atan2(p.at.y - at.y, p.at.x - at.x);
    const q = new THREE.Quaternion().setFromAxisAngle(Z, want - headYaw());
    const off = rig.position.clone().sub(h).applyQuaternion(q);
    rig.position.set(h.x + off.x, h.y + off.y, rig.position.z);
    rig.quaternion.premultiply(q);
    rig.updateMatrixWorld(true);
    jumpTo(at);
    o.onStatus?.(`VR: bei ${p.name}`);
  }

  // ---------- ✋ Planen (0.496) ----------
  interface Grab { uid: string; uids: string[]; pivot: { x: number; y: number }; z: number; start: THREE.Vector3; d: THREE.Vector2; inp: Input }
  let grab: Grab | null = null;
  /** zuletzt bewegte Maschine (Tafel zum Drehen) */
  let planUid: string | null = null;
  const planPanel = new VrPanel(820, 330, 0.7, (g, p) => {
    const W = p.W, X = 40;
    panelBg(g, W, p.H, '#7c3aed');
    text(g, '✋ Maschine drehen', X, 80, 44, '#fff', true, W - 180);
    p.button({ id: 'close', x: W - 110, y: 24, w: 80, h: 70, label: '✕' });
    const bw = (W - 2 * X - 3 * 16) / 4;
    [['rot-l90', '⟲ 90°'], ['rot-l15', '⟲ 15°'], ['rot-r15', '⟳ 15°'], ['rot-r90', '⟳ 90°']].forEach(([id, label], i) =>
      p.button({ id: id!, x: X + i * (bw + 16), y: 120, w: bw, h: 100, label: label! }));
    text(g, 'Nachfolger in der Kette drehen mit. Am PC sofort sichtbar.', X, 280, 28, '#94a3b8', false, W - 2 * X);
  });
  planPanel.mesh.visible = false;
  scene.add(planPanel.mesh);
  function closePlan() { planPanel.mesh.visible = false; planUid = null; }
  /** Netze und Hüllquader der Maschinen sichtbar mitbewegen (VR-Szene ist eingebacken) */
  function applyVisual(uids: string[], m: THREE.Matrix4) {
    for (const u of uids) {
      for (const me of baked.owners.get(u) ?? []) { me.matrix.premultiply(m); me.matrixWorldNeedsUpdate = true; }
      const mb = machines.find((x) => x.uid === u);
      if (mb) mb.box.applyMatrix4(m);
    }
    if (info && uids.includes(info.uid)) closeInfo();
  }
  function grabAt(inp: Input): boolean {
    if (!hooks.plan) return false;
    inp.ctrl.getWorldPosition(origin);
    dir.set(0, 0, -1).transformDirection(inp.ctrl.matrixWorld);
    ray3.set(origin, dir);
    let best = Infinity, uid: string | null = null;
    const at = new THREE.Vector3();
    for (const m of machines) {
      if (vis.hidden.has(m.uid)) continue;
      const p = ray3.intersectBox(m.box, hitP);
      if (!p || m.box.containsPoint(origin)) continue;
      const d = p.distanceTo(origin);
      if (d < best) { best = d; uid = m.uid; at.copy(p); }
    }
    const pl = uid ? hooks.plan.place(uid) : null;
    if (!uid || !pl) return false;
    const uids = [uid, ...hooks.plan.followers(uid)];
    grab = { uid, uids, pivot: { x: pl.x, y: pl.y }, z: at.z, start: at.clone(), d: new THREE.Vector2(), inp };
    closePlan();
    return true;
  }
  const planeZ = new THREE.Plane(), onPlane = new THREE.Vector3();
  function dragStep() {
    const g = grab;
    if (!g) return;
    g.inp.ctrl.getWorldPosition(origin);
    dir.set(0, 0, -1).transformDirection(g.inp.ctrl.matrixWorld);
    planeZ.set(Z, -g.z);
    ray3.set(origin, dir);
    if (!ray3.intersectPlane(planeZ, onPlane)) return;
    // nicht weiter als 40 m auf einmal (flacher Strahl Richtung Horizont)
    const dx = snapGrid(THREE.MathUtils.clamp(onPlane.x - g.start.x, -40_000, 40_000));
    const dy = snapGrid(THREE.MathUtils.clamp(onPlane.y - g.start.y, -40_000, 40_000));
    if (dx === g.d.x && dy === g.d.y) return;
    applyVisual(g.uids, new THREE.Matrix4().makeTranslation(dx - g.d.x, dy - g.d.y, 0));
    g.d.set(dx, dy);
  }
  function drop() {
    const g = grab;
    grab = null;
    if (!g) return;
    if (g.d.x || g.d.y) hooks.plan?.move(g.uid, g.d.x, g.d.y, 0);
    planUid = g.uid;
    const { at, h, side } = before(1000, 250);
    at.addScaledVector(side, 450);
    faceHead(planPanel.mesh, at, h);
    planPanel.mesh.visible = true;
    planPanel.redraw();
  }
  function planAction(id: string) {
    if (id === 'close') { closePlan(); return; }
    const deg = ({ 'rot-l90': 90, 'rot-l15': 15, 'rot-r15': -15, 'rot-r90': -90 } as Record<string, number>)[id];
    const uid = planUid;
    const pl = uid ? hooks.plan?.place(uid) : null;
    if (!deg || !uid || !pl || !hooks.plan) return;
    applyVisual([uid, ...hooks.plan.followers(uid)], planMatrix(0, 0, deg, pl));
    hooks.plan.move(uid, 0, 0, deg);
  }

  // ---------- ⚙ Animation-Einstellungen (0.495) ----------
  const simPanel = new VrPanel(820, 760, 0.7, (g, p) => {
    const a = hooks.anim?.() ?? null;
    const rows = a?.settings?.() ?? [];
    const W = p.W, X = 40;
    panelBg(g, W, p.H, '#64748b');
    text(g, '⚙ Animation – Einstellungen', X, 84, 46, '#fff', true, W - 180);
    p.button({ id: 'close', x: W - 110, y: 28, w: 80, h: 70, label: '✕' });
    if (!rows.length) { text(g, 'Erst die Animation laden (🎬 ▸ ▶)', X, 190, 34, '#94a3b8'); return; }
    rows.forEach((r, i) => {
      const y = 140 + i * 118;
      text(g, r.label, X, y + 60, 36, '#cbd5e1', false, 300);
      p.button({ id: `dec-${r.k}`, x: 360, y, w: 100, h: 90, label: '−' });
      text(g, r.value, 480, y + 62, 38, '#fff', true, 210);
      p.button({ id: `inc-${r.k}`, x: W - X - 100, y, w: 100, h: 90, label: '+' });
    });
  });
  simPanel.mesh.visible = false;
  scene.add(simPanel.mesh);
  function toggleSim(force?: boolean) {
    const on = force ?? !simPanel.mesh.visible;
    simPanel.mesh.visible = on;
    if (!on) return;
    const { at, h, side } = before(1100, 150);
    at.addScaledVector(side, -500);
    faceHead(simPanel.mesh, at, h);
    simPanel.redraw();
  }
  function simAction(id: string) {
    const a = hooks.anim?.() ?? null;
    if (id === 'close') { toggleSim(false); return; }
    const m = /^(inc|dec)-(.+)$/.exec(id);
    if (m && a?.nudge) a.nudge(m[2]!, m[1] === 'inc' ? 1 : -1);
    simPanel.redraw();
    // Eingabe läuft über das Feld am Bildschirm – Wert kommt einen Augenblick später
    setTimeout(() => simPanel.redraw(), 120);
  }

  // ---------- 📝 Notizen (0.494) ----------
  const pins = new NotePins();
  world.add(pins.group);
  let pinTick = 1;
  function closeNote() { notePanel?.dispose(); notePanel = null; }
  /** `edit` = vorhandene Notiz bearbeiten (Schild angetippt) */
  function openNote(at: THREE.Vector3, edit: VrNote | null = null) {
    closeNote();
    const np = new NotePanel(at, (id) => {
      if (id === 'close') closeNote();
      else if (id === 'save') void saveNote(np);
      else if (id === 'hide' && np.edit) void changeNote(np, { hidden: !np.edit.hidden }, np.edit.hidden ? 'eingeblendet' : 'ausgeblendet');
      else if (id === 'del' && np.edit) void changeNote(np, null, 'gelöscht');
    }, edit);
    const { at: p, h } = before(1100, 150);
    faceHead(np.mesh, p, h);
    scene.add(np.mesh);
    notePanel = np;
  }
  /** 0.501: Notiz-Schild angetippt → Tafel zum Bearbeiten (im Lesemodus nichts) */
  function editNote(id: string) {
    const n = hooks.notes?.().find((x) => x.id === id);
    if (!n || !hooks.updateNote) return;
    openNote(new THREE.Vector3(n.at[0], n.at[1], n.at[2]), n);
  }
  async function changeNote(np: NotePanel, patch: { hidden: boolean } | null, what: string) {
    const n = np.edit;
    if (!n || np.saving) return;
    np.saving = true;
    np.panel.redraw();
    try {
      if (patch) await hooks.updateNote?.(n.id, patch);
      else await hooks.deleteNote?.(n.id);
      o.onStatus?.(`VR: Notiz ${what}`, 'ok');
      pinTick = 1;
      if (notePanel === np) closeNote();
    } catch (e) {
      np.saving = false;
      np.panel.redraw();
      o.onStatus?.(`VR: Notiz nicht geändert – ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }
  async function saveNote(np: NotePanel) {
    if (np.saving || !(np.edit ? hooks.updateNote : hooks.addNote)) return;
    np.saving = true;
    np.panel.redraw();
    const d = np.draft;
    try {
      const photo = d.photo ? await vrSnapshot(renderer, scene, cam, [np.mesh, radial.mesh, menu.mesh, wristBtn.mesh, marker, hint, ...(info ? [info.mesh] : [])]) : null;
      if (np.edit) await hooks.updateNote!(np.edit.id, { tag: d.tag, text: d.text.trim(), ...(photo ? { photo } : {}) });
      else await hooks.addNote!({ at: [Math.round(d.at.x), Math.round(d.at.y), Math.round(d.at.z)], tag: d.tag, text: d.text.trim(), photo });
      pinTick = 1;
      o.onStatus?.('VR: Notiz gespeichert', 'ok');
      if (notePanel === np) closeNote();
    } catch (e) {
      np.saving = false;
      np.panel.redraw();
      o.onStatus?.(`VR: Notiz nicht gespeichert – ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }

  // ---------- 🚩 Rundgang (0.491): Stationen merken und der Reihe nach anspringen ----------
  /** Blickrichtung waagrecht (Winkel in der Anlage, 0 = +X) */
  function headYaw(): number {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    return Math.atan2(f.y, f.x);
  }
  function addStation() {
    const h = headPos();
    const st = stations();
    const id = `st${Date.now().toString(36)}`;
    const list = [...st, { id, name: `Station ${st.length + 1}`, at: [Math.round(h.x), Math.round(h.y), Math.round(rig.position.z)] as [number, number, number], yaw: headYaw() }];
    hooks.saveTour?.(list);
    tourIdx = list.length - 1;
    o.onStatus?.(`VR: Station ${list.length} gemerkt`, 'ok');
  }
  function delStation() {
    const st = stations();
    if (!st.length) return;
    const i = tourIdx >= 0 && tourIdx < st.length ? tourIdx : st.length - 1;
    const list = st.filter((_, k) => k !== i).map((x, k) => (/^Station \d+$/.test(x.name) ? { ...x, name: `Station ${k + 1}` } : x));
    hooks.saveTour?.(list);
    tourIdx = Math.min(i, list.length - 1);
  }
  function goStation(d: 1 | -1) {
    const st = stations();
    if (!st.length) return;
    tourIdx = tourIdx < 0 ? (d > 0 ? 0 : st.length - 1) : (tourIdx + d + st.length) % st.length;
    const s0 = st[tourIdx]!;
    // erst um den Kopf drehen (Blick wie gemerkt), dann hinspringen
    const h = headPos();
    const q = new THREE.Quaternion().setFromAxisAngle(Z, s0.yaw - headYaw());
    const off = rig.position.clone().sub(h).applyQuaternion(q);
    rig.position.set(h.x + off.x, h.y + off.y, rig.position.z);
    rig.quaternion.premultiply(q);
    rig.updateMatrixWorld(true);
    jumpTo(new THREE.Vector3(s0.at[0], s0.at[1], s0.at[2]));
  }

  // 🧍 Mensch 1,80 m als Maßstab (1,5 m vor einem, schaut her)
  function toggleHuman() {
    if (human) { human.removeFromParent(); human.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); }); human = null; return; }
    const { at, h } = before(1500, 0);
    at.z = rig.position.z;
    human = makeHuman();
    human.position.copy(at);
    human.rotation.z = Math.atan2(h.x - at.x, -(h.y - at.y)) + Math.PI;
    scene.add(human);
  }
  // 0.500 (Basti): beim Messen schwebt unten im Blick eine Anzeige mit dem Maß (groß) und „Messen beenden“
  const measureHud = new VrPanel(760, 300, 0.6, (g, p) => {
    const W = p.W, X = 30;
    panelBg(g, W, p.H, '#eab308');
    const c = measure?.current() ?? null;
    const sel = measure?.selected ?? null;
    if (sel) text(g, `Maß ${sel.no}${sel.hidden ? ' (ausgeblendet)' : ''}`, W - X - 300, 50, 30, '#22d3ee', true, 300);
    if (c) {
      text(g, fmtMm(c.a.distanceTo(c.b)), X, 92, 72, '#fff', true, W - 2 * X);
      const dx = Math.abs(c.b.x - c.a.x), dy = Math.abs(c.b.y - c.a.y), dz = Math.abs(c.b.z - c.a.z);
      text(g, `X ${Math.round(dx).toLocaleString('de-DE')}   Y ${Math.round(dy).toLocaleString('de-DE')}   Z ${Math.round(dz).toLocaleString('de-DE')}`, X, 146, 36, '#cbd5e1', false, W - 2 * X);
    } else text(g, measure?.started ? 'Zweiten Punkt anpeilen + Pinch' : 'Ersten Punkt anpeilen + Pinch', X, 100, 40, '#e5e7eb', true, W - 2 * X);
    if (sel) {
      // 0.501: ausgewähltes Maß (Schild angepinnt) – aus-/einblenden, löschen, fertig
      const bw = (W - 2 * X - 2 * 16) / 3;
      p.button({ id: 'm-hide', x: X, y: 186, w: bw, h: 90, label: sel.hidden ? '👁 einblenden' : '🚫 ausblenden', tone: '#ca8a04' });
      p.button({ id: 'm-del', x: X + bw + 16, y: 186, w: bw, h: 90, label: '🗑 löschen', tone: '#dc2626' });
      p.button({ id: 'm-desel', x: X + 2 * (bw + 16), y: 186, w: bw, h: 90, label: '✔ fertig', on: true, tone: '#16a34a' });
      return;
    }
    if (!c?.live && measure?.count) text(g, 'Schild antippen (Pinch) = Maß auswählen', X, 172, 26, '#94a3b8', false, W - 2 * X);
    p.button({ id: 'm-undo', x: X, y: 186, w: 300, h: 90, label: '↩ letztes Maß weg', off: !measure?.count && !measure?.started });
    p.button({ id: 'm-end', x: W - X - 380, y: 186, w: 380, h: 90, label: '✕ Messen beenden', on: true, tone: '#dc2626' });
  });
  measureHud.mesh.visible = false;
  scene.add(measureHud.mesh);
  scene.add(measures.group);
  let hudTick = 0;
  function measureHudStep(dt: number) {
    measureHud.mesh.visible = !!measure;
    if (!measure) return;
    // 70 cm vor einem, 40 cm unter den Augen – bleibt beim Umsehen mit
    const { at, h } = before(700, 400);
    faceHead(measureHud.mesh, at, h);
    if ((hudTick += dt) > 0.1) { hudTick = 0; measureHud.redraw(); }
  }
  function toggleMeasure() {
    if (measure) { measure.active = false; measure = null; return; }
    measures.active = true;
    measures.showAll = true;
    measure = measures;
    closeInfo();
  }
  // ---------- 📋 Positionen (0.502) ----------
  function togglePositions(on = !posPanel?.mesh.visible) {
    if (!on) { if (posPanel) posPanel.mesh.visible = false; return; }
    if (!posPanel) {
      posPanel = new PositionsPanel(() => hooks.positions?.() ?? { areas: [], items: [] }, vis, () => [...layerObjs.keys()], () => togglePositions(false));
      scene.add(posPanel.mesh);
    }
    posPanel.panel.redraw();
    posPanel.mesh.visible = true;
    const { at, h, side } = before(1100, 150);
    at.addScaledVector(side, -250);
    faceHead(posPanel.mesh, at, h);
  }
  // ---------- 🧊 Vorschau-Würfel (0.502) ----------
  function toggleCube() {
    if (cube?.group.visible) { cube.group.visible = false; return; }
    if (!cube) { cube = new ViewCube(bakedMeshes, content); scene.add(cube.group); }
    const { at, h } = before(550, 250);
    cube.group.position.copy(at);
    // Würfel nicht gedreht: Seiten = Richtungen in der Anlage
    cube.group.quaternion.identity();
    cube.group.visible = true;
    cube.step(h);
  }
  /** von einer Seite auf die Anlage schauen (wie Station anspringen: erst drehen, dann hin) */
  function cubeJump(f: CubeFace) {
    const v = cube?.view(f);
    if (!v) return;
    if (rideFrom) { hooks.anim?.()?.ride?.(false); stopRide(false); }
    const h = headPos();
    const q = new THREE.Quaternion().setFromAxisAngle(Z, v.yaw - headYaw());
    const off = rig.position.clone().sub(h).applyQuaternion(q);
    rig.position.set(h.x + off.x, h.y + off.y, rig.position.z);
    rig.quaternion.premultiply(q);
    rig.updateMatrixWorld(true);
    const h2 = headPos();
    rig.position.x += v.at.x - h2.x;
    rig.position.y += v.at.y - h2.y;
    rig.position.z = v.at.z;
    closeInfo();
    flash();
    if (cube) {
      // Würfel kommt mit (bleibt vor einem)
      const b = before(550, 250);
      cube.group.position.copy(b.at);
    }
  }
  function jumpHome() {
    const h = headPos();
    rig.position.x += o.start.at.x - h.x;
    rig.position.y += o.start.at.y - h.y;
    rig.position.z = o.start.at.z;
    closeInfo();
    flash();
  }

  // kurzes Abdunkeln beim Springen/Drehen (angenehmer für den Magen)
  const fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false }));
  fade.renderOrder = 20;
  fade.visible = false;
  cam.add(fade);
  let fadeT = 0;
  const flash = () => { fadeT = 0.22; };

  // Hinweis-Tafel vor dem Startpunkt (2 m vor dem Rig, Augenhöhe)
  const hint = makeHint();
  scene.add(hint);
  {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(rig.quaternion).setZ(0).normalize();
    const h = rig.position.clone().setZ(rig.position.z + 1600);
    faceHead(hint, h.clone().addScaledVector(fwd, 2000).setZ(rig.position.z + 1500), h);
  }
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
    /** zeigt auf diese Maschine (Pinch loslassen = Infotafel) */
    machine: string | null;
    /** zeigt auf diesen Knopf einer Tafel */
    over: { panel: VrPanel; id: string | null } | null;
    /** Pinch begann auf diesem Knopf */
    pressing: { panel: VrPanel; id: string } | null;
    ray: THREE.Line;
    swipe: SwipeDetector;
    stick: StickTurn;
    menuBtn: boolean;
    /** 0.490: Pinch hat einen Messpunkt gesetzt */
    measured: boolean;
    /** 0.502: zeigt auf diese Seite des Vorschau-Würfels */
    cube: CubeFace | null;
    off: (() => void)[];
  }
  const inputs: Input[] = [];
  if (import.meta.env.DEV) (window as unknown as { __vrDbg?: unknown }).__vrDbg = { rig, inputs, get radialOpen() { return radial.mesh.visible; }, get info() { return !!info; } };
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
    const inp: Input = { ctrl, grip, hand, source: null, aiming: false, target: null, machine: null, over: null, pressing: null, ray, swipe: new SwipeDetector(), stick: new StickTurn(), menuBtn: false, measured: false, cube: null, off: [] };
    const on = <K extends string>(t: THREE.Object3D, type: K, fn: (e: { data?: XRInputSource }) => void) => {
      const f = ((e: { data?: XRInputSource }) => safe(`Hand ${type}`, () => fn(e))) as unknown as THREE.EventListener<object, string, THREE.Object3D>;
      (t as unknown as THREE.EventDispatcher).addEventListener(type as never, f as never);
      inp.off.push(() => (t as unknown as THREE.EventDispatcher).removeEventListener(type as never, f as never));
    };
    on(ctrl, 'connected', (e) => { inp.source = e.data ?? null; ray.visible = true; pad.visible = !e.data?.hand; });
    on(ctrl, 'disconnected', () => { inp.source = null; inp.aiming = false; inp.pressing = null; ray.visible = false; pad.visible = false; });
    // Pinch (Hand) bzw. Abzug (Controller): auf Knopf = drücken; sonst halten = zielen, loslassen = springen/Infos
    on(ctrl, 'selectstart', () => {
      if (inp.over?.id) { inp.pressing = { panel: inp.over.panel, id: inp.over.id }; return; }
      // 0.504 (Basti): auf die Tafel, aber kein Knopf (z. B. Mitte des Rings) → Tafel greifen und verschieben
      if (inp.over) { startPanelDrag(inp, inp.over.panel); return; }
      // 0.502: Vorschau-Würfel – Seite antippen = Ansicht von dort
      if (inp.cube) { cubeJump(inp.cube); inp.measured = true; return; }
      // 0.490: im Messmodus setzt Pinch einen Messpunkt (kein Springen)
      if (measure) { measure.click(); inp.measured = true; return; }
      // 0.496: Planen – Maschine greifen
      if (planMode) { if (grabAt(inp)) inp.measured = true; else inp.measured = true; return; }
      // 0.494: Notiz-Modus – Stelle anpeilen, Tafel öffnet sich
      if (noteMode) {
        inp.ctrl.getWorldPosition(origin);
        dir.set(0, 0, -1).transformDirection(inp.ctrl.matrixWorld);
        const hit = firstHit(walkable, origin, dir, 60_000);
        if (hit) openNote(hit.point);
        inp.measured = true;
        return;
      }
      inp.aiming = true;
    });
    on(ctrl, 'selectend', () => {
      if (panelDrag?.inp === inp) { panelDrag = null; return; }
      if (inp.measured) { inp.measured = false; if (grab?.inp === inp) drop(); return; }
      if (inp.pressing) {
        const p = inp.pressing;
        inp.pressing = null;
        if (inp.over?.panel === p.panel && inp.over.id === p.id) press(p.panel, p.id);
        return;
      }
      // 0.499 (Basti): links Pinch = Maschinen-Daten ein, nächster Pinch = wieder aus
      // 0.505: erst zurücksetzen, dann handeln – ein Fehler beim Handeln lässt die Hand nicht im Zielen hängen
      const aiming = inp.aiming, target = inp.target, machine = inp.machine;
      inp.aiming = false;
      inp.target = null;
      inp.machine = null;
      if (aiming && inp.source?.handedness === 'left' && !mini) { if (info) closeInfo(); else if (machine) showInfo(machine); }
      else if (aiming && machine) showInfo(machine);
      else if (aiming && target) jumpTo(target.at);
    });
    inputs.push(inp);
  }

  function press(panel: VrPanel, id: string) {
    if (panel === errPanel) { errPanel.mesh.visible = false; return; }
    if (panel === wristBtn) { toggleRadial(); wristBtn.redraw(); }
    else if (panel === radial) radialAction(id);
    else if (panel === rideBtn) endRide();
    else if (panel === measureHud) {
      if (id === 'm-end') toggleMeasure();
      else if (id === 'm-undo') measure?.undo();
      else if (id === 'm-hide') measure?.toggleHidden();
      else if (id === 'm-del') measure?.deleteSelected();
      else if (id === 'm-desel') measure?.deselect();
      measureHud.redraw();
    }
    else if (panel === menu) menuAction(id);
    else if (panel === simPanel) simAction(id);
    else if (panel === planPanel) planAction(id);
    else if (info && panel === info.panel) info.press(id);
    else if (notePanel && panel === notePanel.panel) notePanel.press(id);
    else if (posPanel && panel === posPanel.panel) posPanel.press(id);
    else if (id.startsWith('note:')) editNote(id.slice(5));
  }

  function jumpTo(p: THREE.Vector3) {
    if (rideFrom) { hooks.anim?.()?.ride?.(false); stopRide(false); }
    const h = headPos();
    rig.position.x += p.x - h.x;
    rig.position.y += p.y - h.y;
    rig.position.z = p.z; // 0.484: auch auf Sägeboden, Stege, Treppen
    closeInfo();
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

  /** ☰ schwebt über dem linken Handgelenk (Hand) bzw. am linken Controller */
  let wristOwner: Input | null = null;
  const wp = new THREE.Vector3();
  function placeWristButton() {
    wristOwner = inputs.find((i) => i.source?.handedness === 'left') ?? null;
    const src = wristOwner?.source;
    let ok = false;
    // 0.503 (Basti): mit Händen kein ☰ mehr am Handgelenk – Ring nur über die Buch-Geste (Controller: ☰ / Taste X)
    if (wristOwner && src && !src.hand) {
      const j = src.hand ? (wristOwner.hand.joints as Record<string, THREE.Object3D | undefined>)['wrist'] : wristOwner.grip;
      if (j && j.visible !== false) { j.getWorldPosition(wp); ok = true; }
    }
    wristBtn.mesh.visible = ok;
    if (!ok) return;
    wp.z += 70; // 7 cm über dem Handgelenk
    faceHead(wristBtn.mesh, wp, headPos());
  }

  /**
   * 0.503 (Basti): Buch-Geste. Handflächen zusammen (wie beten), dann wie ein Buch aufklappen (Handflächen nach oben)
   * → der Ring erscheint frei im Raum über den Händen und bleibt dort stehen. Knöpfe mit dem Zeigefinger antippen.
   * Buch wieder zuklappen (Handflächen zusammen) → Ring zu.
   */
  const palmA = new THREE.Vector3(), palmB = new THREE.Vector3(), nrm = new THREE.Vector3();
  const palmUp = (j: THREE.Object3D) => nrm.set(0, -1, 0).applyQuaternion(j.quaternion).y; // −Y = aus der Handfläche, Raum der Brille: Y oben
  function placeRadial(t: number) {
    const hs = inputs.filter((i) => i.source?.hand);
    if (hs.length !== 2) { fold.push(t, null); return; }
    const ja = (hs[0]!.hand.joints as Record<string, THREE.Object3D | undefined>)['middle-finger-metacarpal'];
    const jb = (hs[1]!.hand.joints as Record<string, THREE.Object3D | undefined>)['middle-finger-metacarpal'];
    if (!ja?.visible || !jb?.visible) { fold.push(t, null); return; }
    const dist = ja.position.distanceTo(jb.position);
    if (dist < 0.2) handsTogetherAt = t;
    const ev = fold.push(t, { dist, upA: palmUp(ja), upB: palmUp(jb) });
    if (ev === 'open') {
      ja.getWorldPosition(palmA); jb.getWorldPosition(palmB);
      const mid = palmA.add(palmB).multiplyScalar(0.5);
      // Mitte des Rings 20 cm über den Händen, 5 cm weiter vorn – mit dem Finger gut erreichbar
      const h = headPos();
      const f = new THREE.Vector3(mid.x - h.x, mid.y - h.y, 0);
      if (f.lengthSq() > 1) mid.addScaledVector(f.normalize(), 50);
      mid.z += 200;
      faceHead(radial.mesh, mid, h);
      showRadial(true);
    } else if (ev === 'close') showRadial(false);
  }

  /** 0.504 (Basti): Tafel (Ring, Positionen, Infotafel …) verschieben – leere Stelle pinchen und ziehen */
  let panelDrag: { inp: Input; panel: VrPanel; dist: number; off: THREE.Vector3 } | null = null;
  function startPanelDrag(inp: Input, panel: VrPanel) {
    // Tafeln, die dem Blick folgen, lassen sich nicht verschieben
    if (panel === measureHud || panel === rideBtn || panel === wristBtn) return;
    inp.ctrl.getWorldPosition(origin);
    dir.set(0, 0, -1).transformDirection(inp.ctrl.matrixWorld);
    const h = panel.hit(origin, dir);
    if (!h) return;
    const at = origin.clone().addScaledVector(dir, h.dist);
    panelDrag = { inp, panel, dist: h.dist, off: panel.mesh.position.clone().sub(at) };
  }
  function panelDragStep() {
    const d = panelDrag;
    if (!d) return;
    if (!d.panel.mesh.visible || !d.inp.source) { panelDrag = null; return; }
    d.inp.ctrl.getWorldPosition(origin);
    dir.set(0, 0, -1).transformDirection(d.inp.ctrl.matrixWorld);
    const at = origin.clone().addScaledVector(dir, d.dist).add(d.off);
    faceHead(d.panel.mesh, at, headPos());
  }

  /** 0.503: Antippen mit der Zeigefingerspitze – Knopf drücken, wenn der Finger die Tafel berührt */
  const tip = new THREE.Vector3();
  const pokes = new Map<Input, { panel: VrPanel; id: string | null; down: boolean }>();
  function pokeStep(panels: VrPanel[], hovers: Map<VrPanel, string | null>) {
    for (const inp of inputs) {
      const j = inp.source?.hand ? (inp.hand.joints as Record<string, THREE.Object3D | undefined>)['index-finger-tip'] : undefined;
      if (!j?.visible) { pokes.delete(inp); continue; }
      j.getWorldPosition(tip);
      let best: { panel: VrPanel; id: string | null; depth: number } | null = null;
      for (const p of panels) {
        if (p === wristBtn) continue;
        const h = p.touch(tip);
        // vor der Tafel (bis 6 cm) oder leicht durchgedrückt (bis 4 cm)
        if (h && h.depth < 60 && h.depth > -40 && (!best || Math.abs(h.depth) < Math.abs(best.depth))) best = { panel: p, id: h.id, depth: h.depth };
      }
      const prev = pokes.get(inp);
      if (!best) { pokes.delete(inp); continue; }
      if (best.id) hovers.set(best.panel, best.id);
      const touching = best.depth < 12;
      // drücken beim Berühren; erst wieder, wenn der Finger 2,5 cm zurück war
      if (touching && !(prev?.down) && best.id) press(best.panel, best.id);
      pokes.set(inp, { panel: best.panel, id: best.id, down: touching || (!!prev?.down && best.depth < 25) });
    }
  }

  // 0.505: Fehler in der Brille sichtbar machen (rote Tafel, einmal je Stelle) statt still alles anzuhalten
  const errSeen = new Set<string>();
  let errText = '';
  const errPanel = new VrPanel(900, 260, 0.6, (g, p) => {
    panelBg(g, p.W, p.H, '#dc2626');
    text(g, '⚠ Fehler in der VR – bitte Foto an Claude', 30, 70, 38, '#fca5a5', true, p.W - 160);
    p.button({ id: 'close', x: p.W - 110, y: 20, w: 80, h: 70, label: '✕' });
    const words = (errText || '').split(' ');
    let line = '', y = 130;
    g.font = '28px system-ui, sans-serif';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > p.W - 60 && line) { text(g, line, 30, y, 28, '#fff'); line = w; y += 36; if (y > 240) break; } else line = t;
    }
    if (y <= 240) text(g, line, 30, y, 28, '#fff');
  });
  errPanel.mesh.visible = false;
  scene.add(errPanel.mesh);
  function vrError(where: string, e: unknown) {
    const msg = e instanceof Error ? `${e.message} @ ${(e.stack ?? '').split('\n')[1]?.trim() ?? ''}` : String(e);
    const key = `${where}|${msg}`;
    if (errSeen.has(key)) return;
    errSeen.add(key);
    console.error('VR', where, e);
    errText = `${where}: ${msg}`;
    errPanel.redraw();
    const { at, h } = before(1300, -150);
    faceHead(errPanel.mesh, at, h);
    errPanel.mesh.visible = true;
    o.onStatus?.(`VR-Fehler (${where}): ${msg}`, 'err');
  }
  function safe(where: string, fn: () => void) { try { fn(); } catch (e) { vrError(where, e); } }

  const origin = new THREE.Vector3(), dir = new THREE.Vector3(), right = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const ray3 = new THREE.Ray(), hitP = new THREE.Vector3();
  let menuTick = 0;
  let curLive: THREE.Object3D | null = null;
  const update = (time: number, dt: number) => {
    // 0.505: jeder Schritt für sich – ein Fehler in einem Zusatz (Animation, Notizen …) legt nicht die Hände lahm
    safe('Animation', () => {
      // Animation live: Ebene in die VR-Szene hängen und weiterrechnen
      const live = o.live?.() ?? null;
      if (curLive && curLive !== live && curLive.parent === world) world.remove(curLive);
      curLive = live;
      if (live && live.parent !== world) world.add(live);
      o.onFrame?.(dt);
      rideStep(dt);
    });
    safe('Messen', () => measureHudStep(dt));
    safe('Planen', () => { dragStep(); panelDragStep(); });
    safe('Personen', () => { if (people && !mini) people.tick(time / 1000, dt, myPose(), headPos()); });
    safe('Notizen/Maße', () => {
      if ((pinTick += dt) > 1) { pinTick = 0; pins.sync(hooks.notes?.() ?? [], { shown: notesShown, editing: noteMode }); measures.sync(hooks.measures?.() ?? []); }
      measures.group.visible = !mini;
      pins.face(headPos());
    });
    safe('Würfel', () => { if (cube) { if (mini) cube.group.visible = false; cube.step(headPos()); } });
    safe('Menü', () => { if ((menuOpen || radial.mesh.visible) && (menuTick += dt) > 0.5) { menuTick = 0; if (menuOpen) menu.redraw(); if (radial.mesh.visible) radial.redraw(); } });

    right.set(1, 0, 0).applyQuaternion(cam.quaternion); // Blick-Rechts im Raum der Brille (Y oben)
    const rl = Math.hypot(right.x, right.z) || 1;
    marker.visible = false;
    pickHelper.visible = false;
    safe('☰', placeWristButton);
    safe('Buch-Geste', () => placeRadial(time / 1000));
    const hovers = new Map<VrPanel, string | null>();
    let mAim: { o: THREE.Vector3; d: THREE.Vector3; right: boolean } | null = null;
    cubeHover = null;
    const panels = [errPanel, wristBtn, radial, rideBtn, measureHud, menu, simPanel, planPanel, info?.panel, notePanel?.panel, posPanel?.panel, ...(hooks.updateNote && !mini && !planMode && !measure ? pins.boards : [])].filter((p): p is VrPanel => !!p && p.mesh.visible);
    for (const inp of inputs) {
      const src = inp.source;
      inp.over = null;
      if (!src) continue;
      inp.ctrl.getWorldPosition(origin);
      dir.set(0, 0, -1).transformDirection(inp.ctrl.matrixWorld);
      const rayMat = inp.ray.material as THREE.LineBasicMaterial;
      // 1. Tafeln (Menü, Infotafel, ☰) gehen vor
      if (!inp.aiming) {
        let best: { panel: VrPanel; id: string | null; dist: number } | null = null;
        for (const p of panels) {
          // die eigene Hand zeigt nicht auf ihren eigenen ☰-Knopf
          if (p === wristBtn && wristOwner === inp) continue;
          const h = p.hit(origin, dir);
          if (h && (!best || h.dist < best.dist)) best = { panel: p, id: h.id, dist: h.dist };
        }
        // 0.502: Vorschau-Würfel (nur wenn keine Tafel näher ist)
        inp.cube = null;
        if (cube?.group.visible) {
          const ch = cube.hit(new THREE.Ray(origin, dir));
          if (ch && (!best || ch.dist < best.dist)) {
            best = null;
            inp.cube = ch.face;
            cubeHover = ch.face;
            inp.ray.scale.z = ch.dist / RIG_SCALE;
            rayMat.color.setHex(0x22d3ee);
            rayMat.opacity = 0.9;
          }
        }
        if (best) {
          inp.over = { panel: best.panel, id: best.id };
          if (best.id) hovers.set(best.panel, best.id);
          inp.ray.scale.z = best.dist / RIG_SCALE;
          rayMat.color.setHex(best.id ? 0xa855f7 : 0xffffff);
          rayMat.opacity = 0.9;
        }
      }
      // 0.490: Messmodus – die rechte Hand (sonst die andere) zielt auf Messpunkte
      if (noteMode && !inp.over && !measure) { rayMat.color.setHex(0x0ea5e9); rayMat.opacity = 0.9; }
      if (planMode && !inp.over) { rayMat.color.setHex(grab?.inp === inp ? 0xa855f7 : 0xc4b5fd); rayMat.opacity = 0.9; }
      if (measure && !inp.over) {
        const r = src.handedness === 'right';
        if (!mAim || (r && !mAim.right)) mAim = { o: origin.clone(), d: dir.clone(), right: r };
        rayMat.color.setHex(0xfacc15);
        rayMat.opacity = 0.9;
      }
      // 2. Ziel suchen: Maschine (→ Infos) oder begehbare Fläche (→ springen)
      if (inp.aiming) {
        const h = headPos();
        // 0.491 (Basti): rechts = nur navigieren (durch Maschinen durch), links = Maschinen-Infos
        const left = src.handedness === 'left';
        // 0.499 (Basti): rechts = bewegen, links = nur Maschinen-Daten (kein Springen)
        inp.target = mini || left ? null : findTarget(walkThrough, origin, dir, h, MAX_JUMP);
        inp.machine = null;
        const surf = inp.target ? origin.distanceTo(inp.target.at) : Infinity;
        if ((left || mini) && hooks.info && machines.length) {
          ray3.set(origin, dir);
          if (mini) ray3.applyMatrix4(new THREE.Matrix4().copy(world.matrixWorld).invert()); // Strahl ins Modell
          let best = Infinity;
          for (const m of machines) {
            if (vis.hidden.has(m.uid)) continue;
            const p = ray3.intersectBox(m.box, hitP);
            if (!p) continue;
            const d = p.distanceTo(origin);
            // Kopf steht in der Maschine (z. B. auf dem Rand) → nicht wählen
            if (d < best && d < surf + 1 && !m.box.containsPoint(origin)) { best = d; inp.machine = m.uid; pickBox.copy(m.box); }
          }
        }
        if (inp.machine) {
          pickHelper.visible = true;
          inp.ray.scale.z = (Number.isFinite(surf) ? Math.min(surf, origin.distanceTo(pickBox.getCenter(hitP))) : origin.distanceTo(pickBox.getCenter(hitP))) / RIG_SCALE;
          if (mini) inp.ray.scale.z = 1.5; // Miniatur: Abstand im Modell passt nicht zum Raum
        } else if (inp.target) {
          marker.position.set(inp.target.at.x, inp.target.at.y, inp.target.at.z + 5);
          (marker.material as THREE.MeshBasicMaterial).color.setHex(inp.target.up ? 0x3b82f6 : 0x22c55e);
          marker.visible = true;
          inp.ray.scale.z = surf / RIG_SCALE;
        } else inp.ray.scale.z = 3;
        rayMat.color.setHex(inp.machine ? 0x22d3ee : inp.target ? (inp.target.up ? 0x3b82f6 : 0x22c55e) : 0xef4444);
        rayMat.opacity = 0.9;
      } else if (!inp.over && (measure || noteMode || planMode)) {
        inp.ray.scale.z = 3; // Messstrahl (Farbe oben gesetzt)
      } else if (!inp.over) {
        inp.ray.scale.z = 0.6;
        rayMat.color.setHex(0xffffff);
        rayMat.opacity = 0.45;
      }
      // Controller: Stick = 45° drehen, Taste X (links) = Menü
      const gp = src.gamepad;
      const ax = gp?.axes;
      if (ax && ax.length) {
        const x = ax.length >= 4 ? ax[2] : ax[0];
        const s = inp.stick.push(x);
        if (s) turn(s);
      }
      if (gp && !src.hand) {
        const b = !!gp.buttons[4]?.pressed;
        if (b && !inp.menuBtn && src.handedness === 'left') { toggleRadial(); wristBtn.redraw(); }
        inp.menuBtn = b;
      }
      // Hand: Wischen = 45° drehen (nicht beim Zeigen auf eine Tafel)
      if (src.hand) {
        const j = (inp.hand.joints as Record<string, THREE.Object3D | undefined>)['wrist'];
        if (j?.visible) {
          wrist.copy(j.position);
          const pinching = inp.aiming || !!inp.pressing || !!(inp.hand as unknown as { inputState?: { pinching: boolean } }).inputState?.pinching;
          const s = inp.swipe.push({ t: time / 1000, x: wrist.x, y: wrist.y, z: wrist.z }, right.x / rl, right.z / rl, pinching);
          // 0.499: nicht beim Auf-/Zufalten des Rings (Hände gehen dabei schnell auseinander)
          if (s && !inp.over && time / 1000 - handsTogetherAt > 1.5) turn(s);
        }
      }
    }
    if (measure) measure.aim(mAim?.o ?? null, mAim?.d ?? null, headPos());
    else if (!mini && measures.count) measures.aim(null, null, headPos());
    safe('Antippen', () => pokeStep(panels, hovers)); // 0.503: Antippen mit dem Finger
    for (const p of [errPanel, wristBtn, radial, rideBtn, measureHud, menu, simPanel, planPanel, info?.panel, notePanel?.panel, posPanel?.panel, ...pins.boards]) if (p) p.setHover(hovers.get(p) ?? null);
    cube?.setHover(cubeHover);
    if (fadeT > 0) {
      fadeT = Math.max(0, fadeT - dt);
      fade.visible = fadeT > 0;
      (fade.material as THREE.MeshBasicMaterial).opacity = Math.min(1, fadeT / 0.22) * 0.85;
    }
    if (hint.visible && performance.now() > hintUntil) hint.visible = false;
  };

  let ended = false; // vor setSession: schlägt das fehl, räumt cleanup() schon auf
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
    safe('Bild', () => update(time, dt));
    renderer.render(scene, cam);
  });

  function cleanup() {
    if (ended) return;
    ended = true;
    renderer.setAnimationLoop(null);
    renderer.xr.enabled = false;
    closeInfo();
    measures.dispose();
    closeNote();
    pins.dispose();
    simPanel.dispose();
    rideBtn.dispose();
    measureHud.dispose();
    errPanel.dispose();
    posPanel?.dispose();
    cube?.dispose();
    people?.dispose(myPose());
    planPanel.dispose();
    disposeVrClouds(clouds.group);
    // Animation gehört der Szene am Bildschirm – nicht mit wegräumen
    const live = o.live?.();
    if (live && live.parent === world) world.remove(live);
    renderer.setClearAlpha(clearAlpha);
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
      for (const mt of mats) { if (!mt.userData.sharedMap) (mt as THREE.MeshBasicMaterial).map?.dispose(); mt.dispose(); }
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
  m.position.z = -20; // 0.487: tiefer, sonst flimmert er mit Hallenboden/Fundament auf Höhe 0
  return m;
}

function makeHint(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 520;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(17,24,39,0.86)';
  g.beginPath(); g.roundRect(0, 0, 1024, 520, 36); g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 50px system-ui, sans-serif';
  g.fillText('VR-Begehung', 48, 82);
  g.font = '36px system-ui, sans-serif';
  const lines = [
    'Springen (rechte Hand): zeigen, Pinch halten, loslassen',
    '   = hin, auch durch Maschinen (blau = hoch)',
    'Maschinen-Daten (links): zeigen + Pinch, Pinch = aus',
    'Drehen 45°: offene Hand schnell zur Seite wischen',
    'Menü: Handflächen zusammen, dann wie ein Buch aufklappen; Knöpfe mit dem Finger antippen (zu: Buch zuklappen)',
    'Controller: Abzug, Stick = drehen, Taste X = Menü',
  ];
  lines.forEach((l, i) => g.fillText(l, 48, 152 + i * 58));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1024 * 1.4, 520 * 1.4), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
  m.renderOrder = 15;
  return m;
}

function fmtTempo(t: number) { return `${String(t).replace('.', ',')}×`; }

/** 0.489: einfache Figur 1,80 m (Maßstab) – Körper, Kopf, Füße auf Z = 0 */
function makeHuman(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 });
  const legs = new THREE.Mesh(new THREE.BoxGeometry(320, 200, 850), mat);
  legs.position.z = 425;
  const body = new THREE.Mesh(new THREE.BoxGeometry(440, 240, 630), mat);
  body.position.z = 850 + 315;
  const head = new THREE.Mesh(new THREE.SphereGeometry(110, 20, 14), mat);
  head.position.z = 1800 - 110 - 20;
  g.add(legs, body, head);
  return g;
}
