import * as THREE from 'three';

/**
 * Messen in der 3D-Ansicht: Punkt anklicken (rastet auf nahe Eckpunkte ein),
 * Koordinaten bezogen auf den Nullpunkt anzeigen, zweiter Punkt → Abstand und ΔX/ΔY/ΔZ.
 */
export interface MeasureOptions {
  /** Angeklickten Punkt (Asset-Koordinaten, mm) als neuen Nullpunkt übernehmen */
  onSetOrigin?: (p: [number, number, number]) => void;
}

const SNAP_PX = 14;
const fmt = (v: number) => (Math.round(v * 10) / 10 + 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });

export function createMeasureTool(ctx: {
  container: HTMLElement;
  dom: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: () => THREE.Camera;
  target: () => THREE.Object3D | null;
  opts: MeasureOptions;
}) {
  const { container, dom, scene, opts } = ctx;
  let active = false;
  const points: { p: THREE.Vector3; snapped: boolean }[] = [];

  // Anzeige im 3D-Raum (immer sichtbar, auch hinter dem Modell)
  const group = new THREE.Group();
  group.renderOrder = 20;
  scene.add(group);
  const markerGeo = new THREE.SphereGeometry(1, 16, 12);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const lineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const markers: THREE.Mesh[] = [];

  // Bedienleiste und Ergebnis
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'viewer-tool';
  btn.textContent = 'Messen';
  btn.title = 'Punkte im Modell anklicken, um Lage und Abstände zu messen';
  const panel = document.createElement('div');
  panel.className = 'measure-panel';
  panel.hidden = true;
  container.append(panel);

  btn.addEventListener('click', (e) => { e.stopPropagation(); setActive(!active); });

  function setActive(on: boolean) {
    active = on;
    btn.classList.toggle('on', on);
    container.classList.toggle('measuring', on);
    clear();
    if (on) showHint();
  }

  function showHint() {
    panel.hidden = false;
    panel.innerHTML = `<strong>Messen</strong><span>Klicke einen Punkt im Modell an. Ecken rasten ein.</span>`;
  }

  function clear() {
    points.length = 0;
    markers.forEach((m) => group.remove(m));
    markers.length = 0;
    group.children.slice().forEach((c) => { group.remove(c); if (c instanceof THREE.Line) c.geometry.dispose(); });
    panel.hidden = true;
    panel.innerHTML = '';
  }

  // Klick (ohne Ziehen) erkennen – Ziehen dreht weiterhin die Ansicht
  let down: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent) => {
    if (!active || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    pick(e.clientX, e.clientY);
  };
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointerup', onUp);

  const ray = new THREE.Raycaster();
  function pick(cx: number, cy: number) {
    const target = ctx.target();
    if (!target) return;
    const rect = dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    const cam = ctx.camera();
    ray.setFromCamera(ndc, cam);
    const hit = ray.intersectObject(target, true).find((h) => (h.object as THREE.Mesh).isMesh && h.face);
    if (!hit) return;
    // auf den nächsten Eckpunkt des getroffenen Dreiecks einrasten, wenn er nah genug ist
    const mesh = hit.object as THREE.Mesh;
    let best = hit.point.clone();
    let snapped = false;
    let bestPx = SNAP_PX;
    const toPx = (v: THREE.Vector3) => {
      const s = v.clone().project(cam);
      return new THREE.Vector2((s.x + 1) / 2 * rect.width, (1 - s.y) / 2 * rect.height);
    };
    const hitPx = toPx(hit.point);
    for (const i of [hit.face!.a, hit.face!.b, hit.face!.c]) {
      const v = mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      const d = toPx(v).distanceTo(hitPx);
      if (d < bestPx) { bestPx = d; best = v; snapped = true; }
    }
    if (points.length >= 2) clear();
    points.push({ p: best, snapped });
    const m = new THREE.Mesh(markerGeo, markerMat);
    m.position.copy(best);
    m.renderOrder = 21;
    markers.push(m);
    group.add(m);
    if (points.length === 2) {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([points[0].p, points[1].p]), lineMat);
      line.renderOrder = 20;
      group.add(line);
    }
    render();
  }

  function coordRow(label: string, p: THREE.Vector3, snapped: boolean) {
    return `<div class="measure-row"><span class="muted">${label}${snapped ? ' (Ecke)' : ''}</span>
      <span class="x">X ${fmt(p.x)}</span><span class="y">Y ${fmt(p.y)}</span><span class="z">Z ${fmt(p.z)}</span></div>`;
  }

  function render() {
    panel.hidden = false;
    const [a, b] = points;
    let html = coordRow('Punkt 1', a.p, a.snapped);
    if (b) {
      html += coordRow('Punkt 2', b.p, b.snapped);
      const d = b.p.clone().sub(a.p);
      html += `<div class="measure-row total"><strong>Abstand ${fmt(d.length())} mm</strong>
        <span class="x">ΔX ${fmt(d.x)}</span><span class="y">ΔY ${fmt(d.y)}</span><span class="z">ΔZ ${fmt(d.z)}</span></div>`;
    } else {
      html += `<div class="muted">Werte in mm, gemessen vom Nullpunkt. Zweiten Punkt anklicken für den Abstand.</div>`;
    }
    if (opts.onSetOrigin) {
      html += `<div class="measure-actions">${points.map((_, i) => `<button type="button" class="btn small" data-set-origin="${i}">Punkt ${i + 1} als Nullpunkt</button>`).join('')}</div>`;
    }
    panel.innerHTML = html;
    panel.querySelectorAll<HTMLButtonElement>('[data-set-origin]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = points[Number(el.dataset.setOrigin)].p;
      opts.onSetOrigin?.([p.x, p.y, p.z]);
    }));
  }

  return {
    button: btn,
    /** Marker bleiben auf dem Bildschirm gleich groß */
    update(worldPerPx: number) {
      const s = worldPerPx * 5;
      markers.forEach((m) => m.scale.setScalar(s));
    },
    /** Nach einer Änderung des Nullpunkts stimmen die Punkte nicht mehr */
    reset() { clear(); if (active) showHint(); },
    dispose() {
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      clear();
      scene.remove(group);
      markerGeo.dispose(); markerMat.dispose(); lineMat.dispose();
    },
  };
}
