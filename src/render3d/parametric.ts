import * as THREE from 'three';
import { paramValues, rtDriveRolls, type ParametricDef, type ParamValues } from '@/domain/parametric';
import { evaluateParts, getVorlage, type PartInstance } from '@/domain/templates';
import { glbObject } from './glb-parts';

/**
 * 3D-Modelle parametrischer Assets, live aus den Werten berechnet.
 * Das Modell liegt schon in Asset-Koordinaten: der Nullpunkt (Einfügepunkt) ist der Ursprung.
 */
export function buildParametric(def: ParametricDef, overrides?: ParamValues): THREE.Group {
  const v = paramValues(def, overrides);
  const vorlage = getVorlage(def.template);
  if (vorlage) return buildParts(evaluateParts(vorlage, v).instances);
  return def.template === 'rollentransporteur' ? buildRollentransporteur(v) : new THREE.Group();
}

/** 3D-Modell aus den berechneten Bauteilen einer Vorlage (Baukasten) */
export function buildParts(instances: PartInstance[]): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Vorlage';
  const mats = new Map<string, THREE.Material>();
  const matFor = (c: string) => {
    let m = mats.get(c);
    if (!m) { m = mat(new THREE.Color(c).getHex()); mats.set(c, m); }
    return m;
  };
  for (const it of instances) {
    if (it.shape === 'glb') {
      const o = glbObject(it.file!, it.stretch);
      o.position.set(...it.pos);
      o.rotation.z = (it.rot * Math.PI) / 180;
      o.name = it.name;
      g.add(o);
      continue;
    }
    let mesh: THREE.Mesh;
    if (it.shape === 'zylinder') {
      // d = Durchmesser am Anfang der Achse (−X, −Y, −Z), size[2] = am Ende (+); verschieden = Kegel
      const r1 = it.size[0] / 2;
      const r2 = (it.size[2] || it.size[0]) / 2;
      // Die Grundform zeigt mit „oben“ nach +Y; Achse X dreht „oben“ nach −X
      const [top, bottom] = it.axis === 'x' ? [r1, r2] : [r2, r1];
      mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, it.size[1], 48), matFor(it.color));
      // Zylinder-Achse ist Y; für X um Z drehen, für Z um X drehen
      const inner = new THREE.Group();
      if (it.axis === 'x') mesh.rotation.z = Math.PI / 2;
      if (it.axis === 'z') mesh.rotation.x = Math.PI / 2;
      inner.add(mesh);
      inner.position.set(...it.pos);
      inner.rotation.z = (it.rot * Math.PI) / 180;
      inner.name = it.name;
      g.add(inner);
      continue;
    }
    if (it.shape === 'keil') {
      // Dreieck in der Draufsicht, rechter Winkel bei +X/+Y, mittig um die Lage
      const [a, b, h] = [it.size[0] / 2, it.size[1] / 2, it.size[2]];
      const shape = new THREE.Shape();
      shape.moveTo(a, b);
      shape.lineTo(-a, b);
      shape.lineTo(a, -b);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
      geo.translate(0, 0, -h / 2);
      mesh = new THREE.Mesh(geo, matFor(it.color));
    } else mesh = new THREE.Mesh(new THREE.BoxGeometry(...it.size), matFor(it.color));
    mesh.position.set(...it.pos);
    mesh.rotation.z = (it.rot * Math.PI) / 180;
    mesh.name = it.name;
    g.add(mesh);
  }
  return g;
}

const mat = (color: number, metalness = 0.3, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, metalness, roughness });

/**
 * Rollentransporteur.
 * Nullpunkt: Z = Unterkante (Boden), X = Mitte Breite, Y = Mitte letzte Rolle.
 * Die Rollen liegen in Förderrichtung (+Y) davor, also bei negativem Y; die erste Rolle am Anfang.
 * Höhe = Oberkante Rolle. Links/rechts in Förderrichtung gesehen (links = −X).
 */
export function buildRollentransporteur(v: ParamValues): THREE.Group {
  const n = Number(v.rollen);
  const t = Number(v.teilung);
  const d = Number(v.durchmesser);
  const B = Number(v.breite);
  const H = Number(v.hoehe);
  const r = d / 2;
  const zAx = H - r; // Rollenachse
  const yRoll = (i: number) => -(n - 1 - i) * t;
  const y0 = yRoll(0) - Number(v.anfang); // Anfang
  const y1 = Number(v.ende); // Ende
  const L = y1 - y0;
  const driveSide = v.ww === 'rechts' ? -1 : 1; // Antrieb gegenüber dem Werkzeugwechsel

  const m = {
    rolle: mat(0xa9bfd6, 0.4, 0.4),
    achse: mat(0x7a808a, 0.6, 0.35),
    wange: mat(0xcfd3d8),
    fuss: mat(0x8d949e),
    schutz: mat(0xe2b33c, 0.1, 0.6),
    motor: mat(0x4b5563, 0.3, 0.5),
    einfassung: mat(0xb8bec6),
  };
  const g = new THREE.Group();
  g.name = 'Rollentransporteur';
  /** Quader mit Mittelpunkt (x, y, z) und Größe (sx quer, sy längs, sz hoch) */
  const box = (name: string, material: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(sx, 1), Math.max(sy, 1), Math.max(sz, 1)), material);
    mesh.position.set(x, y, z);
    mesh.name = name;
    g.add(mesh);
    return mesh;
  };
  /** Zylinder; Achse X (quer), Y (längs) oder Z (hoch) */
  const cyl = (name: string, material: THREE.Material, axis: 'x' | 'y' | 'z', x: number, y: number, z: number, radius: number, len: number, seg = 48) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, Math.max(len, 1), seg), material);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.name = name;
    g.add(mesh);
    return mesh;
  };

  // Seitenwangen (Blech) links und rechts, über die ganze Länge
  const gap = 15; // Rollenende bis Wange
  const tw = 12; // Blechdicke
  const xw = B / 2 + gap + tw / 2; // Mitte Wange
  const wTop = zAx + r * 0.3;
  const wH = Math.max(200, d * 0.8);
  const wBot = wTop - wH;
  for (const s of [-1, 1]) box(s < 0 ? 'Wange links' : 'Wange rechts', m.wange, s * xw, (y0 + y1) / 2, wTop - wH / 2, tw, L, wH);

  // Rollen mit Achsen
  const shaftR = Math.min(30, r * 0.3);
  for (let i = 0; i < n; i++) {
    cyl(`Rolle ${i + 1}`, m.rolle, 'x', 0, yRoll(i), zAx, r, B);
    cyl(`Achse ${i + 1}`, m.achse, 'x', 0, yRoll(i), zAx, shaftR, 2 * (xw + tw / 2 + 20), 24);
  }

  // Füße: Stützen unter den Wangen, Fußplatten, Querstrebe; Abstand höchstens 2.400 mm
  const post = 80;
  const inset = Math.min(150, L / 4);
  const fy0 = y0 + inset;
  const fy1 = y1 - inset;
  const fields = Math.max(1, Math.ceil((fy1 - fy0) / 2400));
  const postH = Math.max(wBot, 1);
  for (let k = 0; k <= fields; k++) {
    const fy = fy0 + ((fy1 - fy0) * k) / fields;
    for (const s of [-1, 1]) {
      box('Stütze', m.fuss, s * xw, fy, postH / 2, post, post, postH);
      box('Fußplatte', m.fuss, s * xw, fy, 6, 160, 160, 12);
    }
    if (postH > 300) box('Querstrebe', m.fuss, 0, fy, Math.min(250, postH / 2), 2 * xw, 60, 60);
  }

  // Antrieb: Schutz (Kette über alle Rollen, Zahnriemen je Gruppe von 3 Rollen) und Getriebemotor
  const xs = driveSide * (xw + tw / 2); // Außenseite der Wange auf der Antriebsseite
  const guardW = 70;
  const guardH = Math.max(120, d * 0.75);
  const reach = Math.max(60, r * 0.6);
  const guard = (from: number, to: number) => {
    const a = yRoll(from) - reach;
    const b = yRoll(to) + reach;
    box(v.antrieb === 'zahn' ? 'Riemenschutz' : 'Kettenschutz', m.schutz, xs + driveSide * guardW / 2, (a + b) / 2, zAx, guardW, b - a, guardH);
  };
  const drives = rtDriveRolls(n, String(v.antrieb));
  if (v.antrieb === 'zahn') drives.forEach((k) => guard(Math.max(0, k - 2), k));
  else guard(0, n - 1);
  const gbW = 150;
  const gbH = Math.max(180, Math.min(320, d));
  const motorR = 90;
  const motorL = 320;
  for (const k of drives) {
    const y = yRoll(k);
    const xg = xs + driveSide * (guardW + gbW / 2);
    box('Getriebe', m.motor, xg, y, zAx, gbW, gbH, gbH);
    // Motor hängt unter dem Getriebe (macht den Transporteur nicht länger)
    const ml = Math.max(80, Math.min(motorL, zAx - gbH / 2 - 60));
    const mz = zAx - gbH / 2 - ml / 2;
    cyl('Motor', m.motor, 'z', xg, y, mz, motorR, ml, 32);
    box('Klemmkasten', m.motor, xg + driveSide * (motorR + 30), y, mz, 60, 110, Math.min(100, ml));
  }

  // Einfassung: stehendes Blech zwischen Rollenende und Wange, ab Anfang
  const einf = (side: -1 | 1, on: ParamValues[string], len: ParamValues[string]) => {
    if (on !== true) return;
    const l = Math.min(Number(len) > 0 ? Number(len) : L, L);
    const top = H + 120;
    box(side < 0 ? 'Einfassung links' : 'Einfassung rechts', m.einfassung, side * (B / 2 + gap / 2), y0 + l / 2, (wTop + top) / 2, 10, l, top - wTop);
  };
  einf(-1, v.einfL, v.einfLLaenge);
  einf(1, v.einfR, v.einfRLaenge);

  // ----- Ausstattung Anfang (Formen vereinfacht, Maße ungefähr) -----
  const sensor = mat(0x2f9e5b, 0.1, 0.5);

  // Höhenüberwachung: zwei Pfosten außen, oben Querträger mit Lichtschranke
  if (v.hue === true) {
    const y = y0 + Math.min(Number(v.huePos), L);
    const xp = xw + tw / 2 + 60;
    const top = H + 600;
    for (const s of [-1, 1]) {
      box('Höhenüberwachung Pfosten', m.fuss, s * xp, y, top / 2, 50, 50, top);
      box('Höhenüberwachung Sensor', sensor, s * (xp - 45), y, H + 250, 40, 60, 80);
    }
    box('Höhenüberwachung Träger', m.fuss, 0, y, top - 25, 2 * xp + 50, 50, 50);
  }

  // Anlaufbleche: flaches Blech zwischen zwei Rollen, knapp unter Oberkante Rolle, ab Anfang
  if (v.bleche === true) {
    const k = Math.min(Number(v.blecheAnz), n - 1);
    const len = Math.max(20, t - d - 40);
    for (let i = 0; i < k; i++) {
      box('Anlaufblech', m.einfassung, 0, (yRoll(i) + yRoll(i + 1)) / 2, H - 25, B * 0.6, len, 10);
    }
  }

  // Anlauftisch: Tischplatte vor dem Anfang, Oberkante bündig mit den Rollen, mit Füßen
  const tl = v.tisch === true ? Number(v.tischLaenge) : 0;
  if (tl > 0) {
    const yc = y0 - tl / 2;
    box('Anlauftisch Platte', m.einfassung, 0, yc, H - 10, B + 2 * (gap + tw), tl, 20);
    for (const fy of [y0 - tl + 60, ...(tl > 400 ? [y0 - 60] : [])]) {
      for (const s of [-1, 1]) box('Anlauftisch Fuß', m.fuss, s * xw, fy, (H - 20) / 2, 60, 60, H - 20);
    }
  }
  const front = y0 - tl; // vorderste Kante (Tisch oder Anfang)

  // Anlaufeinheit: Zylinder mit Stange, vor dem Anfang in Förderrichtung ausgerichtet
  if (v.anlEinheit === true) {
    const z = H + 120;
    cyl('Anlaufeinheit Zylinder', m.motor, 'y', 0, front - 250, z, 70, 500, 32);
    cyl('Anlaufeinheit Stange', m.achse, 'y', 0, front + 100, z, 25, 400, 24);
    box('Anlaufeinheit Halter', m.fuss, 0, front - 250, (z - 70) / 2, 80, 80, z - 70);
    box('Anlaufeinheit Fußplatte', m.fuss, 0, front - 250, 6, 200, 200, 12);
  }

  // Kettenanlauf: Gehäuse am Anfang unter der Förderebene mit zwei Kettenrädern
  if (v.kettenanlauf === true) {
    const zc = zAx - r - 120;
    box('Kettenanlauf Gehäuse', m.schutz, 0, y0 + 150, zc, 220, 300, 160);
    for (const s of [-1, 1]) cyl('Kettenanlauf Rad', m.motor, 'x', s * 125, y0 + 150, zc, 90, 30, 32);
  }

  // ----- Ausstattung Ende (Formen vereinfacht, Maße ungefähr) -----
  const keil = mat(0xe07b39, 0.1, 0.6);

  // Ausrichtrollen: 2 leicht konische Rollen (außen dicker), heben das Rundholz etwas an und richten es mittig aus
  if (v.rv === true) {
    const y = Number(v.rvPos) > 0 ? y0 + Number(v.rvPos) : n > 1 ? (yRoll(n - 2) + yRoll(n - 1)) / 2 : y0 + L / 2;
    const half = B / 2 - 10;
    const ro = Math.min(r * 0.7, Math.max(40, t / 2 - r - 20)); // passt zwischen die Tragrollen
    const rm = ro * 0.75;
    const za = H + 30 - ro; // außen 30 mm über Oberkante Rolle
    for (const s of [-1, 1]) {
      // Zylinder-Achse Y → nach Drehung um Z (+90°) zeigt das „obere“ Ende nach −X
      const geo = new THREE.CylinderGeometry(s < 0 ? ro : rm, s < 0 ? rm : ro, half, 48);
      const mesh = new THREE.Mesh(geo, m.rolle);
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set((s * (half + 20)) / 2, y, za);
      mesh.name = 'Ausrichtrolle';
      g.add(mesh);
    }
    cyl('Ausrichtrollen Achse', m.achse, 'x', 0, y, za, Math.min(25, rm * 0.4), 2 * (xw + tw / 2 + 20), 24);
  }

  // Trichter zum Ende hin: von der vollen Breite auf die Öffnung
  const tLen = Number(v.trichterLaenge) > 0 ? Number(v.trichterLaenge) : Math.min(2 * t, L);
  const open = Number(v.trichterOeffnung);
  const xFull = B / 2 - 5;

  // Leitplanken: schräge Bleche über den Rollen
  if (v.leitplanken === true) {
    for (const s of [-1, 1]) {
      const xa = s * xFull; const ya = y1 - tLen;
      const xb = s * (open / 2 + 5); const yb = y1;
      const len = Math.hypot(xb - xa, yb - ya);
      const plank = box('Leitplanke', m.einfassung, (xa + xb) / 2, (ya + yb) / 2, H + 100, 10, len, 160);
      plank.rotation.z = Math.atan2(-(xb - xa), yb - ya);
    }
  }

  // Leitkeile: dreieckige Keile am Ende außerhalb der Öffnung
  if (v.leitkeile === true) {
    const kl = Math.min(400, tLen);
    for (const s of [-1, 1]) {
      const shape = new THREE.Shape();
      shape.moveTo(s * (open / 2 + 10), y1);
      shape.lineTo(s * (B / 2 + gap), y1);
      shape.lineTo(s * (B / 2 + gap), y1 - kl);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 200, bevelEnabled: false });
      const mesh = new THREE.Mesh(geo, keil);
      mesh.position.z = H + 10;
      mesh.name = 'Leitkeil';
      g.add(mesh);
    }
  }

  return g;
}
