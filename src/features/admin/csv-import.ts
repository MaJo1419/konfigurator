/**
 * 0.268 (Basti): CSV-Import im Admin.
 * - NGO: Vorlage · Überschrift · Baustein · Kurzzeichen (Reiter „NGO-Vorlagen“)
 * - Assets: Name · Werkzeugwechselseite · Kurzzeichen (Reiter „Assets“); das 3D-Modell kommt später dazu.
 * Ablauf: Vorlage herunterladen → in Excel ausfüllen → Datei wählen → Vorschau prüfen → Anlegen.
 * Doppelte werden nicht angelegt; vorhandene Überschriften bekommen nur die neuen Bausteine.
 */
import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { createAsset, getAssetsFresh, getNgoTemplatesFresh, newId, saveNgoTemplate, setAssetKurz } from '@/data/catalog-repo';
import { GROUP_CATEGORY, bestTemplate, templateAssignment, type NgoTemplate } from '@/domain/catalog';
import {
  ASSET_COLUMNS, ASSET_SAMPLE, NGO_COLUMNS, NGO_SAMPLE, decodeCsv, planAssetImport, planNgoImport, readTable,
  type AssetPlan, type NgoPlan, type RowStatus,
} from '@/domain/csv-import';
import { fail, openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';

/** Vorlage als Datei speichern – mit BOM, damit Excel die Umlaute richtig zeigt */
function downloadCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([`﻿${text}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STATUS: Record<RowStatus, { label: string; cls: string }> = {
  neu: { label: 'neu', cls: 'neu' },
  ergänzt: { label: 'ergänzt', cls: 'erg' },
  übersprungen: { label: 'übersprungen', cls: 'skip' },
  fehler: { label: 'Fehler', cls: 'err' },
};
const pill = (s: RowStatus) => `<span class="csv-st ${STATUS[s].cls}">${STATUS[s].label}</span>`;

/** Gemeinsamer Teil beider Fenster: Schritt 1 Vorlage, Schritt 2 Datei, Schritt 3 Vorschau */
function stepsHtml(what: string, sample: string, extra = ''): string {
  return `
    <ol class="csv-steps">
      <li><strong>Vorlage herunterladen</strong> und in Excel ausfüllen (eine Zeile je ${what}).
        <button type="button" class="btn small" data-csv-sample>⤓ CSV-Vorlage herunterladen</button>
        <details class="csv-example"><summary class="small">Beispiel ansehen</summary><pre>${esc(sample)}</pre></details></li>
      <li><strong>In Excel speichern</strong> als „CSV UTF-8 (durch Trennzeichen getrennt)“ – normales „CSV“ geht auch. Trennzeichen ; oder , werden erkannt.</li>
      ${extra}
      <li><strong>Datei wählen</strong> <input type="file" accept=".csv,text/csv,.txt" data-csv-file /></li>
    </ol>
    <div class="csv-preview" data-csv-preview><p class="muted small">Nach dem Wählen der Datei erscheint hier die Vorschau. Angelegt wird erst mit „Anlegen“.</p></div>`;
}

async function readFile(input: HTMLInputElement): Promise<string | null> {
  const f = input.files?.[0];
  if (!f) return null;
  return decodeCsv(new Uint8Array(await f.arrayBuffer()));
}

function summaryHtml(parts: [number, string, RowStatus][]): string {
  return `<p class="csv-sum">${parts.filter(([n]) => n).map(([n, t, s]) => `${pill(s)} <b>${n}</b> ${t}`).join(' · ') || '<span class="muted">Keine Datenzeilen gefunden.</span>'}</p>`;
}

function setSubmit(dlg: HTMLDialogElement, label: string, on: boolean): void {
  const b = dlg.querySelector<HTMLButtonElement>('button[type=submit]')!;
  b.textContent = label;
  b.disabled = !on;
}

// ---------- NGO ----------

function ngoPreviewHtml(p: NgoPlan, fixed?: NgoTemplate): string {
  if (p.fileError) return `<p class="msg err">${esc(p.fileError)}</p>`;
  const c = p.count;
  const order: Record<RowStatus, number> = { fehler: 0, neu: 1, ergänzt: 2, übersprungen: 3 };
  const rows = [...p.rows].sort((a, b) => order[a.status] - order[b.status] || a.line - b.line);
  return `${summaryHtml([
    [c.newEntry, `Baustein${c.newEntry === 1 ? '' : 'e'} neu`, 'neu'],
    [c.newHead, `Überschrift${c.newHead === 1 ? '' : 'en'} neu`, 'neu'],
    [c.newTpl, `Vorlage${c.newTpl === 1 ? '' : 'n'} neu`, 'neu'],
    [c.skipped, 'übersprungen (gibt es schon)', 'übersprungen'],
    [c.errors, `Fehlerzeile${c.errors === 1 ? '' : 'n'} (werden nicht angelegt)`, 'fehler'],
  ])}
  <div class="mx-scroll csv-table-wrap"><table class="tpl-table csv-table">
    <thead><tr><th>Zeile</th><th>Status</th>${fixed ? '' : '<th>Vorlage</th>'}<th>Überschrift</th><th>Baustein</th><th>Kurzz.</th><th>Hinweis</th></tr></thead>
    <tbody>${rows.map((r) => `<tr class="csv-${STATUS[r.status].cls}"><td class="num">${r.line}</td><td>${pill(r.status)}</td>${fixed ? '' : `<td>${esc(r.vorlage)}</td>`}<td>${esc(r.ueberschrift)}</td><td>${esc(r.baustein)}</td><td>${esc(r.kurz ?? '')}</td><td class="small">${esc(r.note)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

/**
 * NGO-Bausteine aus einer CSV anlegen. Ohne `fixed` über alle Vorlagen (Spalte „Vorlage“ nötig),
 * mit `fixed` nur in diese geöffnete Vorlage.
 */
export function ngoCsvDialog(c: Catalog, fixed?: NgoTemplate): void {
  let text: string | null = null;
  let plan: NgoPlan | null = null;
  const sample = fixed ? NGO_SAMPLE.split('\r\n').map((l) => l.replace(/^[^;]*;/, '')).join('\r\n') : NGO_SAMPLE;
  const dlg = openDialog({
    title: fixed ? `NGO aus CSV in „${fixed.name}“` : 'NGO aus CSV anlegen',
    wide: true,
    submitLabel: 'Anlegen',
    body: `
      <p class="muted small">Spalten: ${fixed ? '' : '<b>Vorlage</b> · '}<b>Überschrift</b> · <b>Baustein</b> · <b>Kurzzeichen</b> (darf leer sein). Preis, Info und Standard pflegst du danach in der Vorlage.
      Gibt es eine Überschrift schon, kommen nur die <b>neuen</b> Bausteine darunter; vorhandene Bausteine (gleiche Bezeichnung) werden übersprungen.${fixed ? '' : ' Eine Vorlage, die es noch nicht gibt, wird neu angelegt.'}</p>
      ${stepsHtml('Baustein', sample)}`,
    onSubmit: async () => {
      if (!text || !plan) fail('Bitte zuerst eine CSV-Datei wählen.');
      // direkt vor dem Speichern frisch prüfen (falls inzwischen jemand etwas geändert hat)
      const fresh = await getNgoTemplatesFresh();
      const fx = fixed ? fresh.find((t) => t.id === fixed.id) : undefined;
      if (fixed && !fx) fail('Diese Vorlage gibt es nicht mehr.');
      const p = planNgoImport(readTable(text!, NGO_COLUMNS), fresh, newId, fx);
      if (p.fileError) fail(p.fileError);
      if (!p.templates.length) fail('Nichts Neues zum Anlegen – alles gibt es schon.');
      for (const { tpl } of p.templates) await saveNgoTemplate(tpl);
      const n = p.count;
      toast(`${n.newEntry} Baustein${n.newEntry === 1 ? '' : 'e'} angelegt${n.newHead ? `, ${n.newHead} Überschrift${n.newHead === 1 ? '' : 'en'} neu` : ''}${n.newTpl ? `, ${n.newTpl} Vorlage${n.newTpl === 1 ? '' : 'n'} neu` : ''}${n.skipped ? ` · ${n.skipped} übersprungen` : ''}${n.errors ? ` · ${n.errors} Fehlerzeilen nicht übernommen` : ''}`);
    },
  });
  setSubmit(dlg, 'Anlegen', false);
  dlg.querySelector('[data-csv-sample]')!.addEventListener('click', () => downloadCsv(fixed ? `NGO-Vorlage-${fixed.name}.csv` : 'NGO-Vorlage.csv', sample));
  const box = dlg.querySelector<HTMLElement>('[data-csv-preview]')!;
  dlg.querySelector<HTMLInputElement>('[data-csv-file]')!.addEventListener('change', async (e) => {
    try {
      text = await readFile(e.target as HTMLInputElement);
      if (text === null) return;
      plan = planNgoImport(readTable(text, NGO_COLUMNS), c.ngoTemplates, newId, fixed);
      box.innerHTML = ngoPreviewHtml(plan, fixed);
      const k = plan.count.newEntry;
      setSubmit(dlg, k ? `${k} Baustein${k === 1 ? '' : 'e'} anlegen` : 'Anlegen', !plan.fileError && plan.templates.length > 0);
    } catch (ex) { box.innerHTML = `<p class="msg err">Datei konnte nicht gelesen werden: ${esc(errorText(ex))}</p>`; }
  });
}

// ---------- Assets ----------

function assetPreviewHtml(p: AssetPlan): string {
  if (p.fileError) return `<p class="msg err">${esc(p.fileError)}</p>`;
  const c = p.count;
  const order: Record<RowStatus, number> = { fehler: 0, neu: 1, ergänzt: 2, übersprungen: 3 };
  const rows = [...p.rows].sort((a, b) => order[a.status] - order[b.status] || a.line - b.line);
  return `${summaryHtml([
    [c.neu, `Asset${c.neu === 1 ? '' : 's'} neu`, 'neu'],
    [c.ergaenzt, 'ergänzt (Kurzzeichen nachgetragen)', 'ergänzt'],
    [c.skipped, 'übersprungen (gibt es schon)', 'übersprungen'],
    [c.errors, `Fehlerzeile${c.errors === 1 ? '' : 'n'} (werden nicht angelegt)`, 'fehler'],
  ])}
  <div class="mx-scroll csv-table-wrap"><table class="tpl-table csv-table">
    <thead><tr><th>Zeile</th><th>Status</th><th>Name</th><th>WW-Seite</th><th>Kurzz.</th><th>Hinweis</th></tr></thead>
    <tbody>${rows.map((r) => `<tr class="csv-${STATUS[r.status].cls}"><td class="num">${r.line}</td><td>${pill(r.status)}</td><td>${esc(r.name)}</td><td>${esc(r.ww ?? '')}</td><td>${esc(r.kurz ?? '')}</td><td class="small">${esc(r.note)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

/** Assets (nur Datensätze) aus einer CSV anlegen: Name, Werkzeugwechselseite, Kurzzeichen */
export function assetCsvDialog(c: Catalog): void {
  const cats = c.categories.filter((x) => x.code !== GROUP_CATEGORY);
  let text: string | null = null;
  let plan: AssetPlan | null = null;
  const typeOpts = (cat: string) => c.types.filter((t) => t.category === cat).map((t) => `<option value="${esc(t.code)}">${esc(t.code)} – ${esc(t.name)}</option>`).join('');
  const dlg = openDialog({
    title: 'Assets aus CSV anlegen',
    wide: true,
    submitLabel: 'Anlegen',
    body: `
      <p class="muted small">Spalten: <b>Name</b> · <b>Werkzeugwechselseite</b> (WWR, WWL oder leer) · <b>Kurzzeichen</b> (nur Buchstaben, z. B. ZD) · optional <b>Zaun-Art</b> (Zaunelement, Tür links, Schiebetür rechts, Hydraulikelement, Portal). Alles andere (Maße, Preis, 3D-Modell …) pflegst du danach in der Tabelle.
      Gibt es ein Asset mit <b>gleichem Namen und gleicher Werkzeugwechselseite</b> schon, wird die Zeile übersprungen. Die Nummer (z. B. 00146) wird automatisch vergeben.</p>
      ${stepsHtml('Asset', ASSET_SAMPLE, `<li><strong>Kategorie und Maschinenart</strong> für alle neuen Assets wählen <span class="muted small">(oder je Zeile in den Spalten „Kategorie“ / „Maschinenart“ mit Kürzel)</span>
        <div class="grid2 csv-ctx">
          <label>Kategorie <select name="category">${cats.map((x) => `<option value="${esc(x.code)}">${esc(x.code)} – ${esc(x.name)}</option>`).join('')}</select></label>
          <label>Maschinenart <select name="type">${typeOpts(cats[0]?.code ?? '')}</select></label>
        </div></li>`)}`,
    onSubmit: async (form) => {
      if (!text || !plan) fail('Bitte zuerst eine CSV-Datei wählen.');
      const fresh = await getAssetsFresh();
      const p = planAssetImport(readTable(text!, ASSET_COLUMNS), fresh, ctxOf(form));
      if (p.fileError) fail(p.fileError);
      const todo = p.rows.filter((r) => r.status === 'neu');
      const kurzFix = p.rows.filter((r) => r.status === 'ergänzt' && r.existingId && r.kurz).map((r) => ({ id: r.existingId!, kurz: r.kurz! }));
      if (!todo.length && !kurzFix.length) fail('Nichts Neues zum Anlegen – alles gibt es schon.');
      const btn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      let done = 0;
      try {
        for (const r of todo) {
          btn.textContent = `Lege an … ${done + 1} von ${todo.length}`;
          // wie „+ Asset“: die NGO-Vorlage, deren Name im Maschinennamen vorkommt, kommt gleich mit
          const tpl = bestTemplate(r.name, c.ngoTemplates);
          await createAsset({
            category: r.category, type: r.type, name: r.name.trim(), kurz: r.kurz, ...(r.ww ? { wwSeite: r.ww } : {}), ...(r.zaun ? { zaunArt: r.zaun } : {}),
            description: '', price: 0, fields: {},
            ...templateAssignment(tpl?.ngos ?? []),
            ...(tpl ? { ngoTemplate: tpl.id } : {}),
          });
          done++;
        }
        if (kurzFix.length) await setAssetKurz(kurzFix);
      } catch (ex) {
        btn.textContent = 'Noch einmal versuchen';
        fail(`Nach ${done} von ${todo.length} angelegten Assets abgebrochen: ${errorText(ex)}. Einfach dieselbe Datei noch einmal wählen – schon angelegte werden übersprungen.`);
      }
      toast(`${done} Asset${done === 1 ? '' : 's'} angelegt${kurzFix.length ? `, bei ${kurzFix.length} Kurzzeichen nachgetragen` : ''}${p.count.skipped ? ` · ${p.count.skipped} übersprungen` : ''}${p.count.errors ? ` · ${p.count.errors} Fehlerzeilen nicht übernommen` : ''}`);
    },
  });
  const form = dlg.querySelector('form')!;
  const ctxOf = (f: HTMLFormElement) => {
    const d = new FormData(f);
    return { category: String(d.get('category') ?? ''), type: String(d.get('type') ?? ''), categories: c.categories, types: c.types, groupCategory: GROUP_CATEGORY };
  };
  setSubmit(dlg, 'Anlegen', false);
  dlg.querySelector('[data-csv-sample]')!.addEventListener('click', () => downloadCsv('Assets-Vorlage.csv', ASSET_SAMPLE));
  const box = dlg.querySelector<HTMLElement>('[data-csv-preview]')!;
  const refresh = () => {
    if (text === null) return;
    plan = planAssetImport(readTable(text, ASSET_COLUMNS), c.assets, ctxOf(form));
    box.innerHTML = assetPreviewHtml(plan);
    const k = plan.count.neu;
    setSubmit(dlg, k ? `${k} Asset${k === 1 ? '' : 's'} anlegen` : plan.count.ergaenzt ? 'Kurzzeichen nachtragen' : 'Anlegen', !plan.fileError && (k + plan.count.ergaenzt) > 0);
  };
  const catSel = form.querySelector<HTMLSelectElement>('select[name=category]')!;
  catSel.addEventListener('change', () => { form.querySelector<HTMLSelectElement>('select[name=type]')!.innerHTML = typeOpts(catSel.value); refresh(); });
  form.querySelector('select[name=type]')!.addEventListener('change', refresh);
  dlg.querySelector<HTMLInputElement>('[data-csv-file]')!.addEventListener('change', async (e) => {
    try {
      text = await readFile(e.target as HTMLInputElement);
      refresh();
    } catch (ex) { box.innerHTML = `<p class="msg err">Datei konnte nicht gelesen werden: ${esc(errorText(ex))}</p>`; }
  });
}
