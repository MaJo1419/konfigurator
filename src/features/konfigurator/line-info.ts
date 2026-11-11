import type { LineFieldDef, LineInfo, Project } from '@/domain/catalog';
import { fail, openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/** Felder des Linien-Infos-Dialogs (0.072) */
export interface LineForm { name: string; line: LineInfo }

const num = (v: FormDataEntryValue | null): number | undefined => {
  const s = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
const txt = (v: FormDataEntryValue | null) => String(v ?? '').trim() || undefined;

/**
 * Linien-Infos eingeben oder ändern: WW-Seite, Name, Layoutnummer, Kunde, Geschwindigkeit, Linienart, Max/Min Holz, Max Durchmesser (0.079), Höhe erstes Element.
 * `kinds` = Linienarten aus anderen Anlagen (zum Auswählen vorgeschlagen).
 */
export function openLineDialog(o: {
  title: string;
  submitLabel: string;
  value: LineForm;
  kinds?: string[];
  /** 0.084: eigene Linien-Felder aus dem Admin (TSM, TPM, TSE …) */
  fields?: LineFieldDef[];
  onSave: (v: LineForm) => Promise<void> | void;
}) {
  const l = o.value.line;
  const ww = (v: string, text: string) =>
    `<label class="seg-opt"><input type="radio" name="ww" value="${v}" ${(l.ww ?? '') === v ? 'checked' : ''} /><span>${text}</span></label>`;
  const fields = o.fields ?? [];
  const extra = l.extra ?? {};
  const extraHtml = fields.map((f) => {
    const name = `x_${esc(f.key)}`;
    const v = extra[f.key];
    if (f.type === 'select') {
      const opts = f.options ?? [];
      const cur = v === undefined ? '' : String(v);
      const gone = cur && !opts.includes(cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (nicht mehr in der Liste)</option>` : '';
      return `<label>${esc(f.label)} <select name="${name}">
        <option value="">${opts.length ? '– bitte wählen –' : '– noch keine Werte im Admin –'}</option>${gone}
        ${opts.map((x) => `<option value="${esc(x)}" ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    }
    if (f.type === 'number') {
      return `<label>${esc(f.label)} <span class="unit-in"><input name="${name}" inputmode="decimal" value="${v ?? ''}" autocomplete="off" />${f.unit ? `<em>${esc(f.unit)}</em>` : ''}</span></label>`;
    }
    return `<label>${esc(f.label)} <input name="${name}" value="${esc(v ?? '')}" autocomplete="off" /></label>`;
  }).join('');
  const dlg = openDialog({
    title: o.title,
    submitLabel: o.submitLabel,
    wide: true,
    body: `
      <div class="line-form">
        <label class="span2">Name der Anlage <input name="name" value="${esc(o.value.name)}" required autocomplete="off" /></label>
        <div class="span2 line-ww"><span>Werkzeugwechselseite</span>
          <div class="seg-radio">${ww('WWR', 'WWR · rechts')}${ww('WWL', 'WWL · links')}${ww('', 'noch offen')}</div></div>
        <label>Layoutnummer <input name="layout" value="${esc(l.layout ?? '')}" autocomplete="off" /></label>
        <label>Kunde <input name="customer" value="${esc(l.customer ?? '')}" autocomplete="off" /></label>
        <label>Geschwindigkeit <span class="unit-in"><input name="speed" inputmode="decimal" value="${l.speed ?? ''}" autocomplete="off" /><em>m/min</em></span></label>
        <label>Linienart <input name="kind" list="line-kinds" value="${esc(l.kind ?? '')}" autocomplete="off" />
          <datalist id="line-kinds">${(o.kinds ?? []).map((k) => `<option value="${esc(k)}"></option>`).join('')}</datalist></label>
        <label>Max Holz <span class="unit-in"><input name="woodMax" inputmode="decimal" value="${l.woodMax ?? ''}" autocomplete="off" /><em>mm</em></span></label>
        <label>Min Holz <span class="unit-in"><input name="woodMin" inputmode="decimal" value="${l.woodMin ?? ''}" autocomplete="off" /><em>mm</em></span></label>
        <label>Max Durchmesser <span class="unit-in"><input name="diaMax" inputmode="decimal" value="${l.diaMax ?? ''}" autocomplete="off" /><em>mm</em></span></label>
        ${extraHtml}
        <label class="span2">Höhe erstes Element <span class="unit-in"><input name="z" inputmode="decimal" value="${l.z ?? 0}" autocomplete="off" /><em>mm (Z ab Nullpunkt)</em></span></label>
        <p class="muted small span2">Alles lässt sich später über den Knopf <b>ℹ Linien-Infos</b> oben in der Anlage ändern.</p>
      </div>`,
    onSubmit: async (form) => {
      const f = new FormData(form);
      const name = String(f.get('name') ?? '').trim();
      if (!name) fail('Bitte einen Namen für die Anlage eingeben.');
      const speed = num(f.get('speed'));
      if (Number.isNaN(speed)) fail('Geschwindigkeit bitte als Zahl eingeben (m/min).');
      const woodMax = num(f.get('woodMax')), woodMin = num(f.get('woodMin')), diaMax = num(f.get('diaMax'));
      if (Number.isNaN(woodMax)) fail('Max Holz bitte als Zahl in mm eingeben.');
      if (Number.isNaN(woodMin)) fail('Min Holz bitte als Zahl in mm eingeben.');
      if (Number.isNaN(diaMax)) fail('Max Durchmesser bitte als Zahl in mm eingeben.');
      if (woodMax !== undefined && woodMin !== undefined && woodMin > woodMax) fail('Min Holz ist größer als Max Holz.');
      const z = num(f.get('z'));
      if (Number.isNaN(z)) fail('Höhe bitte als Zahl in mm eingeben.');
      const wwv = String(f.get('ww') ?? '');
      const line: LineInfo = {};
      if (wwv === 'WWR' || wwv === 'WWL') line.ww = wwv;
      const layout = txt(f.get('layout')), customer = txt(f.get('customer')), kind = txt(f.get('kind'));
      if (layout) line.layout = layout;
      if (customer) line.customer = customer;
      if (speed !== undefined) line.speed = speed;
      if (kind) line.kind = kind;
      if (woodMax !== undefined) line.woodMax = woodMax;
      if (woodMin !== undefined) line.woodMin = woodMin;
      if (diaMax !== undefined) line.diaMax = diaMax;
      line.z = Math.round(z ?? 0);
      // 0.084: eigene Felder; Werte gelöschter Felder bleiben erhalten
      const nextExtra: Record<string, string | number> = { ...extra };
      for (const fd of fields) {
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
      if (Object.keys(nextExtra).length) line.extra = nextExtra;
      await o.onSave({ name, line });
    },
  });
  dlg.querySelector<HTMLInputElement>('input[name=name]')?.focus();
  return dlg;
}

/** Linienarten, die schon in Anlagen vorkommen (Vorschläge im Dialog) */
export function lineKinds(projects: Project[]): string[] {
  return [...new Set(projects.map((p) => p.line?.kind?.trim()).filter((k): k is string => !!k))].sort((a, b) => a.localeCompare(b, 'de'));
}
