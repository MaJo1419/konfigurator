/**
 * 0.170 (Basti): Kapazitätsberechnung – Leistung und Ausbeute der Linie.
 * Je Stamm: Rundholz-Volumen (Kegelstumpf), Hauptware und Seitenware aus dem Schnittbild (Querschnitt × Stammlänge,
 * gerechnet am mittleren Durchmesser wie die Animation). 0.180 (Basti): Späne = alles aus den Schnittfugen der Sägen, Rest = Hackschnitzel.
 * Zeit: Takt aus Vorschub, Stammlänge und Lücke; Verfügbarkeit in %.
 */
import { area, sections, sortedSteps, type ProcessDef, type ProcessStep } from './process';
import { logPeriod, type SimSettings } from './flow';

/** Arbeitszeit-Modell (je Anlage gespeichert) */
export interface CapaTimes {
  /** Stunden je Schicht */
  hours: number;
  /** Schichten je Tag */
  shifts: number;
  /** Arbeitstage je Woche */
  days: number;
  /** Arbeitswochen je Jahr */
  weeks: number;
  /** Verfügbarkeit der Linie in % (Störungen, Pausen, Lücken im Holz) */
  avail: number;
}
export const CAPA_DEFAULTS: CapaTimes = { hours: 8, shifts: 1, days: 5, weeks: 46, avail: 85 };

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
export function cleanCapa(v: Partial<CapaTimes> | undefined): CapaTimes {
  const d = CAPA_DEFAULTS;
  return {
    hours: clamp(v?.hours, 0.5, 24, d.hours),
    shifts: clamp(v?.shifts, 1, 4, d.shifts),
    days: clamp(v?.days, 1, 7, d.days),
    weeks: clamp(v?.weeks, 1, 53, d.weeks),
    avail: clamp(v?.avail, 1, 100, d.avail),
  };
}

/** Zeiträume für die Tabelle: Stunden Laufzeit je Zeitraum */
export function periods(t: CapaTimes): { k: string; label: string; h: number }[] {
  const shift = t.hours, day = shift * t.shifts, week = day * t.days, year = week * t.weeks;
  return [
    { k: 'schicht', label: 'Schicht', h: shift },
    { k: 'tag', label: 'Tag', h: day },
    { k: 'woche', label: 'Woche', h: week },
    { k: 'monat', label: 'Monat', h: year / 12 },
    { k: 'jahr', label: 'Jahr', h: year },
  ];
}

/** Alle Funktionen der Linie in der Reihenfolge, in der der Stamm vorbeikommt */
export function lineSteps(stations: { uid: string; s0: number }[], proc: Map<string, ProcessDef | undefined>): ProcessStep[] {
  const all: { s: number; step: ProcessStep }[] = [];
  for (const st of stations) for (const step of sortedSteps(proc.get(st.uid)?.steps ?? [])) all.push({ s: st.s0 + step.at, step });
  all.sort((a, b) => a.s - b.s);
  return all.map((x, i) => ({ ...x.step, at: i }));
}

export interface CapaResult {
  /** Takt in s und Stämme je Stunde (mit Verfügbarkeit) */
  period: number;
  logsPerHour: number;
  /** je Stamm in m³ */
  logM3: number;
  mainM3: number;
  sideM3: number;
  restM3: number;
  /** 0.180: davon Späne (Schnittfugen) und Hackschnitzel (alles andere) */
  dustM3: number;
  chipM3: number;
  /** Stück je Stamm */
  mainN: number;
  sideN: number;
  /** Ausbeute Schnittholz / Rundholz in % */
  yieldPct: number;
  /** noch rund = keine Bearbeitung, die Schnittholz macht */
  round: boolean;
}

const M3 = 1e-9; // mm³ → m³
/** 0.180: Sägen mit Schnittfuge – was sie wegnehmen, sind Späne */
const SAWS = new Set(['seitenware', 'nachschnittsaege', 'horizontal']);
const sumArea = (ps: { pts: [number, number][] }[]) => ps.reduce((t, p) => t + area(p.pts), 0);

export function capacity(steps: ProcessStep[], s: SimSettings, t: CapaTimes): CapaResult {
  const L = s.length, r1 = s.diaButt / 2, r2 = s.diaTop / 2;
  const logM3 = (Math.PI * L / 3) * (r1 * r1 + r1 * r2 + r2 * r2) * M3;
  // Abtransport wirft nur ab – fürs Zählen bleiben alle Bretter im Schnittbild
  const used = sortedSteps(steps.filter((x) => x.kind !== 'abtransport'));
  const st = sections(used, (s.diaButt + s.diaTop) / 2);
  const last = st[st.length - 1];
  let kerfA = 0;
  used.forEach((x, k) => { if (SAWS.has(x.kind)) kerfA += Math.max(0, sumArea(st[k].pieces) - sumArea(st[k + 1].pieces)); });
  let mainA = 0, sideA = 0, mainN = 0, sideN = 0;
  if (!last.round) {
    for (const p of last.pieces) {
      const a = area(p.pts);
      if (a < 1) continue;
      if (p.kind === 'side') { sideA += a; sideN++; } else { mainA += a; mainN++; }
    }
  }
  const mainM3 = Math.min(logM3, mainA * L * M3), sideM3 = Math.min(logM3 - mainM3, sideA * L * M3);
  const period = logPeriod(s);
  const restM3 = Math.max(0, logM3 - mainM3 - sideM3), dustM3 = Math.min(restM3, kerfA * L * M3);
  return {
    period,
    logsPerHour: (3600 / period) * (t.avail / 100),
    logM3, mainM3, sideM3, restM3, dustM3, chipM3: restM3 - dustM3,
    mainN, sideN,
    yieldPct: logM3 > 0 ? ((mainM3 + sideM3) / logM3) * 100 : 0,
    round: last.round,
  };
}

// ---------- 0.176: mehrere Schnittbilder mit Anteil ----------

export interface MixPart {
  name: string;
  /** Anteil an den Stämmen in % (wird auf die Summe bezogen) */
  share: number;
  steps: ProcessStep[];
  /** Stamm dieses Schnittbilds (Länge, Durchmesser) + Linie (Vorschub, Lücke) */
  sim: SimSettings;
}
export interface MixResult extends CapaResult {
  parts: (CapaResult & { name: string; share: number; weight: number })[];
  /** Summe der Anteile in % */
  shareSum: number;
}

/** Kapazität für einen Mix aus Schnittbildern: Takt und Mengen je Stamm nach Anteil gewichtet */
export function capacityMix(parts: MixPart[], t: CapaTimes): MixResult {
  const shareSum = parts.reduce((a, p) => a + Math.max(0, p.share), 0);
  const res = parts.map((p) => ({ ...capacity(p.steps, p.sim, { ...t, avail: 100 }), name: p.name, share: p.share, weight: shareSum > 0 ? Math.max(0, p.share) / shareSum : 1 / parts.length }));
  const sum = (f: (r: CapaResult) => number) => res.reduce((a, r) => a + r.weight * f(r), 0);
  const period = sum((r) => r.period);
  const logM3 = sum((r) => r.logM3), mainM3 = sum((r) => r.mainM3), sideM3 = sum((r) => r.sideM3), dustM3 = sum((r) => r.dustM3);
  return {
    period,
    logsPerHour: period > 0 ? (3600 / period) * (t.avail / 100) : 0,
    logM3, mainM3, sideM3, restM3: Math.max(0, logM3 - mainM3 - sideM3),
    dustM3, chipM3: Math.max(0, logM3 - mainM3 - sideM3 - dustM3),
    mainN: sum((r) => r.mainN), sideN: sum((r) => r.sideN),
    yieldPct: logM3 > 0 ? ((mainM3 + sideM3) / logM3) * 100 : 0,
    round: res.every((r) => r.round),
    parts: res.map((r) => ({ ...r, logsPerHour: r.period > 0 ? (3600 / r.period) * (t.avail / 100) : 0 })),
    shareSum,
  };
}
