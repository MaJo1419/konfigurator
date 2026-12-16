import * as THREE from 'three';
import { deleteUnlessBackedUp } from '@/data/backups-repo';
import { errorText } from '@/core/errors';
import { expandZips } from '@/core/unzip';
import { deleteImportGlb, loadImportGlb, saveImportGlb } from '@/data/import-storage';
import { MAX_FILE_BYTES } from '@/data/model-storage';
import {
  baseName, importKindOf, partTypeName, importName, initialPlace, offsetToBasis, partGroups, toggleParts, FAR_MM, IMPORT_ACCEPT, MAX_IMPORTS,
  type Import3d, type Import3dKind,
} from '@/domain/import3d';
import type { Collision } from '@/render3d/import-collide';
import type { ImportLayer } from '@/render3d/import-layer';
import type { PlantScene } from '@/render3d/plant-scene';
import { esc, holdWhileEditing, toast } from '@/ui/dom';

/**
 * 0.378 (Basti): fremde 3D-Daten (IFC aus Tekla, STEP aus Solid Edge …) in die Anlage holen.
 * Knopf „3D-Import“ oben: mehrere Dateien nacheinander (auch als ZIP), je Import Lage, Drehung, Punkt auf Basis,
 * Anzeige (3D, Zeichnung, gläsern) und Teile nach Typ ein-/ausblenden. In der Positionsliste je Import eine Zeile.
 */
export interface ImportPanel {
  sync(): void;
  attach(scene: PlantScene): void;
  listHtml(): string;
  onListAction(el: HTMLElement): boolean;
  onListChange(el: HTMLElement): boolean;
  /** 0.381 Zeichnung: Name und Art je Teil (Kennung „imp:<id>:<Teil>“) */
  partLabels(): { names: Map<string, string>; kinds: Map<string, string> };
  dispose(): void;
}

/** in der Teileliste höchstens so viele Einzelteile je Typ zeigen (sonst wird das Fenster zäh) */
const MAX_ROWS = 200;

export function createImportPanel(o: {
  button: HTMLButtonElement;
  host: HTMLElement;
  /** 3D-Bereich (für „Punkt wählen“) */
  view: HTMLElement;
  projectId: string;
  readOnly(): boolean;
  list(): Import3d[];
  save(list: Import3d[]): void;
  onReadOnlyTry(): void;
  /** 0.388 Kollisionsprüfung an? (gespeichert in der Anlage) */
  checkOn(): boolean;
  setCheck(on: boolean): void;
  /** Kurzzeichen/Name einer Maschine (z. B. „Ar3 · Abtransport“) */
  machineLabel(uid: string): string;
  /** Maschine in der Anlage wählen */
  selectMachine(uid: string): void;
}): ImportPanel {
  let scene: PlantScene | null = null;
  let layer: ImportLayer | null = null;
  let selId: string | null = null;
  /** Warteschlange: Dateien werden nacheinander umgewandelt */
  const queue: File[] = [];
  let busy: { name: string; text: string } | null = null;
  let picking: { id: string; off: () => void } | null = null;
  /** aufgeklappte Typ-Gruppen in der Teileliste (je Import) */
  const openTypes = new Set<string>();
  let partFilter = '';
  let pickZ = true;
  /** neu importiert: nach dem Laden ganz zeigen */
  const wantFit = new Set<string>();
  /** 0.388 Kollisionen: Ergebnis der letzten Prüfung (null = läuft / noch nicht geprüft) */
  let hits: Collision[] | null = null;
  let checkTimer = 0;
  let checkRun = 0;
  let marks: THREE.Object3D | null = null;

  const pop = document.createElement('div');
  pop.className = 'bd-pop imp-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', '3D-Import');
  o.host.append(pop);
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = IMPORT_ACCEPT;
  file.multiple = true;
  file.hidden = true;

  const fmt = (v: number) => Math.round(v).toLocaleString('de-DE');
  const fmtMb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024)).toLocaleString('de-DE')} KB` : `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`);
  const fmtM = (mm: number) => (mm / 1000).toLocaleString('de-DE', { maximumFractionDigits: mm < 10000 ? 2 : 1 });
  const KIND: Record<Import3dKind, string> = { ifc: 'IFC', step: 'STEP', glb: 'GLB' };
  const byId = (id: string) => o.list().find((x) => x.id === id);
  const cur = (): Import3d | undefined => { const l = o.list(); return l.find((x) => x.id === selId) ?? l[0]; };
  const summary = (it: Import3d) => `${KIND[it.kind]} · ${fmtM(it.max[0] - it.min[0])} × ${fmtM(it.max[1] - it.min[1])} × ${fmtM(it.max[2] - it.min[2])} m`;

  function guard(): boolean {
    if (o.readOnly()) { o.onReadOnlyTry(); draw(); return false; }
    return true;
  }
  function change(id: string, patch: Partial<Import3d> | null) {
    if (!guard()) return;
    const list = o.list();
    o.save(patch === null ? list.filter((x) => x.id !== id) : list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }
  function remove(id: string) {
    if (!guard()) return;
    const it = byId(id);
    if (!it) return;
    if (!confirm(`3D-Import „${importName(o.list(), id)}“ entfernen? Die umgewandelte Datei wird gelöscht.`)) return;
    if (selId === id) selId = null;
    if (picking?.id === id) stopPick();
    change(id, null);
    deleteUnlessBackedUp(o.projectId, it.fileId, deleteImportGlb); // 0.466: Rücksicherung braucht sie evtl. noch
  }

  // ---------- Einlesen (mehrere Dateien nacheinander) ----------
  async function addFiles(files: File[]) {
    if (!guard()) return;
    let list: File[];
    try {
      // ZIP: IFC bevorzugt, sonst GLB (Form) – STEP nur, wenn nichts anderes drin ist (GLB + STEP = dasselbe Modell)
      list = [];
      for (const f of files) {
        if (importKindOf(f.name) !== 'zip') { list.push(f); continue; }
        const inner = await expandZips([f], /\.(ifc|glb|step|stp)$/i);
        const pick = inner.filter((x) => /\.ifc$/i.test(x.name)).length ? inner.filter((x) => /\.ifc$/i.test(x.name))
          : inner.filter((x) => /\.glb$/i.test(x.name)).length ? inner.filter((x) => /\.glb$/i.test(x.name)) : inner;
        if (!pick.length) toast(`In „${f.name}“ ist keine IFC-, STEP- oder GLB-Datei.`, 'err');
        list.push(...pick);
      }
    } catch (e) { toast(errorText(e), 'err'); return; }
    const bad = list.filter((f) => !importKindOf(f.name));
    if (bad.length) toast(`Nicht unterstützt: ${bad.map((f) => f.name).join(', ')} – erlaubt sind IFC, STEP, GLB und ZIP.`, 'err');
    const ok = list.filter((f) => importKindOf(f.name));
    const room = MAX_IMPORTS - o.list().length - queue.length - (busy ? 1 : 0);
    if (ok.length > room) toast(`Höchstens ${MAX_IMPORTS} Importe je Anlage – ${ok.length - Math.max(0, room)} Datei(en) übersprungen.`, 'err');
    queue.push(...ok.slice(0, Math.max(0, room)));
    void work();
  }
  async function work() {
    if (busy) return;
    const f = queue.shift();
    if (!f) { draw(); return; }
    busy = { name: f.name, text: 'wird vorbereitet …' };
    draw();
    try {
      const kind = importKindOf(f.name) as Import3dKind;
      const { runImport } = await import('@/render3d/import-run');
      const res = await runImport(f, kind, MAX_FILE_BYTES, (t) => { if (busy) { busy.text = t; showProgress(); } });
      if (busy) { busy.text = 'wird gespeichert …'; showProgress(); }
      const { fileId, bytes } = await saveImportGlb(o.projectId, res.glb);
      const id = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
      const place = initialPlace(res.base);
      const it: Import3d = {
        id, name: baseName(f.name), file: f.name, kind, fileId, bytes, base: res.base, min: res.min, max: res.max,
        ...place, rot: 0, parts: res.parts.length, triangles: res.triangles, ratio: res.ratio, createdAt: Date.now(),
      };
      selId = id;
      o.save([...o.list(), it]);
      const far = Math.hypot(...res.base) > FAR_MM;
      toast(`„${f.name}“ importiert: ${res.parts.length.toLocaleString('de-DE')} Bauteile${res.ratio < 1 ? `, vereinfacht auf ${Math.max(1, Math.round(res.ratio * 100))} %` : ''}.${far ? ' Die Datei lag weit weg (Landeskoordinaten) und liegt jetzt im Nullpunkt – mit 📍 Punkt auf Basis ausrichten.' : ''}`, 'ok');
      wantFit.add(id);
    } catch (e) {
      toast(`„${f.name}“: ${errorText(e)}`, 'err');
    } finally {
      busy = null;
      void work();
    }
  }
  function showProgress() {
    const el = pop.querySelector<HTMLElement>('[data-imp-progress]');
    if (el && busy) el.textContent = `⏳ ${busy.name}: ${busy.text}${queue.length ? ` (danach noch ${queue.length})` : ''}`;
    else draw();
  }

  function fit(id: string) {
    if (!scene || !layer) return;
    const box = layer.box(id);
    if (box.isEmpty()) { setTimeout(() => { if (byId(id) && layer && !layer.box(id).isEmpty()) scene?.fitAll(layer.box(id)); }, 800); return; }
    scene.fitAll(box);
  }

  // ---------- Punkt auf Basis ----------
  function stopPick() {
    picking?.off();
    picking = null;
    o.view.classList.remove('bd-picking');
  }
  function startPick(id: string) {
    stopPick();
    const it = byId(id);
    if (!scene || !layer || !it) return;
    if (it.hide3d) change(id, { hide3d: false });
    const rc = new THREE.Raycaster();
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const obj = layer?.object(id), now = byId(id);
      if (!obj || !now || !scene) { stopPick(); return; }
      rc.ray.copy(scene.rayAt(e.clientX, e.clientY));
      const hit = rc.intersectObject(obj, true).find((h) => (h.object as THREE.Mesh).isMesh && visibleUp(h.object));
      if (!hit) { toast('Bitte direkt auf das importierte Modell klicken.', 'err'); return; }
      // auf die nächste Ecke des getroffenen Dreiecks einrasten, wenn sie nah genug ist (≈ 14 Bildpunkte)
      let at = hit.point.clone(), snapped = false;
      const r2 = scene.rayAt(e.clientX + 14, e.clientY);
      const tol = r2.distanceToPoint(hit.point);
      const m = hit.object as THREE.Mesh;
      if (hit.face) {
        const pos = m.geometry.getAttribute('position');
        let best = tol;
        for (const k of [hit.face.a, hit.face.b, hit.face.c]) {
          const v = new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(m.matrixWorld);
          const d = v.distanceTo(hit.point);
          if (d <= best) { best = d; at = v; snapped = true; }
        }
      }
      change(id, offsetToBasis(now, at, pickZ));
      stopPick();
      draw();
      toast(`${snapped ? 'Ecke' : 'Punkt'} liegt jetzt auf dem Nullpunkt „Basis“${pickZ ? '' : ' (Höhe bleibt)'}.`, 'ok');
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { stopPick(); draw(); } };
    o.view.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    o.view.classList.add('bd-picking');
    picking = { id, off: () => { o.view.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); } };
    toast('Jetzt im 3D auf einen Punkt des importierten Modells klicken (rastet an Ecken ein) – er kommt auf den Nullpunkt „Basis“. Esc = abbrechen.');
  }
  const visibleUp = (x: THREE.Object3D) => { for (let p: THREE.Object3D | null = x; p; p = p.parent) if (!p.visible) return false; return true; };

  // ---------- Fenster ----------
  const numIn = (k: 'x' | 'y' | 'z' | 'rot', v: number, ro: string) =>
    `<label><span class="ax ${k === 'rot' ? '' : k}">${k === 'rot' ? '⟳' : k.toUpperCase()}</span><input type="number" step="any" data-imp-num="${k}" value="${Math.round(v * 10) / 10}"${ro} /><span class="muted">${k === 'rot' ? '°' : 'mm'}</span></label>`;

  function partsBox(it: Import3d, ro: string): string {
    const parts = layer?.parts(it.id) ?? [];
    if (!parts.length) return `<p class="muted small">Teile werden geladen …</p>`;
    const off = new Set(it.off ?? []);
    const q = partFilter.trim().toLowerCase();
    const groups = partGroups(parts);
    const rows = groups.map((g) => {
      const hidden = g.idx.filter((i) => off.has(i)).length;
      const key = `${it.id}|${g.key}`;
      const isOpen = openTypes.has(key) || !!q;
      const shown = q ? g.idx.filter((i) => parts[i].name.toLowerCase().includes(q)) : g.idx;
      if (q && !shown.length) return '';
      const list = isOpen ? shown.slice(0, MAX_ROWS).map((i) => `<label class="imp-part${off.has(i) ? ' off' : ''}">
          <input type="checkbox" data-imp-part="${i}"${off.has(i) ? '' : ' checked'}${ro} /><span title="${esc(parts[i].name)}">${esc(parts[i].name)}</span></label>`).join('')
        + (shown.length > MAX_ROWS ? `<p class="muted small">… und ${fmt(shown.length - MAX_ROWS)} weitere (Suche benutzen)</p>` : '') : '';
      return `<div class="imp-group">
        <div class="imp-ghead">
          <input type="checkbox" data-imp-type="${esc(g.key)}"${hidden === g.idx.length ? '' : ' checked'}${hidden && hidden < g.idx.length ? ' data-mixed' : ''}${ro} title="Alle ${esc(g.name)} zeigen / ausblenden" aria-label="${esc(g.name)} zeigen" />
          <button type="button" class="imp-gtoggle" data-imp-open="${esc(g.key)}" aria-expanded="${isOpen}">${isOpen ? '▴' : '▾'} ${esc(g.name)}</button>
          <span class="muted small">${fmt(g.idx.length)}${hidden ? ` · ${fmt(hidden)} aus` : ''}</span>
        </div>
        ${isOpen ? `<div class="imp-plist">${list}</div>` : ''}
      </div>`;
    }).join('');
    return `${parts.length > 8 ? `<input type="search" class="bd-gfilter" data-imp-filter placeholder="Teil suchen …" value="${esc(partFilter)}" aria-label="Teil suchen" />` : ''}
      ${ro ? '' : `<div class="bd-btns"><button type="button" class="btn small" data-imp-act="all-on"${off.size ? '' : ' disabled'}>Alle zeigen</button></div>`}
      <div class="imp-groups">${rows || '<p class="muted small">Kein Teil gefunden.</p>'}</div>`;
  }

  // ---------- Kollisionsprüfung ----------
  function hitText(c: Collision): string {
    const parts = layer?.parts(c.impId) ?? [];
    const p = parts[c.part];
    const kind = p ? partTypeName(p.type) : '';
    return `${o.machineLabel(c.uid)} ↔ ${p?.name ?? `Teil ${c.part + 1}`}${kind && kind !== p?.name ? ` (${kind})` : ''}${o.list().length > 1 ? ` · ${importName(o.list(), c.impId)}` : ''}`;
  }
  function collStatus(): string {
    if (!o.checkOn()) return 'aus';
    if (hits === null) return 'wird geprüft …';
    return hits.length ? `⚠ ${hits.length.toLocaleString('de-DE')}${hits.length >= 500 ? '+' : ''} Kollision${hits.length === 1 ? '' : 'en'}` : '✓ keine Kollision';
  }
  function collHtml(ro: string): string {
    const on = o.checkOn();
    const list = on && hits?.length ? `<div class="imp-hits">${hits.slice(0, 60).map((c, i) => `<button type="button" class="imp-hit" data-imp-hit="${i}" title="Hinspringen und Maschine wählen">${esc(hitText(c))}</button>`).join('')}${hits.length > 60 ? `<p class="muted small">… und ${fmt(hits.length - 60)} weitere</p>` : ''}</div>` : '';
    return `<div class="fence-sub">Kollisionsprüfung</div>
      <label class="hall-check"><input type="checkbox" data-imp-check ${on ? 'checked' : ''}${ro} /> Anlage gegen die Importe prüfen (rot markiert)</label>
      <p class="imp-cstate small ${on && hits?.length ? 'bad' : 'muted'}" data-imp-cstate>${esc(collStatus())}</p>
      ${list}`;
  }
  function setMarks(o3: THREE.Object3D | null) {
    if (marks) { marks.parent?.remove(marks); marks.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose?.(); }); }
    marks = o3;
    if (marks && layer) layer.group.add(marks);
  }
  function paintStatus() {
    const t = collStatus();
    const bad = o.checkOn() && !!hits?.length;
    document.querySelectorAll<HTMLElement>('[data-imp-coll]').forEach((el) => { el.textContent = bad ? t : ''; el.hidden = !bad; });
    if (!pop.hidden) draw();
  }
  /** neu prüfen (gebündelt: erst wenn sich eine halbe Sekunde nichts mehr ändert) */
  function scheduleCheck() {
    clearTimeout(checkTimer);
    if (!o.checkOn() || !o.list().length) {
      checkRun++;
      if (hits !== null || marks) { hits = o.checkOn() ? [] : null; setMarks(null); paintStatus(); }
      return;
    }
    checkTimer = window.setTimeout(() => void runCheck(), 500);
  }
  async function runCheck() {
    const run = ++checkRun;
    const s = scene, l = layer;
    if (!s || !l) return;
    await s.whenBuilt();
    if (run !== checkRun || (l.group.userData.pending ?? 0) > 0) return; // ein Import lädt noch – onLoaded prüft danach
    const { findCollisions, collisionMarks } = await import('@/render3d/import-collide');
    if (run !== checkRun || !o.checkOn()) return;
    const imps = o.list().filter((x) => !x.hide3d).map((x) => ({ id: x.id, obj: l.object(x.id) })).filter((x): x is { id: string; obj: THREE.Object3D } => !!x.obj);
    try {
      hits = findCollisions(s.machineObjects(), imps);
    } catch (e) {
      hits = [];
      toast(`Kollisionsprüfung: ${errorText(e)}`, 'err');
    }
    setMarks(hits.length ? collisionMarks(hits) : null);
    paintStatus();
  }
  function jumpTo(c: Collision) {
    if (!scene) return;
    scene.zoomTo(c.box.clone().expandByScalar(1500));
    o.selectMachine(c.uid);
  }

  function draw() {
    // beim Tippen / offener Auswahlliste nicht neu aufbauen (Fokus und Getipptes bleiben) – 0.452: nachgeholt beim Verlassen
    if (!holdWhileEditing(pop, draw)) {
      if (busy) showProgress();
      return;
    }
    const list = o.list();
    const it = cur();
    const ro = o.readOnly() ? ' disabled' : '';
    const tabs = list.length > 1
      ? `<div class="hall-tabs">${list.map((x) => `<button type="button" class="hall-tab${x.id === it?.id ? ' on' : ''}" data-imp-pick="${esc(x.id)}" aria-pressed="${x.id === it?.id}" title="${esc(x.file)}">${esc(importName(list, x.id))}<span class="muted small">${esc(summary(x))}</span></button>`).join('')}</div>`
      : '';
    const far = it ? Math.hypot(...it.base) > FAR_MM : false;
    const body = !it
      ? `<p class="bd-empty muted">Noch nichts importiert. Hier holst du fremde 3D-Daten in die Anlage, z. B. die Kundenhalle aus <b>Tekla (IFC)</b> oder eine Bestandsanlage aus <b>Solid Edge (STEP)</b>. Mehrere Dateien nacheinander oder gleichzeitig, auch als ZIP.</p>`
      : `${tabs}
        <div class="imp-head">
          <input class="bd-name" data-imp-name value="${esc(importName(list, it.id))}" maxlength="80" autocomplete="off" spellcheck="false"${o.readOnly() ? ' readonly' : ''} aria-label="Name" title="Name (umbenennbar) – Datei: ${esc(it.file)}" />
          <button type="button" class="icon-btn" data-imp-act="fit" title="Diesen Import ganz zeigen" aria-label="Zeigen">⤢</button>
        </div>
        <p class="muted small">${esc(it.file)} · ${esc(summary(it))} · ${fmt(it.parts)} Bauteile · ${fmt(it.triangles)} Dreiecke${it.ratio < 1 ? ` (vereinfacht auf ${Math.max(1, Math.round(it.ratio * 100))} %)` : ''} · ${fmtMb(it.bytes)}</p>
        <div class="fence-sub">Lage (Bezugspunkt = Mitte unten)</div>
        <div class="bd-grid">${numIn('x', it.x, ro)}${numIn('y', it.y, ro)}${numIn('z', it.z, ro)}${numIn('rot', it.rot, ro)}</div>
        ${ro ? '' : `<div class="bd-btns">
          <button type="button" class="btn small${picking?.id === it.id ? ' primary' : ''}" data-imp-act="pick" title="Danach im 3D auf einen Punkt des Modells klicken (rastet an Ecken ein) – dieser Punkt kommt auf den Nullpunkt „Basis“">📍 Punkt auf Basis</button>
          <button type="button" class="btn small" data-imp-act="orig"${far ? ' disabled' : ''} title="${far ? 'Die Datei liegt in Landeskoordinaten (weiter als 1 km weg) – Original-Lage nicht sinnvoll' : 'Wieder an die Stelle aus der Datei (passt dann zu anderen Dateien aus demselben Projekt)'}">↺ Lage aus der Datei</button>
          <button type="button" class="btn small" data-imp-act="rot-90" title="90° nach links drehen (um den Bezugspunkt)">⟲ 90°</button>
          <button type="button" class="btn small" data-imp-act="rot+90" title="90° nach rechts drehen (um den Bezugspunkt)">⟳ 90°</button>
        </div>
        <label class="hall-check"><input type="checkbox" data-imp-pickz ${pickZ ? 'checked' : ''} /> Beim 📍 auch die Höhe (Z) auf 0</label>`}
        <div class="fence-sub">Anzeigen</div>
        <label class="hall-check"><input type="checkbox" data-imp-show="hide3d" ${it.hide3d ? '' : 'checked'}${ro} /> Im 3D</label>
        <label class="hall-check"><input type="checkbox" data-imp-show="hideDrawing" ${it.hideDrawing ? '' : 'checked'}${ro} /> In der Zeichnung</label>
        <label class="hall-check"><input type="checkbox" data-imp-glass ${it.glass ? 'checked' : ''}${ro} /> Gläsern (durchsichtig)</label>
        <div class="fence-sub">Teile</div>
        ${partsBox(it, ro)}
        ${ro ? '' : `<div class="bd-btns"><button type="button" class="btn ghost small" data-imp-act="del">${esc(importName(list, it.id))} entfernen</button></div>`}`;
    pop.innerHTML = `<div class="bd-head"><strong>3D-Import</strong><span class="spacer"></span>
        <button type="button" class="icon-btn" data-imp-act="close" aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-body">
        ${o.readOnly() ? '' : `<button type="button" class="btn accent imp-add" data-imp-act="add"${list.length >= MAX_IMPORTS ? ' disabled' : ''} title="IFC (Tekla, Revit …), STEP (Solid Edge …), GLB oder ZIP – mehrere auf einmal möglich">＋ Datei importieren (IFC, STEP, ZIP)</button>`}
        <div class="bd-progress muted small" data-imp-progress ${busy ? '' : 'hidden'}>${busy ? `⏳ ${esc(busy.name)}: ${esc(busy.text)}${queue.length ? ` (danach noch ${queue.length})` : ''}` : ''}</div>
        ${list.length ? collHtml(ro) : ''}
        ${body}
        <p class="note">Die Datei wird im Browser umgewandelt und verkleinert gespeichert (höchstens ${MAX_FILE_BYTES / 1024 / 1024} MB komprimiert, kostenlos in der Datenbank). Liegt sie in denselben Koordinaten wie die Anlage, passt sie sofort; sonst mit 📍 ausrichten. Auch per Ziehen &amp; Ablegen auf dieses Fenster.</p>
      </div>`;
    pop.append(file);
    pop.querySelectorAll<HTMLInputElement>('[data-mixed]').forEach((c) => { c.indeterminate = true; });
    o.button.classList.toggle('on', !pop.hidden);
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function show(on: boolean) {
    pop.hidden = !on;
    if (!on) stopPick();
    draw();
  }
  o.button.addEventListener('click', () => show(!!pop.hidden));

  file.addEventListener('change', () => {
    const fs = [...(file.files ?? [])];
    file.value = '';
    if (fs.length) void addFiles(fs);
  });
  pop.addEventListener('dragover', (e) => { if (!o.readOnly()) { e.preventDefault(); pop.classList.add('drop'); } });
  pop.addEventListener('dragleave', () => pop.classList.remove('drop'));
  pop.addEventListener('drop', (e) => {
    pop.classList.remove('drop');
    if (o.readOnly()) return;
    e.preventDefault();
    const fs = [...(e.dataTransfer?.files ?? [])];
    if (fs.length) void addFiles(fs);
  });

  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-imp-act]')?.dataset.impAct;
    if (act === 'close') { show(false); return; }
    if (act === 'add') { if (guard()) file.click(); return; }
    const hb = t.closest<HTMLElement>('[data-imp-hit]');
    if (hb) { const c = hits?.[Number(hb.dataset.impHit)]; if (c) jumpTo(c); return; }
    const pick = t.closest<HTMLElement>('[data-imp-pick]');
    if (pick) { selId = pick.dataset.impPick!; partFilter = ''; stopPick(); draw(); return; }
    const tg = t.closest<HTMLElement>('[data-imp-open]');
    const it = cur();
    if (!it) return;
    if (tg) { const k = `${it.id}|${tg.dataset.impOpen}`; if (openTypes.has(k)) openTypes.delete(k); else openTypes.add(k); draw(); return; }
    if (act === 'fit') fit(it.id);
    else if (act === 'del') remove(it.id);
    else if (act === 'pick') { if (picking?.id === it.id) stopPick(); else if (guard()) startPick(it.id); draw(); }
    else if (act === 'orig') change(it.id, initialPlace(it.base));
    else if (act === 'rot-90' || act === 'rot+90') change(it.id, { rot: ((((it.rot + (act === 'rot-90' ? 90 : -90)) % 360) + 360) % 360) });
    else if (act === 'all-on') change(it.id, { off: [] });
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-imp-pickz]')) { pickZ = t.checked; return; }
    if (t.matches('[data-imp-check]')) { if (guard()) { hits = null; o.setCheck(t.checked); } return; }
    const it = cur();
    if (!it) return;
    if (t.matches('[data-imp-name]')) {
      const v = t.value.trim();
      t.blur();
      change(it.id, { name: v || baseName(it.file) });
      return;
    }
    if (t.dataset.impNum) {
      const v = Number(t.value.replace(',', '.'));
      t.blur();
      if (!Number.isFinite(v)) { draw(); return; }
      change(it.id, { [t.dataset.impNum]: t.dataset.impNum === 'rot' ? ((v % 360) + 360) % 360 : v });
      return;
    }
    if (t.dataset.impShow) { change(it.id, { [t.dataset.impShow]: !t.checked }); return; }
    if (t.matches('[data-imp-glass]')) { change(it.id, { glass: t.checked }); return; }
    if (t.dataset.impPart !== undefined) { change(it.id, { off: toggleParts(it.off, [Number(t.dataset.impPart)], !t.checked) }); return; }
    if (t.dataset.impType !== undefined) {
      const g = partGroups(layer?.parts(it.id) ?? []).find((x) => x.key === t.dataset.impType);
      if (g) change(it.id, { off: toggleParts(it.off, g.idx, !t.checked) });
    }
  });
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && (t.dataset.impNum || t.matches('[data-imp-name]'))) { e.preventDefault(); t.blur(); }
  });
  pop.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches('[data-imp-filter]')) return;
    partFilter = t.value;
    // Liste neu, Suchfeld behält den Fokus
    const box = pop.querySelector('.imp-groups');
    const it = cur();
    if (!box || !it) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = partsBox(it, o.readOnly() ? ' disabled' : '');
    const next = tmp.querySelector('.imp-groups');
    if (next) box.replaceWith(next);
  });

  function pushScene() {
    layer?.sync(o.list(), loadImportGlb);
  }

  const api: ImportPanel = {
    sync() {
      pushScene();
      scheduleCheck();
      if (!pop.hidden) draw();
    },
    attach(s) {
      scene = s;
      void import('@/render3d/import-layer').then(({ createImportLayer }) => {
        if (scene !== s) return;
        layer?.dispose();
        layer = createImportLayer();
        layer.onLoaded((id, err) => {
          if (err) toast(`3D-Import „${importName(o.list(), id)}“ konnte nicht geladen werden: ${errorText(err)}`, 'err');
          else if (wantFit.delete(id)) fit(id);
          scheduleCheck();
          if (!pop.hidden) draw();
        });
        s.setImports(layer.group);
        marks = null;
        pushScene();
        scheduleCheck();
      });
    },
    listHtml() {
      const list = o.list();
      if (!list.length) return '';
      const ro = o.readOnly() ? ' disabled' : '';
      const rows = list.map((it) => {
        const name = importName(list, it.id);
        return `<div class="pos-row${it.hide3d ? ' off' : ''}" data-imp-row="${esc(it.id)}">
          <input type="checkbox" class="pos-check" data-imp-list="show" data-imp-id="${esc(it.id)}"${it.hide3d ? '' : ' checked'}${ro} title="${esc(name)} im 3D zeigen / ausblenden" aria-label="${esc(name)} im 3D zeigen" />
          <span class="pos-grip" aria-hidden="true"></span>
          <span class="pos-nr"></span>
          <span class="hall-kurz imp-kind" aria-hidden="true">${KIND[it.kind]}</span>
          <input class="pos-hall-name" data-imp-name-list="${esc(it.id)}" value="${esc(name)}" maxlength="80" autocomplete="off" spellcheck="false"${ro} title="Name des Imports – hineinklicken und ändern, Enter übernimmt · ${esc(it.file)} · ${esc(summary(it))}" aria-label="Name des Imports" />
          <button type="button" class="icon-btn pos-glass${it.glass ? ' on' : ''}" data-imp-list="glass" data-imp-id="${esc(it.id)}" aria-pressed="${!!it.glass}"${ro} title="${it.glass ? 'Gläsern – antippen: wieder normal' : 'Im 3D gläsern (durchsichtig) zeigen'}" aria-label="${esc(name)} gläsern">${it.glass ? '◆' : '◇'}</button>
          <button type="button" class="icon-btn" data-imp-list="open" data-imp-id="${esc(it.id)}" title="${esc(name)} einstellen (Lage, Teile …)" aria-label="${esc(name)} einstellen">⚙</button>
          <button type="button" class="icon-btn" data-imp-list="del" data-imp-id="${esc(it.id)}"${ro} title="${esc(name)} entfernen" aria-label="${esc(name)} entfernen">✕</button>
        </div>`;
      }).join('');
      const bad = o.checkOn() && !!hits?.length;
      return `<div class="area-head hall-head" data-area-head="imp" style="--c:#0d9488"><span class="area-name">3D-Importe</span><span class="spacer"></span><button type="button" class="imp-coll" data-imp-coll data-imp-list="coll" data-imp-id="${esc(list[0].id)}" title="Kollisionen mit der Anlage – antippen: Liste zeigen"${bad ? '' : ' hidden'}>${bad ? esc(collStatus()) : ''}</button></div>${rows}`;
    },
    onListAction(el) {
      const b = el.closest<HTMLElement>('[data-imp-list]');
      if (!b) return false;
      const it = byId(b.dataset.impId ?? '');
      if (!it) return true;
      const k = b.dataset.impList;
      if (k === 'open') { selId = it.id; partFilter = ''; show(true); }
      else if (k === 'coll') { show(true); pop.querySelector('[data-imp-cstate]')?.scrollIntoView({ block: 'start' }); }
      else if (k === 'glass') change(it.id, { glass: !it.glass });
      else if (k === 'show') change(it.id, { hide3d: !(b as HTMLInputElement).checked });
      else if (k === 'del') remove(it.id);
      return true;
    },
    onListChange(el) {
      const inp = el.closest<HTMLInputElement>('[data-imp-name-list]');
      if (!inp) return false;
      const it = byId(inp.dataset.impNameList ?? '');
      if (it) change(it.id, { name: inp.value.trim() || baseName(it.file) });
      return true;
    },
    partLabels() {
      const names = new Map<string, string>(), kinds = new Map<string, string>();
      for (const it of o.list()) {
        (layer?.parts(it.id) ?? []).forEach((p, i) => {
          const u = `imp:${it.id}:${i}`;
          names.set(u, p.name);
          kinds.set(u, partTypeName(p.type));
        });
      }
      return { names, kinds };
    },
    dispose() {
      clearTimeout(checkTimer);
      checkRun++;
      stopPick();
      layer?.dispose();
      scene?.setImports(null);
      pop.remove();
    },
  };
  return api;
}
