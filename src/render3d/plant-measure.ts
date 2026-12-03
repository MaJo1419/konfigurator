import * as THREE from 'three';
import type { Snapper } from './snap';

/**
 * 0.227 Messen in der Anlage (3D und Grundriss): Punkte an Maschinen anklicken – rastet auf Ecken, Kreis-/Bogenmitten,
 * Kantenmitten, Kanten und Flächen ein (wie das Messen im Admin), dazu Linienenden der Hintergründe (DWG/DXF) und
 * der Boden. Zwei Punkte = ein Maß (Abstand + ΔX/ΔY/ΔZ); mehrere Maße bleiben stehen, bis man sie löscht oder das
 * Werkzeug ausschaltet. Ziehen dreht weiterhin die Ansicht.
 */
export interface MeasureSource { obj: THREE.Object3D; holder: THREE.Object3D }

export interface PlantMeasure {
  readonly active: boolean;
  setActive(on: boolean): void;
  /** einmal je Bild: Marken gleich groß halten, Beschriftungen nachführen */
  frame(): void;
  /**
   * 0.330: Fangpunkt an den echten Maschinenkanten unter dem Zeiger (Ecke, Kreis-/Bogenmitte, Kantenmitte, Kante) –
   * auch wenn das Messen aus ist (z. B. Unterbau zeichnen). Beim ersten Aufruf wird das Fangen nachgeladen (null).
   */
  snapAt(clientX: number, clientY: number): { p: THREE.Vector3; label: string } | null;
  dispose(): void;
}

type Kind = 'Ecke' | 'Kreismitte' | 'Bogenmitte' | 'Kantenmitte' | 'Kante' | 'Fläche' | 'DWG-Punkt' | 'Scanpunkt' | 'Boden';
const PRIO: Record<Kind, number> = { Ecke: 0, 'DWG-Punkt': 0, Scanpunkt: 3, Kreismitte: 1, Bogenmitte: 1, Kantenmitte: 2, Kante: 3, Fläche: 4, Boden: 5 };
interface Hit { p: THREE.Vector3; kind: Kind; label: string; d: number }
interface Measure { a: Hit; b: Hit; line: THREE.Line; marks: THREE.Mesh[]; tag: HTMLElement }

const round1 = (v: number) => Math.round(v * 10) / 10 + 0;
export const fmtMm = (v: number) => round1(v).toLocaleString('de-DE', { maximumFractionDigits: 1 });
/** Fang-Weite in Pixeln für Linienenden der Hintergründe */
const BG_PX = 12;
/** so weit um den Umriss einer Maschine (Pixel) wird noch gefangen */
const NEAR_PX = 18;

export function createPlantMeasure(ctx: {
  container: HTMLElement;
  dom: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  /** sichtbare, geladene Maschinen */
  sources(): MeasureSource[];
  /** Linienenden der sichtbaren Hintergründe (x, y, z, x, y, z …, Welt-mm) */
  backdropPoints(): Float32Array | null;
  /** Punktwolken: vorderster Scanpunkt am Sichtstrahl (höchstens `tol` mm daneben) */
  cloudPick?(ray: THREE.Ray, tol: number): THREE.Vector3 | null;
  /** Werkzeug an/aus (Knopf oben) */
  onActive?(on: boolean): void;
}): PlantMeasure {
  const { container, dom, scene, camera } = ctx;
  let active = false;

  // ---------- Fangen je Maschine (Körperkanten werden einmal vorbereitet) ----------
  const snappers = new Map<THREE.Object3D, { s: Snapper; box: THREE.Box3 }>();
  let snapMod: typeof import('./snap') | null = null;
  const getMod = async () => (snapMod ??= await import('./snap'));
  function snapperOf(src: MeasureSource) {
    let e = snappers.get(src.obj);
    if (!e && snapMod) {
      // Kasten im Koordinatensystem der Gruppe (wandert mit, wenn die Maschine verschoben wird)
      src.holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(src.obj).applyMatrix4(src.holder.matrixWorld.clone().invert());
      e = { s: snapMod.createSnapper(src.obj, src.holder, () => camera, dom), box };
      snappers.set(src.obj, e);
    }
    return e ?? null;
  }
  /** beim Einschalten alle Maschinen nacheinander vorbereiten (mit Fortschritt) */
  let prepToken = 0;
  async function prepareAll() {
    const token = ++prepToken;
    await getMod();
    const list = ctx.sources();
    // Maschinen, die es nicht mehr gibt, vergessen
    const alive = new Set(list.map((s) => s.obj));
    for (const k of [...snappers.keys()]) if (!alive.has(k)) snappers.delete(k);
    const todo = list.filter((s) => !snappers.has(s.obj));
    for (let i = 0; i < todo.length; i++) {
      if (token !== prepToken || !active) return;
      if (todo.length > 2) setHint(`Kanten werden vorbereitet … ${i + 1} / ${todo.length}`);
      await new Promise((r) => setTimeout(r, 16));
      snapperOf(todo[i]);
    }
    if (token === prepToken && active) drawPanel();
  }

  // ---------- Anzeige im 3D ----------
  const group = new THREE.Group();
  group.renderOrder = 30;
  scene.add(group);
  const markerGeo = new THREE.SphereGeometry(1, 16, 12);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false, transparent: true });
  const lineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false, transparent: true });
  const rubberMat = new THREE.LineDashedMaterial({ color: 0xf59e0b, depthTest: false, transparent: true, dashSize: 1, gapSize: 1 });
  const ringGeo = new THREE.RingGeometry(0.72, 1, 28);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false, transparent: true, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 32;
  ring.visible = false;
  scene.add(ring);
  const rubber = new THREE.Line(new THREE.BufferGeometry(), rubberMat);
  rubber.renderOrder = 31;
  rubber.visible = false;
  scene.add(rubber);

  const layer = document.createElement('div');
  layer.className = 'pm-layer';
  container.append(layer);
  const tip = document.createElement('div');
  tip.className = 'snap-tip';
  tip.hidden = true;
  layer.append(tip);
  const liveTag = document.createElement('div');
  liveTag.className = 'pm-tag live';
  liveTag.hidden = true;
  layer.append(liveTag);
  const panel = document.createElement('div');
  panel.className = 'pm-panel';
  panel.hidden = true;
  container.append(panel);
  for (const t of ['pointerdown', 'pointerup', 'wheel'] as const) panel.addEventListener(t, (e) => e.stopPropagation());

  const done: Measure[] = [];
  let first: { hit: Hit; mark: THREE.Mesh } | null = null;
  let hover: Hit | null = null;
  /** zuletzt angeklicktes Maß (im Fenster ausführlich) */
  let focus = -1;

  const mark = (p: THREE.Vector3, color?: number) => {
    const m = new THREE.Mesh(markerGeo, color ? new THREE.MeshBasicMaterial({ color, depthTest: false }) : markerMat);
    m.position.copy(p);
    m.renderOrder = 33;
    group.add(m);
    return m;
  };

  // ---------- Suchen unter dem Zeiger ----------
  const rc = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const v3 = new THREE.Vector3();
  const worldPerPx = () => {
    const h = dom.getBoundingClientRect().height || 1;
    return (camera.top - camera.bottom) / camera.zoom / h;
  };
  function screenOf(p: THREE.Vector3, rect: DOMRect) {
    v3.copy(p).project(camera);
    return { x: (v3.x + 1) / 2 * rect.width, y: (1 - v3.y) / 2 * rect.height };
  }
  /** Ist der Punkt von einer anderen Maschine verdeckt? */
  function hidden(p: THREE.Vector3, objs: THREE.Object3D[], rect: DOMRect): boolean {
    const s = screenOf(p, rect);
    ndc.set((s.x / rect.width) * 2 - 1, -(s.y / rect.height) * 2 + 1);
    rc.setFromCamera(ndc, camera);
    (rc as THREE.Raycaster & { firstHitOnly?: boolean }).firstHitOnly = true;
    const h = rc.intersectObjects(objs, true).find((x) => (x.object as THREE.Mesh).isMesh);
    if (!h) return false;
    const camDist = p.clone().sub(rc.ray.origin).dot(rc.ray.direction);
    return h.distance < camDist - Math.max(1e-3, worldPerPx() * 3);
  }
  function query(cx: number, cy: number): Hit | null {
    const rect = dom.getBoundingClientRect();
    const px = cx - rect.left, py = cy - rect.top;
    const srcs = ctx.sources();
    const hits: Hit[] = [];
    const corner = new THREE.Vector3();
    for (const src of srcs) {
      // nur Maschinen in der Nähe des Zeigers fragen (Umriss auf dem Bildschirm)
      const known = snappers.get(src.obj);
      const box = known?.box ?? new THREE.Box3().setFromObject(src.obj).applyMatrix4(src.holder.matrixWorld.clone().invert());
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(src.holder.matrixWorld);
        const s = screenOf(corner, rect);
        x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
      }
      if (px < x0 - NEAR_PX || px > x1 + NEAR_PX || py < y0 - NEAR_PX || py > y1 + NEAR_PX) continue;
      const e = snapperOf(src);
      const r = e?.s.query(cx, cy);
      if (!r) continue;
      const s = screenOf(r.point, rect);
      hits.push({ p: r.point.clone(), kind: r.kind, label: r.label, d: r.kind === 'Fläche' ? 0 : Math.hypot(s.x - px, s.y - py) });
    }
    // Linienenden der Hintergründe
    const bg = ctx.backdropPoints();
    if (bg) {
      let best = -1, bd = BG_PX;
      const p = new THREE.Vector3();
      for (let i = 0; i < bg.length; i += 3) {
        p.set(bg[i], bg[i + 1], bg[i + 2]);
        const s = screenOf(p, rect);
        const d = Math.hypot(s.x - px, s.y - py);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) hits.push({ p: new THREE.Vector3(bg[best], bg[best + 1], bg[best + 2]), kind: 'DWG-Punkt', label: 'Hintergrund · Linienende', d: bd });
    }
    // Punktwolken: vorderster Scanpunkt unter dem Zeiger
    if (ctx.cloudPick) {
      ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      rc.setFromCamera(ndc, camera);
      const q = ctx.cloudPick(rc.ray, worldPerPx() * BG_PX * 0.5);
      if (q) { const s = screenOf(q, rect); hits.push({ p: q, kind: 'Scanpunkt', label: 'Punktwolke · Scanpunkt', d: Math.hypot(s.x - px, s.y - py) }); }
    }
    hits.sort((a, b) => PRIO[a.kind] - PRIO[b.kind] || a.d - b.d);
    const objs = srcs.map((s) => s.obj);
    for (const h of hits) {
      if (h.kind !== 'Fläche' && hidden(h.p, objs, rect)) continue;
      return h;
    }
    // nichts getroffen: Punkt auf dem Boden (z = 0)
    ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    rc.setFromCamera(ndc, camera);
    const f = new THREE.Vector3();
    if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), f)) return { p: f, kind: 'Boden', label: 'Boden (frei)', d: 0 };
    return null;
  }

  // ---------- Bedienung ----------
  let down: { x: number; y: number; id: number } | null = null;
  let pending: { x: number; y: number } | null = null;
  let raf = 0;
  const onDown = (e: PointerEvent) => {
    if (!active || e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    hidePreview();
  };
  const onUp = (e: PointerEvent) => {
    if (!active || !down || e.pointerId !== down.id) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return; // gezogen = Ansicht gedreht
    pick(e.clientX, e.clientY);
  };
  const onMove = (e: PointerEvent) => {
    if (!active || down || e.pointerType === 'touch') return;
    pending = { x: e.clientX, y: e.clientY };
    raf ||= requestAnimationFrame(() => { raf = 0; if (pending && active) preview(pending.x, pending.y); });
  };
  const onLeave = () => { hover = null; hidePreview(); };
  const onKey = (e: KeyboardEvent) => {
    if (!active || e.key !== 'Escape' || (e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
    e.stopPropagation();
    if (first) { group.remove(first.mark); first = null; rubber.visible = false; liveTag.hidden = true; drawPanel(); } else setActive(false);
  };
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointerup', onUp);
  dom.addEventListener('pointermove', onMove);
  dom.addEventListener('pointerleave', onLeave);
  window.addEventListener('keydown', onKey, true);

  function hidePreview() { ring.visible = false; tip.hidden = true; if (!first) liveTag.hidden = true; }

  function preview(cx: number, cy: number) {
    hover = query(cx, cy);
    if (!hover) { hidePreview(); rubber.visible = false; liveTag.hidden = true; return; }
    ring.position.copy(hover.p);
    ring.visible = true;
    tip.hidden = false;
    tip.textContent = hover.label;
    if (first) {
      const g = rubber.geometry;
      g.setFromPoints([first.hit.p, hover.p]);
      rubber.computeLineDistances();
      rubber.visible = true;
      liveTag.hidden = false;
      liveTag.textContent = `${fmtMm(first.hit.p.distanceTo(hover.p))} mm`;
    }
  }

  function pick(cx: number, cy: number) {
    const h = query(cx, cy);
    if (!h) return;
    if (!first) {
      first = { hit: h, mark: mark(h.p) };
      drawPanel();
      return;
    }
    const a = first.hit;
    if (a.p.distanceTo(h.p) < 1e-6) return;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a.p, h.p]), lineMat);
    line.renderOrder = 31;
    group.add(line);
    const tag = document.createElement('div');
    tag.className = 'pm-tag';
    layer.append(tag);
    done.push({ a, b: h, line, marks: [first.mark, mark(h.p)], tag });
    focus = done.length - 1;
    first = null;
    rubber.visible = false;
    liveTag.hidden = true;
    drawPanel();
  }

  function removeAt(i: number) {
    const m = done[i];
    if (!m) return;
    group.remove(m.line, ...m.marks);
    m.line.geometry.dispose();
    m.tag.remove();
    done.splice(i, 1);
    focus = Math.min(focus, done.length - 1);
    drawPanel();
  }
  function clearAll() {
    while (done.length) removeAt(done.length - 1);
    if (first) { group.remove(first.mark); first = null; }
    rubber.visible = false;
    liveTag.hidden = true;
    focus = -1;
  }

  // ---------- Fenster ----------
  function setHint(text: string) {
    panel.hidden = false;
    const body = panel.querySelector('[data-pm-hint]');
    if (body) body.textContent = text;
    else drawPanel(text);
  }
  const AX = ['X', 'Y', 'Z'] as const;
  const chips = (v: THREE.Vector3, delta: boolean) => AX.map((ax, i) =>
    `<span class="measure-val ${ax.toLowerCase()}">${delta ? 'Δ' : ''}${ax} ${fmtMm(Math.abs(v.getComponent(i)))}</span>`).join('');
  function drawPanel(hint?: string) {
    if (!active) { panel.hidden = true; return; }
    const m = done[focus];
    const text = hint ?? (first ? 'Jetzt den 2. Punkt anklicken.' : done.length ? 'Nächstes Maß: wieder zwei Punkte anklicken.' : 'Zwei Punkte anklicken – Ecken, Kreismitten, Kantenmitten und Kanten rasten ein (blauer Ring zeigt vorher, wo).');
    let html = `<div class="pm-head"><strong>📏 Messen</strong><span class="pm-hint" data-pm-hint>${text}</span>
      <button type="button" class="icon-btn" data-pm="close" title="Messen beenden (Esc)" aria-label="Messen beenden">✕</button></div>`;
    if (first && !m) {
      html += `<div class="measure-row"><span class="measure-label">Punkt 1 <span class="snap-kind">${first.hit.label}</span></span>${chips(first.hit.p, false)}</div>`;
    }
    if (m) {
      const d = m.b.p.clone().sub(m.a.p);
      html += `<div class="measure-row pm-main"><span class="measure-label total">Maß ${focus + 1}: ${fmtMm(d.length())} mm</span>${chips(d, true)}</div>
        <div class="pm-from muted small">von ${m.a.label} nach ${m.b.label} · waagrecht ${fmtMm(Math.hypot(d.x, d.y))} mm</div>`;
    }
    if (done.length > 1) {
      html += `<div class="pm-list">${done.map((x, i) => `<span class="pm-chip${i === focus ? ' on' : ''}"><button type="button" data-pm-focus="${i}" title="Maß ${i + 1} zeigen">${i + 1}: ${fmtMm(x.a.p.distanceTo(x.b.p))}</button><button type="button" data-pm-del="${i}" title="Maß ${i + 1} löschen" aria-label="Maß ${i + 1} löschen">✕</button></span>`).join('')}</div>`;
    }
    if (done.length) {
      html += `<div class="measure-actions">${done.length === 1 ? '<button type="button" class="btn small" data-pm-del="0">Maß löschen</button>' : '<button type="button" class="btn small" data-pm="clear">Alle löschen</button>'}</div>`;
    }
    panel.innerHTML = html;
    panel.hidden = false;
    done.forEach((x, i) => x.tag.classList.toggle('on', i === focus));
  }
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    if (b.dataset.pm === 'close') setActive(false);
    else if (b.dataset.pm === 'clear') { clearAll(); drawPanel(); }
    else if (b.dataset.pmDel !== undefined) removeAt(Number(b.dataset.pmDel));
    else if (b.dataset.pmFocus !== undefined) { focus = Number(b.dataset.pmFocus); drawPanel(); }
  });

  function setActive(on: boolean) {
    if (on === active) return;
    active = on;
    container.classList.toggle('pm-on', on);
    if (!on) { clearAll(); hidePreview(); prepToken++; panel.hidden = true; }
    else { drawPanel(); void prepareAll(); }
    ctx.onActive?.(on);
  }

  const tmp = new THREE.Vector3();
  return {
    get active() { return active; },
    setActive,
    snapAt(cx, cy) {
      if (!snapMod) { void getMod(); return null; }
      const h = query(cx, cy);
      return h && h.kind !== 'Fläche' && h.kind !== 'Boden' && h.kind !== 'DWG-Punkt' ? { p: h.p, label: h.label } : null;
    },
    frame() {
      if (!active) return;
      const k = worldPerPx();
      ring.scale.setScalar(k * 9);
      ring.quaternion.copy(camera.quaternion);
      group.children.forEach((c) => { if ((c as THREE.Mesh).isMesh) c.scale.setScalar(k * 4.5); });
      if (rubber.visible) { rubberMat.dashSize = k * 8; rubberMat.gapSize = k * 5; }
      const rect = dom.getBoundingClientRect();
      const put = (el: HTMLElement, p: THREE.Vector3, dx = 0, dy = 0) => {
        const s = screenOf(p, rect);
        el.style.transform = `translate(${Math.round(s.x + dx)}px, ${Math.round(s.y + dy)}px) translate(-50%, -50%)`;
      };
      for (const m of done) {
        m.tag.textContent = `${fmtMm(m.a.p.distanceTo(m.b.p))} mm`;
        put(m.tag, tmp.copy(m.a.p).add(m.b.p).multiplyScalar(0.5));
      }
      if (!liveTag.hidden && first && hover) put(liveTag, tmp.copy(first.hit.p).add(hover.p).multiplyScalar(0.5));
      if (!tip.hidden && hover) { const s = screenOf(hover.p, rect); tip.style.left = `${s.x + 14}px`; tip.style.top = `${s.y - 28}px`; }
    },
    dispose() {
      setActive(false);
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('keydown', onKey, true);
      cancelAnimationFrame(raf);
      scene.remove(group, ring, rubber);
      layer.remove(); panel.remove();
      markerGeo.dispose(); markerMat.dispose(); lineMat.dispose(); rubberMat.dispose(); ringGeo.dispose(); ringMat.dispose(); rubber.geometry.dispose();
      snappers.clear();
    },
  };
}
