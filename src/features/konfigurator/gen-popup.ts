import { basePrice, formatEuro, kennung, type Asset, type ProjectItem } from '@/domain/catalog';
import { angleToHeight, heightToAngle } from '@/domain/generators/pa';
import { cleanValue, familyOf, genDerive, genOf, paramLimits, partsText, type AssetGen, type GenValues } from '@/domain/generators';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/**
 * 0.102: Maße eines parametrischen Bauteils (z. B. Rollentransporteur Ar) für eine Position einstellen.
 * Zeigt live Länge, Preis und eine kleine 3D-Ansicht. Die Grenzen und Preise kommen aus der Kopie der Position
 * (beim Platzieren aus dem Katalog übernommen); ↻ holt den aktuellen Stand.
 */
export function openGenPopup(opts: {
  asset: Asset;
  item: ProjectItem;
  byId: Map<string, Asset>;
  onSave: (values: GenValues) => void;
  onRefresh: () => void;
  /** 0.108: Vorgänger in der Kette (wenn parametrisch) – sein Winkel kann übernommen werden */
  prev?: { cfg: AssetGen; values: GenValues; name: string };
}): void {
  const { asset, item } = opts;
  const g = genOf(asset, item)!;
  const fam = familyOf(g.cfg)!;
  const ctx = { wwSeite: asset.wwSeite };
  const isFixed = (p: (typeof fam.params)[number]) => g.cfg.params?.[p.key]?.editable === false || (p.kind === 'number' && p.editable === false);
  const editable = fam.params.filter((p) => !isFixed(p));
  const fixed = fam.params.filter(isFixed);

  const field = (p: (typeof fam.params)[number]) => {
    const v = g.values[p.key];
    const hint = p.hint ? ` title="${esc(p.hint)}"` : '';
    if (p.kind === 'choice') {
      return `<label${hint}>${esc(p.label)}<select name="${esc(p.key)}">${p.options.map((o) => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`;
    }
    // 0.106: Option ja/nein einer eigenen PA
    if (p.toggle) return `<label class="check gen-toggle"${hint}><input type="checkbox" name="${esc(p.key)}" ${Number(v) >= 0.5 ? 'checked' : ''} /> ${esc(p.label)}</label>`;
    const l = paramLimits(p, g.cfg.params?.[p.key]);
    const range = l.min === l.max ? '' : `${l.min.toLocaleString('de-DE')} – ${l.max.toLocaleString('de-DE')}`;
    // 0.108: Winkel – in Grad oder als Höhenunterschied in mm, das andere Feld rechnet mit
    if (p.angleLen) {
      return `<div class="gen-angle" data-angle="${esc(p.key)}">
        <label${hint}>${esc(p.label)} (°)
          <input name="${esc(p.key)}" type="number" inputmode="decimal" min="${l.min}" max="${l.max}" step="any" value="${esc(v)}" />
          ${range ? `<span class="muted small">${range}°</span>` : ''}</label>
        <label>oder Höhenunterschied (mm)
          <input data-angle-mm="${esc(p.key)}" type="number" inputmode="decimal" step="any" value="${r1(angleToHeight(Number(v) || 0, p.angleLen(g.values)))}" />
          <span class="muted small" data-angle-len></span></label>
        ${prevAngle(p.label) !== null ? `<button type="button" class="btn small" data-angle-prev="${esc(p.key)}">Neigung vom Vorgänger übernehmen (${prevText(p.label)})</button>` : ''}
      </div>`;
    }
    return `<label${hint}>${esc(p.label)}${p.unit ? ` (${esc(p.unit)})` : ''}
      <input name="${esc(p.key)}" type="number" inputmode="decimal" min="${l.min}" max="${l.max}" step="${l.step}" value="${esc(v)}" />
      ${range ? `<span class="muted small">${range}</span>` : ''}</label>`;
  };
  const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
  // 0.108: Winkel des Vorgängers – gleichnamige Winkel-Variable, sonst seine erste Winkel-Variable
  const prevAngle = (label: string): number | null => {
    const vars = opts.prev?.cfg.pa?.vars.filter((v) => v.angle && !v.toggle) ?? [];
    const v = vars.find((x) => x.name.trim().toLowerCase() === label.trim().toLowerCase()) ?? vars[0];
    const x = v ? Number(opts.prev!.values[v.id]) : NaN;
    return Number.isFinite(x) ? x : null;
  };
  const prevText = (label: string) => `${opts.prev!.name}: ${(prevAngle(label) ?? 0).toLocaleString('de-DE')}°`;
  const fixedText = (p: (typeof fam.params)[number]) => {
    const v = g.values[p.key];
    const shown = p.kind === 'choice' ? p.options.find((o) => o.id === v)?.label ?? String(v) : p.toggle ? (Number(v) >= 0.5 ? 'ja' : 'nein')
      : `${Number(v).toLocaleString('de-DE')}${p.unit ? ` ${p.unit}` : ''}${p.kind === 'number' && p.angleLen ? ` (${r1(angleToHeight(Number(v) || 0, p.angleLen(g.values))).toLocaleString('de-DE')} mm Höhe)` : ''}`;
    return `${esc(p.label)}: ${esc(shown)}`;
  };

  const dlg = openDialog({
    title: `${kennung(asset)} · Maße`,
    submitLabel: 'Übernehmen',
    body: `
      <div class="viewer compact" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>
      <div class="ngo-copy-bar">
        <span class="muted small grow">${item.gen ? `Einstellungen dieser Position, übernommen am ${new Date(item.gen.at).toLocaleDateString('de-DE')}. Änderungen im Katalog wirken hier erst nach ↻.` : 'Einstellungen wie im Katalog.'}</span>
        <button type="button" class="btn small" data-gen-refresh title="Grenzen und Preise neu aus dem Katalog übernehmen (die Maße bleiben, soweit sie passen)">↻ Aus Katalog</button>
      </div>
      <div class="grid2 gen-fields">${editable.map(field).join('')}</div>
      ${fixed.length ? `<p class="muted small">Fest: ${fixed.map(fixedText).join(' · ')}</p>` : ''}
      ${partsText(g.cfg, true) ? `<p class="muted small">Aufbau: ${esc(partsText(g.cfg, true))}</p>` : ''}
      <p class="small" data-gen-summary></p>
      <p class="small warn-text" data-gen-warn role="status"></p>
      <div class="price-box" data-gen-prices></div>
      <p class="muted small">Die nachfolgenden Maschinen rücken beim Übernehmen automatisch nach.</p>`,
    onSubmit: (form) => opts.onSave(read(form)),
  });
  const form = dlg.querySelector('form')!;
  form.classList.add('ngo-popup');

  const read = (f: HTMLFormElement): GenValues => {
    const out: GenValues = { ...g.values };
    for (const p of editable) {
      const el = f.elements.namedItem(p.key) as HTMLInputElement | HTMLSelectElement | null;
      if (el) out[p.key] = cleanValue(p, el instanceof HTMLInputElement && el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value, g.cfg.params?.[p.key]);
    }
    return out;
  };

  // 0.108: Winkel ↔ Höhe in mm (Bezugslänge kann selbst eine Variable sein, z. B. die Länge)
  const angleParams = editable.filter((p) => p.kind === 'number' && p.angleLen);
  const syncAngles = (from?: HTMLInputElement) => {
    for (const p of angleParams) {
      if (p.kind !== 'number' || !p.angleLen) continue;
      const deg = form.elements.namedItem(p.key) as HTMLInputElement | null;
      const mm = form.querySelector<HTMLInputElement>(`[data-angle-mm="${CSS.escape(p.key)}"]`);
      if (!deg || !mm) continue;
      const L = p.angleLen(read(form));
      if (from === mm) {
        const h = Number(mm.value.replace(',', '.'));
        if (Number.isFinite(h)) deg.value = String(Math.round(heightToAngle(h, L) * 1000) / 1000);
      } else {
        const d = Number(deg.value.replace(',', '.'));
        if (Number.isFinite(d)) mm.value = String(r1(angleToHeight(d, L)));
      }
      const info = mm.parentElement?.querySelector<HTMLElement>('[data-angle-len]');
      if (info) info.textContent = `bezogen auf ${r1(L).toLocaleString('de-DE')} mm${Math.abs(Number(mm.value)) > L ? ' – höher als die Länge geht nicht' : ''}`;
    }
  };

  let preview: ((v: GenValues) => void) | null = null;
  const update = (e?: Event) => {
    syncAngles(e?.target instanceof HTMLInputElement ? e.target : undefined);
    const values = read(form);
    const d = genDerive(g.cfg, values, ctx);
    if (!d) return;
    dlg.querySelector('[data-gen-summary]')!.textContent = d.summary;
    dlg.querySelector('[data-gen-warn]')!.textContent = d.warnings.join(' ');
    const base = basePrice(asset, opts.byId);
    let total = base;
    const rows = fam.prices.map((pr) => {
      const qty = d.counts[pr.key] ?? 0;
      const each = Number(g.cfg.prices?.[pr.key]) || 0;
      total += qty * each;
      if (pr.formula) return `<span>${esc(pr.label)}</span><span>${formatEuro(qty * each)}</span>`; // 0.116 Preisformel
      return `<span>${qty.toLocaleString('de-DE')} × ${esc(pr.label.replace(/^je\s+/i, ''))} à ${formatEuro(each)}</span><span>${formatEuro(qty * each)}</span>`;
    }).join('');
    dlg.querySelector('[data-gen-prices]')!.innerHTML = `<span>Grundpreis</span><span>${formatEuro(base)}</span>${rows}<strong>Maschine</strong><strong>${formatEuro(total)}</strong>`;
    preview?.(values);
  };
  dlg.querySelector('[data-gen-refresh]')!.addEventListener('click', () => { dlg.close(); dlg.remove(); opts.onRefresh(); });
  form.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-angle-prev]');
    const p = b && editable.find((x) => x.key === b.dataset.anglePrev);
    const deg = p ? form.elements.namedItem(p.key) as HTMLInputElement | null : null;
    const x = p ? prevAngle(p.label) : null;
    if (!p || !deg || x === null) return;
    e.preventDefault();
    deg.value = String(cleanValue(p, x, g.cfg.params?.[p.key]));
    update();
  });
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  // Eingaben beim Verlassen auf Grenzen und Raster bringen, damit man sieht, was gilt
  form.addEventListener('focusout', (e) => {
    const el = e.target as HTMLInputElement;
    const p = el.type === 'checkbox' ? undefined : editable.find((x) => x.key === el.name && x.kind === 'number');
    if (p) el.value = String(cleanValue(p, el.value, g.cfg.params?.[p.key]));
    // Höhe nach dem Verlassen auf den tatsächlich geltenden Winkel bringen (Grenzen, Raster)
    const ap = el.dataset.angleMm !== undefined ? editable.find((x) => x.key === el.dataset.angleMm) : undefined;
    const deg = ap ? form.elements.namedItem(ap.key) as HTMLInputElement | null : null;
    if (ap && deg) deg.value = String(cleanValue(ap, deg.value, g.cfg.params?.[ap.key]));
    if (p || ap) syncAngles();
  });

  // kleine 3D-Ansicht, wird bei jeder Änderung neu aufgebaut
  const el = dlg.querySelector<HTMLElement>('[data-viewer]')!;
  let dispose = () => {};
  dlg.addEventListener('close', () => dispose());
  void Promise.all([import('@/render3d/viewer'), import('@/render3d/generators')]).then(([m, gens]) => {
    if (!dlg.isConnected) return;
    el.innerHTML = '';
    const v = m.createViewer(el);
    dispose = () => v.dispose();
    let timer = 0;
    preview = (values) => {
      clearTimeout(timer);
      timer = window.setTimeout(async () => {
        await gens.preloadGenerated(g.cfg);
        const o = gens.buildGenerated(g.cfg, values, ctx);
        if (o && dlg.isConnected) v.showObject(o, true);
      }, 80);
    };
    preview(read(form));
  });
  update();
}
