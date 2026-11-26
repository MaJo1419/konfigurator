import { BEAM_H_DEFAULT, FLOOR_T_DEFAULT, type LineFieldDef, type LineInfo, type Project } from '@/domain/catalog';
import { resolveLineLayout, type LineFieldView, type LineLayout } from '@/domain/line-layout';
import { computeAutoValues, isAutoField } from '@/domain/line-vars';
import { fail, openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/** Felder des Verkaufs-Infos-Dialogs (0.072, bis 0.095 „Verkaufs-Infos“) */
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
  diaMax: 'als Zahl in mm eingeben', z: 'als Zahl in mm eingeben', floorT: 'als Zahl in mm eingeben', beamH: 'als Zahl in mm eingeben',
};
/** alle festen Schlüssel, die in project.line stehen (Name steht in project.name) */
const LINE_KEYS = ['ww', 'layout', 'customer', 'speed', 'kind', 'woodMax', 'woodMin', 'diaMax', 'z', 'floorT', 'beamH'] as const;

/** Eingabefeld eines Verkaufs-Felds im Dialog (auch für die Vorschau im Layout-Designer) */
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
  // 0.099: Feld mit Vorlage – wird automatisch zusammengesetzt, nicht zum Ausfüllen
  if (isAutoField(f)) {
    return `<label>${esc(f.label)} <span class="auto-in" title="Automatisch: ${esc(f.template || '(Vorlage noch leer)')}">
      <input name="${n}" value="${esc(v ?? '')}" readonly tabindex="-1" placeholder="${esc(f.template || 'automatisch')}" /><em>⚙ automatisch</em></span></label>`;
  }
  const req = f.fixed && f.key === 'name' ? ' required' : '';
  if (f.type === 'number') {
    const unit = f.fixed && f.key === 'z' ? 'mm (Z ab Nullpunkt)' : f.unit;
    // 0.309: Höhe Sägeboden / Stahlträger – leer = Standard (50 / 240), als Platzhalter sichtbar
    const ph = f.fixed && f.key === 'floorT' ? ` placeholder="${FLOOR_T_DEFAULT}"` : f.fixed && f.key === 'beamH' ? ` placeholder="${BEAM_H_DEFAULT}"` : '';
    return `<label>${esc(f.label)} <span class="unit-in"><input name="${n}" inputmode="decimal" value="${v ?? ''}"${ph} autocomplete="off" />${unit ? `<em>${esc(unit)}</em>` : ''}</span></label>`;
  }
  return `<label>${esc(f.label)} <input name="${n}" value="${esc(v ?? '')}"${req} autocomplete="off" /></label>`;
}

/**
 * Verkaufs-Infos (bis 0.095 „Verkaufs-Infos“) eingeben oder ändern. Aufbau (Reihenfolge, Trennlinien, Überschriften)
 * legt der Admin im Layout-Designer fest (0.085). Werte von Feldern, die nicht im Layout stehen, bleiben erhalten.
 * `kinds` = Linienarten aus anderen Anlagen (zum Auswählen vorgeschlagen).
 * 0.099 (Basti): Felder ausfüllen, mit **Fertig** wird alles auf einmal zentral gespeichert und der Dialog geschlossen
 * (✕ oder Esc speichern genauso). Felder mit Vorlage ({Variablen}) rechnen sich beim Tippen selbst aus.
 * `cancel` = es gibt „Abbrechen“ (✕/Esc verwerfen dann) – für neue Anlage und neue Version.
 */
export function openLineDialog(o: {
  title: string;
  value: LineForm;
  kinds?: string[];
  /** 0.084: eigene Felder aus dem Admin (TSM, TPM, TSE …) */
  fields?: LineFieldDef[];
  /** 0.085: Layout aus dem Admin (null = Standard) */
  layout?: LineLayout | null;
  /** Hinweis unter den Feldern */
  note?: string;
  /** Beschriftung des Speichern-Knopfs (Standard „Fertig“) */
  submitLabel?: string;
  /** mit „Abbrechen“ (nichts speichern) */
  cancel?: boolean;
  /** beim Klick auf Fertig; wirft es einen Fehler, bleibt der Dialog offen */
  onSave: (v: LineForm) => Promise<void> | void;
  /** nach dem Schließen; `saved` = es wurde gespeichert */
  onClose?: (saved: boolean) => void;
}) {
  const l = o.value.line;
  const fields = o.fields ?? [];
  const extra = l.extra ?? {};
  const entries = resolveLineLayout(o.layout, fields);
  const shown = entries.flatMap((e) => (e.kind === 'field' ? [e.field] : []));
  const valueOf = (f: LineFieldView) => (f.fixed ? (f.key === 'name' ? o.value.name : (l as Record<string, unknown>)[f.key] ?? (f.key === 'z' ? 0 : f.key === 'floorT' ? FLOOR_T_DEFAULT : f.key === 'beamH' ? BEAM_H_DEFAULT : undefined)) : extra[f.key]);
  const body = entries.map((e) => {
    if (e.kind === 'divider') return '<hr class="span2 line-sep" />';
    if (e.kind === 'heading') return `<h3 class="span2 line-head">${esc(e.text)}</h3>`;
    const wide = e.item.wide ? ' span2' : '';
    return `<div class="line-cell${wide}">${lineFieldInput(e.field, valueOf(e.field), o.kinds)}</div>`;
  }).join('');
  const inputName = (f: LineFieldView) => (f.fixed ? f.key : `x_${f.key}`);

  /** Formular lesen und prüfen – wirft bei falscher Eingabe einen Fehler mit Text */
  const read = (form: HTMLFormElement): LineForm => {
    const f = new FormData(form);
    const name = String(f.get('name') ?? '').trim();
    if (!name) fail(shown.find((x) => x.key === 'name' && isAutoField(x)) ? 'Der Name wird aus Variablen gebildet, ist aber leer – bitte die Felder dafür ausfüllen.' : 'Bitte einen Namen für die Anlage eingeben.');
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
    for (const [k, v] of Object.entries(nums)) (line as Record<string, unknown>)[k] = k === 'z' || k === 'floorT' || k === 'beamH' ? Math.round(v) : v;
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

  let saved = false;
  const dlg = openDialog({
    title: o.title,
    wide: true,
    submitLabel: o.submitLabel ?? 'Fertig',
    closeSubmits: !o.cancel,
    body: `
      <div class="line-form">
        ${body}
        <p class="muted small span2">${o.note ?? 'Mit <b>Fertig</b> wird alles gespeichert. Felder mit <b>⚙ automatisch</b> setzen sich aus anderen Feldern zusammen.'}</p>
      </div>`,
    onSubmit: async (form) => {
      refreshAuto();
      const v = read(form);
      await o.onSave(v);
      saved = true;
    },
    onClose: () => o.onClose?.(saved),
  });
  const form = dlg.querySelector('form')!;

  // ---------- Variablen (0.099): Felder mit Vorlage beim Tippen neu ausrechnen ----------
  const autos = shown.filter(isAutoField);
  function refreshAuto() {
    if (!autos.length) return;
    const f = new FormData(form);
    const raw: Record<string, unknown> = {};
    for (const fd of shown) {
      if (isAutoField(fd)) continue;
      const v = f.get(inputName(fd));
      const t = String(v ?? '').trim();
      const n = fd.type === 'number' ? num(v) : undefined;
      raw[fd.key] = n !== undefined && !Number.isNaN(n) ? n : t;
    }
    const vals = computeAutoValues(shown, raw);
    for (const fd of autos) {
      const inp = form.elements.namedItem(inputName(fd)) as HTMLInputElement | null;
      if (inp) inp.value = vals[fd.key] ?? '';
    }
  }
  form.addEventListener('input', refreshAuto);
  form.addEventListener('change', refreshAuto);
  refreshAuto();
  const first = [...form.querySelectorAll<HTMLInputElement>('.line-form input:not([readonly]):not([type=radio]), .line-form select')][0];
  first?.focus();
  return dlg;
}

/** Linienarten, die schon in Anlagen vorkommen (Vorschläge im Dialog) */
export function lineKinds(projects: Project[]): string[] {
  return [...new Set(projects.map((p) => p.line?.kind?.trim()).filter((k): k is string => !!k))].sort((a, b) => a.localeCompare(b, 'de'));
}
