import { errorText } from '@/core/errors';
import { MAX_PDF_BYTES, fileUrl, removePlanPdf, uploadPlanPdf } from '@/data/model-storage';
import type { Asset, PdfRef } from '@/domain/catalog';
import { esc, toast } from '@/ui/dom';

/**
 * 0.271 (Basti): PDF mit Planungs-Infos je Asset (Asset-Seite, Reiter „Allgemein“).
 * Hochladen und Entfernen wirken sofort (wie beim 3D-Modell), „Speichern“ ist dafür nicht nötig.
 * Gezeigt wird das PDF im Konfigurator im Fenster „Einstellungen“ unter der 3D-Vorschau.
 */
const mb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${(b / 1e6).toFixed(1).replace('.', ',')} MB`);

export function planPdfHtml(): string {
  return `<fieldset data-plan-pdf>
    <legend>Planungs-Infos (PDF)</legend>
    <p class="muted small">Dieses PDF erscheint im Konfigurator im Fenster „Einstellungen“ dieser Maschine (unter der 3D-Vorschau). Höchstens ${MAX_PDF_BYTES / 1024 / 1024} MB. Hochladen und Entfernen gelten sofort.</p>
    <div class="row wrap">
      <label class="btn accent file-btn"><span data-pdf-pick>PDF hochladen</span>
        <input type="file" accept="application/pdf,.pdf" data-pdf-file hidden />
      </label>
      <button type="button" class="btn" data-pdf-open hidden>Ansehen</button>
      <button type="button" class="btn ghost" data-pdf-remove hidden>PDF entfernen</button>
    </div>
    <p class="small" data-pdf-info role="status"></p>
  </fieldset>`;
}

/** Bedienung; `current()` liefert den aktuellen Stand (für „Speichern“ der Asset-Seite) */
export function bindPlanPdf(root: HTMLElement, asset: Asset): { current: () => PdfRef | undefined } {
  let pdf = asset.planPdf;
  const box = root.querySelector<HTMLElement>('[data-plan-pdf]');
  if (!box) return { current: () => pdf };
  const input = box.querySelector<HTMLInputElement>('[data-pdf-file]')!;
  const pick = box.querySelector<HTMLElement>('[data-pdf-pick]')!;
  const openBtn = box.querySelector<HTMLButtonElement>('[data-pdf-open]')!;
  const removeBtn = box.querySelector<HTMLButtonElement>('[data-pdf-remove]')!;
  const info = box.querySelector<HTMLElement>('[data-pdf-info]')!;
  const show = (msg = '', kind: '' | 'ok' | 'err' = '') => {
    pick.textContent = pdf ? 'Anderes PDF hochladen' : 'PDF hochladen';
    openBtn.hidden = !pdf;
    removeBtn.hidden = !pdf;
    info.className = `small ${kind}`;
    info.innerHTML = msg ? esc(msg) : pdf
      ? `📄 <strong>${esc(pdf.fileName)}</strong> <span class="muted">· ${mb(pdf.sizeBytes)} · hochgeladen am ${new Date(pdf.uploadedAt).toLocaleDateString('de-DE')}</span>`
      : '<span class="muted">Noch kein PDF hinterlegt.</span>';
  };
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    show(`„${f.name}“ wird hochgeladen …`);
    try {
      pdf = await uploadPlanPdf(asset, f);
      show();
      toast('PDF gespeichert');
    } catch (e) { show(errorText(e), 'err'); }
  });
  removeBtn.addEventListener('click', async () => {
    if (!pdf || !confirm(`PDF „${pdf.fileName}“ von diesem Asset entfernen?`)) return;
    try {
      await removePlanPdf(asset);
      pdf = undefined;
      show();
      toast('PDF entfernt');
    } catch (e) { show(errorText(e), 'err'); }
  });
  openBtn.addEventListener('click', async () => {
    if (!pdf) return;
    const w = window.open('', '_blank');
    try {
      const url = await fileUrl(pdf.path);
      if (w) w.location.href = url; else window.open(url, '_blank');
    } catch (e) { w?.close(); show(errorText(e), 'err'); }
  });
  show();
  return { current: () => pdf };
}
