import * as THREE from 'three';
import {
  canRemovePoint, cleanSub, deleteSeg, removePoint, segText, setSegLength, splitSeg, subLayout, subName, KIND_TEXT, PROFILES, SUB, SUB_DEFAULT,
  profileOf, type SubCross, type SubKind, type SubLayout, type SubPost, type Substructure, type SXY, type V2,
} from '@/domain/substructure';
import type { Box2 } from '@/domain/walkway';
import type { PlantScene, SceneInput } from '@/render3d/plant-scene';
import { buildSubObject, disposeSub, type SubSel } from '@/render3d/substructure-object';
import { esc } from '@/ui/dom';

/**
 * 0.330 (Basti, 2026-11-30): Knopf „Unterbau“ – Fundament & Stahlunterbau per Skizze wie der Zaun.
 *  - „Unterbau zeichnen“: Draufsicht, Punkte A → B → C … klicken (Raster 250 mm, 45°, rastet an Maschinen-Ecken und -Kanten,
 *    Hallenstützen und anderen Unterbau-Punkten ein), Doppelklick/Enter = fertig. Die Linie ist die Mitte des Scheibenpaars.
 *  - Abschnitt anklicken → Fundament / Stahlträger / Lücke umstellen, Länge eintippen, teilen; ziehen = Abschnitt entlang
 *    der Linie verschieben (Umschalt = frei).
 *  - Weiße Griffe an den Punkten ziehen = Längen ändern.
 *  - Stützen und Querlage anklicken → ziehen = verschieben, Entf = löschen; „＋ Stütze“/„＋ Querlage“ und dann klicken = hinzufügen.
 */
export interface SubstructurePanel {
  sync(): void;
  attach(scene: PlantScene): void;
  dispose(): void;
}

export function createSubstructurePanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  readOnly(): boolean;
  subs(): Substructure[];
  /** Nullpunkt des ersten Elements; null = noch keine Maschine (dann 0/0) */
  origin(): { x: number; y: number } | null;
  /** Unterkante Maschine (Welt-Z) = Oberkante Scheiben/Träger; 0 = unbekannt */
  top(): number;
  machines(): Box2[];
  /** weitere Fangpunkte (Hallenstützen-Ecken) in Welt-mm */
  snapPts(): V2[];
  grid(): number;
  clearMachine(): void;
  save(list: Substructure[]): void;
  onReadOnlyTry(): void;
}): SubstructurePanel {
  let scene: PlantScene | null = null;
  let selId: string | null = null;
  /** gewähltes Teil (Abschnitt, Stütze, Querlage) des gewählten Unterbaus */
  let sel: SubSel | null = null;
  /** im 3D angeklickt – Tasten (Entf, Esc) wirken */
  let active = false;
  /** „＋ Stütze“ / „＋ Querlage“: nächster Klick setzt eins */
  let addMode: 'post' | 'cross' | null = null;
  /** 0.334: angeklickter Punkt (weißer Griff) – Entf löscht ihn */
  let selPt: number | null = null;
  const root = new THREE.Group();
  root.name = 'substructures';
  const handles = new THREE.Group();
  handles.name = 'sub-ui';
  root.add(handles);

  const pop = document.createElement('div');
  pop.className = 'bd-pop sub-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Fundament und Stahlunterbau');
  o.host.append(pop);

  const tip = document.createElement('div');
  tip.className = 'fence-tip';
  tip.hidden = true;
  document.body.append(tip);
  const showTip = (html: string | null, x = 0, y = 0) => {
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html;
    tip.hidden = false;
    tip.style.left = `${Math.round(x + 18)}px`;
    tip.style.top = `${Math.round(y + 18)}px`;
  };

  /** 0.332: kleine Auswahl am angeklickten Abschnitt: Fundament / Stahlträger / Lücke */
  const chooser = document.createElement('div');
  chooser.className = 'sub-chooser';
  chooser.hidden = true;
  chooser.setAttribute('role', 'toolbar');
  document.body.append(chooser);
  let chooserSeg = -1;
  function showChooser(seg: number, x: number, y: number) {
    const s = cur();
    if (!s || seg < 0 || seg >= s.segs.length) { hideChooser(); return; }
    chooserSeg = seg;
    const L = Math.hypot(s.pts[seg + 1].x - s.pts[seg].x, s.pts[seg + 1].y - s.pts[seg].y);
    const R = o.readOnly() ? ' disabled' : '';
    chooser.innerHTML = `<span class="sub-ch-t"><b>${letter(seg)}–${letter(seg + 1)}</b> ${fmt(L)} mm</span>${(['fund', 'steel', 'none'] as SubKind[]).map((k) =>
      `<button type="button" class="seg-k${s.segs[seg].kind === k ? ' on' : ''}" data-ch-kind="${k}" aria-pressed="${s.segs[seg].kind === k}"${R}>${KIND_TEXT[k]}</button>`).join('')}${s.segs[seg].kind === 'steel' ? dzIn(`data-ch-dz`, s.segs[seg].dz ?? 0, R) : ''}`;
    chooser.hidden = false;
    const w = chooser.offsetWidth, h = chooser.offsetHeight;
    chooser.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)))}px`;
    chooser.style.top = `${Math.round(Math.max(8, y - h - 22))}px`;
  }
  function hideChooser() { chooser.hidden = true; chooserSeg = -1; }
  chooser.addEventListener('pointerdown', (e) => e.stopPropagation());
  chooser.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ch-kind]');
    const s = cur();
    if (!b || !s || chooserSeg < 0) return;
    const i = chooserSeg, k = b.dataset.chKind as SubKind;
    sel = { part: k === 'steel' ? 'beam' : 'fund', seg: i };
    const r = chooser.getBoundingClientRect();
    patch(s, { segs: s.segs.map((x, j) => (j === i ? { ...(k === 'steel' && x.dz ? { dz: x.dz } : {}), kind: k } : x)) });
    showChooser(i, r.left + r.width / 2, r.bottom + 22);
  });
  // 0.430 (Basti): Stahlträger-Abschnitt um ein Maß absenken (−) / anheben (+)
  chooser.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    const s = cur();
    if (!t.matches('[data-ch-dz]') || !s || chooserSeg < 0) return;
    const r = chooser.getBoundingClientRect(), i = chooserSeg;
    setDz(s, i, t.value);
    showChooser(i, r.left + r.width / 2, r.bottom + 22);
  });
  chooser.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.target as HTMLElement).matches('input')) { e.preventDefault(); (e.target as HTMLInputElement).blur(); } });
  function setDz(s: Substructure, i: number, raw: string) {
    const v = Number(String(raw).replace(',', '.').replace('+', ''));
    const dz = Number.isFinite(v) ? Math.round(v) : 0;
    patch(s, { segs: s.segs.map((x, j) => (j === i ? (dz ? { kind: x.kind, dz } : { kind: x.kind }) : x)) });
  }
  function dzIn(attr: string, v: number, R: string) {
    return `<label class="sub-dz" title="Diesen Stahlträger-Abschnitt absenken (z. B. -150) oder anheben (z. B. 150). Die Abschnitte daneben bleiben."><span>Höhe ±</span><input type="number" step="10" ${attr} value="${Math.round(v)}"${R} /><span class="muted small">mm</span></label>`;
  }

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');
  function letter(i: number) { return i < 26 ? String.fromCharCode(65 + i) : `P${i + 1}`; }
  const org = () => o.origin() ?? { x: 0, y: 0 };
  let override: Substructure[] | null = null;
  const list = () => override ?? o.subs();
  const cur = (): Substructure | undefined => list().find((s) => s.id === selId) ?? list()[0];
  const newId = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const layoutOf = (s: Substructure) => subLayout(s, org(), o.top());
  const topOf = (s?: Substructure) => s?.top ?? (o.top() > 0 ? o.top() : SUB.topDefault);

  // ---------- 3D ----------
  let builtKey = '';
  const built = new Map<string, { key: string; obj: THREE.Group }>();

  function pushScene() {
    if (!scene) return;
    const ss = list();
    const og = org(), tp = o.top();
    const key = JSON.stringify([ss, og, tp, selId, sel, active, !pop.hidden, drawing?.pts.length ?? -1]);
    if (key !== builtKey || !root.parent) {
      builtKey = key;
      const ids = new Set(ss.map((s) => s.id));
      for (const [id, b] of built) if (!ids.has(id)) { root.remove(b.obj); disposeSub(b.obj); built.delete(id); }
      ss.forEach((s) => {
        const mySel = s.id === cur()?.id ? sel : null;
        const k = JSON.stringify([s, og, tp, mySel, subName(ss, s.id)]);
        const old = built.get(s.id);
        if (old && old.key === k) { old.obj.visible = !s.hide3d; old.obj.userData.inDrawing = !s.hideDrawing; return; }
        if (old) { root.remove(old.obj); disposeSub(old.obj); }
        const obj = buildSubObject(subLayout(s, og, tp), { id: s.id, name: subName(ss, s.id), glass: !!s.glass, sel: mySel });
        obj.visible = !s.hide3d;
        obj.userData.inDrawing = !s.hideDrawing;
        root.add(obj);
        built.set(s.id, { key: k, obj });
      });
    }
    scene.setSubs(ss.length || drawing ? root : null);
    drawHandles();
  }

  /** Punkte des gewählten Unterbaus als ziehbare Griffe + blaue Mittellinie (bei offenem Fenster oder angeklickt) */
  // 0.332: Griffe nur neu bauen, wenn sich etwas ändert; Formen und Farben geteilt
  let handlesKey = '';
  const hGeo = { disc: new THREE.CylinderGeometry(180, 180, 40, 28), ring: new THREE.TorusGeometry(180, 26, 8, 32) };
  const hMat = {
    line: new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false, transparent: true }),
    disc: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }),
    discOn: new THREE.MeshBasicMaterial({ color: 0x2563eb, depthTest: false, transparent: true, opacity: 0.95 }),
    ring: new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false }),
  };
  function drawHandles() {
    const s = cur();
    const showIt = !((pop.hidden && !active) || drawing) && s && !s.hide3d;
    const og = org();
    const key = showIt ? JSON.stringify([s!.pts, og, topOf(s), drag?.kind === 'pt' ? drag.i : -1]) : '';
    if (key === handlesKey) return;
    handlesKey = key;
    for (const c of [...handles.children]) { handles.remove(c); if ((c as THREE.Line).isLine) (c as THREE.Line).geometry.dispose(); }
    if (!showIt) return;
    const z = topOf(s) + 400;
    const pts = s!.pts;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(og.x + p.x, og.y + p.y, z))), hMat.line);
    line.renderOrder = 9;
    line.userData.glow = true;
    handles.add(line);
    pts.forEach((p, i) => {
      const on = drag?.kind === 'pt' && drag.i === i;
      const m = new THREE.Mesh(hGeo.disc, on ? hMat.discOn : hMat.disc);
      m.rotation.x = Math.PI / 2;
      m.position.set(og.x + p.x, og.y + p.y, z);
      m.renderOrder = 10;
      m.userData.glow = true;
      m.userData.corner = i;
      const ring = new THREE.Mesh(hGeo.ring, hMat.ring);
      ring.position.copy(m.position);
      ring.renderOrder = 11;
      ring.userData.glow = true;
      handles.add(m, ring);
    });
  }

  // ---------- Hilfen ----------
  const planeHit = (ray: THREE.Ray, z: number): V2 | null => {
    const hit = new THREE.Vector3();
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), hit) ? [hit.x, hit.y] : null;
  };
  const mmPerPx = (x: number, y: number, z: number) => {
    if (!scene) return 10;
    const a = planeHit(scene.rayAt(x, y), z), b = planeHit(scene.rayAt(x + 20, y), z);
    return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) / 20 : 10;
  };
  /**
   * Fangpunkte: echte Asset-Punkte/-Kanten (wie Messen), Maschinen-Ecken/-Kanten, Hallenstützen, andere Unterbau-Punkte,
   * Hintergrund; sonst Raster. `z` = Höhe des Treffers (bei Asset-Kanten deren Höhe).
   */
  function snapPt(p: V2, cx: number, cy: number, z: number, skip?: { id: string; i: number }): { p: V2; how: string; z?: number } {
    const ms = scene?.modelSnap(cx, cy);
    if (ms) return { p: [ms.p.x, ms.p.y], how: ms.label, z: ms.p.z };
    const tol = mmPerPx(cx, cy, z) * 14;
    let best: { p: V2; d: number; how: string } | null = null;
    const take = (q: V2, how: string, bias = 0) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) + bias; if (d <= tol && (!best || d < best.d)) best = { p: q, d, how }; };
    for (const m of o.machines()) {
      const nm = m.name ?? 'Maschine';
      const c: V2[] = [[m.min[0], m.min[1]], [m.max[0], m.min[1]], [m.max[0], m.max[1]], [m.min[0], m.max[1]]];
      c.forEach((q) => take(q, `Ecke ${nm}`));
      c.forEach((a, k) => {
        const b = c[(k + 1) % 4];
        take([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], `Kantenmitte ${nm}`);
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
        take([a[0] + dx * t, a[1] + dy * t], `Kante ${nm}`, tol * 0.35);
      });
    }
    for (const q of o.snapPts()) take(q, 'Hallenstütze');
    const og = org();
    for (const s of list()) s.pts.forEach((q, i) => { if (!(skip && skip.id === s.id && skip.i === i)) take([og.x + q.x, og.y + q.y], 'Unterbau-Punkt'); });
    if (scene) { const bg = scene.backdropSnap(p[0], p[1], tol); if (bg) take([bg.x, bg.y], 'Hintergrund'); }
    if (best) { const b = best as { p: V2; how: string }; return { p: b.p, how: b.how }; }
    return { p: [Math.round(p[0] / SUB.snap) * SUB.snap, Math.round(p[1] / SUB.snap) * SUB.snap], how: '' };
  }
  /** nächster Punkt auf dem Linienzug: Abschnitt, Stelle im Abschnitt, Station ab A, Abstand */
  function nearestOnPath(l: SubLayout, q: V2): { seg: number; t: number; st: number; d: number } | null {
    let best: { seg: number; t: number; st: number; d: number } | null = null;
    for (let i = 0; i + 1 < l.world.length; i++) {
      const a = l.world[i], b = l.world[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      const t = Math.max(0, Math.min(L, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L));
      const d = Math.hypot(a[0] + (dx * t) / L - q[0], a[1] + (dy * t) / L - q[1]);
      if (!best || d < best.d) best = { seg: i, t, st: l.stations[i] + t, d };
    }
    return best;
  }
  const step = () => Math.max(10, o.grid() || 100);
  const snapD = (v: number) => Math.round(v / step()) * step();

  /** 0.331: Zeigerbewegungen höchstens einmal je Bild verarbeiten (Fangen + Vorschau sind teuer) */
  let lastDown = { t: -1e9, x: 0, y: 0 };
  let rafId = 0;
  let rafJob: (() => void) | null = null;
  const perFrame = (job: () => void) => {
    rafJob = job;
    if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; const j = rafJob; rafJob = null; j?.(); });
  };

  // ---------- Zeichnen ----------
  /**
   * 0.332 (Basti): erst nur die Linie – Punkte anklicken, nur gerade Strecken (längs oder quer, keine Schrägen),
   * von oben (Draufsicht) oder von der Seite. Kein 3D beim Zeichnen; danach je Abschnitt Fundament / Stahlträger / Lücke.
   */
  type Axis = 'x' | 'y';
  let drawing: { pts: V2[]; hover: V2 | null; axis: Axis; z: number; side: boolean; line: THREE.Line | null; dots: THREE.Points | null; key: string; /** 0.334: Weiterzeichnen an diesem Unterbau */ editId?: string; base: number } | null = null;
  /** Richtung wechseln erst, wenn quer deutlich mehr gezogen wird als längs (und mind. 300 mm) */
  const TURN_RATIO = 1.5, TURN_MM = 300;

  function orthoPt(prev: V2, p: V2, axis: Axis, fanged: boolean): { p: V2; axis: Axis } {
    const dx = p[0] - prev[0], dy = p[1] - prev[1];
    let a = axis;
    if (a === 'y' && Math.abs(dx) > TURN_MM && Math.abs(dx) > Math.abs(dy) * TURN_RATIO) a = 'x';
    else if (a === 'x' && Math.abs(dy) > TURN_MM && Math.abs(dy) > Math.abs(dx) * TURN_RATIO) a = 'y';
    let t = a === 'x' ? dx : dy;
    if (!fanged) t = Math.round(t / 50) * 50;
    return { p: a === 'x' ? [prev[0] + t, prev[1]] : [prev[0], prev[1] + t], axis: a };
  }
  const dotMat = new THREE.PointsMaterial({ color: 0x2563eb, size: 9, sizeAttenuation: false, depthTest: false });
  function drawPreview(cx?: number, cy?: number, how = '') {
    if (!drawing || !scene) return;
    const pts = drawing.pts.concat(drawing.hover ? [drawing.hover] : []);
    const key = JSON.stringify(pts);
    if (key !== drawing.key) {
      drawing.key = key;
      if (drawing.line) { root.remove(drawing.line); drawing.line.geometry.dispose(); drawing.line = null; }
      if (drawing.dots) { root.remove(drawing.dots); drawing.dots.geometry.dispose(); drawing.dots = null; }
      if (pts.length) {
        const v = pts.map((p) => new THREE.Vector3(p[0], p[1], drawing!.z + 30));
        drawing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(v), lineMat);
        drawing.line.renderOrder = 12;
        drawing.dots = new THREE.Points(new THREE.BufferGeometry().setFromPoints(v), dotMat);
        drawing.dots.renderOrder = 13;
        root.add(drawing.line, drawing.dots);
      }
      scene.setSubs(root);
    }
    if (cx === undefined || cy === undefined) return;
    const n = drawing.pts.length;
    if (!n) { showTip(`<b>Linie zeichnen</b><br>Punkt A klicken${how ? ` · rastet ein: ${how}` : ''}<br><span class="muted">Die Linie ist die Mitte zwischen den beiden Scheiben</span>`, cx, cy); return; }
    if (!drawing.hover) return;
    const last = drawing.pts[n - 1];
    const l = Math.hypot(drawing.hover[0] - last[0], drawing.hover[1] - last[1]);
    showTip(`<b>${fmt(l)} mm</b> ${drawing.axis === 'y' ? 'längs' : 'quer'}${how ? ` · rastet ein: ${how}` : ''}<br><span class="muted">nur gerade · zum Abbiegen deutlich zur Seite ziehen · Klick = nächster Punkt · Doppelklick/Enter = fertig · Esc = abbrechen · ⌫ = letzten Punkt weg</span>`, cx, cy);
  }
  const lineMat = new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false });
  /** Punkt unter dem Zeiger: von oben auf der Höhe der Oberkante, von der Seite auf der senkrechten Ebene durch die Linie */
  function drawTarget(ray: THREE.Ray, cx: number, cy: number): { p: V2; how: string; axis: Axis } | null {
    if (!drawing) return null;
    const prev = drawing.pts[drawing.pts.length - 1];
    let q: V2 | null;
    if (Math.abs(ray.direction.z) < 0.5) {
      // Seitenansicht: Ebene senkrecht zur Blickrichtung durch den letzten Punkt (sonst Achse der Anlage)
      const along = Math.abs(ray.direction.x) > Math.abs(ray.direction.y) ? 'x' : 'y';
      const og = org();
      const c = prev ? (along === 'x' ? prev[0] : prev[1]) : (along === 'x' ? og.x : og.y);
      const hit = new THREE.Vector3();
      const n = along === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      q = ray.intersectPlane(new THREE.Plane(n, -c), hit) ? [hit.x, hit.y] : null;
    } else q = planeHit(ray, drawing.z);
    if (!q) return null;
    const r = snapPt(q, cx, cy, drawing.z);
    // 0.333 (Basti): Startpunkt liegt immer genau auf der Förderachse (X = 0 der Anlage) – längs bleibt die Linie dort,
    // das 3D wird symmetrisch nach X+ und X− aufgebaut (Linie = Mitte zwischen den Scheiben)
    if (!prev) return { p: [org().x, r.p[1]], how: r.how ? `${r.how} · X = 0` : 'Förderachse X = 0', axis: drawing.axis };
    const k = orthoPt(prev, r.p, drawing.axis, !!r.how);
    return { p: k.p, how: r.how, axis: k.axis };
  }
  /** Werte für einen neuen Unterbau: wie der gewählte, sonst Vorgaben */
  function draftBase(): Omit<Substructure, 'id' | 'pts' | 'segs'> {
    const b = cur();
    if (!b) return { ...SUB_DEFAULT };
    const { id: _i, pts: _p, segs: _s, name: _n, crosses: _c, posts: _q, hide3d: _h, hideDrawing: _d, glass: _g, ...rest } = b;
    return rest;
  }
  function startDraw(side: boolean, editId?: string) {
    if (!guard() || !scene) return;
    stopDraw();
    setAdd(null);
    hideChooser();
    sel = null;
    selPt = null;
    const ed = editId ? list().find((x) => x.id === editId) : undefined;
    const og = org();
    const pts: V2[] = ed ? ed.pts.map((p) => [og.x + p.x, og.y + p.y] as V2) : [];
    const n = pts.length;
    const axis: Axis = n >= 2 && Math.abs(pts[n - 1][0] - pts[n - 2][0]) > Math.abs(pts[n - 1][1] - pts[n - 2][1]) ? 'x' : 'y';
    drawing = { pts, hover: null, axis, z: topOf(ed ?? cur()), side, line: null, dots: null, key: '', editId: ed?.id, base: n };
    // Weiterzeichnen: in der Ansicht, die gerade eingestellt ist (von oben oder von der Seite)
    if (!ed) {
      if (side) scene.lookFrom(new THREE.Vector3(1, 0, 0)); // von rechts auf die Förderrichtung
      else scene.setView('plan');
    }
    window.addEventListener('keydown', onDrawKey, true);
    draw();
    pushScene();
  }
  function stopDraw(finish = false) {
    if (!drawing) return;
    const d = drawing;
    if (d.line) { root.remove(d.line); d.line.geometry.dispose(); }
    if (d.dots) { root.remove(d.dots); d.dots.geometry.dispose(); }
    drawing = null;
    showTip(null);
    window.removeEventListener('keydown', onDrawKey, true);
    const pts = d.pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) >= SUB.minSeg);
    const ed = d.editId ? list().find((x) => x.id === d.editId) : undefined;
    if (ed) {
      // 0.334: angehängte Strecken sind offen (Lücke), die vorhandenen bleiben wie sie sind
      if (finish && pts.length > ed.pts.length) {
        const og = org();
        const next = cleanSub({ ...ed, pts: pts.map((p) => ({ x: p[0] - og.x, y: p[1] - og.y })), segs: [...ed.segs, ...pts.slice(ed.pts.length).map(() => ({ kind: 'none' as SubKind }))] });
        change(ed.id, next);
      }
    } else if (finish && pts.length >= 2) {
      const og = org();
      const id = newId();
      // 0.332: Abschnitte sind erst offen (Lücke) – danach anklicken und Fundament / Stahlträger wählen
      const s = cleanSub({ ...draftBase(), id, pts: pts.map((p) => ({ x: p[0] - og.x, y: p[1] - og.y })), segs: pts.slice(1).map(() => ({ kind: 'none' as SubKind })) });
      selId = id;
      o.save([...list(), s]);
    }
    builtKey = '';
    draw();
    pushScene();
  }
  const onDrawKey = (e: KeyboardEvent) => {
    if (!drawing) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
    if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); stopDraw(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stopDraw(drawing.pts.length >= 2); }
    else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (drawing.pts.length <= drawing.base) return; // vorhandene Punkte bleiben (löschen: Punkt anklicken, Entf)
      drawing.pts.pop();
      const n = drawing.pts.length;
      drawing.axis = n >= 2 && Math.abs(drawing.pts[n - 1][0] - drawing.pts[n - 2][0]) > Math.abs(drawing.pts[n - 1][1] - drawing.pts[n - 2][1]) ? 'x' : 'y';
      drawing.hover = null;
      drawPreview();
    }
  };

  // ---------- Anklicken ----------
  function handleAt(ray: THREE.Ray): number | null {
    if (!handles.children.length) return null;
    const rc = new THREE.Raycaster();
    rc.ray.copy(ray);
    const h = rc.intersectObjects(handles.children.filter((c) => c.userData.corner !== undefined), false)[0];
    return h ? (h.object.userData.corner as number) : null;
  }
  /** Abschnitt der Mittellinie unter dem Zeiger (Linie liegt über der Oberkante) */
  function lineAt(s: Substructure, ray: THREE.Ray): number | null {
    if (s.hide3d || !scene) return null;
    const z = topOf(s) + 400;
    const q = planeHit(ray, z);
    if (!q) return null;
    const l = layoutOf(s);
    const n = nearestOnPath(l, q);
    const c = scene.screenPos(new THREE.Vector3(q[0], q[1], z));
    return n && n.d <= mmPerPx(c.x, c.y, z) * 10 ? n.seg : null;
  }
  function partAt(ray: THREE.Ray, maxDist: number): { id: string; sel: SubSel } | null {
    const rc = new THREE.Raycaster();
    rc.ray.copy(ray);
    const objs = [...built.values()].map((b) => b.obj).filter((x) => x.visible);
    const h = rc.intersectObjects(objs, true).find((x) => x.distance < maxDist && x.object.userData.sub);
    if (!h) return null;
    let ob: THREE.Object3D | null = h.object;
    while (ob && !ob.userData.subId) ob = ob.parent;
    if (!ob) return null;
    const u = h.object.userData.sub as { part: SubSel['part']; seg: number; idx?: number };
    return { id: String(ob.userData.subId), sel: u.part === 'fund' || u.part === 'beam' ? { part: u.part, seg: u.seg } : { part: u.part, seg: 0, idx: u.idx } };
  }

  // ---------- Stützen und Querlage: Ziel unter dem Zeiger (Setzen und Ziehen gleich) ----------
  type PostT = { kind: 'post'; x: number; y: number; top?: number; how: string };
  type CrossT = { kind: 'cross'; st: number; top?: number; how: string };
  /**
   * 0.331 (Basti): Asset-Kante/-Punkt getroffen → dort, Oberkante = Höhe der Kante, Aufbau nach unten.
   * Sonst Stütze: auf die nächste Trägerachse (oder Raster); Querlage: auf die Linie (Raster), liegt auf.
   */
  function targetAt(kind: 'post' | 'cross', s: Substructure, ray: THREE.Ray, cx: number, cy: number): PostT | CrossT | null {
    const l = layoutOf(s);
    const ms = scene?.modelSnap(cx, cy);
    if (kind === 'post') {
      if (ms) return { kind, x: ms.p.x, y: ms.p.y, top: Math.round(ms.p.z), how: ms.label };
      const z = l.top - profileOf(s.beam).h;
      const q = planeHit(ray, z);
      if (!q) return null;
      const tol = mmPerPx(cx, cy, z) * 16;
      let best: { p: V2; d: number } | null = null;
      for (const [a, b] of l.beamAxes) {
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
        const t = Math.max(0, Math.min(L, snapD(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L)));
        const p: V2 = [a[0] + (dx * t) / L, a[1] + (dy * t) / L];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d <= tol && (!best || d < best.d)) best = { p, d };
      }
      if (best) return { kind, x: best.p[0], y: best.p[1], how: 'unter dem Träger' };
      return { kind, x: snapD(q[0]), y: snapD(q[1]), how: '' };
    }
    if (ms) {
      const hit = nearestOnPath(l, [ms.p.x, ms.p.y]);
      return hit ? { kind, st: Math.round(hit.st), top: Math.round(ms.p.z), how: ms.label } : null;
    }
    const q = planeHit(ray, l.top);
    const hit = q ? nearestOnPath(l, q) : null;
    return hit ? { kind, st: Math.max(0, Math.min(l.stations[l.stations.length - 1], snapD(hit.st))), how: '' } : null;
  }
  /** Stützen/Querlage als eigene Liste (beim ersten Ändern aus den automatischen) */
  function postsOf(s: Substructure): SubPost[] {
    if (s.posts) return s.posts.map((q) => ({ ...q }));
    const og = org();
    return layoutOf(s).posts.map((q) => ({ x: q.x - og.x, y: q.y - og.y }));
  }
  function crossesOf(s: Substructure): SubCross[] {
    if (s.crosses) return s.crosses.map((c) => ({ ...c }));
    return layoutOf(s).cross.map((c) => ({ st: c.st }));
  }
  function applyTarget(s: Substructure, t: PostT | CrossT, idx: number | null): { next: Substructure; idx: number } {
    const og = org();
    if (t.kind === 'post') {
      const ps = postsOf(s);
      const old = idx !== null ? ps[idx] : undefined;
      // beim Ziehen ohne Asset-Kante bleibt die eigene Oberkante
      const top = t.top ?? (t.how === '' || t.how === 'unter dem Träger' ? old?.top : undefined);
      const el: SubPost = { x: Math.round(t.x - og.x), y: Math.round(t.y - og.y), ...(top !== undefined ? { top } : {}) };
      if (idx === null) { ps.push(el); idx = ps.length - 1; } else ps[idx] = el;
      return { next: cleanSub({ ...s, posts: ps }), idx };
    }
    const cs = crossesOf(s);
    const old = idx !== null ? cs[idx] : undefined;
    const top = t.top ?? old?.top;
    const el: SubCross = { st: t.st, ...(top !== undefined ? { top } : {}) };
    let list2: SubCross[];
    if (idx === null) list2 = [...cs, el]; else { list2 = [...cs]; list2[idx] = el; }
    const sorted = cleanSub({ ...s, crosses: list2 });
    return { next: sorted, idx: sorted.crosses!.findIndex((c) => c.st === el.st && c.top === el.top) };
  }

  /** Vorschau beim Setzen (ein halbdurchsichtiges Teil) */
  let addGhost: THREE.Group | null = null;
  let addKey = '';
  function showAddGhost(s: Substructure | null, t: PostT | CrossT | null) {
    const key = JSON.stringify(t);
    if (key === addKey) return;
    addKey = key;
    if (addGhost) { root.remove(addGhost); disposeSub(addGhost); addGhost = null; }
    if (s && t) {
      const { next } = applyTarget(s, t, null);
      const l = subLayout(next, org(), o.top());
      const bar = t.kind === 'post' ? l.bars.filter((b) => b.part === 'post').at(-1)
        : l.bars.find((b) => b.part === 'cross' && l.cross[b.idx]?.st === t.st && (t.top === undefined || l.cross[b.idx]?.top === t.top));
      if (bar) {
        addGhost = buildSubObject({ ...l, solids: [], bars: [bar] }, { id: '__draw', name: 'Vorschau', ghost: true });
        root.add(addGhost);
      }
    }
    scene?.setSubs(root);
  }
  function setAdd(m: 'post' | 'cross' | null) {
    addMode = m;
    if (!m) { showAddGhost(null, null); showTip(null); }
  }

  // ---------- Ziehen ----------
  type Drag =
    | { kind: 'pt'; i: number }
    | { kind: 'seg'; seg: number; start: V2 }
    | { kind: 'post'; idx: number }
    | { kind: 'cross'; idx: number };
  let drag: (Drag & { id: string; pointer: number; sx: number; sy: number; moved: boolean; newIdx?: number }) | null = null;

  const onDragMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer || !scene) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    if (!drag.moved) { if (o.readOnly()) { o.onReadOnlyTry(); endDrag(); return; } drag.moved = true; hideChooser(); }
    const cx = e.clientX, cy = e.clientY;
    perFrame(() => dragTo(cx, cy));
  };
  function dragTo(cx: number, cy: number) {
    if (!drag || !scene) return;
    const s = o.subs().find((x) => x.id === drag!.id);
    if (!s) return;
    const og = org();
    const ray = scene.rayAt(cx, cy);
    let next: Substructure = s;
    let msg = '';
    if (drag.kind === 'pt') {
      const z = topOf(s);
      const q = planeHit(ray, z);
      if (!q) return;
      const i = drag.i;
      const r = snapPt(q, cx, cy, z, { id: s.id, i });
      // 0.332: Linie bleibt gerade – Punkt wandert entlang seines Abschnitts (davor; bei A der erste), alles danach wandert mit
      const j = i === 0 ? 0 : i - 1;
      const a0 = s.pts[j], b0 = s.pts[j + 1];
      const L0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
      const ux = (b0.x - a0.x) / L0, uy = (b0.y - a0.y) / L0;
      const pi = s.pts[i];
      let t = (r.p[0] - og.x - pi.x) * ux + (r.p[1] - og.y - pi.y) * uy;
      if (!r.how) t = snapD(t);
      const dx = ux * t, dy = uy * t;
      next = cleanSub({ ...s, pts: s.pts.map((p, k) => (k === i || (i > 0 && k > i) ? { x: p.x + dx, y: p.y + dy } : p)) });
      const l = subLayout(next, og, o.top());
      msg = `<b>Punkt ${letter(i)}</b> · ${[l.lengths[i - 1], l.lengths[i]].filter((x) => x !== undefined).map((x) => `${fmt(x!)} mm`).join(' | ')}${r.how ? `<br><span class="muted">rastet ein: ${r.how}</span>` : ''}`;
    } else if (drag.kind === 'seg') {
      const q = planeHit(ray, topOf(s));
      if (!q) return;
      const g = drag.seg;
      // 0.332: bleibt gerade. Nachbarn in gleicher Richtung → entlang der Linie verschieben,
      // Nachbarn quer → Abschnitt seitlich verschieben (Nachbarn werden länger/kürzer)
      const a0 = s.pts[g], b0 = s.pts[g + 1];
      const L0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
      const ux = (b0.x - a0.x) / L0, uy = (b0.y - a0.y) / L0;
      const inLine = (k: number) => { const p0 = s.pts[k], p1 = s.pts[k + 1]; return Math.abs((p1.x - p0.x) * uy - (p1.y - p0.y) * ux) < 1; };
      const nb = [g - 1, g + 1].filter((k) => k >= 0 && k < s.segs.length);
      const along = nb.length === 0 || nb.some(inLine);
      const vx = along ? ux : -uy, vy = along ? uy : ux;
      const t = snapD((q[0] - drag.start[0]) * vx + (q[1] - drag.start[1]) * vy);
      const dx = vx * t, dy = vy * t;
      // gemischt (ein Nachbar längs, einer quer): nur der Punkt zum längs liegenden Nachbarn wandert
      const movePt = (k: number) => !along || nb.length < 2 || nb.every(inLine) ? true
        : (k === g ? inLine(g - 1) : inLine(g + 1));
      next = cleanSub({ ...s, pts: s.pts.map((p, k) => ((k === g || k === g + 1) && movePt(k) ? { x: p.x + dx, y: p.y + dy } : p)) });
      msg = `<b>${KIND_TEXT[s.segs[g].kind]} verschieben</b> · ${t >= 0 ? '+' : ''}${fmt(t)} mm<br><span class="muted">${along ? 'entlang der Linie' : 'seitlich – die Nachbarn passen sich an'}</span>`;
    } else {
      const t = targetAt(drag.kind, s, ray, cx, cy);
      if (!t) return;
      const r = applyTarget(s, t, drag.idx);
      next = r.next;
      drag.newIdx = r.idx;
      msg = `<b>${drag.kind === 'post' ? 'Stütze' : 'Querlage'}</b>${t.kind === 'cross' ? ` · ${fmt(t.st)} mm ab A` : ''}${t.top !== undefined ? ` · Oberkante ${fmt(t.top)}` : ''}${t.how ? `<br><span class="muted">rastet ein: ${t.how}${t.top !== undefined ? ' · Aufbau nach unten' : ''}</span>` : ''}`;
    }
    override = o.subs().map((x) => (x.id === s.id ? next : x));
    showTip(msg, cx, cy);
    pushScene();
  }
  function endDrag() {
    window.removeEventListener('pointermove', onDragMove, true);
    window.removeEventListener('pointerup', onDragUp, true);
    drag = null;
  }
  const onDragUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    endDrag();
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; const j = rafJob; rafJob = null; drag = d; j?.(); drag = null; }
    const ov = override;
    override = null;
    showTip(null);
    if (d.moved && ov) {
      if ((d.kind === 'post' || d.kind === 'cross') && d.newIdx !== undefined) sel = { part: d.kind, seg: 0, idx: d.newIdx };
      o.save(ov);
    } else {
      draw(); pushScene();
      if (d.kind === 'seg') showChooser(d.seg, d.sx, d.sy);
      if (d.kind === 'pt') { selPt = d.i; sel = null; hideChooser(); active = false; setActive(true); draw(); }
    }
  };

  // ---------- Daten ----------
  function guard(): boolean {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return false; }
    return true;
  }
  function change(id: string, next: Substructure | null) {
    if (!guard()) return;
    const ss = list();
    o.save(next === null ? ss.filter((s) => s.id !== id) : ss.map((s) => (s.id === id ? cleanSub(next) : s)));
  }
  const patch = (s: Substructure, p: Partial<Substructure>) => change(s.id, cleanSub({ ...s, ...p, id: s.id, pts: p.pts ?? s.pts }));

  /** gewähltes Teil löschen: Stütze/Querlage weg, Abschnitt → Lücke („Fundament herausnehmen“) */
  function deleteSel() {
    const s = cur();
    if (!s || !sel || !guard()) return;
    if (sel.part === 'post' && sel.idx !== undefined) {
      const i = sel.idx;
      sel = null;
      patch(s, { posts: postsOf(s).filter((_, k) => k !== i) });
      return;
    }
    if (sel.part === 'cross' && sel.idx !== undefined) {
      const i = sel.idx;
      sel = null;
      patch(s, { crosses: crossesOf(s).filter((_, k) => k !== i) });
      return;
    }
    const g = sel.seg;
    sel = null;
    patch(s, { segs: s.segs.map((x, k) => (k === g ? { kind: 'none' } : x)) });
  }

  /** 0.334: Punkt löschen – Endpunkte immer, sonst nur wenn die Linie gerade bleibt */
  function deletePoint(j: number) {
    const s = cur();
    if (!s || !guard()) return;
    if (!canRemovePoint(s, j)) { lastNote = s.pts.length <= 2 ? 'Ein Unterbau braucht mindestens zwei Punkte – sonst ganzen Unterbau löschen.' : `Punkt ${letter(j)} ist eine Ecke – löschen würde eine Schräge ergeben. Stattdessen die Strecke davor oder danach löschen.`; draw(); return; }
    selPt = null;
    sel = null;
    lastNote = '';
    change(s.id, removePoint(s, j));
  }
  /** 0.334: Strecke löschen – in der Mitte entstehen zwei Unterbauten */
  function removeSeg(g: number) {
    const s = cur();
    if (!s || !guard()) return;
    hideChooser();
    sel = null;
    selPt = null;
    const parts = deleteSeg(s, g, newId());
    const ss = list();
    const i = ss.findIndex((x) => x.id === s.id);
    o.save([...ss.slice(0, i), ...parts, ...ss.slice(i + 1)]);
  }
  let lastNote = '';

  let tipTimer = 0;

  function setActive(on: boolean) {
    if (active === on) return;
    active = on;
    if (on) window.addEventListener('keydown', onKey, true);
    else { window.removeEventListener('keydown', onKey, true); sel = null; selPt = null; setAdd(null); hideChooser(); }
    builtKey = '';
    draw();
    pushScene();
  }
  const onKey = (e: KeyboardEvent) => {
    if (!active || drawing) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest?.('input, select, textarea, [contenteditable], dialog')) return;
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (addMode) { setAdd(null); draw(); return; }
      if (!chooser.hidden) { hideChooser(); return; }
      if (sel || selPt !== null) { sel = null; selPt = null; builtKey = ''; draw(); pushScene(); return; }
      setActive(false);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selPt !== null) { e.preventDefault(); e.stopImmediatePropagation(); deletePoint(selPt); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); e.stopImmediatePropagation(); deleteSel(); return; }
    const dir = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] } as Record<string, [number, number]>)[e.key];
    if (dir && sel) { e.preventDefault(); e.stopImmediatePropagation(); nudge(dir[0], dir[1]); }
  };
  /** Pfeiltaste auf dem Bildschirm → Richtung in der Welt (X oder Y, was dort am meisten zeigt) */
  function screenAxis(sx: number, sy: number): V2 {
    const r = o.host.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (scene) {
      // 0.336 (Basti): Bildschirmrichtung in der Welt über Punkte gleicher Tiefe – klappt auch in der Seitenansicht,
      // wo die Bodenebene fast flach angeschaut wird. Oben/unten zeigt dort senkrecht → dann „vom Betrachter weg/zu ihm hin“.
      // immer mit der positiven Richtung rechnen und danach umdrehen – sonst springt links/rechts bei schräger Ansicht auf eine andere Achse
      const k = sx + sy < 0 ? -1 : 1;
      sx *= k; sy *= k;
      const r0 = scene.rayAt(cx, cy), r1 = scene.rayAt(cx + sx * 40, cy - sy * 40);
      const D = 10000;
      const p0 = r0.origin.clone().addScaledVector(r0.direction, D), p1 = r1.origin.clone().addScaledVector(r1.direction, D);
      let vx = p1.x - p0.x, vy = p1.y - p0.y;
      const vz = p1.z - p0.z;
      if (sy !== 0 && Math.hypot(vx, vy) < Math.abs(vz) * 0.5) { vx = r0.direction.x * sy; vy = r0.direction.y * sy; }
      if (Math.hypot(vx, vy) > 1e-9) return Math.abs(vx) >= Math.abs(vy) ? [k * Math.sign(vx), 0] : [0, k * Math.sign(vy)];
      return [k * sx, k * sy];
    }
    return [sx, sy];
  }
  /**
   * 0.334 (Basti): Pfeiltasten verschieben um das eingestellte Raster.
   * Fundament/Stahlträger gewählt → der ganze Unterbau geht mit; Stütze/Querlage → nur dieses Teil, der Rest bleibt stehen.
   */
  function nudge(sx: number, sy: number) {
    const s = cur();
    if (!s || !sel || !guard()) return;
    hideChooser();
    const v = screenAxis(sx, sy);
    const d = step();
    const dx = v[0] * d, dy = v[1] * d;
    if (sel.part === 'post' && sel.idx !== undefined) {
      const ps = postsOf(s);
      const q = ps[sel.idx];
      if (!q) return;
      ps[sel.idx] = { ...q, x: q.x + dx, y: q.y + dy };
      change(s.id, cleanSub({ ...s, posts: ps }));
      return;
    }
    if (sel.part === 'cross' && sel.idx !== undefined) {
      // Querlage wandert entlang der Linie – Pfeil in Linienrichtung vor, dagegen zurück
      const l = layoutOf(s);
      const cs = crossesOf(s);
      const c = cs[sel.idx];
      if (!c) return;
      const n = nearestOnPath(l, (() => { const a = Math.max(0, Math.min(c.st, l.stations[l.stations.length - 1])); let i = 0; while (i + 1 < l.stations.length - 1 && l.stations[i + 1] < a) i++; const p0 = l.world[i], p1 = l.world[i + 1], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1, t = a - l.stations[i]; return [p0[0] + (p1[0] - p0[0]) * t / L, p0[1] + (p1[1] - p0[1]) * t / L] as V2; })());
      if (!n) return;
      const p0 = l.world[n.seg], p1 = l.world[n.seg + 1];
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      const along = (v[0] * (p1[0] - p0[0]) + v[1] * (p1[1] - p0[1])) / L;
      if (Math.abs(along) < 0.5) return; // quer zur Linie: Querlage bleibt auf der Linie
      const el: SubCross = { ...c, st: Math.round(Math.max(0, Math.min(l.stations[l.stations.length - 1], c.st + Math.sign(along) * d))) };
      cs[sel.idx] = el;
      const next = cleanSub({ ...s, crosses: cs });
      sel = { part: 'cross', seg: 0, idx: next.crosses!.findIndex((x) => x.st === el.st && x.top === el.top) };
      change(s.id, next);
      return;
    }
    // Fundament / Stahlträger: ganzer Unterbau (Linie und eigene Stützen; Querlage hängt an der Linie)
    change(s.id, cleanSub({ ...s, pts: s.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })), ...(s.posts ? { posts: s.posts.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy })) } : {}) }));
  }

  const input: SceneInput = {
    down(e, ray, machineAt) {
      if (drawing) {
        if (e.button !== 0) return false;
        // zweiter Klick eines Doppelklicks setzt keinen weiteren Punkt (sonst Stummel-Abschnitt am Ende)
        const now = performance.now();
        const dbl = now - lastDown.t < 400 && Math.hypot(e.clientX - lastDown.x, e.clientY - lastDown.y) < 8;
        lastDown = { t: now, x: e.clientX, y: e.clientY };
        if (dbl) return true;
        const r = drawTarget(ray, e.clientX, e.clientY);
        if (!r) return true;
        const prev = drawing.pts[drawing.pts.length - 1] ?? null;
        if (prev && Math.hypot(r.p[0] - prev[0], r.p[1] - prev[1]) < SUB.minSeg) return true;
        drawing.pts.push(r.p);
        if (prev) drawing.axis = r.axis;
        drawing.hover = null;
        drawPreview(e.clientX, e.clientY);
        return true;
      }
      if (addMode) {
        if (e.button !== 0) { setAdd(null); draw(); return false; }
        const s = cur();
        if (!s || !guard()) { setAdd(null); return true; }
        const t = targetAt(addMode, s, ray, e.clientX, e.clientY);
        if (t) {
          const r = applyTarget(s, t, null);
          sel = { part: addMode, seg: 0, idx: r.idx };
          addKey = '';
          showAddGhost(null, null);
          change(s.id, r.next);
        }
        return true;
      }
      if (e.button !== 0) { if (active && !partAt(ray, machineAt)) setActive(false); return false; }
      const s0 = cur();
      const hi = (s0 && (!pop.hidden || active)) ? handleAt(ray) : null;
      if (s0 && hi !== null) {
        if (o.readOnly()) { o.onReadOnlyTry(); return true; }
        drag = { kind: 'pt', i: hi, id: s0.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
        window.addEventListener('pointermove', onDragMove, true);
        window.addEventListener('pointerup', onDragUp, true);
        return true;
      }
      let hit = partAt(ray, machineAt);
      if (!hit && s0 && (!pop.hidden || active)) {
        // 0.332: Linie anklicken (auch offene Abschnitte ohne 3D)
        const k = lineAt(s0, ray);
        if (k !== null) hit = { id: s0.id, sel: { part: s0.segs[k].kind === 'steel' ? 'beam' : 'fund', seg: k } };
      }
      if (!hit) { hideChooser(); setActive(false); return false; }
      hideChooser();
      if (hit.id !== selId) selId = hit.id;
      sel = hit.sel;
      selPt = null;
      o.clearMachine();
      active = false;
      setActive(true);
      const s = list().find((x) => x.id === hit!.id)!;
      const q = planeHit(ray, topOf(s));
      const base = { id: hit.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
      if ((hit.sel.part === 'post' || hit.sel.part === 'cross') && hit.sel.idx !== undefined) drag = { kind: hit.sel.part, idx: hit.sel.idx, ...base };
      else if (q) drag = { kind: 'seg', seg: hit.sel.seg, start: q, ...base };
      if (drag) {
        window.addEventListener('pointermove', onDragMove, true);
        window.addEventListener('pointerup', onDragUp, true);
      }
      return true;
    },
    hover(e, ray) {
      const cx = e.clientX, cy = e.clientY;
      if (drawing) {
        perFrame(() => {
          if (!drawing || !scene) return;
          const r = drawTarget(scene.rayAt(cx, cy), cx, cy);
          if (!r) return;
          drawing.hover = drawing.pts.length ? r.p : null;
          drawPreview(cx, cy, r.how);
        });
        return 'crosshair';
      }
      if (addMode) {
        const m = addMode;
        perFrame(() => {
          const s = cur();
          if (!s || !scene || addMode !== m) return;
          const t = targetAt(m, s, scene.rayAt(cx, cy), cx, cy);
          showAddGhost(s, t);
          showTip(`<b>${m === 'post' ? '＋ Stütze' : '＋ Querlage'}</b>${t?.how ? ` · rastet ein: ${t.how}` : ''}${t?.top !== undefined ? ` · Oberkante ${fmt(t.top)} (Aufbau nach unten)` : ''}<br><span class="muted">Klick = setzen · auf Asset-Kanten klicken = darunter · Esc = fertig</span>`, cx, cy);
        });
        return 'copy';
      }
      if (drag?.moved) return 'grabbing';
      if ((!pop.hidden || active) && handleAt(ray) !== null) return 'move';
      const h = partAt(ray, Infinity);
      if (h) return active && h.id === selId ? 'grab' : 'pointer';
      const s1 = cur();
      return s1 && (!pop.hidden || active) && lineAt(s1, ray) !== null ? 'pointer' : null;
    },
    dblclick(_e, ray) {
      if (drawing) { stopDraw(true); return true; }
      if (addMode) return true;
      const h = partAt(ray, Infinity);
      if (!h) return false;
      selId = h.id;
      sel = h.sel;
      show(true);
      return true;
    },
  };

  // ---------- Fenster ----------
  const ro = () => (o.readOnly() ? ' disabled' : '');
  const numIn = (k: string, v: number, label: string, title = '', stepV = 10) =>
    `<label${title ? ` title="${esc(title)}"` : ''}>${label} <input type="number" step="${stepV}" data-sub-num="${k}" value="${Math.round(v)}"${ro()} /><span class="muted small">mm</span></label>`;
  const profSel = (k: string, v: string, label: string) =>
    `<label>${label} <select data-sub-prof="${k}"${ro()}>${PROFILES.map((p) => `<option${p.name === v ? ' selected' : ''}>${p.name}</option>`).join('')}</select></label>`;
  const chk = (attr: string, on: boolean, label: string) => `<label class="hall-check"><input type="checkbox" ${attr}${on ? ' checked' : ''}${ro()} /> ${label}</label>`;

  function segRows(s: Substructure, l: SubLayout): string {
    const R = ro();
    return l.segs.map((g, i) => {
      const on = sel && (sel.part === 'fund' || sel.part === 'beam') && sel.seg === i;
      const kinds = (['fund', 'steel', 'none'] as SubKind[]).map((k) =>
        `<button type="button" class="seg-k${g.kind === k ? ' on' : ''}" data-sub-kind="${k}" data-seg="${i}" aria-pressed="${g.kind === k}"${R}>${KIND_TEXT[k]}</button>`).join('');
      return `<div class="sub-seg${on ? ' on' : ''}">
          <div class="sub-seg-head"><button type="button" class="sub-seg-name" data-sub-segpick="${i}"><b>${letter(i)}–${letter(i + 1)}</b> <span class="muted small">${esc(segText(g))}</span></button>
            <label class="sub-len" title="Länge ändern – die folgenden Punkte wandern mit"><input type="number" step="50" data-sub-len="${i}" value="${Math.round(g.length)}"${R} /><span class="muted small">mm</span></label></div>
          <div class="sub-seg-kinds">${kinds}${g.kind === 'steel' ? dzIn(`data-sub-dz="${i}"`, s.segs[i]?.dz ?? 0, R) : ''}
            <button type="button" class="icon-btn" data-sub-split="${i}"${R} title="Abschnitt in der Mitte teilen">✂</button>
            <button type="button" class="icon-btn" data-sub-segdel="${i}"${s.pts.length <= 2 ? ' disabled' : R} title="${i > 0 && i < s.segs.length - 1 ? 'Strecke löschen – der Unterbau wird hier in zwei geteilt' : 'Strecke löschen'}">✕</button></div>
        </div>`;
    }).join('');
  }

  function selInfo(s: Substructure, l: SubLayout): string {
    if (addMode) return `<div class="sub-sel"><span><b>${addMode === 'post' ? '＋ Stütze' : '＋ Querlage'}</b>: im 3D klicken – ${addMode === 'post' ? 'rastet unter den Stahlträgern ein' : 'rastet auf der Linie ein'}. Auf eine Asset-Kante klicken = Oberkante dort, Aufbau nach unten. Mehrmals klicken = mehrere.</span> <button type="button" class="btn small ghost" data-sub-addoff>Fertig</button></div>`;
    const R = ro();
    const note = lastNote ? `<p class="sub-hint">${esc(lastNote)}</p>` : '';
    if (selPt !== null && selPt < s.pts.length) {
      const ok = canRemovePoint(s, selPt);
      return `${note}<div class="sub-sel"><span><b>Gewählt:</b> Punkt ${letter(selPt)}<br><span class="muted small">ziehen = verschieben (bleibt gerade) · Entf = ${ok ? 'löschen' : 'geht nicht (Ecke)'} · Esc = abwählen</span></span>
        <button type="button" class="btn small ghost" data-sub-ptdel${ok ? R : ' disabled'}>Punkt löschen</button></div>`;
    }
    if (!sel) return note;
    let what = '';
    if (sel.part === 'post' && sel.idx !== undefined) what = `Stütze ${sel.idx + 1} · Oberkante ${fmt(l.posts[sel.idx]?.top ?? 0)} mm`;
    else if (sel.part === 'cross' && sel.idx !== undefined) what = `Querlage ${sel.idx + 1} · ${fmt(l.cross[sel.idx]?.st ?? 0)} mm ab A · Oberkante ${fmt(l.cross[sel.idx]?.top ?? 0)} mm`;
    else what = `${KIND_TEXT[s.segs[sel.seg]?.kind ?? 'fund']} ${letter(sel.seg)}–${letter(sel.seg + 1)}`;
    const del = sel.part === 'post' || sel.part === 'cross' ? 'löschen' : 'herausnehmen (Lücke)';
    return `<div class="sub-sel"><span><b>Gewählt:</b> ${esc(what)}<br><span class="muted small">ziehen = verschieben${sel.part === 'fund' || sel.part === 'beam' ? ' (bleibt gerade) · Pfeiltasten = ganzen Unterbau um das Raster verschieben' : ' · Pfeiltasten = nur dieses Teil um das Raster verschieben'} · Entf = ${del} · Esc = abwählen</span></span>
      <span class="sub-sel-btns"><button type="button" class="btn small ghost" data-sub-seldel${R}>${del === 'löschen' ? 'Löschen' : 'Herausnehmen'}</button>
      ${sel.part === 'fund' || sel.part === 'beam' ? `<button type="button" class="btn small ghost" data-sub-segdel="${sel.seg}"${s.pts.length <= 2 ? ' disabled' : R} title="Strecke ganz löschen – in der Mitte wird der Unterbau in zwei geteilt">Strecke löschen</button>` : ''}</span></div>`;
  }

  // 0.333 (Basti): Bereiche im Fenster auf- und zuklappen (gemerkt je Browser); Abschnitte anfangs offen
  const FOLD_KEY = 'konfigurator.subFold';
  const folds: Set<string> = (() => {
    try { const v = JSON.parse(localStorage.getItem(FOLD_KEY) ?? 'null'); if (Array.isArray(v)) return new Set(v.map(String)); } catch { /* egal */ }
    return new Set(['segs']);
  })();
  const fold = (k: string, title: string, sum: string, inner: string) => {
    const on = folds.has(k);
    return `<section class="sub-fold${on ? ' open' : ''}"><button type="button" class="sub-fold-h" data-sub-fold="${k}" aria-expanded="${on}"><span class="sub-fold-ar" aria-hidden="true">▸</span><b>${title}</b>${sum ? `<span class="muted small">${esc(sum)}</span>` : ''}</button>${on ? `<div class="sub-fold-b">${inner}</div>` : ''}</section>`;
  };

  let lastHtml = '';
  function draw() {
    const act = pop.ownerDocument.activeElement;
    if (act && pop.contains(act) && act.matches('input[type=number], input[type=text], input:not([type]), select, textarea')) return;
    const ss = list();
    const s = cur();
    const R = ro();
    const drawBtn = drawing
      ? `<div class="walk-draw sub-draw"><button type="button" class="btn accent" data-sub-draw="stop"${R}>■ Linie fertig</button></div>
        <p class="note">Punkte A → B → C … klicken (Mitte zwischen den Scheiben). Punkt A liegt immer auf der Förderachse X = 0, das Fundament wird symmetrisch nach X+ und X− aufgebaut. Nur gerade Strecken, längs oder quer – zum Abbiegen deutlich zur Seite ziehen. Rastet an Maschinen-Punkten und -Kanten ein. Doppelklick oder Enter = fertig, ⌫ = letzten Punkt weg, Esc = abbrechen.</p>`
      : `<div class="walk-draw sub-draw sub-draw2"><button type="button" class="btn" data-sub-draw="top"${R} title="In der Draufsicht Punkte klicken">✎ Linie von oben</button>
          <button type="button" class="btn" data-sub-draw="side"${R} title="In der Seitenansicht Punkte entlang der Förderrichtung klicken">✎ Linie von der Seite</button>
          ${s ? `<button type="button" class="btn sub-draw-more" data-sub-draw="more"${R} title="${esc(subName(ss, s.id))} am Ende (Punkt ${letter(s.pts.length - 1)}) weiterzeichnen – in der Ansicht, die gerade eingestellt ist">✎ ${esc(subName(ss, s.id))} weiterzeichnen</button>` : ''}</div>`;
    const hint = s && !drawing && s.segs.every((g) => g.kind === 'none')
      ? '<p class="sub-hint"><b>Schritt 2:</b> Abschnitt auf der blauen Linie anklicken und <b>Fundament</b>, <b>Stahlträger</b> oder <b>Lücke</b> wählen – oder unten je Abschnitt.</p>' : '';
    const tabs = ss.length > 1 ? `<div class="hall-tabs">${ss.map((x) => `<button type="button" class="hall-tab${x.id === s?.id ? ' on' : ''}" data-sub-pick="${esc(x.id)}" aria-pressed="${x.id === s?.id}">${esc(subName(ss, x.id))}<span class="muted small">${x.segs.length} Abschnitt${x.segs.length === 1 ? '' : 'e'}</span></button>`).join('')}</div>` : '';
    let body: string;
    if (!s) {
      body = `${drawBtn}<p class="bd-empty muted"><b>Schritt 1:</b> Linie unter den Maschinen zeichnen – nur Punkte anklicken, gerade Strecken. <b>Schritt 2:</b> je Abschnitt Fundament (zwei Wandscheiben, je nach Länge mit Öffnungen), Stahlträger (mit Stützen und Querlage) oder Lücke wählen.</p>`;
    } else {
      const l = layoutOf(s);
      const t = (x: number) => (x / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 });
      body = `${drawBtn}${tabs}${hint}
        <div class="bd-grid">
          <label>Name <input type="text" maxlength="60" data-sub-name value="${esc(s.name ?? '')}" placeholder="${esc(subName(ss, s.id))}"${R} /></label>
          <label title="Oberkante Scheiben und Träger = Unterkante Maschine. Leer = aus den Verkaufs-Infos (Oberkante Sägeboden − Höhe Stahlträger − Höhe Sägeboden)">Oberkante <input type="number" step="10" data-sub-top value="${s.top ?? ''}" placeholder="${fmt(topOf())}"${R} /><span class="muted small">mm</span></label>
        </div>
        ${selInfo(s, l)}
        ${fold('segs', 'Abschnitte', `${s.segs.length} Stück`, `
        <div class="sub-segs">${segRows(s, l)}</div>
        <div class="bd-btns"><button type="button" class="btn small" data-sub-extend${R} title="Am Ende einen Abschnitt (3 m) anhängen">＋ Abschnitt am Ende</button>
          <button type="button" class="btn small ghost" data-sub-allkind="fund"${R} title="Alle Abschnitte auf Fundament stellen">Alle Fundament</button></div>
        <p class="note">Linie anklicken = Abschnitt wählen (Fundament / Stahlträger / Lücke), ziehen = verschieben, weiße Griffe ziehen = Länge ändern – alles bleibt gerade. Bis ${fmt(s.closedMax)} mm geschlossen, bis ${fmt(s.oneOpenMax)} mm eine Öffnung, darüber zwei mit Mittelpfeiler.</p>
        `)}
        ${fold('fund', 'Fundament', `lichte Weite ${fmt(s.clear)} · ${fmt(s.wall)} dick`, `
        <div class="bd-grid">
          ${numIn('clear', s.clear, 'Lichte Weite', 'Abstand zwischen den beiden Scheiben (innen)')}
          ${numIn('wall', s.wall, 'Scheibendicke')}
          ${numIn('pier', s.pier, 'Pfeiler', 'Breite der Pfeiler neben den Öffnungen')}
          ${numIn('openH', s.openH, 'Öffnung Höhe', 'Lichte Höhe der Öffnungen ab Boden')}
          ${numIn('closedMax', s.closedMax, 'Geschlossen bis', 'Bis zu dieser Länge ist die Scheibe geschlossen', 100)}
          ${numIn('oneOpenMax', s.oneOpenMax, 'Eine Öffnung bis', 'Bis zu dieser Länge eine Öffnung, darüber zwei mit Mittelpfeiler', 100)}
        </div>
        `)}
        ${fold('steel', 'Stahlbau', `${s.beam} · ${l.posts.length} Stütze${l.posts.length === 1 ? '' : 'n'}`, `
        <div class="bd-grid">
          ${profSel('beam', s.beam, 'Träger')}
          ${profSel('post', s.post, 'Stützen')}
          ${numIn('postSpan', s.postSpan, 'Abstand max.', 'Automatisch gesetzte Stützen stehen höchstens so weit auseinander', 100)}
        </div>
        <div class="bd-btns"><span class="muted small">${l.posts.length} Stütze${l.posts.length === 1 ? '' : 'n'}${l.postsAuto ? ' (automatisch)' : ''}</span>
          <button type="button" class="btn small${addMode === 'post' ? ' accent' : ''}" data-sub-addpost${R} title="Danach im 3D klicken – unter den Trägern oder an Asset-Kanten">＋ Stütze</button>
          ${l.postsAuto ? '' : `<button type="button" class="btn small ghost" data-sub-autoposts${R} title="Stützen wieder automatisch setzen">↺ automatisch</button>`}</div>
        `)}
        ${fold('cross', 'Querlage', `${s.cross} · ${l.cross.length} Stück`, `
        <div class="bd-grid">
          ${profSel('cross', s.cross, 'Profil')}
          ${numIn('crossLen', s.crossLen, 'Länge', 'Länge der Querträger, mittig auf der Linie')}
          ${numIn('crossGap', s.crossGap, 'Abstand max.', 'Automatisch verteilt über den Stahlträgern: höchstens dieser Abstand', 50)}
        </div>
        <div class="bd-btns"><span class="muted small">${l.cross.length} Stück${l.crossAuto ? ' (automatisch)' : ''}</span>
          <button type="button" class="btn small${addMode === 'cross' ? ' accent' : ''}" data-sub-addcross${R} title="Danach im 3D klicken – auf der Linie oder an Asset-Kanten">＋ Querlage</button>
          ${l.crossAuto ? '' : `<button type="button" class="btn small ghost" data-sub-autocross${R}>↺ neu verteilen</button>`}</div>
        `)}
        ${fold('bom', 'Mengen', `${l.concreteM3.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m³ · ${t(l.steelKg.beam + l.steelKg.post + l.steelKg.cross)} t`, `
        <div class="walk-bom">
          <div><span>Beton (Scheiben)</span><span>${l.concreteM3.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m³</span></div>
          <div><span>Stahl Träger + Stützen</span><span>${t(l.steelKg.beam + l.steelKg.post)} t</span></div>
          <div><span>Stahl Querlage</span><span>${t(l.steelKg.cross)} t</span></div>
        </div>
        `)}
        ${fold('show', 'Anzeigen', ``, `
        ${chk('data-sub-show="hide3d"', !s.hide3d, 'Im 3D')}${chk('data-sub-show="hideDrawing"', !s.hideDrawing, 'In der Zeichnung')}${chk('data-sub-glass', !!s.glass, 'Gläsern (durchsichtig)')}
        <p class="note">3D-Export (STEP/IFC/GLB): je Unterbau eigene Objekte „Fundament“, „Stahlbau“ und „Querlage“.</p>
        `)}
        <div class="bd-btns"><button type="button" class="btn ghost small" data-sub-del${R}>${esc(subName(ss, s.id))} löschen</button></div>`;
    }
    const html = `<div class="bd-head"><strong>Fundament &amp; Stahlunterbau</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-sub-close aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">${body}</div>`;
    if (html !== lastHtml || !pop.firstChild) {
      const sc = pop.querySelector('.bd-body')?.scrollTop ?? 0;
      pop.innerHTML = html;
      lastHtml = html;
      const b = pop.querySelector('.bd-body');
      if (b) b.scrollTop = sc;
    }
    o.button.classList.toggle('on', !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function show(on: boolean) {
    pop.hidden = !on;
    if (!on) { stopDraw(false); setAdd(null); hideChooser(); }
    builtKey = '';
    draw();
    pushScene();
  }
  o.button.addEventListener('click', () => show(pop.hidden));

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-sub-close]')) { show(false); return; }
    const fb = t.closest<HTMLElement>('[data-sub-fold]');
    if (fb) {
      const k = fb.dataset.subFold!;
      if (folds.has(k)) folds.delete(k); else folds.add(k);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folds])); } catch { /* egal */ }
      draw();
      return;
    }
    const db = t.closest<HTMLElement>('[data-sub-draw]');
    if (db) { if (drawing) stopDraw(true); else startDraw(db.dataset.subDraw === 'side', db.dataset.subDraw === 'more' ? cur()?.id : undefined); return; }
    const pick = t.closest<HTMLElement>('[data-sub-pick]');
    if (pick) { selId = pick.dataset.subPick!; sel = null; builtKey = ''; draw(); pushScene(); return; }
    const s = cur();
    if (!s) return;
    const segOf = (k: string) => Number(t.closest<HTMLElement>(`[${k}]`)?.getAttribute(k));
    if (t.closest('[data-sub-del]')) { change(s.id, null); selId = null; sel = null; return; }
    if (t.closest('[data-sub-addoff]')) { setAdd(null); draw(); return; }
    if (t.closest('[data-sub-seldel]')) { deleteSel(); return; }
    if (t.closest('[data-sub-ptdel]')) { if (selPt !== null) deletePoint(selPt); return; }
    const sp = t.closest<HTMLElement>('[data-sub-segpick]');
    if (sp) { sel = { part: s.segs[Number(sp.dataset.subSegpick)]?.kind === 'steel' ? 'beam' : 'fund', seg: Number(sp.dataset.subSegpick) }; setActive(true); builtKey = ''; draw(); pushScene(); return; }
    const ak = t.closest<HTMLElement>('[data-sub-allkind]');
    if (ak) { hideChooser(); patch(s, { segs: s.segs.map(() => ({ kind: ak.dataset.subAllkind as SubKind })) }); return; }
    const kb = t.closest<HTMLElement>('[data-sub-kind]');
    if (kb) {
      const i = Number(kb.dataset.seg), k = kb.dataset.subKind as SubKind;
      patch(s, { segs: s.segs.map((x, j) => (j === i ? { ...(k === 'steel' && x.dz ? { dz: x.dz } : {}), kind: k } : x)) });
      return;
    }
    if (t.closest('[data-sub-split]')) {
      const i = segOf('data-sub-split');
      const l = layoutOf(s);
      change(s.id, splitSeg(s, i, l.lengths[i] / 2));
      return;
    }
    if (t.closest('[data-sub-segdel]')) {
      const i = segOf('data-sub-segdel');
      removeSeg(i);
      return;
    }
    if (t.closest('[data-sub-extend]')) {
      const a = s.pts[s.pts.length - 2], b = s.pts[s.pts.length - 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const p: SXY = { x: b.x + ((b.x - a.x) / l) * 3000, y: b.y + ((b.y - a.y) / l) * 3000 };
      change(s.id, cleanSub({ ...s, pts: [...s.pts, p], segs: [...s.segs, { kind: 'fund' }] }));
      return;
    }
    if (t.closest('[data-sub-addpost]')) { if (guard()) { setAdd(addMode === 'post' ? null : 'post'); setActive(true); draw(); } return; }
    if (t.closest('[data-sub-addcross]')) { if (guard()) { setAdd(addMode === 'cross' ? null : 'cross'); setActive(true); draw(); } return; }
    if (t.closest('[data-sub-autoposts]')) { sel = null; patch(s, { posts: undefined }); return; }
    if (t.closest('[data-sub-autocross]')) { sel = null; patch(s, { crosses: undefined }); }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.tagName === 'SELECT') t.blur();
    const s = cur();
    if (!s) return;
    const n = Number(String(t.value).replace(',', '.'));
    if (t.dataset.subNum) { t.blur(); if (!Number.isFinite(n)) { draw(); return; } patch(s, { [t.dataset.subNum]: n } as Partial<Substructure>); return; }
    if (t.dataset.subProf) { patch(s, { [t.dataset.subProf]: t.value } as Partial<Substructure>); return; }
    if (t.matches('[data-sub-name]')) { t.blur(); patch(s, { name: t.value }); return; }
    if (t.matches('[data-sub-top]')) { t.blur(); patch(s, { top: t.value.trim() && Number.isFinite(n) && n > 0 ? n : undefined }); return; }
    if (t.dataset.subDz !== undefined) { t.blur(); setDz(s, Number(t.dataset.subDz), t.value); return; }
    if (t.dataset.subLen !== undefined) { t.blur(); if (!Number.isFinite(n)) { draw(); return; } change(s.id, setSegLength(s, Number(t.dataset.subLen), n)); return; }
    if (t.dataset.subShow) { patch(s, { [t.dataset.subShow]: !t.checked } as Partial<Substructure>); return; }
    if (t.matches('[data-sub-glass]')) patch(s, { glass: t.checked });
  });
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && t.matches('input')) { e.preventDefault(); t.blur(); }
  });

  return {
    sync() {
      const s = cur();
      if (sel && s && (sel.seg >= s.segs.length)) sel = null;
      pushScene();
      if (!pop.hidden) draw();
    },
    attach(sc) {
      scene = sc;
      builtKey = '';
      for (const [, b] of built) { root.remove(b.obj); disposeSub(b.obj); }
      built.clear();
      sc.setSubInput(input);
      pushScene();
    },
    dispose() {
      stopDraw(false);
      setAdd(null);
      endDrag();
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKey, true);
      clearTimeout(tipTimer);
      scene?.setSubInput(null);
      scene?.setSubs(null);
      for (const [, b] of built) disposeSub(b.obj);
      pop.remove();
      tip.remove();
      chooser.remove();
    },
  };
}
