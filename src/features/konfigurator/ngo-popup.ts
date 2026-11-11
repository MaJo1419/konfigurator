import { allowedChoices, choiceKey, defaultChoice, defaultNgoValue, kennung, formatEuro, itemPrice, ngoSurcharge, selectedChoice, type Asset, type ItemNgo, type ProjectItem, type Ngo, type NgoSet, type NgoValue } from '@/domain/catalog';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';
import { fileUrl } from '@/data/model-storage';

/**
 * Popup mit den NGO einer Position. Liefert die neue Auswahl über onSave.
 * 0.087: Die Position hat eine eigene Kopie der NGO (beim Platzieren aus dem Katalog übernommen);
 * Preise und Texte lassen sich hier nur für diese Position ändern (✎), ↻ holt den Stand aus dem Katalog.
 */
export function openNgoPopup(opts: {
  asset: Asset;
  selections: Record<string, NgoValue>;
  byId: Map<string, Asset>;
  set: NgoSet;
  /** eigene Kopie der Position; fehlt = ältere Position, NGO kommen live aus dem Katalog */
  copy?: ItemNgo;
  onSave: (sel: Record<string, NgoValue>, copy?: ItemNgo) => Promise<void>;
  onRefresh: () => void;
  /** 0.102: Position (für den Preis eines parametrischen Bauteils mit ihren Maßen) */
  item?: Pick<ProjectItem, 'gen'>;
}): void {
  const { byId, set } = opts;
  const { ngos, owner: asset } = set;
  const asset0 = opts.asset;
  const list = asset.ngoIds.map((id) => ngos.get(id))
    .filter((n): n is Ngo => !!n && (n.kind !== 'choice' || allowedChoices(n, asset).length > 0));
  /** Preise/Texte dieser Position: eigene Werte aus den Eingabefeldern (nur im Anpassen-Modus) */
  const editedList = (form: HTMLFormElement): Ngo[] => list.map((n) => {
    const v = (key: string) => form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-edit="${CSS.escape(key)}"]`)?.value;
    const price = (key: string, old: number) => { const x = v(key); return x === undefined ? old : Number(x.replace(',', '.')) || 0; };
    if (n.kind === 'choice') {
      return { ...n, choices: allowedChoices(n, asset).map((c) => {
        const k = `${n.id}|${choiceKey(c)}`;
        const label = v(`${k}|label`)?.trim();
        return { ...c, id: choiceKey(c), label: label || c.label, surcharge: price(`${k}|price`, c.surcharge) };
      }) };
    }
    if (n.kind === 'bool') return { ...n, surcharge: price(`${n.id}|price`, n.surcharge) };
    return { ...n, unitPrice: price(`${n.id}|price`, n.unitPrice) };
  });
  let editing = false;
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
        ${allowedChoices(n, asset).map((c) => {
          const k = `${n.id}|${choiceKey(c)}`;
          return `<label class="ngo-opt">
          <input type="radio" name="${esc(n.id)}" value="${esc(choiceKey(c))}" ${val(n) === choiceKey(c) ? 'checked' : ''} />
          <span class="ngo-label grow"><span class="ngo-view">${esc(c.label)}${c === std ? ' <span class="badge">Standard</span>' : ''}</span>
            <textarea class="ngo-edit" rows="2" data-edit="${esc(k)}|label" aria-label="Bezeichnung für diese Position">${esc(c.label)}</textarea></span>
          <span class="right"><span class="ngo-view">${c.surcharge ? `+ ${formatEuro(c.surcharge)}` : formatEuro(0)}</span>
            <input class="ngo-edit ngo-price" type="number" inputmode="decimal" step="any" data-edit="${esc(k)}|price" value="${c.surcharge || 0}" aria-label="Preis in € für diese Position" /></span>
        </label>`;
        }).join('')}
      </fieldset>`;
    }
    if (n.kind === 'bool') {
      return `<label class="check big"><input type="checkbox" name="${esc(n.id)}" ${val(n) === true ? 'checked' : ''} /> ${esc(n.name)} <span class="muted ngo-view">(+ ${formatEuro(n.surcharge)})</span>
        <input class="ngo-edit ngo-price" type="number" inputmode="decimal" step="any" data-edit="${esc(n.id)}|price" value="${n.surcharge || 0}" aria-label="Aufpreis in € für diese Position" /></label>`;
    }
    return `<label>${esc(n.name)}${n.unit ? ` (${esc(n.unit)})` : ''} <span class="muted small ngo-view">${formatEuro(n.unitPrice)} je ${esc(n.unit || 'Stück')}</span>
      <span class="ngo-edit small">Preis je ${esc(n.unit || 'Stück')} in € <input class="ngo-price" type="number" inputmode="decimal" step="any" data-edit="${esc(n.id)}|price" value="${n.unitPrice || 0}" /></span>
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
    title: kennung(asset0),
    submitLabel: 'Übernehmen',
    body: `
      ${asset0.description ? `<p class="muted">${esc(asset0.description)}</p>` : ''}
      ${asset0.model || asset0.dims ? '<div class="viewer compact" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>' : ''}
      <div class="ngo-copy-bar">
        <span class="muted small grow">${opts.copy ? `Optionen dieser Position, übernommen am ${new Date(opts.copy.at).toLocaleDateString('de-DE')}. Änderungen im Katalog wirken hier erst nach ↻.` : 'Optionen wie im Katalog.'}</span>
        ${list.length ? '<button type="button" class="btn small" data-ngo-editmode aria-pressed="false" title="Preise und Texte nur für diese Position ändern">✎ Anpassen</button>' : ''}
        <button type="button" class="btn small" data-ngo-refresh title="Optionen neu aus dem Katalog übernehmen (eigene Anpassungen dieser Position gehen verloren)">↻ Aus Katalog</button>
      </div>
      ${list.length ? list.map(field).join('') : '<p class="muted">Für dieses Asset sind keine Optionen hinterlegt.</p>'}
      <div class="price-box">
        <span>Grundpreis</span><span data-base></span>
        <span>Optionen</span><span data-opt></span>
        <strong>Gesamt</strong><strong data-total></strong>
      </div>`,
    onSubmit: list.length ? (form) => opts.onSave(read(form), editing || !opts.copy ? copyOf(form) : undefined) : undefined,
  });
  /** eigene Kopie der Position mit den Werten aus dem Fenster */
  const copyOf = (form: HTMLFormElement): ItemNgo => ({
    ngos: JSON.parse(JSON.stringify(editing ? editedList(form) : list.map((n) => (n.kind === 'choice' ? { ...n, choices: allowedChoices(n, asset).map((c) => ({ ...c, id: choiceKey(c) })) } : n)))) as Ngo[],
    defaults: Object.fromEntries(list.flatMap((n) => {
      if (n.kind !== 'choice') return [];
      const d = defaultChoice(n, asset);
      return d ? [[n.id, choiceKey(d)]] : [];
    })),
    at: opts.copy?.at ?? Date.now(),
  });

  const form = dlg.querySelector('form')!;
  form.classList.add('ngo-popup');
  const editBtn = dlg.querySelector<HTMLButtonElement>('[data-ngo-editmode]');
  editBtn?.addEventListener('click', () => {
    editing = !editing;
    form.classList.toggle('editing', editing);
    editBtn.setAttribute('aria-pressed', String(editing));
    editBtn.textContent = editing ? '✎ Anpassen (an)' : '✎ Anpassen';
    update();
  });
  dlg.querySelector('[data-ngo-refresh]')!.addEventListener('click', () => {
    if (opts.copy && !confirm('Optionen dieser Position neu aus dem Katalog übernehmen? Eigene Preise und Texte dieser Position gehen verloren.')) return;
    dlg.close();
    opts.onRefresh();
  });
  const update = () => {
    const sel = read(form);
    const cur = editing ? editedList(form) : list;
    const curSet: NgoSet = { ngos: new Map(cur.map((n) => [n.id, n])), owner: asset };
    const total = itemPrice(asset0, sel, byId, curSet, opts.item);
    const optSum = cur.reduce((s, n) => s + ngoSurcharge(n, sel[n.id], asset), 0);
    dlg.querySelector('[data-base]')!.textContent = formatEuro(total - optSum);
    dlg.querySelector('[data-opt]')!.textContent = formatEuro(optSum);
    dlg.querySelector('[data-total]')!.textContent = formatEuro(total);
  };
  attachPreview(dlg, asset0);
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
    const def = asset.origin ?? o.defaultOrigin(asset.model?.frames, !!asset.gen);
    v.setOrigin((b) => o.originMatrix(def, b, asset.model?.frames), o.alignMatrix(def));
    const box = () => v.showBox(asset.dims ?? asset.model!.measured);
    if (!asset.model) return box();
    try { await v.loadGlb(await fileUrl(asset.model.glbPath)); }
    catch { box(); }
  });
}
