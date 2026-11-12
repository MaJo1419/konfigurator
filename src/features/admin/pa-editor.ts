import { evalExpr, newQuader, newVar, newZylinder, num, paId, MAX_REPEAT, type PaAxis, type PaDef, type PaElement, type PaExpr, type PaVar } from '@/domain/generators/pa';
import type { GenValues } from '@/domain/generators';
import { esc } from '@/ui/dom';

/**
 * 0.105 PA-Editor im Reiter „Bauart“ (Familie „Eigene PA“).
 * Variablen anlegen/löschen, Elemente (Quader, Zylinder) anlegen, ein-/ausblenden, kopieren, löschen;
 * je Element Maße, Position (Mittelpunkt), Drehung, Farbe und Wiederholen entlang einer Achse.
 * Jedes Maß ist eine Zahl oder eine Variable mit Rechenschritt (× + − Zahl).
 * Der ganze Stand liegt als JSON im versteckten Feld „pa-json“ (gelesen von readGen), die Auswahl in data-selected.
 * Die Felder haben bewusst kein name-Attribut, damit sie nicht mit den übrigen Formularfeldern kollidieren.
 */

const AXES: PaAxis[] = ['x', 'y', 'z'];
const AXIS_LABEL: Record<PaAxis, string> = { x: 'X (quer)', y: 'Y (Förderrichtung)', z: 'Z (hoch)' };
const fmt = (x: number) => (Math.round(x * 10) / 10).toLocaleString('de-DE');

export function paEditorHtml(def: PaDef): string {
  return `<input type="hidden" name="pa-json" value="${esc(JSON.stringify(def))}" data-pa-json data-selected="${esc(def.elements[0]?.id ?? '')}" />
  <fieldset>
    <legend>Variablen</legend>
    <p class="muted small">Variablen sind die Werte, die man im Konfigurator je Position einstellt (ohne Haken „einstellbar“ gilt immer der Standard). In den Elementen kannst du jedes Maß aus einer Variablen rechnen lassen.</p>
    <div data-pa-vars></div>
    <button type="button" class="btn small" data-pa="add-var">＋ Variable</button>
  </fieldset>
  <fieldset>
    <legend>Elemente</legend>
    <p class="muted small">Klick auf ein Element (hier oder in der 3D-Ansicht) zeigt seine Einstellungen. 👁 blendet aus, ⧉ kopiert, 🗑 löscht.</p>
    <div class="pa-list" data-pa-list></div>
    <div class="row-btns">
      <button type="button" class="btn small" data-pa="add-quader">＋ Quader</button>
      <button type="button" class="btn small" data-pa="add-zylinder">＋ Zylinder</button>
    </div>
  </fieldset>
  <fieldset data-pa-props></fieldset>`;
}

/** Editor verdrahten. `changed(structural)` nach jeder Änderung; reine Auswahl ruft `selected()` */
export function bindPaEditor(body: HTMLElement, hooks: { selected: () => void; values: (def: PaDef) => GenValues }): void {
  const hidden = body.querySelector<HTMLInputElement>('[data-pa-json]');
  if (!hidden) return;
  let def: PaDef;
  try { def = JSON.parse(hidden.value) as PaDef; } catch { def = { vars: [], elements: [] }; }
  def.vars ??= []; def.elements ??= [];
  let sel = hidden.dataset.selected ?? '';
  const varsBox = body.querySelector<HTMLElement>('[data-pa-vars]')!;
  const list = body.querySelector<HTMLElement>('[data-pa-list]')!;
  const props = body.querySelector<HTMLElement>('[data-pa-props]')!;

  /** Stand speichern; `edit` = echte Änderung (Formular wird „nicht gespeichert“, 3D neu) */
  const commit = (edit = true) => {
    hidden.value = JSON.stringify(def);
    hidden.dataset.selected = sel;
    if (edit) hidden.dispatchEvent(new Event('input', { bubbles: true }));
    else hooks.selected();
  };
  const current = () => def.elements.find((e) => e.id === sel);

  // ---------- Variablen ----------
  const drawVars = () => {
    if (!def.vars.length) { varsBox.innerHTML = '<p class="muted small">Noch keine Variablen.</p>'; return; }
    const inp = (v: PaVar, f: keyof PaVar, label: string, type = 'number') =>
      `<td><input type="${type}" ${type === 'number' ? 'inputmode="decimal" step="any"' : ''} data-var="${esc(v.id)}" data-f="${f}" value="${esc(v[f] ?? '')}" aria-label="${label} ${esc(v.name)}" /></td>`;
    varsBox.innerHTML = `<div class="table-scroll"><table class="gen-table pa-vars">
      <thead><tr><th>Name</th><th>Einheit</th><th>Standard</th><th>Min</th><th>Max</th><th>Raster</th><th>einstellbar</th><th></th></tr></thead>
      <tbody>${def.vars.map((v) => `<tr${v.editable === false ? ' class="off"' : ''}>
        ${inp(v, 'name', 'Name', 'text')}${inp(v, 'unit', 'Einheit', 'text')}${inp(v, 'default', 'Standard')}${inp(v, 'min', 'Kleinster Wert')}${inp(v, 'max', 'Größter Wert')}${inp(v, 'step', 'Raster')}
        <td class="c"><input type="checkbox" data-var="${esc(v.id)}" data-f="editable" ${v.editable !== false ? 'checked' : ''} aria-label="${esc(v.name)} im Konfigurator einstellbar" /></td>
        <td class="c"><button type="button" class="icon-btn" data-pa="del-var" data-id="${esc(v.id)}" title="Variable löschen" aria-label="Variable ${esc(v.name)} löschen">🗑</button></td>
      </tr>`).join('')}</tbody></table></div>`;
  };
  varsBox.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const v = def.vars.find((x) => x.id === t.dataset.var);
    if (!v) return;
    const f = t.dataset.f as keyof PaVar;
    if (f === 'editable') { v.editable = t.checked; t.closest('tr')?.classList.toggle('off', !t.checked); }
    else if (f === 'name' || f === 'unit') (v[f] as string) = t.value;
    else { const n = Number(t.value.replace(',', '.')); if (Number.isFinite(n)) (v[f] as number) = n; }
    commit();
    if (f === 'name') { drawList(); drawProps(); } else refreshValues();
  });

  // ---------- Elementliste ----------
  const shapeIcon = (el: PaElement) => (el.shape === 'zylinder' ? '◯' : '▭');
  const repeatCount = (el: PaElement) => (el.repeat ? Math.round(evalExpr(el.repeat.count, hooks.values(def))) : 1);
  const drawList = () => {
    list.innerHTML = def.elements.map((el) => {
      const n = repeatCount(el);
      return `<div class="pa-row${el.id === sel ? ' on' : ''}${el.visible ? '' : ' off'}" data-el="${esc(el.id)}">
        <button type="button" class="pa-name" data-pa="select" aria-pressed="${el.id === sel}"><span class="pa-icon" style="color:${esc(el.color)}">${shapeIcon(el)}</span> ${esc(el.name || 'Element')}${n !== 1 ? ` <span class="muted small">× ${n}</span>` : ''}</button>
        <button type="button" class="icon-btn" data-pa="eye" aria-pressed="${!el.visible}" title="${el.visible ? 'Ausblenden' : 'Einblenden'}" aria-label="${esc(el.name)} ${el.visible ? 'ausblenden' : 'einblenden'}">${el.visible ? '👁' : '◌'}</button>
        <button type="button" class="icon-btn" data-pa="dup" title="Kopieren" aria-label="${esc(el.name)} kopieren">⧉</button>
        <button type="button" class="icon-btn" data-pa="del" title="Löschen" aria-label="${esc(el.name)} löschen">🗑</button>
      </div>`;
    }).join('') || '<p class="muted small">Noch keine Elemente. Leg mit „＋ Quader“ oder „＋ Zylinder“ das erste an.</p>';
  };

  // ---------- Einstellungen des gewählten Elements ----------
  const exprHtml = (path: string, e: PaExpr, label: string, unit = 'mm') => {
    const opts = def.vars.map((v) => `<option value="${esc(v.id)}" ${e.ref === v.id ? 'selected' : ''}>${esc(v.name || 'Variable')}</option>`).join('');
    const op = e.op ?? '*';
    return `<div class="pa-expr" data-path="${path}">
      <span class="pa-label">${esc(label)}</span>
      <select data-ref aria-label="${esc(label)}: Zahl oder Variable"><option value="">Zahl</option>${opts}</select>
      <select data-op aria-label="${esc(label)}: Rechenschritt" ${e.ref ? '' : 'hidden'}>
        <option value="*" ${op === '*' ? 'selected' : ''}>×</option><option value="+" ${op === '+' ? 'selected' : ''}>+</option><option value="-" ${op === '-' ? 'selected' : ''}>−</option>
      </select>
      <input type="number" inputmode="decimal" step="any" data-n value="${e.n}" aria-label="${esc(label)}: Zahl" />
      <span class="muted small pa-val" data-val>${e.ref ? `= ${fmt(evalExpr(e, hooks.values(def)))}${unit ? ` ${unit}` : ''}` : unit}</span>
    </div>`;
  };
  const drawProps = () => {
    const el = current();
    if (!el) { props.hidden = true; props.innerHTML = ''; return; }
    props.hidden = false;
    el.repeat ??= { count: num(1), pitch: num(500), axis: 'y' };
    el.rot ??= [0, 0, 0];
    const cyl = el.shape === 'zylinder';
    const axisSel = (attr: string, v: PaAxis, label: string) => `<label>${label}<select ${attr}>${AXES.map((a) => `<option value="${a}" ${a === v ? 'selected' : ''}>${AXIS_LABEL[a]}</option>`).join('')}</select></label>`;
    props.innerHTML = `<legend>${cyl ? 'Zylinder' : 'Quader'}: ${esc(el.name)}</legend>
      <div class="grid2">
        <label>Name<input type="text" data-f="name" value="${esc(el.name)}" /></label>
        <label>Farbe<input type="color" data-f="color" value="${esc(el.color)}" /></label>
      </div>
      <h4 class="pa-h">Maße</h4>
      ${cyl
        ? `${exprHtml('size.x', el.size.x, 'Durchmesser')}${exprHtml('size.y', el.size.y, 'Länge')}${axisSel('data-f="axis"', el.axis ?? 'z', 'Achse (Länge liegt in)')}`
        : `${exprHtml('size.x', el.size.x, 'Breite X')}${exprHtml('size.y', el.size.y, 'Länge Y')}${exprHtml('size.z', el.size.z, 'Höhe Z')}`}
      <h4 class="pa-h">Position (Mittelpunkt, ab Nullpunkt)</h4>
      ${exprHtml('pos.x', el.pos.x, 'X')}${exprHtml('pos.y', el.pos.y, 'Y')}${exprHtml('pos.z', el.pos.z, 'Z')}
      <h4 class="pa-h">Drehung um den Mittelpunkt (Grad)</h4>
      <div class="grid3">${AXES.map((a, i) => `<label>um ${a.toUpperCase()}<input type="number" inputmode="decimal" step="any" data-rot="${i}" value="${el.rot![i]}" /></label>`).join('')}</div>
      <h4 class="pa-h">Wiederholen</h4>
      <p class="muted small">Anzahl = Stück insgesamt (1 = nur dieses), Abstand von Mitte zu Mitte, höchstens ${MAX_REPEAT} Stück.</p>
      ${exprHtml('repeat.count', el.repeat.count, 'Anzahl', 'Stück')}${exprHtml('repeat.pitch', el.repeat.pitch, 'Abstand')}
      ${axisSel('data-f="repeat-axis"', el.repeat.axis, 'Richtung')}`;
  };
  /** nur die „= …“-Werte und die Stückzahlen neu (Felder behalten den Fokus) */
  const refreshValues = () => {
    const el = current();
    const values = hooks.values(def);
    props.querySelectorAll<HTMLElement>('.pa-expr').forEach((row) => {
      const e = el && exprAt(el, row.dataset.path!);
      const out = row.querySelector<HTMLElement>('[data-val]')!;
      const unit = row.dataset.path === 'repeat.count' ? 'Stück' : 'mm';
      out.textContent = e?.ref ? `= ${fmt(evalExpr(e, values))} ${unit}` : unit;
    });
    if (el) {
      const n = repeatCount(el);
      const nameBtn = list.querySelector<HTMLElement>(`[data-el="${CSS.escape(el.id)}"] .pa-name`);
      if (nameBtn) nameBtn.innerHTML = `<span class="pa-icon" style="color:${esc(el.color)}">${shapeIcon(el)}</span> ${esc(el.name || 'Element')}${n !== 1 ? ` <span class="muted small">× ${n}</span>` : ''}`;
    }
  };

  const onProp = (e: Event) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    const el = current();
    if (!el) return;
    const row = t.closest<HTMLElement>('.pa-expr');
    if (row) {
      const ex = exprAt(el, row.dataset.path!);
      if (!ex) return;
      if (t.matches('[data-ref]')) {
        const before = ex.ref;
        ex.ref = t.value || undefined;
        if (!ex.ref) { delete ex.op; delete ex.ref; }
        else if (!before) { ex.op = '*'; ex.n = 1; row.querySelector<HTMLInputElement>('[data-n]')!.value = '1'; }
        row.querySelector<HTMLSelectElement>('[data-op]')!.hidden = !ex.ref;
      } else if (t.matches('[data-op]')) ex.op = t.value as PaExpr['op'];
      else if (t.matches('[data-n]')) { const n = Number(t.value.replace(',', '.')); if (!Number.isFinite(n)) return; ex.n = n; }
      commit(); refreshValues();
      return;
    }
    if (t.dataset.rot !== undefined) {
      const n = Number(t.value.replace(',', '.'));
      if (!Number.isFinite(n)) return;
      el.rot![Number(t.dataset.rot)] = n;
    } else if (t.dataset.f === 'name') {
      el.name = t.value;
      props.querySelector('legend')!.textContent = `${el.shape === 'zylinder' ? 'Zylinder' : 'Quader'}: ${el.name}`;
    } else if (t.dataset.f === 'color') el.color = t.value;
    else if (t.dataset.f === 'axis') el.axis = t.value as PaAxis;
    else if (t.dataset.f === 'repeat-axis') el.repeat!.axis = t.value as PaAxis;
    else return;
    commit(); refreshValues();
  };
  props.addEventListener('input', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') onProp(e); });
  props.addEventListener('change', (e) => { if ((e.target as HTMLElement).tagName === 'SELECT') onProp(e); });

  // ---------- Knöpfe ----------
  const select = (id: string) => { sel = id; drawList(); drawProps(); commit(false); };
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pa]');
    if (!b || !body.contains(b)) return;
    e.preventDefault();
    const id = b.closest<HTMLElement>('[data-el]')?.dataset.el ?? '';
    const el = def.elements.find((x) => x.id === id);
    const name = (base: string) => {
      let i = 1;
      while (def.elements.some((x) => x.name === `${base} ${i}`) || def.vars.some((x) => x.name === `${base} ${i}`)) i++;
      return `${base} ${i}`;
    };
    switch (b.dataset.pa) {
      case 'select': if (el) select(el.id); return;
      case 'add-quader': case 'add-zylinder': {
        const n = b.dataset.pa === 'add-quader' ? newQuader(name('Quader')) : newZylinder(name('Zylinder'));
        def.elements.push(n); sel = n.id; break;
      }
      case 'add-var': def.vars.push(newVar(name('Variable'))); break;
      case 'del-var': {
        const v = def.vars.find((x) => x.id === b.dataset.id);
        if (!v) return;
        const used = def.elements.filter((x) => allExprs(x).some((ex) => ex.ref === v.id));
        if (used.length && !confirm(`„${v.name}“ wird in ${used.map((x) => x.name).join(', ')} benutzt. Dort wird stattdessen die feste Zahl mit dem Standardwert eingetragen. Löschen?`)) return;
        const values = hooks.values(def);
        for (const x of def.elements) for (const ex of allExprs(x)) if (ex.ref === v.id) { ex.n = Math.round(evalExpr(ex, values) * 1000) / 1000; delete ex.ref; delete ex.op; }
        def.vars = def.vars.filter((x) => x !== v);
        break;
      }
      case 'eye': if (!el) return; el.visible = !el.visible; break;
      case 'dup': {
        if (!el) return;
        const copy: PaElement = { ...JSON.parse(JSON.stringify(el)) as PaElement, id: paId('e'), name: `${el.name} Kopie` };
        def.elements.splice(def.elements.indexOf(el) + 1, 0, copy);
        sel = copy.id;
        break;
      }
      case 'del':
        if (!el || !confirm(`„${el.name}“ löschen?`)) return;
        def.elements = def.elements.filter((x) => x !== el);
        if (sel === el.id) sel = def.elements[0]?.id ?? '';
        break;
      default: return;
    }
    drawVars(); drawList(); drawProps();
    commit();
  });

  // Klick in der 3D-Ansicht (asset-page schickt „pa-pick“ mit der Kennung des Elements)
  body.closest('form')?.addEventListener('pa-pick', (e) => {
    const id = (e as CustomEvent<string | null>).detail;
    if (id && def.elements.some((x) => x.id === id) && id !== sel) select(id);
  });

  drawVars(); drawList(); drawProps();
}

/** Ausdruck an einem Pfad wie „size.x“ oder „repeat.count“ */
function exprAt(el: PaElement, path: string): PaExpr | undefined {
  const [a, b] = path.split('.') as ['size' | 'pos' | 'repeat', string];
  if (a === 'repeat') return el.repeat?.[b as 'count' | 'pitch'];
  return el[a]?.[b as PaAxis];
}

function allExprs(el: PaElement): PaExpr[] {
  return [el.size.x, el.size.y, el.size.z, el.pos.x, el.pos.y, el.pos.z, ...(el.repeat ? [el.repeat.count, el.repeat.pitch] : [])];
}
