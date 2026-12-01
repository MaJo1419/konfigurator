import { errorText } from '@/core/errors';
import { expandZips, isZip } from '@/core/unzip';
import type { Catalog } from '@/data/catalog-repo';
import { savePart } from '@/data/catalog-repo';
import { deletePart, fileUrl, MAX_FILE_BYTES, savePartBuild, uploadPartModel } from '@/data/model-storage';
import { partDims, partPreview, partsUsingPart, type Part } from '@/domain/catalog';
import { paBounds, type PaDef } from '@/domain/generators/pa';
import { bindPaEditor, paEditorHtml } from './pa-editor';
import { fail, openDialog } from '@/ui/dialog';
import { esc, onAction, toast } from '@/ui/dom';

/**
 * 0.113 Admin-Reiter „Bausteine“: Bibliothek von 3D-Teilen (z. B. Motoren), die in eigenen PA
 * als Element eingesetzt werden. Hochladen wie beim Asset (GLB oder STEP).
 * 0.114: oder selbst bauen aus Elementen (Quader, Zylinder, Ausschnitt, Kette, andere Bausteine) mit festen Maßen.
 */
export function renderPartsTab(panel: HTMLElement, c: Catalog): void {
  const groups = [...new Set(c.parts.map((p) => p.group?.trim()).filter((g): g is string => !!g))];
  const usedIn = (id: string) => [...c.assets.filter((a) => a.gen?.pa?.elements.some((e) => e.shape === 'baustein' && e.part?.id === id)), ...partsUsingPart(c.parts, id)];
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Bausteine sind 3D-Teile (z. B. ein Motor), die du in eigenen PA mit „＋ Baustein“ einsetzt – mit Position, Drehung, Wiederholen und Optionen wie die anderen Elemente. Du kannst ein 3D-Modell hochladen oder den Baustein selbst aus Quadern, Zylindern usw. bauen. Änderungen gelten in allen PA.</p>
      <button type="button" class="btn" data-action="build-part">＋ Selbst bauen</button>
      <button type="button" class="btn accent" data-action="new-part">＋ 3D-Modell hochladen</button>
    </div>
    ${c.parts.length ? groupHtml(c.parts, groups, usedIn) : '<p class="muted">Noch keine Bausteine. Leg mit „＋ 3D-Modell hochladen“ oder „＋ Selbst bauen“ den ersten an.</p>'}`;
  panel.querySelectorAll<HTMLImageElement>('img[data-preview]').forEach((img) => {
    void fileUrl(img.dataset.preview!).then((u) => { img.src = u; }).catch(() => { img.replaceWith(Object.assign(document.createElement('span'), { className: 'part-noimg', textContent: '◻' })); });
  });
  onAction(panel, {
    'new-part': () => partDialog(c, null),
    'build-part': () => buildDialog(c, null),
    'edit-part': (el) => { const p = c.parts.find((x) => x.id === el.dataset.id); if (p) (p.build ? buildDialog(c, p) : partDialog(c, p)); },
  });
}

function groupHtml(parts: Part[], groups: string[], usedIn: (id: string) => { id: string }[]): string {
  const sections = [...groups.map((g) => ({ g, list: parts.filter((p) => p.group?.trim() === g) })), { g: '', list: parts.filter((p) => !p.group?.trim()) }]
    .filter((s) => s.list.length);
  return sections.map((s) => `${s.g || groups.length ? `<h3>${esc(s.g || 'Ohne Gruppe')}</h3>` : ''}
    <div class="part-grid">${s.list.map((p) => {
      const d = partDims(p);
      const img = partPreview(p);
      const n = usedIn(p.id).length;
      return `<button type="button" class="card part-card" data-action="edit-part" data-id="${esc(p.id)}">
        ${img ? `<img alt="" data-preview="${esc(img)}" />` : '<span class="part-noimg">kein Bild</span>'}
        <strong>${p.build ? '<span title="selbst gebaut">🧱</span> ' : ''}${esc(p.name)}</strong>
        <span class="muted small">${d ? `${d.laenge} × ${d.breite} × ${d.hoehe} mm` : 'noch kein 3D-Modell'}${n ? ` · ${n}× benutzt` : ''}</span>
      </button>`;
    }).join('')}</div>`).join('');
}

/** Baustein anlegen/bearbeiten: Name, Gruppe, Modell hochladen (mit Vorschau), löschen */
function partDialog(c: Catalog, part: Part | null): void {
  let current: Part = part ?? { id: `BS-${Date.now().toString(36)}`, name: '', createdAt: Date.now(), updatedAt: Date.now() };
  const users = usersOf(c, current.id);
  const groups = [...new Set(c.parts.map((p) => p.group?.trim()).filter((g): g is string => !!g))];
  const dlg = openDialog({
    title: part ? `Baustein: ${part.name}` : 'Neuer Baustein',
    wide: true,
    submitLabel: 'Speichern',
    body: `
      <div class="grid2">
        <label>Name<input name="name" value="${esc(current.name)}" placeholder="z. B. Motor 0,75 kW" required /></label>
        <label>Gruppe (frei)<input name="group" value="${esc(current.group ?? '')}" list="part-groups" placeholder="z. B. Antriebe" /></label>
      </div>
      <datalist id="part-groups">${groups.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>
      <div class="viewer compact" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>
      <div class="row wrap">
        <label class="btn accent file-btn">3D-Modell hochladen (GLB oder STEP)
          <input type="file" accept=".glb,.step,.stp,.zip" data-file hidden />
        </label>
      </div>
      <p class="small" data-status role="status"></p>
      <p class="muted small" data-info></p>
      ${users.length ? `<p class="muted small">Benutzt in: ${users.map((a) => esc(a)).join(', ')}</p>` : ''}
      <p class="muted small">Im PA-Editor sitzt der Baustein mit seinem Mittelpunkt auf der eingestellten Position. Die Größe kommt aus dem Modell.</p>`,
    danger: part ? {
      label: 'Löschen',
      onClick: async () => {
        if (users.length) fail(`Der Baustein wird noch in ${users.join(', ')} benutzt. Bitte dort zuerst entfernen.`);
        await deletePart(current);
        toast('Baustein gelöscht');
      },
    } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const name = String(d.get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen eingeben.');
      const group = String(d.get('group') ?? '').trim();
      current = { ...current, name, ...(group ? { group } : {}), updatedAt: Date.now() };
      if (!group) delete current.group;
      await savePart(current);
      toast('Baustein gespeichert');
    },
    onClose: () => dispose(),
  });
  const status = dlg.querySelector<HTMLElement>('[data-status]')!;
  const info = dlg.querySelector<HTMLElement>('[data-info]')!;
  const setStatus = (t: string, kind: '' | 'ok' | 'err' = '') => { status.textContent = t; status.className = `small ${kind}`; };
  const drawInfo = () => {
    const m = current.model;
    info.textContent = m ? `${m.fileName} · ${m.measured.laenge} × ${m.measured.breite} × ${m.measured.hoehe} mm · ${new Date(m.uploadedAt).toLocaleString('de-DE')}` : 'Noch kein Modell.';
  };
  drawInfo();
  let dispose = () => {};
  const viewerEl = dlg.querySelector<HTMLElement>('[data-viewer]')!;
  const viewerReady = import('@/render3d/viewer').then(async (m) => {
    viewerEl.innerHTML = '';
    const v = m.createViewer(viewerEl);
    dispose = () => v.dispose();
    if (current.model) {
      try { await v.loadGlb(await fileUrl(current.model.glbPath)); } catch (e) { setStatus(`Modell konnte nicht geladen werden: ${errorText(e)}`, 'err'); }
    }
    return { v, measure: m.measure };
  });
  const input = dlg.querySelector<HTMLInputElement>('[data-file]')!;
  input.addEventListener('change', async () => {
    const picked = input.files?.[0];
    input.value = '';
    if (!picked) return;
    let file: File | undefined = picked;
    if (isZip(picked)) {
      // ZIP: das GLB nehmen (sonst die STEP-Datei)
      try {
        setStatus('ZIP wird entpackt …');
        const inner = await expandZips([picked], /\.(glb|step|stp)$/i);
        file = inner.find((f) => /\.glb$/i.test(f.name)) ?? inner[0];
      } catch (e) { setStatus(`Fehler: ${errorText(e)}`, 'err'); return; }
      if (!file) { setStatus('Fehler: In der ZIP-Datei wurde weder ein GLB noch eine STEP-Datei gefunden.', 'err'); return; }
    }
    const name = dlg.querySelector<HTMLInputElement>('[name=name]')!;
    if (!name.value.trim()) name.value = file.name.replace(/\.(glb|step|stp)$/i, '');
    try {
      input.disabled = true;
      const { importModelFile } = await import('@/render3d/model-import');
      const imported = await importModelFile(file, MAX_FILE_BYTES, (t) => setStatus(t));
      const { v, measure } = await viewerReady;
      v.showObject(imported.object);
      const measured = measure(imported.object);
      await new Promise((r) => setTimeout(r, 100));
      const preview = await v.snapshot(320, 240, 'image/png');
      setStatus('Wird hochgeladen …');
      // Name/Gruppe gleich mitspeichern, damit der Baustein mit Modell vollständig ist
      const group = dlg.querySelector<HTMLInputElement>('[name=group]')!.value.trim();
      current = { ...current, name: name.value.trim() || current.name || 'Baustein', ...(group ? { group } : {}) };
      current = await uploadPartModel(current, { glb: imported.glb, preview, fileName: file.name, measured, triangles: imported.triangles, ratio: imported.ratio });
      setStatus('Modell gespeichert.', 'ok');
      drawInfo();
    } catch (e) {
      setStatus(`Fehler: ${errorText(e)}`, 'err');
    } finally {
      input.disabled = false;
    }
  });
}

/** Wo ein Baustein benutzt wird: PA (Asset-Nummer) und andere Bausteine (Name) */
function usersOf(c: Catalog, id: string): string[] {
  return [...c.assets.filter((a) => a.gen?.pa?.elements.some((e) => e.shape === 'baustein' && e.part?.id === id)).map((a) => a.id),
    ...partsUsingPart(c.parts, id).map((p) => `Baustein „${p.name}“`)];
}

/**
 * 0.114: Baustein selbst bauen – Elemente wie im PA-Editor (feste Maße, ohne Variablen und Optionen),
 * daneben die 3D-Ansicht. Beim Speichern werden Außenmaße und Vorschaubild ausgerechnet.
 */
function buildDialog(c: Catalog, part: Part | null): void {
  const current: Part = part ?? { id: `BS-${Date.now().toString(36)}`, name: '', createdAt: Date.now(), updatedAt: Date.now() };
  const users = usersOf(c, current.id);
  const groups = [...new Set(c.parts.map((p) => p.group?.trim()).filter((g): g is string => !!g))];
  const start: PaDef = current.build?.def ?? { vars: [], elements: [] };
  // andere Bausteine zum Einsetzen: nicht sich selbst und keine, die diesen enthalten (sonst Endlosschleife)
  const blocked = new Set([current.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of c.parts) if (!blocked.has(p.id) && p.build?.def.elements.some((e) => e.shape === 'baustein' && blocked.has(e.part?.id ?? ''))) { blocked.add(p.id); grew = true; }
  }
  const others = c.parts.filter((p) => !blocked.has(p.id));
  let dispose = () => {};
  const dlg = openDialog({
    title: part ? `Baustein: ${part.name}` : 'Neuer Baustein (selbst bauen)',
    wide: true,
    submitLabel: 'Speichern',
    body: `
      <div class="grid2">
        <label>Name<input name="name" value="${esc(current.name)}" placeholder="z. B. Schaltkasten" required /></label>
        <label>Gruppe (frei)<input name="group" value="${esc(current.group ?? '')}" list="part-groups" placeholder="z. B. Elektrik" /></label>
      </div>
      <datalist id="part-groups">${groups.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>
      <div class="viewer compact part-build-viewer" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>
      <p class="muted small" data-info></p>
      <p class="muted small">Alle Maße in mm. Im PA-Editor sitzt der Baustein mit seinem Mittelpunkt auf der eingestellten Position.</p>
      ${users.length ? `<p class="muted small">Benutzt in: ${users.map((a) => esc(a)).join(', ')}</p>` : ''}
      <div class="part-build" data-pa-host>${paEditorHtml(start, true)}</div>`,
    danger: part ? {
      label: 'Löschen',
      onClick: async () => {
        if (users.length) fail(`Der Baustein wird noch in ${users.join(', ')} benutzt. Bitte dort zuerst entfernen.`);
        await deletePart(current);
        toast('Baustein gelöscht');
      },
    } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const name = String(d.get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen eingeben.');
      const group = String(d.get('group') ?? '').trim();
      const def = readDef();
      const b = paBounds(def, {});
      if (!b) fail('Bitte mindestens ein sichtbares Element anlegen.');
      const measured = { breite: Math.round(b.max[0] - b.min[0]), laenge: Math.round(b.max[1] - b.min[1]), hoehe: Math.round(b.max[2] - b.min[2]) };
      let preview: Blob | null = null;
      if (view) {
        await draw(false, true); // fürs Vorschaubild ganz einpassen
        await new Promise((r) => setTimeout(r, 100));
        preview = await view.v.snapshot(320, 240, 'image/png').catch(() => null);
      }
      const base: Part = { ...current, name, updatedAt: Date.now() };
      if (group) base.group = group; else delete base.group;
      await savePartBuild(base, { def, measured, preview });
      toast('Baustein gespeichert');
    },
    onClose: () => dispose(),
  });
  const host = dlg.querySelector<HTMLElement>('[data-pa-host]')!;
  const hidden = host.querySelector<HTMLInputElement>('[data-pa-json]')!;
  const info = dlg.querySelector<HTMLElement>('[data-info]')!;
  const readDef = (): PaDef => { try { return JSON.parse(hidden.value) as PaDef; } catch { return { vars: [], elements: [] }; } };

  let view: { v: import('@/render3d/viewer').Viewer; build: typeof import('@/render3d/generators/pa').buildPa; preload: typeof import('@/render3d/generators/pa-parts').preloadPaParts } | null = null;
  let first = true;
  let seq = 0;
  const draw = async (withSel = true, fit = false) => {
    const def = readDef();
    const b = paBounds(def, {});
    info.textContent = b ? `Außenmaße: ${Math.round(b.max[1] - b.min[1])} × ${Math.round(b.max[0] - b.min[0])} × ${Math.round(b.max[2] - b.min[2])} mm (Länge Y × Breite X × Höhe Z)` : 'Noch keine Elemente.';
    if (!view) return;
    const my = ++seq;
    await view.preload(def);
    if (my !== seq) return;
    view.v.showObject(view.build(def, {}, { selected: withSel ? hidden.dataset.selected : undefined, editor: withSel }), !first && !fit);
    // Kamera erst einpassen, sobald etwas zu sehen ist; danach bleibt sie, wo du sie hingedreht hast
    if (b) first = false;
  };
  let timer = 0;
  const later = () => { clearTimeout(timer); timer = window.setTimeout(() => void draw(), 150); };
  bindPaEditor(host, { selected: later, values: () => ({}), parts: () => others, fixed: true });
  hidden.addEventListener('input', later);
  void Promise.all([import('@/render3d/viewer'), import('@/render3d/generators/pa'), import('@/render3d/generators/pa-parts')]).then(([m, pa, pp]) => {
    const viewerEl = dlg.querySelector<HTMLElement>('[data-viewer]')!;
    if (!dlg.isConnected) return;
    viewerEl.innerHTML = '';
    const form = dlg.querySelector('form')!;
    // 0.204: wie im PA-Editor: Klick wählt ein Element bzw. eine Fläche für „Skizze auf Fläche“, Pfeile verschieben
    const v = m.createViewer(viewerEl, {
      onPick: (hit, at) => {
        if (at) form.dispatchEvent(new CustomEvent('pa-face', { detail: at }));
        let o: import('three').Object3D | null = hit;
        while (o && !o.userData.paEl) o = o.parent;
        form.dispatchEvent(new CustomEvent('pa-pick', { detail: o?.userData.paEl ?? null }));
      },
      onGizmo: (delta) => form.dispatchEvent(new CustomEvent('pa-move', { detail: delta })),
    });
    dispose = () => v.dispose();
    view = { v, build: pa.buildPa, preload: pp.preloadPaParts };
    void draw();
  });
  void draw();
}
