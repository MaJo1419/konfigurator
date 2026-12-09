import { errorText } from '@/core/errors';
import { getExtraRates, saveExtraRates } from '@/data/offer-layout-repo';
import type { ExtraRates } from '@/domain/offer-extras';
import { esc, toast } from '@/ui/dom';

/**
 * 0.431 (Basti 2026-12-09): Admin › Einstellungen › Montage, Elektrik & Fracht.
 * Prozentsätze für „pauschal x % vom Mechanik-Angebot“. Kalkulation und Fracht: coming soon.
 */
export function renderOfferCalcTab(host: HTMLElement): void {
  host.innerHTML = '<p class="muted">Wird geladen …</p>';
  void getExtraRates().then((x) => { r = x; draw(r); }).catch((e) => { host.innerHTML = `<p class="err">Konnte nicht geladen werden: ${esc(errorText(e))}</p>`; });

  function draw(r: ExtraRates) {
    const card = (key: 'montagePct' | 'elektrikPct', title: string, what: string) => `<div class="card oc-card">
      <h3>${title}</h3>
      <h4>Variante 1: pauschal vom Mechanik-Angebot</h4>
      <label class="oc-pct">Satz <span class="row"><input type="number" min="0" max="1000" step="0.1" inputmode="decimal" data-oc="${key}" value="${r[key]}" aria-label="${title} in Prozent" /> %</span></label>
      <p class="muted small">Im Angebot: ${what} = Mechanik-Angebot (alle Positionen) × Satz. Beispiel: 100.000 € × ${String(r[key]).replace('.', ',')} % = ${(1000 * r[key]).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}.</p>
      <h4>Variante 2: durch Kalkulation <span class="oex-soon">coming soon</span></h4>
      <p class="muted small">Kommt in einer späteren Version.</p>
    </div>`;
    host.innerHTML = `<div class="oc">
      <p class="muted">Diese Sätze gelten für alle Anlagen. Ob Montage und Elektrik ins Angebot kommen, wählt man beim Angebot erstellen (je Anlage).
        <span class="small" data-oc-status></span></p>
      <div class="oc-grid">
        ${card('montagePct', 'Montage', 'Montage')}
        ${card('elektrikPct', 'Elektrik', 'Elektrik')}
        <div class="card oc-card"><h3>Fracht <span class="oex-soon">coming soon</span></h3><p class="muted small">Kommt in einer späteren Version.</p></div>
      </div>
    </div>`;
  }
  let r: ExtraRates = { montagePct: 0, elektrikPct: 0 };
  host.addEventListener('change', async (e) => {
      const status = host.querySelector<HTMLElement>('[data-oc-status]')!;
      const t = e.target as HTMLInputElement;
      if (!t.dataset.oc) return;
      const v = Number(t.value.replace(',', '.'));
      if (!Number.isFinite(v) || v < 0) { toast('Bitte eine Zahl ab 0 eingeben.', 'err'); t.value = String(r[t.dataset.oc as keyof ExtraRates]); return; }
      r = { ...r, [t.dataset.oc]: v };
      status.textContent = 'speichert …';
      try { await saveExtraRates(r); status.textContent = '✓ gespeichert'; toast('Satz gespeichert'); draw(r); }
      catch (err) { status.textContent = ''; toast(`Nicht gespeichert: ${errorText(err)}`, 'err'); }
  });
}
