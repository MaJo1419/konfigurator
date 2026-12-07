/**
 * 0.173 (Basti): Reiter „✂ Schnittbild“ in der Animation – Schnittbild im Querschnitt zeichnen (Hauptware, Seitenbretter,
 * Schnittfuge), Ausbeute live, und mit einem Knopf auf die Bearbeitung der Maschinen der Linie übertragen.
 * Die Rechnung steckt in domain/simulation/cut-pattern.ts, hier nur Eingabe und Anzeige.
 */
import { CAPA_DEFAULTS, capacity, lineSteps } from '@/domain/simulation/capacity';
import { assignPattern, cleanPattern, groupOf, MAX_PATTERNS, minDiameter, newEntry, patternSteps, patternWarnings, pieceSizes, type CutPattern, type OpGroup, type OpKey, type PatBoard, type PatternEntry } from '@/domain/simulation/cut-pattern';
import type { SimSettings } from '@/domain/simulation/flow';
import { area, sections, stepLabel, type ProcessDef, type ProcessStep } from '@/domain/simulation/process';
import { esc } from '@/ui/dom';
import { MAX_ROUTE, passColor, routePasses, type RouteStep } from '@/domain/route';

export interface CutPaneOpts {
  el: HTMLElement;
  /** aktuelle Werte: Einstellungen, Maschinen der Linie (Durchlauf) und ihre Bearbeitung */
  get(): { s: SimSettings; stations: { uid: string; s0: number }[]; proc: Map<string, ProcessDef | undefined> };
  labelOf(uid: string): string;
  /** 0.352 (Basti): alle Maschinen der Anlage nach Positionsnummer – für die Auswahl „erzeugt an“ / „Profiliert an“ */
  allMachines?(): { uid: string; pos: string }[];
  readOnly(): boolean;
  /** 0.416 (Basti): Stammlänge fest aus „Max Holz“ der Verkaufs-Infos; undefined = frei einstellbar */
  woodFixed?(): number | undefined;
  /** 0.175: Schnittbild bzw. Stamm des gezeigten Eintrags ändern (speichern macht der Aufrufer, verzögert) */
  updateShown(patch: Partial<PatternEntry>): void;
  /** 0.175: Liste ändern (dazu, weg, Haken, Anteil, Name) und ggf. anderes Schnittbild zeigen – der Aufrufer stellt dann die Maschinen um */
  setList(list: PatternEntry[], shown: string): void;
  /** neue Bearbeitung je Position übernehmen (nur diese Anlage, rückgängig machbar) */
  apply(procs: Map<string, ProcessDef>): void;
  /** 0.346 (Basti): Knopf „Maschinen neu laden“ – Linie sofort neu einlesen */
  reloadLine?(): void;
  /** Rundlauf (Basti 02.12.2026): Fahrweg – ganzen Weg aus den Wegpunkten rechnen, Antippen im 3D an/aus */
  route?: { steps(taps: string[]): RouteStep[]; drawing(): boolean; setDrawing(on: boolean): void };
}
/** reload(true) = sofort (eigene Aktion), reload() = Stand von außen, wartet bis kein Feld mehr bearbeitet wird */
export interface CutPane { /** Fahrweg geändert (im 3D angetippt) */ routeChanged(): void; refresh(): void; reload(force?: boolean): void; dispose(): void }

const fmt = (v: number, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

export function mountCutPane(o: CutPaneOpts): CutPane {
  const entries = () => o.get().s.patterns ?? [];
  const shownEntry = () => { const s = o.get().s; return (s.patterns ?? []).find((e) => e.id === s.shown) ?? s.patterns?.[0]; };
  let p: CutPattern = cleanPattern(shownEntry()?.pattern);
  let result = '';
  const ro = o.readOnly();

  const numIn = (attrs: string, label: string, unit: string, val: number, tip = '') =>
    `<label class="anim-num"${tip ? ` title="${esc(tip)}"` : ''}><span>${esc(label)}</span><span class="anim-in"><input type="number" inputmode="numeric" ${attrs} value="${val}" ${ro ? 'disabled' : ''} /><em>${esc(unit)}</em></span></label>`;
  const boards = (k: 'lr' | 'tb', list: PatBoard[]) => `
    <div class="cut-boards">${list.length ? list.map((b, i) => `
      <div class="cut-board"><span class="cut-nr" title="${i === 0 ? 'außen' : ''}">${i + 1}${i === 0 && list.length > 1 ? ' außen' : ''}</span>
        ${numIn(`min="5" max="300" step="1" data-b="${k}" data-i="${i}" data-f="t"`, 'Dicke mm', '', b.t)}
        ${numIn(`min="10" max="2000" step="1" data-b="${k}" data-i="${i}" data-f="w"`, k === 'lr' ? 'Höhe mm' : 'Breite mm', '', b.w)}
        ${numIn(`min="1" max="4" step="1" data-b="${k}" data-i="${i}" data-f="n"`, 'Teile', '', b.n ?? 1, `Brett ${k === 'lr' ? 'waagrecht' : 'senkrecht'} schlitzen: in so viele Teile (Schnittfuge geht ab)`)}
        ${boardSel(k, i, b)}
        <button type="button" class="anim-ic" data-del="${k}" data-i="${i}" title="Brett entfernen" aria-label="Brett entfernen" ${ro ? 'disabled' : ''}>✕</button>
        ${slitBlock(k, i, b)}</div>`).join('')
      : '<p class="muted small">Keine Seitenbretter.</p>'}
      <button type="button" class="btn small" data-add="${k}" ${ro || list.length >= 6 ? 'disabled' : ''}>＋ Brett</button></div>`;

  /** 0.307 (Basti): „Erzeugt an“ – Block fest an eine Maschine der Linie, sonst automatisch */
  const KEY_GROUP: Record<OpKey, OpGroup> = { spLR: 'spaner', spTB: 'spaner', prLR: 'profilieren', prTB: 'profilieren', swLR: 'seitenware', swTB: 'seitenware', sU: 'saege', sV: 'saege', turn: 'eindrehen' };
  const GROUP_TXT: Record<OpGroup, string> = { spaner: 'Spaner', profilieren: 'Profilieraggregat', seitenware: 'Seitenwaresäge', saege: 'Säge', eindrehen: 'Eindrehen' };
  /**
   * 0.352 (Basti): Auswahl zeigt alle Maschinen nach Positionsnummer (wie 📋 Maschinen). Wählbar sind die im Stammweg –
   * die anderen stehen ausgegraut da („nicht im Stammweg“), damit man sieht, dass sie fehlen und warum.
   */
  function machineOpts(cur: string, has: (uid: string) => boolean, hasTxt: string): string {
    const { stations } = o.get();
    const inLine = new Set(stations.map((s) => s.uid));
    const all = o.allMachines?.() ?? stations.map((s) => ({ uid: s.uid, pos: '' }));
    const listed = new Set(all.map((m) => m.uid));
    // Maschinen im Stammweg, die (noch) nicht in der Positionsliste stehen, hinten anhängen
    // Rundlauf: „uid#2“ (2. Durchgang) direkt hinter der Maschine
    const extra = stations.filter((s) => !listed.has(s.uid));
    const base = (k: string) => k.replace(/#\d+$/, '');
    const rows = [...all.flatMap((m) => [m, ...extra.filter((s) => base(s.uid) === m.uid).map((s) => ({ uid: s.uid, pos: m.pos }))]),
      ...extra.filter((s) => !listed.has(base(s.uid))).map((s) => ({ uid: s.uid, pos: '' }))];
    return rows.map(({ uid, pos }) => {
      const ok = inLine.has(uid);
      const txt = `${pos ? `${pos} · ` : ''}${o.labelOf(uid)}${ok ? (has(uid) ? ` · hat ${hasTxt}` : '') : ' – 3D lädt noch'}`;
      return `<option value="${esc(uid)}" ${cur === uid ? 'selected' : ''}${ok ? '' : ' disabled'}>${esc(txt)}</option>`;
    }).join('');
  }
  function toSel(k: OpKey, label: string): string {
    const { stations, proc } = o.get();
    const g = KEY_GROUP[k];
    const cur = p.to?.[k] && stations.some((s) => s.uid === p.to![k]) ? p.to[k] : '';
    const opts = machineOpts(cur, (uid) => (proc.get(uid)?.steps ?? []).some((x) => groupOf(x.kind) === g), GROUP_TXT[g]);
    return `<label class="anim-num cut-to" title="An welcher Maschine das passiert. Automatisch = passende Funktion in der Linie suchen. Fest gewählt: fehlt der Maschine die Funktion (${GROUP_TXT[g]}), bekommt sie sie beim Übertragen dazu."><span>${esc(label)}</span>
      <select data-to="${k}" ${ro || !stations.length ? 'disabled' : ''}><option value="">Automatisch</option>${opts}</select></label>`;
  }
  /** 0.308 (Basti): je Brett „profiliert an“ – z. B. Brett 1 an Profilierer 1, Brett 2 an Profilierer 2 */
  function boardSel(k: 'lr' | 'tb', i: number, b: PatBoard): string {
    const { stations, proc } = o.get();
    const cur = b.pr && stations.some((s) => s.uid === b.pr) ? b.pr : '';
    const opts = machineOpts(cur, (uid) => (proc.get(uid)?.steps ?? []).some((x) => x.kind === 'profilieren'), 'Profilieraggregat');
    return `<label class="anim-num cut-to" title="An welchem Profilieraggregat dieses Brett entsteht. Automatisch = passendes Profilieraggregat in der Linie suchen. Fehlt der gewählten Maschine das Profilieraggregat, bekommt sie es beim Übertragen dazu."><span>Profiliert an</span>
      <select data-bat="${k}" data-i="${i}" ${ro || !stations.length ? 'disabled' : ''}><option value="">Automatisch</option>${opts}</select></label>`;
  }
  /** 0.308: ein inneres Brett kann nicht vor einem äußeren profiliert werden */
  function boardOrderWarn(): string[] {
    const { stations } = o.get();
    const idx = (u?: string) => (u ? stations.findIndex((s) => s.uid === u) : -1);
    const out: string[] = [];
    for (const [k, where] of [['lr', 'links/rechts'], ['tb', 'oben/unten']] as const) {
      let max = -1, maxNr = 0;
      p[k].forEach((b, i) => {
        const j = idx(b.pr);
        if (j < 0) return;
        if (j < max) out.push(`Seitenbrett ${where} Nr. ${i + 1} soll an ${o.labelOf(b.pr!)} profiliert werden – das liegt vor dem Profilierer von Brett ${maxNr}. Profiliert wird von außen nach innen.`);
        if (j > max) { max = j; maxNr = i + 1; }
      });
    }
    return out;
  }
  /** 0.365 (Basti): weitere Drehungen – in derselben oder einer weiteren Schleife */
  function turnsHtml(): string {
    const { stations, proc } = o.get();
    const has = (uid: string) => (proc.get(uid)?.steps ?? []).some((x) => x.kind === 'eindrehen');
    const rows = (p.turns ?? []).map((u, i) => `<div class="anim-fields cut-to-row cut-turn-extra"><label class="anim-num cut-to" title="An dieser Maschine wird der Stamm nochmal um 90° um die Längsachse gedreht. Fehlt ihr die Funktion Eindrehen, bekommt sie sie beim Übertragen dazu."><span>Weitere Drehung ${i + 1} an</span>
      <select data-turn-i="${i}" ${ro || !stations.length ? 'disabled' : ''}>${machineOpts(u, has, 'Eindrehen')}</select></label>
      <button type="button" class="btn small ghost" data-turn-del="${i}" ${ro ? 'disabled' : ''} title="Diese Drehung wegnehmen">✕</button></div>`).join('');
    return `${rows}<button type="button" class="btn small ghost cut-turn-add" data-turn-add ${ro || !stations.length || (p.turns?.length ?? 0) >= 8 ? 'disabled' : ''} title="Noch eine Drehung um 90° – z. B. nochmal in derselben Schleife oder in der zweiten Schleife">＋ weitere Drehung</button>`;
  }
  const toRow = (items: [OpKey, string][]) => items.length ? `<div class="anim-fields cut-to-row">${items.map(([k, l]) => toSel(k, l)).join('')}</div>` : '';

  /** 0.177 (Basti): geschlitztes Seitenbrett – Teile gleich breit oder eigene Breite je Teil (das letzte bekommt den Rest) */
  function slitBlock(k: 'lr' | 'tb', i: number, b: PatBoard): string {
    const n = b.n ?? 1;
    if (n < 2) return '';
    const all = pieceSizes(b.w, n, p.kerf, b.ns);
    const what = k === 'lr' ? 'Höhe je Teil (von unten)' : 'Breite je Teil (von links)';
    return `<div class="cut-sizes cut-board-sizes">
      <label class="anim-sw"><input type="checkbox" role="switch" data-bown="${k}" data-i="${i}" ${b.ns ? 'checked' : ''} ${ro ? 'disabled' : ''} /><i aria-hidden="true"></i><span>${what}: ${b.ns ? 'eigene Maße' : `gleich, je ${fmt(all[0], 1)} mm`}</span></label>
      ${b.ns ? `<div class="cut-size-row">${all.map((z, j) => j < n - 1
        ? numIn(`min="5" max="2000" step="1" data-bs="${k}" data-i="${i}" data-j="${j}"`, `Teil ${j + 1}`, 'mm', z)
        : `<div class="anim-num"><span>Teil ${j + 1} (Rest)</span><b class="cut-piece${z < 5 ? ' bad' : ''}" data-brest="${k}-${i}">${fmt(z, 1)} mm</b></div>`).join('')}</div>` : ''}
    </div>`;
  }

  /** 0.174: Maß je Teil – gleich groß oder eigene Maße (das letzte Teil bekommt den Rest) */
  const sizesBlock = (ax: 'u' | 'v') => {
    const n = ax === 'u' ? p.nu : p.nv;
    if (n < 2) return '';
    const own = ax === 'u' ? p.su : p.sv;
    const all = pieceSizes(ax === 'u' ? p.w : p.h, n, p.kerf, own);
    const what = ax === 'u' ? 'Breite je Teil (von links)' : 'Höhe je Teil (von unten)';
    return `<div class="cut-sizes">
      <label class="anim-sw"><input type="checkbox" role="switch" data-own="${ax}" ${own ? 'checked' : ''} ${ro ? 'disabled' : ''} /><i aria-hidden="true"></i><span>${what}: ${own ? 'eigene Maße' : `gleich, je ${fmt(all[0], 1)} mm`}</span></label>
      ${own ? `<div class="cut-size-row">${all.map((z, i) => i < n - 1
        ? numIn(`min="5" max="2000" step="1" data-s="${ax}" data-i="${i}"`, `Teil ${i + 1}`, 'mm', z)
        : `<div class="anim-num"><span>Teil ${i + 1} (Rest)</span><b class="cut-piece${z < 5 ? ' bad' : ''}" data-rest="${ax}">${fmt(z, 1)} mm</b></div>`).join('')}</div>` : ''}
    </div>`;
  };

  /** Rundlauf: Fahrweg des gezeigten Schnittbilds – angetippte Elemente, Lücken füllt die Wegsuche */
  function routeHtml(): string {
    const r = o.route;
    const sh = shownEntry();
    if (!r || !sh) return '';
    const taps = sh.route ?? [];
    const steps = r.steps(taps);
    const n = routePasses(steps), on = r.drawing();
    const short = (uid: string) => o.labelOf(uid).split(' · ')[0];
    const others = entries().filter((e) => e.id !== sh.id && e.route?.length);
    const head = !steps.length
      ? `<p class="muted small">${on ? '<b>Jetzt im 3D die Elemente der Reihe nach antippen</b> – Anfang zuerst. Was dazwischen liegt, ergänzt sich über die Verbindungen.' : 'Kein eigener Weg: der Stamm fährt gerade durch die Linie (Standard). Für Rundlauf oder Abzweig den Weg zeichnen.'}</p>`
      : `<p class="small">${steps.length} Elemente · <b>${n} ${n === 1 ? 'Durchgang' : 'Durchgänge'}</b>${on ? ' · <b>weiter antippen</b>' : ''}</p>
        <div class="route-legend">${Array.from({ length: n }, (_, i) => `<span><i style="background:${passColor(i + 1)}"></i>Durchgang ${i + 1}</span>`).join('')}</div>
        <ol class="route-steps">${steps.map((st) => `<li class="${st.tap ? 'tap' : ''}${st.jump ? ' jump' : ''}" style="--c:${passColor(st.pass)}" title="${esc(o.labelOf(st.uid))} · Durchgang ${st.pass}${st.tap ? ' · angetippt' : ''}${st.jump ? ' · keine Verbindung gefunden – springt' : ''}">${st.jump ? '⚠ ' : ''}${esc(short(st.uid))}</li>`).join('')}</ol>
        ${steps.some((st) => st.jump) ? '<p class="cut-warn small">⚠ Zu einem Element gibt es keine Verbindung (nicht angedockt) – der Weg springt dorthin.</p>' : ''}`;
    return `<section class="anim-grp cut-route${on ? ' drawing' : ''}" data-route-box><h4>🧭 Fahrweg für „${esc(sh.name)}“</h4>
      ${head}
      <div class="route-btns">
        <button type="button" class="btn small ${on ? 'accent' : ''}" data-route="draw" ${ro ? 'disabled' : ''} title="${on ? 'Antippen beenden' : 'Im 3D die Elemente antippen, über die der Stamm fährt. Ein Element nochmal antippen = nochmal durch den Kreis'}">${on ? '✓ Fertig' : taps.length ? '🧭 Weiter zeichnen' : '🧭 Fahrweg zeichnen'}</button>
        <button type="button" class="btn small ghost" data-route="undo" ${ro || !taps.length ? 'disabled' : ''} title="Zuletzt angetippten Punkt wegnehmen">↶ Letzten Punkt weg</button>
        <button type="button" class="btn small ghost" data-route="clear" ${ro || !taps.length ? 'disabled' : ''} title="Weg löschen – dann fährt der Stamm wieder gerade durch">✕ Weg löschen</button>
        ${others.length ? `<label class="anim-num route-copy"><span>Übernehmen von</span><select data-route-copy ${ro ? 'disabled' : ''}><option value="">–</option>${others.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label>` : ''}
      </div>
      ${taps.length >= MAX_ROUTE ? `<p class="cut-warn small">Höchstens ${MAX_ROUTE} Punkte.</p>` : ''}
    </section>`;
  }
  function drawRoute() {
    const box = o.el.querySelector<HTMLElement>('[data-route-box]');
    if (box) box.outerHTML = routeHtml();
  }
  function setRoute(taps: string[] | undefined) {
    o.updateShown({ route: taps?.length ? taps.slice(0, MAX_ROUTE) : undefined });
    drawRoute();
  }

  /** 0.175: bis zu 8 Schnittbilder – zeigen (Animation), rechnen (Kapazität), Anteil */
  function listHtml(): string {
    const list = entries(), sh = shownEntry();
    const on = list.filter((e) => e.on);
    const sum = on.reduce((a, e) => a + e.share, 0);
    return `<section class="anim-grp cut-list"><h4>Schnittbilder</h4>
      <div class="cut-list-head muted small"><span title="Dieses zeigt die Animation">▶</span><span title="In die Kapazität rechnen">Σ</span><span>Name</span><span>Anteil</span><span title="Abtransport der Bretter: Master = gleicher für alle Schnittbilder, eigen = nur für dieses">Abtransport</span><span></span></div>
      ${list.map((e) => `<div class="cut-entry${e.id === sh?.id ? ' on' : ''}" data-entry="${esc(e.id)}">
        <input type="radio" name="cut-shown" data-shown title="Dieses Schnittbild zeigt die Animation – die Maschinen werden darauf eingestellt" ${e.id === sh?.id ? 'checked' : ''} ${ro ? 'disabled' : ''} />
        <input type="checkbox" data-on title="In die Kapazität rechnen" ${e.on ? 'checked' : ''} ${ro ? 'disabled' : ''} />
        <input type="text" class="cut-name" data-name maxlength="40" value="${esc(e.name)}" ${ro ? 'disabled' : ''} />
        <span class="anim-in cut-share"><input type="number" inputmode="numeric" min="0" max="100" step="1" data-share value="${e.share}" ${ro || !e.on ? 'disabled' : ''} /><em>%</em></span>
        <button type="button" class="cut-tr${e.ownTransport ? ' own' : ''}" data-tr ${ro ? 'disabled' : ''} title="${e.ownTransport
          ? 'Eigener Abtransport nur für dieses Schnittbild. Klicken = wieder den Master nehmen'
          : 'Master: gleicher Abtransport für alle Schnittbilder mit „Master“. Klicken = eigenen Abtransport für dieses Schnittbild'}">🚚 ${e.ownTransport ? 'eigen' : 'Master'}</button>
        <span class="cut-entry-btns"><button type="button" class="anim-ic" data-copy title="Kopieren" aria-label="Kopieren" ${ro || list.length >= MAX_PATTERNS ? 'disabled' : ''}>⧉</button>
        <button type="button" class="anim-ic" data-remove title="Löschen" aria-label="Löschen" ${ro || list.length <= 1 ? 'disabled' : ''}>✕</button></span>
      </div>`).join('')}
      <div class="cut-list-foot"><button type="button" class="btn small" data-new ${ro || list.length >= MAX_PATTERNS ? 'disabled' : ''}>＋ Schnittbild</button>
        <span class="${on.length && Math.abs(sum - 100) > 0.01 ? 'cut-sum bad' : 'cut-sum'}" data-sum>Summe ${fmt(sum)} %${on.length && Math.abs(sum - 100) > 0.01 ? ' – wird auf 100 % umgerechnet' : ''}</span></div>
    </section>`;
  }

  /** 0.346: Maschinen der Linie (Reihenfolge, Name, Funktionen) – ändert sich das, werden die Auswahlfelder „erzeugt an“ neu gebaut */
  const lineSig = () => {
    const { stations, proc } = o.get();
    return stations.map((st) => `${st.uid}|${o.labelOf(st.uid)}|${(proc.get(st.uid)?.steps ?? []).map((x) => x.kind).join(',')}`).join('\n')
      + '#' + (o.allMachines?.() ?? []).map((m) => `${m.uid}|${m.pos}|${o.labelOf(m.uid)}`).join('\n');
  };
  let drawnSig = '';
  function draw() {
    drawnSig = lineSig();
    const sh = shownEntry();
    o.el.innerHTML = `${listHtml()}
      <div class="cut-left">
        <div class="cut-view" data-view></div>
        <div class="capa-kpis" data-kpis></div>
        <div class="cut-warns" data-warn></div>
      </div>
      <div class="cut-right">
      <div class="cut-reload"><span class="muted small">${o.get().stations.length} Maschinen in der Linie</span>
        <button type="button" class="btn small ghost" data-reload-line title="Maschinen der Linie neu einlesen (Auswahl „erzeugt an“ / „Profiliert an“)">↻ Maschinen neu laden</button></div>
      ${sh ? `<section class="anim-grp"><h4>Stamm für „${esc(sh.name)}“</h4><div class="anim-fields">
        ${o.woodFixed?.() !== undefined
          ? `<label class="anim-num" title="Kommt aus den Verkaufs-Infos (Max Holz) und gilt für alle Schnittbilder. Ändern in den Verkaufs-Infos."><span>Länge (Max Holz)</span><span class="anim-in"><input type="number" value="${Math.round(sh.length / 100) / 10}" disabled /><em>m</em></span></label>`
          : numIn(`min="0.5" max="30" step="0.1" data-log="length" data-scale="1000"`, 'Länge', 'm', Math.round(sh.length / 100) / 10)}
        ${numIn('min="50" max="2000" step="1" data-log="diaButt"', 'Ø Stockende', 'mm', sh.diaButt)}
        ${numIn('min="50" max="2000" step="1" data-log="diaTop"', 'Ø Zopf', 'mm', sh.diaTop)}
      </div></section>` : ''}
      ${routeHtml()}
      <section class="anim-grp"><h4>Hauptware</h4><div class="anim-fields">
        ${numIn('min="10" max="2000" step="1" data-pk="w"', 'Breite', 'mm', p.w)}
        ${numIn('min="10" max="2000" step="1" data-pk="h"', 'Höhe', 'mm', p.h)}
        ${numIn('min="1" max="20" step="1" data-pk="nu"', 'Teile in der Breite', 'Stück', p.nu, 'Nachschnittsäge: Hauptware senkrecht auftrennen')}
        ${numIn('min="1" max="20" step="1" data-pk="nv"', 'Teile in der Höhe', 'Stück', p.nv, 'Horizontalkreissäge: Hauptware waagrecht auftrennen')}
        ${numIn('min="0" max="50" step="0.5" data-pk="kerf"', 'Schnittfuge', 'mm', p.kerf, 'Gilt für alle Sägen der Linie')}
      </div>
      ${sizesBlock('u')}${sizesBlock('v')}
      ${toRow([['spLR', 'Breite · erzeugt an'], ['spTB', 'Höhe · erzeugt an'], ...(p.nu > 1 ? [['sU', `Auftrennen in ${p.nu} Teile (senkrecht) · erzeugt an`] as [OpKey, string]] : []), ...(p.nv > 1 ? [['sV', `Auftrennen in ${p.nv} Teile (waagrecht) · erzeugt an`] as [OpKey, string]] : [])])}
      ${toRow([['turn', 'Gedreht an (90° um die Längsachse)']])}
      ${turnsHtml()}
      <p class="muted small cut-turn-hint">Gedreht: zwischen den beiden Seiten wird der Stamm um 90° gedreht – dann spant z. B. derselbe Spaner im 2. Durchgang wieder links/rechts. Automatisch = nur, wenn eine Maschine „Eindrehen“ kann. Noch mal drehen (gleiche oder zweite Schleife): „＋ weitere Drehung“.</p>
      ${p.nv > 1 && p.nu > 2 ? `<label class="anim-num cut-hn" title="Horizontalkreissäge: nur die äußeren Teile je Seite waagrecht schlitzen"><span>Waagrecht schlitzen</span>
        <select data-hn ${ro ? 'disabled' : ''}>${[0, 1, 2, 3, 4].filter((n) => n * 2 < p.nu).map((n) => `<option value="${n}" ${(p.hN ?? 0) === n ? 'selected' : ''}>${n ? `nur äußere ${n} je Seite` : 'komplett'}</option>`).join('')}</select></label>` : ''}
      </section>
      <section class="anim-grp"><h4>Seitenbretter links/rechts</h4><p class="muted small">Von außen nach innen, je Seite gleich.</p>${boards('lr', p.lr)}${p.lr.length ? toRow([['swLR', 'Alle Bretter links/rechts abgetrennt an']]) : ''}</section>
      <section class="anim-grp"><h4>Seitenbretter oben/unten</h4>${boards('tb', p.tb)}${p.tb.length ? toRow([['swTB', 'Alle Bretter oben/unten abgetrennt an']]) : ''}</section>
      <button type="button" class="btn accent cut-apply" data-apply ${ro ? 'disabled' : ''}>⇣ Auf die Linie übertragen</button>
      ${ro ? '<p class="muted small"><b>Lesemodus:</b> jemand anderes bearbeitet die Anlage gerade.</p>' : ''}
      <div class="cut-result" data-result>${result}</div>
      </div>`;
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
    const warn: string[] = [...patternWarnings(p), ...boardOrderWarn()];
    // 0.197 (Basti): braucht das Schnittbild mehr, als eine Maschine der Linie kann?
    if (stations.length) for (const x of assignPattern(p, stations, proc).over) warn.push(`${o.labelOf(x.uid)} (${x.label}): ${x.text}.`);
    const need = minDiameter(p);
    if (need > dMid + 0.5) warn.push(`Das Schnittbild braucht Ø ${fmt(need)} mm ohne Baumkante – der Stamm hat in der Mitte nur Ø ${fmt(dMid)} mm. Die Teile außen bekommen Baumkante oder fallen weg.`);
    else if (need > s.diaTop + 0.5) warn.push(`Am Zopf (Ø ${fmt(s.diaTop)} mm) gibt es Baumkante – ohne braucht es Ø ${fmt(need)} mm.`);
    const w = o.el.querySelector<HTMLElement>('[data-warn]');
    if (w) w.innerHTML = warn.map((x) => `<p class="cut-warn">⚠ ${esc(x)}</p>`).join('');
    for (const ax of ['u', 'v'] as const) {
      const el = o.el.querySelector<HTMLElement>(`[data-rest="${ax}"]`);
      if (!el) continue;
      const z = pieceSizes(ax === 'u' ? p.w : p.h, ax === 'u' ? p.nu : p.nv, p.kerf, ax === 'u' ? p.su : p.sv).at(-1)!;
      el.textContent = `${fmt(z, 1)} mm`; el.classList.toggle('bad', z < 5);
    }
    // 0.177: Rest der geschlitzten Seitenbretter
    for (const k of ['lr', 'tb'] as const) p[k].forEach((b, i) => {
      const el = o.el.querySelector<HTMLElement>(`[data-brest="${k}-${i}"]`);
      if (!el || !b.n) return;
      const z = pieceSizes(b.w, b.n, p.kerf, b.ns).at(-1)!;
      el.textContent = `${fmt(z, 1)} mm`; el.classList.toggle('bad', z < 5);
    });
  }

  function changed(full: boolean) {
    p = cleanPattern(p);
    o.updateShown({ pattern: p });
    if (full) draw(); else drawLive();
  }

  o.el.oninput = (e) => {
    const el = e.target as HTMLInputElement;
    const raw = el.value.trim().replace(',', '.');
    if (raw === '' || !Number.isFinite(Number(raw))) return;
    const v = Number(raw);
    if (el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT') return;
    const row = el.closest<HTMLElement>('[data-entry]');
    if (row) {
      const list = entries().map((x) => (x.id === row.dataset.entry ? { ...x } : x));
      const e = list.find((x) => x.id === row.dataset.entry)!;
      if (el.matches('[data-name]')) { e.name = el.value.slice(0, 40) || e.name; o.setList(list, o.get().s.shown ?? e.id); return; }
      if (el.matches('[data-share]')) {
        const v = Number(el.value.replace(',', '.'));
        if (!Number.isFinite(v)) return;
        e.share = Math.min(100, Math.max(0, v));
        o.setList(list, o.get().s.shown ?? e.id);
        const sumEl = o.el.querySelector<HTMLElement>('[data-sum]');
        if (sumEl) { const on = list.filter((x) => x.on); const sum = on.reduce((a, x) => a + x.share, 0); const bad = on.length > 0 && Math.abs(sum - 100) > 0.01;
          sumEl.textContent = `Summe ${fmt(sum)} %${bad ? ' – wird auf 100 % umgerechnet' : ''}`; sumEl.classList.toggle('bad', bad); }
        return;
      }
      return;
    }
    if (el.dataset.log) {
      const v = Number(el.value.replace(',', '.')) * Number(el.dataset.scale ?? 1);
      if (!Number.isFinite(v) || v <= 0) return;
      o.updateShown({ [el.dataset.log]: v } as Partial<PatternEntry>);
      drawLive();
      return;
    }
    if (el.dataset.pk) (p as unknown as Record<string, number>)[el.dataset.pk] = v;
    else if (el.dataset.b) {
      const b = p[el.dataset.b as 'lr' | 'tb'][Number(el.dataset.i)];
      if (!b) return;
      b[el.dataset.f as 't' | 'w' | 'n'] = v;
      // 0.177: Teilezahl geändert → eigene Breiten neu gleich verteilen
      if (el.dataset.f === 'n' && b.ns) { const n = Math.round(Math.min(4, Math.max(1, v))); if (n > 1) b.ns = pieceSizes(b.w, n, p.kerf).slice(0, n - 1).map((z) => Math.round(z)); else delete b.ns; }
    }
    else if (el.dataset.bs) { const b = p[el.dataset.bs as 'lr' | 'tb'][Number(el.dataset.i)]; if (!b?.ns) return; b.ns = [...b.ns]; b.ns[Number(el.dataset.j)] = v; }
    else if (el.dataset.s) { const k = el.dataset.s === 'u' ? 'su' : 'sv'; const arr = [...(p[k] ?? [])]; arr[Number(el.dataset.i)] = v; p[k] = arr; }
    else return;
    changed(false);
  };
  // beim Verlassen des Felds die bereinigten Werte zeigen
  o.el.onchange = (e) => {
    const el = e.target as HTMLInputElement;
    const row = el.closest<HTMLElement>('[data-entry]');
    if (row) {
      const id = row.dataset.entry!;
      if (el.matches('[data-shown]')) { o.setList(entries(), id); return; } // Aufrufer stellt um und ruft reload()
      if (el.matches('[data-on]')) { o.setList(entries().map((x) => (x.id === id ? { ...x, on: el.checked } : x)), o.get().s.shown ?? id); draw(); return; }
      draw();
      return;
    }
    if (el.dataset.log) { draw(); return; }
    if (el.dataset.own) {
      const k = el.dataset.own === 'u' ? 'su' : 'sv';
      const n = el.dataset.own === 'u' ? p.nu : p.nv;
      if (el.checked) p[k] = pieceSizes(el.dataset.own === 'u' ? p.w : p.h, n, p.kerf).slice(0, n - 1).map((z) => Math.round(z));
      else delete p[k];
      changed(true);
      return;
    }
    if (el.dataset.bown) {
      const b = p[el.dataset.bown as 'lr' | 'tb'][Number(el.dataset.i)];
      if (!b) return;
      if (el.checked && (b.n ?? 1) > 1) b.ns = pieceSizes(b.w, b.n!, p.kerf).slice(0, b.n! - 1).map((z) => Math.round(z));
      else delete b.ns;
      changed(true);
      return;
    }
    if (el.dataset.bat) {
      const b = p[el.dataset.bat as 'lr' | 'tb'][Number(el.dataset.i)];
      if (!b) return;
      if (el.value) b.pr = el.value; else delete b.pr;
      changed(false);
      return;
    }
    if (el.dataset.turnI !== undefined) {
      const turns = [...(p.turns ?? [])];
      turns[Number(el.dataset.turnI)] = el.value;
      p.turns = turns;
      changed(false);
      return;
    }
    if (el.dataset.to) {
      const to = { ...(p.to ?? {}) };
      if (el.value) to[el.dataset.to as OpKey] = el.value; else delete to[el.dataset.to as OpKey];
      p.to = Object.keys(to).length ? to : undefined;
      changed(false);
      return;
    }
    if (el.matches('[data-route-copy]')) {
      const from = entries().find((x) => x.id === (el as unknown as HTMLSelectElement).value);
      if (from?.route) setRoute([...from.route]);
      return;
    }
    if (el.matches('[data-hn]')) { p.hN = Number(el.value) || undefined; changed(true); return; }
    // Anzahl geändert: eigene Maße passen nicht mehr → neu gleich verteilen
    if (el.dataset.pk === 'nu' && p.su && p.su.length !== p.nu - 1) p.su = p.nu > 1 ? pieceSizes(p.w, p.nu, p.kerf).slice(0, p.nu - 1).map((z) => Math.round(z)) : undefined;
    if (el.dataset.pk === 'nv' && p.sv && p.sv.length !== p.nv - 1) p.sv = p.nv > 1 ? pieceSizes(p.h, p.nv, p.kerf).slice(0, p.nv - 1).map((z) => Math.round(z)) : undefined;
    if (el.matches('input')) changed(true);
  };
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
    } else if (t.closest('[data-turn-add]')) {
      // Vorschlag: erste Maschine im Stammweg, die noch keine Drehung hat
      const { stations } = o.get();
      const used = new Set([p.to?.turn, ...(p.turns ?? [])]);
      const pick = stations.find((s) => !used.has(s.uid)) ?? stations[0];
      if (!pick) return;
      p.turns = [...(p.turns ?? []), pick.uid];
      changed(true);
    } else if (t.closest('[data-turn-del]')) {
      p.turns = (p.turns ?? []).filter((_, i) => i !== Number(t.closest<HTMLElement>('[data-turn-del]')!.dataset.turnDel));
      changed(true);
    } else if (t.closest('[data-route]')) {
      const what = t.closest<HTMLElement>('[data-route]')!.dataset.route;
      const taps = shownEntry()?.route ?? [];
      if (what === 'draw') { o.route?.setDrawing(!o.route.drawing()); drawRoute(); }
      else if (what === 'undo') setRoute(taps.slice(0, -1));
      else if (what === 'clear') setRoute(undefined);
    } else if (t.closest('[data-apply]')) apply();
    else if (t.closest('[data-reload-line]')) { o.reloadLine?.(); draw(); }
    else if (t.closest('[data-tr]')) {
      // 0.179: Abtransport Master ↔ eigen
      const id = t.closest<HTMLElement>('[data-entry]')?.dataset.entry;
      o.setList(entries().map((x) => {
        if (x.id !== id) return x;
        const { ownTransport, ...rest } = x;
        return ownTransport ? rest : { ...rest, ownTransport: true };
      }), o.get().s.shown ?? id!);
      draw();
    }
    else if (t.closest('[data-new]') || t.closest('[data-copy]')) {
      const list = entries();
      if (list.length >= MAX_PATTERNS) return;
      const s = o.get().s;
      const src = t.closest('[data-copy]') ? list.find((x) => x.id === t.closest<HTMLElement>('[data-entry]')?.dataset.entry) : undefined;
      const e = newEntry(list, s, src);
      // neues Schnittbild gleich zeigen und bearbeiten
      o.setList([...list, e], e.id);
    } else if (t.closest('[data-remove]')) {
      const id = t.closest<HTMLElement>('[data-entry]')?.dataset.entry;
      const list = entries();
      const e = list.find((x) => x.id === id);
      if (!e || list.length <= 1 || !confirmRemove(e.name, o.el)) return;
      const rest = list.filter((x) => x.id !== id);
      o.setList(rest, o.get().s.shown === id ? rest[0].id : o.get().s.shown ?? rest[0].id);
    }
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
        <p class="muted small">Beim Block „erzeugt an“ bzw. beim Brett „Profiliert an“ eine Maschine wählen (sie bekommt die Funktion dann dazu) oder im Reiter 📋 Maschinen die Funktion hinzufügen und nochmal übertragen.</p>` : ''}
      ${r.over.length ? `<h5 class="warn">⚠ Mehr als die Maschine kann</h5><ul>${r.over.map((x) => li(x.uid, `${x.label}: ${x.text}`)).join('')}</ul>
        <p class="muted small">Trotzdem eingestellt. Schnittbild anpassen oder eine Maschine wählen, die das kann.</p>` : ''}
      ${r.removed.length ? `<h5>Entfernt – braucht das Schnittbild nicht</h5><ul>${r.removed.map((d) => li(d.uid, stepLabel(d.kind))).join('')}</ul>` : ''}
      ${!r.missing.length && !r.over.length ? '<p class="cut-ok">Die Linie schneidet jetzt dieses Schnittbild.</p>' : ''}
      <p class="muted small">Gilt nur für diese Anlage. Rückgängig mit ↶ bzw. Strg+Z.</p>`;
    draw();
  }

  draw();
  /**
   * 0.354 (Basti „das Feld schließt sich immer“): solange in einem Auswahl-/Eingabefeld gewählt oder getippt wird,
   * nichts neu zeichnen – auch nicht, wenn der gespeicherte Stand zurückkommt. Erst beim Verlassen des Felds nachholen.
   */
  const busy = () => { const act = o.el.ownerDocument.activeElement; return !!act && o.el.contains(act) && act.matches('input, select, textarea'); };
  let pending: 'draw' | 'reload' | null = null;
  const doReload = () => { p = cleanPattern(shownEntry()?.pattern); result = ''; draw(); };
  const onLeave = (e: FocusEvent) => {
    if (!pending || (e.relatedTarget instanceof Node && o.el.contains(e.relatedTarget) && (e.relatedTarget as Element).matches?.('input, select, textarea'))) return;
    const what = pending; pending = null;
    // nach dem Wechsel kurz warten, damit ein Klick auf einen Knopf noch ankommt
    setTimeout(() => { if (busy()) { pending = what; return; } if (what === 'reload') doReload(); else draw(); }, 0);
  };
  o.el.addEventListener('focusout', onLeave);
  return {
    routeChanged: drawRoute,
    refresh: () => {
      // 0.346 (Basti): Linie geändert (getauscht, eingefügt …) → Auswahlfelder neu, aber nicht während dort gerade gewählt/getippt wird
      if (lineSig() === drawnSig) { drawLive(); return; }
      if (busy()) { pending = pending ?? 'draw'; drawLive(); return; }
      draw();
    },
    reload: (force?: boolean) => { if (!force && busy()) { pending = 'reload'; return; } pending = null; doReload(); },
    dispose: () => { o.el.removeEventListener('focusout', onLeave); o.el.oninput = null; o.el.onchange = null; o.el.onclick = null; o.el.innerHTML = ''; },
  };
}

/** Löschen nur nach Rückfrage (Schnittbild mit seinen Maschinen-Einstellungen ist weg) */
/** 0.299: im Fenster fragen, in dem die Karte gerade liegt (auch abgedockt) */
const confirmRemove = (name: string, el: HTMLElement) => (el.ownerDocument.defaultView ?? window).confirm(`Schnittbild „${name}“ löschen?`);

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
    const txt = `${fmt(w)}×${fmt(h)}`;
    // Schrift passt in das Teil, sonst kleiner oder gar nicht
    const f = Math.min(fs, (w * 0.9) / (txt.length * 0.6), h * 0.5);
    if (f < fs * 0.45) return '';
    const cu = (Math.max(...us) + Math.min(...us)) / 2, cv = (Math.max(...vs) + Math.min(...vs)) / 2;
    return `<text x="${cu.toFixed(1)}" y="${(-cv).toFixed(1)}" font-size="${f.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${txt}</text>`;
  }).join('');
  return `<svg viewBox="${-R} ${-R} ${2 * R} ${2 * R}" role="img" aria-label="Schnittbild im Querschnitt">
    <circle r="${dMid / 2}" class="cut-log" />
    <circle r="${dTop / 2}" class="cut-top" vector-effect="non-scaling-stroke" />
    ${pieces.filter((x) => area(x.pts) > 1).map((x) => `<polygon points="${poly(x.pts)}" class="${x.kind === 'side' ? 'cut-side' : 'cut-main'}" vector-effect="non-scaling-stroke" />`).join('')}
    ${labels}
  </svg>
  <div class="cut-legend"><span><i class="cut-sw main"></i>Hauptware</span><span><i class="cut-sw side"></i>Seitenware</span><span><i class="cut-sw log"></i>Ø Mitte ${fmt(dMid)}</span><span><i class="cut-sw top"></i>Ø Zopf ${fmt(dTop)}</span></div>`;
}
