/**
 * Reiter „Bearbeitung“ (0.144, Animation A2): was macht diese Hauptmaschine mit dem Stamm?
 * Liste von Schritten (Vorbild Linck Profiliertechnik), je Schritt die Werkzeugebene in mm ab Einfügepunkt YE.
 * Rechts daneben: Querschnitt nach jedem Schritt als kleines Bild.
 * Gespeichert wird als JSON in einem versteckten Feld, gelesen beim Speichern (readProcess).
 */
import type { Asset } from '@/domain/catalog';
import {
  cleanProcess, newStep, sections, sortedSteps, stepLabel, STEP_KINDS, type ProcessDef, type ProcessStep, type Section, type StepKind,
} from '@/domain/simulation/process';
import { esc } from '@/ui/dom';

/** Reiter zeigen: bei Hauptmaschinen immer, sonst nur, wenn schon eine Bearbeitung eingetragen ist */
export const showProcessTab = (a: Asset) => a.category === 'HM' || !!a.process?.steps.length;

export function processTabHtml(a: Asset): string {
  return `<fieldset class="proc" data-proc>
    <legend>Bearbeitung</legend>
    <input type="hidden" name="process-json" value="${esc(JSON.stringify(a.process ?? { steps: [] }))}" />
    <p class="muted small">Was passiert in dieser Maschine mit dem Stamm? Jeder Schritt sitzt an einer <b>Werkzeugebene</b>:
      Abstand vom Einlauf (<span class="port-key ins">Einfügepunkt YE</span>) in Förderrichtung, in mm.
      Der Stamm kommt an den Werkzeugen in der Reihenfolge dieser Abstände vorbei. In der Animation im Konfigurator
      ändert sich an jeder Werkzeugebene die Form des Stamms.</p>
    <div class="proc-list" data-proc-list></div>
    <div class="proc-add" role="group" aria-label="Schritt hinzufügen">
      ${STEP_KINDS.map((k) => `<button type="button" class="btn small" data-proc-add="${k.id}" title="${esc(k.hint)}">＋ ${esc(k.label)}</button>`).join('')}
    </div>
    <h3>Querschnitt nach jedem Schritt</h3>
    <p class="muted small">Blick in Förderrichtung, gerechnet mit Ø 400 mm. Hellbraun = Hauptware, dunkler = abgetrennte Seitenware.</p>
    <div class="proc-preview" data-proc-preview></div>
  </fieldset>`;
}

const AXIS_TEXT: Partial<Record<StepKind, [string, string]>> = {
  vorschnitt: ['Flächen links + rechts', 'Flächen oben + unten'],
  nachschnitt: ['Flächen links + rechts', 'Flächen oben + unten'],
  profilieren: ['Seitenware links + rechts', 'Seitenware oben + unten'],
  seitenware: ['Seitenware links + rechts', 'Seitenware oben + unten'],
  nachschnittsaege: ['Schnitte senkrecht', 'Schnitte waagrecht'],
  horizontal: ['Schnitte senkrecht', 'Schnitte waagrecht'],
};

function numField(st: ProcessStep, k: keyof ProcessStep, label: string, unit: string, min = 0, step = 1): string {
  const v = st[k];
  return `<label>${esc(label)} <input type="number" inputmode="decimal" min="${min}" step="${step}" data-proc-k="${k}" value="${v ?? ''}" />${unit ? ` ${esc(unit)}` : ''}</label>`;
}

function stepHtml(st: ProcessStep, i: number): string {
  const ax = AXIS_TEXT[st.kind];
  const vals: string[] = [numField(st, 'at', 'Lage', 'mm ab YE', -100000, 10)];
  if (ax) vals.push(`<label><select data-proc-k="axis">
      <option value="seiten" ${st.axis !== 'obenunten' ? 'selected' : ''}>${esc(ax[0])}</option>
      <option value="obenunten" ${st.axis === 'obenunten' ? 'selected' : ''}>${esc(ax[1])}</option></select></label>`);
  switch (st.kind) {
    case 'eindrehen': vals.push(numField(st, 'angle', 'Winkel', '°', -360, 5)); break;
    case 'vorschnitt': case 'nachschnitt': vals.push(numField(st, 'width', 'Abstand der Flächen', 'mm', 1, 5)); break;
    case 'profilieren': vals.push(numField(st, 'count', 'Bretter je Seite', '', 1), numField(st, 'thick', 'Dicke', 'mm', 1), numField(st, 'width', 'Brettbreite', 'mm', 1, 5)); break;
    case 'seitenware': vals.push(numField(st, 'count', 'Bretter je Seite', '', 1), numField(st, 'thick', 'Dicke', 'mm', 1)); break;
    case 'nachschnittsaege': case 'horizontal': vals.push(numField(st, 'count', 'Teile', '', 1)); break;
  }
  vals.push(`<label>Bezeichnung <input type="text" maxlength="60" data-proc-k="note" value="${esc(st.note ?? '')}" placeholder="z. B. VPM 1" /></label>`);
  const hint = STEP_KINDS.find((k) => k.id === st.kind)?.hint ?? '';
  return `<div class="proc-step" data-proc-i="${i}">
    <header><strong>${i + 1}. ${esc(stepLabel(st.kind))}</strong><span class="muted small">${esc(hint)}</span>
      <button type="button" class="btn small ghost" data-proc-del="${i}" aria-label="Schritt löschen" title="Schritt löschen">✕</button></header>
    <div class="proc-vals">${vals.join('')}</div>
  </div>`;
}

/** Querschnitt als kleines SVG */
export function sectionSvg(s: Section, r: number): string {
  const R = r * 1.15;
  const poly = (pts: [number, number][]) => pts.map((p) => `${p[0].toFixed(1)},${(-p[1]).toFixed(1)}`).join(' ');
  const body = s.round
    ? `<circle r="${r}" fill="${s.bark ? '#6b4a2e' : '#e3c48f'}" /><circle r="${r * 0.92}" fill="#ecd3a2" />`
    : s.pieces.map((p) => `<polygon points="${poly(p.pts)}" fill="${p.kind === 'side' ? '#c99a5b' : '#ecd3a2'}" stroke="#8a5a2b" stroke-width="${r / 60}" />`).join('');
  return `<svg viewBox="${-R} ${-R} ${2 * R} ${2 * R}" aria-hidden="true"><circle r="${r}" fill="none" stroke="currentColor" stroke-opacity=".15" stroke-dasharray="${r / 12}" />${body}</svg>`;
}

export function bindProcess(form: HTMLFormElement): void {
  const root = form.querySelector<HTMLElement>('[data-proc]');
  if (!root) return;
  const hidden = root.querySelector<HTMLInputElement>('[name=process-json]')!;
  const list = root.querySelector<HTMLElement>('[data-proc-list]')!;
  const preview = root.querySelector<HTMLElement>('[data-proc-preview]')!;
  let steps: ProcessStep[] = [];
  try { steps = cleanProcess(JSON.parse(hidden.value))?.steps ?? []; } catch { steps = []; }

  const store = (dirty: boolean) => {
    hidden.value = JSON.stringify({ steps });
    if (dirty) form.dispatchEvent(new Event('input', { bubbles: true }));
    drawPreview();
  };
  const drawPreview = () => {
    const ordered = sortedSteps(steps);
    const secs = sections(ordered, 400);
    preview.innerHTML = secs.map((s, i) => `<figure>${sectionSvg(s, 200)}<figcaption>${i === 0 ? 'Roh' : `${steps.indexOf(ordered[i - 1]) + 1}. ${esc(stepLabel(ordered[i - 1].kind))}`}</figcaption></figure>`).join('');
  };
  const draw = () => {
    list.innerHTML = steps.length ? steps.map(stepHtml).join('') : '<p class="muted small">Noch keine Schritte. Unten einen Schritt hinzufügen.</p>';
    drawPreview();
  };
  draw();

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const add = t.closest<HTMLElement>('[data-proc-add]');
    if (add) {
      const at = steps.length ? Math.max(...steps.map((s) => s.at)) + 500 : 500;
      steps.push(newStep(add.dataset.procAdd as StepKind, `s${Date.now().toString(36)}`, at));
      draw(); store(true);
      return;
    }
    const del = t.closest<HTMLElement>('[data-proc-del]');
    if (del) { steps.splice(Number(del.dataset.procDel), 1); draw(); store(true); }
  });
  // Werte ändern: nur speichern und Vorschau neu (Liste nicht neu zeichnen, sonst springt der Cursor)
  root.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset.procK as keyof ProcessStep | undefined;
    const row = el.closest<HTMLElement>('[data-proc-i]');
    if (!k || !row) return;
    const st = steps[Number(row.dataset.procI)];
    if (!st) return;
    const raw = el.value.trim().replace(',', '.');
    if (k === 'note') st.note = raw || undefined;
    else if (k === 'axis') st.axis = raw === 'obenunten' ? 'obenunten' : 'seiten';
    else if (raw === '') delete st[k];
    else if (Number.isFinite(Number(raw))) (st as unknown as Record<string, number>)[k] = Number(raw);
    steps = cleanProcess({ steps })?.steps ?? [];
    hidden.value = JSON.stringify({ steps });
    drawPreview();
  });
}

/** Beim Speichern: Bearbeitung aus dem Formular (fehlt der Reiter = unverändert) */
export function readProcess(form: HTMLFormElement, before: ProcessDef | undefined): ProcessDef | undefined {
  const v = form.querySelector<HTMLInputElement>('[name=process-json]')?.value;
  if (v === undefined) return before;
  try { return cleanProcess(JSON.parse(v)); } catch { return before; }
}
