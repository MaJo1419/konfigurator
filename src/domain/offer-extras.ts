/**
 * 0.432 (Basti 2026-12-09): Montage, Elektrik und Fracht beim Angebot.
 * Montage/Elektrik: Variante 1 pauschal x % vom Mechanik-Angebot (Satz im Admin), Variante 2 Kalkulation (kommt noch).
 * Fracht: kommt noch. Die Wahl gilt je Anlage (Project.offerExtras).
 */

export type ExtraKey = 'montage' | 'elektrik';
/** none = nicht im Angebot, pct = pauschal x %, calc = Kalkulation (kommt noch) */
export type ExtraMode = 'none' | 'pct' | 'calc';
export interface OfferExtras { montage?: ExtraMode; elektrik?: ExtraMode; fracht?: 'none' | 'calc' }
/** Sätze aus dem Admin (settings/offerCalc) */
export interface ExtraRates { montagePct: number; elektrikPct: number }
export const DEFAULT_RATES: ExtraRates = { montagePct: 0, elektrikPct: 0 };

export const EXTRA_LABEL: Record<ExtraKey, string> = { montage: 'Montage', elektrik: 'Elektrik' };

/** eine Zeile unter der Summe Mechanik */
export interface ExtraLine { key: ExtraKey; label: string; pct: number; amount: number }

const pct = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.min(1000, Math.max(0, Math.round(n * 100) / 100)) : 0;
};
export function cleanRates(v: unknown): ExtraRates {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { montagePct: pct(o.montagePct), elektrikPct: pct(o.elektrikPct) };
}
const mode = (v: unknown): ExtraMode => (v === 'pct' || v === 'calc' ? v : 'none');
export function cleanExtras(v: unknown): OfferExtras {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { montage: mode(o.montage), elektrik: mode(o.elektrik), fracht: o.fracht === 'calc' ? 'calc' : 'none' };
}

/** Zeilen für „pauschal x %“ (Kalkulation und Fracht kommen noch und rechnen nichts) */
export function extraLines(extras: OfferExtras | undefined, rates: ExtraRates, mechanik: number): ExtraLine[] {
  const out: ExtraLine[] = [];
  for (const key of ['montage', 'elektrik'] as const) {
    if (extras?.[key] !== 'pct') continue;
    const p = key === 'montage' ? rates.montagePct : rates.elektrikPct;
    out.push({ key, label: EXTRA_LABEL[key], pct: p, amount: Math.round(mechanik * p) / 100 });
  }
  return out;
}
export const extrasTotal = (lines: ExtraLine[] | undefined) => (lines ?? []).reduce((s, l) => s + l.amount, 0);
