import { normalizeKurz } from '@/domain/placement';
import {
  allExprs, angleToHeight, defExprs, evalExpr, newAngle, newAusschnitt, paAngleLen, newBaustein, newExtrusion, newKette, newQuader, newToggle, newVar, newZylinder, num, paCount, paId, paNames, paTurnMatrix, sketchDimsOf, evalFormula, MAX_REPEAT,
  type PaAxis, type PaDef, type PaDir, type PaElement, type PaExpr, type PaPlane, type PaRepeat, type PaVar,
} from '@/domain/generators/pa';
import { openSketcher, sketchSummary, sketchThumb } from '../sketcher/sketcher';
import type { GenValues } from '@/domain/generators';
import { partDims as dimsOfPart, partPreview, type Part } from '@/domain/catalog';
import { openDialog } from '@/ui/dialog';
import { esc } from '@/ui/dom';

/**
 * PA-Editor im Reiter „Bauart“ (Familie „Eigene PA“).
 * 0.105 Variablen, Quader/Zylinder, Maße aus Zahl oder Variable, Wiederholen, 👁 ⧉ 🗑, Klick im 3D.
 * 0.106 Formeln, Kanten runden/fasen, zweite Wiederhol-Richtung, Ziehen im 3D (Ereignis „pa-move“).
 * 0.106 Ausschnitte, 0.106 Ketten (Schlaufe), 0.106 Optionen (Schalter-Variablen, „nur wenn“) und Preis je Stück.
 * 0.113 Bausteine: 3D-Teile aus der Bibliothek (Admin „Bausteine“) als Element, Größe kommt aus dem Modell.
 * 0.115 Extrusion: Skizze zeichnen (eigenes Fenster) und in die Tiefe ziehen; Ausschnitt auch mit Form „Skizze“.
 * 0.118 neuer Skizzierer (Linie, Bogen, Kreis, Rechteck, Trimmen, Rundung, Löcher), beidseitig ziehen mit zwei Tiefen.
 * 0.108 Winkel-Variablen (° oder Höhe in mm), Drehung der ganzen PA um den Nullpunkt, Drehung der Elemente als Ausdruck.
 * Der ganze Stand liegt als JSON im versteckten Feld „pa-json“ (gelesen von readGen), die Auswahl in data-selected.
 * Die Felder haben bewusst kein name-Attribut, damit sie nicht mit den übrigen Formularfeldern kollidieren.
 */

const AXES: PaAxis[] = ['x', 'y', 'z'];
const AXIS_LABEL: Record<PaAxis, string> = { x: 'X (quer)', y: 'Y (Förderrichtung)', z: 'Z (hoch)' };
const SHAPE_LABEL: Record<PaElement['shape'], string> = { quader: 'Quader', zylinder: 'Zylinder', ausschnitt: 'Ausschnitt', kette: 'Kette', baustein: 'Baustein', extrusion: 'Extrusion' };
const SHAPE_ICON: Record<PaElement['shape'], string> = { quader: '▭', zylinder: '◯', ausschnitt: '⬚', kette: '⊂⊃', baustein: '⚙', extrusion: '⬠' };
const PLANE_LABEL: Record<PaPlane, string> = { xy: 'Draufsicht (X/Y, gezogen nach oben in Z)', xz: 'Vorderansicht (X/Z, gezogen in Förderrichtung Y)', yz: 'Seitenansicht (Y/Z, gezogen quer in X)' };
const DIR_LABEL: Record<PaPlane, Record<PaDir, string>> = {
  xy: { plus: 'nach oben (+Z)', minus: 'nach unten (−Z)', sym: 'symmetrisch (halb/halb)', both: 'beidseitig (zwei Tiefen)' },
  xz: { plus: 'in Förderrichtung (+Y)', minus: 'gegen Förderrichtung (−Y)', sym: 'symmetrisch (halb/halb)', both: 'beidseitig (zwei Tiefen)' },
  yz: { plus: 'nach rechts (+X)', minus: 'nach links (−X)', sym: 'symmetrisch (halb/halb)', both: 'beidseitig (zwei Tiefen)' },
};
const fmt = (x: number) => (Number.isFinite(x) ? (Math.round(x * 10) / 10).toLocaleString('de-DE') : '?');
const FORMULA = '=f';

/** fixed = 0.114 selbst gebauter Baustein: feste Maße, keine Variablen, keine Drehung der ganzen PA */
export function paEditorHtml(def: PaDef, fixed = false): string {
  return `<input type="hidden" name="pa-json" value="${esc(JSON.stringify(def))}" data-pa-json data-selected="${esc(def.elements[0]?.id ?? '')}" />
  <fieldset${fixed ? ' hidden' : ''}>
    <legend>Variablen (Maße) und GO</legend>
    <p class="muted small">Variablen sind Maße, die man im Konfigurator je Position einstellt (ohne Haken „einstellbar“ gilt immer der Standard). <strong>GO (grafische Optionen)</strong> sind Schalter ja/nein: sie blenden Elemente im 3D ein oder aus (beim Element unter „Sichtbar: nur mit …“) und können einen eigenen Aufpreis haben. In den Elementen kannst du jedes Maß aus Variablen rechnen lassen. Nicht grafische Optionen (z. B. Motoren) sind NGO und stehen im Reiter „NGO (nicht grafisch)“.</p>
    <div data-pa-vars></div>
    <div class="row-btns">
      <button type="button" class="btn small" data-pa="add-var">＋ Variable</button>
      <button type="button" class="btn small" data-pa="add-toggle" title="Grafische Option: Schalter ja/nein, blendet Elemente ein/aus, mit Aufpreis">＋ GO (grafische Option)</button>
      <button type="button" class="btn small" data-pa="add-angle" title="Winkel in Grad, im Konfigurator auch als Höhenunterschied in mm einzugeben">＋ Winkel (° oder mm)</button>
    </div>
  </fieldset>
  <fieldset${fixed ? ' hidden' : ''}>
    <legend>Vorkonfigurationen (Standort in der Linie)</legend>
    <p class="muted small">Eine Vorkonfiguration füllt Variablen und GO im Konfigurator automatisch aus, z. B. „Pos. 1 nach ZD1“. Jede Zeile: Variable ← Formel. In Formeln gehen die Variablen dieser PA und <strong>Min Holz</strong>, <strong>Max Holz</strong>, <strong>Geschwindigkeit</strong> aus den Verkaufs-Infos; <strong>max(a; b)</strong> = größerer Wert, <strong>aufrunden(…)</strong> auf ganze Zahl. <strong>Abstand Vorgänger</strong> = Abstand in Förderrichtung vom Nullpunkt (Basis) der Maschine davor bis zum Anfang dieser PA, wird in der Anlage selbst gemessen (Test 600). Beispiel Anzahl Rollen ← aufrunden((Max Holz + 2300 - Abstand Vorgänger) / 800). GO: 1 = ein, 0 = aus. Steht bei „automatisch nach“ ein Kurzzeichen, wird sie beim Ansetzen dahinter gleich gewählt: ZD = hinter jedem ZD, ZD1 = nur hinter ZD1 (mehrere mit Komma, z. B. ZD1, ZD3). Ändert sich Max Holz in der Anlage, rechnet sie neu. Werte hier mit Testwerten (Min Holz 3000, Max Holz 6000, Geschwindigkeit 100, Abstand Vorgänger 600).</p>
    <div data-pa-presets></div>
    <div class="row-btns"><button type="button" class="btn small" data-pa="add-preset">＋ Vorkonfiguration</button></div>
  </fieldset>
  <fieldset${fixed ? ' hidden' : ''}>
    <legend>Drehung der ganzen PA</legend>
    <p class="muted small">Dreht alle Elemente und die Anschlusspunkte um den Nullpunkt: erst um X, dann um Y, dann um Z (Grad). Für ein Steigband „um X“ = Winkel-Variable: positiv = steigt in Förderrichtung. Im Konfigurator bleibt der Einfügepunkt am Anschlusspunkt.</p>
    <div data-pa-turn></div>
  </fieldset>
  <fieldset>
    <legend>Elemente</legend>
    <p class="muted small">Klick auf ein Element (hier oder in der 3D-Ansicht) zeigt seine Einstellungen; in der 3D-Ansicht kannst du es an den Pfeilen verschieben (Raster 10 mm). 👁 blendet aus, ⧉ kopiert, 🗑 löscht.</p>
    <div class="pa-list" data-pa-list></div>
    <div class="row-btns">
      <button type="button" class="btn small" data-pa="add-quader">＋ Quader</button>
      <button type="button" class="btn small" data-pa="add-zylinder">＋ Zylinder</button>
      <button type="button" class="btn small" data-pa="add-ausschnitt" title="Körper, der aus anderen Elementen herausgeschnitten wird">＋ Ausschnitt</button>
      <button type="button" class="btn small" data-pa="add-kette" title="Kette oder Riemen als Schlaufe zwischen zwei Rädern">＋ Kette</button>
      <button type="button" class="btn small" data-pa="add-extrusion" title="Umriss zeichnen und in die Tiefe ziehen (z. B. Blechwinkel, Konsole, Profil)">＋ Skizze (Extrusion)</button>
      <button type="button" class="btn small" data-pa="add-baustein" title="3D-Teil aus der Bibliothek (Admin → Bausteine), z. B. ein Motor">＋ Baustein</button>
      <button type="button" class="btn small" data-pa="face-sketch" aria-pressed="false" title="Im 3D auf eine Fläche eines Körpers klicken: die neue Skizze liegt genau dort (ansetzen oder entfernen)">＋ Skizze auf Fläche</button>
    </div>
    <p class="small pa-face-note" data-face-note role="status" hidden></p>
  </fieldset>
  <fieldset data-pa-props></fieldset>`;
}

/** Editor verdrahten. Jede Änderung löst „input“ am versteckten Feld aus; reine Auswahl ruft `selected()` */
export function bindPaEditor(body: HTMLElement, hooks: { selected: () => void; values: (def: PaDef) => GenValues; parts?: () => Part[]; fixed?: boolean }): void {
  const hidden = body.querySelector<HTMLInputElement>('[data-pa-json]');
  if (!hidden) return;
  let def: PaDef;
  try { def = JSON.parse(hidden.value) as PaDef; } catch { def = { vars: [], elements: [] }; }
  def.vars ??= []; def.elements ??= [];
  const parts = () => hooks.parts?.() ?? [];
  const partDims = (p: Part): [number, number, number] => { const m = dimsOfPart(p); return m ? [m.breite, m.laenge, m.hoehe] : [100, 100, 100]; };
  // 0.113: Maße der Bausteine aus der Bibliothek nachziehen (neues Modell hochgeladen)
  let partsChanged = false;
  for (const el of def.elements) {
    if (el.shape !== 'baustein' || !el.part) continue;
    const p = parts().find((x) => x.id === el.part!.id);
    if (!p) continue;
    const d = partDims(p);
    if (d.some((v, i) => v !== el.part!.dims[i])) { el.part.dims = d; partsChanged = true; }
  }
  if (partsChanged) hidden.value = JSON.stringify(def);
  let sel = hidden.dataset.selected ?? '';
  const varsBox = body.querySelector<HTMLElement>('[data-pa-vars]')!;
  const list = body.querySelector<HTMLElement>('[data-pa-list]')!;
  const props = body.querySelector<HTMLElement>('[data-pa-props]')!;
  const turnBox = body.querySelector<HTMLElement>('[data-pa-turn]')!;
  const presetBox = body.querySelector<HTMLElement>('[data-pa-presets]')!;

  const commit = (edit = true) => {
    hidden.value = JSON.stringify(def);
    hidden.dataset.selected = sel;
    if (edit) hidden.dispatchEvent(new Event('input', { bubbles: true }));
    else hooks.selected();
  };
  const current = () => def.elements.find((e) => e.id === sel);
  const scope = () => { const v = hooks.values(def); return { v, names: paNames(def, v) }; };

  // ---------- Variablen und Optionen ----------
  const lenOptions = (v: PaVar) => {
    const len = v.angle!.len;
    const others = def.vars.filter((x) => !x.toggle && !x.angle);
    return `<option value="">feste Zahl</option>${others.map((x) => `<option value="${esc(x.id)}" ${len.ref === x.id ? 'selected' : ''}>${esc(x.name || 'Variable')}</option>`).join('')}`;
  };
  const angleRow = (v: PaVar) => {
    const len = v.angle!.len;
    return `<tr class="pa-angle-sub"><td colspan="8"><div class="pa-angle">
      <span class="muted small">Im Konfigurator auch als Höhenunterschied in mm. Höhe = sin(Winkel) × Bezugslänge:</span>
      <select data-var="${esc(v.id)}" data-f="angle-ref" aria-label="Bezugslänge von ${esc(v.name)}">${lenOptions(v)}</select>
      ${len.ref ? '' : `<input type="number" inputmode="decimal" step="any" data-var="${esc(v.id)}" data-f="angle-n" value="${len.n}" aria-label="Bezugslänge in mm" /> <span class="muted small">mm</span>`}
      <span class="muted small" data-angle-val="${esc(v.id)}"></span></div></td></tr>`;
  };
  const refreshAngles = () => {
    const vals = hooks.values(def);
    for (const v of def.vars) {
      if (!v.angle) continue;
      const out = varsBox.querySelector<HTMLElement>(`[data-angle-val="${CSS.escape(v.id)}"]`);
      if (!out) continue;
      const L = paAngleLen(def, v, vals);
      out.textContent = `Bezugslänge ${fmt(L)} mm · Standard ${fmt(v.default)}° = ${fmt(angleToHeight(v.default, L))} mm`;
    }
  };
  const drawVars = () => {
    if (!def.vars.length) { varsBox.innerHTML = '<p class="muted small">Noch keine Variablen.</p>'; return; }
    const inp = (v: PaVar, f: keyof PaVar, label: string, type = 'number') =>
      `<td><input type="${type}" ${type === 'number' ? 'inputmode="decimal" step="any"' : ''} data-var="${esc(v.id)}" data-f="${f}" value="${esc(v[f] ?? '')}" aria-label="${label} ${esc(v.name)}" /></td>`;
    const edit = (v: PaVar) => `<td class="c"><input type="checkbox" data-var="${esc(v.id)}" data-f="editable" ${v.editable !== false ? 'checked' : ''} aria-label="${esc(v.name)} im Konfigurator einstellbar" /></td>`;
    const del = (v: PaVar) => `<td class="c"><button type="button" class="icon-btn" data-pa="del-var" data-id="${esc(v.id)}" title="Löschen" aria-label="${esc(v.name)} löschen">🗑</button></td>`;
    varsBox.innerHTML = `<div class="table-scroll"><table class="gen-table pa-vars">
      <thead><tr><th>Name</th><th title="Bei GO: Kurzzeichen (z. B. Me)">Einheit / Kurzz.</th><th>Standard</th><th>Min</th><th>Max</th><th>Raster</th><th>einstellbar</th><th></th></tr></thead>
      <tbody>${def.vars.map((v) => (v.toggle
        ? `<tr class="pa-toggle${v.editable === false ? ' off' : ''}">${inp(v, 'name', 'Name', 'text')}<td><input type="text" class="pa-go-kurz" data-var="${esc(v.id)}" data-f="kurz" value="${esc(v.kurz ?? '')}" maxlength="6" autocomplete="off" spellcheck="false" placeholder="Kurzz." title="Kurzzeichen der GO, z. B. Me – in der Anlage Me1, Me2 … (leer = keins)" aria-label="Kurzzeichen von ${esc(v.name)}" /></td>
            <td colspan="2"><label class="check"><input type="checkbox" data-var="${esc(v.id)}" data-f="default" ${v.default >= 0.5 ? 'checked' : ''} /> Standard: ja</label></td>
            <td colspan="2"><label class="pa-go-price">Aufpreis € <input type="number" inputmode="decimal" step="any" min="0" data-var="${esc(v.id)}" data-f="price" value="${v.price ?? ''}" aria-label="Aufpreis von ${esc(v.name)} in €" /></label></td>${edit(v)}${del(v)}</tr>`
        : `<tr${v.editable === false ? ' class="off"' : ''}>
            ${inp(v, 'name', 'Name', 'text')}${v.angle ? '<td class="muted small">Winkel °</td>' : inp(v, 'unit', 'Einheit', 'text')}${inp(v, 'default', 'Standard')}${inp(v, 'min', 'Kleinster Wert')}${inp(v, 'max', 'Größter Wert')}${inp(v, 'step', 'Raster')}${edit(v)}${del(v)}</tr>${v.angle ? angleRow(v) : ''}`)).join('')}</tbody></table></div>`;
    refreshAngles();
  };
  const onVar = (e: Event) => {
    const t = e.target as HTMLInputElement;
    const v = def.vars.find((x) => x.id === t.dataset.var);
    if (!v) return;
    if (t.dataset.f === 'angle-ref' || t.dataset.f === 'angle-n') {
      if (!v.angle) return;
      if (t.dataset.f === 'angle-ref') {
        const n = v.angle.len.ref ? 1000 : v.angle.len.n;
        v.angle.len = t.value ? { ref: t.value, op: '*', n: 1 } : { n };
        commit(); drawVars(); refreshValues();
      } else {
        const n = Number(t.value.replace(',', '.'));
        if (Number.isFinite(n)) { v.angle.len = { n }; commit(); refreshAngles(); }
      }
      return;
    }
    const f = t.dataset.f as keyof PaVar;
    if (f === 'editable') { v.editable = t.checked; t.closest('tr')?.classList.toggle('off', !t.checked); }
    else if (f === 'name') {
      // Formeln mit dem alten Namen mitziehen
      const old = v.name.trim(), now = t.value.trim();
      if (old && now && old.toLowerCase() !== now.toLowerCase()) {
        const re = new RegExp(`(^|[^a-zäöüß0-9_])${old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-zäöüß0-9_])`, 'gi');
        for (const ex of [...def.elements.flatMap(allExprs), ...defExprs(def)]) if (ex.f) ex.f = ex.f.replace(re, (_m, pre: string) => `${pre}${now}`);
        // 0.218: auch Maße in Skizzen
        for (const d of def.elements.flatMap(sketchDimsOf)) if (d.x) d.x = d.x.replace(re, (_m, pre: string) => `${pre}${now}`);
        // 0.255: und Formeln der Vorkonfigurationen
        for (const r of (def.presets ?? []).flatMap((p) => p.set)) r.f = r.f.replace(re, (_m, pre: string) => `${pre}${now}`);
      }
      v.name = t.value;
    } else if (f === 'unit') v.unit = t.value;
    // 0.250: Kurzzeichen der GO (nur Buchstaben, wie bei den Maschinen)
    else if (f === 'kurz') { const k = normalizeKurz(t.value); if (k !== t.value) t.value = k; if (k) v.kurz = k; else delete v.kurz; }
    else if (t.type === 'checkbox') v.default = t.checked ? 1 : 0;
    else if (f === 'price') { const n = Number(t.value.replace(',', '.')); if (Number.isFinite(n) && n > 0) v.price = n; else delete v.price; }
    else { const n = Number(t.value.replace(',', '.')); if (Number.isFinite(n)) (v[f] as number) = n; }
    commit();
    if (f === 'name') { drawList(); drawProps(); drawTurn(); drawPresets(); } else { drawList(); refreshValues(); refreshAngles(); refreshPresets(); }
  };
  varsBox.addEventListener('input', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') onVar(e); });
  varsBox.addEventListener('change', (e) => { if ((e.target as HTMLElement).tagName === 'SELECT') onVar(e); });

  // ---------- 0.255 Vorkonfigurationen (Standort) ----------
  const presetVal = (f: string, id?: string) => {
    if (!f.trim()) return '';
    const { v } = scope();
    const x = evalFormula(f, { 'abstand vorgänger': 600, ...paNames(def, v) });
    if (!Number.isFinite(x)) return '⚠ Formel prüfen';
    // 0.256: außerhalb Min/Max der Variable → wird im Konfigurator begrenzt
    const pv = def.vars.find((y) => y.id === id);
    const lo = pv?.toggle ? 0 : Math.min(pv?.min ?? x, pv?.max ?? x), hi = pv?.toggle ? 1 : Math.max(pv?.min ?? x, pv?.max ?? x);
    return x < lo || x > hi ? `= ${fmt(x)} ⚠ außerhalb ${fmt(lo)}–${fmt(hi)}, wird begrenzt` : `= ${fmt(x)}`;
  };
  const refreshPresets = () => {
    for (const out of presetBox.querySelectorAll<HTMLElement>('[data-pre-val]')) {
      const [pid, i] = out.dataset.preVal!.split('|');
      const r = def.presets?.find((p) => p.id === pid)?.set[Number(i)];
      out.textContent = r ? presetVal(r.f, r.v) : '';
    }
  };
  const drawPresets = () => {
    const ps = def.presets ?? [];
    const varOpts = (cur: string) => def.vars.map((v) => `<option value="${esc(v.id)}" ${v.id === cur ? 'selected' : ''}>${v.toggle ? 'GO ' : ''}${esc(v.name || 'Variable')}</option>`).join('')
      + (cur && !def.vars.some((v) => v.id === cur) ? `<option value="${esc(cur)}" selected>(Variable fehlt)</option>` : '');
    presetBox.innerHTML = ps.length ? ps.map((p) => `<div class="pa-preset" data-preset="${esc(p.id)}">
      <div class="row-btns">
        <label class="grow">Name <input type="text" data-pre="name" value="${esc(p.name)}" placeholder="z. B. Pos. 1 nach ZD1" /></label>
        <label>automatisch nach <input type="text" data-pre="after" value="${esc(p.after ?? '')}" placeholder="z. B. ZD" size="6" title="Kurzzeichen des Vorgängers: ZD = hinter jedem ZD, ZD1 = nur hinter ZD1 (mehrere mit Komma). Leer = nur von Hand wählbar." /></label>
        <button type="button" class="icon-btn" data-pa="del-preset" title="Vorkonfiguration löschen" aria-label="Vorkonfiguration ${esc(p.name)} löschen">🗑</button>
      </div>
      <div class="table-scroll"><table class="gen-table pa-preset-rows"><thead><tr><th>Variable / GO</th><th>Formel</th><th>Test</th><th></th></tr></thead><tbody>
      ${p.set.map((r, i) => `<tr data-row="${i}">
        <td><select data-pre="v" aria-label="Variable">${varOpts(r.v)}</select></td>
        <td><input type="text" data-pre="f" value="${esc(r.f)}" placeholder="z. B. Max Holz + 2300 - Abstand" spellcheck="false" autocomplete="off" aria-label="Formel" /></td>
        <td class="muted small" data-pre-val="${esc(p.id)}|${i}">${esc(presetVal(r.f, r.v))}</td>
        <td class="c"><button type="button" class="icon-btn" data-pa="del-prerow" title="Zeile löschen" aria-label="Zeile löschen">✕</button></td></tr>`).join('')}
      </tbody></table></div>
      <button type="button" class="btn small" data-pa="add-prerow" ${def.vars.length ? '' : 'disabled title="Erst eine Variable oder GO anlegen"'}>＋ Wert</button>
    </div>`).join('') : '<p class="muted small">Noch keine Vorkonfiguration.</p>';
  };
  const presetOf = (t: HTMLElement) => def.presets?.find((p) => p.id === t.closest<HTMLElement>('[data-preset]')?.dataset.preset);
  const onPreset = (e: Event) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    const p = presetOf(t);
    const k = t.dataset.pre;
    if (!p || !k) return;
    if (k === 'name') p.name = t.value;
    else if (k === 'after') { if (t.value.trim()) p.after = t.value.trim(); else delete p.after; }
    else {
      const r = p.set[Number(t.closest<HTMLElement>('[data-row]')?.dataset.row)];
      if (!r) return;
      if (k === 'v') r.v = t.value; else r.f = t.value;
    }
    commit();
    refreshPresets();
  };
  presetBox.addEventListener('input', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') onPreset(e); });
  presetBox.addEventListener('change', (e) => { if ((e.target as HTMLElement).tagName === 'SELECT') onPreset(e); });
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-pa]');
    const a = b?.dataset.pa;
    if (!b || !a || !['add-preset', 'del-preset', 'add-prerow', 'del-prerow'].includes(a)) return;
    e.preventDefault();
    const p = presetOf(b);
    if (a === 'add-preset') (def.presets ??= []).push({ id: paId('pre'), name: `Vorkonfiguration ${(def.presets?.length ?? 0) + 1}`, set: [] });
    else if (a === 'del-preset' && p) { if (!confirm(`Vorkonfiguration „${p.name}“ löschen?`)) return; def.presets = def.presets!.filter((x) => x !== p); if (!def.presets.length) delete def.presets; }
    else if (a === 'add-prerow' && p) { const used = new Set(p.set.map((r) => r.v)); p.set.push({ v: def.vars.find((v) => !used.has(v.id))?.id ?? def.vars[0]?.id ?? '', f: '' }); }
    else if (a === 'del-prerow' && p) p.set.splice(Number(b.closest<HTMLElement>('[data-row]')?.dataset.row), 1);
    else return;
    commit();
    drawPresets();
  });

  // ---------- Elementliste ----------
  const label = (el: PaElement) => {
    const { v, names } = scope();
    const n = paCount(el, v, names);
    const opt = el.when ? def.vars.find((x) => x.id === el.when) : undefined;
    return `<span class="pa-icon" style="color:${esc(el.color)}">${SHAPE_ICON[el.shape]}</span> ${esc(el.name || 'Element')}${n !== 1 ? ` <span class="muted small">× ${n}</span>` : ''}${opt ? ` <span class="badge small">${el.whenNot ? 'ohne' : 'mit'} ${esc(opt.name)}</span>` : ''}${el.price ? ` <span class="muted small">${fmt(el.price)} €</span>` : ''}`;
  };
  const drawList = () => {
    list.innerHTML = def.elements.map((el) => `<div class="pa-row${el.id === sel ? ' on' : ''}${el.visible ? '' : ' off'}" data-el="${esc(el.id)}">
        <button type="button" class="pa-name" data-pa="select" aria-pressed="${el.id === sel}">${label(el)}</button>
        <button type="button" class="icon-btn" data-pa="eye" aria-pressed="${!el.visible}" title="${el.visible ? 'Ausblenden' : 'Einblenden'}" aria-label="${esc(el.name)} ${el.visible ? 'ausblenden' : 'einblenden'}">${el.visible ? '👁' : '◌'}</button>
        <button type="button" class="icon-btn" data-pa="dup" title="Kopieren" aria-label="${esc(el.name)} kopieren">⧉</button>
        <button type="button" class="icon-btn" data-pa="del" title="Löschen" aria-label="${esc(el.name)} löschen">🗑</button>
      </div>`).join('') || '<p class="muted small">Noch keine Elemente. Leg mit „＋ Quader“ oder „＋ Zylinder“ das erste an.</p>';
  };

  // ---------- Einstellungen des gewählten Elements ----------
  const exprHtml = (path: string, e: PaExpr, text: string, unit = 'mm') => {
    const isF = e.f !== undefined;
    const opts = def.vars.map((v) => `<option value="${esc(v.id)}" ${!isF && e.ref === v.id ? 'selected' : ''}>${esc(v.name || 'Variable')}</option>`).join('');
    const op = e.op ?? '*';
    return `<div class="pa-expr${isF ? ' is-f' : ''}" data-path="${path}" data-unit="${esc(unit)}">
      <span class="pa-label">${esc(text)}</span>
      <select data-ref aria-label="${esc(text)}: Zahl, Formel oder Variable"><option value="">Zahl</option><option value="${FORMULA}" ${isF ? 'selected' : ''}>Formel (frei, mit Klammern)</option>${opts}</select>
      <select data-op aria-label="${esc(text)}: Rechenschritt" ${e.ref && !isF ? '' : 'hidden'}>
        <option value="*" ${op === '*' ? 'selected' : ''}>×</option><option value="+" ${op === '+' ? 'selected' : ''}>+</option><option value="-" ${op === '-' ? 'selected' : ''}>−</option><option value="/" ${op === '/' ? 'selected' : ''}>÷</option>
      </select>
      <input type="number" inputmode="decimal" step="any" data-n value="${e.n}" aria-label="${esc(text)}: Zahl" ${isF ? 'hidden' : ''} />
      <input type="text" data-ftext value="${esc(e.f ?? '')}" placeholder="z. B. (Variable / Zahl) + Zahl oder Max Holz + 2300" title="Variablen der PA und der Linie (Min Holz, Max Holz, Geschwindigkeit aus den Verkaufs-Infos; im Admin Testwerte 3000 / 6000 / 100). max(a; b) / min(a; b) = größerer / kleinerer Wert." aria-label="${esc(text)}: Formel" ${isF ? '' : 'hidden'} />
      <span class="muted small pa-val" data-val></span>
    </div>`;
  };
  const axisSel = (attr: string, v: PaAxis, text: string, axes = AXES) => `<label>${text}<select ${attr}>${axes.map((a) => `<option value="${a}" ${a === v ? 'selected' : ''}>${AXIS_LABEL[a]}</option>`).join('')}</select></label>`;
  const repeatHtml = (r: PaRepeat, key: 'repeat' | 'repeat2') => `${exprHtml(`${key}.count`, r.count, 'Anzahl', 'Stück')}${exprHtml(`${key}.pitch`, r.pitch, 'Abstand')}
      ${axisSel(`data-f="${key}-axis"`, r.axis, 'Richtung')}`;
  const bausteinHtml = (el: PaElement) => {
    const list = parts();
    const p = list.find((x) => x.id === el.part?.id);
    const d = el.part?.dims ?? [0, 0, 0];
    return `<h4 class="pa-h">3D-Teil</h4>
      <div class="grid2"><label>Baustein<select data-f="part">
        ${p ? '' : `<option value="" selected>${el.part ? '⚠ nicht mehr in der Bibliothek' : '– wählen –'}</option>`}
        ${list.map((x) => `<option value="${esc(x.id)}" ${x.id === el.part?.id ? 'selected' : ''}>${esc(x.group ? `${x.group}: ${x.name}` : x.name)}${x.model || x.build ? '' : ' (ohne Modell)'}</option>`).join('')}
      </select></label>
      <p class="muted small">Größe aus dem Modell: ${fmt(d[0])} × ${fmt(d[1])} × ${fmt(d[2])} mm (X × Y × Z). Änderst du den Baustein in Admin → Bausteine, ändert er sich in allen PA.</p></div>`;
  };
  /** 0.115 Skizze und Tiefe einer Extrusion */
  const sketchHtml = (el: PaElement) => {
    const s = el.sketch!;
    return `<div class="sk-props">
        <button type="button" class="sk-thumb-btn" data-pa="sketch" title="Skizze bearbeiten">${sketchThumb(s)}</button>
        <div class="sk-props-side">
          <button type="button" class="btn small primary-inline" data-pa="sketch">✏ Skizze zeichnen</button>
          <span class="muted small">${esc(sketchSummary(s))}. Der rote Punkt in der Skizze ist ihr Nullpunkt = Position unten.</span>
        </div>
      </div>
      <div class="grid2">
        <label>Skizze liegt in<select data-f="sk-plane">${(Object.keys(PLANE_LABEL) as PaPlane[]).map((p) => `<option value="${p}" ${s.plane === p ? 'selected' : ''}>${PLANE_LABEL[p]}</option>`).join('')}</select></label>
        <label>Ziehen<select data-f="sk-dir">${(['plus', 'minus', 'sym', 'both'] as PaDir[]).map((d) => `<option value="${d}" ${s.dir === d ? 'selected' : ''}>${DIR_LABEL[s.plane][d]}</option>`).join('')}</select></label>
      </div>
      ${s.dir === 'both'
        ? `${exprHtml('size.z', el.size.z, `Tiefe ${DIR_LABEL[s.plane].plus}`)}${exprHtml('size.y', el.size.y, `Tiefe ${DIR_LABEL[s.plane].minus}`)}`
        : exprHtml('size.z', el.size.z, 'Tiefe')}`;
  };
  const drawProps = () => {
    const el = current();
    if (!el) { props.hidden = true; props.innerHTML = ''; return; }
    props.hidden = false;
    el.repeat ??= { count: num(1), pitch: num(500), axis: 'y' };
    // 0.108: Drehung als Ausdruck (alte feste Zahlen werden übernommen)
    if (!el.rotE) { const r = el.rot ?? [0, 0, 0]; el.rotE = { x: num(r[0]), y: num(r[1]), z: num(r[2]) }; }
    const { shape } = el;
    const extLike = shape === 'extrusion' || (shape === 'ausschnitt' && el.cutForm === 'extrusion');
    const boxLike = shape === 'quader' || (shape === 'ausschnitt' && (el.cutForm ?? 'quader') === 'quader');
    if (extLike) el.sketch ??= newExtrusion().sketch;
    const cylLike = shape === 'zylinder' || (shape === 'ausschnitt' && el.cutForm === 'zylinder');
    if (boxLike) el.edge ??= { kind: 'keine', r: num(20), axis: 'y' };
    if (shape === 'kette') el.chain ??= { wheel: num(200), wheels: true };
    const toggles = def.vars.filter((v) => v.toggle);
    const targets = def.elements.filter((x) => x.shape !== 'ausschnitt' && x.shape !== 'baustein' && x.id !== el.id);
    const whenVal = el.when ? `${el.whenNot ? '0' : '1'}:${el.when}` : '';
    props.innerHTML = `<legend>${SHAPE_LABEL[shape]}: ${esc(el.name)}</legend>
      <div class="grid2">
        <label>Name<input type="text" data-f="name" value="${esc(el.name)}" /></label>
        ${shape === 'ausschnitt' || shape === 'baustein' ? '' : `<label>Farbe<input type="color" data-f="color" value="${esc(el.color)}" /></label>`}
      </div>
      ${shape === 'ausschnitt' ? `<p class="muted small">Ein Ausschnitt ist ein Körper, der aus anderen Elementen herausgeschnitten wird. Im Admin siehst du ihn rot und durchsichtig, im Konfigurator nur das Loch. Im Loch kannst du ein anderes Element einblenden (z. B. mit derselben Option).</p>
        <div class="grid2"><label>Form<select data-f="cutForm"><option value="quader" ${el.cutForm !== 'zylinder' ? 'selected' : ''}>Quader</option><option value="zylinder" ${el.cutForm === 'zylinder' ? 'selected' : ''}>Zylinder</option><option value="extrusion" ${el.cutForm === 'extrusion' ? 'selected' : ''}>Skizze (Extrusion)</option></select></label></div>` : ''}
      ${shape === 'baustein' ? bausteinHtml(el) : `<h4 class="pa-h">Maße</h4>
      ${shape === 'kette'
        ? `<p class="muted small">Vereinfacht als umlaufende Schlaufe (wie ein Riemen) zwischen zwei Rädern. Position = Mitte zwischen den Rädern.</p>
           ${exprHtml('size.y', el.size.y, 'Achsabstand')}${exprHtml('chain.wheel', el.chain!.wheel, 'Raddurchmesser')}${exprHtml('size.x', el.size.x, 'Breite')}${exprHtml('size.z', el.size.z, 'Dicke')}
           <div class="grid2">${axisSel('data-f="axis"', el.axis === 'x' ? 'x' : 'y', 'Laufrichtung', ['x', 'y'])}
           <label class="check"><input type="checkbox" data-f="wheels" ${el.chain!.wheels !== false ? 'checked' : ''} /> Räder zeigen</label></div>`
        : extLike ? sketchHtml(el)
        : cylLike
          ? `${exprHtml('size.x', el.size.x, 'Durchmesser')}${exprHtml('size.y', el.size.y, 'Länge')}${axisSel('data-f="axis"', el.axis ?? 'z', 'Achse (Länge liegt in)')}`
          : `${exprHtml('size.x', el.size.x, 'Breite X')}${exprHtml('size.y', el.size.y, 'Länge Y')}${exprHtml('size.z', el.size.z, 'Höhe Z')}`}`}
      ${boxLike ? `<h4 class="pa-h">Kanten</h4>
        <div class="grid2"><label>Kanten<select data-f="edge-kind"><option value="keine" ${el.edge!.kind === 'keine' ? 'selected' : ''}>scharf</option><option value="rund" ${el.edge!.kind === 'rund' ? 'selected' : ''}>gerundet</option><option value="fase" ${el.edge!.kind === 'fase' ? 'selected' : ''}>gefast</option></select></label>
        ${axisSel('data-f="edge-axis"', el.edge!.axis, 'Kanten entlang')}</div>
        ${el.edge!.kind !== 'keine' ? exprHtml('edge.r', el.edge!.r, el.edge!.kind === 'rund' ? 'Radius' : 'Fase') : ''}` : ''}
      <h4 class="pa-h">${extLike ? 'Position (Nullpunkt der Skizze, ab Nullpunkt)' : 'Position (Mittelpunkt, ab Nullpunkt)'}</h4>
      ${exprHtml('pos.x', el.pos.x, 'X')}${exprHtml('pos.y', el.pos.y, 'Y')}${exprHtml('pos.z', el.pos.z, 'Z')}
      <p class="small warn-text" data-move-note role="status"></p>
      ${shape === 'kette' ? '' : `<h4 class="pa-h">Drehung um den Mittelpunkt (Grad)</h4>
      ${AXES.map((a) => exprHtml(`rotE.${a}`, el.rotE![a], `um ${a.toUpperCase()}`, '°')).join('')}`}
      <h4 class="pa-h">Wiederholen</h4>
      <p class="muted small">Anzahl = Stück insgesamt (1 = nur dieses), Abstand von Mitte zu Mitte, höchstens ${MAX_REPEAT} Stück je Richtung.</p>
      ${repeatHtml(el.repeat, 'repeat')}
      ${el.repeat2 ? `<h4 class="pa-h">Zweite Richtung (Raster)</h4>${repeatHtml(el.repeat2, 'repeat2')}
        <button type="button" class="btn small" data-pa="del-repeat2">Zweite Richtung entfernen</button>`
        : '<button type="button" class="btn small" data-pa="add-repeat2">＋ Zweite Richtung (Raster)</button>'}
      ${shape === 'ausschnitt' ? `<h4 class="pa-h">Schneidet aus</h4>
        <p class="muted small">Ohne Haken: aus allen Körpern (außer Ketten und Bausteinen).</p>
        <div class="pa-cuts">${targets.map((x) => `<label class="check"><input type="checkbox" data-cut="${esc(x.id)}" ${el.cuts?.includes(x.id) ? 'checked' : ''} /> ${esc(x.name)}</label>`).join('') || '<span class="muted small">Noch keine anderen Elemente.</span>'}</div>` : ''}
      ${hooks.fixed ? '' : `<h4 class="pa-h">GO und Preis</h4>
      <div class="grid2">
        <label>Sichtbar
          <select data-f="when">
            <option value="">immer</option>
            ${toggles.map((t) => `<option value="1:${esc(t.id)}" ${whenVal === `1:${t.id}` ? 'selected' : ''}>nur mit „${esc(t.name)}“</option><option value="0:${esc(t.id)}" ${whenVal === `0:${t.id}` ? 'selected' : ''}>nur ohne „${esc(t.name)}“</option>`).join('')}
          </select></label>
        ${shape === 'ausschnitt' ? '' : `<label>Preis je Stück (€)<input type="number" inputmode="decimal" step="any" min="0" data-f="price" value="${el.price ?? ''}" /></label>`}
      </div>
      ${toggles.length ? '' : '<p class="muted small">Für „nur mit …“ zuerst oben eine GO (grafische Option) anlegen.</p>'}`}`;
    refreshValues();
  };
  /** nur die „= …“-Werte und die Liste neu (Felder behalten den Fokus) */
  const refreshValues = () => {
    const el = current();
    const { v, names } = scope();
    [...props.querySelectorAll<HTMLElement>('.pa-expr'), ...turnBox.querySelectorAll<HTMLElement>('.pa-expr')].forEach((row) => {
      const e = exprFor(row.dataset.path!);
      const out = row.querySelector<HTMLElement>('[data-val]')!;
      const unit = row.dataset.unit ?? '';
      if (!e) return;
      const val = evalExpr(e, v, names);
      out.textContent = e.f !== undefined ? (Number.isFinite(val) ? `= ${fmt(val)} ${unit}` : '⚠ ungültig') : e.ref ? `= ${fmt(val)} ${unit}` : unit;
      out.classList.toggle('warn-text', e.f !== undefined && !Number.isFinite(val));
    });
    if (el) {
      const btn = list.querySelector<HTMLElement>(`[data-el="${CSS.escape(el.id)}"] .pa-name`);
      if (btn) btn.innerHTML = label(el);
    }
  };

  /** Ausdruck zu einem Pfad: „turn.x“ = Drehung der ganzen PA, sonst ein Feld des gewählten Elements */
  const exprFor = (path: string): PaExpr | undefined => {
    if (path.startsWith('turn.')) { def.turn ??= { x: num(0), y: num(0), z: num(0) }; return def.turn[path.slice(5) as PaAxis]; }
    const el = current();
    return el ? exprAt(el, path) : undefined;
  };
  /** Eingabe in einer Ausdruckszeile (Zahl / Formel / Variable); true = verarbeitet */
  const onExpr = (t: HTMLInputElement | HTMLSelectElement): boolean => {
    const row = t.closest<HTMLElement>('.pa-expr');
    if (!row) return false;
    {
      const ex = exprFor(row.dataset.path!);
      if (!ex) return true;
      const nIn = row.querySelector<HTMLInputElement>('[data-n]')!, fIn = row.querySelector<HTMLInputElement>('[data-ftext]')!, opSel = row.querySelector<HTMLSelectElement>('[data-op]')!;
      if (t.matches('[data-ref]')) {
        const before = ex.ref;
        if (t.value === FORMULA) {
          // Formel: mit dem bisherigen Wert beginnen
          if (ex.f === undefined) { const { v, names } = scope(); ex.f = ex.ref ? exprTextFor(ex, def.vars) : String(evalExpr(ex, v, names)).replace('.', ','); }
          delete ex.ref; delete ex.op;
          fIn.value = ex.f;
        } else {
          delete ex.f;
          ex.ref = t.value || undefined;
          if (!ex.ref) { delete ex.op; delete ex.ref; } else if (!before) { ex.op = '*'; ex.n = 1; nIn.value = '1'; }
        }
        const isF = ex.f !== undefined;
        row.classList.toggle('is-f', isF);
        opSel.hidden = !ex.ref; nIn.hidden = isF; fIn.hidden = !isF;
        if (isF) fIn.focus();
      } else if (t.matches('[data-op]')) ex.op = t.value as PaExpr['op'];
      else if (t.matches('[data-ftext]')) ex.f = t.value;
      else if (t.matches('[data-n]')) { const n = Number(t.value.replace(',', '.')); if (!Number.isFinite(n)) return true; ex.n = n; }
      commit(); refreshValues();
      return true;
    }
  };
  const onProp = (e: Event) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    const el = current();
    if (!el) return;
    if (onExpr(t)) return;
    let redraw = false;
    if (t.dataset.cut !== undefined) {
      const ids = new Set(el.cuts ?? []);
      if ((t as HTMLInputElement).checked) ids.add(t.dataset.cut); else ids.delete(t.dataset.cut);
      el.cuts = [...ids];
    } else {
      switch (t.dataset.f) {
        case 'name': el.name = t.value; props.querySelector('legend')!.textContent = `${SHAPE_LABEL[el.shape]}: ${el.name}`; break;
        case 'color': el.color = t.value; break;
        case 'part': {
          const p = parts().find((x) => x.id === t.value);
          if (!p) return;
          el.part = { id: p.id, dims: partDims(p) };
          redraw = true; break;
        }
        case 'axis': el.axis = t.value as PaAxis; break;
        case 'repeat-axis': el.repeat!.axis = t.value as PaAxis; break;
        case 'repeat2-axis': el.repeat2!.axis = t.value as PaAxis; break;
        case 'edge-kind': el.edge!.kind = t.value as 'keine' | 'rund' | 'fase'; redraw = true; break;
        case 'edge-axis': el.edge!.axis = t.value as PaAxis; break;
        case 'cutForm': el.cutForm = t.value as 'quader' | 'zylinder' | 'extrusion'; if (el.cutForm === 'zylinder') el.axis ??= 'x'; redraw = true; break;
        case 'sk-plane': el.sketch!.plane = t.value as PaPlane; redraw = true; break;
        case 'sk-dir': el.sketch!.dir = t.value as PaDir; if (el.sketch!.dir === 'both' && !(Number(el.size.y.n) > 0) && !el.size.y.ref && !el.size.y.f) el.size.y = num(50); redraw = true; break;
        case 'wheels': el.chain!.wheels = (t as HTMLInputElement).checked; break;
        case 'when': {
          if (!t.value) { delete el.when; delete el.whenNot; } else { const [on, id] = [t.value.slice(0, 1), t.value.slice(2)]; el.when = id; el.whenNot = on === '0'; }
          break;
        }
        case 'price': { const n = Number(t.value.replace(',', '.')); if (t.value.trim() === '') delete el.price; else if (Number.isFinite(n)) el.price = Math.max(0, n); break; }
        default: return;
      }
    }
    commit();
    if (redraw) drawProps(); else refreshValues();
  };
  props.addEventListener('input', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT' && (e.target as HTMLInputElement).type !== 'checkbox') onProp(e); });
  // 0.108: Drehung der ganzen PA
  const drawTurn = () => {
    const t = def.turn ?? { x: num(0), y: num(0), z: num(0) };
    turnBox.innerHTML = AXES.map((a) => exprHtml(`turn.${a}`, t[a], `um ${a.toUpperCase()}`, '°')).join('');
    refreshValues();
  };
  turnBox.addEventListener('input', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') onExpr(e.target as HTMLInputElement); });
  turnBox.addEventListener('change', (e) => { if ((e.target as HTMLElement).tagName === 'SELECT') onExpr(e.target as HTMLSelectElement); });
  props.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.tagName === 'SELECT' || t.type === 'checkbox') onProp(e); });

  // ---------- Knöpfe ----------
  const select = (id: string) => { sel = id; drawList(); drawProps(); commit(false); };
  body.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pa]');
    if (!b || !body.contains(b)) return;
    e.preventDefault();
    const id = b.closest<HTMLElement>('[data-el]')?.dataset.el ?? '';
    const el = def.elements.find((x) => x.id === id) ?? (b.closest('[data-pa-props]') ? current() : undefined);
    const name = (base: string) => {
      let i = 1;
      while (def.elements.some((x) => x.name === `${base} ${i}`) || def.vars.some((x) => x.name === `${base} ${i}`)) i++;
      return `${base} ${i}`;
    };
    switch (b.dataset.pa) {
      case 'select': if (el) select(el.id); return;
      case 'add-quader': case 'add-zylinder': case 'add-ausschnitt': case 'add-kette': {
        const make = { 'add-quader': () => newQuader(name('Quader')), 'add-zylinder': () => newZylinder(name('Zylinder')), 'add-ausschnitt': () => newAusschnitt(name('Ausschnitt')), 'add-kette': () => newKette(name('Kette')) }[b.dataset.pa];
        const n = make();
        def.elements.push(n); sel = n.id; break;
      }
      case 'add-extrusion': {
        const n = newExtrusion(name('Skizze'));
        def.elements.push(n); sel = n.id;
        drawList(); drawProps(); commit();
        // gleich zum Zeichnen
        openSketcher(n.sketch!, (s) => { n.sketch = s; drawList(); drawProps(); commit(); }, sketchVars());
        return;
      }
      case 'sketch': {
        if (!el?.sketch) return;
        const target = el;
        openSketcher(target.sketch!, (s) => { target.sketch = s; drawProps(); commit(); }, sketchVars());
        return;
      }
      case 'face-sketch': setFaceMode(!faceMode); return;
      case 'add-baustein': pickPart((p) => {
        const n = newBaustein(name(p.name), { id: p.id, dims: partDims(p) });
        def.elements.push(n); sel = n.id;
        drawList(); drawProps(); commit();
      }); return;
      case 'add-var': def.vars.push(newVar(name('Variable'))); break;
      case 'add-toggle': def.vars.push(newToggle(name('GO'))); break;
      case 'add-angle': def.vars.push(newAngle(name('Winkel'), def)); break;
      case 'del-var': {
        const v = def.vars.find((x) => x.id === b.dataset.id);
        if (!v) return;
        const used: string[] = def.elements.filter((x) => allExprs(x).some((ex) => ex.ref === v.id) || x.when === v.id).map((x) => x.name);
        if (defExprs(def).some((ex) => ex.ref === v.id)) used.push('Drehung bzw. Bezugslänge');
        if (used.length && !confirm(`„${v.name}“ wird in ${used.join(', ')} benutzt. Dort wird stattdessen die feste Zahl mit dem Standardwert eingetragen${v.toggle ? ' bzw. das Element immer gezeigt' : ''}. Löschen?`)) return;
        const { v: values, names } = scope();
        for (const x of def.elements) {
          for (const ex of allExprs(x)) if (ex.ref === v.id) { ex.n = Math.round(evalExpr(ex, values, names) * 1000) / 1000; delete ex.ref; delete ex.op; }
          if (x.when === v.id) { delete x.when; delete x.whenNot; }
        }
        for (const ex of defExprs(def)) if (ex.ref === v.id) { ex.n = Math.round(evalExpr(ex, values, names) * 1000) / 1000; delete ex.ref; delete ex.op; }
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
        for (const x of def.elements) if (x.cuts?.includes(el.id)) x.cuts = x.cuts.filter((c) => c !== el.id);
        if (sel === el.id) sel = def.elements[0]?.id ?? '';
        break;
      case 'add-repeat2': if (!el) return; el.repeat2 = { count: num(1), pitch: num(500), axis: el.repeat?.axis === 'x' ? 'y' : 'x' }; break;
      case 'del-repeat2': if (!el) return; delete el.repeat2; break;
      default: return;
    }
    drawVars(); drawList(); drawProps(); drawTurn(); drawPresets();
    commit();
  });

  /** Auswahl-Fenster mit den Bausteinen der Bibliothek */
  const pickPart = (done: (p: Part) => void) => {
    const list = parts();
    const dlg = openDialog({
      title: 'Baustein einsetzen',
      wide: true,
      body: list.length
        ? `<div class="pa-part-pick">${list.map((p) => {
            const img = partPreview(p), d = dimsOfPart(p);
            return `<button type="button" class="card part-card" data-pick="${esc(p.id)}">
            ${img ? `<img alt="" data-preview="${esc(img)}" />` : '<span class="part-noimg">kein Bild</span>'}
            <strong>${esc(p.name)}</strong><span class="muted small">${esc(p.group ?? '')}${d ? ` ${d.laenge} × ${d.breite} × ${d.hoehe} mm` : ''}</span></button>`;
          }).join('')}</div>`
        : '<p class="muted">Die Bibliothek ist leer. Lege zuerst unter Admin → Reiter „Bausteine“ einen Baustein an (3D-Modell hochladen oder selbst bauen).</p>',
    });
    void import('@/data/model-storage').then(({ fileUrl }) => dlg.querySelectorAll<HTMLImageElement>('img[data-preview]').forEach((img) => {
      void fileUrl(img.dataset.preview!).then((u) => { img.src = u; }).catch(() => img.remove());
    }));
    dlg.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
      const p = b && list.find((x) => x.id === b.dataset.pick);
      if (!p) return;
      dlg.querySelector<HTMLElement>('[data-close]')!.click();
      done(p);
    });
  };

  /** 0.218: Variablen für Maße in der Skizze (ohne Optionen ja/nein); im Baustein ohne Variablen keine */
  const sketchVars = () => {
    const names = def.vars.filter((v) => !v.toggle && v.name.trim()).map((v) => v.name.trim());
    return names.length ? { names, evalText: (t: string) => evalFormula(t, scope().names) } : undefined;
  };
  // ---------- 0.204 Skizze auf Fläche ----------
  let faceMode = false;
  let pendingFace: { point: [number, number, number]; normal: [number, number, number] } | null = null;
  const faceNote = body.querySelector<HTMLElement>('[data-face-note]')!;
  const faceBtn = body.querySelector<HTMLElement>('[data-pa="face-sketch"]')!;
  const setFaceMode = (on: boolean, note = '') => {
    faceMode = on;
    pendingFace = null;
    faceBtn.setAttribute('aria-pressed', String(on));
    faceBtn.classList.toggle('accent', on);
    faceNote.hidden = !on && !note;
    faceNote.className = `small pa-face-note${note ? ' warn-text' : ''}`;
    faceNote.textContent = note || (on ? '👆 Klick jetzt in der 3D-Ansicht auf eine ebene Fläche eines Körpers (waagerecht oder senkrecht). Noch einmal auf den Knopf = abbrechen.' : '');
  };
  /**
   * 0.218: Lage der neuen Skizze an das angeklickte Element gebunden (Formeln aus dessen Position und Maßen),
   * damit sie mitwandert, wenn sich das Element über Variablen ändert. Fläche quer zur Achse a:
   * Quader ± Maß/2, Zylinder-Stirnseite ± Länge/2, sonst fester Abstand zur Position des Elements.
   */
  const linkedPos = (p: number[], n: number[], a: number, hitId: string | null): PaElement['pos'] | undefined => {
    const host = def.elements.find((x) => x.id === hitId);
    if (!host || host.shape === 'baustein' || host.shape === 'kette') return undefined;
    const rot = host.rotE ? [host.rotE.x, host.rotE.y, host.rotE.z].some((e) => e.ref || e.f || Math.abs(e.n % 360) > 1e-9) : (host.rot ?? []).some((d) => Math.abs(Number(d) % 360) > 1e-9);
    if (rot) return undefined;
    const { v, names } = scope();
    const val = (e: PaExpr) => evalExpr(e, v, names);
    const isVar = (e: PaExpr) => !!e.ref || (e.f !== undefined && e.f.trim() !== '');
    const txt = (e: PaExpr) => (e.f !== undefined && e.f.trim() !== '' ? `(${e.f})` : e.ref ? `(${exprTextFor(e, def.vars)})` : String(Math.round(val(e) * 10) / 10).replace('.', ','));
    const numTxt = (x: number) => { const r2 = Math.round(x * 10) / 10 + 0; return r2 === 0 ? '' : ` ${r2 < 0 ? '-' : '+'} ${String(Math.abs(r2)).replace('.', ',')}`; };
    const AX: PaAxis[] = ['x', 'y', 'z'];
    const out = {} as PaElement['pos'];
    AX.forEach((ax, i) => {
      const pe = host.pos[ax];
      const cands: { t: string; vars: boolean; value: number }[] = [];
      if (i === a) {
        const sgn = n[a] > 0 ? '+' : '-';
        const half = (e: PaExpr) => ({ t: `${txt(pe)} ${sgn} ${txt(e)} / 2`, vars: isVar(pe) || isVar(e), value: val(pe) + (n[a] > 0 ? 1 : -1) * val(e) / 2 });
        const boxLike = host.shape === 'quader' || (host.shape === 'ausschnitt' && (host.cutForm ?? 'quader') === 'quader');
        if (boxLike) cands.push(half(host.size[ax]));
        const cyl = host.shape === 'zylinder' || (host.shape === 'ausschnitt' && host.cutForm === 'zylinder');
        if (cyl && (host.axis ?? 'z') === ax) cands.push(half(host.size.y));
        if (cyl && (host.axis ?? 'z') !== ax) cands.push(half(host.size.x));
      }
      const hit = cands.find((c) => Math.abs(c.value - p[i]) < 0.5);
      if (hit) { out[ax] = hit.vars ? { n: 0, f: hit.t } : num(Math.round(hit.value * 10) / 10 + 0); return; }
      // fester Abstand zur Position des Elements (wandert mit, wenn die Position variabel ist)
      out[ax] = isVar(pe) ? { n: 0, f: `${txt(pe)}${numTxt(p[i] - val(pe))}` } : num(Math.round(p[i] * (i === a ? 10 : 1)) / (i === a ? 10 : 1) + 0);
    });
    return out;
  };
  /** Fläche getroffen: Ebene aus der Normalen, Nullpunkt der Skizze = Klickpunkt */
  const onFace = (at: { point: [number, number, number]; normal: [number, number, number] }, hitId: string | null) => {
    // gedrehte ganze PA: zurück in den ungedrehten Bezug der Elemente
    const T = paTurnMatrix(def, hooks.values(def));
    const back = (v: number[]) => (T ? [0, 1, 2].map((i) => T[0][i] * v[0] + T[1][i] * v[1] + T[2][i] * v[2]) : v);
    const p = back(at.point), n = back(at.normal);
    const a = [0, 1, 2].reduce((m, i) => (Math.abs(n[i]) > Math.abs(n[m]) ? i : m), 0);
    if (Math.abs(n[a]) < 0.99) { setFaceMode(true, 'Diese Fläche ist schräg. Eine Skizze geht nur auf waagerechte oder senkrechte Flächen – bitte eine andere Fläche anklicken.'); faceMode = true; return; }
    const plane: PaPlane = a === 2 ? 'xy' : a === 1 ? 'xz' : 'yz';
    const out: PaDir = n[a] > 0 ? 'plus' : 'minus';
    const inn: PaDir = out === 'plus' ? 'minus' : 'plus';
    const r = (x: number, i: number) => (i === a ? Math.round(x * 10) / 10 : Math.round(x)) + 0;
    setFaceMode(false);
    const dlg = openDialog({
      title: 'Skizze auf Fläche',
      body: `<p>Die neue Skizze liegt auf der angeklickten Fläche (${plane === 'xy' ? 'waagerecht, X/Y' : plane === 'xz' ? 'senkrecht, X/Z' : 'senkrecht, Y/Z'}). Was soll sie tun?</p>
        <div class="row-btns pa-face-choice">
          <button type="button" class="btn accent" data-face="add">＋ Ansetzen (Körper nach außen)</button>
          <button type="button" class="btn" data-face="cut">− Entfernen (Ausschnitt nach innen)</button>
        </div>`,
      closeLabel: 'Abbrechen',
    });
    dlg.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-face]');
      if (!b) return;
      const cut = b.dataset.face === 'cut';
      dlg.querySelector<HTMLElement>('[data-close]')!.click();
      const el = newExtrusion(name(cut ? 'Ausschnitt' : 'Skizze'), cut);
      el.sketch!.plane = plane;
      el.sketch!.dir = cut ? inn : out;
      el.pos = linkedPos(p, n, a, hitId) ?? { x: num(r(p[0], 0)), y: num(r(p[1], 1)), z: num(r(p[2], 2)) };
      if (cut && hitId && def.elements.some((x) => x.id === hitId && x.shape !== 'ausschnitt')) el.cuts = [hitId];
      def.elements.push(el); sel = el.id;
      drawList(); drawProps(); commit();
      openSketcher(el.sketch!, (s2) => { el.sketch = s2; drawList(); drawProps(); commit(); }, sketchVars());
    });
  };
  const name = (base: string) => {
    let i = 1;
    while (def.elements.some((x) => x.name === `${base} ${i}`) || def.vars.some((x) => x.name === `${base} ${i}`)) i++;
    return `${base} ${i}`;
  };

  const form = body.closest('form');
  form?.addEventListener('pa-face', (e) => { if (faceMode) pendingFace = (e as CustomEvent<typeof pendingFace>).detail; });
  // Klick in der 3D-Ansicht (asset-page schickt „pa-pick“ mit der Kennung des Elements)
  form?.addEventListener('pa-pick', (e) => {
    const id = (e as CustomEvent<string | null>).detail;
    if (faceMode) {
      if (pendingFace) { const f = pendingFace; pendingFace = null; onFace(f, id); }
      return;
    }
    if (id && def.elements.some((x) => x.id === id) && id !== sel) select(id);
  });
  // 0.106: mit den Pfeilen verschoben – Zahl bzw. Zuschlag der Variablen ändern; Formel / „× Zahl“ bleibt
  form?.addEventListener('pa-move', (e) => {
    const d = (e as CustomEvent<[number, number, number]>).detail;
    const el = current();
    if (!el) return;
    const stuck: string[] = [];
    AXES.forEach((a, i) => {
      if (Math.abs(d[i]) < 0.05) return;
      const ex = el.pos[a];
      const r = (x: number) => Math.round(x * 10) / 10;
      if (ex.f !== undefined || (ex.ref && (ex.op === '*' || ex.op === '/'))) stuck.push(a.toUpperCase());
      else if (ex.ref && ex.op === '-') ex.n = r(ex.n - d[i]);
      else { ex.n = r(ex.n + d[i]); if (ex.ref) ex.op = '+'; }
    });
    commit();
    drawProps();
    const note = props.querySelector<HTMLElement>('[data-move-note]');
    if (note) note.textContent = stuck.length ? `${stuck.join(', ')} hängt von einer Formel bzw. „Variable × Zahl“ ab und wurde nicht verschoben – bitte im Feld ändern.` : '';
  });

  drawVars(); drawList(); drawProps(); drawTurn(); drawPresets();
}

/** Text einer „Variable op Zahl“-Angabe als Formel, z. B. „Teilung * 2“ */
function exprTextFor(e: PaExpr, vars: PaVar[]): string {
  const name = vars.find((v) => v.id === e.ref)?.name ?? '0';
  const n = String(e.n).replace('.', ',');
  if (e.op === '*') return e.n === 1 ? name : `${name} * ${n}`;
  if (e.op === '/') return `${name} / ${n}`;
  return `${name} ${e.op === '-' ? '-' : '+'} ${n}`;
}

/** Ausdruck an einem Pfad wie „size.x“, „repeat2.count“, „edge.r“ oder „chain.wheel“ */
function exprAt(el: PaElement, path: string): PaExpr | undefined {
  const [a, b] = path.split('.');
  switch (a) {
    case 'repeat': return el.repeat?.[b as 'count' | 'pitch'];
    case 'repeat2': return el.repeat2?.[b as 'count' | 'pitch'];
    case 'edge': return el.edge?.r;
    case 'chain': return el.chain?.wheel;
    case 'size': case 'pos': return el[a][b as PaAxis];
    case 'rotE': return el.rotE?.[b as PaAxis];
    default: return undefined;
  }
}
