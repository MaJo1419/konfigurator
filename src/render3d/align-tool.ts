import * as THREE from 'three';

/**
 * Modell ausrichten (Admin): Fläche anklicken → „Als Boden“ / „Als Vorderseite“,
 * dazu 90°-Drehungen um X, Y und Z. Die Drehung wird in Asset-Achsen übergeben.
 */
export interface AlignOptions {
  /** Modell um diese Drehung (Asset-Achsen) weiterdrehen; null = Ausrichtung zurücksetzen */
  onRotate: (rotation: THREE.Matrix4 | null) => void;
}

export function createAlignTool(ctx: {
  container: HTMLElement;
  dom: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: () => THREE.Camera;
  target: () => THREE.Object3D | null;
  opts: AlignOptions;
  /** wird beim Einschalten aufgerufen (anderes Werkzeug aus) */
  onActivate: () => void;
}) {
  const { container, dom, scene, opts } = ctx;
  let active = false;
  let normal: THREE.Vector3 | null = null;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'viewer-tool';
  btn.textContent = 'Ausrichten';
  btn.title = 'Modell selbst drehen: Fläche als Boden oder Vorderseite festlegen, 90° drehen';
  const panel = document.createElement('div');
  panel.className = 'measure-panel align-panel';
  panel.hidden = true;
  container.append(panel);

  const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 1, 0xf59e0b, 0.3, 0.18);
  arrow.visible = false;
  arrow.renderOrder = 22;
  arrow.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.depthTest = false; });
  scene.add(arrow);

  btn.addEventListener('click', (e) => { e.stopPropagation(); setActive(!active); });

  function setActive(on: boolean) {
    if (on && !active) ctx.onActivate();
    active = on;
    btn.classList.toggle('on', on);
    container.classList.toggle('measuring', on);
    normal = null;
    arrow.visible = false;
    panel.hidden = !on;
    if (on) render();
  }

  function render() {
    const d = normal ? '' : ' disabled';
    panel.innerHTML = `<strong>Modell ausrichten</strong>
      <span>${normal ? 'Fläche gewählt (Pfeil). Was soll sie werden?' : 'Klicke eine ebene Fläche am Modell an.'}</span>
      <div class="align-row">
        <button type="button" class="btn small" data-face="boden"${d} title="Gewählte Fläche zeigt nach unten (liegt auf dem Boden)">Als Boden</button>
        <button type="button" class="btn small" data-face="vorne"${d} title="Gewählte Fläche zeigt nach vorne (gegen die Förderrichtung Y)">Als Vorderseite</button>
      </div>
      <div class="align-row">
        <span class="muted small">90° drehen um</span>
        <button type="button" class="btn small" data-rot="x" title="90° um die X-Achse (rot)">X</button>
        <button type="button" class="btn small" data-rot="y" title="90° um die Y-Achse (grün, Förderrichtung)">Y</button>
        <button type="button" class="btn small" data-rot="z" title="90° um die Z-Achse (blau, Hochachse)">Z</button>
        <span class="spacer"></span>
        <button type="button" class="btn small ghost" data-reset title="Ausrichtung wie in der Datei">Zurücksetzen</button>
      </div>
      <span class="muted small">Mit „Speichern“ übernehmen.</span>`;
  }

  panel.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b || b.disabled) return;
    if (b.dataset.reset !== undefined) { opts.onRotate(null); return; }
    if (b.dataset.rot) {
      const axis = new THREE.Vector3(b.dataset.rot === 'x' ? 1 : 0, b.dataset.rot === 'y' ? 1 : 0, b.dataset.rot === 'z' ? 1 : 0);
      opts.onRotate(new THREE.Matrix4().makeRotationAxis(axis, Math.PI / 2));
      return;
    }
    if (!normal) return;
    const n = normal.clone();
    const q = new THREE.Quaternion();
    if (b.dataset.face === 'boden') q.setFromUnitVectors(n, new THREE.Vector3(0, 0, -1));
    else {
      // Vorderseite: möglichst nur um die Hochachse drehen, damit der Boden unten bleibt
      const h = new THREE.Vector3(n.x, n.y, 0);
      if (h.length() > 0.1) q.setFromUnitVectors(h.normalize(), new THREE.Vector3(0, -1, 0));
      else q.setFromUnitVectors(n, new THREE.Vector3(0, -1, 0));
    }
    opts.onRotate(new THREE.Matrix4().makeRotationFromQuaternion(q));
  });

  // Klick (ohne Ziehen) auf das Modell wählt die Fläche
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => {
    if (!active || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    const target = ctx.target();
    if (!target) return;
    const r = dom.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), ctx.camera());
    const hit = ray.intersectObject(target, true).find((h) => (h.object as THREE.Mesh).isMesh && h.face);
    if (!hit) return;
    const n = planeNormal(hit.object as THREE.Mesh, hit.face!).transformDirection(hit.object.matrixWorld);
    if (n.dot(ray.ray.direction) > 0) n.negate(); // zur Kamera hin
    normal = n;
    arrow.position.copy(hit.point);
    arrow.setDirection(n);
    arrow.visible = true;
    render();
  };
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointerup', onUp);

  return {
    button: btn,
    setActive,
    /** Pfeil bleibt auf dem Bildschirm gleich groß */
    update(worldPerPx: number) {
      if (arrow.visible) arrow.setLength(worldPerPx * 60, worldPerPx * 18, worldPerPx * 10);
    },
    /** Nach einer Drehung gilt die gewählte Fläche nicht mehr */
    reset() { if (!active) return; normal = null; arrow.visible = false; render(); },
    dispose() {
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      scene.remove(arrow);
      arrow.dispose();
      panel.remove();
    },
  };
}

/**
 * Genaue Richtung einer ebenen Fläche: Mittel (nach Fläche gewichtet) aller Dreiecke in derselben Ebene
 * wie das getroffene. Ein einzelnes schmales Dreieck ist oft etwas ungenau.
 */
function planeNormal(mesh: THREE.Mesh, face: THREE.Face): THREE.Vector3 {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  const index = g.index;
  const n0 = face.normal.clone().normalize();
  const p0 = new THREE.Vector3().fromBufferAttribute(pos, face.a);
  g.computeBoundingBox();
  const tol = g.boundingBox!.getSize(new THREE.Vector3()).length() * 1e-4;
  const cosMax = Math.cos((1 * Math.PI) / 180);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const sum = new THREE.Vector3();
  const nTri = (index ? index.count : pos.count) / 3;
  for (let t = 0; t < nTri; t++) {
    const ia = index ? index.getX(t * 3) : t * 3, ib = index ? index.getX(t * 3 + 1) : t * 3 + 1, ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, ia); b.fromBufferAttribute(pos, ib); c.fromBufferAttribute(pos, ic);
    if (Math.abs(a.clone().sub(p0).dot(n0)) > tol) continue;
    c.sub(b); a.sub(b); c.cross(a); // doppelte Fläche × Normale
    const l = c.length();
    if (l === 0 || c.dot(n0) / l < cosMax) continue;
    sum.add(c);
  }
  return sum.lengthSq() > 0 ? sum.normalize() : n0;
}
