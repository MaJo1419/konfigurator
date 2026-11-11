import type { LineFieldDef, LineInfo, Project } from '@/domain/catalog';
import { resolveLineLayout, type LineFieldView, type LineLayout } from '@/domain/line-layout';
import { fail, openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';

/** Felder des Linien-Infos-Dialogs (0.072) */
export interface LineForm { name: string; line: LineInfo }

const num = (v: FormDataEntryValue | null): number | undefined => {
  const s = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
const txt = (v: FormDataEntryValue | null) => String(v ?? '').trim() || undefined;

/** feste Felder, die als Zahl gespeichert werden (Fehlertext bei falscher Eingabe) */
const NUM_FIXED: Record<string, string> = {
  speed: 'als Zahl eingeben (m/min)', woodMax: 'als Zahl in mm eingeben', woodMin: 'als Zahl in mm eingeben',
  diaMax: 'als Zahl in mm eingeben', z: 'als Zahl in mm eingeben',
};
/** alle festen Schlüssel, die in project.line stehen (Name steht in project.name) */
const LINE_KEYS = ['ww', 'layout', 'customer', 'speed', 'kind', 'woodMax', 'woodMin', 'diaMax', 'z'] as const;

/** Eingabefeld eines Linien-Felds im Dialog (auch für die Vorschau im Layout-Designer) */
export function lineFieldInput(f: LineFieldView, v: unknown, kinds: string[] = [], name = f.fixed ? f.key : `x_${f.key}`): string {
  const n = esc(name);
  if (f.fixed && f.key === 'ww') {
    const ww = (val: string, text: string) =>
      `<label class="seg-opt"><input type="radio" name="${n}" value="${val}" ${(v ?? '') === val ? 'checked' : ''} /><span>${text}</span></label>`;
    return `<div class="line-ww"><span>${esc(f.label)}</span><div class="seg-radio">${ww('WWR', 'WWR · rechts')}${ww('WWL', 'WWL · links')}${ww('', 'noch offen')}</div></div>`;
  }
  if (f.fixed && f.key === 'kind') {
    return `<label>${esc(f.label)} <input name="${n}" list="line-kinds" value="${esc(v ?? '')}" autocomplete="off" />
      <datalist id="line-kinds">${kinds.map((k) => `<option value="${esc(k)}"></option>`).join('')}</datalist></label>`;
  }
  if (f.type === 'select') {
    const opts = f.options ?? [];
    const cur = v === undefined || v === null ? '' : String(v);
    const gone = cur && !opts.includes(cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (nicht mehr in der Liste)</option>` : '';
    return `<label>${esc(f.label)} <select name="${n}">
      <option value="">${opts.length ? '– bitte wählen –' : '– noch keine Werte im Admin –'}</option>${gone}
      ${opts.map((x) => `<option value="${esc(x)}" ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
  }
  const req = f.fixed && f.key === 'name' ? ' required' : '';
  if (f.type === 'number') {
    const unit = f.fixed && f.key === 'z' ? 'mm (Z ab Nullpunkt)' : f.unit;
    return `<label>${esc(f.label)} <span class="unit-in"><input name="${n}" inputmode="decimal" value="${v ?? ''}" autocomplete="off" />${unit ? `<em>${esc(unit)}</em>` : ''}</span></label>`;
  }
  return `<label>${esc(f.label)} <input name="${n}" value="${esc(v ?? '')}"${req} autocomplete="off" /></label>`;
}

/**
 * Linien-Infos eingeben oder ändern. Aufbau (Reihenfolge, Trennlinien, Überschriften) legt der Admin
 * im Layout-Designer fest (0.085). Werte von Feldern, die nicht im Layout stehen, bleiben erhalten.
 * `kinds` = Linienarten aus anderen Anlagen (zum Auswählen vorgeschlagen).
 * 0.086: Kein Speichern-Knopf mehr – alles wird automatisch gespeichert, sobald man ein Feld verlässt,
 * eine Auswahl trifft oder beim Tippen kurz (0,5 s) innehält; beim Schließen wird der letzte Stand gespeichert.
 */
export function openLineDialog(o: {
  title: string;
  value: LineForm;
  kinds?: string[];
  /** 0.084: eigene Linien-Felder aus dem Admin (TSM, TPM, TSE …) */
  fields?: LineFieldDef[];
  /** 0.085: Layout aus dem Admin (null = Standard) */
  layout?: LineLayout | null;
  /** Hinweis unter den Feldern */
  note?: string;
  onSave: (v: LineForm) => Promise<void> | void;
  /** nach dem letzten Speichern beim Schließen */
  onClose?: () => void;
}) {
  const l = o.value.line;
  const fields = o.fields ?? [];
  const extra = l.extra ?? {};
  const entries = resolveLineLayout(o.layout, fields);
  const shown = entries.flatMap((e) => (e.kind === 'field' ? [e.field] : []));
  const valueOf = (f: LineFieldView) => (f.fixed ? (f.key === 'name' ? o.value.name : (l as Record<string, unknown>)[f.key] ?? (f.key === 'z' ? 0 : undefined)) : extra[f.key]);
  const body = entries.map((e) => {
    if (e.kind === 'divider') return '<hr class="span2 line-sep" />';
    if (e.kind === 'heading') return `<h3 class="span2 line-head">${esc(e.text)}</h3>`;
    const wide = e.item.wide ? ' span2' : '';
    return `<div class="line-cell${wide}">${lineFieldInput(e.field, valueOf(e.field), o.kinds)}</div>`;
  }).join('');

  /** Formular lesen und prüfen – wirft bei falscher Eingabe einen Fehler mit Text */
  const read = (form: HTMLFormElement): LineForm => {
    const f = new FormData(form);
    const name = String(f.get('name') ?? '').trim();
    if (!name) fail('Bitte einen Namen für die Anlage eingeben.');
    // Werte von Feldern, die gerade nicht im Dialog stehen, bleiben erhalten
    const line: LineInfo = { ...l };
    const has = new Set(shown.map((x) => x.key));
    for (const k of LINE_KEYS) if (has.has(k)) delete (line as Record<string, unknown>)[k];
    const nums: Record<string, number> = {};
    for (const fd of shown) {
      if (!fd.fixed || fd.key === 'name') continue;
      const raw = f.get(fd.key);
      if (fd.key === 'ww') { const w = String(raw ?? ''); if (w === 'WWR' || w === 'WWL') line.ww = w; continue; }
      if (NUM_FIXED[fd.key]) {
        const n = num(raw);
        if (Number.isNaN(n)) fail(`${fd.label} bitte ${NUM_FIXED[fd.key]}.`);
        if (n !== undefined) nums[fd.key] = n;
        continue;
      }
      const t = txt(raw);
      if (t) (line as Record<string, unknown>)[fd.key] = t;
    }
    const woodMax = nums.woodMax ?? (has.has('woodMax') ? undefined : l.woodMax);
    const woodMin = nums.woodMin ?? (has.has('woodMin') ? undefined : l.woodMin);
    if (woodMax !== undefined && woodMin !== undefined && woodMin > woodMax) fail('Min Holz ist größer als Max Holz.');
    for (const [k, v] of Object.entries(nums)) (line as Record<string, unknown>)[k] = k === 'z' ? Math.round(v) : v;
    line.z = Math.round(line.z ?? 0);
    // 0.084: eigene Felder; Werte gelöschter oder ausgeblendeter Felder bleiben erhalten
    const nextExtra: Record<string, string | number> = { ...extra };
    for (const fd of shown) {
      if (fd.fixed) continue;
      const raw = f.get(`x_${fd.key}`);
      delete nextExtra[fd.key];
      if (fd.type === 'number') {
        const n = num(raw);
        if (Number.isNaN(n)) fail(`${fd.label} bitte als Zahl eingeben.`);
        if (n !== undefined) nextExtra[fd.key] = n;
      } else {
        const t = txt(raw);
        if (t) nextExtra[fd.key] = t;
      }
    }
    if (Object.keys(nextExtra).length) line.extra = nextExtra; else delete line.extra;
    return { name, line };
  };

  // ---------- automatisch speichern (0.086) ----------
  let form: HTMLFormElement;
  let msg: HTMLElement;
  let state: HTMLElement;
  let timer = 0;
  let dirty = false;
  let lastSaved = '';
  let chain: Promise<void> = Promise.resolve();
  const setState = (text: string, kind = '') => { state.textContent = text; state.dataset.kind = kind; };
  const save = (final = false): Promise<void> => {
    clearTimeout(timer);
    if (!dirty) return chain;
    let v: LineForm;
    try { v = read(form); msg.textContent = ''; }
    catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      msg.textContent = text;
      setState('Nicht gespeichert – bitte Eingabe prüfen', 'err');
      if (final) toast(`Nicht gespeichert: ${text}`, 'err');
      return chain;
    }
    dirty = false;
    const key = JSON.stringify(v);
    if (key === lastSaved) return chain;
    lastSaved = key;
    setState('Wird gespeichert …', 'busy');
    chain = chain
      .then(() => o.onSave(v))
      .then(() => { if (lastSaved === key) setState('✓ Automatisch gespeichert', 'ok'); })
      .catch((e: unknown) => {
        const text = `Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`;
        lastSaved = '';
        dirty = true;
        msg.textContent = text;
        setState('Nicht gespeichert', 'err');
        if (final) toast(text, 'err');
      });
    return chain;
  };

  const dlg = openDialog({
    title: o.title,
    wide: true,
    closeLabel: 'Fertig',
    body: `
      <div class="line-form">
        ${body}
        <p class="muted small span2">${o.note ?? 'Alles lässt sich später über den Knopf <b>ℹ Linien-Infos</b> oben in der Anlage ändern.'}</p>
      </div>`,
    onClose: () => { void save(true).then(() => o.onClose?.()); },
  });
  form = dlg.querySelector('form')!;
  msg = dlg.querySelector<HTMLElement>('.msg')!;
  // Speicher-Anzeige unten neben „Fertig“, damit sie immer sichtbar ist
  state = document.createElement('span');
  state.className = 'line-save';
  state.setAttribute('aria-live', 'polite');
  state.textContent = 'Änderungen werden automatisch gespeichert.';
  dlg.querySelector('.dlg-foot')?.prepend(state);
  // Tippen: kurz nach der letzten Taste speichern; Feld verlassen, Auswahl, Enter: sofort
  form.addEventListener('input', () => {
    dirty = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => { void save(); }, 500);
  });
  form.addEventListener('change', () => { dirty = true; void save(); });
  form.addEventListener('focusout', () => { void save(); });
  form.addEventListener('submit', () => { void save(); });
  dlg.querySelector<HTMLInputElement>('input[name=name]')?.focus();
  return dlg;
}

/** Linienarten, die schon in Anlagen vorkommen (Vorschläge im Dialog) */
export function lineKinds(projects: Project[]): string[] {
  return [...new Set(projects.map((p) => p.line?.kind?.trim()).filter((k): k is string => !!k))].sort((a, b) => a.localeCompare(b, 'de'));
}
