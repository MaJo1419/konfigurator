import * as THREE from 'three';

/**
 * Messen in der 3D-Ansicht: Punkt anklicken (rastet auf nahe Eckpunkte ein),
 * Koordinaten bezogen auf den Nullpunkt anzeigen, zweiter Punkt → Abstand und ΔX/ΔY/ΔZ.
 */
export interface MeasureOptions {
  /** Nullpunkt um diese Werte verschieben (mm je Achse, 0 = Achse bleibt) */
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
  /** Gewählte Werte je Achse: Zeile 0 = Punkt 1, 1 = Punkt 2, 2 = Abstand (null = Achse nicht gewählt) */
  let sel: (number | null)[] = [null, null, null];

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
    sel = [null, null, null];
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
    sel = [null, null, null];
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

  const AX = ['X', 'Y', 'Z'] as const;
  const rowsOf = () => {
    const [a, b] = points;
    const rows: { label: string; v: THREE.Vector3; snapped?: boolean; delta?: boolean }[] = [{ label: 'Punkt 1', v: a.p, snapped: a.snapped }];
    if (b) rows.push({ label: 'Punkt 2', v: b.p, snapped: b.snapped }, { label: `Abstand ${fmt(b.p.distanceTo(a.p))} mm`, v: b.p.clone().sub(a.p), delta: true });
    return rows;
  };

  function render() {
    panel.hidden = false;
    const rows = rowsOf();
    const canPick = !!opts.onSetOrigin;
    let html = rows.map((r, ri) => {
      const label = `${r.label}${r.snapped ? ' (Ecke)' : ''}`;
      const head = canPick
        ? `<button type="button" class="measure-label${r.delta ? ' total' : ''}" data-row="${ri}" title="Alle drei Werte dieser Zeile wählen">${label}</button>`
        : `<span class="measure-label${r.delta ? ' total' : ''}">${label}</span>`;
      const chips = AX.map((ax, i) => {
        const text = `${r.delta ? 'Δ' : ''}${ax} ${fmt(r.v.getComponent(i))}`;
        return canPick
          ? `<button type="button" class="measure-val ${ax.toLowerCase()}${sel[i] === ri ? ' on' : ''}" data-row="${ri}" data-axis="${i}" aria-pressed="${sel[i] === ri}">${text}</button>`
          : `<span class="measure-val ${ax.toLowerCase()}">${text}</span>`;
      }).join('');
      return `<div class="measure-row">${head}${chips}</div>`;
    }).join('');
    if (rows.length === 1) html += `<div class="muted">Werte in mm, gemessen vom Nullpunkt. Zweiten Punkt anklicken für den Abstand.</div>`;
    if (canPick) {
      const chosen = sel.map((r, i) => (r === null ? null : `${rows[r].delta ? 'Δ' : ''}${AX[i]} ${fmt(rows[r].v.getComponent(i))}`)).filter(Boolean);
      html += `<div class="measure-actions">
        <button type="button" class="btn small accent" data-apply ${chosen.length ? '' : 'disabled'}>Nullpunkt verschieben${chosen.length ? `: ${chosen.join(', ')}` : ''}</button>
        <span class="muted">${chosen.length ? '' : 'Werte anklicken, die übernommen werden sollen.'}</span></div>`;
    }
    panel.innerHTML = html;
    panel.querySelectorAll<HTMLButtonElement>('[data-axis]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const ri = Number(el.dataset.row);
      const i = Number(el.dataset.axis);
      sel[i] = sel[i] === ri ? null : ri; // je Achse höchstens ein Wert
      render();
    }));
    panel.querySelectorAll<HTMLButtonElement>('.measure-label[data-row]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const ri = Number(el.dataset.row);
      const all = sel.every((r) => r === ri);
      sel = sel.map(() => (all ? null : ri));
      render();
    }));
    panel.querySelector<HTMLButtonElement>('[data-apply]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      // genau den angezeigten (auf 0,1 mm gerundeten) Wert übernehmen
      const shift = sel.map((r, i) => (r === null ? 0 : Math.round(rows[r].v.getComponent(i) * 10) / 10)) as [number, number, number];
      opts.onSetOrigin?.(shift);
    });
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
