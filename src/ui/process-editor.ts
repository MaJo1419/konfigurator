/**
 * Bearbeitung einer Maschine bearbeiten (0.144/0.145): Liste der Schritte mit Werten + Knöpfe zum Hinzufügen,
 * optional die Querschnitt-Vorschau. Benutzt im Admin (Reiter „Bearbeitung“) und in der Animation (📋 Maschinen, je Anlage).
 */
import {
  cleanProcess, KERF, maxUnit, moveInfo, MOVE_KINDS, newStep, overMax, SAW_KINDS, sections, sortedSteps, stepBoards, stepLabel, STEP_KINDS, type Move, type MoveKind, type ProcessStep, type Section, type StepKind,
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

/** 0.177 (Basti): geschlitztes Seitenbrett – Teile gleich breit oder eigene Breite je Teil (Rest = letztes Teil) */
function slitHtml(b: { n?: number; ns?: number[] }, dirTxt: string): string {
  const n = b.n ?? 1;
  const own = !!b.ns?.length;
  const ins = own ? Array.from({ length: n - 1 }, (_, z) => `<label>Teil ${z + 1} <input type="number" inputmode="decimal" min="1" step="1" data-board-ns="${z}" value="${b.ns![z] ?? ''}" placeholder="gleich" /> mm</label>`).join('') + `<span class="muted small">Teil ${n} = Rest</span>` : '';
  return `<label title="Breite der Teile ${dirTxt}">Breite <select data-board-k="nsMode">
      <option value="gleich" ${own ? '' : 'selected'}>gleich</option>
      <option value="je" ${own ? 'selected' : ''}>je Teil</option></select></label>${ins}`;
}

/** 0.149: Seitenbretter einzeln – Dicke (und beim Profilieren die Höhe) je Brett, von außen nach innen */
function boardsHtml(st: ProcessStep): string {
  const withH = st.kind === 'profilieren';
  const hLabel = st.axis === 'obenunten' ? 'Breite' : 'Höhe';
  const rows = stepBoards(st).map((b, k) => `<div class="proc-board" data-board="${k}">
      <span class="muted small">Brett ${k + 1}${k === 0 ? ' (außen)' : ''}</span>
      <label>Dicke <input type="number" inputmode="decimal" min="1" step="1" data-board-k="t" value="${b.t}" /> mm</label>
      ${withH ? `<label>${hLabel} <input type="number" inputmode="decimal" min="1" step="1" data-board-k="w" value="${b.w ?? 100}" /> mm</label>` : ''}
      ${st.kind === 'seitenware' ? `<label title="Brett beim Abtrennen ${st.axis === 'obenunten' ? 'senkrecht' : 'waagrecht'} in so viele gleiche Teile schlitzen (die Schnittfuge geht ab)">geschlitzt in <input type="number" inputmode="numeric" min="1" max="6" step="1" data-board-k="n" value="${b.n ?? 1}" /> Teile</label>` : ''}
      ${st.kind === 'seitenware' && (b.n ?? 1) > 1 ? slitHtml(b, st.axis === 'obenunten' ? 'von links' : 'von unten') : ''}
      <button type="button" class="btn small ghost" data-board-del="${k}" aria-label="Brett entfernen" title="Brett entfernen">✕</button>
    </div>`).join('');
  return `<div class="proc-boards"><span class="muted small">Seitenbretter je Seite, von außen nach innen:</span>${rows}
    <button type="button" class="btn small" data-board-add>＋ Brett</button></div>`;
}

/** 0.151: Abtransport – welche Bretter und die Bewegungen nacheinander */
/** 0.193: gewählte Nummern als Text „1, 3“ */
const nrsText = (st: ProcessStep) => (st.nrs?.length ? st.nrs : st.nr ? [st.nr] : []).join(', ');
const PICKS: [string, string][] = [['alle', 'alle Seitenbretter'], ['links', 'Seitenbretter links'], ['rechts', 'Seitenbretter rechts'], ['oben', 'Seitenbretter oben'], ['unten', 'Seitenbretter unten'],
  ['haupt', 'Hauptware'], ['gesamt', 'alles (Hauptware + Seitenbretter)']];
function transportHtml(st: ProcessStep): string {
  const moves = st.moves ?? [];
  const rows = moves.map((m: Move, k) => {
    const mi = moveInfo(m.kind);
    return `<div class="proc-board proc-move" data-move="${k}">
      <span class="proc-grip" data-move-grip title="Ziehen, um die Reihenfolge zu ändern" aria-label="Verschieben">⠿</span>
      <span class="small"><b>${k + 1}. ${mi.icon} ${esc(mi.label)}</b></span>
      ${m.kind === 'fallen' && m.fall === 'je' ? '' : `<label><input type="number" inputmode="decimal" step="1" data-move-k="d" value="${m.d}" /> ${esc(m.kind === 'fallen' && m.fall === 'ebene' ? 'mm über Boden (Landehöhe)' : mi.unit)}</label>`}
      ${m.kind === 'fallen' ? `<label title="Wenn mehrere Teile übereinander liegen (z. B. geschlitzt): alle gleich weit, alle auf eine Höhe oder je Teil eigene Tiefe"><select data-move-k="fall">${[['', 'alle gleich weit'], ['ebene', 'alle auf eine Höhe über Boden'], ['je', 'je Teil eigene Tiefe']]
        .map(([v, t]) => `<option value="${v}" ${(m.fall ?? '') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
      ${m.kind === 'fallen' && m.fall === 'je' ? `<span class="proc-ds">${(m.ds ?? [m.d]).map((z, i) => `<label>Teil ${i + 1}${i === 0 ? ' (unten)' : ''} <input type="number" inputmode="decimal" step="1" data-move-ds="${i}" value="${z}" /> mm</label>`).join('')}
        <button type="button" class="btn small ghost" data-move-ds-add title="Noch ein Teil (weiter oben)">＋ Teil</button>${(m.ds ?? []).length > 1 ? '<button type="button" class="btn small ghost" data-move-ds-del title="Oberstes Teil entfernen">－</button>' : ''}</span>` : ''}
      ${m.kind === 'quer' || m.kind === 'laengs' ? `<label title="Schräg fördern: + = steigend (z. B. Querförderer hinauf), − = fallend (Rutsche, Band abwärts), 0 = waagrecht">Neigung <input type="number" inputmode="decimal" min="-80" max="80" step="1" data-move-k="a" value="${m.a ?? 0}" /> ° <span class="muted small">(+ hinauf, − hinunter)</span></label>` : ''}
      ${m.kind === 'quer' ? `<label><select data-move-k="dir">${[['aussen', 'nach außen (jede Seite für sich)'], ['links', 'alle nach links'], ['rechts', 'alle nach rechts']]
        .map(([v, t]) => `<option value="${v}" ${(m.dir ?? 'aussen') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
      ${mi.vUnit ? `<label>${m.kind === 'kippen' || m.kind === 'drehen' ? 'Dauer' : 'Tempo'} <input type="number" inputmode="decimal" min="0" step="${mi.vUnit === 's' ? 0.1 : 1}" data-move-k="v" value="${m.v ?? mi.v}" /> ${esc(mi.vUnit)}</label>` : ''}
      <button type="button" class="btn small ghost" data-move-del="${k}" aria-label="Bewegung entfernen" title="Bewegung entfernen">✕</button>
    </div>`;
  }).join('');
  return `<label>Abziehen <select data-proc-k="pick">${PICKS.map(([v, t]) => `<option value="${v}" ${(st.pick ?? 'alle') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    ${st.pick === 'gesamt' ? '' : st.pick === 'haupt'
      ? `<label title="Bei geteilter Hauptware: 1 = Teil links (unten). Mehrere mit Komma, z. B. 1, 3 = beide äußeren von drei Stielen. Leer = alle Teile">Teil Nr. <input type="text" inputmode="numeric" class="proc-nrs" data-proc-k="nrs" value="${esc(nrsText(st))}" placeholder="alle (z. B. 1, 3)" /> von links</label>`
      : `<label title="1 = äußerstes Brett. Mehrere mit Komma, z. B. 1, 2. Leer = alle Bretter der gewählten Seite">Brett Nr. <input type="text" inputmode="numeric" class="proc-nrs" data-proc-k="nrs" value="${esc(nrsText(st))}" placeholder="alle (z. B. 1, 2)" /> von außen</label>`}
    <div class="proc-boards"><span class="muted small">Weg nach dem Abwurf, nacheinander (Richtungen bezogen auf diese Maschine):</span>${rows || '<span class="muted small">Noch keine Bewegung – die Bretter verschwinden an der Abwurfstelle.</span>'}
      <div class="proc-move-add">${MOVE_KINDS.map((m) => `<button type="button" class="btn small" data-move-add="${m.id}">＋ ${m.icon} ${esc(m.label)}</button>`).join('')}</div></div>`;
}

/** 0.199: Grenze nur im Katalog (Admin) änderbar – in der Anlage nur anzeigen */
let maxFromCatalog = false;
function stepHtml(st: ProcessStep, i: number): string {
  const ax = AXIS_TEXT[st.kind];
  const vals: string[] = [numField(st, 'at', 'Lage', 'mm ab YE', -100000, 1)];
  if (ax) vals.push(`<label><select data-proc-k="axis">
      <option value="seiten" ${st.axis !== 'obenunten' ? 'selected' : ''}>${esc(ax[0])}</option>
      <option value="obenunten" ${st.axis === 'obenunten' ? 'selected' : ''}>${esc(ax[1])}</option></select></label>`);
  switch (st.kind) {
    case 'eindrehen': vals.push(numField(st, 'angle', 'Winkel', '°', -360, 1)); break;
    case 'vorschnitt': case 'nachschnitt': vals.push(numField(st, 'width', 'Abstand der Flächen', 'mm', 1, 1)); break;

    case 'nachschnittsaege': case 'horizontal': {
      // 0.156 (Basti): gleich aufteilen oder Maß je Stück
      const sized = !!st.sizes?.length;
      const dirTxt = st.axis === 'obenunten' ? 'von unten' : 'von links';
      vals.push(`<label>Aufteilung <select data-proc-k="splitMode">
        <option value="gleich" ${sized ? '' : 'selected'}>gleich große Teile</option>
        <option value="mass" ${sized ? 'selected' : ''}>Maß je Stück</option></select></label>`);
      if (!sized) vals.push(numField(st, 'count', 'Teile', '', 1));
      else vals.push(`<div class="proc-boards"><span class="muted small">Stücke ${dirTxt}, das letzte bekommt den Rest:</span>${st.sizes!.map((z, k) => `<div class="proc-board" data-size="${k}">
          <span class="muted small">Stück ${k + 1}</span>
          <label><input type="number" inputmode="decimal" min="1" step="1" data-size-k value="${z}" /> mm</label>
          <button type="button" class="btn small ghost" data-size-del="${k}" aria-label="Stück entfernen" title="Stück entfernen">✕</button></div>`).join('')}
          <button type="button" class="btn small" data-size-add>＋ Stück</button></div>`);
      // 0.156 (Basti): Schnitttiefe – komplett, in mm von jeder Seite oder nur die äußeren Bretter
      const mode = st.depthN ? 'n' : st.depth ? 'mm' : 'komplett';
      vals.push(`<label title="Wie weit die Schnitte von den Seiten her reichen">Tiefe <select data-proc-k="depthMode">
        <option value="komplett" ${mode === 'komplett' ? 'selected' : ''}>komplett durch</option>
        <option value="mm" ${mode === 'mm' ? 'selected' : ''}>Tiefe in mm (je Seite)</option>
        <option value="n" ${mode === 'n' ? 'selected' : ''}>äußere Bretter (Anzahl je Seite)</option></select></label>`);
      if (mode === 'mm') vals.push(numField(st, 'depth', 'Tiefe', 'mm je Seite', 1));
      if (mode === 'n') vals.push(numField(st, 'depthN', 'Bretter', 'je Seite von außen', 1));
      break;
    }
  }
  // 0.161 (Basti): Schnittfuge je Säge, Standard 4 mm
  if (SAW_KINDS.includes(st.kind)) vals.push(numField({ ...st, kerf: st.kerf ?? KERF }, 'kerf', st.kind === 'profilieren' ? 'Schnittfuge (Säge danach)' : 'Schnittfuge', 'mm', 0, 0.5));
  if (st.kind === 'profilieren' || st.kind === 'seitenware') vals.push(boardsHtml(st));
  // 0.197 (Basti): was die echte Maschine höchstens kann – das Schnittbild warnt, wenn es mehr braucht
  if (SAW_KINDS.includes(st.kind)) {
    vals.push(maxFromCatalog
      ? `<span class="proc-max muted small" title="Die Grenze gehört zur Maschine und wird im Admin beim Katalog-Eintrag (Reiter Bearbeitung) eingetragen">${st.max ? `Maschine kann höchstens <b>${st.max}</b> ${esc(maxUnit(st.kind))} (laut Katalog)` : 'Keine Grenze im Katalog hinterlegt'}</span>`
      : `<label class="proc-max" title="Was die Maschine höchstens kann. Leer = keine Grenze. Gilt in allen Anlagen mit dieser Maschine; das Schnittbild warnt, wenn es mehr braucht.">Maschine kann höchstens <input type="number" inputmode="numeric" min="1" max="20" step="1" data-proc-k="max" value="${st.max ?? ''}" placeholder="–" /> ${esc(maxUnit(st.kind))}</label>`);
    vals.push(`<span class="proc-over" data-proc-over>${esc(overMax(st) ? `⚠ ${overMax(st)}` : '')}</span>`);
  }
  if (st.kind === 'abtransport') vals.push(transportHtml(st));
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
  o: { preview?: boolean; addLabel?: string; maxFromCatalog?: boolean } = {}): ProcessEditor {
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
  // 0.328: tiefe Kopie – Bewegungen/Bretter nicht im gespeicherten Stand der Anlage ändern
  const copy = (list: ProcessStep[]): ProcessStep[] => list.map((s) => structuredClone(s));
  let cur = copy(steps);

  const drawPreview = () => {
    // 0.197: Hinweis „mehr als die Maschine kann“ live nachführen
    list.querySelectorAll<HTMLElement>('[data-proc-i]').forEach((row) => {
      const el = row.querySelector<HTMLElement>('[data-proc-over]'), st = cur[Number(row.dataset.procI)];
      if (el && st) { const o = overMax(st); el.textContent = o ? `⚠ ${o}` : ''; }
    });
    if (!preview) return;
    const ordered = sortedSteps(cur);
    preview.innerHTML = sections(ordered, 400).map((s, i) => `<figure>${sectionSvg(s, 200)}<figcaption>${i === 0 ? 'Roh'
      : `${cur.indexOf(ordered[i - 1]) + 1}. ${esc(stepLabel(ordered[i - 1].kind))}`}</figcaption></figure>`).join('');
  };
  const draw = () => {
    maxFromCatalog = !!o.maxFromCatalog;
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
    const bAdd = t.closest<HTMLElement>('[data-board-add]'), bDel = t.closest<HTMLElement>('[data-board-del]');
    if (bAdd || bDel) {
      const st = cur[Number(t.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      if (!st) return;
      const list = stepBoards(st).map((b) => ({ ...b }));
      if (bAdd) { const last = list[list.length - 1] ?? { t: 25, w: 100 }; list.push({ ...last, ...(last.w !== undefined ? { w: last.w + 40 } : {}) }); }
      else if (list.length > 1) list.splice(Number(bDel!.dataset.boardDel), 1);
      st.boards = list; delete st.count; delete st.thick; delete st.width;
      draw(); onChange(cur, true);
      return;
    }
    const zAdd = t.closest<HTMLElement>('[data-size-add]'), zDel = t.closest<HTMLElement>('[data-size-del]');
    if (zAdd || zDel) {
      const st = cur[Number(t.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      if (!st) return;
      const z = [...(st.sizes ?? [])];
      if (zAdd) z.push(z[z.length - 1] ?? 100);
      else if (z.length > 1) z.splice(Number(zDel!.dataset.sizeDel), 1);
      st.sizes = z;
      draw(); onChange(cur, true);
      return;
    }
    const dsAdd = t.closest<HTMLElement>('[data-move-ds-add]'), dsDel = t.closest<HTMLElement>('[data-move-ds-del]');
    if (dsAdd || dsDel) {
      const st = cur[Number(t.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const m = st?.moves?.[Number(t.closest<HTMLElement>('[data-move]')?.dataset.move)];
      if (!m?.ds) return;
      if (dsAdd) m.ds = [...m.ds, m.ds[m.ds.length - 1] ?? m.d]; else if (m.ds.length > 1) m.ds = m.ds.slice(0, -1);
      draw(); onChange(cur, true);
      return;
    }
    const mAdd = t.closest<HTMLElement>('[data-move-add]'), mDel = t.closest<HTMLElement>('[data-move-del]');
    if (mAdd || mDel) {
      const st = cur[Number(t.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      if (!st) return;
      const moves = (st.moves ?? []).map((m) => ({ ...m }));
      if (mAdd) { const k = mAdd.dataset.moveAdd as MoveKind; moves.push({ kind: k, d: moveInfo(k).d }); }
      else moves.splice(Number(mDel!.dataset.moveDel), 1);
      st.moves = moves;
      draw(); onChange(cur, true);
      return;
    }
    const del = t.closest<HTMLElement>('[data-proc-del]');
    if (del) { cur.splice(Number(del.dataset.procDel), 1); draw(); onChange(cur, true); }
  };
  // Werte ändern: Liste nicht neu zeichnen (sonst springt der Cursor), nur Vorschau
  const onInput = (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement;
    const bk = el.dataset.boardK as 't' | 'w' | 'n' | 'nsMode' | undefined;
    if (bk === 'nsMode' || el.dataset.boardNs !== undefined) {
      const st = cur[Number(el.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const bi = Number(el.closest<HTMLElement>('[data-board]')?.dataset.board);
      if (!st) return;
      const list = stepBoards(st).map((b) => ({ ...b, ...(b.ns ? { ns: [...b.ns] } : {}) }));
      const bd = list[bi];
      if (!bd) return;
      if (bk === 'nsMode') {
        if (el.value === 'je') bd.ns = Array.from({ length: (bd.n ?? 2) - 1 }, () => Math.max(1, Math.round((bd.w ?? 100) / (bd.n ?? 2))));
        else delete bd.ns;
        st.boards = list; delete st.count; delete st.thick; delete st.width;
        draw(); onChange(cur, true);
        return;
      }
      const v = Number(el.value.trim().replace(',', '.'));
      if (!Number.isFinite(v) || v <= 0 || !bd.ns) return;
      bd.ns[Number(el.dataset.boardNs)] = v;
      st.boards = list; delete st.count; delete st.thick; delete st.width;
      drawPreview(); onChange(cur, false);
      return;
    }
    if (bk) {
      const st = cur[Number(el.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const bi = Number(el.closest<HTMLElement>('[data-board]')?.dataset.board);
      const v = Number(el.value.trim().replace(',', '.'));
      if (!st || !Number.isFinite(v) || v <= 0) return;
      const list = stepBoards(st).map((b) => ({ ...b }));
      if (!list[bi]) return;
      if (bk === 'n') {
        const n = Math.min(6, Math.round(v));
        if (n > 1) list[bi].n = n; else delete list[bi].n;
        // 0.177: eigene Breiten an die Teilezahl anpassen
        const ns = list[bi].ns;
        if (ns) { if (n > 1) { const f = ns[ns.length - 1] ?? 50; list[bi].ns = Array.from({ length: n - 1 }, (_, z) => ns[z] ?? f); } else delete list[bi].ns; }
      } else list[bi][bk] = v;
      st.boards = list; delete st.count; delete st.thick; delete st.width;
      drawPreview(); onChange(cur, false);
      return;
    }
    if (el.dataset.sizeK !== undefined) {
      const st = cur[Number(el.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const zi = Number(el.closest<HTMLElement>('[data-size]')?.dataset.size);
      const v = Number(el.value.trim().replace(',', '.'));
      if (!st?.sizes || !Number.isFinite(v) || v <= 0) return;
      st.sizes[zi] = v;
      drawPreview(); onChange(cur, false);
      return;
    }
    const mk = el.dataset.moveK as 'd' | 'v' | 'a' | 'dir' | 'fall' | undefined;
    // 0.185: Fallen – Art und Tiefe je Teil
    if (mk === 'fall' || el.dataset.moveDs !== undefined) {
      const st = cur[Number(el.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const m = st?.moves?.[Number(el.closest<HTMLElement>('[data-move]')?.dataset.move)];
      if (!m) return;
      if (mk === 'fall') {
        if (el.value === 'je') { m.fall = 'je'; m.ds = m.ds?.length ? m.ds : [m.d, m.d]; }
        else if (el.value === 'ebene') { m.fall = 'ebene'; delete m.ds; }
        else { delete m.fall; delete m.ds; }
        draw(); onChange(cur, true);
        return;
      }
      const v = Number(el.value.trim().replace(',', '.'));
      if (!Number.isFinite(v) || !m.ds) return;
      m.ds[Number(el.dataset.moveDs)] = v;
      drawPreview(); onChange(cur, false);
      return;
    }
    if (mk === 'dir') {
      const st = cur[Number(el.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const m = st?.moves?.[Number(el.closest<HTMLElement>('[data-move]')?.dataset.move)];
      if (!m) return;
      if (el.value === 'links' || el.value === 'rechts') m.dir = el.value; else delete m.dir;
      drawPreview(); onChange(cur, false);
      return;
    }
    if (mk) {
      const st = cur[Number(el.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
      const mi = Number(el.closest<HTMLElement>('[data-move]')?.dataset.move);
      const v = Number(el.value.trim().replace(',', '.'));
      const m = st?.moves?.[mi];
      if (!m || el.value.trim() === '' || !Number.isFinite(v)) return;
      m[mk] = v;
      const clean = cleanProcess({ steps: [st] })?.steps[0];
      if (clean?.moves) st.moves = clean.moves;
      drawPreview(); onChange(cur, false);
      return;
    }
    const k = el.dataset.procK as keyof ProcessStep | undefined;
    const row = el.closest<HTMLElement>('[data-proc-i]');
    if (!k || !row) return;
    const st = cur[Number(row.dataset.procI)];
    if (!st) return;
    const raw = el.value.trim().replace(',', '.');
    // 0.193: mehrere Nummern „1, 3“ (Komma, Semikolon oder Leerzeichen)
    if ((k as string) === 'nrs') {
      const ns = el.value.split(/[,;\s]+/).map((x) => Math.round(Number(x))).filter((x) => Number.isFinite(x) && x >= 1 && x <= 20);
      delete st.nr;
      if (ns.length) st.nrs = [...new Set(ns)].sort((a, b) => a - b); else delete st.nrs;
      drawPreview(); onChange(cur, false);
      return;
    }
    if (k === 'note') st.note = raw || undefined;
    else if (k === 'axis') st.axis = raw === 'obenunten' ? 'obenunten' : 'seiten';
    else if (k === 'pick') {
      // 0.192: Brett Nr. / Teil Nr. wechselt mit der Auswahl → neu zeichnen
      st.pick = raw as ProcessStep['pick'];
      if (raw === 'gesamt') { delete st.nr; delete st.nrs; }
      draw(); onChange(cur, true);
      return;
    }
    else if ((k as string) === 'splitMode') {
      if (raw === 'mass') st.sizes = st.sizes?.length ? st.sizes : [100]; else delete st.sizes;
      draw(); onChange(cur, true);
      return;
    }
    else if ((k as string) === 'depthMode') {
      if (raw === 'mm') { st.depth = st.depth ?? 100; delete st.depthN; }
      else if (raw === 'n') { st.depthN = st.depthN ?? 1; delete st.depth; }
      else { delete st.depth; delete st.depthN; }
      draw(); onChange(cur, true);
      return;
    }
    else if (raw === '') delete st[k];
    else if (Number.isFinite(Number(raw))) (st as unknown as Record<string, number>)[k] = Number(raw);
    const clean = cleanProcess({ steps: cur })?.steps ?? [];
    // Objekte behalten (Index der Zeilen), nur Werte übernehmen
    clean.forEach((c, i) => Object.assign(cur[i], c));
    drawPreview();
    onChange(cur, false);
  };
  // 0.177: nach Ändern der Teilezahl neu zeichnen (Breite-Auswahl/Felder je Teil erscheinen)
  const onChangeEv = (e: Event) => { if ((e.target as HTMLElement).dataset?.boardK === 'n') draw(); };
  // 0.184 (Basti): Bewegungen des Abtransports per Ziehen am ⠿ umsortieren (Maus und Touch)
  let mdrag: { st: ProcessStep; from: number; to: number; list: HTMLElement; pointer: number } | null = null;
  const rowsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(':scope > [data-move]')];
  let gripDoc: Document = document;
  const onGripDown = (e: PointerEvent) => {
    const grip = (e.target as HTMLElement).closest<HTMLElement>('[data-move-grip]');
    if (!grip) return;
    const row = grip.closest<HTMLElement>('[data-move]')!, list = row.parentElement!;
    const st = cur[Number(row.closest<HTMLElement>('[data-proc-i]')?.dataset.procI)];
    if (!st?.moves) return;
    e.preventDefault();
    const from = Number(row.dataset.move);
    mdrag = { st, from, to: from, list, pointer: e.pointerId };
    row.classList.add('dragging');
    // 0.299: Karte kann auf eigenem Fenster liegen → dort abhören
    gripDoc = row.ownerDocument;
    gripDoc.addEventListener('pointermove', onGripMove);
    gripDoc.addEventListener('pointerup', onGripUp);
    gripDoc.addEventListener('pointercancel', onGripUp);
  };
  const onGripMove = (e: PointerEvent) => {
    if (!mdrag || e.pointerId !== mdrag.pointer) return;
    e.preventDefault();
    const rows = rowsOf(mdrag.list);
    let to = rows.length - 1;
    for (let i = 0; i < rows.length; i++) { const b = rows[i].getBoundingClientRect(); if (e.clientY < b.top + b.height / 2) { to = i; break; } }
    mdrag.to = to;
    rows.forEach((x, i) => { x.classList.toggle('drop-before', i === to && to < mdrag!.from); x.classList.toggle('drop-after', i === to && to > mdrag!.from); });
  };
  const onGripUp = (e: PointerEvent) => {
    if (!mdrag || e.pointerId !== mdrag.pointer) return;
    gripDoc.removeEventListener('pointermove', onGripMove);
    gripDoc.removeEventListener('pointerup', onGripUp);
    gripDoc.removeEventListener('pointercancel', onGripUp);
    const { st, from, to } = mdrag;
    mdrag = null;
    if (e.type === 'pointerup' && to !== from && st.moves) {
      const moves = st.moves.map((m) => ({ ...m }));
      const [m] = moves.splice(from, 1);
      moves.splice(to, 0, m);
      st.moves = moves;
      draw(); onChange(cur, true);
    } else draw();
  };
  root.addEventListener('pointerdown', onGripDown);
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChangeEv);
  return {
    set(steps) { cur = copy(steps); draw(); },
    dispose() { root.removeEventListener('pointerdown', onGripDown); root.removeEventListener('click', onClick); root.removeEventListener('input', onInput); root.removeEventListener('change', onChangeEv); },
  };
}
