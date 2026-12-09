import { errorText } from '@/core/errors';
import { expandZips, isZip } from '@/core/unzip';
import { MAX_FILE_BYTES, deleteModelVersion, getFile, removeModel, restoreModel, uploadModel, fileUrl } from '@/data/model-storage';
import { isZeroFrame, ORIGIN_PRESETS, ZERO_FRAME, zeroFrameOf, type Asset, type Dims, type ModelRef, type OriginDef, type OriginPreset } from '@/domain/catalog';
import { esc, num, toast } from '@/ui/dom';

const mb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${(b / 1e6).toFixed(1).replace('.', ',')} MB`);

/** Datei im Browser speichern (Download) */
function saveBlob(b: Blob, name: string) {
  const url = URL.createObjectURL(b);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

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

/** Hinweis im Formular für neue Assets (Modell erst nach dem Anlegen) */
export function modelSectionHtml(a: Asset | null): string {
  return a ? '' : `<fieldset><legend>3D-Modell</legend>
    <p class="muted small">Lege das Asset zuerst an. Danach kannst du hier ein 3D-Modell hochladen.</p></fieldset>`;
}

/** 3D-Ansicht mit Statuszeile (Asset-Seite, links) */
export function modelViewerHtml(): string {
  return `<div class="viewer tools" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>
    <p class="small" data-model-status role="status"></p>`;
}

/** Hochladen, aktuelles Modell, Versionen (Asset-Seite, Reiter „3D-Datei“) */
export function modelFileHtml(): string {
  return `<fieldset>
    <legend>3D-Modell</legend>
    <div class="row wrap">
      <label class="btn accent file-btn">3D-Modell hochladen
        <input type="file" accept=".glb,.step,.stp,.zip" multiple data-file hidden />
      </label>
      <button type="button" class="btn" data-hull title="STEP-Datei im Hüllmodell-Werkzeug vereinfachen (Teile filtern, geschlossene Hülle, Boden) und das Ergebnis direkt hier speichern">Hüllmodell erzeugen …</button>
      <button type="button" class="btn" data-take-dims hidden>Maße aus Modell übernehmen</button>
      <button type="button" class="btn ghost" data-remove-model hidden>Modell entfernen</button>
      <label class="check"><input type="checkbox" data-keep-step /> STEP-Original mitspeichern</label>
    </div>
    <p class="muted small">Erlaubt: <strong>GLB</strong> oder <strong>STEP</strong> (.step/.stp, z. B. direkt aus Solid Edge). STEP wird automatisch in GLB umgewandelt, Koordinatensysteme werden ausgelesen (aus GLB und STEP). Ist das Koordinatensystem <strong>„ksy-flincky“</strong> (auch „ksy-flienky“/„ksy-fliencky“) dabei, sitzt der Nullpunkt automatisch dort. Große Modelle werden automatisch verkleinert. Das STEP-Original wird nur gespeichert, wenn das Häkchen gesetzt ist (und es komprimiert unter 15 MB bleibt). Ist eine STEP-Datei zu umfangreich, wähle GLB und STEP zusammen aus (Strg gedrückt halten): Die Form kommt aus dem GLB, die Koordinatensysteme aus der STEP-Datei. Oder einfach eine <strong>ZIP</strong>-Datei mit GLB und STEP hochladen: Das GLB wird für die 3D-Ansicht genommen, das STEP wird automatisch mitgespeichert (für den STEP/IFC-Export).</p>
    <p class="muted small"><strong>Hüllmodell erzeugen:</strong> STEP-Datei im Werkzeug laden, Teile prüfen, Hülle erzeugen, dann <strong>„Fertig – ins Asset übernehmen“</strong>. Das GLB wird direkt hier gespeichert, der Nullpunkt aus „ksy-flincky“ kommt mit. Solid Edge schreibt Koordinatensysteme einer <em>Baugruppe</em> nicht ins STEP, die eines <em>Teils</em> schon: setze ein kleines Teil mit dem KS „ksy-flincky“ an den Nullpunkt der Baugruppe, das Werkzeug übernimmt es mit seiner Lage. Alternativ STEP und ein GLB aus Solid Edge zusammen ablegen. Das STEP der Hülle nur, wenn du im Werkzeug unter Export den Haken „STEP“ setzt (es ist rund 20-mal größer). Die Einstellungen merkt sich das Asset fürs nächste Mal.</p>
    <div data-model-info></div>
  </fieldset>`;
}

/** Nullpunkt-Felder (Asset-Seite, Reiter „Maße & Nullpunkt“) */
export function originFieldsetHtml(a: Asset): string {
  return `<fieldset class="origin" data-origin>${originFieldsHtml(a)}</fieldset>`;
}

const hasIns = (a: Asset) => !a.gen && !!zeroFrameOf(a.model?.frames, a.model?.zeroKs);
/** Bezeichnung des Nullpunkt-Koordinatensystems (0.390: „ksy-fliencky“, ältere Modelle „Basis“) */
const insLabel = (a: Asset) => (a.model && !a.model.zeroKs ? 'Koordinatensystem „Basis“ aus Solid Edge (älteres Modell)' : `Koordinatensystem „${ZERO_FRAME}“ aus Solid Edge`);
/** Nullpunkt, wie er gilt: gespeichert, sonst Nullpunkt-Koordinatensystem, sonst unten Mitte (0.102: Generator = sein Ursprung) */
const originOf = (a: Asset): OriginDef => a.origin ?? { preset: a.gen ? 'cad' : hasIns(a) ? 'ins' : 'unten-mitte', offset: [0, 0, 0], rotZ: 0 };

function originFieldsHtml(a: Asset): string {
  const o = originOf(a);
  const ins = hasIns(a);
  const opt = (id: OriginPreset, label: string) => `<option value="${id}" ${o.preset === id ? 'selected' : ''} ${id === 'ins' && !ins ? 'disabled' : ''}>${esc(id === 'cad' && a.gen ? 'Ursprung des Generators (Einlaufkante, Mitte, Boden)' : id === 'ins' ? insLabel(a) : label)}${id === 'ins' && !ins ? ' – nicht in der Datei' : ''}</option>`;
  const n = (i: 0 | 1 | 2, axis: string) => `<label>${axis} (mm)<input name="origin-${axis.toLowerCase()}" type="number" inputmode="decimal" step="any" value="${o.offset[i]}" /></label>`;
  return `<legend>Nullpunkt (Einfügepunkt)</legend>
    <p class="muted small">In der 3D-Ansicht zeigt das Achsenkreuz den Nullpunkt: <span style="color:#e5484d">rot = X</span>, <span style="color:#30a46c">grün = Y (Förderrichtung)</span>, <span style="color:#3e63dd">blau = Z</span>. Tipp: Mit „Messen“ in der 3D-Ansicht einen Punkt anklicken, die gewünschten Werte (X, Y, Z) anklicken und „Nullpunkt verschieben“ wählen. Änderungen mit „Speichern“ übernehmen.</p>
    <div class="grid2">
      <label>Lage<select name="origin-preset">${ORIGIN_PRESETS.map((p) => opt(p.id, p.label)).join('')}</select></label>
      <label>Drehung um die Hochachse<select name="origin-rot">${[0, 90, 180, 270].map((r) => `<option value="${r}" ${o.rotZ === r ? 'selected' : ''}>${r}°</option>`).join('')}</select></label>
    </div>
    <input type="hidden" name="origin-align" value="${o.align?.join(',') ?? ''}" />
    <p class="muted small" data-align-note ${o.align ? '' : 'hidden'}>Das Modell ist gedreht (mit „Ausrichten“ in der 3D-Ansicht).</p>
    <p class="muted small">Verschiebung des Nullpunkts:</p>
    <div class="grid3">${n(0, 'X')}${n(1, 'Y')}${n(2, 'Z')}</div>`;
}

/** Nullpunkt aus dem Formular (undefined, wenn das Asset keinen Bereich dafür hat) */
export function readOrigin(d: FormData): OriginDef | undefined {
  const preset = d.get('origin-preset');
  if (preset === null) return undefined;
  const rot = Number(d.get('origin-rot')) as OriginDef['rotZ'];
  const align = String(d.get('origin-align') ?? '').split(',').filter((x) => x.trim() !== '').map(Number);
  return {
    preset: String(preset) as OriginPreset,
    offset: [num(d.get('origin-x')), num(d.get('origin-y')), num(d.get('origin-z'))],
    rotZ: [0, 90, 180, 270].includes(rot) ? rot : 0,
    align: align.length === 9 && align.every(Number.isFinite) ? align : undefined,
  };
}

/**
 * Bindet Ansicht, Hochladen und Versionen an den Dialog.
 * Gibt eine Funktion zurück, die den aktuellen Stand des Assets liefert (inkl. neuem Modell).
 */
export function attachModelSection(dlg: HTMLElement, asset: Asset, extra: {
  /** nach jedem Einpassen (neues Modell, anderer Nullpunkt) */
  onFit?: () => void;
  /** gemessenen Punkt als Anschlusspunkt übernehmen */
  onAddPort?: (p: [number, number, number]) => void;
  /** gemessenen Punkt als Einfügepunkt YE übernehmen */
  onSetInsert?: (p: [number, number, number]) => void;
  /** 0.435: neues Modell gespeichert, YE sitzt jetzt im Nullpunkt (Formular nachführen) */
  onYeZero?: () => void;
  /** 0.102: parametrisches Bauteil – 3D aus dem Generator (null = Bauart 3D-Modell) */
  generated?: () => Promise<import('three').Object3D | null>;
  /** 0.105: Klick auf ein Teil in der 3D-Ansicht (PA-Editor) */
  onPick?: import('@/render3d/viewer').ViewerOptions['onPick'];
  /** 0.106: gewähltes PA-Element im 3D gezogen (mm) */
  onGizmo?: (delta: [number, number, number]) => void;
  /** 0.254: Anschlusspunkt Nr. i im 3D gezogen (von → nach, Asset-Koordinaten der Ansicht) */
  onPortDrag?: (i: number, to: [number, number, number], from: [number, number, number]) => void;
} = {}): { latest: () => Asset; viewer: () => import('@/render3d/viewer').Viewer | null; reshow: (keepView?: boolean) => Promise<void>; dispose: () => void } {
  let current = asset;
  const box = dlg;
  const formEl = dlg instanceof HTMLFormElement ? dlg : dlg.querySelector('form')!;
  const viewerEl = box.querySelector<HTMLElement>('[data-viewer]')!;
  const status = box.querySelector<HTMLElement>('[data-model-status]')!;
  const info = box.querySelector<HTMLElement>('[data-model-info]')!;
  const input = box.querySelector<HTMLInputElement>('[data-file]')!;
  const takeDims = box.querySelector<HTMLButtonElement>('[data-take-dims]')!;
  const removeBtn = box.querySelector<HTMLButtonElement>('[data-remove-model]')!;
  const setStatus = (t: string, kind: '' | 'ok' | 'warn' | 'err' = '') => { status.textContent = t; status.className = `small ${kind}`; };

  type V = import('@/render3d/viewer').Viewer;
  let viewer: V | null = null;
  const originBox = box.querySelector<HTMLElement>('[data-origin]')!;
  const keepStep = box.querySelector<HTMLInputElement>('[data-keep-step]')!;
  const originMod = import('@/render3d/origin');
  const viewerReady = import('@/render3d/viewer').then((m) => {
    viewerEl.innerHTML = '';
    viewer = m.createViewer(viewerEl, { measure: { onSetOrigin: setOriginAt, onAddPort: extra.onAddPort, onSetInsert: extra.onSetInsert }, align: { onChange: setAlign }, onFit: extra.onFit, onPick: extra.onPick, onGizmo: extra.onGizmo, onPortDrag: extra.onPortDrag });
    return viewer;
  });
  /** Nullpunkt aus dem Formular in der Ansicht zeigen */
  async function applyOrigin() {
    const [v, o] = await Promise.all([viewerReady, originMod]);
    const def = readOrigin(new FormData(formEl)) ?? originOf(current);
    const frames = genOn ? undefined : current.model?.frames;
    v.setOrigin((b) => o.originMatrix(def, b, frames, current.model?.zeroKs), o.alignMatrix(def));
  }
  /** Modell drehen (Ausrichten in der 3D-Ansicht) */
  async function setAlign(m: import('three').Matrix4 | null) {
    const o = await originMod;
    const field = originBox.querySelector<HTMLInputElement>('[name="origin-align"]')!;
    field.value = (m && o.alignToDef(m)?.join(',')) || '';
    originBox.querySelector<HTMLElement>('[data-align-note]')!.hidden = !field.value;
    await applyOrigin();
    formEl.dispatchEvent(new Event('origin-changed'));
    setStatus(m ? 'Modell gedreht. Mit „Speichern“ übernehmen.' : 'Ausrichtung zurückgesetzt. Mit „Speichern“ übernehmen.', 'ok');
  }
  /** Nullpunkt um gemessene Werte verschieben (mm je Achse, 0 = Achse bleibt) */
  function setOriginAt(p: [number, number, number]) {
    (['x', 'y', 'z'] as const).forEach((axis, i) => {
      const el = originBox.querySelector<HTMLInputElement>(`[name="origin-${axis}"]`)!;
      el.value = String(Math.round((num(el.value) + p[i]) * 10) / 10);
    });
    void applyOrigin();
    formEl.dispatchEvent(new Event('origin-changed'));
    setStatus('Nullpunkt verschoben. Mit „Speichern“ übernehmen.', 'ok');
  }
  originBox.addEventListener('input', () => void applyOrigin());
  originBox.addEventListener('change', () => void applyOrigin());

  const formDims = (): Dims => {
    const d = new FormData(formEl);
    return readDims(d) ?? { laenge: 1000, breite: 1000, hoehe: 1000 };
  };

  /** 0.102: zeigt die Ansicht gerade den Generator? */
  let genOn = false;
  async function show(keepView = false) {
    const v = await viewerReady;
    const gen = await extra.generated?.();
    genOn = !!gen;
    if (gen) {
      v.showObject(gen, keepView);
      setStatus('');
    } else if (current.model) {
      try {
        setStatus('Modell wird geladen …');
        await v.loadGlb(await fileUrl(current.model.glbPath));
        setStatus('');
      } catch (e) {
        setStatus(`Modell konnte nicht geladen werden: ${errorText(e)}`, 'err');
        v.showBox(formDims());
      }
    } else v.showBox(formDims());
    drawInfo();
    await applyOrigin();
  }

  function drawInfo() {
    const m = current.model;
    takeDims.hidden = !m;
    removeBtn.hidden = !m;
    const hist = current.modelHistory ?? [];
    info.innerHTML = `
      ${m ? `<p class="small"><strong>Aktuell:</strong> ${esc(m.fileName)} · ${mb(m.sizeBytes)}${m.storedBytes ? ` (komprimiert ${mb(m.storedBytes)})` : ''} · ${new Date(m.uploadedAt).toLocaleString('de-DE')}<br />
        <span class="muted">Gemessen: L ${m.measured.laenge} × B ${m.measured.breite} × H ${m.measured.hoehe} mm${m.triangles ? ` · ${m.triangles.toLocaleString('de-DE')} Dreiecke` : ''}${m.simplified ? ` · vereinfacht auf ${Math.round(m.simplified * 100)} %` : ''}${m.stepPath ? ' · STEP-Original gespeichert' : ''}</span>
        ${m.stepSkippedBytes ? `<br /><span class="muted">STEP-Original (${mb(m.stepSkippedBytes)}) war zu groß zum Speichern. Bitte in Solid Edge aufbewahren.</span>` : ''}</p>
        ${m.frames?.length ? `<details><summary class="small">${m.frames.length} benannte Koordinatensysteme gefunden</summary>
          <ul class="small mono">${m.frames.slice(0, 50).map((f) => `<li>${m.zeroKs && isZeroFrame(f.name) ? '<strong>Nullpunkt</strong> ' : ''}${esc(f.name)}: (${f.origin.join(', ')})</li>`).join('')}</ul></details>`
          : '<p class="muted small">Keine benannten Koordinatensysteme in der Datei gefunden.</p>'}
        <div class="row wrap">${dlButtons(m)}</div>`
        : '<p class="muted small">Noch kein Modell. Angezeigt wird ein Quader mit den Maßen oben.</p>'}
      ${hist.length ? `<details><summary class="small">Frühere Versionen (${hist.length})</summary>
        <div class="list">${hist.map((h) => `<div class="list-row small">
          <span class="grow">${esc(h.fileName)} · ${new Date(h.uploadedAt).toLocaleString('de-DE')}</span>
          ${dlButtons(h)}
          <button type="button" class="btn small" data-restore="${esc(h.version)}">Wiederherstellen</button>
          <button type="button" class="btn small danger" data-delete-version="${esc(h.version)}">Löschen</button></div>`).join('')}</div>
      </details>` : ''}`;
  }

  const dlButtons = (m: ModelRef) => `<button type="button" class="btn small" data-download="${esc(m.glbPath)}" data-name="${esc(`${current.id}_${m.version}.glb`)}">GLB herunterladen</button>
    ${m.stepPath ? `<button type="button" class="btn small ghost" data-download="${esc(m.stepPath)}" data-name="${esc(`${current.id}_${m.version}.step`)}">STEP herunterladen</button>` : ''}`;

  info.addEventListener('click', async (e) => {
    const d = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-download]');
    if (d) {
      d.disabled = true;
      try {
        let blob = await getFile(d.dataset.download!);
        if (d.dataset.name!.endsWith('.glb')) blob = await (await import('@/render3d/glb-export')).toStandardGlb(blob);
        saveBlob(blob, d.dataset.name!);
      }
      catch (err) { setStatus(`Herunterladen fehlgeschlagen: ${errorText(err)}`, 'err'); }
      finally { d.disabled = false; }
      return;
    }
    const del = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-delete-version]');
    if (del) {
      const h = current.modelHistory?.find((x) => x.version === del.dataset.deleteVersion);
      if (!h || !confirm(`Version „${h.fileName}“ vom ${new Date(h.uploadedAt).toLocaleString('de-DE')} endgültig löschen?\nDas kann nicht rückgängig gemacht werden.`)) return;
      del.disabled = true;
      try { current = await deleteModelVersion(current, h.version); toast('Version gelöscht'); drawInfo(); }
      catch (err) { setStatus(`Löschen fehlgeschlagen: ${errorText(err)}`, 'err'); del.disabled = false; }
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-restore]');
    if (!b) return;
    b.disabled = true;
    try { current = await restoreModel(current, b.dataset.restore!); toast('Version wiederhergestellt'); await show(); }
    catch (err) { setStatus(errorText(err), 'err'); b.disabled = false; }
  });

  removeBtn.addEventListener('click', async () => {
    if (!confirm('Modell vom Asset entfernen? Es bleibt als frühere Version erhalten.')) return;
    current = await removeModel(current);
    await show();
  });

  takeDims.addEventListener('click', () => {
    // so, wie das Modell gerade steht (gedreht/ausgerichtet), sonst die beim Hochladen gemessenen Maße
    const m = current.model ? viewer?.dims() ?? current.model.measured : undefined;
    if (!m) return;
    (['laenge', 'breite', 'hoehe'] as const).forEach((k) => {
      (dlg.querySelector<HTMLInputElement>(`[name=dim-${k}]`)!).value = String(m[k]);
    });
    formEl.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Maße ändern → Quader live anpassen (nur ohne Modell)
  dlg.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).getAttribute('name')?.startsWith('dim-') && !current.model && !genOn) viewer?.showBox(formDims());
  });

  input.addEventListener('change', () => {
    const picked = Array.from(input.files ?? []);
    input.value = '';
    void uploadPicked(picked);
  });

  // 0.422: Hüllmodell-Werkzeug – Ergebnis (GLB + STEP) läuft durch denselben Upload
  box.querySelector<HTMLButtonElement>('[data-hull]')?.addEventListener('click', () => {
    void import('./hull-tool').then(({ openHullTool }) => openHullTool({
      assetName: `${current.id} ${current.name}`.trim(),
      settings: current.hull?.settings,
      onDone: (r) => uploadPicked(r.files, { settings: r.settings, updatedAt: Date.now() }),
    }));
  });

  async function uploadPicked(picked: File[], hull?: Asset['hull']) {
    const fromZip = picked.some(isZip);
    let files: File[];
    try {
      if (fromZip) setStatus('ZIP wird entpackt …');
      files = await expandZips(picked, /\.(glb|step|stp)$/i);
    } catch (e) {
      setStatus(`Fehler: ${errorText(e)}`, 'err');
      return;
    }
    if (fromZip && !files.length) { setStatus('Fehler: In der ZIP-Datei wurde weder ein GLB noch eine STEP-Datei gefunden.', 'err'); return; }
    const glbFile = files.find((f) => /\.glb$/i.test(f.name));
    const stepFile = files.find((f) => /\.(step|stp)$/i.test(f.name));
    // GLB + STEP zusammen: Form aus dem GLB, Koordinatensysteme und Original aus der STEP-Datei
    const file = glbFile ?? stepFile ?? files[0];
    if (!file) return;
    const step = stepFile;
    try {
      input.disabled = true;
      const [{ importModelFile }, { measure }] = await Promise.all([import('@/render3d/model-import'), import('@/render3d/viewer')]);
      const imported = await importModelFile(file, MAX_FILE_BYTES, (t) => setStatus(t), glbFile ? stepFile : undefined);
      const v = await viewerReady;
      v.showObject(imported.object);
      const measured = measure(imported.object);
      await new Promise((r) => setTimeout(r, 100));
      const preview = await v.snapshot(480, 360, 'image/jpeg');
      const zero = imported.frames?.find((f) => isZeroFrame(f.name));
      setStatus('Wird hochgeladen …');
      const yeZero = !current.insert && !current.gen;
      current = await uploadModel(current, {
        glb: imported.glb, preview, step: keepStep.checked || fromZip || hull ? step : undefined, fileName: (fromZip ? `${picked.filter(isZip).map((f) => f.name).join(', ')}: ` : '') + (glbFile && stepFile ? `${glbFile.name} + ${stepFile.name}` : file.name), measured, frames: imported.frames,
        triangles: imported.triangles, ratio: imported.ratio, hull,
        // 0.390 (Basti): „ksy-fliencky“ in der Datei → Nullpunkt sitzt automatisch dort (auch wenn vorher ein anderer eingestellt war)
        origin: zero ? { preset: 'ins', offset: [0, 0, 0], rotZ: 0 } : undefined,
        // 0.435 (Basti): neues Modell → YE sitzt im Nullpunkt (statt Mitte der Einlaufkante)
        insert: yeZero ? [0, 0, 0] : undefined,
      });
      if (yeZero) extra.onYeZero?.();
      // Maße übernehmen, wenn noch keine eingetragen sind
      const empty = (['laenge', 'breite', 'hoehe'] as const).every((k) => !dlg.querySelector<HTMLInputElement>(`[name=dim-${k}]`)!.value);
      if (empty) takeDims.click();
      setStatus(zero
        ? `Modell gespeichert. Nullpunkt sitzt automatisch auf „${zero.name}“.`
        : `Modell gespeichert. Kein Koordinatensystem „${ZERO_FRAME}“ in der Datei – Nullpunkt bitte unten einstellen.`, zero ? 'ok' : 'warn');
      drawInfo();
      if (zero || !current.origin) originBox.innerHTML = originFieldsHtml(current);
      await applyOrigin();
    } catch (e) {
      setStatus(`Fehler: ${errorText(e)}`, 'err');
    } finally {
      input.disabled = false;
    }
  }

  void show();
  let disposed = false;
  return {
    latest: () => current,
    viewer: () => viewer,
    reshow: (keepView) => show(keepView),
    dispose: () => { disposed = true; viewer?.dispose(); void viewerReady.then((v) => { if (disposed) v.dispose(); }); },
  };
}
