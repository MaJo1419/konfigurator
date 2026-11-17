import { formatEuro, type Asset, type Part } from '@/domain/catalog';
import { FAMILIES, PA_FAMILY_ID, familyOf, genDerive, genFamily, genValues, newAssetGen, paramDefault, paramLimits, partValue, type AssetGen, type GenParamCfg, type GenParamDef } from '@/domain/generators';
import { paPrices, type PaDef } from '@/domain/generators/pa';
import { bindPaEditor, paEditorHtml } from './pa-editor';
import { readPriceFormulas } from './price-formulas';
import { esc, num } from '@/ui/dom';

/**
 * 0.102 Asset-Seite, Reiter „Bauart“: 3D-Modell (wie bisher) oder Generator (parametrisches Bauteil).
 * Beim Generator: je Wert Standard, Grenzen, Raster und ob er im Konfigurator einstellbar ist; Preise je Baustein.
 * Der Grundpreis ist der Preis im Reiter „Allgemein“.
 */
export function genTabHtml(a: Asset): string {
  return `<fieldset>
    <legend>Bauart</legend>
    <label>Wie entsteht das 3D?
      <select name="gen-family" data-gen-family>
        <option value="">3D-Modell (hochgeladen) bzw. Quader</option>
        <option value="${PA_FAMILY_ID}" ${a.gen?.family === PA_FAMILY_ID ? 'selected' : ''}>Eigene PA (Variablen und Elemente)</option>
        ${/* 0.198 (Basti): feste Generatoren nicht mehr wählbar – nur noch sichtbar, wenn ein Asset schon einen nutzt */
        FAMILIES.filter((f) => a.gen?.family === f.id).map((f) => `<option value="${esc(f.id)}" selected>Generator: ${esc(f.code)} – ${esc(f.name)}</option>`).join('')}
      </select></label>
    <p class="muted small">Bei der eigenen PA baut die App das 3D aus den Maßen, die man im Konfigurator je Position einstellt. Die nachfolgenden Maschinen rücken bei Längenänderung automatisch nach. Nullpunkt, Einfügepunkt und Anschlusspunkte legst du wie gewohnt fest; die automatischen Punkte und der Einfügepunkt wandern mit den Maßen mit.</p>
  </fieldset>
  <div data-gen-body>${a.gen && familyOf(a.gen) ? bodyHtml(a.gen) : ''}</div>`;
}

const emptyPa = (): AssetGen => ({ family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa: { vars: [], elements: [] } });

/** 0.105: eigene PA – Editor statt fester Tabelle */
function paBodyHtml(cfg: AssetGen): string {
  return `${paEditorHtml(cfg.pa ?? { vars: [], elements: [] })}
  <fieldset>
    <legend>Außenmaße und Preis</legend>
    <p class="small" data-gen-summary></p>
    <p class="small warn-text" data-gen-warn role="status"></p>
    <p class="muted small">Preis = Grundpreis im Reiter „Allgemein“ plus die Preise je Stück der Elemente (nur sichtbare zählen) plus die Preisformeln aus dem Reiter „Allgemein“.</p>
    <p class="small" data-gen-price></p>
  </fieldset>`;
}

function bodyHtml(cfg: AssetGen): string {
  if (cfg.family === PA_FAMILY_ID) return paBodyHtml(cfg);
  const fam = genFamily(cfg.family)!;
  const row = (p: GenParamDef) => {
    const c = cfg.params?.[p.key];
    const on = c?.editable !== false;
    const k = esc(p.key);
    const edit = `<td class="c"><input type="checkbox" name="gp-${k}-edit" ${on ? 'checked' : ''} aria-label="${esc(p.label)} im Konfigurator einstellbar" /></td>`;
    if (p.kind === 'choice') {
      const d = paramDefault(p, c);
      return `<tr${on ? '' : ' class="off"'} data-gp="${k}"><td>${esc(p.label)}</td>
        <td colspan="4"><select name="gp-${k}-default" aria-label="Standard ${esc(p.label)}">${p.options.map((o) => `<option value="${esc(o.id)}" ${o.id === d ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></td>${edit}</tr>`;
    }
    const l = paramLimits(p, c);
    const inp = (f: string, v: number, label: string) => `<td><input name="gp-${k}-${f}" type="number" inputmode="decimal" step="any" value="${v}" aria-label="${label} ${esc(p.label)}" /></td>`;
    return `<tr${on ? '' : ' class="off"'} data-gp="${k}" title="${esc(p.hint ?? '')}"><td>${esc(p.label)}${p.unit ? ` <span class="muted">(${esc(p.unit)})</span>` : ''}</td>
      ${inp('default', Number(paramDefault(p, c)), 'Standard')}${inp('min', l.min, 'Kleinster Wert')}${inp('max', l.max, 'Größter Wert')}${inp('step', l.step, 'Raster')}${edit}</tr>`;
  };
  const parts = fam.parts ?? [];
  return `${parts.length ? `<fieldset>
    <legend>Aufbau – ${esc(fam.code)} ${esc(fam.name)}</legend>
    <p class="muted small">Gilt fest für diese Maschine. Eine andere Variante (z. B. mit doppelkonischen Rollen) legst du als eigene Maschine mit eigenem Namen an.</p>
    <div class="grid2">${parts.map((p) => `<label>${esc(p.label)}<select name="gpt-${esc(p.key)}">${p.options.map((o) => `<option value="${esc(o.id)}" ${o.id === partValue(p, cfg) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`).join('')}</div>
  </fieldset>` : ''}
  <fieldset>
    <legend>Maße – ${esc(fam.code)} ${esc(fam.name)}</legend>
    <p class="muted small">Standard = Wert beim Platzieren. Ohne Haken „einstellbar“ gilt immer der Standard.</p>
    <div class="table-scroll"><table class="gen-table">
      <thead><tr><th>Wert</th><th>Standard</th><th>Min</th><th>Max</th><th>Raster</th><th>einstellbar</th></tr></thead>
      <tbody>${fam.params.map(row).join('')}</tbody>
    </table></div>
    <p class="small" data-gen-summary></p>
    <p class="small warn-text" data-gen-warn role="status"></p>
  </fieldset>
  <fieldset>
    <legend>Preis</legend>
    <p class="muted small">Grundpreis = Preis im Reiter „Allgemein“. Dazu kommen diese Bausteine, gezählt nach den Maßen der Position.</p>
    <div class="grid2">${fam.prices.map((pr) => `<label>Preis ${esc(pr.label)} (€)<input name="gpr-${esc(pr.key)}" type="number" inputmode="decimal" step="any" value="${Number(cfg.prices?.[pr.key]) || 0}" /></label>`).join('')}</div>
    <p class="small" data-gen-price></p>
  </fieldset>`;
}

/** Einstellung aus dem Formular; null = Bauart 3D-Modell */
export function readGen(form: HTMLFormElement): AssetGen | null {
  const d = new FormData(form);
  const id = String(d.get('gen-family') ?? '');
  if (id === PA_FAMILY_ID) {
    const raw = d.get('pa-json');
    let pa: PaDef = { vars: [], elements: [] };
    try { if (raw) pa = JSON.parse(String(raw)) as PaDef; } catch { /* leer lassen */ }
    // 0.116: Preisformeln stehen im Reiter „Allgemein“
    const pf = readPriceFormulas(form);
    if (pf) { pa = { ...pa }; if (pf.length) pa.priceF = pf; else delete pa.priceF; }
    return { ...emptyPa(), pa, prices: paPrices(pa) };
  }
  const fam = genFamily(id);
  if (!fam) return null;
  const cfg = newAssetGen(fam);
  for (const p of fam.params) {
    const k = p.key;
    if (d.get(`gp-${k}-default`) === null) continue; // Tabelle noch nicht gezeigt
    const c: GenParamCfg = { editable: d.get(`gp-${k}-edit`) !== null };
    if (p.kind === 'choice') c.default = String(d.get(`gp-${k}-default`));
    else {
      const v = (f: string) => { const raw = String(d.get(`gp-${k}-${f}`) ?? '').trim(); return raw === '' ? undefined : num(raw); };
      const min = v('min'), max = v('max'), step = v('step'), def = v('default');
      if (min !== undefined) c.min = min;
      if (max !== undefined) c.max = max;
      if (step !== undefined && step > 0) c.step = step;
      if (def !== undefined) c.default = def;
    }
    cfg.params[k] = c;
  }
  for (const p of fam.parts ?? []) {
    const v = d.get(`gpt-${p.key}`);
    if (v !== null) cfg.parts![p.key] = String(v);
  }
  for (const pr of fam.prices) cfg.prices[pr.key] = num(d.get(`gpr-${pr.key}`));
  return cfg;
}

/**
 * Verhalten: Familie wechseln zeigt deren Tabelle, jede Änderung aktualisiert Beschreibung, Preis und 3D (onChange).
 */
/** 0.105: gewähltes Element im PA-Editor (für die Hervorhebung in 3D) */
export const paSelected = (form: HTMLFormElement): string | undefined => form.querySelector<HTMLInputElement>('[data-pa-json]')?.dataset.selected || undefined;

export function bindGen(form: HTMLFormElement, asset: Asset, onChange: (keepView?: boolean) => void, parts?: () => Part[]): void {
  const sel = form.querySelector<HTMLSelectElement>('[data-gen-family]');
  const body = form.querySelector<HTMLElement>('[data-gen-body]');
  if (!sel || !body) return;
  const info = () => {
    const cfg = readGen(form);
    const d = cfg ? genDerive(cfg, genValues(cfg), { wwSeite: asset.wwSeite }) : null;
    const sum = body.querySelector('[data-gen-summary]');
    if (!cfg || !d || !sum) return;
    sum.textContent = `Standard: ${d.summary}`;
    body.querySelector('[data-gen-warn]')!.textContent = d.warnings.join(' ');
    const fam = familyOf(cfg)!;
    const base = num(form.querySelector<HTMLInputElement>('[name="price"]')?.value ?? '');
    const extra = fam.prices.reduce((s, pr) => s + (d.counts[pr.key] ?? 0) * (cfg.prices[pr.key] || 0), 0);
    // 0.116: Preisformeln mit Bezeichnung und Betrag
    const part = (pr: (typeof fam.prices)[number]) => (pr.formula
      ? `${pr.label} ${formatEuro(d.counts[pr.key] ?? 0)}`
      : `${d.counts[pr.key] ?? 0} × ${pr.label.replace(/^je\s+/i, '')}`);
    body.querySelector('[data-gen-price]')!.textContent = !fam.prices.length ? `Mit Standardmaßen: ${formatEuro(base)} Grundpreis` : `Mit Standardmaßen: ${formatEuro(base)} Grundpreis + ${fam.prices.map(part).join(' + ')} = ${formatEuro(base + extra)}`;
  };
  const isPa = () => sel.value === PA_FAMILY_ID;
  const bindPa = () => {
    if (isPa()) bindPaEditor(body, { selected: () => onChange(true), values: (pa) => genValues({ ...emptyPa(), pa }), parts });
  };
  sel.addEventListener('change', () => {
    const fam = isPa() ? familyOf(emptyPa()) : genFamily(sel.value);
    body.innerHTML = !fam ? '' : asset.gen?.family === sel.value ? bodyHtml(asset.gen) : isPa() ? bodyHtml(emptyPa()) : bodyHtml(newAssetGen(fam));
    bindPa();
    // Nullpunkt: beim Generator dessen Ursprung (Einlaufkante, Mitte, Boden), solange keiner gespeichert ist
    const origin = form.querySelector<HTMLSelectElement>('[name="origin-preset"]');
    const cad = origin?.querySelector<HTMLOptionElement>('option[value="cad"]');
    if (cad) cad.textContent = fam ? 'Ursprung des Generators (Einlaufkante, Mitte, Boden)' : 'Ursprung aus Solid Edge';
    if (origin && !asset.origin) {
      origin.value = fam ? 'cad' : asset.model?.frames?.some((f) => f.name.trim().toLowerCase() === 'basis') ? 'ins' : 'unten-mitte';
      origin.dispatchEvent(new Event('change', { bubbles: true }));
    }
    info();
    onChange();
  });
  let t = 0;
  form.addEventListener('input', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('[data-gen-body]')) { clearTimeout(t); t = window.setTimeout(() => onChange(isPa()), 150); }
    if (el.closest('[data-gen-body]') || el.closest('[data-pf]') || el.getAttribute('name') === 'price') info();
  });
  body.addEventListener('change', (e) => {
    const cb = e.target as HTMLInputElement;
    if (cb.name?.endsWith('-edit')) cb.closest('tr')?.classList.toggle('off', !cb.checked);
    if (cb.tagName === 'SELECT' && !isPa()) onChange();
  });
  bindPa();
  info();
}
