import { errorText } from '@/core/errors';
import { deleteBackdropLines, loadBackdropLines, saveBackdropLines } from '@/data/backdrop-storage';
import {
  backdropMatrix, BACKDROP_COLORS, calibrate, mmPerUnit, MAX_BACKDROPS, nearestEnd, offsetToBasis, UNIT_LABEL, UNIT_MM,
  type Backdrop, type BackdropGroup, type BackdropUnit,
} from '@/domain/backdrop';
import type { BackdropLayer } from '@/render3d/backdrop-layer';
import type { PlantScene } from '@/render3d/plant-scene';
import { esc, toast } from '@/ui/dom';

/**
 * 0.219 Hintergründe (DWG/DXF) einer Anlage: Fenster „🗺 Hintergründe“ oben rechts.
 * Je Hintergrund: ein/aus, Farbe, Name, Lage (X/Y/Z, Drehung, Einheit), Punkt auf „Basis“ setzen, Löschen.
 */
export interface BackdropPanel {
  /** Anlage geändert (oder geladen) */
  sync(list: Backdrop[] | undefined): void;
  /** 3D ist da (oder neu) */
  attach(scene: PlantScene): void;
  dispose(): void;
}

export function createBackdropPanel(o: {
  /** Knopf in der Kopfleiste und Platz für das Fenster */
  button: HTMLButtonElement;
  host: HTMLElement;
  /** 3D-Bereich (für „Punkt wählen“) */
  view: HTMLElement;
  projectId: string;
  readOnly(): boolean;
  /** Liste speichern */
  save(list: Backdrop[]): void;
}): BackdropPanel {
  let list: Backdrop[] = [];
  let scene: PlantScene | null = null;
  let layer: BackdropLayer | null = null;
  let picking: { id: string; mode: 'pick' | 'measure'; off: () => void } | null = null;
  /** zwei gemessene Punkte (Zeichnung), wartet auf die wahre Länge */
  let measured: { id: string; a: { x: number; y: number }; b: { x: number; y: number } } | null = null;
  const open = new Set<string>();
  /** 0.225 Hintergründe mit aufgeklappter Liste „Blöcke und Texte“ */
  const openGroups = new Set<string>();
  /** Suchtext in der Liste (je Hintergrund) */
  const groupFilter = new Map<string, string>();
  let lastRo = false;

  const pop = document.createElement('div');
  pop.className = 'bd-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Hintergründe');
  o.host.append(pop);
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.dwg,.dxf';
  file.multiple = true;
  file.hidden = true;
  pop.append(file);

  const fmtKb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024)).toLocaleString('de-DE')} KB` : `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`);
  const fmtScale = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: v < 10 ? 4 : 2 });
  const sizeText = (b: Backdrop) => {
    const s = mmPerUnit(b) / 1000;
    const w = (b.max[0] - b.min[0]) * s, h = (b.max[1] - b.min[1]) * s;
    const m = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: v < 10 ? 2 : 1 });
    return `${m(w)} × ${m(h)} m`;
  };

  const groupIcon = (g: BackdropGroup) => (g.key === 't' ? '🔤' : g.key === 'd' ? '📏' : g.key === 'l' ? '╱' : '▣');
  const groupCount = (g: BackdropGroup) => (g.key === 'l' ? '' : g.key === 't' ? `${g.n}×` : g.key === 'd' ? `${g.n}×` : `${g.n}×`);
  /** 0.225 Liste der Teile: Blöcke (je Name), Texte, Bemaßungen, übrige Linien – je ein/aus und eigene Farbe */
  function groupList(b: Backdrop, dis: string): string {
    if (!b.groups?.length) {
      return `<p class="muted small bd-info">Blöcke und Texte einzeln ein-/ausblenden geht bei Dateien ab Version 0.225: Datei dafür bitte neu einfügen.</p>`;
    }
    const isOpen = openGroups.has(b.id);
    const hidden = b.groups.filter((g) => g.hidden).length;
    const q = (groupFilter.get(b.id) ?? '').toLowerCase();
    const rows = b.groups.map((g) => {
      const c = g.color ?? b.color;
      const match = !q || g.name.toLowerCase().includes(q);
      return `<div class="bd-grow${g.hidden ? ' off' : ''}" data-bd-g="${esc(g.key)}" ${match ? '' : 'hidden'}>
        <input type="checkbox" class="bd-check" data-bd-gvis ${g.hidden ? '' : 'checked'} ${dis} title="${g.hidden ? 'Ausgeblendet – anhaken: zeigen' : 'Sichtbar – Haken weg: ausblenden'}" aria-label="${esc(g.name)} zeigen" />
        <label class="bd-color sm" title="${g.color ? 'Eigene Farbe' : 'Farbe wie der Hintergrund – anklicken für eigene Farbe'}" style="--c:${esc(c)}"><input type="color" data-bd-gcolor value="${esc(c)}" ${dis} aria-label="Farbe ${esc(g.name)}" /></label>
        <span class="bd-gname" title="${esc(g.name)}">${groupIcon(g)} ${esc(g.name)}</span>
        <span class="muted small">${groupCount(g)}</span>
        ${g.color && !dis ? `<button type="button" class="icon-btn sm" data-bd-act="greset" title="Wieder Farbe des Hintergrunds" aria-label="Farbe zurücksetzen">↺</button>` : ''}
      </div>`;
    }).join('');
    return `<div class="bd-groups">
      <button type="button" class="bd-gtoggle" data-bd-act="groups" aria-expanded="${isOpen}">${isOpen ? '▴' : '▾'} Blöcke und Texte (${b.groups.length})${hidden ? ` · <span class="muted">${hidden} ausgeblendet</span>` : ''}</button>
      <div class="bd-glist" ${isOpen ? '' : 'hidden'}>
        ${b.groups.length > 8 ? `<input type="search" class="bd-gfilter" data-bd-gfilter placeholder="Block suchen …" value="${esc(groupFilter.get(b.id) ?? '')}" aria-label="Block suchen" />` : ''}
        ${dis ? '' : `<div class="bd-gall"><button type="button" class="btn small" data-bd-act="gall-on">Alle zeigen</button><button type="button" class="btn small" data-bd-act="gall-off">Alle ausblenden</button></div>`}
        ${rows}
      </div>
    </div>`;
  }

  function draw() {
    const ro = o.readOnly();
    const dis = ro ? 'disabled' : '';
    const rows = list.map((b) => {
      const isOpen = open.has(b.id);
      return `<div class="bd-item${b.visible ? '' : ' off'}" data-bd="${esc(b.id)}">
        <div class="bd-row">
          <input type="checkbox" class="bd-check" data-bd-vis ${b.visible ? 'checked' : ''} ${dis} title="${b.visible ? 'Sichtbar – Haken weg: ausblenden' : 'Ausgeblendet – anhaken: zeigen'}" aria-label="Zeigen" />
          <label class="bd-color" title="Farbe der Linien" style="--c:${esc(b.color)}"><input type="color" data-bd-color value="${esc(b.color)}" ${dis} aria-label="Farbe" /></label>
          <input class="bd-name" data-bd-name value="${esc(b.name)}" ${ro ? 'readonly' : ''} aria-label="Name" title="Name (umbenennbar)" />
          <button type="button" class="icon-btn" data-bd-act="fit" title="Diesen Hintergrund ganz zeigen (mit der Anlage)" aria-label="Zeigen">⤢</button>
          <button type="button" class="icon-btn" data-bd-act="toggle" aria-expanded="${isOpen}" title="Lage und Ausrichten" aria-label="Lage und Ausrichten">${isOpen ? '▴' : '▾'}</button>
          ${ro ? '' : `<button type="button" class="icon-btn" data-bd-act="del" title="Hintergrund entfernen" aria-label="Entfernen">🗑</button>`}
        </div>
        <div class="bd-colors" ${isOpen && !ro ? '' : 'hidden'}>${BACKDROP_COLORS.map((c) => `<button type="button" class="bd-swatch${c === b.color ? ' on' : ''}" data-bd-swatch="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}</div>
        <div class="bd-detail" ${isOpen ? '' : 'hidden'}>
          <div class="bd-grid">
            <label><span class="ax x">X</span><input type="number" step="any" data-bd-num="x" value="${b.x}" ${dis} /><span class="muted">mm</span></label>
            <label><span class="ax y">Y</span><input type="number" step="any" data-bd-num="y" value="${b.y}" ${dis} /><span class="muted">mm</span></label>
            <label><span class="ax z">Z</span><input type="number" step="any" data-bd-num="z" value="${b.z}" ${dis} /><span class="muted">mm</span></label>
            <label><span class="ax">⟳</span><input type="number" step="any" data-bd-num="rot" value="${b.rot}" ${dis} /><span class="muted">°</span></label>
            <label><span class="muted">Einheit</span>
              <select data-bd-unit ${dis} title="1 Einheit der Zeichnung = …">${(Object.keys(UNIT_MM) as BackdropUnit[]).map((u) => `<option value="${u}" ${u === b.unit ? 'selected' : ''}>${UNIT_LABEL[u]}</option>`).join('')}</select></label>
            <label title="Maßstab der Zeichnung, z. B. 100 bei 1:100 – die Linien werden dann 100-fach groß gezeigt (1:1 wie dein 3D)"><span class="muted">Maßstab 1&nbsp;:</span>
              <input type="number" step="any" min="0" data-bd-num="scale" value="${b.scale ?? 1}" ${dis} /></label>
          </div>
          <label class="bd-todrw" title="Linien in der Zeichnung (📐, Ansicht von oben) in dieser Farbe mitzeichnen"><input type="checkbox" class="bd-check" data-bd-drw ${b.toDrawing ? 'checked' : ''} ${dis} />📐 In die Zeichnung übernehmen (Ansicht von oben)</label>
          ${groupList(b, dis)}
          ${measured?.id === b.id ? `<div class="bd-measure">
            <span>Gemessen: <b>${fmtScale(Math.hypot(measured.b.x - measured.a.x, measured.b.y - measured.a.y) * mmPerUnit(b))} mm</b> · in echt:</span>
            <input type="number" step="any" min="0" data-bd-real placeholder="Länge" aria-label="Wahre Länge in mm" /><span class="muted">mm</span>
            <button type="button" class="btn small primary" data-bd-act="apply-measure">Übernehmen</button>
            <button type="button" class="icon-btn" data-bd-act="cancel-measure" aria-label="Abbrechen" title="Abbrechen">✕</button>
          </div>` : ''}
          ${ro ? '' : `<div class="bd-btns">
            <button type="button" class="btn small${picking?.id === b.id && picking.mode === 'measure' ? ' primary' : ''}" data-bd-act="measure" title="Maßstab ermitteln: zwei Punkte einer bekannten Strecke anklicken (rastet an Linienenden ein), dann die wahre Länge eintippen">📏 Strecke messen → Maßstab</button>
            <button type="button" class="btn small${picking?.id === b.id && picking.mode === 'pick' ? ' primary' : ''}" data-bd-act="pick" title="Danach im 3D/Grundriss auf einen Punkt der Zeichnung klicken (rastet an Linienenden ein) – dieser Punkt kommt auf den Nullpunkt „Basis“">📍 Punkt auf Basis</button>
            <button type="button" class="btn small" data-bd-act="origin" title="Nullpunkt der DWG auf den Nullpunkt „Basis“ der Anlage">DWG-Nullpunkt auf Basis</button>
            <button type="button" class="btn small" data-bd-act="center" title="Mitte der Zeichnung auf den Nullpunkt „Basis“">Mitte auf Basis</button>
            <button type="button" class="btn small" data-bd-act="rot-90" title="90° nach links drehen (um den Nullpunkt „Basis“)">⟲ 90°</button>
            <button type="button" class="btn small" data-bd-act="rot+90" title="90° nach rechts drehen (um den Nullpunkt „Basis“)">⟳ 90°</button>
          </div>`}
          <p class="muted small bd-info">${b.segs.toLocaleString('de-DE')} Linien · ${sizeText(b)} · ${fmtKb(b.bytes)}</p>
        </div>
      </div>`;
    }).join('');
    pop.querySelector('.bd-body')?.remove();
    pop.insertAdjacentHTML('beforeend', `<div class="bd-body">
      <div class="bd-head">${list.length ? (() => {
        // 0.224 alle Hintergründe auf einmal ein-/ausblenden
        const on = list.filter((b) => b.visible).length, all = on === list.length;
        return `<input type="checkbox" class="bd-check" data-bd-all ${on ? 'checked' : ''} ${dis}
          title="${all ? 'Alle sichtbar – Haken weg: alle ausblenden' : on ? 'Einige ausgeblendet – anklicken: alle zeigen' : 'Alle ausgeblendet – anhaken: alle zeigen'}" aria-label="Alle Hintergründe zeigen" />`;
      })() : ''}<strong>Hintergründe</strong><span class="spacer"></span>
        ${ro ? '' : `<button type="button" class="btn small primary" data-bd-act="add" ${list.length >= MAX_BACKDROPS ? 'disabled' : ''}>＋ DWG/DXF einfügen</button>`}
        <button type="button" class="icon-btn" data-bd-act="close" aria-label="Schließen" title="Schließen">✕</button></div>
      <div class="bd-progress muted small" data-bd-progress hidden></div>
      ${rows || `<p class="muted small bd-empty">Noch kein Hintergrund. Mit <b>＋ DWG/DXF einfügen</b> z. B. Hallen-Grundriss oder Lageplan als Referenz unter die Anlage legen. Mehrere Dateien gleichzeitig möglich.</p>`}
      <p class="note">Ist die DWG in einem Maßstab gezeichnet (z. B. 1:100), unter ▾ den Maßstab eintragen oder mit 📏 eine bekannte Strecke messen. Linien und Texte, ohne Layer; Blöcke und Texte lassen sich unter ▾ einzeln ausblenden oder einfärben. Hintergründe sind nicht anklickbar und erscheinen nicht im Angebot; in der Zeichnung nur mit Haken 📐. Ausgeblendete Layer der DWG bleiben weg.</p>
    </div>`);
    const allBox = pop.querySelector<HTMLInputElement>('[data-bd-all]');
    if (allBox) allBox.indeterminate = list.some((b) => b.visible) && list.some((b) => !b.visible);
    o.button.classList.toggle('on', list.some((b) => b.visible));
    o.button.setAttribute('aria-expanded', String(!pop.hidden));
  }

  function setList(next: Backdrop[]) {
    list = next;
    o.save(next);
    layer?.sync(list, loadBackdropLines);
    draw();
  }
  const patch = (id: string, p: Partial<Backdrop>) => setList(list.map((b) => (b.id === id ? { ...b, ...p } : b)));
  const byId = (id: string) => list.find((b) => b.id === id);
  /** 0.225 einen Teil (Block, Texte …) ändern; color null = wieder Farbe des Hintergrunds */
  const patchGroup = (id: string, key: string, p: { hidden?: boolean; color?: string | null }) => {
    const b = byId(id);
    if (!b?.groups) return;
    patch(id, { groups: b.groups.map((g) => {
      if (g.key !== key) return g;
      const n: BackdropGroup = { ...g };
      if (p.hidden !== undefined) { if (p.hidden) n.hidden = true; else delete n.hidden; }
      if (p.color !== undefined) { if (p.color) n.color = p.color; else delete n.color; }
      return n;
    }) });
  };

  function show(on: boolean) {
    pop.hidden = !on;
    if (!on) stopPick();
    draw();
  }
  o.button.addEventListener('click', () => show(pop.hidden));

  // ---------- Einfügen ----------
  async function addFiles(files: File[]) {
    const prog = pop.querySelector<HTMLElement>('[data-bd-progress]');
    const say = (t: string) => { const p = pop.querySelector<HTMLElement>('[data-bd-progress]') ?? prog; if (p) { p.hidden = false; p.textContent = t; } };
    const { importBackdropFile } = await import('@/render3d/backdrop-import');
    for (const f of files) {
      if (list.length >= MAX_BACKDROPS) { toast(`Höchstens ${MAX_BACKDROPS} Hintergründe je Anlage.`, 'err'); break; }
      try {
        const res = await importBackdropFile(f, (t) => say(`${f.name}: ${t}`));
        const segs = res.data.length / 4;
        if (!segs) throw new Error('In der Zeichnung wurden keine Linien gefunden (nur Modellbereich, keine Texte/Bilder/3D-Körper).');
        say(`${f.name}: wird gespeichert …`);
        const { fileId, bytes } = await saveBackdropLines(o.projectId, res.data);
        const used = new Set(list.map((b) => b.color));
        const b: Backdrop = {
          id: `bd${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
          name: f.name, fileId, color: BACKDROP_COLORS.find((c) => !used.has(c)) ?? BACKDROP_COLORS[list.length % BACKDROP_COLORS.length],
          visible: true, toDrawing: true, unit: res.unit, x: 0, y: 0, z: 0, rot: 0, base: res.base, min: res.min, max: res.max, segs, bytes, createdAt: Date.now(),
          groups: res.groups,
        };
        open.add(b.id);
        setList([...list, b]);
        const skipped = Object.entries(res.skipped).map(([t, n]) => `${n}× ${t}`).join(', ');
        toast(`„${f.name}“ eingefügt: ${segs.toLocaleString('de-DE')} Linien.${skipped ? ` Nicht übernommen: ${skipped}.` : ''}`);
        // Hintergrund mit ins Bild nehmen, sobald geladen
        setTimeout(() => fitTo(b.id), 50);
      } catch (e) {
        toast(`${f.name}: ${errorText(e)}`, 'err');
      }
    }
    const p = pop.querySelector<HTMLElement>('[data-bd-progress]');
    if (p) p.hidden = true;
  }
  file.addEventListener('change', () => {
    const fs = [...(file.files ?? [])];
    file.value = '';
    if (fs.length) void addFiles(fs);
  });
  // Dateien direkt aufs Fenster ziehen
  pop.addEventListener('dragover', (e) => { if (!o.readOnly()) { e.preventDefault(); pop.classList.add('drop'); } });
  pop.addEventListener('dragleave', () => pop.classList.remove('drop'));
  pop.addEventListener('drop', (e) => {
    pop.classList.remove('drop');
    if (o.readOnly()) return;
    e.preventDefault();
    const fs = [...(e.dataTransfer?.files ?? [])].filter((f) => /\.(dwg|dxf)$/i.test(f.name));
    if (fs.length) void addFiles(fs); else toast('Bitte DWG- oder DXF-Dateien hierher ziehen.', 'err');
  });

  function fitTo(id: string) {
    if (!scene || !layer) return;
    const box = layer.box(id);
    if (box.isEmpty()) { setTimeout(() => { if (byId(id) && !layer!.box(id).isEmpty()) scene?.fitAll(layer!.box(id)); }, 600); return; }
    scene.fitAll(box);
  }

  // ---------- Punkt auf Basis ----------
  function stopPick() {
    picking?.off();
    picking = null;
    o.view.classList.remove('bd-picking');
  }
  /**
   * Punkte in der Zeichnung anklicken (rasten an Linienenden ein). `mode` pick = ein Punkt auf Basis,
   * measure = zwei Punkte einer bekannten Strecke (danach Länge eintippen).
   */
  function startPick(id: string, mode: 'pick' | 'measure') {
    stopPick();
    measured = null;
    const b = byId(id);
    if (!scene || !layer || !b) return;
    if (!b.visible) patch(id, { visible: true });
    /** Sichtstrahl trifft die Ebene des Hintergrunds (z + 2 mm) */
    const hitAt = (x: number, y: number, bb: Backdrop) => {
      const r = scene!.rayAt(x, y), z = (bb.z ?? 0) + 2;
      if (Math.abs(r.direction.z) < 1e-9) return null;
      const t = (z - r.origin.z) / r.direction.z;
      return t < 0 ? null : { x: r.origin.x + r.direction.x * t, y: r.origin.y + r.direction.y * t };
    };
    let first: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const bb = byId(id), data = layer?.data(id);
      if (!bb || !data) { stopPick(); return; }
      const w = hitAt(e.clientX, e.clientY, bb), w2 = hitAt(e.clientX + 24, e.clientY, bb);
      if (!w) { toast('Bitte auf die Zeichnung klicken (nicht in den Himmel).', 'err'); return; }
      // Welt → Zeichnung (umgekehrte Abbildung, doppelte Genauigkeit)
      const m = backdropMatrix(bb);
      const det = m[0] * m[3] - m[1] * m[2];
      const dx = w.x - m[4], dy = w.y - m[5];
      const px = (m[3] * dx - m[2] * dy) / det, py = (-m[1] * dx + m[0] * dy) / det;
      const tol = w2 ? Math.hypot(w2.x - w.x, w2.y - w.y) / mmPerUnit(bb) : Infinity;
      const end = nearestEnd(data, px, py);
      const snap = !!end && end.d <= tol;
      const at = snap && end ? { x: end.x, y: end.y } : { x: px, y: py };
      if (mode === 'pick') {
        patch(id, offsetToBasis(bb, at.x, at.y));
        stopPick();
        toast(snap ? 'Linienende liegt jetzt auf dem Nullpunkt „Basis“.' : 'Punkt liegt jetzt auf dem Nullpunkt „Basis“ (kein Linienende in der Nähe).');
        return;
      }
      if (!first) {
        first = at;
        toast(`1. Punkt gesetzt${snap ? ' (Linienende)' : ''}. Jetzt den 2. Punkt der Strecke anklicken.`);
        return;
      }
      measured = { id, a: first, b: at };
      stopPick();
      open.add(id);
      draw();
      pop.querySelector<HTMLInputElement>('[data-bd-real]')?.focus();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { stopPick(); draw(); } };
    o.view.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    o.view.classList.add('bd-picking');
    picking = { id, mode, off: () => { o.view.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey); } };
    toast(mode === 'pick'
      ? 'Jetzt im 3D/Grundriss auf einen Punkt der Zeichnung klicken (Esc = abbrechen). Tipp: im Grundriss geht es am genauesten.'
      : 'Strecke messen: im Grundriss den 1. Punkt einer bekannten Strecke anklicken (z. B. Hallenecke). Esc = abbrechen.');
  }

  /** gemessene Strecke: wahre Länge übernehmen → Maßstab */
  function applyMeasure(realMm: number) {
    if (!measured) return;
    const b = byId(measured.id);
    if (!b) { measured = null; draw(); return; }
    const c = calibrate(b, measured.a, measured.b, realMm);
    if (!c) { toast('Bitte eine Länge größer 0 eingeben (und zwei verschiedene Punkte messen).', 'err'); return; }
    measured = null;
    patch(b.id, c);
    toast(`Maßstab jetzt 1 : ${fmtScale(c.scale)}.`);
  }

  // ---------- Bedienung ----------
  pop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const sw = t.closest<HTMLElement>('[data-bd-swatch]');
    const id = t.closest<HTMLElement>('[data-bd]')?.dataset.bd;
    if (sw && id) { patch(id, { color: sw.dataset.bdSwatch! }); return; }
    const act = t.closest<HTMLElement>('[data-bd-act]')?.dataset.bdAct;
    if (!act) return;
    if (act === 'close') { show(false); return; }
    if (act === 'add') { file.click(); return; }
    if (!id) return;
    const b = byId(id);
    if (!b) return;
    if (act === 'toggle') { if (open.has(id)) open.delete(id); else open.add(id); draw(); return; }
    if (act === 'fit') { fitTo(id); return; }
    if (act === 'groups') { if (openGroups.has(id)) openGroups.delete(id); else openGroups.add(id); draw(); return; }
    if (o.readOnly()) return;
    const gkey = t.closest<HTMLElement>('[data-bd-g]')?.dataset.bdG;
    if (act === 'greset' && gkey) { patchGroup(id, gkey, { color: null }); return; }
    if ((act === 'gall-on' || act === 'gall-off') && b.groups) {
      // nur die gerade gefilterten (Suche) – sonst alle
      const q = (groupFilter.get(id) ?? '').toLowerCase();
      const off = act === 'gall-off';
      patch(id, { groups: b.groups.map((g) => {
        if (q && !g.name.toLowerCase().includes(q)) return g;
        const n: BackdropGroup = { ...g };
        if (off) n.hidden = true; else delete n.hidden;
        return n;
      }) });
      return;
    }
    if (act === 'del') {
      if (!confirm(`Hintergrund „${b.name}“ entfernen?`)) return;
      if (picking?.id === id) stopPick();
      setList(list.filter((x) => x.id !== id));
      void deleteBackdropLines(b.fileId).catch(() => {});
      return;
    }
    if (act === 'pick' || act === 'measure') {
      if (picking?.id === id && picking.mode === act) { stopPick(); draw(); } else { startPick(id, act); draw(); }
      return;
    }
    if (act === 'apply-measure') { applyMeasure(Number(pop.querySelector<HTMLInputElement>('[data-bd-real]')?.value.replace(',', '.'))); return; }
    if (act === 'cancel-measure') { measured = null; draw(); return; }
    if (act === 'origin') { patch(id, offsetToBasis(b, -b.base[0], -b.base[1])); return; }
    if (act === 'center') { patch(id, offsetToBasis(b, (b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2)); return; }
    if (act === 'rot-90' || act === 'rot+90') {
      // um den Nullpunkt „Basis“ drehen: Lage mitdrehen
      const a = act === 'rot-90' ? 90 : -90, r = (a * Math.PI) / 180;
      const x = b.x * Math.cos(r) - b.y * Math.sin(r), y = b.x * Math.sin(r) + b.y * Math.cos(r);
      patch(id, { rot: (((b.rot + a) % 360) + 360) % 360, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
    }
  });
  pop.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-bd-all]')) {
      if (o.readOnly()) return;
      // alle sichtbar → alle aus, sonst (keiner oder nur einige) → alle zeigen
      const on = !list.every((b) => b.visible);
      setList(list.map((b) => ({ ...b, visible: on })));
      return;
    }
    const id = t.closest<HTMLElement>('[data-bd]')?.dataset.bd;
    const b = id ? byId(id) : undefined;
    if (!b || !id || o.readOnly()) return;
    const gkey = t.closest<HTMLElement>('[data-bd-g]')?.dataset.bdG;
    if (gkey && t.matches('[data-bd-gvis]')) { patchGroup(id, gkey, { hidden: !t.checked }); return; }
    if (gkey && t.matches('[data-bd-gcolor]')) { patchGroup(id, gkey, { color: t.value }); return; }
    if (t.matches('[data-bd-vis]')) patch(id, { visible: t.checked });
    else if (t.matches('[data-bd-drw]')) patch(id, { toDrawing: t.checked });
    else if (t.matches('[data-bd-color]')) patch(id, { color: t.value });
    else if (t.matches('[data-bd-name]')) patch(id, { name: t.value.trim() || b.name });
    else if (t.matches('[data-bd-unit]')) {
      // Einheit ändern: der Punkt auf „Basis“ bleibt, wo er ist (DWG-Nullpunkt-Bezug bleibt)
      patch(id, { unit: t.value as BackdropUnit });
    } else if (t.matches('[data-bd-num]')) {
      const k = t.dataset.bdNum as 'x' | 'y' | 'z' | 'rot' | 'scale';
      const v = Number(t.value.replace(',', '.'));
      if (k === 'scale' && !(v > 0)) { draw(); return; }
      if (Number.isFinite(v)) patch(id, { [k]: v });
    }
  });
  pop.addEventListener('keydown', (e) => {
    const t = e.target as HTMLInputElement;
    if (e.key === 'Enter' && t.matches('[data-bd-real]')) { e.preventDefault(); applyMeasure(Number(t.value.replace(',', '.'))); }
  });
  // Farbe beim Ziehen im Farbwähler gleich zeigen (gespeichert wird bei „change“)
  pop.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-bd-gfilter]')) {
      // 0.225 Blöcke suchen: nur Zeilen ein-/ausblenden (Eingabefeld behält den Fokus)
      const item = t.closest<HTMLElement>('[data-bd]');
      const id = item?.dataset.bd;
      if (!id || !item) return;
      groupFilter.set(id, t.value);
      const q = t.value.toLowerCase();
      item.querySelectorAll<HTMLElement>('[data-bd-g]').forEach((r) => { r.hidden = !!q && !(r.querySelector('.bd-gname')?.textContent ?? '').toLowerCase().includes(q); });
      return;
    }
    if (t.matches('[data-bd-gcolor]')) {
      const id = t.closest<HTMLElement>('[data-bd]')?.dataset.bd, key = t.closest<HTMLElement>('[data-bd-g]')?.dataset.bdG;
      const b = id ? byId(id) : undefined;
      if (b?.groups && key) layer?.sync(list.map((x) => (x.id === b.id ? { ...x, groups: b.groups!.map((g) => (g.key === key ? { ...g, color: t.value } : g)) } : x)), loadBackdropLines);
      return;
    }
    if (!t.matches('[data-bd-color]')) return;
    const id = t.closest<HTMLElement>('[data-bd]')?.dataset.bd;
    const b = id ? byId(id) : undefined;
    if (b) layer?.sync(list.map((x) => (x.id === b.id ? { ...x, color: t.value } : x)), loadBackdropLines);
  });

  draw();
  return {
    sync(next) {
      const ro = o.readOnly();
      if (ro === lastRo && ((next ?? []) === list || (!next && !list.length))) return;
      lastRo = ro;
      list = next ?? [];
      layer?.sync(list, loadBackdropLines);
      // nicht neu zeichnen, während man gerade etwas eintippt
      const a = pop.ownerDocument.activeElement;
      if (!(a && pop.contains(a) && a.matches('input:not([type=checkbox]), select'))) draw();
    },
    attach(s) {
      scene = s;
      // three.js erst mit dem 3D laden (nicht schon auf der Anmeldeseite)
      void import('@/render3d/backdrop-layer').then(({ createBackdropLayer }) => {
        if (scene !== s) return;
        layer?.dispose();
        layer = createBackdropLayer();
        s.setBackdrop(layer.group);
        layer.sync(list, loadBackdropLines);
      });
    },
    dispose() {
      stopPick();
      layer?.dispose();
      scene?.setBackdrop(null);
      pop.remove();
    },
  };
}
