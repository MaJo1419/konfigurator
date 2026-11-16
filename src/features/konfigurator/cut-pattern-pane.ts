/**
 * 0.173 (Basti): Reiter „✂ Schnittbild“ in der Animation – Schnittbild im Querschnitt zeichnen (Hauptware, Seitenbretter,
 * Schnittfuge), Ausbeute live, und mit einem Knopf auf die Bearbeitung der Maschinen der Linie übertragen.
 * Die Rechnung steckt in domain/simulation/cut-pattern.ts, hier nur Eingabe und Anzeige.
 */
import { CAPA_DEFAULTS, capacity, lineSteps } from '@/domain/simulation/capacity';
import { assignPattern, cleanPattern, minDiameter, patternSteps, patternWarnings, pieceSize, type CutPattern, type PatBoard } from '@/domain/simulation/cut-pattern';
import type { SimSettings } from '@/domain/simulation/flow';
import { area, sections, stepLabel, type ProcessDef, type ProcessStep } from '@/domain/simulation/process';
import { esc } from '@/ui/dom';

export interface CutPaneOpts {
  el: HTMLElement;
  /** aktuelle Werte: Einstellungen, Maschinen der Linie (Durchlauf) und ihre Bearbeitung */
  get(): { s: SimSettings; stations: { uid: string; s0: number }[]; proc: Map<string, ProcessDef | undefined> };
  labelOf(uid: string): string;
  readOnly(): boolean;
  /** Schnittbild der Anlage merken (speichern macht der Aufrufer, verzögert) */
  savePattern(p: CutPattern): void;
  /** neue Bearbeitung je Position übernehmen (nur diese Anlage, rückgängig machbar) */
  apply(procs: Map<string, ProcessDef>): void;
}
export interface CutPane { refresh(): void; dispose(): void }

const fmt = (v: number, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

export function mountCutPane(o: CutPaneOpts): CutPane {
  let p: CutPattern = cleanPattern(o.get().s.pattern);
  let result = '';
  const ro = o.readOnly();

  const numIn = (attrs: string, label: string, unit: string, val: number, tip = '') =>
    `<label class="anim-num"${tip ? ` title="${esc(tip)}"` : ''}><span>${esc(label)}</span><span class="anim-in"><input type="number" inputmode="numeric" ${attrs} value="${val}" ${ro ? 'disabled' : ''} /><em>${esc(unit)}</em></span></label>`;
  const boards = (k: 'lr' | 'tb', list: PatBoard[]) => `
    <div class="cut-boards">${list.length ? list.map((b, i) => `
      <div class="cut-board"><span class="cut-nr" title="${i === 0 ? 'außen' : ''}">${i + 1}${i === 0 && list.length > 1 ? ' außen' : ''}</span>
        ${numIn(`min="5" max="300" step="1" data-b="${k}" data-i="${i}" data-f="t"`, 'Dicke', 'mm', b.t)}
        ${numIn(`min="10" max="2000" step="1" data-b="${k}" data-i="${i}" data-f="w"`, k === 'lr' ? 'Höhe' : 'Breite', 'mm', b.w)}
        <button type="button" class="anim-ic" data-del="${k}" data-i="${i}" title="Brett entfernen" aria-label="Brett entfernen" ${ro ? 'disabled' : ''}>✕</button></div>`).join('')
      : '<p class="muted small">Keine Seitenbretter.</p>'}
      <button type="button" class="btn small" data-add="${k}" ${ro || list.length >= 6 ? 'disabled' : ''}>＋ Brett</button></div>`;

  function draw() {
    o.el.innerHTML = `
      <div class="cut-view" data-view></div>
      <div class="capa-kpis" data-kpis></div>
      <div data-warn></div>
      <section class="anim-grp"><h4>Hauptware</h4><div class="anim-fields">
        ${numIn('min="10" max="2000" step="1" data-pk="w"', 'Breite', 'mm', p.w)}
        ${numIn('min="10" max="2000" step="1" data-pk="h"', 'Höhe', 'mm', p.h)}
        ${numIn('min="1" max="20" step="1" data-pk="nu"', 'Teile in der Breite', 'Stück', p.nu, 'Nachschnittsäge: Hauptware senkrecht auftrennen')}
        ${numIn('min="1" max="20" step="1" data-pk="nv"', 'Teile in der Höhe', 'Stück', p.nv, 'Horizontalkreissäge: Hauptware waagrecht auftrennen')}
        ${numIn('min="0" max="50" step="0.5" data-pk="kerf"', 'Schnittfuge', 'mm', p.kerf, 'Gilt für alle Sägen der Linie')}
        <div class="anim-num"><span>Je Teil</span><b class="cut-piece" data-piece></b></div>
      </div></section>
      <section class="anim-grp"><h4>Seitenbretter links/rechts</h4><p class="muted small">Von außen nach innen, je Seite gleich.</p>${boards('lr', p.lr)}</section>
      <section class="anim-grp"><h4>Seitenbretter oben/unten</h4>${boards('tb', p.tb)}</section>
      <button type="button" class="btn accent cut-apply" data-apply ${ro ? 'disabled' : ''}>⇣ Auf die Linie übertragen</button>
      ${ro ? '<p class="muted small"><b>Lesemodus:</b> jemand anderes bearbeitet die Anlage gerade.</p>' : ''}
      <div class="cut-result" data-result>${result}</div>`;
    drawLive();
  }

  /** Vorschau, Kennzahlen, Hinweise – ohne die Eingabefelder neu zu bauen */
  function drawLive() {
    const { s, stations, proc } = o.get();
    const dMid = (s.diaButt + s.diaTop) / 2;
    const last = sections(patternSteps(p), dMid).at(-1)!;
    const view = o.el.querySelector<HTMLElement>('[data-view]');
    if (view) view.innerHTML = svg(last.pieces, dMid, s.diaTop, p);
    const r = capacity(patternSteps(p), s, CAPA_DEFAULTS);
    const line = stations.length ? capacity(lineSteps(stations, proc), s, CAPA_DEFAULTS) : null;
    const lineTxt = !line || line.round ? '–' : `${fmt(line.yieldPct, 1)} %`;
    const same = line && !line.round && Math.abs(line.yieldPct - r.yieldPct) < 0.05;
    const kp = o.el.querySelector<HTMLElement>('[data-kpis]');
    if (kp) kp.innerHTML = `
      <div class="anim-stat hl"><small>Ausbeute Schnittbild</small><b>${fmt(r.yieldPct, 1)} %</b></div>
      <div class="anim-stat${same ? ' ok' : ''}" title="So schneidet die Linie mit ihren jetzigen Einstellungen"><small>Linie jetzt</small><b>${lineTxt}${same ? ' ✓' : ''}</b></div>
      <div class="anim-stat"><small>Hauptware</small><b>${r.mainN} Stück</b></div>
      <div class="anim-stat"><small>Seitenware</small><b>${r.sideN} Stück</b></div>`;
    const warn: string[] = patternWarnings(p);
    const need = minDiameter(p);
    if (need > dMid + 0.5) warn.push(`Das Schnittbild braucht Ø ${fmt(need)} mm ohne Baumkante – der Stamm hat in der Mitte nur Ø ${fmt(dMid)} mm. Die Teile außen bekommen Baumkante oder fallen weg.`);
    else if (need > s.diaTop + 0.5) warn.push(`Am Zopf (Ø ${fmt(s.diaTop)} mm) gibt es Baumkante – ohne braucht es Ø ${fmt(need)} mm.`);
    const w = o.el.querySelector<HTMLElement>('[data-warn]');
    if (w) w.innerHTML = warn.map((x) => `<p class="cut-warn">⚠ ${esc(x)}</p>`).join('');
    const pc = o.el.querySelector<HTMLElement>('[data-piece]');
    if (pc) pc.textContent = `${fmt(pieceSize(p.w, p.nu, p.kerf), 1)} × ${fmt(pieceSize(p.h, p.nv, p.kerf), 1)} mm`;
  }

  function changed(full: boolean) {
    p = cleanPattern(p);
    o.savePattern(p);
    if (full) draw(); else drawLive();
  }

  o.el.oninput = (e) => {
    const el = e.target as HTMLInputElement;
    const raw = el.value.trim().replace(',', '.');
    if (raw === '' || !Number.isFinite(Number(raw))) return;
    const v = Number(raw);
    if (el.dataset.pk) (p as unknown as Record<string, number>)[el.dataset.pk] = v;
    else if (el.dataset.b) p[el.dataset.b as 'lr' | 'tb'][Number(el.dataset.i)][el.dataset.f as 't' | 'w'] = v;
    else return;
    changed(false);
  };
  // beim Verlassen des Felds die bereinigten Werte zeigen
  o.el.onchange = (e) => { if ((e.target as HTMLElement).matches('input')) draw(); };
  o.el.onclick = (e) => {
    const t = e.target as HTMLElement;
    const add = t.closest<HTMLElement>('[data-add]'), del = t.closest<HTMLElement>('[data-del]');
    if (add) {
      const k = add.dataset.add as 'lr' | 'tb';
      // neues Brett innen dazu (die Liste ist von außen nach innen)
      p[k] = [...p[k], { t: 25, w: k === 'lr' ? Math.min(p.h, 150) : p.w }];
      changed(true);
    } else if (del) {
      const k = del.dataset.del as 'lr' | 'tb';
      p[k] = p[k].filter((_, i) => i !== Number(del.dataset.i));
      changed(true);
    } else if (t.closest('[data-apply]')) apply();
  };

  function apply() {
    if (o.readOnly()) return;
    const { stations, proc } = o.get();
    if (!stations.length) { result = '<p class="cut-warn">⚠ Noch keine Maschinen in der Linie.</p>'; draw(); return; }
    const r = assignPattern(p, stations, proc);
    o.apply(r.procs);
    const li = (uid: string, txt: string) => `<li><b>${esc(o.labelOf(uid))}</b> · ${esc(txt)}</li>`;
    result = `
      ${r.done.length ? `<h5>✓ Eingestellt</h5><ul>${r.done.map((d) => li(d.uid, `${stepLabel(d.kind)} – ${detail(d.step)}`)).join('')}</ul>` : ''}
      ${r.turn ? '<p class="muted small">Zwischen den beiden Seiten wird um 90° eingedreht.</p>' : ''}
      ${r.missing.length ? `<h5 class="warn">⚠ Fehlt in der Linie</h5><ul>${r.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
        <p class="muted small">Im Reiter 📋 Maschinen bei der passenden Maschine die Funktion hinzufügen und nochmal übertragen.</p>` : ''}
      ${r.removed.length ? `<h5>Entfernt – braucht das Schnittbild nicht</h5><ul>${r.removed.map((d) => li(d.uid, stepLabel(d.kind))).join('')}</ul>` : ''}
      ${!r.missing.length ? '<p class="cut-ok">Die Linie schneidet jetzt dieses Schnittbild.</p>' : ''}
      <p class="muted small">Gilt nur für diese Anlage. Rückgängig mit ↶ bzw. Strg+Z.</p>`;
    draw();
  }

  draw();
  return {
    refresh: () => drawLive(),
    dispose: () => { o.el.oninput = null; o.el.onchange = null; o.el.onclick = null; o.el.innerHTML = ''; },
  };
}

/** Kurzbeschreibung der eingestellten Werte */
function detail(st: ProcessStep): string {
  const side = st.axis === 'obenunten' ? 'oben/unten' : 'links/rechts';
  const n = st.boards?.length ?? 0;
  switch (st.kind) {
    case 'eindrehen': return `${fmt(st.angle ?? 0)}°`;
    case 'vorschnitt': case 'nachschnitt': return `${side}, Abstand ${fmt(st.width ?? 0)} mm`;
    case 'profilieren': case 'seitenware': return `${n} ${n === 1 ? 'Brett' : 'Bretter'} ${side} (${(st.boards ?? []).map((b) => fmt(b.t)).join(' + ')} mm)`;
    case 'nachschnittsaege': case 'horizontal': return `${st.count} Teile, ${st.axis === 'obenunten' ? 'waagrecht' : 'senkrecht'}`;
    default: return '';
  }
}

/** Querschnitt als SVG: Stamm (Mitte) mit Rinde, Zopf gestrichelt, Hauptware und Seitenbretter mit Maßen */
function svg(pieces: { pts: [number, number][]; kind: string }[], dMid: number, dTop: number, p: CutPattern): string {
  const R = Math.max(dMid, minDiameter(p)) / 2 * 1.06;
  const poly = (pts: [number, number][]) => pts.map(([u, v]) => `${u.toFixed(1)},${(-v).toFixed(1)}`).join(' ');
  const fs = R / 13;
  const labels = pieces.filter((x) => x.kind !== 'side' && area(x.pts) > 1).map((x) => {
    const us = x.pts.map((q) => q[0]), vs = x.pts.map((q) => q[1]);
    const w = Math.max(...us) - Math.min(...us), h = Math.max(...vs) - Math.min(...vs);
    if (w < fs * 2.2) return '';
    const cu = (Math.max(...us) + Math.min(...us)) / 2, cv = (Math.max(...vs) + Math.min(...vs)) / 2;
    return `<text x="${cu.toFixed(1)}" y="${(-cv).toFixed(1)}" font-size="${fs.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${fmt(w)}×${fmt(h)}</text>`;
  }).join('');
  return `<svg viewBox="${-R} ${-R} ${2 * R} ${2 * R}" role="img" aria-label="Schnittbild im Querschnitt">
    <circle r="${dMid / 2}" class="cut-log" />
    <circle r="${dTop / 2}" class="cut-top" vector-effect="non-scaling-stroke" />
    ${pieces.filter((x) => area(x.pts) > 1).map((x) => `<polygon points="${poly(x.pts)}" class="${x.kind === 'side' ? 'cut-side' : 'cut-main'}" vector-effect="non-scaling-stroke" />`).join('')}
    ${labels}
  </svg>
  <div class="cut-legend"><span><i class="cut-sw main"></i>Hauptware</span><span><i class="cut-sw side"></i>Seitenware</span><span><i class="cut-sw log"></i>Ø Mitte ${fmt(dMid)}</span><span><i class="cut-sw top"></i>Ø Zopf ${fmt(dTop)}</span></div>`;
}
