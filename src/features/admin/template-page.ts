import { isAdmin } from '@/data/auth';
import { deleteTemplate, saveTemplate, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { navigate, routeParam } from '@/core/router';
import { formatEuro } from '@/domain/catalog';
import { formatValue } from '@/domain/formula';
import { isBuiltinTemplate, type ParamSpec, type ParamValues, type PriceSpec } from '@/domain/parametric';
import { RT_ID, rtDocks, rtRules } from '@/domain/rt-vorlage';
import { ruleNote } from '@/features/konfigurator/param-fields';
import { applyRules, checkVorlage, DOCK_DIRS, evaluateDocks, newDock, newRule, type DockDef, type RuleDef, evaluateParts, evaluateVorlage, newPart, priceVar, vorlageToTemplate, vorlageValues, type FormulaDef, type PartDef, type TemplateFile, type Vorlage } from '@/domain/templates';
import { deleteFile, fileUrl, putFile } from '@/data/model-storage';
import { esc, num, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';
import { renderAdminLogin } from './admin-page';

type TabId = 'allgemein' | 'param' | 'formeln' | 'teile' | 'docks' | 'regeln' | 'test';
const TAB_KEY = 'konfigurator.templateTab';

const KINDS: { id: ParamSpec['kind']; label: string }[] = [
  { id: 'mm', label: 'Länge (mm)' },
  { id: 'int', label: 'Ganze Zahl' },
  { id: 'choice', label: 'Auswahl' },
  { id: 'bool', label: 'Ein/aus' },
];

/** Seite einer Vorlage aus dem Baukasten: links Vorschau und Ergebnisse, rechts Reiter zum Bearbeiten. */
export function renderTemplatePage(root: HTMLElement): void | (() => void) {
  const main = renderLayout(root, { title: 'Admin', back: true });
  if (!isAdmin()) return renderAdminLogin(main);
  const id = routeParam('id') ?? '';
  main.classList.add('full');
  main.innerHTML = '<p class="muted">Vorlage wird geladen …</p>';
  let cleanup = () => {};
  let started = false;
  const stop = watchCatalog(
    (c) => {
      if (started) return;
      const v = c.templates.find((x) => x.id === id);
      if (!v) { main.innerHTML = `<p class="err">Vorlage nicht gefunden.</p><p><a class="btn" href="#/admin">Zum Admin-Bereich</a></p>`; return; }
      started = true;
      cleanup = renderEditor(main, c, v);
    },
    (e) => { main.innerHTML = `<p class="err">Katalog konnte nicht geladen werden: ${esc(e.message)}</p>`; },
  );
  return () => { stop(); cleanup(); };
}

// ---------- Zeilen ----------

const choicesText = (p: ParamSpec) => (p.choices ?? []).map((c) => (c.label && c.label !== c.value ? `${c.value} = ${c.label}` : c.value)).join('; ');
function parseChoices(text: string): { value: string; label: string }[] {
  return text.split(/[;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const [value, ...rest] = s.split('=');
    const v = value.trim();
    return { value: v, label: rest.join('=').trim() || v };
  }).filter((c) => c.value);
}

function paramRowHtml(p: ParamSpec): string {
  const numeric = p.kind === 'int' || p.kind === 'mm';
  let def = '';
  if (p.kind === 'bool') def = `<select data-f="default"><option value="1" ${p.default === true ? 'selected' : ''}>ein</option><option value="0" ${p.default === true ? '' : 'selected'}>aus</option></select>`;
  else if (p.kind === 'choice') def = `<select data-f="default">${(p.choices ?? []).map((c) => `<option value="${esc(c.value)}" ${c.value === p.default ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`;
  else def = `<input data-f="default" type="number" inputmode="decimal" step="${p.kind === 'int' ? 1 : 'any'}" value="${esc(p.default)}" />`;
  return `<div class="tpl-row sortable" data-param>
    ${dragHandleHtml('Parameter verschieben')}
    <div class="tpl-fields">
      <label>Name in Formeln<input data-f="key" class="mono" value="${esc(p.key)}" autocapitalize="off" spellcheck="false" /></label>
      <label>Bezeichnung<input data-f="label" value="${esc(p.label)}" /></label>
      <label>Art<select data-f="kind">${KINDS.map((k) => `<option value="${k.id}" ${k.id === p.kind ? 'selected' : ''}>${k.label}</option>`).join('')}</select></label>
      <label>Standard${def}</label>
      ${numeric ? `<label>von<input data-f="min" type="number" inputmode="decimal" step="any" value="${esc(p.min ?? '')}" /></label>
        <label>bis<input data-f="max" type="number" inputmode="decimal" step="any" value="${esc(p.max ?? '')}" /></label>` : ''}
      ${p.kind === 'choice' ? `<label class="wide">Einträge <span class="muted small">(Wert = Anzeige; getrennt mit Semikolon)</span>
        <input data-f="choices" value="${esc(choicesText(p))}" /></label>` : ''}
    </div>
    <button type="button" class="icon-btn" data-remove aria-label="Parameter entfernen">✕</button>
  </div>`;
}

function readParamRow(row: HTMLElement): ParamSpec {
  const f = (k: string) => row.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-f="${k}"]`)?.value ?? '';
  const kind = f('kind') as ParamSpec['kind'];
  const p: ParamSpec = { key: f('key').trim(), label: f('label').trim() || f('key').trim(), kind, default: 0 };
  if (kind === 'bool') p.default = f('default') === '1';
  else if (kind === 'choice') {
    p.choices = parseChoices(f('choices'));
    p.default = p.choices.some((c) => c.value === f('default')) ? f('default') : p.choices[0]?.value ?? '';
  } else {
    p.default = num(f('default'));
    if (f('min').trim() !== '') p.min = num(f('min'));
    if (f('max').trim() !== '') p.max = num(f('max'));
  }
  return p;
}

function formulaRowHtml(f: FormulaDef): string {
  return `<div class="tpl-row sortable" data-formula>
    ${dragHandleHtml('Formel verschieben')}
    <div class="tpl-fields formula">
      <label>Name<input data-f="key" class="mono" value="${esc(f.key)}" autocapitalize="off" spellcheck="false" /></label>
      <label class="wide">Formel<input data-f="expr" class="mono" value="${esc(f.expr)}" autocapitalize="off" spellcheck="false" /></label>
      <label>Einheit<input data-f="unit" value="${esc(f.unit ?? '')}" /></label>
      <label class="check" title="Zwischenergebnis: wird beim Asset nicht angezeigt"><input type="checkbox" data-f="hidden" ${f.hidden ? 'checked' : ''} /> intern</label>
      <p class="tpl-result small" data-result></p>
    </div>
    <button type="button" class="icon-btn" data-remove aria-label="Formel entfernen">✕</button>
  </div>`;
}

function readFormulaRow(row: HTMLElement): FormulaDef {
  const f = (k: string) => row.querySelector<HTMLInputElement>(`[data-f="${k}"]`)?.value ?? '';
  const unit = f('unit').trim();
  const hidden = row.querySelector<HTMLInputElement>('[data-f="hidden"]')?.checked === true;
  return { key: f('key').trim(), expr: f('expr').trim(), ...(unit ? { unit } : {}), ...(hidden ? { hidden } : {}) };
}

function priceRowHtml(p: PriceSpec): string {
  return `<div class="tpl-row sortable" data-price>
    ${dragHandleHtml('Preis verschieben')}
    <div class="tpl-fields">
      <label>Name<input data-f="key" class="mono" value="${esc(p.key)}" autocapitalize="off" spellcheck="false" /></label>
      <label class="wide">Bezeichnung beim Asset<input data-f="label" value="${esc(p.label)}" /></label>
      <p class="tpl-result small mono" data-result>${p.key ? esc(priceVar(p.key)) : ''}</p>
    </div>
    <button type="button" class="icon-btn" data-remove aria-label="Preis entfernen">✕</button>
  </div>`;
}

function readPriceRow(row: HTMLElement): PriceSpec {
  const f = (k: string) => row.querySelector<HTMLInputElement>(`[data-f="${k}"]`)?.value.trim() ?? '';
  return { key: f('key'), label: f('label') || f('key') };
}

/** Höchstgröße einer GLB-Datei für Bauteile (unkomprimiert) */
const MAX_PART_FILE = 5 * 1024 * 1024;

const fileOptions = (files: TemplateFile[], cur = '') =>
  `<option value="">– Datei wählen –</option>${files.map((f) => `<option value="${esc(f.key)}" ${f.key === cur ? 'selected' : ''}>${esc(f.key)}</option>`).join('')}${
    cur && !files.some((f) => f.key === cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (fehlt)</option>` : ''}`;

function partRowHtml(p: PartDef, files: TemplateFile[]): string {
  const fx = (k: keyof PartDef, label: string, only = '') =>
    `<label class="${['x', 'y', 'z', 'when'].includes(k) ? 'wide' : ''}" ${only ? `data-only="${only}"` : ''} ${only && !only.split(' ').includes(p.shape) ? 'hidden' : ''}>${label}<input data-f="${k}" class="mono" value="${esc(p[k] ?? '')}" autocapitalize="off" spellcheck="false" /></label>`;
  const zyl = p.shape === 'zylinder';
  const shapes: [PartDef['shape'], string][] = [['quader', 'Quader'], ['zylinder', 'Zylinder / Kegel'], ['keil', 'Keil (Dreieck)'], ['glb', '3D-Datei (GLB)']];
  const glb = p.shape === 'glb';
  return `<div class="tpl-row sortable" data-part>
    ${dragHandleHtml('Bauteil verschieben')}
    <div class="tpl-fields part">
      <label>Name<input data-f="name" value="${esc(p.name)}" /></label>
      <label>Form<select data-f="shape">${shapes.map(([id, l]) => `<option value="${id}" ${p.shape === id ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label data-only="quader zylinder keil" ${glb ? 'hidden' : ''}>Farbe<input data-f="color" type="color" value="${esc(p.color || '#9aa7b4')}" /></label>
      <label data-only="glb" ${glb ? '' : 'hidden'}>Datei<select data-f="file">${fileOptions(files, p.file)}</select></label>
      ${fx('sx', 'Breite X', 'quader keil')}${fx('sy', 'Länge Y', 'quader keil')}${fx('sz', 'Höhe Z', 'quader keil')}
      ${fx('d', 'Durchmesser', 'zylinder')}${fx('d2', 'Ø anderes Ende', 'zylinder')}${fx('l', 'Länge', 'zylinder')}
      <label data-only="zylinder" ${zyl ? '' : 'hidden'}>Achse<select data-f="axis">${(['x', 'y', 'z'] as const).map((a) => `<option value="${a}" ${p.axis === a ? 'selected' : ''}>${a.toUpperCase()}${a === 'x' ? ' (quer)' : a === 'y' ? ' (längs)' : ' (hoch)'}</option>`).join('')}</select></label>
      <label data-only="glb" ${glb ? '' : 'hidden'}>Dehnen entlang<select data-f="stretchAxis">${([['', 'nicht dehnen'], ['x', 'X (quer)'], ['y', 'Y (längs)'], ['z', 'Z (hoch)']] as const).map(([a, l]) => `<option value="${a}" ${(p.stretchAxis ?? '') === a ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${fx('stretchFrom', 'Dehnzone von (mm)', 'glb')}${fx('stretchTo', 'Dehnzone bis (mm)', 'glb')}${fx('stretchLen', 'Länge gesamt (mm)', 'glb')}
      ${fx('x', glb ? 'Nullpunkt der Datei X' : 'Mitte X')}${fx('y', glb ? 'Nullpunkt der Datei Y' : 'Mitte Y')}${fx('z', glb ? 'Nullpunkt der Datei Z' : 'Mitte Z')}
      ${fx('count', 'Anzahl')}${fx('dx', 'Abstand X')}${fx('dy', 'Abstand Y')}
      ${fx('dz', 'Abstand Z')}${fx('rot', 'Drehung um Z (°)')}${fx('when', 'nur wenn')}
      <p class="tpl-result small" data-result></p>
    </div>
    <button type="button" class="icon-btn" data-remove aria-label="Bauteil entfernen">✕</button>
  </div>`;
}

function readPartRow(row: HTMLElement): PartDef {
  const out = newPart();
  for (const k of Object.keys(out) as (keyof PartDef)[]) {
    const el = row.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-f="${k}"]`);
    if (el) (out as unknown as Record<string, string>)[k] = el.value.trim();
  }
  // Firestore speichert kein undefined: leere Zusatzfelder ganz weglassen
  if (out.shape !== 'zylinder' || !out.d2) delete out.d2;
  if (out.shape === 'glb') {
    const f = (k: string) => row.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-f="${k}"]`)?.value.trim() ?? '';
    out.file = f('file');
    const ax = f('stretchAxis');
    if (ax === 'x' || ax === 'y' || ax === 'z') {
      Object.assign(out, { stretchAxis: ax, stretchFrom: f('stretchFrom'), stretchTo: f('stretchTo'), stretchLen: f('stretchLen') });
    }
  }
  return out;
}

function dockRowHtml(d: DockDef): string {
  const fx = (k: keyof DockDef, label: string, wide = false) =>
    `<label class="${wide ? 'wide' : ''}">${label}<input data-f="${k}" class="mono" value="${esc(d[k])}" autocapitalize="off" spellcheck="false" /></label>`;
  return `<div class="tpl-row sortable" data-dock>
    ${dragHandleHtml('Andockpunkt verschieben')}
    <div class="tpl-fields part">
      <label>Name<input data-f="name" value="${esc(d.name)}" /></label>
      <label>Art<select data-f="kind"><option value="andock" ${d.kind === 'andock' ? 'selected' : ''}>Andocken</option><option value="anbau" ${d.kind === 'anbau' ? 'selected' : ''}>Anbau</option></select></label>
      <label>Typ<input data-f="typ" value="${esc(d.typ)}" /></label>
      <label class="wide">Richtung<select data-f="dir">${DOCK_DIRS.map((x) => `<option value="${x.id}" ${x.id === d.dir ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
      ${fx('x', 'Lage X', true)}${fx('y', 'Lage Y', true)}${fx('z', 'Lage Z', true)}
      ${fx('count', 'Anzahl')}${fx('dx', 'Abstand X')}${fx('dy', 'Abstand Y')}
      ${fx('dz', 'Abstand Z')}${fx('rot', 'Richtung drehen um Z (°)')}${fx('when', 'nur wenn', true)}
      <p class="tpl-result small" data-result></p>
    </div>
    <button type="button" class="icon-btn" data-remove aria-label="Andockpunkt entfernen">✕</button>
  </div>`;
}

function readDockRow(row: HTMLElement): DockDef {
  const out = newDock();
  for (const k of Object.keys(out) as (keyof DockDef)[]) {
    const el = row.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-f="${k}"]`);
    if (el) (out as unknown as Record<string, string>)[k] = el.value.trim();
  }
  return out;
}

const RULE_ACTIONS: [RuleDef['action'], string][] = [['meldung', 'Meldung zeigen'], ['setzen', 'Wert setzen'], ['ausblenden', 'Wert ausblenden'], ['sperren', 'Wert sperren']];

const targetOptions = (params: ParamSpec[], cur: string) =>
  `<option value="">– Wert wählen –</option>${params.filter((p) => p.key).map((p) => `<option value="${esc(p.key)}" ${p.key.toLowerCase() === cur.toLowerCase() ? 'selected' : ''}>${esc(p.label)} (${esc(p.key)})</option>`).join('')}${
    cur && !params.some((p) => p.key.toLowerCase() === cur.toLowerCase()) ? `<option value="${esc(cur)}" selected>${esc(cur)} (fehlt)</option>` : ''}`;

function ruleRowHtml(r: RuleDef, params: ParamSpec[]): string {
  const only = (actions: string, html: string) => html.replace('<label', `<label data-only="${actions}" ${actions.split(' ').includes(r.action) ? '' : 'hidden'}`);
  return `<div class="tpl-row sortable" data-rule>
    ${dragHandleHtml('Regel verschieben')}
    <div class="tpl-fields part">
      <label class="wide">Wenn <span class="muted small">(Formel; leer = immer)</span><input data-f="when" class="mono" value="${esc(r.when)}" autocapitalize="off" spellcheck="false" /></label>
      <label>Dann<select data-f="action">${RULE_ACTIONS.map(([id, l]) => `<option value="${id}" ${id === r.action ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${only('meldung', `<label>Art<select data-f="level"><option value="warnung" ${r.level === 'warnung' ? 'selected' : ''}>Hinweis</option><option value="fehler" ${r.level === 'fehler' ? 'selected' : ''}>Fehler (sperrt Übernehmen)</option></select></label>`)}
      ${only('meldung', `<label class="wide">Text der Meldung<input data-f="text" value="${esc(r.text)}" /></label>`)}
      ${only('setzen ausblenden sperren', `<label>Wert<select data-f="target">${targetOptions(params, r.target)}</select></label>`)}
      ${only('setzen', `<label class="wide">Neuer Wert (Formel)<input data-f="value" class="mono" value="${esc(r.value)}" autocapitalize="off" spellcheck="false" /></label>`)}
      <p class="tpl-result small" data-result></p>
    </div>
    <button type="button" class="icon-btn" data-remove aria-label="Regel entfernen">✕</button>
  </div>`;
}

function readRuleRow(row: HTMLElement): RuleDef {
  const out = newRule();
  for (const k of Object.keys(out) as (keyof RuleDef)[]) {
    const el = row.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-f="${k}"]`);
    if (el) (out as unknown as Record<string, string>)[k] = el.value.trim();
  }
  return out;
}

const RULE_HELP = `<details class="small"><summary>Hilfe zu Regeln</summary>
  <p>Jede Regel prüft eine Bedingung („Wenn“, eine Formel wie bei den Bauteilen). Trifft sie zu, passiert das, was bei „Dann“ steht:</p>
  <ul>
    <li><strong>Meldung zeigen</strong>: Hinweis im Konfigurator. Ein <strong>Fehler</strong> verhindert das Übernehmen, bis die Auswahl passt.</li>
    <li><strong>Wert setzen</strong>: Der gewählte Wert bekommt das Ergebnis der Formel. Im Konfigurator steht am Feld „durch Regel: …“.</li>
    <li><strong>Wert ausblenden</strong> / <strong>Wert sperren</strong>: Der Wert ist im Konfigurator nicht zu sehen bzw. nicht änderbar.</li>
  </ul>
  <p>Die Regeln gelten von oben nach unten; jede sieht die Werte nach den Regeln darüber. Beispiele (nur zur Info): Wenn <span class="mono">NICHT(tisch)</span> → „Länge Anlauftisch“ ausblenden. Wenn <span class="mono">UND(leitkeile; NICHT(leitplanken))</span> → Meldung.</p>
  <p>Testen im Reiter „Ausprobieren“: Die Meldungen stehen links, unter jeder Regel steht, ob sie gerade zutrifft.</p>
</details>`;

const DOCK_HELP = `<details class="small"><summary>Hilfe zu Andockpunkten</summary>
  <p>Ein Andockpunkt ist eine Stelle, an der später ein anderes Asset anschließt (<strong>Andocken</strong>, z. B. Einlauf und Auslauf eines Förderers) oder ein Zubehör angebaut wird (<strong>Anbau</strong>). Die <strong>Richtung</strong> zeigt vom Asset weg zum Nachbarn. Nur Punkte mit gleichem <strong>Typ</strong> passen zusammen.</p>
  <p>Lage, Anzahl, Abstand und „nur wenn“ sind Formeln wie bei den Bauteilen (mm, mit <span class="mono">nr</span>). Links sind die Punkte als Pfeile zu sehen: grün = Andocken, orange = Anbau.</p>
</details>`;

const PART_HELP = `<details class="small"><summary>Hilfe zu Bauteilen</summary>
  <p>Jedes Feld ist eine Formel (mm). Achsen wie beim Asset: X quer, Y Förderrichtung, Z oben; 0/0/0 ist der Nullpunkt. „Mitte“ ist die Mitte des Bauteils.</p>
  <p><strong>Anzahl</strong> wiederholt das Bauteil, jedes weitere Stück um „Abstand“ versetzt. In allen Feldern gibt es zusätzlich <span class="mono">nr</span> = 1, 2, 3 … (das wievielte Stück). Beispiel (nur zur Info): Y = <span class="mono">-(rollen - nr) * teilung</span>.</p>
  <p><strong>nur wenn</strong>: Bauteil nur zeigen, wenn die Bedingung stimmt, z. B. <span class="mono">tisch</span> oder <span class="mono">antrieb = "kette"</span>. Ein Maß von 0 lässt das Stück weg.</p>
  <p><strong>Zylinder / Kegel</strong>: „Durchmesser“ gilt am Anfang der Achse (links, hinten bzw. unten), „Ø anderes Ende“ am anderen Ende. Leer = gleich (Zylinder).<br />
  <strong>3D-Datei</strong>: eine oben hochgeladene GLB-Datei. Ihr Nullpunkt kommt an die angegebene Stelle. <strong>Dehnzone</strong>: Der Bereich „von“ bis „bis“ (mm, gemessen ab dem Nullpunkt der Datei) wird so gestreckt oder gestaucht, dass die Datei entlang der Achse „Länge gesamt“ lang ist. Alles außerhalb der Zone behält seine Form.<br />
  <strong>Keil</strong>: Dreieck in der Draufsicht, der rechte Winkel liegt rechts hinten (+X, +Y). Mit „Drehung“ 90, 180 oder 270 zeigt er in eine andere Ecke.</p>
</details>`;

const HELP = `<details class="small"><summary>Hilfe zu Formeln</summary>
  <p>Schreibweise wie im deutschen Excel, ohne Gleichheitszeichen am Anfang. Argumente mit Semikolon trennen, Text in Anführungszeichen. Groß-/Kleinschreibung ist egal. Beispiele (nur zur Info):</p>
  <ul class="mono">
    <li>(rollen - 1) * teilung + anfang + ende</li>
    <li>WENN(antrieb = "zahn"; AUFRUNDEN(rollen / 3); 1)</li>
    <li>WENN(UND(tisch; tischlaenge &gt; 2000); 2; 1)</li>
  </ul>
  <p>Rechenzeichen: + − * / ^ &amp; (Text verbinden), Vergleiche: = &lt;&gt; &lt; &gt; &lt;= &gt;=.<br />
  Funktionen: WENN, UND, ODER, NICHT, MIN, MAX, SUMME, ABS, RUNDEN, AUFRUNDEN, ABRUNDEN, GANZZAHL, REST, WURZEL, POTENZ, PI, SIN, COS, TAN, ARCSIN, ARCCOS, ARCTAN, BOGENMASS, GRAD, TEXTVERKETTEN. Werte: WAHR, FALSCH.</p>
  <p>Häkchen <strong>intern</strong>: Zwischenergebnis, das beim Asset nicht angezeigt wird.</p>
  <p>Formeln mit den Namen <span class="mono">laenge</span>, <span class="mono">breite</span> und <span class="mono">hoehe</span> (mm) zeigen links eine Vorschau als Quader.</p>
</details>`;

// ---------- Seite ----------

export function renderEditor(main: HTMLElement, c: Catalog, v: Vorlage): () => void {
  const tabs: { id: TabId; label: string }[] = [
    { id: 'allgemein', label: 'Allgemein' },
    { id: 'param', label: 'Parameter' },
    { id: 'formeln', label: 'Formeln & Preis' },
    { id: 'teile', label: 'Bauteile' },
    { id: 'docks', label: 'Andockpunkte' },
    { id: 'regeln', label: 'Regeln' },
    { id: 'test', label: 'Ausprobieren' },
  ];
  let tab: TabId = 'param';
  try { tab = (localStorage.getItem(TAB_KEY) as TabId) || 'param'; } catch { /* egal */ }
  if (!tabs.some((t) => t.id === tab)) tab = 'param';

  main.innerHTML = `
    <form class="asset-page tpl-page" novalidate>
      <header class="ap-head">
        <a class="btn ghost" href="#/admin" data-close-link>← Vorlagen</a>
        <span class="code">Vorlage</span>
        <strong class="ap-title" data-title>${esc(v.name)}</strong>
        <span class="badge warn" data-dirty hidden>Nicht gespeichert</span>
        <span class="spacer"></span>
        <button type="button" class="btn danger" data-delete>Löschen</button>
        <button type="submit" class="btn primary-inline" data-save>Speichern</button>
      </header>
      <p class="msg err" role="alert"></p>
      <div class="ap-grid">
        <section class="ap-view">
          <div class="viewer tools" data-viewer><span class="muted small">3D-Ansicht wird geladen …</span></div>
          <div class="price-box tpl-results" data-results></div>
        </section>
        <section class="ap-side">
          <nav class="tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" class="tab" data-tab="${t.id}">${t.label}</button>`).join('')}</nav>
          <div class="ap-panel" data-panel="allgemein">
            <fieldset><legend>Vorlage</legend>
              <label>Name <input name="name" value="${esc(v.name)}" required /></label>
              <label>Beschreibung <textarea name="description" rows="3">${esc(v.description)}</textarea></label>
            </fieldset>
            <fieldset><legend>Anzeige beim Asset</legend>
              <label>Kurzbeschreibung (Formel) <span class="muted small">für Listen und Projekt; leer = alle Werte</span>
                <input name="summaryExpr" class="mono" value="${esc(v.summaryExpr ?? '')}" autocapitalize="off" spellcheck="false" /></label>
              <p class="tpl-result small" data-summary-result></p>
              <label>Beschreibung des Nullpunkts <textarea name="originText" rows="2">${esc(v.originText ?? '')}</textarea></label>
            </fieldset>
            ${isBuiltinTemplate(v.id) ? `<p class="muted small">Diese Vorlage ersetzt die fest programmierte Version „${esc(v.name)}“. „Löschen“ schaltet alle Assets wieder auf die fest programmierte Version zurück; ihre Werte bleiben erhalten.</p>` : ''}
          </div>
          <div class="ap-panel" data-panel="param">
            <fieldset><legend>Parameter (einstellbare Werte)</legend>
              <p class="muted small">Der <strong>Name in Formeln</strong> wird in den Formeln verwendet (klein, ohne Leerzeichen, z. B. <span class="mono">rollen</span>). Die <strong>Bezeichnung</strong> sieht der Vertrieb.</p>
              <div class="tpl-list" data-params>${v.params.map(paramRowHtml).join('')}</div>
              <button type="button" class="btn" data-add-param>+ Parameter</button>
            </fieldset>
          </div>
          <div class="ap-panel" data-panel="formeln">
            <fieldset><legend>Formeln</legend>
              ${HELP}
              <div class="tpl-list" data-formulas>${v.formulas.map(formulaRowHtml).join('')}</div>
              <button type="button" class="btn" data-add-formula>+ Formel</button>
            </fieldset>
            <fieldset><legend>Preise je Asset</legend>
              <p class="muted small">Diese Preise trägt man bei jedem Asset ein (Reiter „Parameter“). In der Preisformel heißen sie <span class="mono">preis_</span> + Name, z. B. <span class="mono">preis_rolle</span>.</p>
              <div class="tpl-list" data-prices>${(v.prices ?? []).map(priceRowHtml).join('')}</div>
              <button type="button" class="btn" data-add-price>+ Preis je Asset</button>
            </fieldset>
            <fieldset><legend>Preis</legend>
              <p class="muted small">Preis in €, zusätzlich zum Grundpreis des Assets. Leer = 0. Zum Ausprobieren zählt jeder Preis je Asset als 100 €.</p>
              <label>Preisformel<input name="priceExpr" class="mono" value="${esc(v.priceExpr)}" autocapitalize="off" spellcheck="false" /></label>
              <p class="tpl-result small" data-price-result></p>
            </fieldset>
          </div>
          <div class="ap-panel" data-panel="teile">
            <fieldset><legend>3D-Dateien für Bauteile (GLB)</legend>
              <p class="muted small">Kleine GLB-Dateien (höchstens 5 MB), z. B. Motor oder Gestell. Sie werden mit der Vorlage gespeichert. Ein Bauteil der Form „3D-Datei“ verwendet sie.</p>
              <div class="tpl-files" data-files></div>
              <label class="btn">+ GLB-Datei hochladen<input type="file" accept=".glb,model/gltf-binary" data-upload hidden /></label>
              <p class="small muted" data-upload-status></p>
            </fieldset>
            <fieldset><legend>Bauteile (3D-Modell)</legend>
              ${PART_HELP}
              <div class="tpl-list" data-parts>${(v.parts ?? []).map((p) => partRowHtml(p, v.files ?? [])).join('')}</div>
              <button type="button" class="btn" data-add-part>+ Bauteil</button>
            </fieldset>
          </div>
          <div class="ap-panel" data-panel="docks">
            <fieldset><legend>Andockpunkte</legend>
              ${DOCK_HELP}
              <div class="tpl-list" data-docks>${(v.docks ?? []).map(dockRowHtml).join('')}</div>
              <button type="button" class="btn" data-add-dock>+ Andockpunkt</button>
              ${v.id === RT_ID ? '<button type="button" class="btn" data-rt-docks>Einlauf und Auslauf einfügen</button>' : ''}
            </fieldset>
          </div>
          <div class="ap-panel" data-panel="regeln">
            <fieldset><legend>Wenn-dann-Regeln</legend>
              ${RULE_HELP}
              <div class="tpl-list" data-rules>${(v.rules ?? []).map((r) => ruleRowHtml(r, v.params)).join('')}</div>
              <button type="button" class="btn" data-add-rule>+ Regel</button>
              ${v.id === RT_ID ? '<button type="button" class="btn" data-rt-rules>Beispielregeln einfügen</button>' : ''}
            </fieldset>
          </div>
          <div class="ap-panel" data-panel="test">
            <fieldset><legend>Ausprobieren</legend>
              <p class="muted small">Werte zum Testen ändern. Sie werden nicht gespeichert. Ergebnisse stehen links.</p>
              <div class="grid2" data-test></div>
              <button type="button" class="btn small" data-test-reset>Auf Standardwerte zurücksetzen</button>
            </fieldset>
          </div>
        </section>
      </div>
    </form>`;

  const form = main.querySelector<HTMLFormElement>('form')!;
  const msg = form.querySelector<HTMLElement>('.msg')!;
  const paramsEl = form.querySelector<HTMLElement>('[data-params]')!;
  const formulasEl = form.querySelector<HTMLElement>('[data-formulas]')!;
  const partsEl = form.querySelector<HTMLElement>('[data-parts]')!;
  const pricesEl = form.querySelector<HTMLElement>('[data-prices]')!;
  const filesEl = form.querySelector<HTMLElement>('[data-files]')!;
  const docksEl = form.querySelector<HTMLElement>('[data-docks]')!;
  const rulesEl = form.querySelector<HTMLElement>('[data-rules]')!;
  const uploadStatus = form.querySelector<HTMLElement>('[data-upload-status]')!;
  let files: TemplateFile[] = [...(v.files ?? [])];
  const testEl = form.querySelector<HTMLElement>('[data-test]')!;
  const resultsEl = form.querySelector<HTMLElement>('[data-results]')!;
  const dirtyBadge = form.querySelector<HTMLElement>('[data-dirty]')!;
  let test: ParamValues = {};

  const showTab = (t: TabId) => {
    tab = t;
    try { localStorage.setItem(TAB_KEY, t); } catch { /* egal */ }
    form.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    form.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== t; });
  };
  form.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab as TabId)));
  showTab(tab);

  const read = (): Vorlage => {
    const d = new FormData(form);
    return {
      ...v,
      name: String(d.get('name') ?? '').trim(),
      description: String(d.get('description') ?? '').trim(),
      params: [...paramsEl.querySelectorAll<HTMLElement>('[data-param]')].map(readParamRow),
      formulas: [...formulasEl.querySelectorAll<HTMLElement>('[data-formula]')].map(readFormulaRow),
      priceExpr: String(d.get('priceExpr') ?? '').trim(),
      prices: [...pricesEl.querySelectorAll<HTMLElement>('[data-price]')].map(readPriceRow),
      summaryExpr: String(d.get('summaryExpr') ?? '').trim(),
      originText: String(d.get('originText') ?? '').trim(),
      parts: [...partsEl.querySelectorAll<HTMLElement>('[data-part]')].map(readPartRow),
      files,
      docks: [...docksEl.querySelectorAll<HTMLElement>('[data-dock]')].map(readDockRow),
      rules: [...rulesEl.querySelectorAll<HTMLElement>('[data-rule]')].map(readRuleRow),
    };
  };

  // Testwerte: Eingabefelder je Parameter, Werte bleiben beim Neuzeichnen erhalten
  let testSig = '';
  const drawTest = (cur: Vorlage) => {
    const sig = JSON.stringify(cur.params);
    if (sig === testSig) return;
    testSig = sig;
    const vals = vorlageValues(cur, test);
    testEl.innerHTML = cur.params.filter((p) => p.key).map((p) => {
      const val = vals[p.key];
      if (p.kind === 'bool') return `<label class="check"><input type="checkbox" data-t="${esc(p.key)}" ${val === true ? 'checked' : ''} /> ${esc(p.label)}</label>`;
      if (p.kind === 'choice') return `<label>${esc(p.label)}<select data-t="${esc(p.key)}">${(p.choices ?? []).map((ch) => `<option value="${esc(ch.value)}" ${ch.value === val ? 'selected' : ''}>${esc(ch.label)}</option>`).join('')}</select></label>`;
      return `<label>${esc(p.label)}${p.kind === 'mm' ? ' (mm)' : ''} <span class="muted small">${p.min ?? ''} bis ${p.max ?? ''}</span>
        <input type="number" inputmode="decimal" step="${p.kind === 'int' ? 1 : 'any'}" data-t="${esc(p.key)}" value="${esc(val)}" /></label>`;
    }).join('') || '<p class="muted small">Noch keine Parameter.</p>';
  };
  const readTest = () => {
    test = {};
    testEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-t]').forEach((el) => {
      test[el.dataset.t!] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
    });
  };

  // 3D-Vorschau (Quader aus laenge/breite/hoehe)
  type V = import('@/render3d/viewer').Viewer;
  let viewer: V | null = null;
  let disposed = false;
  let shown = false;
  const ready = Promise.all([import('@/render3d/viewer'), import('three')]).then(([vm, three]) => {
    if (disposed) return;
    const el = form.querySelector<HTMLElement>('[data-viewer]')!;
    el.innerHTML = '';
    viewer = vm.createViewer(el, { measure: {} });
    viewer.setOrigin(() => new three.Matrix4());
  });

  const update = async () => {
    const cur = read();
    drawTest(cur);
    // Regeln zuerst: alle Ergebnisse rechnen mit den Werten nach den Regeln
    const raw = vorlageValues(cur, test);
    const rs = applyRules(cur, raw);
    const eff = rs.values;
    rulesEl.querySelectorAll<HTMLElement>('[data-rule]').forEach((row, i) => {
      const out = row.querySelector<HTMLElement>('[data-result]')!;
      const err = rs.errors[i];
      out.className = `tpl-result small ${err ? 'err' : rs.hits[i] ? 'ok' : ''}`;
      out.textContent = err ? `Fehler: ${err}` : rs.hits[i] ? 'trifft gerade zu' : 'trifft gerade nicht zu';
    });
    testEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-t]').forEach((el) => {
      const k = el.dataset.t!;
      const label = el.closest('label');
      if (label) label.classList.toggle('rule-hidden', rs.hidden.includes(k));
      el.disabled = rs.locked.includes(k);
      ruleNote(el, eff[k] !== raw[k] ? eff[k] : undefined);
    });
    const r = evaluateVorlage(cur, eff, Object.fromEntries((cur.prices ?? []).map((p) => [p.key, 100])));
    pricesEl.querySelectorAll<HTMLElement>('[data-price]').forEach((row, i) => {
      const k = cur.prices?.[i]?.key;
      row.querySelector<HTMLElement>('[data-result]')!.textContent = k ? priceVar(k) : '';
    });
    const sr = form.querySelector<HTMLElement>('[data-summary-result]')!;
    if (cur.summaryExpr) {
      sr.textContent = vorlageToTemplate(cur).summary(eff);
    } else sr.textContent = '';
    // Ergebnis je Formel
    formulasEl.querySelectorAll<HTMLElement>('[data-formula]').forEach((row, i) => {
      const f = cur.formulas[i];
      const out = row.querySelector<HTMLElement>('[data-result]')!;
      const err = f && r.errors[f.key];
      const val = f && r.vars[f.key.toLowerCase()];
      out.className = `tpl-result small ${err ? 'err' : ''}`;
      out.textContent = !f?.key || !f.expr ? '' : err ? `Fehler: ${err}` : `= ${formatValue(val)}${f.unit ? ` ${f.unit}` : ''}`;
    });
    const pr = form.querySelector<HTMLElement>('[data-price-result]')!;
    pr.className = `tpl-result small ${r.priceError ? 'err' : ''}`;
    pr.textContent = r.priceError ? `Fehler: ${r.priceError}` : `= ${formatEuro(r.price ?? 0)}`;
    resultsEl.innerHTML = [
      ...rs.messages.map((m) => `<span class="${m.level === 'fehler' ? 'err' : 'rule-warn'}">${m.level === 'fehler' ? 'Fehler' : 'Hinweis'}</span><strong class="${m.level === 'fehler' ? 'err' : ''}">${esc(m.text)}</strong>`),
      ...cur.formulas.filter((f) => f.key && !f.hidden).map((f) => {
        const err = r.errors[f.key];
        return `<span class="mono">${esc(f.key)}</span><strong class="${err ? 'err' : ''}">${err ? 'Fehler' : `${esc(formatValue(r.vars[f.key.toLowerCase()]))}${f.unit ? ` ${esc(f.unit)}` : ''}`}</strong>`;
      }),
      `<span>Preis (zusätzlich zum Grundpreis)</span><strong class="${r.priceError ? 'err' : ''}">${r.priceError ? 'Fehler' : formatEuro(r.price ?? 0)}</strong>`,
    ].join('');
    const parts = evaluateParts(cur, eff, r);
    const gp = await import('@/render3d/glb-parts');
    await gp.loadGlbParts(files.map((f) => f.fileId), fileUrl);
    partsEl.querySelectorAll<HTMLElement>('[data-part]').forEach((row, i) => {
      const out = row.querySelector<HTMLElement>('[data-result]')!;
      const err = parts.errors[i];
      const n = parts.instances.filter((x) => x.part === i).length;
      const p = cur.parts?.[i];
      const fb = p?.shape === 'glb' ? gp.glbBox(files.find((f) => f.key === p.file)?.fileId ?? '') : undefined;
      const mm = (a: number, b: number) => `${Math.round(a).toLocaleString('de-DE')} bis ${Math.round(b).toLocaleString('de-DE')}`;
      const info = fb ? ` · Datei: X ${mm(fb.min.x, fb.max.x)}, Y ${mm(fb.min.y, fb.max.y)}, Z ${mm(fb.min.z, fb.max.z)} mm` : '';
      out.className = `tpl-result small ${err ? 'err' : ''}`;
      out.textContent = err ? `Fehler: ${err}` : `${n === 1 ? '1 Stück' : `${n} Stück`}${info}`;
    });
    const dk = evaluateDocks(cur, eff, r);
    docksEl.querySelectorAll<HTMLElement>('[data-dock]').forEach((row, i) => {
      const out = row.querySelector<HTMLElement>('[data-result]')!;
      const err = dk.errors[i];
      const mine = err || !cur.docks?.[i] ? [] : evaluateDocks({ ...cur, docks: [cur.docks[i]] }, eff, r).docks;
      const fmt = (x: number) => Math.round(x).toLocaleString('de-DE');
      out.className = `tpl-result small ${err ? 'err' : ''}`;
      out.textContent = err ? `Fehler: ${err}`
        : !mine.length ? 'nicht vorhanden (Bedingung oder Anzahl 0)'
          : mine.length === 1 ? `bei X ${fmt(mine[0].pos[0])} · Y ${fmt(mine[0].pos[1])} · Z ${fmt(mine[0].pos[2])} mm`
            : `${mine.length} Punkte, der erste bei X ${fmt(mine[0].pos[0])} · Y ${fmt(mine[0].pos[1])} · Z ${fmt(mine[0].pos[2])} mm`;
    });
    await ready;
    if (!viewer || disposed) return;
    if (parts.instances.length) {
      const { buildParts } = await import('@/render3d/parametric');
      viewer.showObject(buildParts(parts.instances), shown);
    } else {
      const dim = (k: string) => { const x = r.vars[k]; return typeof x === 'number' && x > 0 ? x : 0; };
      const d = { laenge: dim('laenge'), breite: dim('breite'), hoehe: dim('hoehe') };
      viewer.showBox(d.laenge && d.breite && d.hoehe ? d : { laenge: 1000, breite: 1000, hoehe: 1000 }, shown);
    }
    viewer.showDocks(dk.docks);
    shown = true;
  };
  let timer = 0;
  const schedule = () => { clearTimeout(timer); timer = window.setTimeout(() => void update(), 150); };

  // Ungespeichert
  let dirty = false;
  const setDirty = (on: boolean) => { dirty = on; dirtyBadge.hidden = !on; };
  form.addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-test]')) { readTest(); schedule(); return; }
    if (t.closest('.viewer')) return;
    if (t.getAttribute('name') === 'name') form.querySelector('[data-title]')!.textContent = (t as HTMLInputElement).value || 'Vorlage';
    setDirty(true);
    schedule();
  });
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-test]')) { readTest(); schedule(); return; }
    // Art oder Einträge geändert: Zeile neu aufbauen (andere Felder)
    const row = t.closest<HTMLElement>('[data-param]');
    if (row && (t.dataset.f === 'kind' || t.dataset.f === 'choices')) {
      const p = readParamRow(row);
      if (t.dataset.f === 'kind') { p.default = p.kind === 'bool' ? false : p.kind === 'choice' ? '' : 0; if (p.kind === 'choice' && !p.choices) p.choices = []; }
      row.outerHTML = paramRowHtml(p);
    }
    const prow = t.closest<HTMLElement>('[data-part]');
    if (prow && t.dataset.f === 'shape') {
      // andere Form: Zeile neu aufbauen (andere Felder und Beschriftungen)
      prow.outerHTML = partRowHtml(readPartRow(prow), files);
      drawFiles();
    }
    if (prow && t.dataset.f === 'file') drawFiles();
    const rrow = t.closest<HTMLElement>('[data-rule]');
    if (rrow && t.dataset.f === 'action') rrow.outerHTML = ruleRowHtml(readRuleRow(rrow), read().params);
    if (t.closest('[data-param]')) {
      const params = read().params;
      rulesEl.querySelectorAll<HTMLSelectElement>('select[data-f="target"]').forEach((sel) => { sel.innerHTML = targetOptions(params, sel.value); });
    }
    setDirty(true);
    schedule();
  });

  const addRow = (list: HTMLElement, html: string) => {
    list.insertAdjacentHTML('beforeend', html);
    list.lastElementChild?.querySelector<HTMLInputElement>('[data-f="key"]')?.focus();
    setDirty(true);
    schedule();
  };
  form.querySelector('[data-add-param]')!.addEventListener('click', () => addRow(paramsEl, paramRowHtml({ key: '', label: '', kind: 'mm', default: 0 })));
  form.querySelector('[data-add-formula]')!.addEventListener('click', () => addRow(formulasEl, formulaRowHtml({ key: '', expr: '' })));
  form.querySelector('[data-add-price]')!.addEventListener('click', () => addRow(pricesEl, priceRowHtml({ key: '', label: '' })));
  form.querySelector('[data-add-part]')!.addEventListener('click', () => {
    partsEl.insertAdjacentHTML('beforeend', partRowHtml(newPart(`Bauteil ${partsEl.children.length + 1}`), files));
    setDirty(true);
    schedule();
  });
  form.querySelector('[data-add-dock]')!.addEventListener('click', () => {
    docksEl.insertAdjacentHTML('beforeend', dockRowHtml(newDock(`Andockpunkt ${docksEl.children.length + 1}`)));
    setDirty(true);
    schedule();
  });
  form.querySelector('[data-rt-docks]')?.addEventListener('click', () => {
    docksEl.insertAdjacentHTML('beforeend', rtDocks().map(dockRowHtml).join(''));
    setDirty(true);
    schedule();
  });
  form.querySelector('[data-add-rule]')!.addEventListener('click', () => {
    rulesEl.insertAdjacentHTML('beforeend', ruleRowHtml(newRule(), read().params));
    setDirty(true);
    schedule();
  });
  form.querySelector('[data-rt-rules]')?.addEventListener('click', () => {
    rulesEl.insertAdjacentHTML('beforeend', rtRules().map((r) => ruleRowHtml(r, read().params)).join(''));
    setDirty(true);
    schedule();
  });
  for (const list of [paramsEl, formulasEl, pricesEl, partsEl, docksEl, rulesEl]) {
    list.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-remove]');
      if (!b) return;
      b.closest('.tpl-row')!.remove();
      setDirty(true);
      schedule();
    });
    makeSortable(list, { item: '.tpl-row', onChange: () => { setDirty(true); schedule(); } });
  }
  form.querySelector('[data-test-reset]')!.addEventListener('click', () => { test = {}; testSig = ''; schedule(); });

  // GLB-Dateien
  const kb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${(b / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`);
  const drawFiles = () => {
    const used = new Set((read().parts ?? []).filter((p) => p.shape === 'glb').map((p) => p.file));
    filesEl.innerHTML = files.map((f, i) => `<div class="tpl-file">
        <span class="mono">${esc(f.key)}</span><span class="muted small grow">${esc(f.name)} · ${kb(f.size)}</span>
        ${used.has(f.key) ? '<span class="muted small">verwendet</span>' : `<button type="button" class="icon-btn" data-file-remove="${i}" aria-label="Datei ${esc(f.key)} entfernen">✕</button>`}
      </div>`).join('') || '<p class="muted small">Noch keine Dateien.</p>';
    partsEl.querySelectorAll<HTMLSelectElement>('select[data-f="file"]').forEach((sel) => { sel.innerHTML = fileOptions(files, sel.value); });
  };
  drawFiles();
  filesEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-file-remove]');
    if (!b) return;
    files = files.filter((_, i) => i !== Number(b.dataset.fileRemove));
    drawFiles();
    setDirty(true);
    schedule();
  });
  form.querySelector<HTMLInputElement>('[data-upload]')!.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    uploadStatus.className = 'small muted';
    try {
      if (!/\.glb$/i.test(file.name)) throw new Error('Bitte eine GLB-Datei wählen.');
      if (file.size > MAX_PART_FILE) throw new Error(`Die Datei ist ${kb(file.size)} groß. Erlaubt sind höchstens 5 MB. Bitte das Modell vereinfachen.`);
      uploadStatus.textContent = `${file.name} wird geprüft …`;
      const { parseGlb } = await import('@/render3d/glb-parts');
      const info = await parseGlb(await file.arrayBuffer());
      const base = file.name.replace(/\.glb$/i, '').toLowerCase().replace(/[^a-z0-9äöüß_]+/g, '_').replace(/^[^a-zäöüß]+/, '') || 'datei';
      let key = base;
      for (let n = 2; files.some((f) => f.key === key); n++) key = `${base}_${n}`;
      uploadStatus.textContent = `${file.name} wird gespeichert …`;
      const fileId = `vorlage_${v.id}_${Date.now()}_${key}.glb`;
      await putFile(fileId, file, 'model/gltf-binary');
      files = [...files, { key, name: file.name, fileId, size: file.size }];
      drawFiles();
      setDirty(true);
      schedule();
      const s3 = info.size;
      uploadStatus.textContent = `„${key}“ hochgeladen: ${Math.round(s3.x).toLocaleString('de-DE')} × ${Math.round(s3.y).toLocaleString('de-DE')} × ${Math.round(s3.z).toLocaleString('de-DE')} mm (X × Y × Z), ${Math.round(info.triangles).toLocaleString('de-DE')} Dreiecke. Bitte die Vorlage speichern.`;
    } catch (err) {
      uploadStatus.className = 'small err';
      uploadStatus.textContent = err instanceof Error ? err.message : String(err);
    }
  });

  // Speichern / Löschen
  const saveBtn = form.querySelector<HTMLButtonElement>('[data-save]')!;
  async function save() {
    if (saveBtn.disabled) return;
    msg.textContent = '';
    const cur = read();
    const problems = checkVorlage(cur);
    if (cur.name && c.templates.some((t) => t.id !== v.id && t.name.toLowerCase() === cur.name.toLowerCase())) problems.unshift('Eine andere Vorlage hat schon diesen Namen.');
    if (problems.length) { msg.innerHTML = `Nicht gespeichert:<br />${problems.map(esc).join('<br />')}`; return; }
    saveBtn.disabled = true;
    try {
      await saveTemplate(cur);
      v = cur;
      setDirty(false);
      toast('Gespeichert');
    } catch (e) {
      msg.textContent = e instanceof Error ? e.message : String(e);
    } finally { saveBtn.disabled = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); void save(); });
  const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } };
  document.addEventListener('keydown', onKey);
  const onUnload = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onUnload);
  form.querySelector('[data-close-link]')!.addEventListener('click', (e) => {
    e.preventDefault();
    if (dirty && !confirm('Es gibt ungespeicherte Änderungen. Trotzdem schließen?')) return;
    setDirty(false);
    navigate('/admin');
  });
  form.querySelector('[data-delete]')!.addEventListener('click', async () => {
    const users = c.assets.filter((a) => a.parametric?.template === v.id).map((a) => a.id);
    if (isBuiltinTemplate(v.id)) {
      if (!confirm(`Vorlage „${v.name}“ löschen? ${users.length ? `${users.length} Assets nutzen` : 'Assets nutzen'} dann wieder die fest programmierte Version. Ihre Werte bleiben erhalten.`)) return;
    } else {
      if (users.length) { msg.textContent = `Wird noch verwendet in: ${users.join(', ')}`; return; }
      if (!confirm(`Vorlage „${v.name}“ wirklich löschen?`)) return;
    }
    await deleteTemplate(v.id);
    for (const f of v.files ?? []) await deleteFile(f.fileId).catch(() => { /* bleibt als „nicht verwendet“ */ });
    setDirty(false);
    toast('Gelöscht');
    navigate('/admin');
  });

  void update();
  return () => {
    disposed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    viewer?.dispose();
  };
}
