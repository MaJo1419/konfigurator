import { formatEuro, type Asset } from '@/domain/catalog';
import { PA_FAMILY_ID, genValues } from '@/domain/generators';
import { paId, paPriceFValue, type PaDef, type PaPriceF } from '@/domain/generators/pa';
import { esc } from '@/ui/dom';

/**
 * 0.116 Asset-Seite, Reiter „Allgemein“, unter „Preis in €“: Preisformeln einer eigenen PA.
 * Beliebig viele Zeilen (Bezeichnung + Formel mit den Variablen der PA), Ergebnis live mit den Standardwerten.
 * Gesamtpreis = Grundpreis + Preise je Stück der Elemente + Summe aller Preisformeln.
 * Gespeichert in AssetGen.pa.priceF (readGen liest die Zeilen hier aus dem Formular).
 * Nur sichtbar, wenn im Reiter „Bauart“ „Eigene PA“ gewählt ist.
 */
export function priceFormulasHtml(a: Asset): string {
  const list = a.gen?.family === PA_FAMILY_ID ? a.gen.pa?.priceF ?? [] : [];
  return `<div class="pf" data-pf ${a.gen?.family === PA_FAMILY_ID ? '' : 'hidden'}>
    <div class="pf-list" data-pf-list>${list.map(rowHtml).join('')}</div>
    <button type="button" class="btn small" data-pf-add>＋ Preisformel</button>
    <p class="muted small" data-pf-vars></p>
    <p class="small" data-pf-total></p>
  </div>`;
}

function rowHtml(p: PaPriceF): string {
  return `<div class="pf-row" data-pf-row data-id="${esc(p.id)}">
    <input data-pf-label value="${esc(p.label ?? '')}" placeholder="Bezeichnung (optional)" aria-label="Bezeichnung der Preisformel" />
    <input data-pf-f value="${esc(p.f)}" placeholder="Formel, z. B. Länge / 1000 * 500" aria-label="Preisformel" spellcheck="false" autocomplete="off" />
    <span class="pf-val" data-pf-val></span>
    <button type="button" class="btn ghost small" data-pf-del title="Preisformel löschen" aria-label="Preisformel löschen">✕</button>
  </div>`;
}

/** Zeilen aus dem Formular; null = kein Preisformel-Bereich im Formular (z. B. Anlegen-Fenster) */
export function readPriceFormulas(form: HTMLFormElement): PaPriceF[] | null {
  const box = form.querySelector('[data-pf-list]');
  if (!box) return null;
  return [...box.querySelectorAll<HTMLElement>('[data-pf-row]')].map((r) => {
    const label = r.querySelector<HTMLInputElement>('[data-pf-label]')!.value.trim();
    const f = r.querySelector<HTMLInputElement>('[data-pf-f]')!.value.trim();
    return { id: r.dataset.id!, ...(label ? { label } : {}), f };
  }).filter((p) => p.f);
}

/** Stand der PA aus dem Editor (Reiter „Bauart“) */
function currentPa(form: HTMLFormElement): PaDef {
  const raw = form.querySelector<HTMLInputElement>('[data-pa-json]')?.value;
  try { if (raw) return JSON.parse(raw) as PaDef; } catch { /* leer */ }
  return { vars: [], elements: [] };
}

/** Verhalten: Zeilen hinzufügen/löschen, Ergebnis je Zeile und Summe live (mit den Standardwerten der Variablen) */
export function bindPriceFormulas(form: HTMLFormElement): void {
  const root = form.querySelector<HTMLElement>('[data-pf]');
  const list = root?.querySelector<HTMLElement>('[data-pf-list]');
  if (!root || !list) return;
  const fam = form.querySelector<HTMLSelectElement>('[data-gen-family]');

  const refresh = () => {
    root.hidden = fam?.value !== PA_FAMILY_ID;
    if (root.hidden) return;
    const pa = currentPa(form);
    const values = genValues({ family: PA_FAMILY_ID, params: {}, parts: {}, prices: {}, pa });
    const names = pa.vars.filter((v) => v.name.trim()).map((v) => v.name.trim());
    root.querySelector('[data-pf-vars]')!.textContent = names.length
      ? `Variablen für die Formel: ${names.join(', ')}. Ergebnis in € mit den Standardwerten; im Konfigurator mit den Maßen der Position.`
      : 'Die PA hat noch keine Variablen (Reiter „Bauart“). Eine Formel kann auch nur Zahlen enthalten.';
    let sum = 0;
    for (const r of list.querySelectorAll<HTMLElement>('[data-pf-row]')) {
      const f = r.querySelector<HTMLInputElement>('[data-pf-f]')!.value.trim();
      const out = r.querySelector<HTMLElement>('[data-pf-val]')!;
      const v = f ? paPriceFValue({ id: '', f }, pa, values) : NaN;
      out.textContent = !f ? '–' : Number.isFinite(v) ? formatEuro(v) : 'ungültig';
      out.classList.toggle('warn-text', !!f && !Number.isFinite(v));
      if (Number.isFinite(v)) sum += v;
    }
    const rows = list.querySelectorAll('[data-pf-row]').length;
    const base = Number(form.querySelector<HTMLInputElement>('[name="price"]')?.value.replace(',', '.')) || 0;
    root.querySelector('[data-pf-total]')!.textContent = rows
      ? `Grundpreis ${formatEuro(base)} + Preisformeln ${formatEuro(sum)} = ${formatEuro(base + sum)} (ohne Preise je Stück der Elemente, siehe Reiter „Bauart“)`
      : '';
  };

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-pf-add]')) {
      list.insertAdjacentHTML('beforeend', rowHtml({ id: paId('pf'), f: '' }));
      list.lastElementChild?.querySelector<HTMLInputElement>('[data-pf-f]')?.focus();
    } else if (t.closest('[data-pf-del]')) {
      t.closest('[data-pf-row]')?.remove();
    } else return;
    refresh();
    // Änderung melden (ungespeichert, Preis im Reiter „Bauart“)
    list.dispatchEvent(new Event('input', { bubbles: true }));
  });
  form.addEventListener('input', refresh);
  fam?.addEventListener('change', refresh);
  refresh();
}
