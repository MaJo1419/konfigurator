import { removeModel, restoreModel, uploadModel, fileUrl } from '@/data/model-storage';
import type { Asset, Dims } from '@/domain/catalog';
import { esc, num, toast } from '@/ui/dom';

const mb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${(b / 1e6).toFixed(1).replace('.', ',')} MB`);

/** Eingabefelder für die Außenmaße. */
export function dimsFieldsHtml(a: Asset | null): string {
  const d = a?.dims;
  const f = (key: keyof Dims, label: string) => `<label>${label} (mm)
    <input name="dim-${key}" type="number" inputmode="decimal" step="any" min="0" value="${d?.[key] ?? ''}" /></label>`;
  return `<fieldset>
    <legend>Maße</legend>
    <p class="muted small">Ohne 3D-Modell wird das Asset als Quader in dieser Größe dargestellt.</p>
    <div class="grid3">${f('laenge', 'Länge')}${f('breite', 'Breite')}${f('hoehe', 'Höhe')}</div>
  </fieldset>`;
}

export function readDims(d: FormData): Dims | undefined {
  const v = (k: string) => num(d.get(`dim-${k}`));
  const dims = { laenge: v('laenge'), breite: v('breite'), hoehe: v('hoehe') };
  return dims.laenge || dims.breite || dims.hoehe ? dims : undefined;
}

export function modelSectionHtml(a: Asset | null): string {
  if (!a) return `<fieldset><legend>3D-Modell</legend>
    <p class="muted small">Lege das Asset zuerst an. Danach kannst du hier ein 3D-Modell hochladen.</p></fieldset>`;
  return `<fieldset data-model>
    <legend>3D-Modell</legend>
    <div class="viewer" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>
    <div class="row wrap">
      <label class="btn accent file-btn">3D-Modell hochladen
        <input type="file" accept=".glb,.step,.stp" data-file hidden />
      </label>
      <button type="button" class="btn" data-take-dims hidden>Maße aus Modell übernehmen</button>
      <button type="button" class="btn ghost" data-remove-model hidden>Modell entfernen</button>
    </div>
    <p class="muted small">Erlaubt: <strong>GLB</strong> oder <strong>STEP</strong> (.step/.stp, z. B. direkt aus Solid Edge). STEP wird automatisch in GLB umgewandelt, das Original bleibt gespeichert. Höchstens 15 MB je Datei nach dem Komprimieren.</p>
    <p class="small" data-model-status role="status"></p>
    <div data-model-info></div>
  </fieldset>`;
}

/**
 * Bindet Ansicht, Hochladen und Versionen an den Dialog.
 * Gibt eine Funktion zurück, die den aktuellen Stand des Assets liefert (inkl. neuem Modell).
 */
export function attachModelSection(dlg: HTMLDialogElement, asset: Asset): () => Asset {
  let current = asset;
  const box = dlg.querySelector<HTMLElement>('[data-model]');
  if (!box) return () => current;
  const viewerEl = box.querySelector<HTMLElement>('[data-viewer]')!;
  const status = box.querySelector<HTMLElement>('[data-model-status]')!;
  const info = box.querySelector<HTMLElement>('[data-model-info]')!;
  const input = box.querySelector<HTMLInputElement>('[data-file]')!;
  const takeDims = box.querySelector<HTMLButtonElement>('[data-take-dims]')!;
  const removeBtn = box.querySelector<HTMLButtonElement>('[data-remove-model]')!;
  const setStatus = (t: string, kind: '' | 'ok' | 'err' = '') => { status.textContent = t; status.className = `small ${kind}`; };

  type V = import('@/render3d/viewer').Viewer;
  let viewer: V | null = null;
  const viewerReady = import('@/render3d/viewer').then((m) => {
    viewerEl.innerHTML = '';
    viewer = m.createViewer(viewerEl);
    return viewer;
  });
  dlg.addEventListener('close', () => viewer?.dispose());

  const formDims = (): Dims => {
    const d = new FormData(dlg.querySelector('form')!);
    return readDims(d) ?? { laenge: 1000, breite: 1000, hoehe: 1000 };
  };

  async function show() {
    const v = await viewerReady;
    if (current.model) {
      try {
        setStatus('Modell wird geladen …');
        await v.loadGlb(await fileUrl(current.model.glbPath));
        setStatus('');
      } catch (e) {
        setStatus(`Modell konnte nicht geladen werden: ${(e as Error).message}`, 'err');
        v.showBox(formDims());
      }
    } else v.showBox(formDims());
    drawInfo();
  }

  function drawInfo() {
    const m = current.model;
    takeDims.hidden = !m;
    removeBtn.hidden = !m;
    const hist = current.modelHistory ?? [];
    info.innerHTML = `
      ${m ? `<p class="small"><strong>Aktuell:</strong> ${esc(m.fileName)} · ${mb(m.sizeBytes)}${m.storedBytes ? ` (komprimiert ${mb(m.storedBytes)})` : ''} · ${new Date(m.uploadedAt).toLocaleString('de-DE')}<br />
        <span class="muted">Gemessen: L ${m.measured.laenge} × B ${m.measured.breite} × H ${m.measured.hoehe} mm${m.stepPath ? ' · STEP-Original gespeichert' : ''}</span></p>
        ${m.frames?.length ? `<details><summary class="small">${m.frames.length} benannte Koordinatensysteme gefunden</summary>
          <ul class="small mono">${m.frames.slice(0, 50).map((f) => `<li>${esc(f.name)}: (${f.origin.join(', ')})</li>`).join('')}</ul></details>`
          : m.stepPath ? '<p class="muted small">Keine benannten Koordinatensysteme in der STEP-Datei gefunden.</p>' : ''}`
        : '<p class="muted small">Noch kein Modell. Angezeigt wird ein Quader mit den Maßen oben.</p>'}
      ${hist.length ? `<details><summary class="small">Frühere Versionen (${hist.length})</summary>
        <div class="list">${hist.map((h) => `<div class="list-row small">
          <span class="grow">${esc(h.fileName)} · ${new Date(h.uploadedAt).toLocaleString('de-DE')}</span>
          <button type="button" class="btn small" data-restore="${esc(h.version)}">Wiederherstellen</button></div>`).join('')}</div>
      </details>` : ''}`;
  }

  info.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-restore]');
    if (!b) return;
    b.disabled = true;
    try { current = await restoreModel(current, b.dataset.restore!); toast('Version wiederhergestellt'); await show(); }
    catch (err) { setStatus((err as Error).message, 'err'); b.disabled = false; }
  });

  removeBtn.addEventListener('click', async () => {
    if (!confirm('Modell vom Asset entfernen? Es bleibt als frühere Version erhalten.')) return;
    current = await removeModel(current);
    await show();
  });

  takeDims.addEventListener('click', () => {
    const m = current.model?.measured;
    if (!m) return;
    (['laenge', 'breite', 'hoehe'] as const).forEach((k) => {
      (dlg.querySelector<HTMLInputElement>(`[name=dim-${k}]`)!).value = String(m[k]);
    });
  });

  // Maße ändern → Quader live anpassen (nur ohne Modell)
  dlg.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).getAttribute('name')?.startsWith('dim-') && !current.model) viewer?.showBox(formDims());
  });

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const isStep = /\.(step|stp)$/i.test(file.name);
    try {
      setStatus(isStep ? 'STEP wird umgewandelt … (kann bei großen Dateien etwas dauern)' : 'Modell wird gelesen …');
      const [{ importModelFile }, { measure }] = await Promise.all([import('@/render3d/model-import'), import('@/render3d/viewer')]);
      const imported = await importModelFile(file);
      const v = await viewerReady;
      v.showObject(imported.object);
      const measured = measure(imported.object);
      await new Promise((r) => setTimeout(r, 100));
      const preview = await v.snapshot(480, 360, 'image/jpeg');
      setStatus('Wird hochgeladen …');
      current = await uploadModel(current, {
        glb: imported.glb, preview, step: isStep ? file : undefined, fileName: file.name, measured, frames: imported.frames,
      });
      // Maße übernehmen, wenn noch keine eingetragen sind
      const empty = (['laenge', 'breite', 'hoehe'] as const).every((k) => !dlg.querySelector<HTMLInputElement>(`[name=dim-${k}]`)!.value);
      if (empty) takeDims.click();
      setStatus('Modell gespeichert.', 'ok');
      drawInfo();
    } catch (e) {
      setStatus(`Fehler: ${(e as Error).message}`, 'err');
    }
  });

  void show();
  return () => current;
}
