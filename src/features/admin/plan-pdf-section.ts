import { errorText } from '@/core/errors';
import { MAX_PDF_BYTES, fileUrl, orderPlanPdfs, removePlanPdf, uploadPlanPdf } from '@/data/model-storage';
import { assetPdfs, type Asset, type PdfRef } from '@/domain/catalog';
import { esc, toast } from '@/ui/dom';

/**
 * 0.271 (Basti): PDF mit Planungs-Infos je Asset (Asset-Seite, Reiter „Allgemein“).
 * 0.272 (Basti): mehrere PDFs je Asset – im Konfigurator eins = gleich sichtbar, mehrere = Reiter zum Anklicken.
 * Hochladen, Entfernen und Verschieben wirken sofort (wie beim 3D-Modell), „Speichern“ ist dafür nicht nötig.
 */
const mb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${(b / 1e6).toFixed(1).replace('.', ',')} MB`);

export function planPdfHtml(): string {
  return `<fieldset data-plan-pdf>
    <legend>Planungs-Infos (PDF)</legend>
    <p class="muted small">Diese PDFs erscheinen im Konfigurator im Fenster „Einstellungen“ dieser Maschine (unter der 3D-Vorschau). Ein PDF wird gleich angezeigt, bei mehreren wählt man oben per Klick. Du kannst mehrere auf einmal wählen (Strg gedrückt halten). Höchstens ${MAX_PDF_BYTES / 1024 / 1024} MB je PDF. Alles hier gilt sofort.</p>
    <ul class="pdf-list" data-pdf-list></ul>
    <div class="row wrap">
      <label class="btn accent file-btn"><span data-pdf-pick>PDF hochladen</span>
        <input type="file" accept="application/pdf,.pdf" multiple data-pdf-file hidden />
      </label>
    </div>
    <p class="small" data-pdf-info role="status"></p>
  </fieldset>`;
}

/** Bedienung; `current()` liefert den aktuellen Stand (für „Speichern“ der Asset-Seite) */
export function bindPlanPdf(root: HTMLElement, asset: Asset): { current: () => PdfRef[] } {
  let pdfs = assetPdfs(asset);
  const box = root.querySelector<HTMLElement>('[data-plan-pdf]');
  if (!box) return { current: () => pdfs };
  const input = box.querySelector<HTMLInputElement>('[data-pdf-file]')!;
  const pick = box.querySelector<HTMLElement>('[data-pdf-pick]')!;
  const listEl = box.querySelector<HTMLElement>('[data-pdf-list]')!;
  const info = box.querySelector<HTMLElement>('[data-pdf-info]')!;
  const say = (msg: string, kind: '' | 'ok' | 'err' = '') => { info.className = `small ${kind}`; info.textContent = msg; };
  const show = () => {
    pick.textContent = pdfs.length ? '＋ Weiteres PDF hochladen' : 'PDF hochladen';
    listEl.innerHTML = pdfs.length ? pdfs.map((p, i) => `<li data-path="${esc(p.path)}">
        <span class="grow">📄 <strong>${esc(p.fileName)}</strong> <span class="muted small">· ${mb(p.sizeBytes)} · ${new Date(p.uploadedAt).toLocaleDateString('de-DE')}</span></span>
        ${pdfs.length > 1 ? `<button type="button" class="btn ghost small" data-pdf-up="${i}" ${i ? '' : 'disabled'} title="Nach vorne (im Konfigurator weiter links)" aria-label="Nach vorne">↑</button>
        <button type="button" class="btn ghost small" data-pdf-down="${i}" ${i < pdfs.length - 1 ? '' : 'disabled'} title="Nach hinten" aria-label="Nach hinten">↓</button>` : ''}
        <button type="button" class="btn small" data-pdf-open="${i}">Ansehen</button>
        <button type="button" class="btn ghost small" data-pdf-remove="${i}">Entfernen</button>
      </li>`).join('') : '<li class="muted small">Noch kein PDF hinterlegt.</li>';
  };
  input.addEventListener('change', async () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    const errs: string[] = [];
    for (const [i, f] of files.entries()) {
      say(`„${f.name}“ wird hochgeladen …${files.length > 1 ? ` (${i + 1} von ${files.length})` : ''}`);
      try { pdfs = await uploadPlanPdf(asset, f); show(); } catch (e) { errs.push(errorText(e)); }
    }
    if (errs.length) say(errs.join(' '), 'err'); else { say(''); toast(files.length > 1 ? `${files.length} PDFs gespeichert` : 'PDF gespeichert'); }
  });
  listEl.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!b) return;
    const i = Number(b.dataset.pdfOpen ?? b.dataset.pdfRemove ?? b.dataset.pdfUp ?? b.dataset.pdfDown);
    const p = pdfs[i];
    if (!p) return;
    try {
      if (b.dataset.pdfOpen !== undefined) {
        const w = window.open('', '_blank');
        const url = await fileUrl(p.path);
        if (w) w.location.href = url; else window.open(url, '_blank');
      } else if (b.dataset.pdfRemove !== undefined) {
        if (!confirm(`PDF „${p.fileName}“ von diesem Asset entfernen?`)) return;
        pdfs = await removePlanPdf(asset, p.path);
        show();
        toast('PDF entfernt');
      } else {
        const j = b.dataset.pdfUp !== undefined ? i - 1 : i + 1;
        if (j < 0 || j >= pdfs.length) return;
        const order = pdfs.map((x) => x.path);
        [order[i], order[j]] = [order[j], order[i]];
        pdfs = await orderPlanPdfs(asset, order);
        show();
      }
    } catch (err) { say(errorText(err), 'err'); }
  });
  show();
  return { current: () => pdfs };
}
