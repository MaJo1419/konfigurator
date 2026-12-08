import * as THREE from 'three';
import type { Snapper, SnapKind as EdgeKind, SnapResult as EdgeResult } from './snap';

/** 0.424: zusätzlich die Mitte der Anschlusspunkt-Kreuze */
type SnapKind = EdgeKind | 'Anschlusspunkt';
type SnapResult = Omit<EdgeResult, 'kind'> & { kind: SnapKind };

/**
 * Messen in der 3D-Ansicht: Punkt anklicken (rastet auf Ecken, Kantenmitten und Kanten ein,
 * Vorschau beim Darüberfahren), Koordinaten bezogen auf den Nullpunkt anzeigen,
 * zweiter Punkt → Abstand und ΔX/ΔY/ΔZ. Gewählte Werte lassen sich vor dem Verschieben überschreiben.
 */
export interface MeasureOptions {
  /** Nullpunkt um diese Werte verschieben (mm je Achse, 0 = Achse bleibt) */
  onSetOrigin?: (p: [number, number, number]) => void;
  /** gemessenen Punkt als Anschlusspunkt übernehmen (Asset-Koordinaten, mm) */
  onAddPort?: (p: [number, number, number]) => void;
  /** gemessenen Punkt als Einfügepunkt YE übernehmen (Asset-Koordinaten, mm) */
  onSetInsert?: (p: [number, number, number]) => void;
}

const round1 = (v: number) => Math.round(v * 10) / 10 + 0;
const fmt = (v: number) => round1(v).toLocaleString('de-DE', { maximumFractionDigits: 1 });
/** Zahl aus einem Eingabefeld (Komma oder Punkt; Tausenderpunkte erlaubt, wenn ein Komma folgt) */
function parseNum(s: string): number | null {
  let t = s.trim().replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return t !== '' && Number.isFinite(n) ? n : null;
}

export function createMeasureTool(ctx: {
  container: HTMLElement;
  dom: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: () => THREE.Camera;
  target: () => THREE.Object3D | null;
  holder: THREE.Object3D;
  opts: MeasureOptions;
  /** wird beim Einschalten aufgerufen (anderes Werkzeug aus) */
  onActivate?: () => void;
  /** 0.424: zusätzliche Fangpunkte (sichtbare Anschlusspunkte, Mitte des Kreuzes) – haben Vorrang */
  extraSnaps?: () => { p: THREE.Vector3; label: string }[];
}) {
  const { container, dom, scene, opts } = ctx;
  let active = false;
  const points: { p: THREE.Vector3; kind: SnapKind; label: string }[] = [];
  /** Gewählte Werte je Achse: Zeile 0 = Punkt 1, 1 = Punkt 2, 2 = Abstand (null = Achse nicht gewählt) */
  let sel: (number | null)[] = [null, null, null];
  /** von Hand überschriebene Werte je Achse */
  let manual: (string | null)[] = [null, null, null];

  // Fangen: wird beim ersten Messen für das aktuelle Modell vorbereitet
  let snapper: Snapper | null = null;
  let snapFor: THREE.Object3D | null = null;
  let preparing: Promise<Snapper | null> | null = null;
  async function getSnapper(): Promise<Snapper | null> {
    const target = ctx.target();
    if (!target) return null;
    if (snapper && snapFor === target) return snapper;
    if (preparing) return preparing;
    preparing = (async () => {
      setHint('Kanten werden vorbereitet …');
      await new Promise((r) => setTimeout(r, 30)); // Hinweis erst anzeigen
      const { createSnapper } = await import('./snap');
      snapper?.dispose();
      snapper = createSnapper(target, ctx.holder, ctx.camera, dom);
      snapFor = target;
      if (active && !points.length) setHint();
      return snapper;
    })().finally(() => { preparing = null; });
    return preparing;
  }

  // Anzeige im 3D-Raum (immer sichtbar, auch hinter dem Modell)
  const group = new THREE.Group();
  scene.add(group);
  const markerGeo = new THREE.SphereGeometry(1, 16, 12);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const lineMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, depthTest: false });
  const markers: THREE.Mesh[] = [];
  // Vorschau beim Darüberfahren: Ring + Beschriftung
  const ringGeo = new THREE.RingGeometry(0.75, 1, 24);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 22;
  ring.visible = false;
  scene.add(ring);
  const tip = document.createElement('div');
  tip.className = 'snap-tip';
  tip.hidden = true;
  container.append(tip);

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
    if (on && !active) ctx.onActivate?.();
    active = on;
    btn.classList.toggle('on', on);
    container.classList.toggle('measuring', on);
    clear();
    hidePreview();
    if (on) { setHint(); void getSnapper(); }
  }

  function setHint(text = 'Klicke einen Punkt im Modell an. Ecken, Kreismitten, Kantenmitten und Kanten rasten ein, der blaue Ring zeigt vorher, wo.') {
    panel.hidden = false;
    panel.innerHTML = `<strong>Messen</strong><span>${text}</span>`;
  }

  function clear() {
    points.length = 0;
    sel = [null, null, null];
    manual = [null, null, null];
    markers.length = 0;
    group.children.slice().forEach((c) => { group.remove(c); if (c instanceof THREE.Line) c.geometry.dispose(); });
    panel.hidden = true;
    panel.innerHTML = '';
  }

  function hidePreview() { ring.visible = false; tip.hidden = true; }

  // Klick (ohne Ziehen) erkennen – Ziehen dreht weiterhin die Ansicht
  let down: { x: number; y: number } | null = null;
  let dragging = false;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; dragging = true; hidePreview(); };
  const onUp = (e: PointerEvent) => {
    dragging = false;
    if (!active || !down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 6) return;
    void pick(e.clientX, e.clientY);
  };
  // Vorschau höchstens einmal je Bild berechnen
  let pending: { x: number; y: number } | null = null;
  let frame = 0;
  const onMove = (e: PointerEvent) => {
    if (!active || dragging || e.pointerType === 'touch') return;
    pending = { x: e.clientX, y: e.clientY };
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (pending) preview(pending.x, pending.y); });
  };
  const onLeave = () => hidePreview();
  dom.addEventListener('pointerdown', onDown);
  dom.addEventListener('pointerup', onUp);
  dom.addEventListener('pointermove', onMove);
  dom.addEventListener('pointerleave', onLeave);

  /** Anschlusspunkt-Kreuz unter dem Zeiger (höchstens 14 px daneben) */
  function extraAt(x: number, y: number): SnapResult | null {
    const list = ctx.extraSnaps?.() ?? [];
    if (!list.length) return null;
    const rect = dom.getBoundingClientRect();
    let best: SnapResult | null = null, bd = 14;
    for (const e of list) {
      const s = e.p.clone().project(ctx.camera());
      const d = Math.hypot(rect.left + ((s.x + 1) / 2) * rect.width - x, rect.top + ((1 - s.y) / 2) * rect.height - y);
      if (d < bd) { bd = d; best = { point: e.p.clone(), kind: 'Anschlusspunkt', label: `Anschlusspunkt ${e.label}` }; }
    }
    return best;
  }

  function preview(x: number, y: number) {
    const ok = snapper && snapFor === ctx.target();
    const r = extraAt(x, y) ?? (ok ? snapper!.query(x, y) : null);
    if (!r) return hidePreview();
    ring.position.copy(r.point);
    ring.quaternion.copy(ctx.camera().quaternion); // Ring zeigt immer zum Betrachter
    ring.visible = true;
    const rect = dom.getBoundingClientRect();
    const s = r.point.clone().project(ctx.camera());
    tip.hidden = false;
    tip.textContent = r.label;
    tip.style.left = `${((s.x + 1) / 2) * rect.width + 14}px`;
    tip.style.top = `${((1 - s.y) / 2) * rect.height - 26}px`;
  }

  async function pick(cx: number, cy: number) {
    const s = await getSnapper();
    const r = extraAt(cx, cy) ?? s?.query(cx, cy);
    if (!r) return;
    if (points.length >= 2) clear();
    sel = [null, null, null];
    manual = [null, null, null];
    points.push({ p: r.point, kind: r.kind, label: r.label });
    const m = new THREE.Mesh(markerGeo, markerMat);
    m.position.copy(r.point);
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
    const rows: { label: string; v: THREE.Vector3; kind?: string; delta?: boolean }[] = [{ label: 'Punkt 1', v: a.p, kind: a.label }];
    if (b) rows.push({ label: 'Punkt 2', v: b.p, kind: b.label }, { label: `Abstand ${fmt(b.p.distanceTo(a.p))} mm`, v: b.p.clone().sub(a.p), delta: true });
    return rows;
  };

  function render() {
    panel.hidden = false;
    const rows = rowsOf();
    const canPick = !!opts.onSetOrigin;
    let html = rows.map((r, ri) => {
      const label = `${r.label}${r.kind ? ` <span class="snap-kind">${r.kind}</span>` : ''}`;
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
      const chosen = sel.map((r, i) => (r === null ? '' : `<label class="measure-edit ${AX[i].toLowerCase()}">${rows[r].delta ? 'Δ' : ''}${AX[i]}
          <input type="text" inputmode="decimal" data-edit="${i}" value="${manual[i] ?? fmt(rows[r].v.getComponent(i))}" /></label>`)).join('');
      html += `<div class="measure-actions">${chosen
        ? `${chosen}<button type="button" class="btn small accent" data-apply>Nullpunkt verschieben</button>`
        : `<span class="muted">Werte anklicken, die übernommen werden sollen.</span>`}</div>`;
    }
    if (opts.onAddPort) {
      html += `<div class="measure-actions">${points.map((_, i) => `<button type="button" class="btn small" data-add-port="${i}">＋ Punkt ${i + 1} als Anschlusspunkt</button>`).join('')}</div>`;
    }
    if (opts.onSetInsert) {
      html += `<div class="measure-actions">${points.map((_, i) => `<button type="button" class="btn small ins" data-set-insert="${i}">◆ Punkt ${i + 1} als Einfügepunkt YE</button>`).join('')}</div>`;
    }
    panel.innerHTML = html;
    panel.querySelectorAll<HTMLButtonElement>('[data-add-port]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = points[Number(el.dataset.addPort)]?.p;
      if (p) opts.onAddPort?.([round1(p.x), round1(p.y), round1(p.z)]);
    }));
    panel.querySelectorAll<HTMLButtonElement>('[data-set-insert]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const p = points[Number(el.dataset.setInsert)]?.p;
      if (p) opts.onSetInsert?.([round1(p.x), round1(p.y), round1(p.z)]);
    }));
    panel.querySelectorAll<HTMLButtonElement>('[data-axis]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const ri = Number(el.dataset.row);
      const i = Number(el.dataset.axis);
      sel[i] = sel[i] === ri ? null : ri; // je Achse höchstens ein Wert
      manual[i] = null;
      render();
    }));
    panel.querySelectorAll<HTMLButtonElement>('.measure-label[data-row]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      const ri = Number(el.dataset.row);
      const all = sel.every((r) => r === ri);
      sel = sel.map(() => (all ? null : ri));
      manual = [null, null, null];
      render();
    }));
    panel.querySelectorAll<HTMLInputElement>('[data-edit]').forEach((el) => {
      el.addEventListener('input', () => {
        manual[Number(el.dataset.edit)] = el.value;
        el.classList.toggle('invalid', parseNum(el.value) === null);
      });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
      el.addEventListener('focus', () => el.select());
    });
    panel.querySelector<HTMLButtonElement>('[data-apply]')?.addEventListener('click', (e) => { e.stopPropagation(); apply(); });
  }

  function apply() {
    const rows = rowsOf();
    const shift: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const r = sel[i];
      if (r === null) continue;
      // genau den angezeigten bzw. eingetippten Wert übernehmen
      const n = manual[i] !== null ? parseNum(manual[i]!) : round1(rows[r].v.getComponent(i));
      if (n === null) {
        panel.querySelector<HTMLInputElement>(`[data-edit="${i}"]`)?.focus();
        return;
      }
      shift[i] = n;
    }
    opts.onSetOrigin?.(shift);
  }

  return {
    button: btn,
    setActive,
    /** Marker und Ring bleiben auf dem Bildschirm gleich groß */
    update(worldPerPx: number) {
      markers.forEach((m) => m.scale.setScalar(worldPerPx * 5));
      ring.scale.setScalar(worldPerPx * 9);
    },
    /** Nach einer Änderung des Nullpunkts oder Modells stimmen die Punkte nicht mehr */
    reset() { clear(); hidePreview(); if (active) setHint(); },
    dispose() {
      dom.removeEventListener('pointerdown', onDown);
      dom.removeEventListener('pointerup', onUp);
      dom.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(frame);
      clear();
      snapper?.dispose();
      scene.remove(group, ring);
      tip.remove();
      markerGeo.dispose(); markerMat.dispose(); lineMat.dispose(); ringGeo.dispose(); ringMat.dispose();
    },
  };
}
