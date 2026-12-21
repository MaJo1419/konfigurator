/**
 * Animation (0.144): Abspielleiste im Konfigurator.
 * Stämme laufen im Takt (Stammlänge + Lücke bei Vorschub) über den Weg, den die Kette vorgibt.
 * An Hauptmaschinen mit Bearbeitung (Admin → Assets → Maschine → Reiter „Bearbeitung“) ändert sich der Querschnitt.
 */
import { UI_ICONS } from '@/ui/icons';
import type { PlantScene } from '@/render3d/plant-scene';
import type { LogAnimation } from '@/render3d/log-animation';
import type * as THREE from 'three';
import { loopSchedule, logsBySchedule, type LoopSchedule } from '@/domain/simulation/schedule';
import type { PatternEntry } from '@/domain/simulation/cut-pattern';
import { buildPath, cleanSim, lineWood, logPeriod, logsAt, simLine, type FlowItem, type FlowPath, type SimSettings, type Station } from '@/domain/simulation/flow';
import { cleanProcess, itemProcess, STEP_KINDS, type ProcessDef, type ProcessStep } from '@/domain/simulation/process';
import { cleanCapa, type CapaTimes } from '@/domain/simulation/capacity';
import { CAPA_FIELDS, capaReport, fmtN, type CapaReport } from '@/domain/simulation/capa-report';
import type { LineInfo } from '@/domain/catalog';
import { esc } from '@/ui/dom';
import { dockHeadButtons, type SideDock } from './side-dock';
import { mountProcessEditor, type ProcessEditor } from '@/ui/process-editor';
import { mountCutPane, type CutPane } from './cut-pattern-pane';
import { assignPattern, newEntry, transportOf, withTransport } from '@/domain/simulation/cut-pattern';
import { stableJson } from '@/domain/project-merge';
import { MAX_ROUTE, splitKey, type RouteStep } from '@/domain/route';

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
  /** 0.347 (Basti): alle Maschinen der Anlage in Reihenfolge der Positionsliste, mit Positionsnummer – egal wie verbunden */
  allMachines(): { uid: string; pos: string }[];
  /** Rundlauf: Elemente des Rückwegs – nicht im geraden Stammweg */
  loopSkip?(): Set<string>;
  /**
   * Rundlauf (Basti 02.12.2026): Fahrweg je Schnittbild. `steps` rechnet den ganzen Weg, `pick` schaltet das Antippen im 3D
   * (null = aus), `show` zeigt den Weg im 3D (null = ausblenden)
   */
  route?: {
    steps(taps: string[]): RouteStep[]; pick(tap: ((uid: string) => void) | null): void; show(steps: RouteStep[] | null): void;
    /** Stammweg entlang des Fahrwegs (Schlüssel „uid#2“ = 2. Durchgang); null = kein Weg → gerade wie bisher */
    stations(taps: string[], items: FlowItem[], shifts?: Map<string, number>, zShifts?: Map<string, number>): Station[] | null;
    /** Abzug-Stelle am Querförderer gezogen (mm in Stammrichtung, 0 = Mitte) – speichern */
    setShift(uid: string, mm: number): void;
    /** 0.367: Stammhöhe am Förderer gezogen (mm, + = höher, 0 = Oberkante) – speichern */
    setZShift(uid: string, mm: number): void;
  };
  /** Lesemodus: Liste nur ansehen */
  readOnly(): boolean;
  categoryOf(uid: string): string | undefined;
  save(sim: Partial<SimSettings>): void;
  /** 0.190: Kapazität als eigenes PDF */
  capaPdf(rep: CapaReport): void;
  /** 0.297: Seitenleiste – das Fenster schwebt als Karte, das Icon sitzt in der Leiste am Rand */
  dock: SideDock;
  onClose(): void;
}

export interface AnimationBar {
  close(): void;
  /** 0.190: Kapazität wie im Reiter 📊 (fürs Angebot), null = keine Linie */
  capa(): CapaReport | null;
  /** 0.261: Steuerleiste oben in der Mitte ausgeklappt? */
  ctrlOpen(): boolean;
  /** 0.303 (Basti): Steuerleiste einklappen (Klick ins 3D) – Animation läuft weiter */
  fold(): void;
  /** 0.261: Abspielen/Anhalten umschalten (0.275: Taste S, gesteuert von der Anlagen-Seite) */
  togglePlay(): void;
  /** 0.275: Taste X – anhalten und zurück auf Anfang */
  reset(): void;
  /**
   * 0.322 (Basti): gespeicherte Einstellungen der Anlage haben sich geändert (anderes Fenster/Gerät, Server-Stand
   * nach dem Offline-Speicher) – übernehmen, damit kein alter Stand (z. B. übertragene Schnittbilder) zurückgeschrieben wird
   */
  syncStored(): void;
  /** 0.328: noch nicht Gespeichertes sofort speichern (Tab/Fenster verlassen) */
  flush(): void;
  /** 0.485 VR-Menü: Abspielen/Anhalten, Stop, Tempo */
  vr: {
    playing(): boolean;
    play(on: boolean): void;
    tempo(): number;
    /** +1 schneller, −1 langsamer (Stufen wie in der Leiste) */
    step(d: 1 | -1): void;
    /** 0.492: mit dem Stamm mitfahren (wie 🎥 Kamera folgt) */
    ride(on: boolean): void;
    riding(): boolean;
    /** Mitte des verfolgten Stamms (mm, Anlage), null = gerade keiner */
    rideAt(): THREE.Vector3 | null;
    /** 0.495: Einstellungen (Stamm, Förderung) aus der VR – Anzeige und ± Schritt */
    settings(): VrSimField[];
    nudge(k: VrSimField['k'], d: 1 | -1): void;
  };
}

const TEMPOS = [0.5, 1, 2, 5, 10, 20];

/** 0.495: Zahlenfeld der Animation-Einstellungen für die VR-Tafel */
export interface VrSimField { k: 'length' | 'diaButt' | 'diaTop' | 'gap' | 'feed'; label: string; value: string }
/** Schritt je ± in Anzeige-Einheit, kleinster Wert */
const VR_SIM: Record<VrSimField['k'], { label: string; unit: string; step: number; min: number; dec: number }> = {
  length: { label: 'Stammlänge', unit: 'm', step: 0.5, min: 0.5, dec: 1 },
  diaButt: { label: 'Ø Stockende', unit: 'mm', step: 10, min: 50, dec: 0 },
  diaTop: { label: 'Ø Zopf', unit: 'mm', step: 10, min: 50, dec: 0 },
  gap: { label: 'Lücke', unit: 'm', step: 0.5, min: 0, dec: 1 },
  feed: { label: 'Vorschub', unit: 'm/min', step: 5, min: 1, dec: 0 },
};
/** 0.172: Reiter im Seitenfenster */
type Tab = 'set' | 'capa' | 'list' | 'cut';
const TAB_KEY = 'konfigurator.animation-reiter';
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };
/** Zahlenwerte der Einstellungen (Eingabefelder) */
type NumKey = 'feed' | 'length' | 'diaButt' | 'diaTop' | 'gap' | 'height';
const fmt = (v: number, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d });

export async function openAnimation(o: AnimationOpts): Promise<AnimationBar> {
  const { createLogAnimation } = await import('@/render3d/log-animation');
  const anim: LogAnimation = createLogAnimation();
  o.scene.setLayer(anim.group);

  let s: SimSettings = cleanSim(o.stored().sim, o.stored().line);
  /** 0.322: zuletzt gespeicherter bzw. übernommener Stand von Project.sim */
  let storedJson = stableJson(o.stored().sim);
  let storedWood = lineWood(o.stored().line);
  /** speichern und merken, was gespeichert ist */
  const saveSim = () => {
    const sim = { ...s };
    // Lesemodus speichert nichts – dann bleibt der gespeicherte Stand der Vergleich
    if (!o.readOnly()) storedJson = stableJson(sim);
    o.save(sim);
  };
  // 0.166 (Basti): beim Öffnen steht die Animation, erst ▶ startet sie
  let playing = false, t = 0, tempo = 1, follow = false, followN = -1;
  let followAt: THREE.Vector3 | null = null; // 0.492: für das Mitfahren in VR
  let path: FlowPath | null = null, key = '', autoHeight = 800, sinceCheck = 1;
  /** 0.145: Maschinen der Linie in Reihenfolge des Durchlaufs */
  let lineUids: string[] = [];
  /** Rundlauf: Fahrweg mit mehreren Durchgängen – bis zur Kapa mit Einschleusen läuft immer nur ein Stamm durch */
  let multiPass = false;
  /** 0.368: Eintakt-Zeitplan im Rundlauf (mehrere Stämme, Rückkehrer hat Vorfahrt) */
  let sched: LoopSchedule | null = null;
  /** Name für die Anzeige; bei mehreren Durchgängen auch „· Durchgang 1“ */
  const labelOf = (key: string) => {
    const { uid, pass } = splitKey(key);
    return pass === 1 && multiPass && lineUids.includes(`${uid}#2`) ? `${o.labelOf(key)} · Durchgang 1` : o.labelOf(key);
  };

  // 0.172 (Basti): Animation als Seitenfenster wie „Positionen“ – links/rechts andockbar, angeheftet oder ausklappbar
  const bar = document.createElement('section');
  bar.className = 'plant-pos anim-side';
  bar.setAttribute('aria-label', 'Animation');
  const num = (k: NumKey, label: string, unit: string, attrs: string, tip = '') =>
    `<label class="anim-num"${tip ? ` title="${esc(tip)}"` : ''}><span>${esc(label)}</span><span class="anim-in"><input type="number" ${attrs} data-k="${k}" /><em>${esc(unit)}</em></span></label>`;
  const sw = (attr: string, label: string, tip: string) =>
    `<label class="anim-sw" title="${esc(tip)}"><input type="checkbox" role="switch" ${attr} /><i aria-hidden="true"></i><span>${esc(label)}</span></label>`;
  const TABS: [Tab, string, string, string][] = [
    ['set', '⚙', 'Einstellungen', 'Stamm, Förderung, Anzeige'],
    ['capa', '📊', 'Kapazität', 'Leistung und Ausbeute je Schicht, Tag, Woche, Monat, Jahr'],
    ['list', '📋', 'Maschinen', 'Alle Maschinen der Linie mit ihren Funktionen – hier festlegen, was jede Maschine macht'],
    ['cut', '✂', 'Schnittbild', 'Schnittbild zeichnen und auf die Bearbeitung der Linie übertragen'],
  ];
  bar.innerHTML = `
    <div class="pos-panel anim-sidepanel" data-anim-panel>
      <div class="pos-head">
        <strong>🎬 Kapa / Animation</strong><span class="spacer"></span>
        ${dockHeadButtons()}
      </div>
      <nav class="anim-tabs" role="tablist" aria-label="Bereiche">${TABS.map(([k, ic, label, tip]) =>
        `<button type="button" role="tab" data-tab="${k}" title="${esc(tip)}" aria-selected="false"><span aria-hidden="true">${ic}</span>${esc(label)}</button>`).join('')}</nav>
      <div class="anim-body">
        <div class="anim-pane anim-set" data-pane="set" role="tabpanel" hidden>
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
          <section class="anim-grp anim-loop-grp" data-loop-grp hidden><h4>Rundlauf</h4><div class="anim-fields">
            <label class="anim-num anim-rule" title="Wer darf zuerst an der Einschleus-Stelle rein, wenn ein Stamm aus dem Kreis zurückkommt?"><span>Vorfahrt</span>
              <select data-loop-rule>
                <option value="">Rundlauf hat Vorfahrt – Zuführung wartet</option>
                <option value="line">Linie hat Vorfahrt – Rückkehrer warten auf dem hinteren Querförderer</option>
                <option value="fill">Rundlauf füllen – bis der hintere Querförderer voll ist, dann auf Knopf leer fahren</option>
              </select></label>
            <label class="anim-num anim-rule" title="Abstand der Hölzer auf dem letzten Förderer vor dem Einschleusen (Warte-Platz), von Mitte Stamm zu Mitte Stamm. Leer = Ø Stockende + 5 cm"><span>Abstand auf dem letzten Förderer (Mitte–Mitte)</span>
              <span class="anim-in"><input type="number" inputmode="numeric" min="50" max="5000" step="10" data-loop-pitch placeholder="auto" /><i>mm</i></span></label>
            <div class="anim-loop-rows" data-loop-rows></div>
            <p class="muted small anim-rule-hint" data-loop-hint></p>
            <button type="button" class="btn small" data-a="diag" title="Kopiert Fahrweg und Einstellungen als Text – zum Einfügen in den Chat, damit ein Fehler im Rundlauf genau nachgestellt werden kann">⧉ Fehlersuche: Fahrweg kopieren</button>
          </div></section>
          <section class="anim-grp"><h4>Anzeige</h4><div class="anim-switches">
            ${sw('data-planes', 'Flächen zeigen', 'Farbige Flächen an den Werkzeugen, Abtransport-Stellen und Messungen. Entlang der Förderrichtung ziehen = Lage ändern')}
            <span class="anim-legend" aria-label="Legende der Flächen" title="Was die farbigen Flächen bedeuten">
              <span><i class="sw tool"></i>Werkzeug</span><span><i class="sw drop"></i>Abtransport</span><span><i class="sw mess"></i>Messung</span></span>
            ${sw('data-cross', 'Steuerkreuz zeigen', 'Grüne/blaue Pfeile an jedem Förderer: Stamm seitlich bzw. in der Höhe verschieben. Aus = ausgeblendet, die Einstellungen bleiben')}
            ${sw('data-loop-arrows', 'Schleifen-Pfeile zeigen', 'Grüne gestrichelte Pfeile im 3D, die zeigen, wo ein Kreis wieder in die Linie zurückgeht. Aus = ausgeblendet, die Schleifen bleiben')}
            ${sw('data-transport', 'Abtransport der Seitenbretter', 'An: Seitenbretter laufen mit, bis eine Funktion „Abtransport“ sie abwirft. Aus: Seitenware wird nach der Maschine, die sie erzeugt, ausgeblendet')}
            ${sw('data-spread', 'Seitenbretter auseinanderziehen', 'Mehrere Seitenbretter einer Seite laufen auseinander, damit man sie einzeln erkennt (in Wirklichkeit bleiben sie zusammen)')}
          </div></section>
        </div>
        <div class="anim-pane anim-capa" data-pane="capa" role="tabpanel" hidden></div>
        <div class="anim-pane anim-list" data-pane="list" role="tabpanel" hidden></div>
        <div class="anim-pane anim-cut" data-pane="cut" role="tabpanel" hidden></div>
      </div>
    </div>`;
  // 0.178 (Basti): Steuerung (Abspielen, Tempo, Kamera, Kennzahlen) wieder als Leiste oben – läuft weiter, auch wenn das Seitenfenster eingeklappt ist
  const ctrl = document.createElement('section');
  // 0.181 (Basti): eingeklappt nur 🎬 + ▶/⏸; 🎬 klappt aus/ein, die Animation läuft dabei weiter. Startet immer eingeklappt
  ctrl.className = 'anim-bar anim-ctrl folded';
  ctrl.setAttribute('aria-label', 'Animation steuern');
  ctrl.innerHTML = `
        <div class="anim-row anim-main">
          <button type="button" class="anim-fold" data-a="fold" aria-expanded="false" title="Animation – Steuerung aus-/einklappen (läuft weiter)" aria-label="Animation aus- oder einklappen">${UI_ICONS.film}<b aria-hidden="true">▾</b></button>
          <div class="anim-transport">
            <button type="button" class="anim-ic" data-a="restart" title="Von vorn – zurück auf Anfang (Taste X: anhalten und zurück)" aria-label="Von vorn">⏮</button>
            <button type="button" class="anim-play" data-a="play" title="Abspielen / Anhalten (Taste S)" aria-label="Abspielen oder anhalten">▶</button>
            <button type="button" class="anim-ic" data-a="follow" aria-pressed="false" title="Kamera fährt mit dem Stamm mit" aria-label="Kamera folgt">🎥</button>
            <button type="button" class="anim-ic" data-a="fullscreen" aria-pressed="false" title="Vollbild an/aus (Esc beendet)" aria-label="Vollbild">${UI_ICONS.fullscreen}</button>
          </div>
          <div class="anim-seg" role="group" aria-label="Tempo" title="Zeitraffer">${TEMPOS.map((x) => `<button type="button" data-tempo-v="${x}" aria-pressed="${x === 1}">×${String(x).replace('.', ',')}</button>`).join('')}</div>
        </div>
        <div class="anim-stats" data-info aria-live="polite"></div>`;
  o.host.append(bar);
  // 0.183 (Basti): eingeklappt sitzt 🎬 in der oberen Knopfleiste (mittig zwischen links und rechts), ausgeklappt fährt die Leiste darunter aus
  const topGap = document.createElement('span');
  topGap.className = 'spacer';
  // 0.471 (Basti): Animation sitzt oben in der Kopfzeile (freie Stelle links neben Hilfe/„Aa“); aufgeklappt wächst sie nach links
  const topSlot = o.host.querySelector<HTMLElement>('.plant-top [data-anim-slot]');
  if (topSlot) topSlot.append(ctrl); else { ctrl.classList.add('anim-float'); o.host.append(ctrl); }
  const $ = <T extends HTMLElement>(q: string) => bar.querySelector<T>(q)!;
  const info = ctrl.querySelector<HTMLElement>('[data-info]')!;

  // ---------- 0.297: Seitenfenster über die Leiste am Rand (ersetzt Lasche + Anheften von 0.172) ----------
  o.dock.add({ id: 'anim', label: 'Kapa / Animation', icon: UI_ICONS.capa, el: bar, popWidth: 960 });
  /** 0.175: 3D-Stämme und Flächen nur, solange das Fenster offen oder angeheftet ist */
  // 0.178: Stämme immer zeigen – die Steuerung ist jetzt oben, unabhängig vom Seitenfenster
  const visibleNow = () => true;

  let tab: Tab = (['set', 'capa', 'list', 'cut'] as Tab[]).find((x) => x === lsGet(TAB_KEY)) ?? 'set';
  function setTab(next: Tab) {
    if (next !== 'capa') closeCapa();
    if (next !== 'list') closeList();
    if (next !== 'cut') { if (routeOn) setRouteDrawing(false); cutPane?.dispose(); cutPane = null; }
    tab = next;
    lsSet(TAB_KEY, next);
    bar.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === next)));
    bar.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== next; });
    if (next === 'capa' && !capaEl) openCapa();
    if (next === 'list' && !listEl) openList();
    if (next === 'cut' && !cutPane) openCut();
  }
  let lastInfo = '';

  const fill = () => {
    bar.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const k = inp.dataset.k as NumKey, sc = Number(inp.dataset.scale ?? 1);
      const v = s[k];
      inp.value = v === undefined ? '' : String(Math.round((v / sc) * 1000) / 1000);
      // 0.416 (Basti): Länge kommt aus „Max Holz“ der Verkaufs-Infos – dann hier nur anzeigen
      if (k === 'length') {
        const w = lineWood(o.stored().line);
        inp.disabled = w !== undefined;
        inp.closest('.anim-num')!.querySelector('span')!.textContent = w !== undefined ? 'Länge (Max Holz)' : 'Länge';
        inp.closest<HTMLElement>('.anim-num')!.title = w !== undefined ? 'Kommt aus den Verkaufs-Infos (Max Holz) und gilt für Animation, Kapa und alle Schnittbilder. Ändern in den Verkaufs-Infos.' : 'Stammlänge. Tipp: „Max Holz“ in den Verkaufs-Infos eintragen – dann gilt sie überall.';
      }
      if (k === 'height') { inp.placeholder = 'auto'; inp.closest('.anim-num')!.querySelector('span')!.textContent = `Förderhöhe (auto ${fmt(autoHeight, 0)})`; }
    });
    $<HTMLInputElement>('[data-spread]').checked = s.spread !== false;
    $<HTMLInputElement>('[data-transport]').checked = s.transport !== false;
    $<HTMLInputElement>('[data-planes]').checked = s.planes !== false;
    $<HTMLInputElement>('[data-cross]').checked = s.cross !== false;
    $<HTMLInputElement>('[data-loop-arrows]').checked = s.loopArrows !== false;
    $<HTMLSelectElement>('[data-loop-rule]').value = s.loopRule ?? '';
    const lp = $<HTMLInputElement>('[data-loop-pitch]');
    lp.value = s.loopPitch !== undefined ? String(s.loopPitch) : '';
    lp.placeholder = `auto ${fmt(s.diaButt + 50, 0)}`;
    bar.querySelectorAll<HTMLInputElement>('[data-loop-max]').forEach((inp) => { const v = s.loopMax?.[inp.dataset.loopMax!]; inp.value = v !== undefined ? String(v) : ''; });
    $('.anim-legend').hidden = s.planes === false;
  };
  fill();

  let saveTimer = 0, unsaved = false;
  bar.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (!el.matches('[data-k], [data-spread], [data-transport], [data-planes], [data-cross], [data-loop-arrows], [data-loop-rule], [data-loop-pitch], [data-loop-max]')) return;
    // 0.322: alles behalten, was nicht in diesem Formular steht (z. B. Master-Abtransport); Zahlenfelder kommen unten aus den Eingaben
    const { feed: _f, length: _l, diaButt: _b, diaTop: _t, gap: _g, height: _h, ...keep } = s;
    const next: Partial<SimSettings> = {
      ...keep,
      spread: $<HTMLInputElement>('[data-spread]').checked, transport: $<HTMLInputElement>('[data-transport]').checked,
      planes: $<HTMLInputElement>('[data-planes]').checked, cross: $<HTMLInputElement>('[data-cross]').checked, loopArrows: $<HTMLInputElement>('[data-loop-arrows]').checked,
      loopRule: ($<HTMLSelectElement>('[data-loop-rule]').value || undefined) as SimSettings['loopRule'], capa: s.capa, pattern: s.pattern, patterns: s.patterns, shown: s.shown,
    };
    bar.querySelectorAll<HTMLInputElement>('[data-k]').forEach((inp) => {
      const k = inp.dataset.k as NumKey, sc = Number(inp.dataset.scale ?? 1);
      const raw = inp.value.trim().replace(',', '.');
      if (raw !== '') next[k] = Number(raw) * sc;
    });
    // 0.374: Rundlauf – Abstand auf dem Warte-Platz und max. Stämme je Schleife (leer = automatisch)
    const lpRaw = $<HTMLInputElement>('[data-loop-pitch]').value.trim().replace(',', '.');
    next.loopPitch = lpRaw === '' ? undefined : Number(lpRaw);
    const lm: Record<string, number> = { ...(s.loopMax ?? {}) };
    bar.querySelectorAll<HTMLInputElement>('[data-loop-max]').forEach((inp) => {
      const raw = inp.value.trim();
      if (raw === '') delete lm[inp.dataset.loopMax!]; else lm[inp.dataset.loopMax!] = Math.round(Number(raw));
    });
    next.loopMax = Object.keys(lm).length ? lm : undefined;
    s = cleanSim(next, o.stored().line);
    // 0.175: Stamm gehört zum gezeigten Schnittbild
    if (s.patterns) s = { ...s, patterns: s.patterns.map((e) => (e.id === s.shown ? { ...e, length: s.length, diaButt: s.diaButt, diaTop: s.diaTop } : e)) };
    fill();
    key = ''; // Weg/Bearbeitung neu aufbauen
    clearTimeout(saveTimer);
    unsaved = true;
    saveTimer = window.setTimeout(() => { unsaved = false; saveSim(); }, 500);
  });
  const setPlay = (on: boolean) => { playing = on; const p = ctrl.querySelector<HTMLElement>('[data-a=play]')!; p.textContent = on ? '⏸' : '▶'; p.classList.toggle('on', on); };
  const onClick = (e: MouseEvent) => {
    const tb = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (tb) { setTab(tb.dataset.tab as Tab); return; }
    const tv = (e.target as HTMLElement).closest<HTMLElement>('[data-tempo-v]');
    if (tv) {
      tempo = Number(tv.dataset.tempoV) || 1;
      ctrl.querySelectorAll('[data-tempo-v]').forEach((x) => x.setAttribute('aria-pressed', String(x === tv)));
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'play') setPlay(!playing);
    else if (a === 'fold') {
      const open = ctrl.classList.toggle('folded') === false;
      b.setAttribute('aria-expanded', String(open));
      b.querySelector('b')!.textContent = open ? '▴' : '▾';
    }
    else if (a === 'restart') { t = 0; followN = -1; if (goTimes.length) { goTimes = []; sched = schedNow(); } }
    else if (a === 'diag') {
      if (!path) return;
      const txt = JSON.stringify({ v: 1, sim: s, loop: [...(o.loopSkip?.() ?? [])], path: { length: path.length, pts: path.pts, cum: path.cum, stations: path.stations } });
      const done = () => { b.textContent = '✓ kopiert – jetzt im Chat einfügen'; setTimeout(() => { b.textContent = '⧉ Fehlersuche: Fahrweg kopieren'; }, 4000); };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(done, () => dl(txt, b));
      else dl(txt, b);
    }
    else if (a === 'drain') { goTimes = [...goTimes.filter((g) => g < t), t]; sched = schedNow(); lastInfo = ''; }
    else if (a === 'follow') { follow = !follow; followN = -1; b.setAttribute('aria-pressed', String(follow)); if (!follow) o.scene.follow(null); }
    else if (a === 'fullscreen') toggleFullscreen();
    else if (a === 'close') close();
    else if (a === 'capa-pdf') { const rep = path ? capaReport(path.stations, lineProc, s, loopOf) : null; if (rep) o.capaPdf(rep); }
  };
  /** Ersatz, wenn die Zwischenablage nicht geht: als Datei laden */
  function dl(txt: string, b: HTMLElement) {
    const url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'fahrweg.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    b.textContent = '✓ als Datei geladen – bitte im Chat anhängen';
  }
  bar.addEventListener('click', onClick);
  ctrl.addEventListener('click', onClick);

  // ---------- 0.324 (Basti): Vollbild – ganze Seite, damit Seitenleiste, Karten und Menüs weiter funktionieren ----------
  type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void; webkitFullscreenEnabled?: boolean };
  type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
  const fsDoc = document as FsDoc;
  const fsBtn = ctrl.querySelector<HTMLElement>('[data-a=fullscreen]')!;
  const fsActive = () => !!(fsDoc.fullscreenElement ?? fsDoc.webkitFullscreenElement);
  // iPhone kann kein Vollbild für Seiten – dort den Knopf weglassen
  if (!(fsDoc.fullscreenEnabled || fsDoc.webkitFullscreenEnabled)) fsBtn.hidden = true;
  function toggleFullscreen() {
    try {
      if (fsActive()) void (fsDoc.exitFullscreen ? fsDoc.exitFullscreen() : fsDoc.webkitExitFullscreen?.())?.catch?.(() => {});
      else {
        const el = document.documentElement as FsEl;
        void (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.())?.catch?.(() => {});
      }
    } catch { /* Browser lehnt ab – nichts tun */ }
  }
  const onFsChange = () => {
    const on = fsActive();
    fsBtn.setAttribute('aria-pressed', String(on));
    fsBtn.title = on ? 'Vollbild beenden (Esc)' : 'Vollbild an/aus (Esc beendet)';
    fsBtn.innerHTML = on ? UI_ICONS.fullscreenExit : UI_ICONS.fullscreen;
  };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  onFsChange();
  // 0.275 (Basti): Tasten S (Start/Stopp) und X (zurück) wertet die Anlagen-Seite aus; die Leertaste steuert die Animation nicht mehr

  /** 0.368: Kapa im Rundlauf – Zeitplan je Schnittbild mit Fahrweg (null = kein Kreis) */
  function loopOf(e: PatternEntry | undefined, sim: SimSettings): LoopSchedule | null {
    if (!e?.route?.length || !o.route) return null;
    const st = o.route.stations(e.route, o.scene.flowItems());
    if (!st?.length) return null;
    const p = buildPath(st);
    return loopSchedule(p, sim, 120, { rule: sim.loopRule, autoGo: true, loopMembers: o.loopSkip?.() });
  }
  /** 0.371 Regel Füllen: Zeitpunkte, zu denen „Rundlauf leer fahren“ gedrückt wurde (Animation von vorn = vergessen) */
  let goTimes: number[] = [];
  const schedNow = () => (path && multiPass ? loopSchedule(path, s, 120, { rule: s.loopRule, go: goTimes, loopMembers: o.loopSkip?.() }) : null);

  /** Weg aus der Kette (alle halbe Sekunde prüfen – Maschinen können verschoben, getauscht, eingestellt werden) */
  function rebuild() {
    const items = o.scene.flowItems();
    // Rundlauf: hat das gezeigte Schnittbild einen Fahrweg, fährt der Stamm ihn ab (auch mehrmals durch den Kreis)
    const taps = routeTaps();
    const viaRoute = taps.length ? o.route?.stations(taps, items, xferDrag ? new Map([[xferDrag.uid, xferDrag.shift]]) : undefined, lvlDrag ? new Map([[lvlDrag.uid, lvlDrag.shift]]) : undefined) ?? null : null;
    const stations = viaRoute?.length ? viaRoute : simLine(items, o.allMachines().map((m) => m.uid), o.loopSkip?.());
    multiPass = stations.some((st) => splitKey(st.uid).pass > 1);
    const tops = stations.map((st) => items.find((i) => i.uid === splitKey(st.uid).uid))
      .filter((i) => i && o.categoryOf(i.uid) === 'FT' && (i.top ?? 0) > 0).map((i) => i!.top!).sort((a, b) => a - b);
    autoHeight = tops.length ? Math.round(tops[Math.floor(tops.length / 2)]) : 800;
    const proc = new Map(stations.map((st) => [st.uid,
      planeDrag?.uid === st.uid ? { steps: planeDrag.steps } : itemProcess(o.ownProcess(st.uid), o.catalogProcess(st.uid))]));
    lineUids = stations.map((st) => st.uid);
    // 0.345 (Basti): Tauschen behält die Position (gleiche uid), bringt aber eine andere Maschine – Liste auch dann neu
    if (listEl && listSig() !== listKey) drawList();
    const k = JSON.stringify([stations, s, autoHeight, [...proc]]);
    if (k === key) return;
    key = k;
    listMarks.forEach((m) => m());
    path = buildPath(stations);
    sched = schedNow();
    // nur im Testsystem: Weg und Zeitplan für die Kollisions-Prüfung von außen
    if (import.meta.env.DEV) (window as unknown as { __anim?: unknown }).__anim = { path, s, get sched() { return sched; }, get t() { return t; } };
    const grp = bar.querySelector<HTMLElement>('[data-loop-grp]');
    if (grp) {
      grp.hidden = !sched;
      const hint = bar.querySelector<HTMLElement>('[data-loop-hint]');
      const ks = [...new Set(sched?.bufKey?.slice(1) ?? [])];
      const at = (k: string) => sched!.bufKey!.indexOf(k);
      // 0.374: je Schleife Plätze auf dem letzten Förderer + Feld max. Stämme im Rundlauf (nur neu zeichnen, wenn sich etwas ändert)
      const rows = bar.querySelector<HTMLElement>('[data-loop-rows]');
      const sig = JSON.stringify(ks.map((k) => [k, labelOf(k), sched!.places![at(k)]]));
      if (rows && rows.dataset.sig !== sig && !rows.contains(document.activeElement)) {
        rows.dataset.sig = sig;
        rows.innerHTML = ks.map((k, i) => `<label class="anim-num" title="Höchstens so viele Stämme gleichzeitig im Rundlauf – ganze Strecke vom Anfang des Rückwegs bis einschließlich zum letzten Förderer. Leer = so viele, wie auf den letzten Förderer passen">
            <span>${ks.length > 1 ? `Schleife ${i + 1} · ` : ''}max. Stämme im Rundlauf <small>(${esc(labelOf(k))}: ${sched!.places![at(k)]} Plätze)</small></span>
            <span class="anim-in"><input type="number" inputmode="numeric" min="1" max="999" step="1" data-loop-max="${esc(k)}" placeholder="${sched!.places![at(k)]}" value="${s.loopMax?.[k] ?? ''}" /><i>Stk.</i></span></label>`).join('');
      }
      if (hint) hint.textContent = ks.length ? `Letzter Förderer: ${ks.map((k) => `${labelOf(k)} ${sched!.places![at(k)]} Plätze`).join(' · ')} (Länge ÷ Abstand ${fmt(sched!.sp ?? 0, 0)} mm). Im Rundlauf höchstens ${ks.map((k) => sched!.caps![at(k)]).join(' / ')} Stämme${ks.some((k) => (s.loopMax?.[k] ?? 0) > sched!.caps![at(k)]) ? ' – mehr passen nicht hinein, ohne dass er bis auf die Linie zurückstaut' : ''}.`
        : s.loopRule ? 'Diese Regel passt nicht zum Fahrweg – es gilt „Rundlauf hat Vorfahrt“.' : '';
    }
    // 0.366: im Fahrweg steckt die Förderhöhe schon je Element drin – eine eigene Förderhöhe verschiebt nur noch
    anim.setLine(path, proc, s, viaRoute?.length ? (s.height !== undefined ? s.height - autoHeight : 0) : s.height ?? autoHeight);
    lineProc = proc;
    syncEditors();
    syncMaster();
    drawCapaResult();
    cutPane?.refresh();
    fill();
  }

  o.scene.onFrame((dt) => {
    sinceCheck += dt;
    if (sinceCheck > 0.5) { sinceCheck = 0; rebuild(); }
    const vis = visibleNow();
    if (anim.group.visible !== vis) { anim.group.visible = vis; if (!vis && follow) o.scene.follow(null); }
    if (!vis) return;
    if (!path || path.length <= 0) { anim.draw([]); lastInfo = ''; info.innerHTML = '<span class="anim-stat"><small>Noch keine Maschinen in der Anlage</small></span>'; return; }
    if (playing) t += dt * tempo;
    const logs = sched ? logsBySchedule(sched, s, path.length + anim.extraLength(), t) : logsAt(s, path.length + anim.extraLength(), t);
    anim.draw(logs);
    if (follow) {
      let c = anim.centerOf(logs, followN);
      // 0.195: ist der verfolgte Stamm durch, den nächsten dahinter nehmen (nicht den neuesten am Anfang der Linie – das war ein großer Sprung)
      if (!c && logs.length) {
        const next = logs.filter((l) => l.n > followN && anim.centerOf(logs, l.n)).sort((a, b) => a.n - b.n)[0] ?? logs.filter((l) => anim.centerOf(logs, l.n)).sort((a, b) => b.head - a.head)[0];
        if (next) { followN = next.n; c = anim.centerOf(logs, followN); }
      }
      followAt = c;
      o.scene.follow(c);
    }
    const T = sched?.period ?? logPeriod(s);
    // 0.368: Zuführung wartet gerade, weil ein Stamm aus dem Kreis Vorfahrt hat
    const jNext = sched ? sched.admit.findIndex((x) => x > t) : -1;
    const holding = !!sched && jNext >= 0 && t >= (jNext ? sched.admit[jNext - 1] + sched.tau : sched.hold / sched.v) && t < sched.admit[jNext];
    if (lvlDrag) { lastInfo = ''; info.innerHTML = `<span class="anim-stat hl"><small>${esc(labelOf(lvlDrag.uid))} · Stammhöhe ${lvlDrag.shift ? 'versetzt' : '= Oberkante'}</small><b>${lvlDrag.shift > 0 ? '+' : ''}${esc(fmt(lvlDrag.shift, 0))} mm</b></span>`; return; }
    if (xferDrag) { lastInfo = ''; info.innerHTML = `<span class="anim-stat hl"><small>${esc(labelOf(xferDrag.uid))} · ${path?.stations.find((st) => st.xfer?.uid === xferDrag!.uid)?.xfer?.side ? 'Stamm seitlich' : 'Stamm abziehen/einschieben'}, versetzt</small><b>${esc(fmt(xferDrag.shift, 0))} mm</b></span>`; return; }
    if (planeDrag) { const st = planeDrag.steps.find((x) => x.id === planeDrag!.stepId); lastInfo = ''; info.innerHTML = `<span class="anim-stat hl"><small>${esc(labelOf(planeDrag.uid))} · Lage ab YE</small><b>${esc(fmt(st?.at ?? 0, 0))} mm</b></span>`; return; }
    const html = `<span class="anim-stat"><small>Takt</small><b>${esc(fmt(T))} s</b></span><span class="anim-stat"><small>Stämme/min</small><b>${esc(fmt(60 / T))}</b></span><span class="anim-stat"><small>Weg</small><b>${esc(fmt(path.length / 1000))} m</b></span>${sched ? `<span class="anim-stat"><small>Durchgänge</small><b>${sched.passes}×</b></span>` : ''}${holding && !sched?.rel ? '<span class="anim-stat hl"><small>Zuführung</small><b>⏸ wartet – Stamm aus dem Kreis hat Vorfahrt</b></span>' : ''}${loopState()}`;
    if (html !== lastInfo) { lastInfo = html; info.innerHTML = html; }
  });

  /** 0.371: Zustand des Rundlaufs bei „Linie hat Vorfahrt“ / „Rundlauf füllen“ + Knopf leer fahren */
  function loopState(): string {
    if (!sched?.rel) return '';
    const rel = sched.rel, caps = sched.caps ?? [];
    // 0.373: Belegung je Schleife (unterwegs zum Warte-Platz oder dort); mehrere Durchgänge durch denselben Kreis zählen zusammen
    const key = sched.bufKey ?? [], keys = [...new Set(key.slice(1))];
    const gp = sched.gp ?? [];
    const occOf = (k: string) => rel.filter((r, n) => key.some((kk, w) => w > 0 && kk === k && (gp[n]?.[w] ?? Infinity) <= t && r[w] > t)).length;
    const capOf = (k: string) => caps[key.indexOf(k)] ?? 1;
    const occ1 = keys[0] ? occOf(keys[0]) : 0;
    // 0.382: „wird leer gefahren“ nur, solange der Zeitplan wirklich im Leer-fahren-Zustand ist (sonst blieb der Knopf nach dem 1. Mal gesperrt)
    const draining = (sched.drains ?? []).some(([a, b]) => t >= a && t < b);
    const stalled = sched.stall !== undefined && t >= sched.stall;
    const btn = sched.rule === 'fill' ? `<button type="button" class="btn small anim-drain${stalled ? ' primary' : ''}" data-a="drain" title="Linie anhalten und alle Stämme aus dem Rundlauf rausfahren – danach läuft die Linie wieder an"${draining ? ' disabled' : ''}>⏏ Rundlauf jetzt leer fahren</button>` : '';
    const places = keys.length > 1 ? keys.map((k, i) => `S${i + 1}: ${occOf(k)}/${capOf(k)}`).join(' · ') : `${occ1} von ${keys[0] ? capOf(keys[0]) : 0} im Rundlauf`;
    const state = draining ? '⏏ wird leer gefahren – Linie wartet davor' : stalled ? ((sched.room?.[1] ?? 0) > 0 ? '⏸ voll – Linie davor bestückt, wartet auf „leer fahren“' : '⏸ voll – neue Stämme warten in der Zuführung auf „leer fahren“') : keys[0] && occ1 >= capOf(keys[0]) ? `⏸ voll – Linie staut sich davor (${places})` : places;
    return `<span class="anim-stat${draining || stalled ? ' hl' : ''}"><small>Rundlauf (${sched.rule === 'fill' ? 'füllen' : 'Linie hat Vorfahrt'})</small><b>${esc(state)}</b></span>${btn}`;
  }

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
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    const d = planeDrag;
    planeDrag = null;
    // nur speichern, wenn sich die Lage wirklich geändert hat (gilt dann nur für diese Anlage)
    const before = itemProcess(o.ownProcess(d.uid), o.catalogProcess(d.uid))?.steps.find((x) => x.id === d.stepId)?.at;
    const now = d.steps.find((x) => x.id === d.stepId)?.at;
    if (before !== now) o.setOwnProcess(d.uid, cleanProcess({ steps: d.steps }, true), false);
    key = ''; rebuild();
    if (listEl) drawList();
  };
  // Rundlauf: grüne Fläche am Querförderer ziehen = Stelle, an der der Stamm quer abgezogen/eingeschoben wird
  let xferDrag: { uid: string; shift: number; grab: number; pointer: number } | null = null;
  const onXferMove = (e: PointerEvent) => {
    if (!xferDrag || e.pointerId !== xferDrag.pointer) return;
    const a = anim.xferAlong(o.scene.rayAt(e.clientX, e.clientY), xferDrag.uid);
    if (a === null) return;
    const k = Math.round((a - xferDrag.grab) / 10) * 10;
    if (k === xferDrag.shift) return;
    xferDrag.shift = k;
    key = ''; rebuild();
  };
  const onXferUp = (e: PointerEvent) => {
    if (!xferDrag || e.pointerId !== xferDrag.pointer) return;
    document.removeEventListener('pointermove', onXferMove);
    document.removeEventListener('pointerup', onXferUp);
    document.removeEventListener('pointercancel', onXferUp);
    document.removeEventListener('pointermove', onLvlMove);
    document.removeEventListener('pointerup', onLvlUp);
    document.removeEventListener('pointercancel', onLvlUp);
    const d = xferDrag;
    o.route?.setShift(d.uid, d.shift);
    xferDrag = null;
    key = ''; rebuild();
  };
  // 0.367 (Basti): blaue Fläche am Förderer hoch/runter ziehen = Höhe, auf der der Stamm dort liegt
  let lvlDrag: { uid: string; shift: number; grab: number; pointer: number } | null = null;
  const onLvlMove = (e: PointerEvent) => {
    if (!lvlDrag || e.pointerId !== lvlDrag.pointer) return;
    const z = anim.levelAt(o.scene.rayAt(e.clientX, e.clientY), lvlDrag.uid, lvlDrag.grab);
    if (z === null) return;
    const k = Math.round(z / 10) * 10;
    if (k === lvlDrag.shift) return;
    lvlDrag.shift = k;
    key = ''; rebuild();
  };
  const onLvlUp = (e: PointerEvent) => {
    if (!lvlDrag || e.pointerId !== lvlDrag.pointer) return;
    document.removeEventListener('pointermove', onLvlMove);
    document.removeEventListener('pointerup', onLvlUp);
    document.removeEventListener('pointercancel', onLvlUp);
    const d = lvlDrag;
    o.route?.setZShift(d.uid, d.shift);
    lvlDrag = null;
    key = ''; rebuild();
  };
  o.scene.setLayerInput({
    down(e, ray) {
      if (o.readOnly() || !path || planeDrag || xferDrag || lvlDrag || !visibleNow()) return false;
      const hit = anim.pickPlane(ray);
      if (hit?.stepId === '@lvl') {
        const l = path.stations.find((st) => st.lvl?.uid === hit.uid)?.lvl;
        const z = l && anim.levelAt(ray, hit.uid, 0);
        if (!l || z === null || z === undefined) return false;
        // grab = Höhe ohne Versatz + Griff-Abstand: neuer Versatz = Zeiger-Höhe − grab
        lvlDrag = { uid: hit.uid, shift: l.shift, grab: z - l.shift, pointer: e.pointerId };
        document.addEventListener('pointermove', onLvlMove);
        document.addEventListener('pointerup', onLvlUp);
        document.addEventListener('pointercancel', onLvlUp);
        return true;
      }
      if (hit?.stepId === '@xfer') {
        const x = path.stations.find((st) => st.xfer?.uid === hit.uid)?.xfer, a = anim.xferAlong(ray, hit.uid);
        if (!x || a === null) return false;
        xferDrag = { uid: hit.uid, shift: x.shift, grab: a - x.shift, pointer: e.pointerId };
        document.addEventListener('pointermove', onXferMove);
        document.addEventListener('pointerup', onXferUp);
        document.addEventListener('pointercancel', onXferUp);
        return true;
      }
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
    hover(ray) { return !o.readOnly() && visibleNow() && !!anim.pickPlane(ray); },
  });

  // ---------- 0.170: 📊 Kapazität – Leistung und Ausbeute ----------
  let lineProc = new Map<string, ProcessDef | undefined>();
  let capaEl: HTMLElement | null = null;
  function openCapa() {
    capaEl = $('[data-pane=capa]');
    const tm = cleanCapa(s.capa);
    capaEl.innerHTML = `
      <section class="anim-grp"><h4>Arbeitszeit</h4><div class="anim-fields">
        ${CAPA_FIELDS.map(([k, label, unit, attrs]) => `<label class="anim-num"><span>${esc(label)}</span><span class="anim-in"><input type="number" inputmode="decimal" ${attrs} data-capa-k="${k}" value="${tm[k]}" /><em>${esc(unit)}</em></span></label>`).join('')}
      </div></section>
      <div data-capa-out></div>`;
    capaEl.oninput = (e) => {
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
      saveTimer = window.setTimeout(() => { unsaved = false; saveSim(); }, 800);
    };
    drawCapaResult();
  }
  function closeCapa() {
    if (capaEl) { capaEl.oninput = null; capaEl.innerHTML = ''; }
    capaEl = null;
  }
  function drawCapaResult() {
    const out = capaEl?.querySelector<HTMLElement>('[data-capa-out]');
    if (!out) return;
    const rep = path ? capaReport(path.stations, lineProc, s, loopOf) : null;
    if (!rep) { out.innerHTML = '<p class="muted">Noch keine Maschinen in der Linie.</p>'; return; }
    const { r, mix, act } = rep;
    out.innerHTML = `
      <div class="capa-kpis">
        ${rep.kpis.map((k) => `<div class="anim-stat${k.hl ? ' hl' : ''}"><small>${esc(k.label)}</small><b>${esc(k.value)}</b></div>`).join('')}
      </div>
      ${r.round ? '<p class="muted small">Die Linie macht noch kein Schnittholz (keine Spaner/Sägen mit Funktionen). Stämme und Rundholz stimmen trotzdem.</p>' : ''}
      ${mix && mix.parts.length > 1 ? `<section class="anim-grp"><h4>Schnittbilder</h4>
        ${Math.abs(mix.shareSum - 100) > 0.01 ? `<p class="cut-warn">⚠ Die Anteile ergeben ${esc(fmtN(mix.shareSum))} % – gerechnet wird mit ihrem Verhältnis (auf 100 % umgerechnet).</p>` : ''}
        <div class="capa-table-wrap"><table class="capa-table capa-mix">
          <thead><tr><th>Schnittbild</th><th>Anteil</th><th>Stamm</th><th>Ausbeute</th><th>Schnittholz<small>je Stamm</small></th></tr></thead>
          <tbody>${mix.parts.map((x, i) => `<tr><th>${esc(x.name)}</th><td>${esc(fmtN(x.weight * 100, 1))} %</td>
            <td>${esc(fmtN(act[i].length / 1000, 1))} m · Ø ${esc(fmtN(act[i].diaButt))}/${esc(fmtN(act[i].diaTop))}</td>
            <td>${x.round ? '–' : `${esc(fmtN(x.yieldPct, 1))} %`}</td><td>${esc(fmtN(x.mainM3 + x.sideM3, 3))} m³</td></tr>`).join('')}</tbody>
        </table></div></section>` : ''}
      <section class="anim-grp"><h4>Je Stamm${mix && mix.parts.length > 1 ? ' (Durchschnitt)' : ''}</h4>
        <div class="capa-per">
          ${rep.perLog.map((x) => `<span${x.hint ? ` title="${esc(x.hint)}"` : ''}>${esc(x.label)}</span><b>${esc(x.value)}</b>`).join('')}
        </div></section>
      <div class="capa-table-wrap"><table class="capa-table">
        <thead><tr><th></th>${rep.per.map((p) => `<th>${esc(p.label)}<small>${esc(fmtN(p.h, p.h % 1 ? 1 : 0))} h</small></th>`).join('')}</tr></thead>
        <tbody>${rep.rows.map((x) => `<tr><th>${esc(x.label)}<small>${esc(x.unit)}</small></th>${x.values.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <p class="muted small">${esc(rep.note)}</p>
      <div class="capa-pdf-row"><button type="button" class="btn small" data-a="capa-pdf" title="Kapazität als eigenes PDF herunterladen">📄 Kapazität als PDF</button></div>`;
  }

  // ---------- 0.145: 📋 Maschinen – alle Maschinen der Linie mit ihren Funktionen ----------
  let listEl: HTMLElement | null = null, listKey = '';
  let editors: ProcessEditor[] = [];
  /** 0.328: offene Editoren je Maschine – zeigen den gespeicherten Stand, wenn er sich anderswo ändert (3D ziehen, Übertragen, anderes Fenster) */
  let listEds = new Map<string, { ed: ProcessEditor; json: string; el: HTMLElement; mark: () => void }>();
  /** 0.345: Zeilen-Anzeige (Funktionen, Herkunft) je Maschine – auch zugeklappte folgen dem Stand */
  let listMarks: (() => void)[] = [];
  /** 0.345: Liste neu, wenn sich Reihenfolge ODER die Maschine an einer Position (Tauschen) ändert */
  const listSig = () => o.allMachines().map((m) => `${m.uid}|${m.pos}|${o.labelOf(m.uid)}`).join('\n') + `#${lineUids.join()}`;
  function syncEditors() {
    for (const [uid, x] of listEds) {
      const steps = stepsOf(uid), js = stableJson(steps);
      if (js === x.json) continue;
      // nicht unter den Fingern wegziehen, während dort getippt wird
      const act = x.el.ownerDocument.activeElement;
      if (act && x.el.contains(act)) continue;
      x.json = js;
      x.ed.set(steps);
      x.mark();
    }
  }
  /** 0.346 (Basti): Knopf „Maschinen neu laden“ – Linie sofort neu einlesen, Liste und Schnittbild neu aufbauen */
  function reloadMachines() {
    key = ''; listKey = '';
    rebuild();
    if (listEl) drawList();
  }
  function openList() {
    listEl = $('[data-pane=list]');
    drawList();
  }
  function closeList() {
    editors.forEach((e) => e.dispose()); editors = []; listEds = new Map();
    if (listEl) listEl.innerHTML = '';
    listEl = null; listKey = ''; listMarks = [];
  }
  /** 0.182 (Basti): zeigt, welcher Abtransport hier gerade bearbeitet wird (Master oder eigener des gezeigten Schnittbilds) */
  function trHint() {
    const el = listEl?.querySelector<HTMLElement>('[data-tr-hint]');
    if (!el) return;
    const sh = (s.patterns ?? []).find((e) => e.id === s.shown);
    el.hidden = !sh;
    if (!sh) return;
    el.classList.toggle('own', !!sh.ownTransport);
    el.innerHTML = sh.ownTransport
      ? `🚚 Abtransport bearbeiten: <b>eigen für „${esc(sh.name)}“</b><small>Gilt nur für dieses Schnittbild. Der Master bleibt, wie er ist.</small>`
      : `🚚 Abtransport bearbeiten: <b>Master</b><small>Gilt für alle Schnittbilder mit „Master“ (gezeigt wird „${esc(sh.name)}“).</small>`;
  }
  /**
   * 0.194 (Basti): Maschinen-Liste übersichtlich – jede Maschine als Zeile zum Auf-/Zuklappen (in Durchlauf-Reihenfolge, mit Nummer),
   * in der Zeile stehen schon die Funktionen (🚚 = Abtransport). Filter „mit Funktion“ blendet Maschinen ohne Bearbeitung aus.
   * Editor wird erst beim Aufklappen gebaut (bei 30+ Maschinen schneller). Offene Zeilen + Filter merkt sich der Browser.
   */
  const LIST_OPEN_KEY = 'konfigurator.maschinen-offen', LIST_FILTER_KEY = 'konfigurator.maschinen-filter';
  const listOpen = new Set<string>((() => { try { return JSON.parse(lsGet(LIST_OPEN_KEY) ?? '[]') as string[]; } catch { return []; } })());
  let listFilter: 'alle' | 'mit' = lsGet(LIST_FILTER_KEY) === 'alle' ? 'alle' : 'mit';
  const saveOpen = () => lsSet(LIST_OPEN_KEY, JSON.stringify([...listOpen].slice(-60)));
  const stepsOf = (uid: string) => itemProcess(o.ownProcess(uid), o.catalogProcess(uid))?.steps ?? [];
  /** Funktionen kurz für die Zeile: „Vorschnittspaner · 🚚 Abtransport“ */
  function chipsHtml(steps: ProcessStep[]) {
    if (!steps.length) return '<span class="muted small">keine Funktion</span>';
    return steps.map((x) => {
      const k = STEP_KINDS.find((z) => z.id === x.kind);
      return `<span class="mach-chip${x.kind === 'abtransport' ? ' tr' : ''}">${x.kind === 'abtransport' ? '🚚 ' : ''}${esc(x.note || k?.label || x.kind)}</span>`;
    }).join('');
  }
  function drawList() {
    if (!listEl) return;
    editors.forEach((e) => e.dispose()); editors = []; listEds = new Map(); listMarks = [];
    listKey = listSig();
    const ro = o.readOnly();
    // 0.347 (Basti): alle Maschinen nach Positionsnummer – egal wie sie verbunden sind
    // Rundlauf: Maschinen, die der Stamm mehrmals durchfährt, stehen je Durchgang da (eigene Funktionen)
    const all = o.allMachines().flatMap((m) => [m, ...lineUids.filter((k) => k !== m.uid && splitKey(k).uid === m.uid).map((k) => ({ uid: k, pos: m.pos }))]);
    const inLine = new Set(lineUids);
    const allUids = all.map((m) => m.uid);
    const withFn = allUids.filter((uid) => stepsOf(uid).length).length;
    listEl.innerHTML = `
      <p class="muted small">Alle Maschinen der Anlage nach Positionsnummer. Zum Bearbeiten eine Maschine aufklappen.
        Was du hier einstellst, gilt <b>nur für diese Anlage</b>; ohne eigene Werte gilt der Vorschlag aus dem Katalog.
        ${ro ? '<br /><b>Lesemodus:</b> jemand anderes bearbeitet die Anlage gerade.' : ''}</p>
      <p class="anim-tr-hint" data-tr-hint hidden></p>
      <p class="muted small">${routeTaps().length ? 'Stammweg: der <b>Fahrweg</b> des gezeigten Schnittbilds (✂ Schnittbild → 🧭 Fahrweg). Maschinen, die der Stamm mehrmals durchfährt, stehen je Durchgang da – jeder Durchgang hat eigene Funktionen.' : 'Stammweg: ein gerader Weg durch alle Maschinen, der Reihe nach in Förderrichtung – ab dem Einfügepunkt YE der vordersten Maschine. Positionsnummern, Andocken und Anschlusspunkte spielen keine Rolle.'}</p>
      ${allUids.length ? `<div class="mach-tools">
        <div class="anim-seg" role="group" aria-label="Filter">
          <button type="button" data-mach-filter="mit" aria-pressed="${listFilter === 'mit'}">mit Funktion <b>${withFn}</b></button>
          <button type="button" data-mach-filter="alle" aria-pressed="${listFilter === 'alle'}">alle <b>${allUids.length}</b></button>
        </div><span class="spacer"></span>
        <button type="button" class="link small" data-mach-all="1">alle auf</button>
        <button type="button" class="link small" data-mach-all="0">alle zu</button>
        <button type="button" class="btn small ghost" data-mach-reload title="Maschinen der Linie neu einlesen">↻ neu laden</button></div>` : '<p class="muted">Noch keine Maschinen in der Linie.</p>'}
      <div class="mach-list">${all.map(({ uid, pos }) => {
        const steps = stepsOf(uid);
        return `<details class="anim-mach${steps.length ? '' : ' empty'}" data-uid="${esc(uid)}"${listOpen.has(uid) ? ' open' : ''}${listFilter === 'mit' && !steps.length ? ' hidden' : ''}>
        <summary><span class="mach-nr" title="Positionsnummer">${esc(pos)}</span><span class="mach-name"><strong>${esc(labelOf(uid))}</strong><span class="mach-chips" data-chips>${chipsHtml(steps)}</span>${inLine.has(uid) ? '' : '<small class="mach-off" title="Das 3D-Modell dieser Maschine ist noch nicht geladen – sobald es da ist, gehört sie zur Linie">3D lädt noch</small>'}</span>
          <span class="badge" data-src></span></summary>
        <div class="mach-body"><div class="mach-acts">
          <button type="button" class="btn small ghost" data-to-cat title="Diese Funktionen und Maße als neuen Vorschlag für diese Maschine in den Katalog übernehmen (Admin)">⇪ als Katalog-Vorschlag</button>
          <button type="button" class="btn small ghost" data-reset title="Eigene Werte verwerfen, Vorschlag aus dem Katalog nehmen">↺ wie im Katalog</button></div>
        <div data-ed></div></div></details>`;
      }).join('')}</div>
      ${listFilter === 'mit' && withFn < allUids.length ? `<p class="muted small">${allUids.length - withFn} Maschinen ohne Funktion ausgeblendet – „alle“ zeigt sie, z. B. um dort eine Funktion anzulegen.</p>` : ''}`;
    trHint();
    listEl.querySelectorAll<HTMLButtonElement>('[data-mach-filter]').forEach((bt) => bt.addEventListener('click', () => {
      listFilter = bt.dataset.machFilter === 'alle' ? 'alle' : 'mit';
      lsSet(LIST_FILTER_KEY, listFilter);
      drawList();
    }));
    listEl.querySelector<HTMLButtonElement>('[data-mach-reload]')?.addEventListener('click', reloadMachines);
    listEl.querySelectorAll<HTMLButtonElement>('[data-mach-all]').forEach((bt) => bt.addEventListener('click', () => {
      const on = bt.dataset.machAll === '1';
      listEl!.querySelectorAll<HTMLDetailsElement>('.anim-mach').forEach((d) => { if (!d.hidden) d.open = on; });
    }));
    for (const sec of listEl.querySelectorAll<HTMLDetailsElement>('.anim-mach')) {
      const uid = sec.dataset.uid!;
      const badge = sec.querySelector<HTMLElement>('[data-src]')!;
      const chips = sec.querySelector<HTMLElement>('[data-chips]')!;
      const reset = sec.querySelector<HTMLButtonElement>('[data-reset]')!;
      const toCat = sec.querySelector<HTMLButtonElement>('[data-to-cat]')!;
      let ed: ProcessEditor | null = null;
      const mark = () => {
        const own = !!o.ownProcess(uid);
        const steps = stepsOf(uid);
        badge.textContent = own ? 'nur diese Anlage' : steps.length ? 'wie im Katalog' : '';
        badge.hidden = !badge.textContent;
        badge.classList.toggle('warn', own);
        chips.innerHTML = chipsHtml(steps);
        sec.classList.toggle('empty', !steps.length);
        reset.hidden = !own || ro;
        toCat.hidden = !own || ro;
        if (listFilter === 'mit') sec.hidden = !steps.length && !sec.open;
      };
      listMarks.push(mark);
      const build = () => {
        if (ed) return;
        const edEl = sec.querySelector<HTMLElement>('[data-ed]')!;
        ed = mountProcessEditor(edEl, stepsOf(uid), (next, structural) => {
          if (ro) return;
          o.setOwnProcess(uid, cleanProcess({ steps: next }, true), structural);
          const x = listEds.get(uid);
          if (x) x.json = stableJson(stepsOf(uid));
          key = ''; mark();
        }, { maxFromCatalog: true });
        editors.push(ed);
        listEds.set(uid, { ed, json: stableJson(stepsOf(uid)), el: edEl, mark });
        if (ro) sec.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('.mach-body input, .mach-body select, .mach-body button:not([data-reset]):not([data-to-cat]), .mach-body details').forEach((x) => {
          if ('disabled' in x) x.disabled = true; else (x as HTMLElement).inert = true;
        });
      };
      sec.addEventListener('toggle', () => {
        if (sec.open) { listOpen.add(uid); build(); } else listOpen.delete(uid);
        saveOpen();
      });
      if (sec.open) build();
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
        ed?.set(o.catalogProcess(uid)?.steps ?? []);
        key = ''; mark();
      });
      mark();
    }
  }

  // ---------- 0.173: ✂ Schnittbild ----------
  let cutPane: CutPane | null = null;
  const saveSoon = (ms = 800) => {
    clearTimeout(saveTimer);
    unsaved = true;
    saveTimer = window.setTimeout(() => { unsaved = false; saveSim(); }, ms);
  };
  /** 0.322: gleich speichern – zusammen mit den Maschinen in einem Schreibvorgang (kein Zwischenstand für andere Fenster) */
  const saveNow = () => { clearTimeout(saveTimer); unsaved = false; saveSim(); };
  /** 0.175: mindestens ein Schnittbild (das bisherige einzelne wird zum ersten) */
  function ensureEntries() {
    if (s.patterns?.length) return;
    const e = { ...newEntry([], s), ...(s.pattern ? { pattern: s.pattern } : {}) };
    s = { ...s, patterns: [e], shown: e.id };
    delete s.pattern;
  }
  /** 0.179: zeigt die Animation ein Schnittbild mit Master-Abtransport, wird der Abtransport der Linie zum Master */
  function syncMaster() {
    const sh = (s.patterns ?? []).find((e) => e.id === s.shown);
    if (!sh || sh.ownTransport || o.readOnly() || !path) return;
    const cur = transportOf(lineProc);
    if (JSON.stringify(cur) === JSON.stringify(s.transportMaster ?? {})) return;
    s = { ...s, transportMaster: cur };
    saveSoon();
  }
  /** Ziel-Bearbeitung je Position mit dem Master-Abtransport (alle Positionen der Linie) */
  function masterApplied(target: Map<string, ProcessDef>): Map<string, ProcessDef> {
    if (!s.transportMaster) return target;
    const uids = (path?.stations ?? []).map((st) => st.uid);
    const full = new Map(uids.map((u) => [u, target.get(u) ?? lineProc.get(u)]));
    return withTransport(full, uids, s.transportMaster);
  }
  /** jetzige Bearbeitung der Linie (je Position) */
  function lineSnapshot(over?: Map<string, ProcessDef>): Record<string, ProcessDef> {
    const r: Record<string, ProcessDef> = {};
    for (const st of path?.stations ?? []) { const pd = over?.get(st.uid) ?? lineProc.get(st.uid); if (pd) r[st.uid] = pd; }
    return r;
  }
  /** Maschinen auf eine Bearbeitung je Position stellen (nur geänderte) */
  function setMachines(target: Map<string, ProcessDef>) {
    for (const st of path?.stations ?? []) {
      const want = target.get(st.uid);
      if (want && JSON.stringify(want) !== JSON.stringify(lineProc.get(st.uid))) o.setOwnProcess(st.uid, cleanProcess(want, true), true);
    }
  }
  /** Rundlauf: Fahrweg zeichnen – Antippen im 3D hängt das Element an den Weg des gezeigten Schnittbilds */
  let routeOn = false;
  function routeTaps(): string[] { return (s.patterns ?? []).find((e) => e.id === s.shown)?.route ?? []; }
  function showRoute() { o.route?.show(routeOn ? o.route.steps(routeTaps()) : null); }
  function setRouteDrawing(on: boolean) {
    routeOn = on && !!o.route && !o.readOnly();
    o.route?.pick(routeOn ? (uid) => {
      if (o.readOnly() || routeTaps().length >= MAX_ROUTE) return;
      const taps = [...routeTaps(), uid];
      s = { ...s, patterns: (s.patterns ?? []).map((e) => (e.id === s.shown ? { ...e, route: taps } : e)) };
      saveSoon();
      cutPane?.routeChanged();
      showRoute();
    } : null);
    showRoute();
  }
  function openCut() {
    ensureEntries();
    cutPane = mountCutPane({
      el: $('[data-pane=cut]'),
      get: () => ({ s, stations: path?.stations ?? [], proc: lineProc }),
      labelOf,
      allMachines: o.allMachines,
      readOnly: o.readOnly,
      woodFixed: () => lineWood(o.stored().line),
      updateShown(patch) {
        s = { ...s, patterns: (s.patterns ?? []).map((e) => (e.id === s.shown ? { ...e, ...patch } : e)) };
        if (patch.length !== undefined || patch.diaButt !== undefined || patch.diaTop !== undefined) {
          s = { ...s, ...(patch.length !== undefined ? { length: patch.length } : {}), ...(patch.diaButt !== undefined ? { diaButt: patch.diaButt } : {}), ...(patch.diaTop !== undefined ? { diaTop: patch.diaTop } : {}) };
          key = ''; fill();
        }
        if ('route' in patch) showRoute();
        drawCapaResult();
        saveSoon();
      },
      setList(list, shown) {
        const prev = s.shown;
        const sizeChanged = list.length !== (s.patterns ?? []).length;
        if (shown !== prev) {
          // altes Schnittbild merkt sich die Maschinen, das neue bringt seine mit (oder wird jetzt übertragen)
          list = list.map((e) => (e.id === prev ? { ...e, procs: lineSnapshot() } : e));
          const ne = list.find((e) => e.id === shown)!;
          let target = ne.procs ? new Map(Object.entries(ne.procs)) : assignPattern(ne.pattern, path?.stations ?? [], lineProc).procs;
          // 0.179: Schnittbild mit Master → Abtransport vom Master
          if (!ne.ownTransport) target = masterApplied(target);
          if (!o.readOnly()) setMachines(target);
          list = list.map((e) => (e.id === shown ? { ...e, procs: lineSnapshot(target) } : e));
          s = { ...s, patterns: list, shown, length: ne.length, diaButt: ne.diaButt, diaTop: ne.diaTop };
          key = ''; rebuild(); fill();
          cutPane?.reload(true);
        } else {
          // 0.179: gezeigtes Schnittbild von „eigen“ auf Master umgestellt → Maschinen bekommen den Master-Abtransport
          const was = (s.patterns ?? []).find((e) => e.id === shown), now = list.find((e) => e.id === shown);
          s = { ...s, patterns: list, shown };
          if (was?.ownTransport && now && !now.ownTransport && !o.readOnly()) {
            if (s.transportMaster) { setMachines(masterApplied(new Map())); key = ''; rebuild(); }
            else syncMaster();
          }
          if (sizeChanged) cutPane?.reload(true);
        }
        drawCapaResult();
        trHint();
        showRoute();
        if (shown !== prev) saveNow(); else saveSoon();
      },
      reloadLine: reloadMachines,
      route: o.route ? { steps: o.route.steps, drawing: () => routeOn, setDrawing: setRouteDrawing } : undefined,
      apply(procs) {
        for (const [uid, proc] of procs) o.setOwnProcess(uid, cleanProcess(proc, true), true);
        s = { ...s, patterns: (s.patterns ?? []).map((e) => (e.id === s.shown ? { ...e, procs: lineSnapshot(procs) } : e)) };
        saveNow();
        key = ''; rebuild();
      },
    });
  }

  setTab(tab);

  let closed = false;
  function close() {
    setRouteDrawing(false);
    closeList();
    closeCapa();
    cutPane?.dispose(); cutPane = null;
    if (closed) return;
    closed = true;
    clearTimeout(saveTimer);
    if (unsaved) saveSim();
    o.scene.onFrame(null);
    o.scene.setLayerInput(null);
    document.removeEventListener('pointermove', onPlaneMove);
    document.removeEventListener('pointerup', onPlaneUp);
    document.removeEventListener('pointercancel', onPlaneUp);
    document.removeEventListener('pointermove', onXferMove);
    document.removeEventListener('pointerup', onXferUp);
    document.removeEventListener('pointercancel', onXferUp);
    o.scene.follow(null);
    o.scene.setLayer(null);
    o.dock.remove('anim');
    anim.dispose();
    bar.remove(); ctrl.remove(); topGap.remove();
    o.onClose();
  }
  /** 0.322: Stand von außen übernehmen (eigene, noch nicht gespeicherte Änderung geht vor) */
  function syncStored() {
    if (closed) return;
    const st = o.stored();
    const js = stableJson(st.sim);
    // 0.416: Max Holz in den Verkaufs-Infos geändert → Stammlänge überall neu
    const wood = lineWood(st.line);
    if (js === storedJson && wood === storedWood) return;
    storedWood = wood;
    if (unsaved || planeDrag) return;
    storedJson = js;
    s = cleanSim(st.sim, st.line);
    key = ''; fill(); rebuild();
    cutPane?.reload();
    if (capaEl) { closeCapa(); if (tab === 'capa') openCapa(); }
    drawCapaResult();
    trHint();
  }
  return { close, syncStored, flush: () => { if (unsaved) saveNow(); }, capa: () => (path ? capaReport(path.stations, lineProc, s, loopOf) : null),
    ctrlOpen: () => !ctrl.classList.contains('folded'),
    fold: () => { if (!ctrl.classList.contains('folded')) ctrl.querySelector<HTMLElement>('[data-a="fold"]')?.click(); }, togglePlay: () => setPlay(!playing),
    reset: () => { setPlay(false); t = 0; followN = -1; if (goTimes.length) { goTimes = []; sched = schedNow(); } },
    vr: {
      playing: () => playing,
      play: (on) => setPlay(on),
      tempo: () => tempo,
      step: (d) => {
        const i = TEMPOS.indexOf(tempo);
        const next = TEMPOS[Math.max(0, Math.min(TEMPOS.length - 1, (i < 0 ? TEMPOS.indexOf(1) : i) + d))];
        tempo = next;
        ctrl.querySelectorAll<HTMLElement>('[data-tempo-v]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.tempoV) === next)));
      },
      ride: (on) => {
        follow = on; followN = -1; followAt = null;
        ctrl.querySelector('[data-a="follow"]')?.setAttribute('aria-pressed', String(on));
        if (!on) o.scene.follow(null);
      },
      riding: () => follow,
      rideAt: () => (follow ? followAt : null),
      settings: () => (Object.keys(VR_SIM) as VrSimField['k'][]).map((k) => {
        const d = VR_SIM[k], sc = d.unit === 'm' ? 1000 : 1;
        return { k, label: d.label, value: `${(s[k] / sc).toFixed(d.dec).replace('.', ',')} ${d.unit}` };
      }),
      // wie eine Eingabe im Feld: gleiche Prüfung, Speichern und Neuaufbau
      nudge: (k, d) => {
        const inp = bar.querySelector<HTMLInputElement>(`[data-k="${k}"]`);
        if (!inp) return;
        const f = VR_SIM[k], sc = Number(inp.dataset.scale ?? 1);
        const cur = s[k] / sc;
        const next = Math.max(f.min, Math.round((cur + d * f.step) / f.step) * f.step);
        inp.value = String(Number(next.toFixed(f.dec)));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      },
    } };
}
