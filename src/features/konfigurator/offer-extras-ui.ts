import { EXTRA_LABEL, type ExtraKey, type ExtraMode, type ExtraRates, type OfferExtras } from '@/domain/offer-extras';
import { esc } from '@/ui/dom';

/**
 * 0.432 (Basti): Abschnitt „Montage, Elektrik & Fracht“ – im Angebotsfenster und in der Angebot-Karte gleich.
 * Montage/Elektrik: ohne · pauschal x % vom Mechanik-Angebot · Kalkulation (coming soon). Fracht: coming soon.
 */
const pctText = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 });

export function extrasHtml(ex: OfferExtras | undefined, rates: ExtraRates | null, prefix: string, disabled = false): string {
  const row = (key: ExtraKey) => {
    const cur: ExtraMode = ex?.[key] ?? 'none';
    const p = rates ? (key === 'montage' ? rates.montagePct : rates.elektrikPct) : null;
    const opt = (v: ExtraMode, label: string, hint: string, off = false) => `<label class="oex-opt${off ? ' soon' : ''}">
      <input type="radio" name="${prefix}-${key}" value="${v}" data-oex="${key}"${cur === v ? ' checked' : ''}${off || disabled ? ' disabled' : ''} />
      <span>${label}${hint ? `<br /><span class="muted small">${hint}</span>` : ''}</span></label>`;
    return `<div class="oex-grp"><b>${esc(EXTRA_LABEL[key])}</b>
      ${opt('none', 'ohne', '')}
      ${opt('pct', `pauschal ${p === null ? 'x' : pctText(p)} % vom Mechanik-Angebot`, p === 0 ? '⚠ Satz ist noch 0 % – im Admin unter Einstellungen › Montage, Elektrik &amp; Fracht eintragen' : 'Satz stellt der Admin ein')}
      ${opt('calc', 'durch Kalkulation <span class="oex-soon">coming soon</span>', '', true)}</div>`;
  };
  return `${row('montage')}${row('elektrik')}
    <div class="oex-grp"><span><b>Fracht</b> <span class="oex-soon">coming soon</span></span></div>`;
}

/** Auswahl aus dem Abschnitt lesen */
export function readExtras(root: ParentNode, base: OfferExtras | undefined): OfferExtras {
  const out: OfferExtras = { montage: base?.montage ?? 'none', elektrik: base?.elektrik ?? 'none', fracht: base?.fracht ?? 'none' };
  for (const key of ['montage', 'elektrik'] as const) {
    const r = root.querySelector<HTMLInputElement>(`[data-oex="${key}"]:checked`);
    if (r) out[key] = r.value as ExtraMode;
  }
  return out;
}
export const sameExtras = (a: OfferExtras | undefined, b: OfferExtras | undefined) =>
  (a?.montage ?? 'none') === (b?.montage ?? 'none') && (a?.elektrik ?? 'none') === (b?.elektrik ?? 'none') && (a?.fracht ?? 'none') === (b?.fracht ?? 'none');
