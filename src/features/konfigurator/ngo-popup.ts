import { allowedChoices, choiceKey, defaultChoice, defaultNgoValue, kennung, formatEuro, itemPrice, ngoSurcharge, selectedChoice, type Asset, type Ngo, type NgoValue } from '@/domain/catalog';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';
import { fileUrl } from '@/data/model-storage';

/** Popup mit den NGO eines Assets. Liefert die neue Auswahl über onSave. */
export function openNgoPopup(opts: {
  asset: Asset;
  selections: Record<string, NgoValue>;
  byId: Map<string, Asset>;
  ngos: Map<string, Ngo>;
  onSave: (sel: Record<string, NgoValue>) => Promise<void>;
}): void {
  const { asset, byId, ngos } = opts;
  const list = asset.ngoIds.map((id) => ngos.get(id))
    .filter((n): n is Ngo => !!n && (n.kind !== 'choice' || allowedChoices(n, asset).length > 0));
  const val = (n: Ngo): NgoValue => {
    const v = opts.selections[n.id];
    if (n.kind === 'choice') {
      // gespeicherte Auswahl nur übernehmen, wenn sie bei diesem Asset (noch) angeboten wird
      const c = selectedChoice(n, v, asset);
      return c ? choiceKey(c) : '';
    }
    return v ?? defaultNgoValue(n, asset);
  };

  const field = (n: Ngo) => {
    if (n.kind === 'choice') {
      // Bezeichnung mehrzeilig wie im Angebot; die interne Info wird hier nicht gezeigt
      const std = defaultChoice(n, asset);
      return `<fieldset class="ngo-pick"><legend>${esc(n.name)}</legend>
        ${allowedChoices(n, asset).map((c) => `<label class="ngo-opt">
          <input type="radio" name="${esc(n.id)}" value="${esc(choiceKey(c))}" ${val(n) === choiceKey(c) ? 'checked' : ''} />
          <span class="ngo-label grow">${esc(c.label)}${c === std ? ' <span class="badge">Standard</span>' : ''}</span>
          <span class="right">${c.surcharge ? `+ ${formatEuro(c.surcharge)}` : formatEuro(0)}</span>
        </label>`).join('')}
      </fieldset>`;
    }
    if (n.kind === 'bool') {
      return `<label class="check big"><input type="checkbox" name="${esc(n.id)}" ${val(n) === true ? 'checked' : ''} /> ${esc(n.name)} <span class="muted">(+ ${formatEuro(n.surcharge)})</span></label>`;
    }
    return `<label>${esc(n.name)}${n.unit ? ` (${esc(n.unit)})` : ''} <span class="muted small">${formatEuro(n.unitPrice)} je ${esc(n.unit || 'Stück')}</span>
      <input name="${esc(n.id)}" type="number" inputmode="decimal" step="any" value="${esc(val(n))}" ${n.min !== undefined ? `min="${n.min}"` : ''} ${n.max !== undefined ? `max="${n.max}"` : ''} />
    </label>`;
  };

  const read = (form: HTMLFormElement): Record<string, NgoValue> => {
    const sel: Record<string, NgoValue> = {};
    for (const n of list) {
      if (n.kind === 'choice') {
        const r = form.querySelector<HTMLInputElement>(`input[name="${CSS.escape(n.id)}"]:checked`);
        if (r) sel[n.id] = r.value;
        continue;
      }
      const el = form.elements.namedItem(n.id) as HTMLInputElement | null;
      if (!el) continue;
      if (n.kind === 'bool') sel[n.id] = (el as HTMLInputElement).checked;
      else if (n.kind === 'number') {
        let v = Number(el.value.replace(',', '.')) || 0;
        if (n.min !== undefined) v = Math.max(n.min, v);
        if (n.max !== undefined) v = Math.min(n.max, v);
        sel[n.id] = v;
      }
    }
    return sel;
  };

  const dlg = openDialog({
    title: kennung(asset),
    submitLabel: 'Übernehmen',
    body: `
      ${asset.description ? `<p class="muted">${esc(asset.description)}</p>` : ''}
      ${asset.model || asset.dims ? '<div class="viewer compact" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>' : ''}
      ${list.length ? list.map(field).join('') : '<p class="muted">Für dieses Asset sind keine Optionen hinterlegt.</p>'}
      <div class="price-box">
        <span>Grundpreis</span><span data-base></span>
        <span>Optionen</span><span data-opt></span>
        <strong>Gesamt</strong><strong data-total></strong>
      </div>`,
    onSubmit: list.length ? (form) => opts.onSave(read(form)) : undefined,
  });

  const form = dlg.querySelector('form')!;
  const update = () => {
    const sel = read(form);
    const total = itemPrice(asset, sel, byId, ngos);
    const optSum = list.reduce((s, n) => s + ngoSurcharge(n, sel[n.id], asset), 0);
    dlg.querySelector('[data-base]')!.textContent = formatEuro(total - optSum);
    dlg.querySelector('[data-opt]')!.textContent = formatEuro(optSum);
    dlg.querySelector('[data-total]')!.textContent = formatEuro(total);
  };
  attachPreview(dlg, asset);
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
}

/** Kleine 3D-Ansicht: Modell, sonst Quader mit den Maßen. Wird erst bei Bedarf geladen. */
function attachPreview(dlg: HTMLDialogElement, asset: Asset) {
  const el = dlg.querySelector<HTMLElement>('[data-viewer]');
  if (!el) return;
  let dispose = () => {};
  dlg.addEventListener('close', () => dispose());
  void import('@/render3d/viewer').then(async (m) => {
    if (!dlg.open) return;
    el.innerHTML = '';
    const v = m.createViewer(el);
    dispose = () => v.dispose();
    const o = await import('@/render3d/origin');
    const def = asset.origin ?? o.defaultOrigin(asset.model?.frames);
    v.setOrigin((b) => o.originMatrix(def, b, asset.model?.frames), o.alignMatrix(def));
    const box = () => v.showBox(asset.dims ?? asset.model!.measured);
    if (!asset.model) return box();
    try { await v.loadGlb(await fileUrl(asset.model.glbPath)); }
    catch { box(); }
  });
}
