/**
 * Bearbeitung einer Maschine bearbeiten (0.144/0.145): Liste der Schritte mit Werten + Knöpfe zum Hinzufügen,
 * optional die Querschnitt-Vorschau. Benutzt im Admin (Reiter „Bearbeitung“) und in der Animation (📋 Maschinen, je Anlage).
 */
import {
  cleanProcess, newStep, sections, sortedSteps, stepLabel, STEP_KINDS, type ProcessStep, type Section, type StepKind,
} from '@/domain/simulation/process';
import { esc } from './dom';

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
    <header><strong title="${esc(hint)}">${i + 1}. ${esc(stepLabel(st.kind))}</strong><span class="muted small proc-hint">${esc(hint)}</span>
      <button type="button" class="btn small ghost" data-proc-del="${i}" aria-label="Funktion entfernen" title="Funktion entfernen">✕</button></header>
    <div class="proc-vals">${vals.join('')}</div>
  </div>`;
}

/** Querschnitt als kleines SVG */
export function sectionSvg(s: Section, r: number): string {
  const R = r * 1.15;
  const poly = (pts: [number, number][]) => pts.map((p) => `${p[0].toFixed(1)},${(-p[1]).toFixed(1)}`).join(' ');
  const body = s.round
    ? `<circle r="${r}" fill="${s.bark ? '#80603f' : '#e3c48f'}" /><circle r="${r * 0.92}" fill="#ecd3a2" />`
    : s.pieces.map((p) => `<polygon points="${poly(p.pts)}" fill="${p.kind === 'side' ? '#c99a5b' : '#ecd3a2'}" stroke="#8a5a2b" stroke-width="${r / 60}" />`).join('');
  return `<svg viewBox="${-R} ${-R} ${2 * R} ${2 * R}" aria-hidden="true"><circle r="${r}" fill="none" stroke="currentColor" stroke-opacity=".15" stroke-dasharray="${r / 12}" />${body}</svg>`;
}

export interface ProcessEditor { set(steps: ProcessStep[]): void; dispose(): void }

/**
 * Editor in `root` einhängen. `onChange` bekommt nach jeder Änderung die bereinigten Schritte.
 * `structural` = Schritt dazu/weg (dann wird die Liste neu gezeichnet), sonst nur ein Wert geändert.
 */
export function mountProcessEditor(root: HTMLElement, steps: ProcessStep[], onChange: (steps: ProcessStep[], structural: boolean) => void,
  o: { preview?: boolean; addLabel?: string } = {}): ProcessEditor {
  root.classList.add('proc');
  root.innerHTML = `
    <div class="proc-list" data-proc-list></div>
    <details class="proc-add-box">
      <summary class="btn small">＋ ${esc(o.addLabel ?? 'Funktion hinzufügen')}</summary>
      <div class="proc-add" role="group" aria-label="Funktion hinzufügen">
        ${STEP_KINDS.map((k) => `<button type="button" class="btn small" data-proc-add="${k.id}" title="${esc(k.hint)}">${esc(k.label)}</button>`).join('')}
      </div>
    </details>
    ${o.preview ? `<h3>Querschnitt nach jedem Schritt</h3>
      <p class="muted small">Blick in Förderrichtung, gerechnet mit Ø 400 mm. Hellbraun = Hauptware, dunkler = abgetrennte Seitenware.</p>
      <div class="proc-preview" data-proc-preview></div>` : ''}`;
  const list = root.querySelector<HTMLElement>('[data-proc-list]')!;
  const preview = root.querySelector<HTMLElement>('[data-proc-preview]');
  let cur = steps.map((s) => ({ ...s }));

  const drawPreview = () => {
    if (!preview) return;
    const ordered = sortedSteps(cur);
    preview.innerHTML = sections(ordered, 400).map((s, i) => `<figure>${sectionSvg(s, 200)}<figcaption>${i === 0 ? 'Roh'
      : `${cur.indexOf(ordered[i - 1]) + 1}. ${esc(stepLabel(ordered[i - 1].kind))}`}</figcaption></figure>`).join('');
  };
  const draw = () => {
    list.innerHTML = cur.length ? cur.map(stepHtml).join('') : '<p class="muted small">Keine Bearbeitung – die Maschine transportiert den Stamm nur weiter.</p>';
    drawPreview();
  };
  draw();

  const onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const add = t.closest<HTMLElement>('[data-proc-add]');
    if (add) {
      const at = cur.length ? Math.max(...cur.map((s) => s.at)) + 500 : 500;
      cur.push(newStep(add.dataset.procAdd as StepKind, `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at));
      add.closest('details')?.removeAttribute('open');
      draw(); onChange(cur, true);
      return;
    }
    const del = t.closest<HTMLElement>('[data-proc-del]');
    if (del) { cur.splice(Number(del.dataset.procDel), 1); draw(); onChange(cur, true); }
  };
  // Werte ändern: Liste nicht neu zeichnen (sonst springt der Cursor), nur Vorschau
  const onInput = (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const k = el.dataset.procK as keyof ProcessStep | undefined;
    const row = el.closest<HTMLElement>('[data-proc-i]');
    if (!k || !row) return;
    const st = cur[Number(row.dataset.procI)];
    if (!st) return;
    const raw = el.value.trim().replace(',', '.');
    if (k === 'note') st.note = raw || undefined;
    else if (k === 'axis') st.axis = raw === 'obenunten' ? 'obenunten' : 'seiten';
    else if (raw === '') delete st[k];
    else if (Number.isFinite(Number(raw))) (st as unknown as Record<string, number>)[k] = Number(raw);
    const clean = cleanProcess({ steps: cur })?.steps ?? [];
    // Objekte behalten (Index der Zeilen), nur Werte übernehmen
    clean.forEach((c, i) => Object.assign(cur[i], c));
    drawPreview();
    onChange(cur, false);
  };
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  return {
    set(steps) { cur = steps.map((s) => ({ ...s })); draw(); },
    dispose() { root.removeEventListener('click', onClick); root.removeEventListener('input', onInput); },
  };
}
