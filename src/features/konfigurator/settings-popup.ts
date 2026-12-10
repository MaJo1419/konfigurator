import {
  allowedChoices, basePrice, choiceKey, ngoOrigKey, defaultChoice, defaultNgoValue, formatEuro, itemPrice, kennung, ngoPrice, ngoSurcharge, selectedChoice, selectedChoices, defaultChoices, ngoIsLocked,
  type Asset, type ItemNgo, type Ngo, type NgoChoice, type NgoSet, type NgoValue, type ProjectItem,
  assetPdfs,
} from '@/domain/catalog';
import { angleToHeight, heightToAngle, presetValues, prevDistNames } from '@/domain/generators/pa';
import { cleanValue, familyOf, genDerive, genNames, genOf, paramLimits, partsText, type AssetGen, type GenValues } from '@/domain/generators';
import { fail, openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/** 0.403: Fenster kann in der Funktionszentrale (anderes Browserfenster) liegen – dort greift instanceof nicht */
const isInput = (t: EventTarget | null | undefined): t is HTMLInputElement => !!t && (t as Element).tagName === 'INPUT';
import { fileUrl } from '@/data/model-storage';

/** 0.443: dezentes Schloss (Linie, Textfarbe) für vorkonfigurierte Überschriften */
const LOCK_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';

/**
 * 0.143: EIN Fenster „Einstellungen“ je Position (ersetzt „Maße“ 0.102 und „Optionen“ 0.087).
 *   Maße – Variablen einer PA (z. B. Länge, Rollenanzahl): ändern 3D und Preis
 *   GO   – grafische Optionen ja/nein einer PA: blenden Teile ein/aus und ändern den Preis
 *   NGO  – nicht grafische Optionen (z. B. Motoren): ändern nur den Preis
 *   Preis – unten, jede Zeile mit Rechenweg, dazu die Summe
 * Normale Assets (NA) haben nur NGO und Preis; dann gibt es keine 3D-Vorschau.
 */
export interface SettingsResult {
  /** neue Werte der PA (nur wenn die Maschine Maße/GO hat) */
  values?: GenValues;
  /** NGO-Auswahl (nur wenn die Maschine NGO hat) */
  selections?: Record<string, NgoValue>;
  /** eigene NGO-Kopie der Position (neu oder angepasst) */
  copy?: ItemNgo;
  /** 0.255: gewählte Vorkonfiguration ('' = keine) und von Hand überschriebene Variablen */
  preset?: string;
  manual?: string[];
}

export function openSettingsPopup(opts: {
  asset: Asset;
  item: ProjectItem;
  byId: Map<string, Asset>;
  set: NgoSet;
  onSave: (r: SettingsResult) => void | Promise<void>;
  /** ↻ Maße/GO neu aus dem Katalog */
  onRefreshGen: () => void;
  /** ↻ NGO neu aus dem Katalog */
  onRefreshNgo: () => void;
  /** Maschinencode (Basti 2026-12-08): Code dieser Position mit den gerade eingestellten Werten */
  codeOf?: (draft: ProjectItem) => string;
  /** 0.108: Vorgänger in der Kette (wenn parametrisch) – sein Winkel kann übernommen werden */
  prev?: { cfg: AssetGen; values: GenValues; name: string };
}): void {
  const { asset, item, byId, set } = opts;
  const g = genOf(asset, item);
  const fam = g ? familyOf(g.cfg) : undefined;
  const ctx = { wwSeite: asset.wwSeite };

  // ---------- Maße und GO (nur PA) ----------
  type Param = NonNullable<typeof fam>['params'][number];
  const params: Param[] = fam?.params ?? [];
  const isFixed = (p: Param) => g!.cfg.params?.[p.key]?.editable === false || (p.kind === 'number' && p.editable === false);
  const editable = params.filter((p) => !isFixed(p));
  const fixed = params.filter(isFixed);
  const dims = editable.filter((p) => !(p.kind === 'number' && p.toggle));
  const gos = editable.filter((p) => p.kind === 'number' && p.toggle);
  const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
  // 0.255 Vorkonfiguration je Standort (z. B. „Pos. 1 nach ZD1“): rechnet Variablen/GO aus Formeln
  const presets = g?.cfg.pa?.presets ?? [];
  let preset = presets.some((x) => x.id === item.gen?.preset) ? item.gen!.preset! : '';
  const manual = new Set(item.gen?.manual ?? []);
  /** 0.256: Formelergebnisse außerhalb von Min/Max (Variable → eigentliches Ergebnis) */
  const outside: Record<string, number> = {};
  const presetRows = () => presets.find((x) => x.id === preset)?.set.filter((r) => r.f.trim()) ?? [];
  const presetHtml = presets.length ? `<div class="preset-bar">
      <label>Vorkonfiguration (Standort)
        <select data-preset><option value="">keine – alles von Hand</option>${presets.map((x) => `<option value="${esc(x.id)}" ${x.id === preset ? 'selected' : ''}>${esc(x.name || 'Vorkonfiguration')}</option>`).join('')}</select></label>
      <span class="muted small" data-preset-note></span>
    </div>` : '';

  const prevAngle = (label: string): number | null => {
    const vars = opts.prev?.cfg.pa?.vars.filter((v) => v.angle && !v.toggle) ?? [];
    const v = vars.find((x) => x.name.trim().toLowerCase() === label.trim().toLowerCase()) ?? vars[0];
    const x = v ? Number(opts.prev!.values[v.id]) : NaN;
    return Number.isFinite(x) ? x : null;
  };
  const prevText = (label: string) => `${opts.prev!.name}: ${(prevAngle(label) ?? 0).toLocaleString('de-DE')}°`;

  const field = (p: Param) => {
    const v = g!.values[p.key];
    const hint = p.hint ? ` title="${esc(p.hint)}"` : '';
    if (p.kind === 'choice') {
      return `<label${hint}>${esc(p.label)}<select name="${esc(p.key)}">${p.options.map((o) => `<option value="${esc(o.id)}" ${o.id === v ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>`;
    }
    if (p.toggle) return `<label class="check big gen-toggle"${hint}><input type="checkbox" name="${esc(p.key)}" ${Number(v) >= 0.5 ? 'checked' : ''} /> ${esc(p.label)}</label>`;
    const l = paramLimits(p, g!.cfg.params?.[p.key]);
    const range = l.min === l.max ? '' : `${l.min.toLocaleString('de-DE')} – ${l.max.toLocaleString('de-DE')}`;
    if (p.angleLen) {
      return `<div class="gen-angle" data-angle="${esc(p.key)}">
        <label${hint}>${esc(p.label)} (°)
          <input name="${esc(p.key)}" type="number" inputmode="decimal" min="${l.min}" max="${l.max}" step="any" value="${esc(v)}" />
          ${range ? `<span class="muted small">${range}°</span>` : ''}</label>
        <label>oder Höhenunterschied (mm)
          <input data-angle-mm="${esc(p.key)}" type="number" inputmode="decimal" step="any" value="${r1(angleToHeight(Number(v) || 0, p.angleLen(g!.values)))}" />
          <span class="muted small" data-angle-len></span></label>
        ${prevAngle(p.label) !== null ? `<button type="button" class="btn small" data-angle-prev="${esc(p.key)}">Neigung vom Vorgänger übernehmen (${prevText(p.label)})</button>` : ''}
      </div>`;
    }
    return `<label${hint}>${esc(p.label)}${p.unit ? ` (${esc(p.unit)})` : ''}
      <input name="${esc(p.key)}" type="number" inputmode="decimal" min="${l.min}" max="${l.max}" step="${l.step}" value="${esc(v)}" />
      ${range ? `<span class="muted small">${range}</span>` : ''}</label>`;
  };
  const fixedText = (p: Param) => {
    const v = g!.values[p.key];
    const shown = p.kind === 'choice' ? p.options.find((o) => o.id === v)?.label ?? String(v) : p.toggle ? (Number(v) >= 0.5 ? 'ja' : 'nein')
      : `${Number(v).toLocaleString('de-DE')}${p.unit ? ` ${p.unit}` : ''}`;
    return `${esc(p.label)}: ${esc(shown)}`;
  };

  // ---------- NGO ----------
  const { ngos, owner } = set;
  const list = owner.ngoIds.map((id) => ngos.get(id))
    .filter((n): n is Ngo => !!n && (n.kind !== 'choice' || allowedChoices(n, owner).length > 0));
  let editing = false;
  // 0.205: Werte der Position für NGO-Preisformeln (z. B. Anzahl Rollen)
  let names = g ? genNames(g.cfg, g.values) : {};
  const amt = (x: { surcharge: number; surchargeF?: string }) => ngoPrice(x, names);
  const ngoVal = (n: Ngo): NgoValue => {
    const v = item.selections[n.id];
    if (n.kind === 'choice' && n.multi) return selectedChoices(n, v, owner).map(choiceKey);
    if (n.kind === 'choice') { const c = selectedChoice(n, v, owner); return c ? choiceKey(c) : ''; }
    return v ?? defaultNgoValue(n, owner);
  };
  const ngoField = (n: Ngo) => {
    if (n.kind === 'choice') {
      // 0.435: „mehrere wählbar“ = Haken statt Auswahlpunkt, Standard dürfen mehrere sein
      const stds = n.multi ? defaultChoices(n, owner) : [defaultChoice(n, owner)];
      const cur = ngoVal(n);
      const on = (c: NgoChoice) => (Array.isArray(cur) ? cur.includes(choiceKey(c)) : cur === choiceKey(c));
      // 0.440 (Basti): gesperrt = vorkonfiguriert – sichtbar, aber nicht änderbar
      const locked = ngoIsLocked(n, owner);
      return `<fieldset class="ngo-pick${n.multi ? ' multi' : ''}${locked ? ' locked' : ''}"><legend>${esc(n.name)}${locked ? ` <span class="ngo-preset" title="Im Admin vorkonfiguriert und gesperrt – hier nicht änderbar">${LOCK_SVG}vorkonfiguriert</span>` : n.multi ? ` <span class="muted small">mehrere wählbar${n.required ? ', mindestens eins' : ''}</span>` : ''}</legend>
        ${allowedChoices(n, owner).map((c) => {
          const k = `${n.id}|${choiceKey(c)}`;
          return `<label class="ngo-opt">
          <input type="${n.multi ? 'checkbox' : 'radio'}" name="ngo:${esc(n.id)}" value="${esc(choiceKey(c))}" ${on(c) ? 'checked' : ''} ${locked ? 'disabled' : ''} />
          <span class="ngo-label grow"><span class="ngo-view">${esc(c.label)}${stds.includes(c) ? ' <span class="badge">Standard</span>' : ''}</span>
            <textarea class="ngo-edit" rows="2" data-edit="${esc(k)}|label" aria-label="Bezeichnung für diese Position">${esc(c.label)}</textarea></span>
          <span class="right"><span class="ngo-view" data-ngo-amt="${esc(k)}">${amt(c) ? `+ ${formatEuro(amt(c))}` : formatEuro(0)}</span>
            <input class="ngo-edit ngo-price" type="number" inputmode="decimal" step="any" data-edit="${esc(k)}|price" value="${amt(c)}" data-was="${amt(c)}" aria-label="Preis in € für diese Position" /></span>
        </label>`;
        }).join('')}
      </fieldset>`;
    }
    if (n.kind === 'bool') {
      return `<label class="check big"><input type="checkbox" name="ngo:${esc(n.id)}" ${ngoVal(n) === true ? 'checked' : ''} /> ${esc(n.name)} <span class="muted ngo-view" data-ngo-amt="${esc(n.id)}">(+ ${formatEuro(amt(n))})</span>
        <input class="ngo-edit ngo-price" type="number" inputmode="decimal" step="any" data-edit="${esc(n.id)}|price" value="${amt(n)}" data-was="${amt(n)}" aria-label="Aufpreis in € für diese Position" /></label>`;
    }
    return `<label>${esc(n.name)}${n.unit ? ` (${esc(n.unit)})` : ''} <span class="muted small ngo-view">${formatEuro(n.unitPrice)} je ${esc(n.unit || 'Stück')}</span>
      <span class="ngo-edit small">Preis je ${esc(n.unit || 'Stück')} in € <input class="ngo-price" type="number" inputmode="decimal" step="any" data-edit="${esc(n.id)}|price" value="${n.unitPrice || 0}" /></span>
      <input name="ngo:${esc(n.id)}" type="number" inputmode="decimal" step="any" value="${esc(ngoVal(n))}" ${n.min !== undefined ? `min="${n.min}"` : ''} ${n.max !== undefined ? `max="${n.max}"` : ''} />
    </label>`;
  };

  const hasGen = !!(g && fam);
  const at = (t?: number) => (t ? new Date(t).toLocaleDateString('de-DE') : '');
  const section = (key: string, title: string, sub: string, inner: string, tools = '') => `
    <details class="set-sec" data-sec="${key}" open>
      <summary><strong>${title}</strong> <span class="muted small">${sub}</span></summary>
      ${tools ? `<div class="ngo-copy-bar">${tools}</div>` : ''}
      ${inner}
    </details>`;

  // 0.271 (Basti): PDF mit Planungs-Infos aus dem Katalog – links unter der 3D-Vorschau
  // 0.272 (Basti): mehrere PDFs – eins wird gleich gezeigt, bei mehreren wählt man per Reiter
  const pdfs = assetPdfs(asset);
  const pdfName = (n: string) => n.replace(/\.pdf$/i, '');
  const hasLeft = hasGen || pdfs.length > 0;
  const body = `
    <div class="set-grid${hasLeft ? '' : ' no-3d'}${pdfs.length ? ' has-pdf' : ''}">
      ${hasLeft ? `<div class="set-left">
        ${hasGen ? '<div class="viewer set-viewer" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>' : ''}
        ${pdfs.length ? `<section class="set-pdf" data-pdf>
          <header class="set-pdf-bar"><strong>Planungs-Infos</strong><span class="muted small grow" data-pdf-name title="${esc(pdfs[0].fileName)}">${pdfs.length > 1 ? `${pdfs.length} PDFs` : esc(pdfs[0].fileName)}</span>
            <a class="btn small" data-pdf-tab target="_blank" rel="noopener" hidden title="PDF in einem eigenen Browser-Tab öffnen (größer, drucken, speichern)">↗ Groß öffnen</a></header>
          ${pdfs.length > 1 ? `<nav class="set-pdf-tabs" role="tablist" aria-label="Planungs-PDFs">${pdfs.map((p, i) => `<button type="button" role="tab" class="set-pdf-tab" data-pdf-i="${i}" aria-selected="${i === 0}" title="${esc(p.fileName)}">📄 ${esc(pdfName(p.fileName))}</button>`).join('')}</nav>` : ''}
          <div class="set-pdf-view" data-pdf-view><span class="muted small">PDF wird geladen …</span></div>
        </section>` : ''}
      </div>` : ''}
      <div class="set-main">
        ${asset.description ? `<p class="muted">${esc(asset.description)}</p>` : ''}
        ${hasGen && (dims.length || fixed.length || presets.length) ? section('dims', 'Maße', 'ändern 3D und Preis', `
          ${presetHtml}
          <div class="grid2 gen-fields">${dims.map(field).join('')}</div>
          ${fixed.length ? `<p class="muted small">Fest: ${fixed.map(fixedText).join(' · ')}</p>` : ''}
          ${partsText(g!.cfg, true) ? `<p class="muted small">Aufbau: ${esc(partsText(g!.cfg, true))}</p>` : ''}
          <p class="small" data-gen-summary></p>
          <p class="small warn-text" data-gen-warn role="status"></p>`,
          `<span class="muted small grow">${item.gen ? `Stand dieser Position vom ${at(item.gen.at)}. Änderungen im Katalog wirken erst nach ↻.` : 'Wie im Katalog.'}</span>
           <button type="button" class="btn small" data-refresh-gen title="Grenzen und Preise neu aus dem Katalog übernehmen (die Maße bleiben, soweit sie passen)">↻ Aus Katalog</button>`) : ''}
        ${gos.length ? section('go', 'Grafische Optionen (GO)', 'ein/aus, sichtbar im 3D, ändern den Preis', `<div class="set-gos">${gos.map(field).join('')}</div>`) : ''}
        ${section('ngo', 'Optionen (NGO)', 'nicht grafisch, ändern nur den Preis',
          list.length ? list.map(ngoField).join('') : '<p class="muted small">Für diese Maschine sind keine NGO hinterlegt.</p>',
          `<span class="muted small grow">${item.ngo ? `Stand dieser Position vom ${at(item.ngo.at)}. Änderungen im Katalog wirken erst nach ↻.` : 'Wie im Katalog.'}</span>
           ${list.length ? '<button type="button" class="btn small" data-ngo-editmode aria-pressed="false" title="Preise und Texte nur für diese Position ändern">✎ Anpassen</button>' : ''}
           <button type="button" class="btn small" data-refresh-ngo title="NGO neu aus dem Katalog übernehmen (eigene Anpassungen dieser Position gehen verloren)">↻ Aus Katalog</button>`)}
        ${hasGen ? '<p class="muted small">Die nachfolgenden Maschinen rücken beim Übernehmen automatisch nach.</p>' : ''}
        <div class="set-price-wrap">${opts.codeOf ? '<p class="set-code" title="Maschinencode – entsteht aus Kurzzeichen, Maßen, GO und NGO (Code-Regel im Asset, Reiter „Maschinencode“)">Maschinencode <code data-code></code></p>' : ''}<div class="price-box set-price" data-price></div></div>
      </div>
    </div>`;

  const dlg = openDialog({
    title: `${kennung(asset)} · Einstellungen`,
    submitLabel: 'Übernehmen',
    wide: true,
    large: hasLeft,
    body,
    onSubmit: async (f) => {
      const r: SettingsResult = {};
      if (hasGen) r.values = readGen(f);
      if (hasGen && presets.length) { r.preset = preset; r.manual = preset ? [...manual].filter((v) => presetRows().some((x) => x.v === v)) : []; }
      if (list.length) {
        r.selections = readNgo(f);
        // 0.437: „mindestens eins“ bei „mehrere wählbar“
        const empty = list.find((n) => n.kind === 'choice' && n.multi && n.required && !(r.selections![n.id] as string[] | undefined)?.length);
        if (empty) fail(`Bei „${empty.name}“ muss mindestens ein Baustein angehakt sein.`);
        if (editing || !item.ngo) r.copy = copyOf(f);
      }
      await opts.onSave(r);
    },
  });
  dlg.classList.add('set-dlg');
  const form = dlg.querySelector('form')!;
  form.classList.add('ngo-popup');
  // 0.267 (Basti): Leertaste schließt das Fenster und übernimmt (wie „Übernehmen“) – nicht beim Tippen in Text-/Zahlenfeldern oder Auswahllisten
  dlg.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    const typing = t.closest('textarea, select, [contenteditable]')
      || (isInput(t) && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'].includes(t.type));
    if (typing) return;
    e.preventDefault();
    if (!e.repeat) form.requestSubmit();
  });
  // 0.271 (Basti): Preis unten in der rechten Spalte, Texte direkt links neben den Beträgen (bleibt beim Blättern sichtbar)
  const priceEl = dlg.querySelector<HTMLElement>('[data-price]')!;

  function readGen(f: HTMLFormElement): GenValues {
    const out: GenValues = { ...g!.values };
    for (const p of editable) {
      const el = f.elements.namedItem(p.key) as HTMLInputElement | HTMLSelectElement | null;
      if (el) out[p.key] = cleanValue(p, el.tagName === 'INPUT' && el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value, g!.cfg.params?.[p.key]);
    }
    for (const k of Object.keys(outside)) delete outside[k];
    return preset ? presetValues(g!.cfg.pa, out, preset, [...manual], prevDistNames(item.gen?.prevDist), outside) : out;
  }
  /** 0.255: Felder der Vorkonfiguration kennzeichnen (ƒ Formel bzw. „von Hand“ mit ↺) und ausgerechnete Werte eintragen */
  function showPreset(values: GenValues) {
    const note = form.querySelector<HTMLElement>('[data-preset-note]');
    if (note) note.textContent = preset ? `Abstand Vorgänger: ${(item.gen?.prevDist ?? 0).toLocaleString('de-DE')} mm. Felder mit ƒ rechnet die Vorkonfiguration (auch neu, wenn sich Min/Max Holz oder Geschwindigkeit ändern). Tippst du selbst etwas ein, gilt dein Wert; ↺ rechnet wieder.` : '';
    const rows = presetRows();
    for (const p of editable) {
      const el = form.elements.namedItem(p.key) as HTMLInputElement | null;
      if (!el) continue;
      const host = el.closest('label') ?? el.parentElement!;
      let tag = host.querySelector<HTMLElement>(':scope > [data-pre-tag]');
      const r = rows.find((x) => x.v === p.key);
      if (!r) { tag?.remove(); el.classList.remove('pre-calc'); continue; }
      if (!tag) { tag = document.createElement('span'); tag.dataset.preTag = p.key; tag.className = 'pre-tag small'; host.append(tag); }
      const own = manual.has(p.key);
      el.classList.toggle('pre-calc', !own);
      if (!own) {
        el.removeAttribute('min'); el.removeAttribute('max');
        if (el.type === 'checkbox') el.checked = Number(values[p.key]) >= 0.5;
        else if (el.ownerDocument.activeElement !== el) el.value = String(values[p.key]);
      }
      const html = own
        ? `von Hand <button type="button" class="btn ghost small" data-pre-reset="${esc(p.key)}" title="Wieder aus der Vorkonfiguration rechnen: ${esc(r.f)}">↺ ƒ</button>`
        : `ƒ ${esc(r.f)}${outside[p.key] !== undefined ? `<br><span class="warn-text">⚠ Formel ergibt ${outside[p.key].toLocaleString('de-DE')} – begrenzt auf ${String(values[p.key]).replace('.', ',')} (Min/Max der Variable). Formel oder Werte prüfen.</span>` : ''}`;
      if (tag.innerHTML !== html) tag.innerHTML = html;
    }
  }
  function readNgo(f: HTMLFormElement): Record<string, NgoValue> {
    const sel: Record<string, NgoValue> = {};
    for (const n of list) {
      const name = `ngo:${n.id}`;
      if (n.kind === 'choice' && n.multi) {
        sel[n.id] = [...f.querySelectorAll<HTMLInputElement>(`input[name="${CSS.escape(name)}"]:checked`)].map((x) => x.value);
        continue;
      }
      if (n.kind === 'choice') {
        const r = f.querySelector<HTMLInputElement>(`input[name="${CSS.escape(name)}"]:checked`);
        if (r) sel[n.id] = r.value;
        continue;
      }
      const el = f.elements.namedItem(name) as HTMLInputElement | null;
      if (!el) continue;
      if (n.kind === 'bool') sel[n.id] = el.checked;
      else if (n.kind === 'number') {
        let v = Number(el.value.replace(',', '.')) || 0;
        if (n.min !== undefined) v = Math.max(n.min, v);
        if (n.max !== undefined) v = Math.min(n.max, v);
        sel[n.id] = v;
      }
    }
    return sel;
  }
  /** Preise/Texte dieser Position aus den Eingabefeldern (nur im Anpassen-Modus) */
  function editedList(f: HTMLFormElement): Ngo[] {
    return list.map((n) => {
      const v = (key: string) => f.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-edit="${CSS.escape(key)}"]`)?.value;
      const price = (key: string, old: number) => { const x = v(key); return x === undefined ? old : Number(x.replace(',', '.')) || 0; };
      // 0.205: Preisformel bleibt, solange der Preis dieser Position nicht von Hand geändert wurde
      const priced = <T extends { surcharge: number; surchargeF?: string }>(x: T, key: string): T => {
        const el = f.querySelector<HTMLInputElement>(`[data-edit="${CSS.escape(key)}"]`);
        if (!el || !x.surchargeF || el.value === el.dataset.was) return x;
        const { surchargeF: _drop, ...rest } = x;
        return { ...rest, surcharge: price(key, x.surcharge) } as T;
      };
      if (n.kind === 'choice') {
        return { ...n, choices: allowedChoices(n, owner).map((c) => {
          const k = `${n.id}|${choiceKey(c)}`;
          const label = v(`${k}|label`)?.trim();
          if (c.surchargeF) return { ...priced(c, `${k}|price`), id: choiceKey(c), label: label || c.label };
          return { ...c, id: choiceKey(c), label: label || c.label, surcharge: price(`${k}|price`, c.surcharge) };
        }) };
      }
      if (n.kind === 'bool') return n.surchargeF ? priced(n, `${n.id}|price`) : { ...n, surcharge: price(`${n.id}|price`, n.surcharge) };
      return { ...n, unitPrice: price(`${n.id}|price`, n.unitPrice) };
    });
  }
  function copyOf(f: HTMLFormElement): ItemNgo {
    const ngosNow = (JSON.parse(JSON.stringify(editing ? editedList(f) : list.map((n) => (n.kind === 'choice' ? { ...n, choices: allowedChoices(n, owner).map((c) => ({ ...c, id: choiceKey(c) })) } : n)))) as Ngo[])
      // 0.435: bei „mehrere wählbar“ steckt der Standard der Kopie in den Std.-Haken der Bausteine
      .map((n) => {
        const was = list.find((x) => x.id === n.id);
        if (n.kind !== 'choice' || !n.multi || was?.kind !== 'choice') return n;
        const std = new Set(defaultChoices(was, owner).map(choiceKey));
        return { ...n, choices: n.choices.map(({ isDefault: _d, ...c }) => (std.has(choiceKey(c)) ? { ...c, isDefault: true } : c)) };
      });
    // Maschinencode „-S“: ursprüngliche Bezeichnung umbenannter Bausteine merken (zurückbenannt = wieder Standard)
    const orig: Record<string, string> = { ...(item.ngo?.orig ?? {}) };
    for (const n of ngosNow) {
      if (n.kind !== 'choice') continue;
      const before = list.find((x) => x.id === n.id);
      for (const c of n.choices) {
        const k = ngoOrigKey(n.id, choiceKey(c));
        const was = orig[k] ?? (before?.kind === 'choice' ? before.choices.find((x) => choiceKey(x) === choiceKey(c))?.label : undefined);
        if (was !== undefined && was.trim() !== c.label.trim()) orig[k] = was; else delete orig[k];
      }
    }
    return {
      ngos: ngosNow,
      ...(Object.keys(orig).length ? { orig } : {}),
      defaults: Object.fromEntries(list.flatMap((n) => {
        if (n.kind !== 'choice' || n.multi) return [];
        const d = defaultChoice(n, owner);
        return d ? [[n.id, choiceKey(d)]] : [];
      })),
      at: item.ngo?.at ?? Date.now(),
    };
  }

  // Winkel ↔ Höhe in mm
  const angleParams = editable.filter((p) => p.kind === 'number' && p.angleLen);
  const syncAngles = (from?: HTMLInputElement) => {
    for (const p of angleParams) {
      if (p.kind !== 'number' || !p.angleLen) continue;
      const deg = form.elements.namedItem(p.key) as HTMLInputElement | null;
      const mm = form.querySelector<HTMLInputElement>(`[data-angle-mm="${CSS.escape(p.key)}"]`);
      if (!deg || !mm) continue;
      const L = p.angleLen(readGen(form));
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

  // ---------- Preis mit Rechenweg ----------
  const row = (label: string, value: number, cls = '') => `<span class="${cls}">${label}</span><span class="${cls} right">${formatEuro(value)}</span>`;
  let preview: ((v: GenValues) => void) | null = null;
  const update = (e?: Event) => {
    // 0.255: eigene Eingabe in einem Feld der Vorkonfiguration = von Hand
    const t = isInput(e?.target) ? e.target : null;
    if (preset && t && e?.isTrusted && presetRows().some((x) => x.v === t.name)) manual.add(t.name);
    if (hasGen) syncAngles(t ?? undefined);
    const values = hasGen ? readGen(form) : undefined;
    if (values && presets.length) showPreset(values);
    const sel = readNgo(form);
    // 0.205: NGO-Preisformeln mit den aktuellen Maßen
    if (values && g) {
      names = genNames(g.cfg, values);
      for (const n of list) {
        const xs = n.kind === 'choice' ? allowedChoices(n, owner).map((c) => [`${n.id}|${choiceKey(c)}`, c] as const) : n.kind === 'bool' ? [[n.id, n] as const] : [];
        for (const [k, x] of xs) {
          if (!x.surchargeF) continue;
          const el = form.querySelector<HTMLElement>(`[data-ngo-amt="${CSS.escape(k)}"]`);
          const a = amt(x);
          if (el) el.textContent = n.kind === 'bool' ? `(+ ${formatEuro(a)})` : a ? `+ ${formatEuro(a)}` : formatEuro(0);
          const inp = form.querySelector<HTMLInputElement>(`[data-edit="${CSS.escape(`${k}|price`)}"]`);
          if (inp && inp.value === inp.dataset.was) { inp.value = String(a); inp.dataset.was = String(a); }
        }
      }
    }
    const cur = editing ? editedList(form) : list;
    const curSet: NgoSet = { ngos: new Map(cur.map((n) => [n.id, n])), owner };
    // 0.442 (Basti): Grundpreis 0 nicht zeigen
    const base = basePrice(asset, byId);
    const rows: string[] = base ? [row('Grundpreis', base)] : [];
    if (hasGen && values) {
      const d = genDerive(g!.cfg, values, ctx);
      if (d) {
        dlg.querySelector('[data-gen-summary]')?.replaceChildren(d.summary);
        dlg.querySelector('[data-gen-warn]')?.replaceChildren(d.warnings.join(' '));
        for (const pr of fam!.prices) {
          const qty = d.counts[pr.key] ?? 0;
          const each = Number(g!.cfg.prices?.[pr.key]) || 0;
          if (!qty || !each) continue;
          rows.push(pr.formula
            ? row(esc(pr.label), qty * each)
            : row(`${esc(pr.label.replace(/^je\s+/i, ''))}: ${qty.toLocaleString('de-DE')} × ${formatEuro(each)}`, qty * each));
        }
      }
    }
    for (const n of cur) {
      if (n.kind === 'choice' && n.multi) {
        for (const c of selectedChoices(n, sel[n.id], owner)) {
          const add = ngoPrice(c, names);
          if (add) rows.push(row(esc(c.label.split('\n')[0]), add)); // 0.442: nur der Baustein-Text
        }
        continue;
      }
      const add = ngoSurcharge(n, sel[n.id], owner, names);
      if (!add) continue;
      const v = sel[n.id];
      // 0.442 (Basti): ohne „NGO …“ – Auswahl = nur Baustein-Text, Ja/Nein = Name, Zahl = Name: Menge × Preis
      const label = n.kind === 'choice' ? selectedChoice(n, v, owner)?.label.split('\n')[0] ?? n.name
        : n.kind === 'number' ? `${n.name}: ${(Number(v) || 0).toLocaleString('de-DE')} × ${formatEuro(n.unitPrice)}` : n.name;
      rows.push(row(esc(label), add));
    }
    const total = itemPrice(asset, sel, byId, curSet, values ? { gen: { cfg: g!.cfg, values, at: 0 } } : item);
    priceEl.innerHTML = `${rows.join('')}<strong>Summe</strong><strong class="right">${formatEuro(total)}</strong>`;
    const codeEl = dlg.querySelector<HTMLElement>('[data-code]');
    if (codeEl && opts.codeOf) {
      const draft: ProjectItem = {
        ...item, selections: { ...item.selections, ...sel },
        ...(values && g ? { gen: { ...(item.gen ?? { at: 0 }), cfg: g.cfg, values } } : {}),
        ...(editing ? { ngo: copyOf(form) } : {}),
      };
      codeEl.textContent = opts.codeOf(draft);
    }
    if (values) preview?.(values);
  };

  // ---------- Bedienung ----------
  const editBtn = dlg.querySelector<HTMLButtonElement>('[data-ngo-editmode]');
  editBtn?.addEventListener('click', () => {
    editing = !editing;
    form.classList.toggle('editing', editing);
    editBtn.setAttribute('aria-pressed', String(editing));
    editBtn.textContent = editing ? '✎ Anpassen (an)' : '✎ Anpassen';
    update();
  });
  const closeNow = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector('[data-refresh-gen]')?.addEventListener('click', () => { closeNow(); opts.onRefreshGen(); });
  dlg.querySelector('[data-refresh-ngo]')?.addEventListener('click', () => {
    if (item.ngo && !confirm('NGO dieser Position neu aus dem Katalog übernehmen? Eigene Preise und Texte dieser Position gehen verloren.')) return;
    closeNow();
    opts.onRefreshNgo();
  });
  form.querySelector<HTMLSelectElement>('[data-preset]')?.addEventListener('change', (e) => {
    preset = (e.target as HTMLSelectElement).value;
    manual.clear();
    update();
  });
  form.addEventListener('click', (e) => {
    const rb = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pre-reset]');
    if (rb) { e.preventDefault(); manual.delete(rb.dataset.preReset!); update(); return; }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-angle-prev]');
    const p = b && editable.find((x) => x.key === b.dataset.anglePrev);
    const deg = p ? form.elements.namedItem(p.key) as HTMLInputElement | null : null;
    const x = p ? prevAngle(p.label) : null;
    if (!p || !deg || x === null) return;
    e.preventDefault();
    deg.value = String(cleanValue(p, x, g!.cfg.params?.[p.key]));
    update();
  });
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  // 0.437: letzten Haken einer Überschrift mit „mindestens eins“ nicht abwählen lassen
  form.addEventListener('change', (e) => {
    const x = e.target as HTMLInputElement;
    if (x.type !== 'checkbox' || x.checked || !x.name.startsWith('ngo:')) return;
    const n = list.find((y) => `ngo:${y.id}` === x.name);
    if (n?.kind !== 'choice' || !n.multi || !n.required) return;
    if (form.querySelector(`input[name="${CSS.escape(x.name)}"]:checked`)) return;
    x.checked = true;
    form.querySelector<HTMLElement>('.msg')!.textContent = `Bei „${n.name}“ muss mindestens ein Baustein angehakt sein.`;
    update();
  });
  form.addEventListener('focusout', (e) => {
    if (!hasGen) return;
    const el = e.target as HTMLInputElement;
    const p = el.type === 'checkbox' || el.classList.contains('pre-calc') ? undefined : editable.find((x) => x.key === el.name && x.kind === 'number');
    if (p) el.value = String(cleanValue(p, el.value, g!.cfg.params?.[p.key]));
    const ap = el.dataset.angleMm !== undefined ? editable.find((x) => x.key === el.dataset.angleMm) : undefined;
    const deg = ap ? form.elements.namedItem(ap.key) as HTMLInputElement | null : null;
    if (ap && deg) deg.value = String(cleanValue(ap, deg.value, g!.cfg.params?.[ap.key]));
    if (p || ap) syncAngles();
  });

  // ---------- 0.271/0.272 Planungs-PDF (eingebettet; ohne eingebauten PDF-Betrachter, z. B. Handy: Knopf zum Öffnen) ----------
  const pdfView = dlg.querySelector<HTMLElement>('[data-pdf-view]');
  if (pdfs.length && pdfView) {
    const tab = dlg.querySelector<HTMLAnchorElement>('[data-pdf-tab]')!;
    let shown = -1;
    const showPdf = (i: number) => {
      const pdf = pdfs[i];
      if (!pdf || i === shown) return;
      shown = i;
      dlg.querySelectorAll<HTMLButtonElement>('[data-pdf-i]').forEach((b) => b.setAttribute('aria-selected', String(Number(b.dataset.pdfI) === i)));
      tab.hidden = true;
      pdfView.innerHTML = '<span class="muted small">PDF wird geladen …</span>';
      void fileUrl(pdf.path).then((url) => {
        if (!dlg.isConnected || shown !== i) return;
        tab.href = url;
        tab.hidden = false;
        if (navigator.pdfViewerEnabled === false) {
          pdfView.innerHTML = `<p class="muted small">Dieser Browser zeigt PDFs nicht im Fenster an.</p><a class="btn" href="${url}" target="_blank" rel="noopener">📄 ${esc(pdfName(pdf.fileName))} öffnen</a>`;
          return;
        }
        const frame = document.createElement('iframe');
        frame.title = `Planungs-Infos: ${pdf.fileName}`;
        frame.src = `${url}#view=FitH&navpanes=0`;
        pdfView.replaceChildren(frame);
      }).catch(() => { if (shown === i) pdfView.innerHTML = '<p class="muted small">Das PDF konnte nicht geladen werden.</p>'; });
    };
    dlg.querySelector('.set-pdf-tabs')?.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pdf-i]');
      if (b) showPdf(Number(b.dataset.pdfI));
    });
    showPdf(0);
  }

  // ---------- 3D-Vorschau (nur PA), wird bei jeder Änderung neu aufgebaut ----------
  const el = dlg.querySelector<HTMLElement>('[data-viewer]');
  if (el && hasGen) {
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
          await gens.preloadGenerated(g!.cfg);
          const o = gens.buildGenerated(g!.cfg, values, ctx);
          if (o && dlg.isConnected) v.showObject(o, true);
        }, 80);
      };
      preview(readGen(form));
    });
  }
  update();
}
