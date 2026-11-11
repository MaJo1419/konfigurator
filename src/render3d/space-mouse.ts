import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * 3D-Maus (SpaceMouse / 3Dconnexion) über WebHID (0.081) und – 0.083 – zusätzlich über die Gamepad-Schnittstelle des Browsers.
 * WebHID gibt es nur in Chrome/Edge; dort zeigt das 👁-Menü auch, ob wirklich Bewegung ankommt.
 * Einmal im 👁-Menü verbinden; der Browser merkt sich die Erlaubnis und verbindet danach von selbst.
 *
 * Bewegung wie im CAD („Objekt-Modus“: das Modell folgt der Kappe):
 *  – Kappe schieben links/rechts/hoch/runter → Ansicht verschieben
 *  – Kappe zu sich ziehen / wegdrücken → hinein-/herauszoomen
 *  – Kappe kippen vor/zurück → Ansicht kippen; Kappe drehen → um die Hochachse (Z) drehen
 *  – Taste an der Maus → alles zeigen
 */

// WebHID ist (noch) nicht in den TypeScript-DOM-Typen – nur das Nötigste
interface HIDInputReportEvent extends Event { reportId: number; data: DataView; device: HIDDev }
interface HIDDev extends EventTarget { opened: boolean; productName: string; vendorId: number; open(): Promise<void>; close(): Promise<void>; collections: { usagePage: number; usage: number }[] }
interface HIDApi extends EventTarget {
  getDevices(): Promise<HIDDev[]>;
  requestDevice(o: { filters: { vendorId?: number; usagePage?: number; usage?: number }[] }): Promise<HIDDev[]>;
}

const hid = (): HIDApi | undefined => (navigator as unknown as { hid?: HIDApi }).hid;

const VENDORS = [0x256f /* 3Dconnexion */, 0x046d /* Logitech (ältere SpaceMouse/SpaceNavigator) */];
/** Mehrachsen-Eingabegerät (HID Generic Desktop / Multi-axis Controller) */
const isSpaceMouse = (d: HIDDev) => VENDORS.includes(d.vendorId) && d.collections.some((c) => c.usagePage === 0x01 && c.usage === 0x08);
/**
 * 0.083: Unter Windows melden Chrome/Edge die SpaceMouse oft auch als „Gamepad“ (6 Achsen, ohne Erlaubnis-Fenster).
 * Erkennung am Namen, den der Browser liefert, z. B. „SpaceMouse Wireless (Vendor: 256f Product: c62e)“.
 */
const isSpacePad = (g: Gamepad | null): g is Gamepad =>
  !!g && g.connected && g.axes.length >= 6 && /3dconnexion|space ?mouse|space ?navigator|space ?pilot|space ?explorer|vendor: ?256f|256f-/i.test(g.id);

const SPEED_KEY = 'konfigurator.spacemouse.speed';
const INVERT_KEY = 'konfigurator.spacemouse.umkehren';
/** Rohwerte gehen bis etwa ±350; darunter = Ruhe */
const FULL = 350;
const DEAD = 12;
/** so lange nach dem Verbinden auf die erste Bewegung warten, bevor wir einen Hinweis zeigen */
const WAIT_MS = 4000;

export type SpaceSpeed = 0.5 | 1 | 2;
/** off = nicht verbunden · wait = verbunden, aber noch keine Bewegung angekommen · ok = Bewegung kommt an */
export type SpaceStatus = 'off' | 'wait' | 'ok';

export interface SpaceState { t: [number, number, number]; r: [number, number, number] }

type Listener = () => void;

function createSpaceMouse() {
  const api = hid();
  const hidOk = !!api && window.isSecureContext;
  const padOk = typeof navigator.getGamepads === 'function';
  let device: HIDDev | null = null;
  let padIndex = -1;
  let padName = '';
  let padButtons = 0;
  const state: SpaceState = { t: [0, 0, 0], r: [0, 0, 0] };
  let last = 0;
  /** letzte Bewegung über WebHID (getrennt vom Gamepad-Weg) */
  let lastHid = 0;
  let buttons = 0;
  let status: SpaceStatus = 'off';
  let since = 0;
  let error = '';
  let waitTimer = 0;
  let speed: SpaceSpeed = 1;
  try { const s = Number(localStorage.getItem(SPEED_KEY)); if (s === 0.5 || s === 1 || s === 2) speed = s; } catch { /* egal */ }
  /** Richtung umkehren: Schieben/Zoomen bzw. Drehen/Kippen (falls es sich falsch herum anfühlt) */
  let invert = { move: false, turn: false };
  try { invert = { ...invert, ...JSON.parse(localStorage.getItem(INVERT_KEY) || '{}') }; } catch { /* egal */ }
  const changeListeners = new Set<Listener>();
  const buttonListeners = new Set<Listener>();
  const emit = () => changeListeners.forEach((f) => f());
  const setStatus = (s: SpaceStatus) => {
    if (status === s) return;
    status = s;
    clearTimeout(waitTimer);
    if (s === 'wait') { since = performance.now(); waitTimer = window.setTimeout(emit, WAIT_MS + 50); }
    emit();
  };
  /** erste echte Bewegung angekommen → grün */
  const gotMotion = () => { if (status === 'wait') { error = ''; setStatus('ok'); } };

  const axis = (dv: DataView, i: number) => (dv.byteLength >= i * 2 + 2 ? dv.getInt16(i * 2, true) : 0);
  const moving = (v: number[]) => v.some((x) => Math.abs(x) >= DEAD);
  function onReport(ev: Event) {
    const e = ev as HIDInputReportEvent;
    const dv = e.data;
    if (e.reportId === 1) {
      state.t = [axis(dv, 0), axis(dv, 1), axis(dv, 2)];
      // neuere Geräte schicken Schieben und Drehen zusammen in Bericht 1
      if (dv.byteLength >= 12) state.r = [axis(dv, 3), axis(dv, 4), axis(dv, 5)];
      last = performance.now();
    } else if (e.reportId === 2) {
      state.r = [axis(dv, 0), axis(dv, 1), axis(dv, 2)];
      last = performance.now();
    } else if (e.reportId === 3) {
      const b = dv.byteLength ? dv.getUint8(0) | (dv.byteLength > 1 ? dv.getUint8(1) << 8 : 0) : 0;
      const pressed = b & ~buttons;
      buttons = b;
      if (pressed) buttonListeners.forEach((f) => f());
      gotMotion();
    }
    if (moving(state.t) || moving(state.r)) { lastHid = performance.now(); gotMotion(); }
  }

  async function use(d: HIDDev) {
    if (device === d && d.opened) return;
    try {
      if (!d.opened) await d.open();
      device?.removeEventListener('inputreport', onReport);
      device = d;
      d.addEventListener('inputreport', onReport);
      error = '';
      setStatus('wait');
      emit();
    } catch (err) {
      console.warn('3D-Maus konnte nicht geöffnet werden', err);
      error = 'Die 3D-Maus lässt sich nicht öffnen – sie ist wahrscheinlich von einem anderen Programm belegt (3Dconnexion-Treiber).';
      emit();
    }
  }

  if (hidOk) {
    // schon einmal erlaubt? dann gleich verbinden
    api!.getDevices().then((list) => { const d = list.find(isSpaceMouse); if (d) void use(d); }).catch(() => { /* egal */ });
    api!.addEventListener('connect', (ev) => { const d = (ev as unknown as { device: HIDDev }).device; if (!device && isSpaceMouse(d)) void use(d); });
    api!.addEventListener('disconnect', (ev) => {
      const d = (ev as unknown as { device: HIDDev }).device;
      if (d === device) { device.removeEventListener('inputreport', onReport); device = null; state.t = [0, 0, 0]; state.r = [0, 0, 0]; if (padIndex < 0) setStatus('off'); emit(); }
    });
  }
  if (padOk) {
    // Gamepad-Weg: der Browser meldet das Gerät erst, wenn man es einmal bewegt (dann kommen auch schon Werte)
    window.addEventListener('gamepadconnected', (e) => {
      const g = (e as GamepadEvent).gamepad;
      if (!isSpacePad(g) || padIndex >= 0) return;
      padIndex = g.index; padName = g.id.replace(/\s*\(.*$/, '') || '3D-Maus';
      if (!device) setStatus('ok');
      emit();
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if ((e as GamepadEvent).gamepad.index !== padIndex) return;
      padIndex = -1; padName = '';
      if (!device) setStatus('off');
      emit();
    });
  }

  /** Werte vom Gamepad-Weg (−1 … +1 → wie Rohwerte ±FULL), nur wenn WebHID nichts liefert */
  function readPad(): boolean {
    if (padIndex < 0) return false;
    const g = navigator.getGamepads()[padIndex];
    if (!isSpacePad(g)) return false;
    const a = g.axes.slice(0, 6).map((v) => v * FULL);
    state.t = [a[0], a[1], a[2]];
    state.r = [a[3], a[4], a[5]];
    last = performance.now();
    const b = g.buttons.reduce((m, x, i) => (x.pressed ? m | (1 << i) : m), 0);
    if (b & ~padButtons) buttonListeners.forEach((f) => f());
    padButtons = b;
    if (moving(state.t) || moving(state.r)) gotMotion();
    return true;
  }

  return {
    /** irgendein Weg vorhanden (WebHID in Chrome/Edge, Gamepad überall) */
    supported: hidOk || padOk,
    /** „Verbinden“-Knopf (WebHID) möglich */
    canPick: hidOk,
    get connected() { return !!device || padIndex >= 0; },
    get via(): 'hid' | 'pad' | null { return device ? 'hid' : padIndex >= 0 ? 'pad' : null; },
    get name() { return device?.productName || padName || '3D-Maus'; },
    get status(): SpaceStatus { return status; },
    /** verbunden, aber seit ein paar Sekunden keine Bewegung angekommen */
    get silent() { return status === 'wait' && performance.now() - since > WAIT_MS; },
    get error() { return error; },
    get speed() { return speed; },
    setSpeed(s: SpaceSpeed) { speed = s; try { localStorage.setItem(SPEED_KEY, String(s)); } catch { /* egal */ } emit(); },
    get invert() { return { ...invert }; },
    setInvert(k: 'move' | 'turn', on: boolean) { invert[k] = on; try { localStorage.setItem(INVERT_KEY, JSON.stringify(invert)); } catch { /* egal */ } emit(); },
    /** Muss aus einem Klick heraus aufgerufen werden (Browser fragt nach Erlaubnis) */
    async connect(): Promise<boolean> {
      if (!hidOk) return false;
      error = '';
      try {
        const list = await api!.requestDevice({ filters: VENDORS.map((vendorId) => ({ vendorId, usagePage: 0x01, usage: 0x08 })) });
        const d = list.find(isSpaceMouse) ?? list[0];
        if (d) await use(d);
        else error = 'Keine 3D-Maus gewählt. Erscheint im Fenster keine SpaceMouse, gibt der 3Dconnexion-Treiber sie nicht an den Browser weiter.';
      } catch (err) {
        console.warn('3D-Maus: keine Erlaubnis', err);
        error = 'Der Browser hat die Verbindung nicht erlaubt.';
      }
      emit();
      return !!device;
    },
    async disconnect() {
      const d = device;
      if (!d) return;
      d.removeEventListener('inputreport', onReport);
      device = null;
      try { await d.close(); } catch { /* egal */ }
      setStatus(padIndex >= 0 ? 'ok' : 'off');
      emit();
    },
    /** Aktuelle Auslenkung, je Achse −1 … +1 (nach Totzone und Tempo); null = Ruhe */
    read(): SpaceState | null {
      // WebHID liefert nichts (Treiber hält das Gerät fest)? dann den Gamepad-Weg nehmen
      const hidFresh = !!device && performance.now() - lastHid < 400;
      if (!hidFresh && !readPad() && !device) return null;
      // Funk-Aussetzer: ohne frische Werte nicht endlos weiterdrehen
      if (performance.now() - last > 400) return null;
      const f = (v: number) => (Math.abs(v) < DEAD ? 0 : (Math.sign(v) * Math.min(1, (Math.abs(v) - DEAD) / (FULL - DEAD))) * speed);
      const t = state.t.map((v) => f(v) * (invert.move ? -1 : 1)) as SpaceState['t'];
      const r = state.r.map((v) => f(v) * (invert.turn ? -1 : 1)) as SpaceState['r'];
      return t.some(Boolean) || r.some(Boolean) ? { t, r } : null;
    },
    onChange(f: Listener) { changeListeners.add(f); return () => changeListeners.delete(f); },
    onButton(f: Listener) { buttonListeners.add(f); return () => buttonListeners.delete(f); },
  };
}

/** Eine 3D-Maus für die ganze Seite (alle 3D-Ansichten teilen sie sich) */
export const spaceMouse = createSpaceMouse();

const Z = new THREE.Vector3(0, 0, 1);
const _off = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3(), _q = new THREE.Quaternion();

/**
 * Pro Bild aufrufen: bewegt die (orthografische) Kamera nach der 3D-Maus.
 * `viewSize` = sichtbare Höhe bei Zoom 1 (mm); `rotate` = Drehen erlaubt (im Grundriss aus).
 * Gibt true zurück, wenn sich etwas bewegt hat.
 */
export function applySpaceMouse(camera: THREE.OrthographicCamera, controls: OrbitControls, dt: number, viewSize: number, rotate = true): boolean {
  const s = spaceMouse.read();
  if (!s) return false;
  dt = Math.min(dt, 0.05);
  const [tx, ty, tz] = s.t;
  const [rx, , rz] = s.r;
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements;
  _right.set(e[0], e[1], e[2]);
  _up.set(e[4], e[5], e[6]);

  // Schieben: Bild folgt der Kappe (rechts → Anlage wandert nach rechts, hochziehen → nach oben)
  const h = viewSize / camera.zoom;
  const pan = _right.clone().multiplyScalar(-tx * h * 0.9 * dt).addScaledVector(_up, tz * h * 0.9 * dt);
  camera.position.add(pan);
  controls.target.add(pan);

  // Zoomen: zu sich ziehen (+Y) = näher heran
  if (ty) {
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * Math.exp(ty * 1.6 * dt), controls.minZoom || 0.01, Math.min(controls.maxZoom, 1e4));
    camera.updateProjectionMatrix();
  }

  if (rotate && controls.enableRotate) {
    _off.copy(camera.position).sub(controls.target);
    // Drehen um die Hochachse (Kappe im Uhrzeigersinn → Anlage dreht im Uhrzeigersinn)
    if (rz) { _q.setFromAxisAngle(Z, rz * 1.8 * dt); _off.applyQuaternion(_q); }
    // Kippen um die Bildschirm-Querachse (Kappe nach vorn kippen → Anlage kippt nach vorn)
    if (rx) {
      _q.setFromAxisAngle(_right, -rx * 1.4 * dt);
      const next = _off.clone().applyQuaternion(_q);
      // nicht über den Scheitel kippen (Z bleibt oben)
      const polar = next.angleTo(Z);
      if (polar > 0.01 && polar < Math.PI - 0.01) _off.copy(next);
    }
    camera.position.copy(controls.target).add(_off);
    camera.lookAt(controls.target);
  }
  return true;
}
