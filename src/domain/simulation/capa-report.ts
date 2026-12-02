/**
 * 0.190 (Basti): Kapazität als fertiger Bericht – dieselben Zahlen wie im Reiter 📊 Kapazität, für das Angebot
 * und als eigenes PDF. Rechnet nur, zeichnet nichts.
 */
import type { SimSettings } from './flow';
import { area, sections, type Piece, type ProcessDef, type ProcessStep } from './process';
import { capacity, capacityMix, cleanCapa, lineSteps, periods, type CapaResult, type CapaTimes, type MixResult } from './capacity';
import { assignPattern, type PatternEntry } from './cut-pattern';
import type { LoopSchedule } from './schedule';

export interface CapaReport {
  r: CapaResult;
  mix: MixResult | null;
  /** aktive Schnittbilder (mit Stammwerten), leer = Linie wie eingestellt */
  act: { name: string; length: number; diaButt: number; diaTop: number }[];
  tm: CapaTimes;
  sim: SimSettings;
  per: { k: string; label: string; h: number }[];
  /** Tabelle: Zeile je Menge, Spalte je Zeitraum (fertig formatiert) */
  rows: { label: string; unit: string; values: string[] }[];
  /** Kennzahlen oben */
  kpis: { label: string; value: string; hl?: boolean }[];
  /** je Stamm */
  perLog: { label: string; value: string; hint?: string }[];
  /** Grundlage der Rechnung (ein Satz) */
  note: string;
  /** 0.196 (Basti): Schnittbilder fürs PDF – Querschnitt am mittleren Ø, Anteil und Ausbeute je Schnittbild */
  cuts: CapaCut[];
  /** 0.196: alle Schnittbilder zusammen nach Anteil (nur bei mehr als einem) */
  total: { mainM3: number; sideM3: number; logM3: number; yieldPct: number; mainN: number; sideN: number } | null;
}

export interface CapaCut {
  name: string;
  /** Anteil an den Stämmen in % (auf 100 % umgerechnet) */
  sharePct: number;
  length: number;
  diaButt: number;
  diaTop: number;
  /** mittlerer Durchmesser – an dem wird gerechnet und gezeichnet */
  dMid: number;
  /** Teile im Querschnitt nach der letzten Bearbeitung (leer = noch rund) */
  pieces: Piece[];
  r: CapaResult;
}

/** Querschnitt nach der Bearbeitung (wie in der Kapazität: ohne Abtransport) */
export function cutPieces(steps: ProcessStep[], dMid: number): Piece[] {
  const last = sections(steps.filter((x) => x.kind !== 'abtransport'), dMid).at(-1)!;
  return last.round ? [] : last.pieces.filter((p) => area(p.pts) > 1);
}

/**
 * 0.191 (Basti): Zahlen eindeutig – Komma = Dezimal, Tausender mit schmalem Leerzeichen (geschütztes Leerzeichen, DIN 1333) statt Punkt,
 * sonst liest man „1.383“ leicht als 1,383.
 */
export const fmtN = (v: number, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\./g, '\u00A0');
/** Mengen in m³/fm: immer eine Nachkommastelle, damit die Spalten gleich aussehen */
const m3 = (v: number) => fmtN(v, 1);

/** Arbeitszeit-Felder (Eingabe im Reiter und Zeile im PDF) */
export const CAPA_FIELDS: [keyof CapaTimes, string, string, string][] = [
  ['hours', 'Stunden je Schicht', 'h', 'min="0.5" max="24" step="0.5"'],
  ['shifts', 'Schichten je Tag', '', 'min="1" max="4" step="1"'],
  ['days', 'Arbeitstage je Woche', '', 'min="1" max="7" step="1"'],
  ['weeks', 'Arbeitswochen je Jahr', '', 'min="1" max="53" step="1"'],
  ['avail', 'Verfügbarkeit', '%', 'min="1" max="100" step="1"'],
];

/**
 * Kapazität der Linie: mehrere Schnittbilder (Haken „rechnen“) als Mix nach Anteil, sonst die Linie wie eingestellt.
 * `stations` = Positionen der Linie in Förderrichtung, `lineProc` = Bearbeitung je Position (wie gerade gezeigt).
 */
export function capaReport(stations: { uid: string }[], lineProc: Map<string, ProcessDef | undefined>, s: SimSettings,
  loopOf?: (e: PatternEntry | undefined, sim: SimSettings) => LoopSchedule | null): CapaReport | null {
  if (!stations.length) return null;
  const tm = cleanCapa(s.capa);
  const act = (s.patterns ?? []).filter((e) => e.on);
  const parts = act.map((e) => {
    let proc: Map<string, ProcessDef | undefined> = lineProc;
    if (e.id !== s.shown) {
      const over = e.procs ? new Map(Object.entries(e.procs)) : assignPattern(e.pattern, stations as never, lineProc).procs;
      proc = new Map(stations.map((st) => [st.uid, over.get(st.uid) ?? lineProc.get(st.uid)]));
    }
    const sim = { ...s, length: e.length, diaButt: e.diaButt, diaTop: e.diaTop };
    const lp = loopOf?.(e, sim);
    return { name: e.name, share: e.share, steps: lineSteps(stations as never, proc), sim, ...(lp ? { period: lp.period, loop: lp } : {}) };
  });
  const mix = parts.length ? capacityMix(parts, tm) : null;
  const lineOnly = lineSteps(stations as never, lineProc);
  // 0.368 Rundlauf: Takt aus dem Eintakt-Zeitplan (Rückkehrer haben Vorfahrt, Zuführung wartet)
  const shownLoop = loopOf?.((s.patterns ?? []).find((e) => e.id === s.shown), s) ?? null;
  const r = mix ?? capacity(lineOnly, s, tm, shownLoop?.period);
  const loop = mix ? (parts.find((p) => p.loop)?.loop ?? null) : shownLoop;
  const cutOf = (name: string, sharePct: number, steps: ProcessStep[], x: SimSettings, cr: CapaResult): CapaCut => {
    const dMid = (x.diaButt + x.diaTop) / 2;
    return { name, sharePct, length: x.length, diaButt: x.diaButt, diaTop: x.diaTop, dMid, pieces: cutPieces(steps, dMid), r: cr };
  };
  const cuts = mix ? parts.map((p, i) => cutOf(p.name, mix.parts[i].weight * 100, p.steps, p.sim, mix.parts[i]))
    : [cutOf('Linie wie eingestellt', 100, lineOnly, s, r)];
  const per = periods(tm);
  const q: [string, string, (h: number) => string][] = [
    ['Stämme', 'Stück', (h) => fmtN(r.logsPerHour * h)],
    ['Rundholz', 'fm', (h) => m3(r.logsPerHour * h * r.logM3)],
    ['Hauptware', 'm³', (h) => m3(r.logsPerHour * h * r.mainM3)],
    ['Seitenware', 'm³', (h) => m3(r.logsPerHour * h * r.sideM3)],
    ['Schnittholz gesamt', 'm³', (h) => m3(r.logsPerHour * h * (r.mainM3 + r.sideM3))],
    ['Hackschnitzel', 'm³', (h) => m3(r.logsPerHour * h * r.chipM3)],
    ['Späne', 'm³', (h) => m3(r.logsPerHour * h * r.dustM3)],
  ];
  const many = !!mix && mix.parts.length > 1;
  return {
    r, mix, act, tm, sim: s, per,
    rows: q.map(([label, unit, f]) => ({ label, unit, values: per.map((p) => f(p.h)) })),
    kpis: [
      { label: 'Takt', value: `${fmtN(r.period, 1)} s` },
      { label: 'Stämme / h', value: fmtN(r.logsPerHour) },
      { label: 'Rundholz/h', value: `${m3(r.logsPerHour * r.logM3)} fm` },
      { label: 'Ausbeute', value: r.round ? '–' : `${fmtN(r.yieldPct, 1)} %`, hl: true },
      ...(loop ? [{ label: 'Durchgänge', value: `${loop.passes}×` }] : []),
    ],
    perLog: [
      { label: 'Rundholz', value: `${fmtN(r.logM3, 3)} fm` },
      // 0.196 (Basti): im Durchschnitt mehrerer Schnittbilder keine (halben) Stückzahlen
      { label: many ? 'Hauptware' : `Hauptware (${fmtN(r.mainN)} Stück)`, value: `${fmtN(r.mainM3, 3)} m³` },
      { label: many ? 'Seitenware' : `Seitenware (${fmtN(r.sideN)} Stück)`, value: `${fmtN(r.sideM3, 3)} m³` },
      { label: 'Hackschnitzel', value: `${fmtN(r.chipM3, 3)} m³`, hint: 'Alles, was weder Schnittholz noch Schnittfuge ist (Spaner, Profilierer, runde Reste mit Baumkante)' },
      { label: 'Späne (Schnittfugen)', value: `${fmtN(r.dustM3, 3)} m³`, hint: 'Alles aus den Schnittfugen der Sägen' },
      ...(loop ? [
        { label: 'Zeit je Stamm (Einlauf bis raus)', value: `${fmtN(loop.through / 60, 1)} min`, hint: 'Ganzer Fahrweg mit allen Durchgängen, ohne Warten in der Zuführung' },
        { label: 'Warten in der Zuführung', value: `${fmtN(loop.wait, 1)} s je Stamm`, hint: loop.rule === 'fill' ? 'Die Linie steht, während der Rundlauf leer gefahren wird – im Mittel so lange je neuem Stamm' : loop.rule === 'line' ? 'Die Linie hält nur, wenn der hintere Querförderer voll ist – im Mittel so lange je neuem Stamm' : 'Die Zuführung hält an, wenn ein Stamm aus dem Kreis zurückkommt (Vorfahrt) – im Dauerbetrieb im Mittel so lange je neuem Stamm' },
        ...(loop.loopWait !== undefined ? [{ label: 'Warten im Rundlauf', value: `${fmtN(loop.loopWait, 1)} s je Stamm`, hint: `Rückkehrer warten auf dem hinteren Querförderer (Platz für ${loop.cap ?? '?'} Stämme)` }] : []),
      ] : []),
    ],
    cuts,
    total: many ? { mainM3: r.mainM3, sideM3: r.sideM3, logM3: r.logM3, yieldPct: r.yieldPct, mainN: r.mainN, sideN: r.sideN } : null,
    note: `Gerechnet mit Vorschub ${fmtN(s.feed)} m/min, ${many ? `${act.length} Schnittbildern nach Anteil` : `Stamm ${fmtN(s.length / 1000, 1)} m (Ø ${fmtN(s.diaButt)}/${fmtN(s.diaTop)} mm)`}, Lücke ${fmtN(s.gap / 1000, 1)} m und ${fmtN(tm.avail)} % Verfügbarkeit. Schnittholz am mittleren Durchmesser aus dem Schnittbild der Linie – nur kantiges Holz zählt, Teile mit Baumkante nur mit ihrem kantigen Kern. Späne = Schnittfugen der Sägen, Hackschnitzel = der Rest.${loop ? ` Rundlauf: ${loop.passes} Durchgänge, jeder Stamm zählt einmal; ${loop.rule === 'line' ? 'die Linie hat Vorfahrt, Rückkehrer warten auf dem hinteren Querförderer und schleusen in Lücken ein; ist er voll, hält die Linie, bis Platz ist.' : loop.rule === 'fill' ? 'der Rundlauf wird gefüllt, bis der hintere Querförderer voll ist, dann sofort leer gefahren (Linie steht so lange) – bester Fall, in Wirklichkeit auf Knopfdruck.' : 'kommt ein Stamm aus dem Kreis zurück, hat er Vorfahrt und die Zuführung wartet.'}` : ''}`,
  };
}
