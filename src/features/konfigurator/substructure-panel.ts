import * as THREE from 'three';
import {
  cleanSub, removePoint, segText, setSegLength, splitSeg, subLayout, subName, KIND_TEXT, PROFILES, SUB, SUB_DEFAULT,
  type SubKind, type SubLayout, type Substructure, type SXY, type V2,
} from '@/domain/substructure';
import { snapNext } from '@/domain/fence';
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

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');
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
  function drawHandles() {
    for (const c of [...handles.children]) { handles.remove(c); (c as THREE.Mesh).geometry?.dispose(); }
    if ((pop.hidden && !active) || drawing) return;
    const s = cur();
    if (!s || s.hide3d) return;
    const og = org();
    const z = topOf(s) + 400;
    const pts = s.pts;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(og.x + p.x, og.y + p.y, z))), new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false, transparent: true }));
    line.renderOrder = 9;
    line.userData.glow = true;
    handles.add(line);
    pts.forEach((p, i) => {
      const on = drag?.kind === 'pt' && drag.i === i;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(180, 180, 40, 28), new THREE.MeshBasicMaterial({ color: on ? 0x2563eb : 0xffffff, depthTest: false, transparent: true, opacity: 0.95 }));
      m.rotation.x = Math.PI / 2;
      m.position.set(og.x + p.x, og.y + p.y, z);
      m.renderOrder = 10;
      m.userData.glow = true;
      m.userData.corner = i;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(180, 26, 8, 32), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, depthTest: false }));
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
  /** Fangpunkte: Maschinen-Ecken, -Kantenmitten und -Kanten, Hallenstützen, andere Unterbau-Punkte, Hintergrund; sonst Raster/45° */
  function snapPt(p: V2, prev: V2 | null, cx: number, cy: number, z: number, skip?: { id: string; i: number }): { p: V2; how: string } {
    // Bastis Wunsch: Punkte und Kanten der Assets fangen (echte Körperkanten wie beim Messen)
    const ms = scene?.modelSnap(cx, cy);
    if (ms) return { p: [ms.p.x, ms.p.y], how: ms.label };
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
        // auf der Kante (lotrecht drauf), etwas schwächer als Ecken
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
    return { p: snapNext(prev, p, SUB.snap), how: '' };
  }
  /** nächster Punkt auf dem Linienzug: Abschnitt, Stelle im Abschnitt, Station ab A, Abstand */
  function nearestOnPath(l: SubLayout, q: V2, only?: SubKind): { seg: number; t: number; st: number; d: number } | null {
    let best: { seg: number; t: number; st: number; d: number } | null = null;
    for (let i = 0; i + 1 < l.world.length; i++) {
      if (only && l.segs[i]?.kind !== only) continue;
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

  // ---------- Zeichnen ----------
  let drawing: { pts: V2[]; hover: V2 | null; z: number; line: THREE.Line | null; ghost: THREE.Group | null } | null = null;

  function drawPreview(cx?: number, cy?: number, how = '') {
    if (!drawing || !scene) return;
    if (drawing.line) { root.remove(drawing.line); drawing.line.geometry.dispose(); drawing.line = null; }
    if (drawing.ghost) { root.remove(drawing.ghost); disposeSub(drawing.ghost); drawing.ghost = null; }
    const pts = drawing.pts.concat(drawing.hover ? [drawing.hover] : []);
    const og = org();
    if (pts.length >= 2) {
      const s = cleanSub({ ...draftBase(), id: '__draw', pts: pts.map((p) => ({ x: p[0] - og.x, y: p[1] - og.y })), segs: [] });
      drawing.ghost = buildSubObject(subLayout(s, og, o.top()), { id: '__draw', name: 'Vorschau', ghost: true });
      root.add(drawing.ghost);
    }
    if (pts.length) {
      drawing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p[0], p[1], drawing!.z + 30))), new THREE.LineBasicMaterial({ color: 0x2563eb, depthTest: false }));
      drawing.line.renderOrder = 12;
      root.add(drawing.line);
    }
    scene.setSubs(root);
    if (cx === undefined || cy === undefined) return;
    const n = drawing.pts.length;
    if (!n) { showTip(`<b>Unterbau zeichnen</b><br>Punkt A klicken${how ? ` · rastet ein: ${how}` : ''}<br><span class="muted">Die Linie ist die Mitte zwischen den beiden Scheiben</span>`, cx, cy); return; }
    if (!drawing.hover) return;
    const last = drawing.pts[n - 1];
    const l = Math.hypot(drawing.hover[0] - last[0], drawing.hover[1] - last[1]);
    showTip(`<b>${fmt(l)} mm</b>${how ? ` · rastet ein: ${how}` : ''}<br><span class="muted">Klick = nächster Punkt · Doppelklick/Enter = fertig · Esc = abbrechen · ⌫ = letzten Punkt weg</span>`, cx, cy);
  }
  /** Werte für einen neuen Unterbau: wie der gewählte, sonst Vorgaben */
  function draftBase(): Omit<Substructure, 'id' | 'pts' | 'segs'> {
    const b = cur();
    if (!b) return { ...SUB_DEFAULT };
    const { id: _i, pts: _p, segs: _s, name: _n, crossAt: _c, hide3d: _h, hideDrawing: _d, glass: _g, ...rest } = b;
    return rest;
  }
  function startDraw() {
    if (!guard() || !scene) return;
    stopDraw();
    addMode = null;
    sel = null;
    drawing = { pts: [], hover: null, z: topOf(cur()), line: null, ghost: null };
    scene.setView('plan'); // Bastis Wunsch: in der Draufsicht zeichnen
    window.addEventListener('keydown', onDrawKey, true);
    draw();
    pushScene();
  }
  function stopDraw(finish = false) {
    if (!drawing) return;
    const d = drawing;
    if (d.line) { root.remove(d.line); d.line.geometry.dispose(); }
    if (d.ghost) { root.remove(d.ghost); disposeSub(d.ghost); }
    drawing = null;
    showTip(null);
    window.removeEventListener('keydown', onDrawKey, true);
    const pts = d.pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) >= SUB.minSeg);
    if (finish && pts.length >= 2) {
      const og = org();
      const id = newId();
      const s = cleanSub({ ...draftBase(), id, pts: pts.map((p) => ({ x: p[0] - og.x, y: p[1] - og.y })), segs: [] });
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
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); e.stopImmediatePropagation(); drawing.pts.pop(); drawPreview(); }
  };

  // ---------- Anklicken ----------
  function handleAt(ray: THREE.Ray): number | null {
    if (!handles.children.length) return null;
    const rc = new THREE.Raycaster();
    rc.ray.copy(ray);
    const h = rc.intersectObjects(handles.children.filter((c) => c.userData.corner !== undefined), false)[0];
    return h ? (h.object.userData.corner as number) : null;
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
    return { id: String(ob.userData.subId), sel: u.part === 'fund' || u.part === 'beam' ? { part: u.part, seg: u.seg } : { part: u.part, seg: u.seg, idx: u.idx } };
  }

  // ---------- Ziehen ----------
  type Drag =
    | { kind: 'pt'; i: number }
    | { kind: 'seg'; seg: number; start: V2 }
    | { kind: 'post'; seg: number; idx: number }
    | { kind: 'cross'; idx: number };
  let drag: (Drag & { id: string; pointer: number; sx: number; sy: number; moved: boolean }) | null = null;

  const onDragMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer || !scene) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    const s = o.subs().find((x) => x.id === drag!.id);
    if (!s) return;
    if (!drag.moved) { if (o.readOnly()) { o.onReadOnlyTry(); endDrag(); return; } drag.moved = true; }
    const z = topOf(s);
    const q = planeHit(scene.rayAt(e.clientX, e.clientY), z);
    if (!q) return;
    const og = org();
    let next: Substructure = s;
    let msg = '';
    if (drag.kind === 'pt') {
      const i = drag.i;
      const nb = s.pts[i - 1] ?? s.pts[i + 1];
      const r = snapPt(q, nb ? [og.x + nb.x, og.y + nb.y] : null, e.clientX, e.clientY, z, { id: s.id, i });
      next = cleanSub({ ...s, pts: s.pts.map((p, k) => (k === i ? { x: r.p[0] - og.x, y: r.p[1] - og.y } : p)) });
      const l = subLayout(next, og, o.top());
      msg = `<b>Punkt ${String.fromCharCode(65 + Math.min(25, i))}</b> · ${[l.lengths[i - 1], l.lengths[i]].filter((x) => x !== undefined).map((x) => `${fmt(x!)} mm`).join(' | ')}${r.how ? `<br><span class="muted">rastet ein: ${r.how}</span>` : ''}`;
    } else if (drag.kind === 'seg') {
      const g = drag.seg;
      // entlang des Abschnitts (Linie bleibt gerade); mit Umschalt frei in alle Richtungen
      let dx = q[0] - drag.start[0], dy = q[1] - drag.start[1];
      const a0 = s.pts[g], b0 = s.pts[g + 1];
      const L0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
      if (!e.shiftKey) { const ux = (b0.x - a0.x) / L0, uy = (b0.y - a0.y) / L0, t = snapD(dx * ux + dy * uy); dx = ux * t; dy = uy * t; }
      else { dx = snapD(dx); dy = snapD(dy); }
      next = cleanSub({ ...s, pts: s.pts.map((p, k) => (k === g || k === g + 1 ? { x: p.x + dx, y: p.y + dy } : p)) });
      msg = `<b>${KIND_TEXT[s.segs[g].kind]} verschieben</b> · X ${dx >= 0 ? '+' : ''}${fmt(dx)} · Y ${dy >= 0 ? '+' : ''}${fmt(dy)} mm<br><span class="muted">${e.shiftKey ? 'frei' : 'entlang der Linie · Umschalt = frei'}</span>`;
    } else if (drag.kind === 'post') {
      const l = subLayout(s, og, o.top());
      const g = drag.seg;
      const a = l.world[g], b = l.world[g + 1];
      const L = l.lengths[g] || 1;
      const t = Math.max(0, Math.min(L, snapD(((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / L)));
      const posts = [...l.segs[g].posts];
      posts[drag.idx] = t;
      next = cleanSub({ ...s, segs: s.segs.map((x, k) => (k === g ? { ...x, posts } : x)) });
      msg = `<b>Stütze</b> · ${fmt(t)} mm ab Abschnittsanfang`;
    } else {
      const l = subLayout(s, og, o.top());
      const hit = nearestOnPath(l, q);
      if (hit) {
        const st = Math.max(0, Math.min(l.stations[l.stations.length - 1], snapD(hit.st)));
        const arr = [...l.cross];
        arr[drag.idx] = st;
        next = cleanSub({ ...s, crossAt: arr });
        msg = `<b>Querlage</b> · ${fmt(st)} mm ab Punkt A`;
      }
    }
    override = o.subs().map((x) => (x.id === s.id ? next : x));
    showTip(msg, e.clientX, e.clientY);
    pushScene();
  };
  function endDrag() {
    window.removeEventListener('pointermove', onDragMove, true);
    window.removeEventListener('pointerup', onDragUp, true);
    drag = null;
  }
  const onDragUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    endDrag();
    const ov = override;
    override = null;
    showTip(null);
    if (d.moved && ov) {
      // Querlage nach dem Ziehen sortiert speichern → Auswahl auf das gezogene Stück
      const s = ov.find((x) => x.id === d.id);
      if (s && d.kind === 'cross' && s.crossAt) { const v = subLayout(s, org(), o.top()).cross[d.idx]; sel = { part: 'cross', seg: 0, idx: s.crossAt.indexOf(Math.round(v)) }; fixSel(s); }
      if (s && d.kind === 'post') { const v = s.segs[d.seg].posts?.[d.idx]; const ps = [...(s.segs[d.seg].posts ?? [])]; sel = { part: 'post', seg: d.seg, idx: v === undefined ? d.idx : ps.indexOf(v) }; }
      o.save(ov);
    } else { draw(); pushScene(); }
  };
  /** Querlage-Auswahl: Abschnitt passend zur Station (für die Anzeige) */
  function fixSel(s: Substructure) {
    if (sel?.part !== 'cross' || sel.idx === undefined) return;
    const l = subLayout(s, org(), o.top());
    const st = l.cross[sel.idx];
    if (st === undefined) { sel = null; return; }
    let seg = 0;
    for (let i = 0; i + 1 < l.stations.length; i++) if (st >= l.stations[i]) seg = i;
    sel = { part: 'cross', seg, idx: sel.idx };
  }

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
    const l = layoutOf(s);
    if (sel.part === 'post' && sel.idx !== undefined) {
      const g = sel.seg;
      const posts = l.segs[g].posts.filter((_, k) => k !== sel!.idx);
      sel = null;
      patch(s, { segs: s.segs.map((x, k) => (k === g ? { ...x, posts } : x)) });
      return;
    }
    if (sel.part === 'cross' && sel.idx !== undefined) {
      const arr = l.cross.filter((_, k) => k !== sel!.idx);
      sel = null;
      patch(s, { crossAt: arr });
      return;
    }
    const g = sel.seg;
    sel = null;
    patch(s, { segs: s.segs.map((x, k) => (k === g ? { kind: 'none' } : x)) });
  }

  function addAt(s: Substructure, q: V2): boolean {
    const l = layoutOf(s);
    if (addMode === 'post') {
      const hit = nearestOnPath(l, q, 'steel');
      if (!hit) { toastTip('Stützen gehen nur unter Stahlträger-Abschnitte.'); return false; }
      const posts = [...l.segs[hit.seg].posts, snapD(hit.t)].sort((a, b) => a - b);
      sel = { part: 'post', seg: hit.seg, idx: posts.indexOf(snapD(hit.t)) };
      patch(s, { segs: s.segs.map((x, k) => (k === hit.seg ? { ...x, posts } : x)) });
      return true;
    }
    const hit = nearestOnPath(l, q);
    if (!hit) return false;
    const st = snapD(hit.st);
    const arr = [...l.cross, st].sort((a, b) => a - b);
    sel = { part: 'cross', seg: hit.seg, idx: arr.indexOf(st) };
    patch(s, { crossAt: arr });
    return true;
  }
  let tipTimer = 0;
  function toastTip(text: string, x = innerWidth / 2, y = 80) { showTip(text, x, y); clearTimeout(tipTimer); tipTimer = window.setTimeout(() => showTip(null), 2600); }

  function setActive(on: boolean) {
    if (active === on) return;
    active = on;
    if (on) window.addEventListener('keydown', onKey, true);
    else { window.removeEventListener('keydown', onKey, true); sel = null; addMode = null; showTip(null); }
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
      if (addMode) { addMode = null; showTip(null); draw(); return; }
      if (sel) { sel = null; builtKey = ''; draw(); pushScene(); return; }
      setActive(false);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); e.stopImmediatePropagation(); deleteSel(); }
  };

  const input: SceneInput = {
    down(e, ray, machineAt) {
      if (drawing) {
        if (e.button !== 0) return false;
        const q = planeHit(ray, drawing.z);
        if (!q) return true;
        const prev = drawing.pts[drawing.pts.length - 1] ?? null;
        const r = snapPt(q, prev, e.clientX, e.clientY, drawing.z);
        if (prev && Math.hypot(r.p[0] - prev[0], r.p[1] - prev[1]) < SUB.minSeg) return true;
        drawing.pts.push(r.p);
        drawing.hover = null;
        drawPreview(e.clientX, e.clientY);
        return true;
      }
      if (addMode) {
        if (e.button !== 0) { addMode = null; showTip(null); draw(); return false; }
        const s = cur();
        if (!s) { addMode = null; return false; }
        const q = planeHit(ray, topOf(s));
        if (q) addAt(s, q);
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
      const hit = partAt(ray, machineAt);
      if (!hit) { setActive(false); return false; }
      if (hit.id !== selId) selId = hit.id;
      sel = hit.sel;
      o.clearMachine();
      active = false;
      setActive(true);
      const s = list().find((x) => x.id === hit.id)!;
      const q = planeHit(ray, topOf(s));
      const base = { id: hit.id, pointer: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
      if (hit.sel.part === 'post' && hit.sel.idx !== undefined) drag = { kind: 'post', seg: hit.sel.seg, idx: hit.sel.idx, ...base };
      else if (hit.sel.part === 'cross' && hit.sel.idx !== undefined) drag = { kind: 'cross', idx: hit.sel.idx, ...base };
      else if (q) drag = { kind: 'seg', seg: hit.sel.seg, start: q, ...base };
      if (drag) {
        window.addEventListener('pointermove', onDragMove, true);
        window.addEventListener('pointerup', onDragUp, true);
      }
      return true;
    },
    hover(e, ray) {
      if (drawing) {
        const q = planeHit(ray, drawing.z);
        if (!q) return 'crosshair';
        const prev = drawing.pts[drawing.pts.length - 1] ?? null;
        const r = snapPt(q, prev, e.clientX, e.clientY, drawing.z);
        drawing.hover = prev ? r.p : null;
        drawPreview(e.clientX, e.clientY, r.how);
        return 'crosshair';
      }
      if (addMode) { showTip(`<b>${addMode === 'post' ? '＋ Stütze' : '＋ Querlage'}</b> · Klick auf ${addMode === 'post' ? 'einen Stahlträger-Abschnitt' : 'den Unterbau'}<br><span class="muted">Esc = abbrechen</span>`, e.clientX, e.clientY); return 'copy'; }
      if (drag?.moved) return 'grabbing';
      if ((!pop.hidden || active) && handleAt(ray) !== null) return 'move';
      const h = partAt(ray, Infinity);
      return h ? (active && h.id === selId ? 'grab' : 'pointer') : null;
    },
    dblclick(_e, ray) {
      if (drawing) { stopDraw(true); return true; }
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
  const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `P${i + 1}`);

  function segRows(s: Substructure, l: SubLayout): string {
    const R = ro();
    return l.segs.map((g, i) => {
      const on = sel && (sel.part === 'fund' || sel.part === 'beam' || sel.part === 'post') && sel.seg === i;
      const kinds = (['fund', 'steel', 'none'] as SubKind[]).map((k) =>
        `<button type="button" class="seg-k${g.kind === k ? ' on' : ''}" data-sub-kind="${k}" data-seg="${i}" aria-pressed="${g.kind === k}"${R}>${KIND_TEXT[k]}</button>`).join('');
      const steel = g.kind === 'steel'
        ? `<div class="sub-seg-steel"><span class="muted small">${g.posts.length} Stütze${g.posts.length === 1 ? '' : 'n'} je Träger${g.auto ? ' (automatisch)' : ''}</span>
            <button type="button" class="btn small" data-sub-addpost="${i}"${R} title="Danach im 3D auf den Abschnitt klicken">＋ Stütze</button>
            ${g.auto ? '' : `<button type="button" class="btn small ghost" data-sub-autopost="${i}"${R} title="Stützen wieder automatisch setzen">↺ automatisch</button>`}</div>` : '';
      return `<div class="sub-seg${on ? ' on' : ''}">
          <div class="sub-seg-head"><button type="button" class="sub-seg-name" data-sub-segpick="${i}"><b>${letter(i)}–${letter(i + 1)}</b> <span class="muted small">${esc(segText(g))}</span></button>
            <label class="sub-len" title="Länge ändern – die folgenden Punkte wandern mit"><input type="number" step="50" data-sub-len="${i}" value="${Math.round(g.length)}"${R} /><span class="muted small">mm</span></label></div>
          <div class="sub-seg-kinds">${kinds}
            <button type="button" class="icon-btn" data-sub-split="${i}"${R} title="Abschnitt in der Mitte teilen">✂</button>
            <button type="button" class="icon-btn" data-sub-segdel="${i}"${s.pts.length <= 2 ? ' disabled' : R} title="Abschnitt entfernen (Linienzug wird an dieser Stelle verbunden)">✕</button></div>
          ${steel}</div>`;
    }).join('');
  }

  function selInfo(s: Substructure, l: SubLayout): string {
    if (addMode) return `<div class="sub-sel"><b>${addMode === 'post' ? '＋ Stütze' : '＋ Querlage'}</b>: im 3D auf ${addMode === 'post' ? 'einen Stahlträger-Abschnitt' : 'den Unterbau'} klicken. <button type="button" class="btn small ghost" data-sub-addoff>Fertig</button></div>`;
    if (!sel) return '';
    const R = ro();
    let what = '';
    if (sel.part === 'post' && sel.idx !== undefined) what = `Stütze ${sel.idx + 1} in ${letter(sel.seg)}–${letter(sel.seg + 1)} · ${fmt(l.segs[sel.seg]?.posts[sel.idx] ?? 0)} mm ab ${letter(sel.seg)}`;
    else if (sel.part === 'cross' && sel.idx !== undefined) what = `Querlage ${sel.idx + 1} · ${fmt(l.cross[sel.idx] ?? 0)} mm ab A`;
    else what = `${KIND_TEXT[s.segs[sel.seg]?.kind ?? 'fund']} ${letter(sel.seg)}–${letter(sel.seg + 1)}`;
    const del = sel.part === 'post' || sel.part === 'cross' ? 'löschen' : 'herausnehmen (Lücke)';
    return `<div class="sub-sel"><span><b>Gewählt:</b> ${esc(what)}<br><span class="muted small">ziehen = verschieben${sel.part === 'fund' || sel.part === 'beam' ? ' (entlang der Linie, Umschalt = frei)' : ''} · Entf = ${del} · Esc = abwählen</span></span>
      <button type="button" class="btn small ghost" data-sub-seldel${R}>${del === 'löschen' ? 'Löschen' : 'Herausnehmen'}</button></div>`;
  }

  let lastHtml = '';
  function draw() {
    const act = pop.ownerDocument.activeElement;
    if (act && pop.contains(act) && act.matches('input[type=number], input[type=text], input:not([type]), select, textarea')) return;
    const ss = list();
    const s = cur();
    const R = ro();
    const drawBtn = `<div class="walk-draw sub-draw"><button type="button" class="btn${drawing ? ' accent' : ''}" data-sub-draw${R} title="In der Draufsicht Punkte klicken, Doppelklick oder Enter = fertig">${drawing ? '■ Fertig' : '✎ Unterbau zeichnen'}</button></div>
      ${drawing ? '<p class="note">Punkte A → B → C … klicken (Mitte zwischen den Scheiben). Rastet an Maschinen-Ecken und -Kanten ein. Doppelklick oder Enter = fertig, Esc = abbrechen. Neue Abschnitte sind Fundamente – danach je Abschnitt umstellen.</p>' : ''}`;
    const tabs = ss.length > 1 ? `<div class="hall-tabs">${ss.map((x) => `<button type="button" class="hall-tab${x.id === s?.id ? ' on' : ''}" data-sub-pick="${esc(x.id)}" aria-pressed="${x.id === s?.id}">${esc(subName(ss, x.id))}<span class="muted small">${x.segs.length} Abschnitt${x.segs.length === 1 ? '' : 'e'}</span></button>`).join('')}</div>` : '';
    let body: string;
    if (!s) {
      body = `${drawBtn}<p class="bd-empty muted">Noch kein Unterbau. Zeichne einen Linienzug unter den Maschinen – jeder Abschnitt wird ein Fundament (zwei Wandscheiben, je nach Länge mit Öffnungen) oder ein Stahlträger-Verbinder mit Stützen. Die Querlage (HEB 240) kommt automatisch obendrauf.</p>`;
    } else {
      const l = layoutOf(s);
      const t = (x: number) => (x / 1000).toLocaleString('de-DE', { maximumFractionDigits: 2 });
      body = `${drawBtn}${tabs}
        <div class="bd-grid">
          <label>Name <input type="text" maxlength="60" data-sub-name value="${esc(s.name ?? '')}" placeholder="${esc(subName(ss, s.id))}"${R} /></label>
          <label title="Oberkante Scheiben und Träger = Unterkante Maschine. Leer = aus den Verkaufs-Infos (Oberkante Sägeboden − Höhe Stahlträger − Höhe Sägeboden)">Oberkante <input type="number" step="10" data-sub-top value="${s.top ?? ''}" placeholder="${fmt(topOf())}"${R} /><span class="muted small">mm</span></label>
        </div>
        ${selInfo(s, l)}
        <div class="fence-sub">Abschnitte</div>
        <div class="sub-segs">${segRows(s, l)}</div>
        <div class="bd-btns"><button type="button" class="btn small" data-sub-extend${R} title="Am Ende einen Abschnitt (3 m) anhängen">＋ Abschnitt am Ende</button></div>
        <p class="note">Abschnitt im 3D anklicken und ziehen = verschieben, weiße Griffe ziehen = Länge ändern. Bis ${fmt(s.closedMax)} mm geschlossen, bis ${fmt(s.oneOpenMax)} mm eine Öffnung, darüber zwei mit Mittelpfeiler.</p>
        <div class="fence-sub">Fundament</div>
        <div class="bd-grid">
          ${numIn('clear', s.clear, 'Lichte Weite', 'Abstand zwischen den beiden Scheiben (innen)')}
          ${numIn('wall', s.wall, 'Scheibendicke')}
          ${numIn('pier', s.pier, 'Pfeiler', 'Breite der Pfeiler neben den Öffnungen')}
          ${numIn('openH', s.openH, 'Öffnung Höhe', 'Lichte Höhe der Öffnungen ab Boden')}
          ${numIn('closedMax', s.closedMax, 'Geschlossen bis', 'Bis zu dieser Länge ist die Scheibe geschlossen', 100)}
          ${numIn('oneOpenMax', s.oneOpenMax, 'Eine Öffnung bis', 'Bis zu dieser Länge eine Öffnung, darüber zwei mit Mittelpfeiler', 100)}
        </div>
        <div class="fence-sub">Stahlbau</div>
        <div class="bd-grid">
          ${profSel('beam', s.beam, 'Träger')}
          ${profSel('post', s.post, 'Stützen')}
          ${numIn('postSpan', s.postSpan, 'Stützenabstand max.', 'Automatisch gesetzte Stützen stehen höchstens so weit auseinander', 100)}
        </div>
        <div class="fence-sub">Querlage</div>
        <div class="bd-grid">
          ${profSel('cross', s.cross, 'Profil')}
          ${numIn('crossLen', s.crossLen, 'Länge', 'Länge der Querträger, mittig auf der Linie')}
          ${numIn('crossGap', s.crossGap, 'Abstand max.', 'Automatisch verteilt: höchstens dieser Abstand', 50)}
        </div>
        <div class="bd-btns"><span class="muted small">${l.cross.length} Stück${l.crossAuto ? ' (automatisch)' : ''}</span>
          <button type="button" class="btn small" data-sub-addcross${R} title="Danach im 3D auf den Unterbau klicken">＋ Querlage</button>
          ${l.crossAuto ? '' : `<button type="button" class="btn small ghost" data-sub-autocross${R}>↺ neu verteilen</button>`}</div>
        <div class="fence-sub">Mengen</div>
        <div class="walk-bom">
          <div><span>Beton (Scheiben)</span><span>${l.concreteM3.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m³</span></div>
          <div><span>Stahl Träger + Stützen</span><span>${t(l.steelKg.beam + l.steelKg.post)} t</span></div>
          <div><span>Stahl Querlage</span><span>${t(l.steelKg.cross)} t</span></div>
        </div>
        <div class="fence-sub">Anzeigen</div>
        ${chk('data-sub-show="hide3d"', !s.hide3d, 'Im 3D')}${chk('data-sub-show="hideDrawing"', !s.hideDrawing, 'In der Zeichnung')}${chk('data-sub-glass', !!s.glass, 'Gläsern (durchsichtig)')}
        <p class="note">3D-Export (STEP/IFC/GLB): je Unterbau eigene Objekte „Fundament“, „Stahlbau“ und „Querlage“.</p>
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
    if (!on) { stopDraw(false); addMode = null; }
    builtKey = '';
    draw();
    pushScene();
  }
  o.button.addEventListener('click', () => show(pop.hidden));

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-sub-close]')) { show(false); return; }
    if (t.closest('[data-sub-draw]')) { if (drawing) stopDraw(true); else startDraw(); return; }
    const pick = t.closest<HTMLElement>('[data-sub-pick]');
    if (pick) { selId = pick.dataset.subPick!; sel = null; builtKey = ''; draw(); pushScene(); return; }
    const s = cur();
    if (!s) return;
    const segOf = (k: string) => Number(t.closest<HTMLElement>(`[${k}]`)?.getAttribute(k));
    if (t.closest('[data-sub-del]')) { change(s.id, null); selId = null; sel = null; return; }
    if (t.closest('[data-sub-addoff]')) { addMode = null; showTip(null); draw(); return; }
    if (t.closest('[data-sub-seldel]')) { deleteSel(); return; }
    const sp = t.closest<HTMLElement>('[data-sub-segpick]');
    if (sp) { sel = { part: s.segs[Number(sp.dataset.subSegpick)]?.kind === 'steel' ? 'beam' : 'fund', seg: Number(sp.dataset.subSegpick) }; setActive(true); builtKey = ''; draw(); pushScene(); return; }
    const kb = t.closest<HTMLElement>('[data-sub-kind]');
    if (kb) {
      const i = Number(kb.dataset.seg), k = kb.dataset.subKind as SubKind;
      patch(s, { segs: s.segs.map((x, j) => (j === i ? { kind: k } : x)) });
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
      // erster/letzter Abschnitt: Endpunkt weg; sonst Endpunkt dieses Abschnitts weg (Nachbar rückt nach)
      sel = null;
      change(s.id, removePoint(s, i === 0 ? 0 : i + 1));
      return;
    }
    if (t.closest('[data-sub-extend]')) {
      const a = s.pts[s.pts.length - 2], b = s.pts[s.pts.length - 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const p: SXY = { x: b.x + ((b.x - a.x) / l) * 3000, y: b.y + ((b.y - a.y) / l) * 3000 };
      change(s.id, cleanSub({ ...s, pts: [...s.pts, p], segs: [...s.segs, { kind: 'fund' }] }));
      return;
    }
    if (t.closest('[data-sub-addpost]')) { if (guard()) { addMode = 'post'; setActive(true); draw(); } return; }
    if (t.closest('[data-sub-addcross]')) { if (guard()) { addMode = 'cross'; setActive(true); draw(); } return; }
    if (t.closest('[data-sub-autopost]')) {
      const i = segOf('data-sub-autopost');
      patch(s, { segs: s.segs.map((x, j) => (j === i ? { kind: x.kind } : x)) });
      return;
    }
    if (t.closest('[data-sub-autocross]')) { sel = null; patch(s, { crossAt: undefined }); }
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
      endDrag();
      window.removeEventListener('keydown', onKey, true);
      clearTimeout(tipTimer);
      scene?.setSubInput(null);
      scene?.setSubs(null);
      for (const [, b] of built) disposeSub(b.obj);
      pop.remove();
      tip.remove();
    },
  };
}
