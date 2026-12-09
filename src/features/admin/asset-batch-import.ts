/**
 * 0.435 (Basti): Sammel-Import im Admin → Assets.
 * Eine Excel/CSV-Liste (eine Zeile je Asset) und beliebig viele STEP-Dateien (lose oder als ZIP) auswählen →
 * Vorschau prüfen → „Importieren“. Je Zeile wird das Asset angelegt, die STEP-Datei läuft durch das Hüllmodell-Werkzeug
 * (Einstellungen einmal für den ganzen Import) und wird als 3D-Modell gespeichert. Nullpunkt aus ksy-flincky, YE im Nullpunkt.
 * Anschlusspunkte und GO kommen nicht aus der Liste (Basti: werden separat erfasst).
 */
import { errorText } from '@/core/errors';
import { expandZips, isZip } from '@/core/unzip';
import { readXlsx, writeXlsx } from '@/core/xlsx';
import type { Catalog } from '@/data/catalog-repo';
import { createAsset, getAssetsFresh, saveCodeTemplates } from '@/data/catalog-repo';
import { MAX_FILE_BYTES, uploadModel } from '@/data/model-storage';
import { assignCodeTemplates, batchSampleRows, MODEL_FILE, planBatch, type BatchPlan, type BatchRow } from '@/domain/asset-batch';
import { bestTemplate, GROUP_CATEGORY, isZeroFrame, templateAssignment, type Asset } from '@/domain/catalog';
import { decodeCsv, parseCsv, type RowStatus } from '@/domain/csv-import';
import type { Viewer } from '@/render3d/viewer';
import { fail, openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';
import { HullBatch, openHullTool } from './hull-tool';

const SETTINGS_KEY = 'batch-hull-settings';
const loadSettings = (): string | null => { try { return localStorage.getItem(SETTINGS_KEY); } catch { return null; } };
const saveSettings = (s: string | null) => { try { if (s) localStorage.setItem(SETTINGS_KEY, s); else localStorage.removeItem(SETTINGS_KEY); } catch { /* egal */ } };

const STATUS: Record<RowStatus, { label: string; cls: string }> = {
  neu: { label: 'neu', cls: 'neu' },
  ergänzt: { label: 'neues Modell', cls: 'erg' },
  übersprungen: { label: 'übersprungen', cls: 'skip' },
  fehler: { label: 'Fehler', cls: 'err' },
};
const pill = (s: RowStatus) => `<span class="csv-st ${STATUS[s].cls}">${STATUS[s].label}</span>`;

/** Kurzbeschreibung der Hüllwerkzeug-Einstellungen */
function settingsText(s: string | null): string {
  if (!s) return 'Standard des Werkzeugs (Ausgewogen, Kleinteile unter 30 mm, Normteile und Kabel aus, Bohrungen bis 30 mm füllen)';
  try {
    const f = (JSON.parse(s) as { form?: Record<string, string | boolean> }).form ?? {};
    const preset: Record<string, string> = { light: 'Leicht', balanced: 'Ausgewogen', detail: 'Detailliert', custom: 'eigene Werte' };
    return [
      `Ziel: ${preset[String(f.preset)] ?? String(f.preset ?? '–')}`,
      f.sizeOn ? `Kleinteile unter ${f.minDiag} mm aus` : '',
      f.normOn ? 'Normteile aus' : '', f.cableOn ? 'Kabel aus' : '', f.slenderOn ? 'lange dünne Teile aus' : '',
      f.fillCyl ? `Bohrungen bis ${f.holeD} mm füllen` : '',
    ].filter(Boolean).join(' · ');
  } catch { return 'eigene Einstellungen'; }
}

async function readList(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) return readXlsx(file);
  return parseCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
}

function previewHtml(p: BatchPlan): string {
  if (p.fileError) return `<p class="msg err">${esc(p.fileError)}</p>`;
  const c = p.count;
  const order: Record<RowStatus, number> = { fehler: 0, neu: 1, ergänzt: 2, übersprungen: 3 };
  const rows = [...p.rows].sort((a, b) => order[a.status] - order[b.status] || a.line - b.line);
  const sum = ([[c.neu, `Asset${c.neu === 1 ? '' : 's'} neu`, 'neu'], [c.ergaenzt, 'vorhandene bekommen ein neues 3D-Modell', 'ergänzt'],
    [c.skipped, 'übersprungen', 'übersprungen'], [c.errors, `Fehlerzeile${c.errors === 1 ? '' : 'n'} (werden nicht importiert)`, 'fehler']] as [number, string, RowStatus][])
    .filter(([n]) => n).map(([n, t, s]) => `${pill(s)} <b>${n}</b> ${t}`).join(' · ') || '<span class="muted">Keine Datenzeilen gefunden.</span>';
  return `<p class="csv-sum">${sum}${c.models ? ` · <b>${c.models}</b> 3D-Modell${c.models === 1 ? '' : 'e'} umwandeln` : ''}</p>
  ${p.unusedFiles.length ? `<p class="small muted">Keiner Zeile zugeordnet (werden nicht verwendet): ${p.unusedFiles.map(esc).join(', ')}</p>` : ''}
  ${p.ignored.length ? `<p class="small muted">Nicht erkannte Spalten (werden nicht übernommen): ${p.ignored.map(esc).join(', ')}</p>` : ''}
  <div class="mx-scroll csv-table-wrap"><table class="tpl-table csv-table">
    <thead><tr><th>Zeile</th><th>Status</th><th>Name</th><th>WW</th><th>Kurzz.</th><th>3D-Datei</th><th>Hinweis</th><th data-res>Ergebnis</th></tr></thead>
    <tbody>${rows.map((r) => `<tr class="csv-${STATUS[r.status].cls}" data-line="${r.line}"><td class="num">${r.line}</td><td>${pill(r.status)}</td><td>${esc(r.name)}</td><td>${esc(r.ww ?? '')}</td><td>${esc(r.kurz ?? '')}</td><td class="small">${esc(r.file ?? '–')}</td><td class="small">${esc(r.note)}</td><td class="small" data-res></td></tr>`).join('')}</tbody>
  </table></div>`;
}

export function assetBatchDialog(c: Catalog): void {
  const cats = c.categories.filter((x) => x.code !== GROUP_CATEGORY);
  const typeOpts = (cat: string) => c.types.filter((t) => t.category === cat).map((t) => `<option value="${esc(t.code)}">${esc(t.code)} – ${esc(t.name)}</option>`).join('');
  let list: string[][] | null = null;
  let models: File[] = [];
  let plan: BatchPlan | null = null;
  let hullSettings = loadSettings();
  let viewer: Viewer | null = null;
  let batch: HullBatch | null = null;

  const dlg = openDialog({
    title: 'Sammel-Import: Assets mit 3D-Modell',
    wide: true,
    large: true,
    submitLabel: 'Importieren',
    onClose: () => { batch?.dispose(); viewer?.dispose(); },
    body: `
      <p class="muted small">Viele Assets auf einmal: eine <b>Liste</b> (Excel oder CSV, eine Zeile je Asset) und die <b>STEP-Dateien</b> dazu.
        Die Spalte <b>Datei</b> nennt die STEP-Datei der Zeile; ist sie leer, wird eine Datei genommen, die so heißt wie die Maschine (z. B. „VM10 WWR.stp“).
        Weitere Spalten: Name, Werkzeugwechselseite, Kurzzeichen, Kategorie, Maschinenart, Preis, Beschreibung, NGO-Vorlage, Code-Vorlage und jedes Infofeld (z. B. Gewicht) mit seinem Namen.
        Anschlusspunkte und GO pflegst du danach am Asset. Nullpunkt kommt aus <b>ksy-flincky</b>, der Einfügepunkt <b>YE</b> sitzt im Nullpunkt.</p>
      <ol class="csv-steps">
        <li><strong>Muster herunterladen</strong> und ausfüllen <button type="button" class="btn small" data-sample>⤓ Muster-Excel</button></li>
        <li><strong>Liste wählen</strong> (.xlsx oder .csv) <input type="file" accept=".xlsx,.csv,.txt,text/csv" data-list /></li>
        <li><strong>STEP-Dateien wählen</strong> (mehrere mit Strg/Shift, oder eine ZIP) <input type="file" accept=".stp,.step,.zip" multiple data-models /> <span class="small muted" data-model-count></span></li>
        <li><strong>Kategorie und Maschinenart</strong> für Zeilen ohne eigene Angabe
          <div class="grid2 csv-ctx">
            <label>Kategorie <select name="category">${cats.map((x) => `<option value="${esc(x.code)}">${esc(x.code)} – ${esc(x.name)}</option>`).join('')}</select></label>
            <label>Maschinenart <select name="type">${typeOpts(cats[0]?.code ?? '')}</select></label>
          </div>
          <label class="check"><input type="checkbox" name="update-models" /> Vorhandene Assets (gleicher Name und WW-Seite) bekommen das neue 3D-Modell – alle anderen Werte bleiben, das alte Modell bleibt als frühere Version</label></li>
        <li><strong>Umwandlung</strong>
          <select name="conv" aria-label="Umwandlung"><option value="hull" selected>Hüllmodell-Werkzeug (Teile filtern, Hülle)</option><option value="direct">direkt wie beim einzelnen Hochladen</option></select>
          <div data-hull-box><p class="small"><span class="muted">Einstellungen:</span> <span data-hull-text></span></p>
            <button type="button" class="btn small" data-hull-set title="Werkzeug öffnen, zum Ausprobieren eine STEP laden, Werte einstellen und oben „Einstellungen übernehmen“">⚙ Einstellungen ändern …</button>
            <button type="button" class="btn small ghost" data-hull-reset>Standard</button></div>
          <label class="check"><input type="checkbox" name="keep-step" /> STEP-Original mitspeichern (für den STEP/IFC-Export der Anlage; nur bis 15 MB komprimiert)</label></li>
      </ol>
      <div class="batch-run" data-run hidden>
        <p class="small" data-run-status role="status"></p>
        <div class="batch-run-views"><div class="batch-hull" data-hull-host></div><div class="viewer batch-viewer" data-viewer></div></div>
      </div>
      <div data-preview><p class="muted small">Nach dem Wählen der Liste erscheint hier die Vorschau. Importiert wird erst mit „Importieren“.</p></div>`,
    onSubmit: async (form) => {
      if (!list || !plan) fail('Bitte zuerst die Liste wählen.');
      const fresh = await getAssetsFresh();
      const p = planBatch(list!, ctxOf(form, fresh));
      if (p.fileError) fail(p.fileError);
      const todo = p.rows.filter((r) => r.status === 'neu' || r.status === 'ergänzt');
      if (!todo.length) fail('Nichts zu importieren – alle Zeilen sind übersprungen oder fehlerhaft.');
      const d = new FormData(form);
      const useHull = d.get('conv') === 'hull';
      const keepStep = d.get('keep-step') !== null;
      const btn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      runBox.hidden = false;
      runBox.scrollIntoView({ block: 'start', behavior: 'smooth' });
      box.innerHTML = previewHtml(p);
      const res = (r: BatchRow, html: string) => { const td = box.querySelector(`tr[data-line="${r.line}"] [data-res]`); if (td) td.innerHTML = html; };
      if (todo.some((r) => r.file)) {
        viewer ??= await import('@/render3d/viewer').then((m) => { viewerEl.innerHTML = ''; return m.createViewer(viewerEl); });
        if (useHull) batch ??= new HullBatch(hullHost);
      }
      const codeAdd: { assetId: string; templateId: string }[] = [];
      let ok = 0, failed = 0;
      for (const [i, r] of todo.entries()) {
        const head = `${i + 1} von ${todo.length}: ${r.name}${r.ww ? ` · ${r.ww}` : ''}`;
        btn.textContent = `Importiere … ${i + 1} von ${todo.length}`;
        status(head);
        try {
          let asset: Asset | undefined;
          if (r.status === 'ergänzt') asset = fresh.find((a) => a.id === r.existingId);
          else {
            // wie „+ Asset“: ohne eigene Angabe die NGO-Vorlage, deren Name im Maschinennamen vorkommt
            const tpl = r.ngoTemplate ? c.ngoTemplates.find((t) => t.id === r.ngoTemplate) : bestTemplate(r.name, c.ngoTemplates);
            asset = await createAsset({
              category: r.category, type: r.type, name: r.name.trim(), kurz: r.kurz, ...(r.ww ? { wwSeite: r.ww } : {}),
              description: r.description ?? '', price: r.price ?? 0, fields: r.fields,
              ...templateAssignment(tpl?.ngos ?? []), ...(tpl ? { ngoTemplate: tpl.id } : {}),
            });
            if (r.codeTemplate) codeAdd.push({ assetId: asset.id, templateId: r.codeTemplate });
          }
          if (!asset) throw new Error('Asset nicht gefunden');
          if (r.file) {
            const src = models.find((f) => f.name === r.file)!;
            await importModel(asset, src, useHull, keepStep, (t) => status(`${head} – ${t}`));
          }
          ok++;
          res(r, `<span class="csv-st neu">✓ ${esc(asset.id)}</span>`);
        } catch (e) {
          failed++;
          res(r, `<span class="csv-st err">✕</span> ${esc(errorText(e))}`);
        }
      }
      if (codeAdd.length) {
        try { await saveCodeTemplates(assignCodeTemplates(c.codeTemplates ?? [], codeAdd)); } catch (e) { failed++; status(`Code-Vorlagen konnten nicht zugeordnet werden: ${errorText(e)}`); }
      }
      if (failed) {
        btn.textContent = 'Noch einmal versuchen';
        status(`${ok} importiert, ${failed} mit Fehler (siehe Spalte „Ergebnis“).`);
        fail(`${ok} von ${todo.length} importiert, ${failed} mit Fehler. „Noch einmal versuchen“ nimmt nur, was noch fehlt – schon angelegte werden übersprungen (bei fehlendem Modell Häkchen „vorhandene bekommen das neue 3D-Modell“ setzen).`);
      }
      toast(`${ok} Asset${ok === 1 ? '' : 's'} importiert${p.count.skipped ? ` · ${p.count.skipped} übersprungen` : ''}${p.count.errors ? ` · ${p.count.errors} Fehlerzeilen nicht übernommen` : ''}`);
    },
  });

  const form = dlg.querySelector('form')!;
  const box = dlg.querySelector<HTMLElement>('[data-preview]')!;
  const runBox = dlg.querySelector<HTMLElement>('[data-run]')!;
  const runStatus = dlg.querySelector<HTMLElement>('[data-run-status]')!;
  const hullHost = dlg.querySelector<HTMLElement>('[data-hull-host]')!;
  const viewerEl = dlg.querySelector<HTMLElement>('[data-viewer]')!;
  const status = (t: string) => { runStatus.textContent = t; };
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;

  const ctxOf = (f: HTMLFormElement, assets: Asset[]) => {
    const d = new FormData(f);
    return {
      assets, categories: c.categories, types: c.types, groupCategory: GROUP_CATEGORY, ngoTemplates: c.ngoTemplates, codeTemplates: c.codeTemplates ?? [],
      fields: c.fields, files: models.map((m) => m.name),
      category: String(d.get('category') ?? ''), type: String(d.get('type') ?? ''), updateModels: d.get('update-models') !== null,
    };
  };
  const refresh = () => {
    if (!list) { submit.disabled = true; return; }
    plan = planBatch(list, ctxOf(form, c.assets));
    box.innerHTML = previewHtml(plan);
    const n = plan.count.neu + plan.count.ergaenzt;
    submit.textContent = n ? `${n} importieren` : 'Importieren';
    submit.disabled = !!plan.fileError || !n;
  };
  const drawHull = () => {
    dlg.querySelector('[data-hull-text]')!.textContent = settingsText(hullSettings);
    dlg.querySelector<HTMLElement>('[data-hull-box]')!.hidden = form.querySelector<HTMLSelectElement>('select[name=conv]')!.value !== 'hull';
  };
  drawHull();
  submit.disabled = true;

  dlg.querySelector('[data-sample]')!.addEventListener('click', () => {
    const blob = writeXlsx(batchSampleRows(c.fields), { sheetName: 'Assets' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: 'Sammel-Import-Muster.xlsx' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  dlg.querySelector<HTMLInputElement>('[data-list]')!.addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { list = await readList(f); refresh(); } catch (ex) { list = null; box.innerHTML = `<p class="msg err">Liste konnte nicht gelesen werden: ${esc(errorText(ex))}</p>`; }
  });
  dlg.querySelector<HTMLInputElement>('[data-models]')!.addEventListener('change', async (e) => {
    const picked = [...((e.target as HTMLInputElement).files ?? [])];
    const cnt = dlg.querySelector<HTMLElement>('[data-model-count]')!;
    try {
      if (picked.some(isZip)) cnt.textContent = 'ZIP wird entpackt …';
      models = (await expandZips(picked, MODEL_FILE)).filter((f) => MODEL_FILE.test(f.name));
      cnt.textContent = `${models.length} STEP-Datei${models.length === 1 ? '' : 'en'}`;
    } catch (ex) { models = []; cnt.textContent = `Fehler: ${errorText(ex)}`; }
    refresh();
  });
  const catSel = form.querySelector<HTMLSelectElement>('select[name=category]')!;
  catSel.addEventListener('change', () => { form.querySelector<HTMLSelectElement>('select[name=type]')!.innerHTML = typeOpts(catSel.value); refresh(); });
  form.querySelector('select[name=type]')!.addEventListener('change', refresh);
  form.querySelector('input[name=update-models]')!.addEventListener('change', refresh);
  form.querySelector('select[name=conv]')!.addEventListener('change', drawHull);
  dlg.querySelector('[data-hull-set]')!.addEventListener('click', () => openHullTool({
    assetName: 'Sammel-Import (Einstellungen für alle Dateien)', settings: hullSettings ?? undefined,
    onDone: () => { toast('Für den Sammel-Import oben „Einstellungen übernehmen“ wählen.'); },
    onSettings: (s) => { hullSettings = s; saveSettings(s); drawHull(); },
  }));
  dlg.querySelector('[data-hull-reset]')!.addEventListener('click', () => { hullSettings = null; saveSettings(null); drawHull(); });

  /** STEP → (Hüllwerkzeug) → GLB → Vorschau → speichern, wie beim einzelnen Hochladen */
  async function importModel(asset: Asset, src: File, useHull: boolean, keepStep: boolean, say: (t: string) => void): Promise<void> {
    let file = src;
    let hull: Asset['hull'];
    let hullStep: File | undefined;
    if (useHull) {
      say('Hüllmodell wird erzeugt …');
      const r = await batch!.convert(src, hullSettings);
      file = r.files.find((f) => /\.glb$/i.test(f.name))!;
      hullStep = r.files.find((f) => /\.stp$/i.test(f.name));
      hull = { settings: r.settings, updatedAt: Date.now() };
    }
    const [{ importModelFile }, { measure }] = await Promise.all([import('@/render3d/model-import'), import('@/render3d/viewer')]);
    const imported = await importModelFile(file, MAX_FILE_BYTES, say);
    viewer!.showObject(imported.object);
    const measured = measure(imported.object);
    await new Promise((r) => setTimeout(r, 100));
    const preview = await viewer!.snapshot(480, 360, 'image/jpeg');
    const zero = imported.frames?.find((f) => isZeroFrame(f.name));
    say('Wird hochgeladen …');
    await uploadModel(asset, {
      glb: imported.glb, preview, step: keepStep ? src : hullStep, fileName: useHull ? `${src.name} (Hüllmodell)` : src.name, measured, frames: imported.frames,
      triangles: imported.triangles, ratio: imported.ratio, hull,
      origin: zero ? { preset: 'ins', offset: [0, 0, 0], rotZ: 0 } : undefined,
      insert: asset.gen || asset.insert ? undefined : [0, 0, 0],
    });
  }
}
