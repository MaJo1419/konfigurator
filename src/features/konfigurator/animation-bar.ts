/**
 * Animation (0.144): Abspielleiste im Konfigurator.
 * Stämme laufen im Takt (Stammlänge + Lücke bei Vorschub) über den Weg, den die Kette vorgibt.
 * An Hauptmaschinen mit Bearbeitung (Admin → Assets → Maschine → Reiter „Bearbeitung“) ändert sich der Querschnitt.
 */
import type { PlantScene } from '@/render3d/plant-scene';
import type { LogAnimation } from '@/render3d/log-animation';
import { buildPath, cleanSim, logPeriod, logsAt, mainLine, type FlowPath, type SimSettings } from '@/domain/simulation/flow';
import { cleanProcess, itemProcess, type ProcessDef, type ProcessStep } from '@/domain/simulation/process';
import { capacity, cleanCapa, lineSteps, periods, type CapaTimes } from '@/domain/simulation/capacity';
import type { LineInfo } from '@/domain/catalog';
import { esc } from '@/ui/dom';
import { mountProcessEditor, type ProcessEditor } from '@/ui/process-editor';

export interface AnimationOpts {
  host: HTMLElement;
  scene: PlantScene;
  /** gespeicherte Einstellungen der Anlage + Verkaufs-Infos (für Standardwerte) */
  stored(): { sim?: Partial<SimSettings>; line?: LineInfo };
  /** 0.145: Bearbeitung nur in dieser Anlage (undefined = wie im Katalog) */
  ownProcess(uid: string): ProcessDef | undefined;
  /** Vorschlag aus dem Katalog (Admin → Reiter „Bearbeitung“) */
  catalogProcess(uid: string): ProcessDef | undefined;
  /** 0.145: Bearbeitung der Position speichern (undefined = zurück auf Katalog); `structural` = Funktion dazu/weg */
  setOwnProcess(uid: string, p: ProcessDef | undefined, structural: boolean): void;
  /** 0.146: Werte dieser Anlage als neuen Vorschlag in den Katalog (Admin); true = übernommen */
  toCatalog(uid: string, p: ProcessDef): Promise<boolean>;
  /** Kurzzeichen und Name, z. B. „PS1 · VM45“ */
  labelOf(uid: string): string;
  /** Lesemodus: Liste nur ansehen */
  readOnly(): boolean;
  categoryOf(uid: string): string | undefined;
  save(sim: Partial<SimSettings>): void;
  onClose(): void;
}

export interface AnimationBar { close(): void }

const TEMPOS = [0.5, 1, 2, 5, 10, 20];
/** Zahlenwerte der Einstellungen (Eingabefelder) */
type NumKey = 'feed' | 'length' | 'diaButt' | 'diaTop' | 'gap' | 'height';
const fmt = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });

export async function openAnimation(o: AnimationOpts): Promise<AnimationBar> {
  const { createLogAnimation } = await import('@/render3d/log-animation');
  const anim: LogAnimation = createLogAnimation();
  o.scene.setLayer(anim.group);

  let s: SimSettings = cleanSim(o.stored().sim, o.stored().line);
  // 0.166 (Basti): beim Öffnen steht die Animation, erst ▶ startet sie
  let playing = false, t = 0, tempo = 1, follow = false, followN = -1;
  let path: FlowPath | null = null, key = '', autoHeight = 800, sinceCheck = 1;
  /** 0.145: Maschinen der Linie in Reihenfolge des Durchlaufs */
  let lineUids: string[] = [];

  const bar = document.createElement('section');
  bar.className = 'anim-bar';
  bar.setAttribute('aria-label', 'Animation');
  // 0.169 (Basti): aufgeräumt – oben Abspielen/Tempo/Kennzahlen/Knöpfe, ⚙ als Feld mit Gruppen Stamm · Förderung · Anzeige
  const num = (k: NumKey, label: string, unit: string, attrs: string, tip = '') =>
    `<label class="anim-num"${tip ? ` title="${esc(tip)}"` : ''}><span>${esc(label)}</span><span class="anim-in"><input type="number" ${attrs} data-k="${k}" /><em>${esc(unit)}</em></span></label>`;
  const sw = (attr: string, label: string, tip: string) =>
    `<label class="anim-sw" title="${esc(tip)}"><input type="checkbox" role="switch" ${attr} /><i aria-hidden="true"></i><span>${esc(label)}</span></label>`;
  bar.innerHTML = `
    <div class="anim-row anim-main">
      <div class="anim-transport">
        <button type="button" class="anim-ic" data-a="restart" title="Von vorn" aria-label="Von vorn">⏮</button>
        <button type="button" class="anim-play" data-a="play" title="Abspielen / Anhalten (Leertaste)" aria-label="Abspielen oder anhalten">▶</button>
      </div>
      <div class="anim-seg" role="group" aria-label="Tempo" title="Zeitraffer">${TEMPOS.map((x) => `<button type="button" data-tempo-v="${x}" aria-pressed="${x === 1}">×${String(x).replace('.', ',')}</button>`).join('')}</div>
      <div class="anim-stats" data-info aria-live="polite"></div>
      <div class="anim-tools">
        <button type="button" class="anim-ic" data-a="follow" aria-pressed="false" title="Kamera fährt mit dem Stamm mit" aria-label="Kamera folgt">🎥</button>
        <button type="button" class="anim-ic wide" data-a="capa" title="Kapazitätsberechnung: Leistung und Ausbeute je Schicht, Tag, Woche, Monat, Jahr" aria-expanded="false">📊<span class="hide-sm"> Kapazität</span></button>
        <button type="button" class="anim-ic wide" data-a="list" title="Alle Maschinen der Linie mit ihren Funktionen – hier festlegen, was jede Maschine macht" aria-expanded="false">📋<span class="hide-sm"> Maschinen</span></button>
        <button type="button" class="anim-ic" data-a="more" title="Einstellungen: Stamm, Förderung, Anzeige" aria-label="Einstellungen" aria-expanded="false">⚙</button>
        <button type="button" class="anim-ic" data-a="close" title="Animation beenden" aria-label="Animation beenden">✕</button>
      </div>
    </div>
    <div class="anim-panel" data-vals hidden>
      <section class="anim-grp"><h4>Stamm</h4><div class="anim-fields">
        ${num('length', 'Länge', 'm', 'inputmode="decimal" min="0.5" step="0.1" data-scale="1000"')}
        ${num('diaButt', 'Ø Stockende', 'mm', 'inputmode="numeric" min="50" step="1"')}
        ${num('diaTop', 'Ø Zopf', 'mm', 'inputmode="numeric" min="50" step="1"')}
        ${num('gap', 'Lücke', 'm', 'inputmode="decimal" min="0" step="0.1" data-scale="1000"', 'Abstand vom Ende eines Stamms zum Anfang des nächsten')}
      </div></section>
      <section class="anim-grp"><h4>Förderung</h4><div class="anim-fields">
        ${num('feed', 'Vorschub', 'm/min', 'inputmode="decimal" min="1" step="1"')}
        ${num('height', 'Förderhöhe', 'mm', 'inputmode="numeric" min="0" step="1"', 'Höhe, auf der der Stamm liegt (über dem Einfügepunkt). Leer = automatisch: Oberkante der Fördertechnik')}
      </div></section>
      <section class="anim-grp"><h4>Anzeige</h4><div class="anim-switches">
        ${sw('data-planes', 'Flächen zeigen', 'Farbige Flächen an den Werkzeugen, Abtransport-Stellen und Messungen. Entlang der Förderrichtung ziehen = Lage ändern')}
        <span class="anim-legend" aria-label="Legende der Flächen" title="Was die farbigen Flächen bedeuten">
          <span><i class="sw tool"></i>Werkzeug</span><span><i class="sw drop"></i>Abtransport</span><span><i class="sw mess"></i>Messung</span></span>
        ${sw('data-transport', 'Abtransport der Seitenbretter', 'An: Seitenbretter laufen mit, bis eine Funktion „Abtransport“ sie abwirft. Aus: Seitenware wird nach der Maschine, die sie erzeugt, ausgeblendet')}
        ${sw('data-spread', 'Seitenbretter auseinanderziehen', 'Mehrere Seitenbretter einer Seite laufen auseinander, damit man sie einzeln erkennt (in Wirklichkeit bleiben sie zusammen)')}
      </div></section>
    </div>`;
  o.host.append(bar);
  const $ = <T extends HTMLElement>(q: string) => bar.querySelector<T>(q)!;
  const info = $('[data-info]');
  let lastInfo = '';

  const fill = () => {
    bar.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const k = inp.dataset.k as NumKey, sc = Number(inp.dataset.scale ?? 1);
      const v = s[k];
      inp.value = v === undefined ? '' : String(Math.round((v / sc) * 1000) / 1000);
      if (k === 'height') { inp.placeholder = 'auto'; inp.closest('.anim-num')!.querySelector('span')!.textContent = `Förderhöhe (auto ${fmt(autoHeight, 0)})`; }
    });
    $<HTMLInputElement>('[data-spread]').checked = s.spread !== false;
    $<HTMLInputElement>('[data-transport]').checked = s.transport !== false;
    $<HTMLInputElement>('[data-planes]').checked = s.planes !== false;
    $('.anim-legend').hidden = s.planes === false;
  };
  fill();

  let saveTimer = 0, unsaved = false;
  bar.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (!el.matches('[data-k], [data-spread], [data-transport], [data-planes]')) return;
    const next: Partial<SimSettings> = {
      spread: $<HTMLInputElement>('[data-spread]').checked, transport: $<HTMLInputElement>('[data-transport]').checked,
      planes: $<HTMLInputElement>('[data-planes]').checked, capa: s.capa,
    };
    bar.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const k = inp.dataset.k as NumKey, sc = Number(inp.dataset.scale ?? 1);
      const raw = inp.value.trim().replace(',', '.');
      if (raw !== '') next[k] = Number(raw) * sc;
    });
    s = cleanSim(next, o.stored().line);
    fill();
    key = ''; // Weg/Bearbeitung neu aufbauen
    clearTimeout(saveTimer);
    unsaved = true;
    saveTimer = window.setTimeout(() => { unsaved = false; o.save({ ...s }); }, 500);
  });
  const setPlay = (on: boolean) => { playing = on; const p = $('[data-a=play]'); p.textContent = on ? '⏸' : '▶'; p.classList.toggle('on', on); };
  bar.addEventListener('click', (e) => {
    const tv = (e.target as HTMLElement).closest<HTMLElement>('[data-tempo-v]');
    if (tv) {
      tempo = Number(tv.dataset.tempoV) || 1;
      bar.querySelectorAll('[data-tempo-v]').forEach((x) => x.setAttribute('aria-pressed', String(x === tv)));
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'play') setPlay(!playing);
    else if (a === 'restart') { t = 0; followN = -1; }
    else if (a === 'follow') { follow = !follow; followN = -1; b.setAttribute('aria-pressed', String(follow)); if (!follow) o.scene.follow(null); }
    else if (a === 'more') { const v = $('[data-vals]'); v.hidden = !v.hidden; b.setAttribute('aria-expanded', String(!v.hidden)); }
    else if (a === 'list') { closeCapa(); toggleList(); }
    else if (a === 'capa') { closeList(); toggleCapa(); }
    else if (a === 'close') close();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || (e.target as HTMLElement).closest('input, select, textarea')) return;
    e.preventDefault();
    setPlay(!playing);
  };
  document.addEventListener('keydown', onKey);

  /** Weg aus der Kette (alle halbe Sekunde prüfen – Maschinen können verschoben, getauscht, eingestellt werden) */
  function rebuild() {
    const items = o.scene.flowItems();
    const stations = mainLine(items);
    const tops = stations.map((st) => items.find((i) => i.uid === st.uid))
      .filter((i) => i && o.categoryOf(i.uid) === 'FT' && (i.top ?? 0) > 0).map((i) => i!.top!).sort((a, b) => a - b);
    autoHeight = tops.length ? Math.round(tops[Math.floor(tops.length / 2)]) : 800;
    const proc = new Map(stations.map((st) => [st.uid,
      planeDrag?.uid === st.uid ? { steps: planeDrag.steps } : itemProcess(o.ownProcess(st.uid), o.catalogProcess(st.uid))]));
    lineUids = stations.map((st) => st.uid);
    if (listEl && lineUids.join() !== listKey) drawList();
    const k = JSON.stringify([stations, s, autoHeight, [...proc]]);
    if (k === key) return;
    key = k;
    path = buildPath(stations);
    anim.setLine(path, proc, s, s.height ?? autoHeight);
    lineProc = proc;
    drawCapaResult();
    fill();
  }

  o.scene.onFrame((dt) => {
    sinceCheck += dt;
    if (sinceCheck > 0.5) { sinceCheck = 0; rebuild(); }
    if (!path || path.length <= 0) { anim.draw([]); lastInfo = ''; info.innerHTML = '<span class="anim-stat"><small>Noch keine Maschinen in der Anlage</small></span>'; return; }
    if (playing) t += dt * tempo;
    const logs = logsAt(s, path.length + anim.extraLength(), t);
    anim.draw(logs);
    if (follow) {
      let c = anim.centerOf(logs, followN);
      if (!c && logs.length) { followN = logs[logs.length - 1].n; c = anim.centerOf(logs, followN); }
      o.scene.follow(c);
    }
    const T = logPeriod(s);
    if (planeDrag) { const st = planeDrag.steps.find((x) => x.id === planeDrag!.stepId); lastInfo = ''; info.innerHTML = `<span class="anim-stat hl"><small>${esc(o.labelOf(planeDrag.uid))} · Lage ab YE</small><b>${esc(fmt(st?.at ?? 0, 0))} mm</b></span>`; return; }
    const html = `<span class="anim-stat"><small>Takt</small><b>${esc(fmt(T))} s</b></span><span class="anim-stat"><small>Stämme/min</small><b>${esc(fmt(60 / T))}</b></span><span class="anim-stat"><small>Weg</small><b>${esc(fmt(path.length / 1000))} m</b></span>`;
    if (html !== lastInfo) { lastInfo = html; info.innerHTML = html; }
  });

  // ---------- 0.166: Flächen in der 3D-Ansicht ziehen (Lage des Werkzeugs entlang der Förderrichtung) ----------
  let planeDrag: { uid: string; stepId: string; steps: ProcessStep[]; s0: number; grab: number; pointer: number } | null = null;
  const onPlaneMove = (e: PointerEvent) => {
    if (!planeDrag || e.pointerId !== planeDrag.pointer) return;
    const sAt = anim.sAlong(o.scene.rayAt(e.clientX, e.clientY));
    const st = planeDrag.steps.find((x) => x.id === planeDrag!.stepId);
    if (sAt === null || !st) return;
    const at = Math.round(sAt - planeDrag.grab - planeDrag.s0);
    if (at === st.at) return;
    st.at = at;
    key = ''; rebuild();
  };
  const onPlaneUp = (e: PointerEvent) => {
    if (!planeDrag || e.pointerId !== planeDrag.pointer) return;
    document.removeEventListener('pointermove', onPlaneMove);
    document.removeEventListener('pointerup', onPlaneUp);
    document.removeEventListener('pointercancel', onPlaneUp);
    const d = planeDrag;
    planeDrag = null;
    // nur speichern, wenn sich die Lage wirklich geändert hat (gilt dann nur für diese Anlage)
    const before = itemProcess(o.ownProcess(d.uid), o.catalogProcess(d.uid))?.steps.find((x) => x.id === d.stepId)?.at;
    const now = d.steps.find((x) => x.id === d.stepId)?.at;
    if (before !== now) o.setOwnProcess(d.uid, cleanProcess({ steps: d.steps }, true), false);
    key = ''; rebuild();
    if (listEl) drawList();
  };
  o.scene.setLayerInput({
    down(e, ray) {
      if (o.readOnly() || !path || planeDrag) return false;
      const hit = anim.pickPlane(ray);
      const st = hit && path.stations.find((x) => x.uid === hit.uid);
      if (!hit || !st) return false;
      const steps = (itemProcess(o.ownProcess(hit.uid), o.catalogProcess(hit.uid))?.steps ?? []).map((x) => ({ ...x }));
      const step = steps.find((x) => x.id === hit.stepId);
      const sAt = anim.sAlong(ray);
      if (!step || sAt === null) return false;
      planeDrag = { uid: hit.uid, stepId: hit.stepId, steps, s0: st.s0, grab: sAt - (st.s0 + step.at), pointer: e.pointerId };
      document.addEventListener('pointermove', onPlaneMove);
      document.addEventListener('pointerup', onPlaneUp);
      document.addEventListener('pointercancel', onPlaneUp);
      return true;
    },
    hover(ray) { return !o.readOnly() && !!anim.pickPlane(ray); },
  });

  // ---------- 0.170: 📊 Kapazität – Leistung und Ausbeute ----------
  let lineProc = new Map<string, ProcessDef | undefined>();
  let capaEl: HTMLElement | null = null;
  const fmtN = (v: number, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const CAPA_FIELDS: [keyof CapaTimes, string, string, string][] = [
    ['hours', 'Stunden je Schicht', 'h', 'min="0.5" max="24" step="0.5"'],
    ['shifts', 'Schichten je Tag', '', 'min="1" max="4" step="1"'],
    ['days', 'Arbeitstage je Woche', '', 'min="1" max="7" step="1"'],
    ['weeks', 'Arbeitswochen je Jahr', '', 'min="1" max="53" step="1"'],
    ['avail', 'Verfügbarkeit', '%', 'min="1" max="100" step="1"'],
  ];
  function toggleCapa() {
    const b = $('[data-a=capa]');
    if (capaEl) { closeCapa(); return; }
    if (listEl) closeList();
    capaEl = document.createElement('aside');
    capaEl.className = 'anim-list anim-capa';
    capaEl.setAttribute('aria-label', 'Kapazitätsberechnung');
    const tm = cleanCapa(s.capa);
    capaEl.innerHTML = `
      <header class="anim-list-head"><strong>📊 Kapazität</strong><span class="spacer"></span>
        <button type="button" class="pill-btn round" data-capa-close aria-label="Schließen" title="Schließen">✕</button></header>
      <section class="anim-grp"><h4>Arbeitszeit</h4><div class="anim-fields">
        ${CAPA_FIELDS.map(([k, label, unit, attrs]) => `<label class="anim-num"><span>${esc(label)}</span><span class="anim-in"><input type="number" inputmode="decimal" ${attrs} data-capa-k="${k}" value="${tm[k]}" /><em>${esc(unit)}</em></span></label>`).join('')}
      </div></section>
      <div data-capa-out></div>`;
    o.host.append(capaEl);
    b.setAttribute('aria-expanded', 'true');
    capaEl.querySelector('[data-capa-close]')!.addEventListener('click', closeCapa);
    capaEl.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (!el.dataset.capaK) return;
      const next: Partial<CapaTimes> = {};
      capaEl!.querySelectorAll<HTMLInputElement>('[data-capa-k]').forEach((x) => {
        const raw = x.value.trim().replace(',', '.');
        if (raw !== '') next[x.dataset.capaK as keyof CapaTimes] = Number(raw);
      });
      s = { ...s, capa: cleanCapa(next) };
      drawCapaResult();
      clearTimeout(saveTimer);
      unsaved = true;
      saveTimer = window.setTimeout(() => { unsaved = false; o.save({ ...s }); }, 800);
    });
    drawCapaResult();
  }
  function closeCapa() {
    capaEl?.remove(); capaEl = null;
    $('[data-a=capa]').setAttribute('aria-expanded', 'false');
  }
  function drawCapaResult() {
    const out = capaEl?.querySelector<HTMLElement>('[data-capa-out]');
    if (!out) return;
    if (!path || !path.stations.length) { out.innerHTML = '<p class="muted">Noch keine Maschinen in der Linie.</p>'; return; }
    const tm = cleanCapa(s.capa);
    const r = capacity(lineSteps(path.stations, lineProc), s, tm);
    const per = periods(tm);
    const m3 = (v: number) => fmtN(v, v < 10 ? 2 : v < 1000 ? 1 : 0);
    const rows: [string, (h: number) => string, string?][] = [
      ['Stämme', (h) => fmtN(r.logsPerHour * h), 'Stück'],
      ['Rundholz', (h) => m3(r.logsPerHour * h * r.logM3), 'fm'],
      ['Hauptware', (h) => m3(r.logsPerHour * h * r.mainM3), 'm³'],
      ['Seitenware', (h) => m3(r.logsPerHour * h * r.sideM3), 'm³'],
      ['Schnittholz gesamt', (h) => m3(r.logsPerHour * h * (r.mainM3 + r.sideM3)), 'm³'],
      ['Hackschnitzel, Späne', (h) => m3(r.logsPerHour * h * r.restM3), 'm³'],
    ];
    out.innerHTML = `
      <div class="capa-kpis">
        <div class="anim-stat"><small>Takt</small><b>${esc(fmtN(r.period, 1))} s</b></div>
        <div class="anim-stat"><small>Stämme / h</small><b>${esc(fmtN(r.logsPerHour))}</b></div>
        <div class="anim-stat"><small>Rundholz/h</small><b>${esc(m3(r.logsPerHour * r.logM3))} fm</b></div>
        <div class="anim-stat hl"><small>Ausbeute</small><b>${r.round ? '–' : `${esc(fmtN(r.yieldPct, 1))} %`}</b></div>
      </div>
      ${r.round ? '<p class="muted small">Die Linie macht noch kein Schnittholz (keine Spaner/Sägen mit Funktionen). Stämme und Rundholz stimmen trotzdem.</p>' : ''}
      <section class="anim-grp"><h4>Je Stamm</h4>
        <div class="capa-per">
          <span>Rundholz</span><b>${esc(fmtN(r.logM3, 3))} fm</b>
          <span>Hauptware (${r.mainN} Stück)</span><b>${esc(fmtN(r.mainM3, 3))} m³</b>
          <span>Seitenware (${r.sideN} Stück)</span><b>${esc(fmtN(r.sideM3, 3))} m³</b>
          <span>Hackschnitzel, Späne, Schnittfugen</span><b>${esc(fmtN(r.restM3, 3))} m³</b>
        </div></section>
      <div class="capa-table-wrap"><table class="capa-table">
        <thead><tr><th></th>${per.map((p) => `<th>${esc(p.label)}<small>${esc(fmtN(p.h, p.h % 1 ? 1 : 0))} h</small></th>`).join('')}</tr></thead>
        <tbody>${rows.map(([label, f, unit]) => `<tr><th>${esc(label)}<small>${esc(unit ?? '')}</small></th>${per.map((p) => `<td>${esc(f(p.h))}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <p class="muted small">Gerechnet mit Vorschub ${esc(fmtN(s.feed))} m/min, Stamm ${esc(fmtN(s.length / 1000, 1))} m (Ø ${esc(fmtN(s.diaButt))}/${esc(fmtN(s.diaTop))} mm), Lücke ${esc(fmtN(s.gap / 1000, 1))} m und ${esc(fmtN(tm.avail))} % Verfügbarkeit. Schnittholz am mittleren Durchmesser aus dem Schnittbild der Linie, inkl. Schnittfugen.</p>`;
  }

  // ---------- 0.145: 📋 Maschinen – alle Maschinen der Linie mit ihren Funktionen ----------
  let listEl: HTMLElement | null = null, listKey = '';
  let editors: ProcessEditor[] = [];
  function toggleList() {
    const b = $('[data-a=list]');
    if (listEl) { closeList(); return; }
    closeCapa();
    listEl = document.createElement('aside');
    listEl.className = 'anim-list';
    listEl.setAttribute('aria-label', 'Maschinen der Linie');
    o.host.append(listEl);
    b.setAttribute('aria-expanded', 'true');
    drawList();
  }
  function closeList() {
    editors.forEach((e) => e.dispose()); editors = [];
    listEl?.remove(); listEl = null; listKey = '';
    $('[data-a=list]').setAttribute('aria-expanded', 'false');
  }
  function drawList() {
    if (!listEl) return;
    editors.forEach((e) => e.dispose()); editors = [];
    listKey = lineUids.join();
    const ro = o.readOnly();
    listEl.innerHTML = `
      <header class="anim-list-head"><strong>Maschinen der Linie</strong><span class="spacer"></span>
        <button type="button" class="pill-btn round" data-list-close aria-label="Liste schließen" title="Schließen">✕</button></header>
      <p class="muted small">In der Reihenfolge, in der der Stamm durchläuft. Eine Maschine kann mehrere Funktionen haben.
        Was du hier einstellst, gilt <b>nur für diese Anlage</b>; ohne eigene Werte gilt der Vorschlag aus dem Katalog.
        ${ro ? '<br /><b>Lesemodus:</b> jemand anderes bearbeitet die Anlage gerade.' : ''}</p>
      ${lineUids.length ? '' : '<p class="muted">Noch keine Maschinen in der Linie.</p>'}
      ${lineUids.map((uid) => `<section class="anim-mach" data-uid="${esc(uid)}">
        <header><strong>${esc(o.labelOf(uid))}</strong><span class="badge" data-src></span><span class="spacer"></span>
          <button type="button" class="btn small ghost" data-to-cat title="Diese Funktionen und Maße als neuen Vorschlag für diese Maschine in den Katalog übernehmen (Admin)">⇪ als Katalog-Vorschlag</button>
          <button type="button" class="btn small ghost" data-reset title="Eigene Werte verwerfen, Vorschlag aus dem Katalog nehmen">↺ wie im Katalog</button></header>
        <div data-ed></div></section>`).join('')}`;
    listEl.querySelector('[data-list-close]')!.addEventListener('click', closeList);
    for (const sec of listEl.querySelectorAll<HTMLElement>('.anim-mach')) {
      const uid = sec.dataset.uid!;
      const badge = sec.querySelector<HTMLElement>('[data-src]')!;
      const reset = sec.querySelector<HTMLButtonElement>('[data-reset]')!;
      const toCat = sec.querySelector<HTMLButtonElement>('[data-to-cat]')!;
      const mark = () => {
        const own = !!o.ownProcess(uid);
        badge.textContent = own ? 'nur diese Anlage' : o.catalogProcess(uid)?.steps.length ? 'wie im Katalog' : 'nur Transport';
        badge.classList.toggle('warn', own);
        reset.hidden = !own || ro;
        toCat.hidden = !own || ro;
      };
      const steps = itemProcess(o.ownProcess(uid), o.catalogProcess(uid))?.steps ?? [];
      const ed = mountProcessEditor(sec.querySelector<HTMLElement>('[data-ed]')!, steps, (next, structural) => {
        if (ro) return;
        o.setOwnProcess(uid, cleanProcess({ steps: next }, true), structural);
        key = ''; mark();
      });
      editors.push(ed);
      if (ro) sec.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, select, button:not([data-reset]):not([data-to-cat]), details').forEach((x) => {
        if ('disabled' in x) x.disabled = true; else (x as HTMLElement).inert = true;
      });
      toCat.addEventListener('click', async () => {
        const own = o.ownProcess(uid);
        if (!own) return;
        toCat.disabled = true;
        try {
          // übernommen: die Anlage folgt wieder dem Katalog (gleiche Werte)
          if (await o.toCatalog(uid, own) && listEl) { o.setOwnProcess(uid, undefined, true); key = ''; mark(); }
        } finally { toCat.disabled = false; }
      });
      reset.addEventListener('click', () => {
        o.setOwnProcess(uid, undefined, true);
        ed.set(o.catalogProcess(uid)?.steps ?? []);
        key = ''; mark();
      });
      mark();
    }
  }

  let closed = false;
  function close() {
    closeList();
    closeCapa();
    if (closed) return;
    closed = true;
    clearTimeout(saveTimer);
    if (unsaved) o.save({ ...s });
    document.removeEventListener('keydown', onKey);
    o.scene.onFrame(null);
    o.scene.setLayerInput(null);
    document.removeEventListener('pointermove', onPlaneMove);
    document.removeEventListener('pointerup', onPlaneUp);
    document.removeEventListener('pointercancel', onPlaneUp);
    o.scene.follow(null);
    o.scene.setLayer(null);
    anim.dispose();
    bar.remove();
    o.onClose();
  }
  return { close };
}
