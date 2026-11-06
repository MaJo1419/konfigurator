import { allowedChoices, choiceKey, defaultNgoValue, findChoice, formatEuro, itemPrice, ngoSurcharge, type Asset, type Ngo, type NgoValue } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';
import { fileUrl } from '@/data/model-storage';
import { getTemplate, paramValues, type ParamValues } from '@/domain/parametric';
import { paramFieldsHtml, readParamFields, showParamRules } from './param-fields';

/**
 * Popup mit den NGO eines Assets, bei parametrischen Assets zusätzlich die änderbaren Werte.
 * Liefert die neue Auswahl über onSave.
 */
export function openNgoPopup(opts: {
  asset: Asset;
  selections: Record<string, NgoValue>;
  params?: ParamValues;
  byId: Map<string, Asset>;
  ngos: Map<string, Ngo>;
  onSave: (sel: Record<string, NgoValue>, params?: ParamValues) => Promise<void>;
}): void {
  const { asset, byId, ngos } = opts;
  const pdef = asset.parametric;
  const paramHtml = pdef ? paramFieldsHtml(pdef, paramValues(pdef, opts.params)) : '';
  const list = asset.ngoIds.map((id) => ngos.get(id)).filter((n): n is Ngo => !!n);
  const val = (n: Ngo): NgoValue => {
    const v = opts.selections[n.id];
    if (n.kind === 'choice') {
      // gespeicherte Auswahl nur übernehmen, wenn sie bei diesem Asset (noch) angeboten wird
      const c = findChoice(n, v);
      return c && allowedChoices(n, asset).includes(c) ? choiceKey(c) : defaultNgoValue(n, asset);
    }
    return v ?? defaultNgoValue(n, asset);
  };

  const field = (n: Ngo) => {
    if (n.kind === 'choice') {
      return `<label>${esc(n.name)}
        <select name="${esc(n.id)}">${allowedChoices(n, asset).map((c) => `<option value="${esc(choiceKey(c))}" ${val(n) === choiceKey(c) ? 'selected' : ''}>${esc(c.label)}${c.surcharge ? ` (+ ${formatEuro(c.surcharge)})` : ''}</option>`).join('')}</select>
      </label>`;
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
      const el = form.elements.namedItem(n.id) as HTMLInputElement | HTMLSelectElement | null;
      if (!el) continue;
      if (n.kind === 'bool') sel[n.id] = (el as HTMLInputElement).checked;
      else if (n.kind === 'number') {
        let v = Number(el.value.replace(',', '.')) || 0;
        if (n.min !== undefined) v = Math.max(n.min, v);
        if (n.max !== undefined) v = Math.min(n.max, v);
        sel[n.id] = v;
      } else sel[n.id] = el.value;
    }
    return sel;
  };

  const dlg = openDialog({
    title: `${asset.id} · ${asset.name}`,
    submitLabel: 'Übernehmen',
    body: `
      ${asset.description ? `<p class="muted">${esc(asset.description)}</p>` : ''}
      ${asset.model || asset.dims || pdef ? '<div class="viewer compact" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>' : ''}
      ${paramHtml}
      ${list.length ? list.map(field).join('') : paramHtml ? '' : '<p class="muted">Für dieses Asset sind keine Optionen hinterlegt.</p>'}
      <div class="price-box">
        <span>Grundpreis</span><span data-base></span>
        <span>Optionen</span><span data-opt></span>
        <strong>Gesamt</strong><strong data-total></strong>
      </div>`,
    onSubmit: list.length || paramHtml ? (form) => {
      const params = pdef ? readParamFields(form, pdef) : undefined;
      const err = pdef && params ? showParamRules(form, pdef, params) : null;
      if (err) fail(err);
      return opts.onSave(read(form), params);
    } : undefined,
  });

  const form = dlg.querySelector('form')!;
  const summary = dlg.querySelector<HTMLElement>('[data-param-summary]');
  const update = () => {
    const sel = read(form);
    const params = pdef ? readParamFields(form, pdef) : undefined;
    if (pdef && params) showParamRules(form, pdef, params);
    if (pdef && summary) summary.textContent = getTemplate(pdef.template)?.summary(paramValues(pdef, params)) ?? '';
    const total = itemPrice(asset, sel, byId, ngos, params);
    const optSum = list.reduce((s, n) => s + ngoSurcharge(n, sel[n.id], asset), 0);
    dlg.querySelector('[data-base]')!.textContent = formatEuro(total - optSum);
    dlg.querySelector('[data-opt]')!.textContent = formatEuro(optSum);
    dlg.querySelector('[data-total]')!.textContent = formatEuro(total);
  };
  const preview = attachPreview(dlg, asset, opts.params);
  if (pdef) {
    let timer = 0;
    const rebuild = () => { clearTimeout(timer); timer = window.setTimeout(() => preview.rebuild(readParamFields(form, pdef)), 120); };
    form.addEventListener('input', rebuild);
    form.addEventListener('change', rebuild);
  }
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
}

/**
 * Kleine 3D-Ansicht: Modell, sonst Quader mit den Maßen. Wird erst bei Bedarf geladen.
 * Parametrische Assets werden aus den Werten berechnet; rebuild() zeichnet sie mit neuen Werten.
 */
function attachPreview(dlg: HTMLDialogElement, asset: Asset, params?: ParamValues): { rebuild: (p: ParamValues) => void } {
  const el = dlg.querySelector<HTMLElement>('[data-viewer]');
  let rebuild: (p: ParamValues) => void = () => {};
  if (!el) return { rebuild: (p) => rebuild(p) };
  let dispose = () => {};
  dlg.addEventListener('close', () => dispose());
  void import('@/render3d/viewer').then(async (m) => {
    if (!dlg.open) return;
    el.innerHTML = '';
    const v = m.createViewer(el);
    dispose = () => v.dispose();
    if (asset.parametric) {
      const [{ buildParametric }, three, { loadGlbParts }, { fileUrl }, { vorlageFileIds }] = await Promise.all([
        import('@/render3d/parametric'), import('three'), import('@/render3d/glb-parts'), import('@/data/model-storage'), import('@/domain/templates'),
      ]);
      const def = asset.parametric;
      await loadGlbParts(vorlageFileIds(def.template), fileUrl);
      if (!dlg.open) return;
      v.setOrigin(() => new three.Matrix4());
      v.showObject(buildParametric(def, params));
      rebuild = (p) => v.showObject(buildParametric(def, p), true);
      return;
    }
    const o = await import('@/render3d/origin');
    const def = asset.origin ?? o.defaultOrigin(asset.model?.frames);
    v.setOrigin((b) => o.originMatrix(def, b, asset.model?.frames), o.alignMatrix(def));
    const box = () => v.showBox(asset.dims ?? asset.model!.measured);
    if (!asset.model) return box();
    try { await v.loadGlb(await fileUrl(asset.model.glbPath)); }
    catch { box(); }
  });
  return { rebuild: (p) => rebuild(p) };
}
