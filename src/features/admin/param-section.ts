import type { Asset, Dims } from '@/domain/catalog';
import { formatEuro } from '@/domain/catalog';
import {
  cleanValue, getTemplate, paramDocks, paramPrice, paramValues, templateList,
  type ParametricDef, type ParamSpec, type ParamTemplate, type ParamValues,
} from '@/domain/parametric';
import { fail } from '@/ui/dialog';
import { esc, num } from '@/ui/dom';

/** Auswahl der Quelle beim Anlegen eines Assets */
export function sourceSelectHtml(): string {
  return `<label>Quelle des 3D-Modells
    <select name="source">
      <option value="">3D-Datei (GLB/STEP) oder einfacher Quader</option>
      ${templateList().map((t) => `<option value="${esc(t.id)}">Parametrisch: ${esc(t.name)}${t.fromDb ? ' (Vorlage)' : ''}</option>`).join('')}
    </select></label>
    <p class="muted small" data-source-hint hidden>Das 3D-Modell wird aus einstellbaren Werten berechnet (Reiter „Parameter“ nach dem Anlegen). Es braucht keinen Speicher.</p>`;
}

const step = (p: ParamSpec) => (p.kind === 'int' ? '1' : 'any');

/** Reiter „Parameter“ der Asset-Seite */
export function paramTabHtml(a: Asset): string {
  const def = a.parametric!;
  const t = getTemplate(def.template);
  if (!t) return `<p class="err">Unbekannte Vorlage „${esc(def.template)}“.</p>`;
  const free = new Set(def.free);
  const row = (p: ParamSpec) => {
    const v = def.values[p.key] ?? p.default;
    const r = def.ranges[p.key];
    let input = '';
    if (p.kind === 'bool') input = `<label class="check"><input type="checkbox" name="p-${p.key}" ${v === true ? 'checked' : ''} /> ein</label>`;
    else if (p.kind === 'choice') input = `<select name="p-${p.key}" aria-label="${esc(p.label)}">${p.choices!.map((c) => `<option value="${esc(c.value)}" ${c.value === v ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`;
    else input = `<input name="p-${p.key}" type="number" inputmode="decimal" step="${step(p)}" min="${p.min ?? ''}" max="${p.max ?? ''}" value="${esc(v)}" aria-label="${esc(p.label)}" />`;
    const numeric = p.kind === 'int' || p.kind === 'mm';
    const lim = (k: 'min' | 'max') => numeric
      ? `<input name="p${k}-${p.key}" type="number" inputmode="decimal" step="${step(p)}" value="${esc(r?.[k] ?? p[k] ?? '')}" aria-label="${esc(p.label)} ${k === 'min' ? 'von' : 'bis'}" />`
      : '<span></span>';
    return `${p.group ? `<div class="param-group">${esc(p.group)}</div>` : ''}
      <div class="param-name">${esc(p.label)}${p.kind === 'mm' ? ' <span class="muted">(mm)</span>' : ''}${p.hint ? `<br /><span class="muted small">${esc(p.hint)}</span>` : ''}</div>
      ${input}${lim('min')}${lim('max')}
      <input type="checkbox" name="pfree" value="${p.key}" ${free.has(p.key) ? 'checked' : ''} title="Im Konfigurator änderbar" aria-label="${esc(p.label)} im Konfigurator änderbar" />`;
  };
  return `<fieldset>
      <legend>${esc(t.name)}: Werte</legend>
      <p class="muted small"><strong>Standard</strong> ist der Wert dieses Assets. <strong>Von/bis</strong> begrenzt, was im Konfigurator eingestellt werden darf. Mit dem Häkchen <strong>Konf.</strong> darf der Wert im Konfigurator geändert werden.</p>
      <div class="param-grid">
        <span class="param-head">Wert</span><span class="param-head">Standard</span><span class="param-head">von</span><span class="param-head">bis</span><span class="param-head" title="Im Konfigurator änderbar">Konf.</span>
        ${t.params.map(row).join('')}
      </div>
    </fieldset>
    <fieldset>
      <legend>Preis</legend>
      ${t.prices.length ? `<p class="muted small">${t.fromDb ? 'Preis = Grundpreis (Reiter „Allgemein“) + Preisformel der Vorlage. Die Preisformel rechnet mit diesen Preisen:' : `Preis = Grundpreis (Reiter „Allgemein“) ${t.prices.map((p) => `+ ${esc(p.label)}`).join(' ')} × Menge.`}</p>
      <div class="grid2">${t.prices.map((p) => `<label>${esc(p.label)} in €
        <input name="pprice-${p.key}" type="number" inputmode="decimal" step="any" value="${def.prices[p.key] ?? 0}" /></label>`).join('')}</div>`
        : '<p class="muted small">Preis = Grundpreis (Reiter „Allgemein“) + Preisformel der Vorlage (Admin → Vorlagen).</p>'}
    </fieldset>
    <fieldset>
      <legend>Ergebnis mit den Standardwerten</legend>
      <div class="price-box" data-derived></div>
    </fieldset>
    <fieldset>
      <legend>Nullpunkt (Einfügepunkt)</legend>
      <p class="muted small">${esc(t.originText ?? 'Fest: Unterkante (Boden), Mitte der Breite, Mitte der letzten Rolle. Der Transporteur liegt in Förderrichtung (Y) davor.')}
        Achsenkreuz: <span style="color:#e5484d">rot = X</span>, <span style="color:#30a46c">grün = Y (Förderrichtung)</span>, <span style="color:#3e63dd">blau = Z</span>.</p>
    </fieldset>`;
}

/** Werte aus dem Formular, ohne Prüfung (für die Live-Vorschau) */
function readLoose(form: HTMLFormElement, t: ParamTemplate, base: ParametricDef): ParametricDef {
  const d = new FormData(form);
  const values: ParamValues = {};
  const ranges: ParametricDef['ranges'] = {};
  for (const p of t.params) {
    values[p.key] = p.kind === 'bool' ? d.get(`p-${p.key}`) === 'on' : cleanValue(p, d.get(`p-${p.key}`));
    if (p.kind === 'int' || p.kind === 'mm') {
      const lo = String(d.get(`pmin-${p.key}`) ?? '').trim();
      const hi = String(d.get(`pmax-${p.key}`) ?? '').trim();
      ranges[p.key] = { min: lo === '' ? p.min ?? 0 : num(lo), max: hi === '' ? p.max ?? 0 : num(hi) };
    }
  }
  const prices = Object.fromEntries(t.prices.map((p) => [p.key, num(d.get(`pprice-${p.key}`))]));
  return { ...base, values, ranges, free: d.getAll('pfree').map(String), prices };
}

/** Werte aus dem Formular lesen und prüfen (wirft verständliche Fehler) */
export function readParametric(form: HTMLFormElement, base: ParametricDef): ParametricDef {
  const t = getTemplate(base.template);
  if (!t) return base;
  const def = readLoose(form, t, base);
  const d = new FormData(form);
  for (const p of t.params) {
    if (p.kind !== 'int' && p.kind !== 'mm') continue;
    const raw = String(d.get(`p-${p.key}`) ?? '').trim();
    const v = num(raw);
    const r = def.ranges[p.key];
    if (raw === '') fail(`Bitte bei „${p.label}“ einen Standardwert eingeben.`);
    if (p.kind === 'int' && !Number.isInteger(v)) fail(`„${p.label}“ muss eine ganze Zahl sein.`);
    if ((p.min !== undefined && r.min < p.min) || (p.max !== undefined && r.max > p.max)) {
      fail(`„${p.label}“: Der Bereich muss zwischen ${p.min} und ${p.max} liegen.`);
    }
    if (r.min > r.max) fail(`„${p.label}“: „von“ ist größer als „bis“.`);
    if (v < r.min || v > r.max) fail(`„${p.label}“: Der Standardwert ${v} liegt nicht zwischen ${r.min} und ${r.max}.`);
    def.values[p.key] = v;
  }
  return def;
}

/**
 * 3D-Ansicht für ein parametrisches Asset: wird bei jeder Änderung der Werte neu berechnet.
 * dims() liefert die Außenmaße des aktuellen Modells (zum Speichern).
 */
export function attachParamSection(form: HTMLFormElement, asset: Asset): { dims: () => Dims | null; dispose: () => void } {
  const t = getTemplate(asset.parametric!.template)!;
  const viewerEl = form.querySelector<HTMLElement>('[data-viewer]')!;
  const status = form.querySelector<HTMLElement>('[data-model-status]')!;
  const derivedEl = form.querySelector<HTMLElement>('[data-derived]');
  type V = import('@/render3d/viewer').Viewer;
  let viewer: V | null = null;
  let disposed = false;
  let built = false;

  const ready = Promise.all([
    import('@/render3d/viewer'), import('@/render3d/parametric'), import('three'), import('@/render3d/glb-parts'), import('@/data/model-storage'), import('@/domain/templates'),
  ]).then(async ([vm, pm, three, gp, ms, tm]) => {
    await gp.loadGlbParts(tm.vorlageFileIds(asset.parametric!.template), ms.fileUrl);
    if (disposed) return null;
    viewerEl.innerHTML = '';
    viewer = vm.createViewer(viewerEl, { measure: {} });
    viewer.setOrigin(() => new three.Matrix4());
    return pm;
  });

  async function update() {
    const pm = await ready;
    if (!pm || !viewer) return;
    const def = readLoose(form, t, asset.parametric!);
    const values = paramValues(def);
    viewer.showObject(pm.buildParametric(def), built);
    viewer.showDocks(paramDocks(def));
    built = true;
    status.textContent = t.summary(values);
    status.className = 'small muted';
    if (derivedEl) {
      const dm = viewer.dims();
      const price = (num(new FormData(form).get('price')) || 0) + paramPrice(def, values);
      derivedEl.innerHTML = [
        ...t.derived(values),
        ...(dm ? [{ label: 'Außenmaße L × B × H', value: `${dm.laenge.toLocaleString('de-DE')} × ${dm.breite.toLocaleString('de-DE')} × ${dm.hoehe.toLocaleString('de-DE')} mm` }] : []),
        ...paramDocks(def).map((d) => ({
          label: `${d.kind === 'anbau' ? 'Anbaupunkt' : 'Andockpunkt'} ${d.name}`,
          value: `X ${Math.round(d.pos[0]).toLocaleString('de-DE')} · Y ${Math.round(d.pos[1]).toLocaleString('de-DE')} · Z ${Math.round(d.pos[2]).toLocaleString('de-DE')} mm`,
        })),
        { label: 'Preis', value: formatEuro(price) },
      ].map((x) => `<span>${esc(x.label)}</span><strong>${esc(x.value)}</strong>`).join('');
    }
  }

  let timer = 0;
  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(() => void update(), 120); };
  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
  void update();

  return {
    dims: () => viewer?.dims() ?? null,
    dispose: () => { disposed = true; clearTimeout(timer); viewer?.dispose(); },
  };
}
