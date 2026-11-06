import { cleanValue, getTemplate, paramRules, paramValues, type ParametricDef, type ParamValues } from '@/domain/parametric';
import { esc } from '@/ui/dom';

/** Eingabefelder für die im Konfigurator änderbaren Werte eines parametrischen Assets */
export function paramFieldsHtml(def: ParametricDef, values: ParamValues): string {
  const t = getTemplate(def.template);
  if (!t) return '';
  const free = new Set(def.free);
  const fields = t.params.filter((p) => free.has(p.key)).map((p) => {
    const v = values[p.key];
    if (p.kind === 'bool') return `<label class="check"><input type="checkbox" name="pv-${p.key}" ${v === true ? 'checked' : ''} /> ${esc(p.label)}</label>`;
    if (p.kind === 'choice') {
      return `<label>${esc(p.label)}<select name="pv-${p.key}">${p.choices!.map((c) => `<option value="${esc(c.value)}" ${c.value === v ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>`;
    }
    const r = def.ranges[p.key] ?? { min: p.min, max: p.max };
    return `<label>${esc(p.label)}${p.kind === 'mm' ? ' (mm)' : ''} <span class="muted small">${r.min ?? ''} bis ${r.max ?? ''}</span>
      <input name="pv-${p.key}" type="number" inputmode="decimal" step="${p.kind === 'int' ? 1 : 'any'}" min="${r.min ?? ''}" max="${r.max ?? ''}" value="${esc(v)}" /></label>`;
  });
  if (!fields.length) return '';
  return `<fieldset><legend>Maße und Ausführung</legend><div class="grid2">${fields.join('')}</div>
    <div class="rule-msgs" data-param-rules></div>
    <p class="muted small" data-param-summary></p></fieldset>`;
}

/**
 * Wenn-dann-Regeln im Formular anzeigen: Meldungen, ausgeblendete und gesperrte Felder
 * (gesperrte zeigen den gültigen Wert). Liefert den ersten Fehlertext (oder null).
 */
export function showParamRules(form: HTMLFormElement, def: ParametricDef, params: ParamValues): string | null {
  const st = paramRules(def, params);
  const eff = paramValues(def, params);
  const box = form.querySelector<HTMLElement>('[data-param-rules]');
  if (box) {
    box.innerHTML = st.messages.map((m) => `<p class="small ${m.level === 'fehler' ? 'err' : 'rule-warn'}">${m.level === 'fehler' ? '⛔' : '⚠'} ${esc(m.text)}</p>`).join('');
  }
  for (const p of getTemplate(def.template)?.params ?? []) {
    const el = form.elements.namedItem(`pv-${p.key}`) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    el.closest('label')?.classList.toggle('rule-hidden', st.hidden.includes(p.key));
    el.disabled = st.locked.includes(p.key);
    ruleNote(el, params[p.key] !== undefined && eff[p.key] !== params[p.key] ? eff[p.key] : undefined);
  }
  return st.messages.find((m) => m.level === 'fehler')?.text ?? null;
}

/**
 * Hinweis „durch Regel: …“ am Feld; die Eingabe selbst bleibt unverändert,
 * damit die Regel bei der nächsten Berechnung wieder greift.
 */
export function ruleNote(el: HTMLElement, value: unknown): void {
  const label = el.closest('label');
  if (!label) return;
  let note = label.querySelector<HTMLElement>('.rule-note');
  if (value === undefined) { note?.remove(); return; }
  if (!note) { note = document.createElement('span'); note.className = 'rule-note small'; label.append(note); }
  note.textContent = `durch Regel: ${value === true ? 'ein' : value === false ? 'aus' : typeof value === 'number' ? value.toLocaleString('de-DE') : String(value)}`;
}

/** Geänderte Werte aus dem Formular (nur änderbare, auf die erlaubten Bereiche beschnitten) */
export function readParamFields(form: HTMLFormElement, def: ParametricDef): ParamValues {
  const t = getTemplate(def.template);
  const out: ParamValues = {};
  if (!t) return out;
  const free = new Set(def.free);
  for (const p of t.params) {
    if (!free.has(p.key)) continue;
    const el = form.elements.namedItem(`pv-${p.key}`) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    out[p.key] = p.kind === 'bool' ? (el as HTMLInputElement).checked : cleanValue(p, el.value, def.ranges[p.key]);
  }
  return out;
}
