import type { Catalog } from '@/data/catalog-repo';
import { savePart } from '@/data/catalog-repo';
import { deletePart, fileUrl, MAX_FILE_BYTES, uploadPartModel } from '@/data/model-storage';
import type { Part } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc, onAction, toast } from '@/ui/dom';

/**
 * 0.113 Admin-Reiter „Bausteine“: Bibliothek von 3D-Teilen (z. B. Motoren), die in eigenen PA
 * als Element eingesetzt werden. Hochladen wie beim Asset (GLB oder STEP).
 */
export function renderPartsTab(panel: HTMLElement, c: Catalog): void {
  const groups = [...new Set(c.parts.map((p) => p.group?.trim()).filter((g): g is string => !!g))];
  const usedIn = (id: string) => c.assets.filter((a) => a.gen?.pa?.elements.some((e) => e.shape === 'baustein' && e.part?.id === id));
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Bausteine sind 3D-Teile (z. B. ein Motor), die du in eigenen PA mit „＋ Baustein“ einsetzt – mit Position, Drehung, Wiederholen und Optionen wie die anderen Elemente. Ein neues Modell ersetzt das alte in allen PA.</p>
      <button type="button" class="btn accent" data-action="new-part">＋ Baustein</button>
    </div>
    ${c.parts.length ? groupHtml(c.parts, groups, usedIn) : '<p class="muted">Noch keine Bausteine. Leg mit „＋ Baustein“ den ersten an.</p>'}`;
  panel.querySelectorAll<HTMLImageElement>('img[data-preview]').forEach((img) => {
    void fileUrl(img.dataset.preview!).then((u) => { img.src = u; }).catch(() => { img.replaceWith(Object.assign(document.createElement('span'), { className: 'part-noimg', textContent: '◻' })); });
  });
  onAction(panel, {
    'new-part': () => partDialog(c, null),
    'edit-part': (el) => { const p = c.parts.find((x) => x.id === el.dataset.id); if (p) partDialog(c, p); },
  });
}

function groupHtml(parts: Part[], groups: string[], usedIn: (id: string) => { id: string }[]): string {
  const sections = [...groups.map((g) => ({ g, list: parts.filter((p) => p.group?.trim() === g) })), { g: '', list: parts.filter((p) => !p.group?.trim()) }]
    .filter((s) => s.list.length);
  return sections.map((s) => `${s.g || groups.length ? `<h3>${esc(s.g || 'Ohne Gruppe')}</h3>` : ''}
    <div class="part-grid">${s.list.map((p) => {
      const d = p.model?.measured;
      const n = usedIn(p.id).length;
      return `<button type="button" class="card part-card" data-action="edit-part" data-id="${esc(p.id)}">
        ${p.model ? `<img alt="" data-preview="${esc(p.model.previewPath)}" />` : '<span class="part-noimg">kein Modell</span>'}
        <strong>${esc(p.name)}</strong>
        <span class="muted small">${d ? `${d.laenge} × ${d.breite} × ${d.hoehe} mm` : 'noch kein 3D-Modell'}${n ? ` · in ${n} PA` : ''}</span>
      </button>`;
    }).join('')}</div>`).join('');
}

/** Baustein anlegen/bearbeiten: Name, Gruppe, Modell hochladen (mit Vorschau), löschen */
function partDialog(c: Catalog, part: Part | null): void {
  let current: Part = part ?? { id: `BS-${Date.now().toString(36)}`, name: '', createdAt: Date.now(), updatedAt: Date.now() };
  const users = c.assets.filter((a) => a.gen?.pa?.elements.some((e) => e.shape === 'baustein' && e.part?.id === current.id));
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
          <input type="file" accept=".glb,.step,.stp" data-file hidden />
        </label>
      </div>
      <p class="small" data-status role="status"></p>
      <p class="muted small" data-info></p>
      ${users.length ? `<p class="muted small">Benutzt in: ${users.map((a) => esc(a.id)).join(', ')}</p>` : ''}
      <p class="muted small">Im PA-Editor sitzt der Baustein mit seinem Mittelpunkt auf der eingestellten Position. Die Größe kommt aus dem Modell.</p>`,
    danger: part ? {
      label: 'Löschen',
      onClick: async () => {
        if (users.length) fail(`Der Baustein wird noch in ${users.map((a) => a.id).join(', ')} benutzt. Bitte dort zuerst entfernen.`);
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
      try { await v.loadGlb(await fileUrl(current.model.glbPath)); } catch (e) { setStatus(`Modell konnte nicht geladen werden: ${(e as Error).message}`, 'err'); }
    }
    return { v, measure: m.measure };
  });
  const input = dlg.querySelector<HTMLInputElement>('[data-file]')!;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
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
      setStatus(`Fehler: ${(e as Error).message}`, 'err');
    } finally {
      input.disabled = false;
    }
  });
}
