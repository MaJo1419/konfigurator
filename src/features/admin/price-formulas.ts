import { formatEuro, type Asset } from '@/domain/catalog';
import { LINE_VARS, PA_FAMILY_ID, genValues } from '@/domain/generators';
import { paId, paPriceFValue, type PaDef, type PaPriceF } from '@/domain/generators/pa';
import { esc } from '@/ui/dom';

/**
 * 0.116 Asset-Seite, Reiter „Allgemein“, unter „Preis in €“: Preisformeln einer eigenen PA.
 * Beliebig viele Zeilen (Bezeichnung + Formel mit den Variablen der PA), Ergebnis live mit den Standardwerten.
 * Gesamtpreis = Grundpreis + Preise je Stück der Elemente + Summe aller Preisformeln.
 * Gespeichert in AssetGen.pa.priceF (readGen liest die Zeilen hier aus dem Formular).
 * Nur sichtbar, wenn im Reiter „Bauart“ „Eigene PA“ gewählt ist.
 * 0.164: Variablen der PA als Knöpfe (Name, Standardwert, Einheit); Klick setzt den Namen in die Formel.
 * 0.242: je Zeile „zählt immer“ oder „nur mit GO …“ (Preis zählt nur, wenn die GO eingeschaltet ist).
 */
export function priceFormulasHtml(a: Asset): string {
  const list = a.gen?.family === PA_FAMILY_ID ? a.gen.pa?.priceF ?? [] : [];
  return `<div class="pf" data-pf ${a.gen?.family === PA_FAMILY_ID ? '' : 'hidden'}>
    <div class="pf-list" data-pf-list>${list.map(rowHtml).join('')}</div>
    <button type="button" class="btn small" data-pf-add>＋ Preisformel</button>
    <div class="pf-vars" data-pf-varbox>
      <span class="small"><strong>Variablen dieser PA und der Linie</strong> <span class="muted">(antippen = in die Formel einsetzen)</span></span>
      <div class="pf-chips" data-pf-chips></div>
    </div>
    <p class="muted small" data-pf-vars></p>
    <p class="small" data-pf-total></p>
  </div>`;
}

function rowHtml(p: PaPriceF): string {
  return `<div class="pf-row" data-pf-row data-id="${esc(p.id)}">
    <input data-pf-label value="${esc(p.label ?? '')}" placeholder="Bezeichnung (optional)" aria-label="Bezeichnung der Preisformel" />
    <input data-pf-f value="${esc(p.f)}" placeholder="Formel, z. B. Länge / 1000 * 500" aria-label="Preisformel" spellcheck="false" autocomplete="off" />
    <select data-pf-when data-when="${esc(p.when ?? '')}" aria-label="Wann zählt die Preisformel?" title="Wann zählt dieser Preis?"><option value="">zählt immer</option></select>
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
    const sel = r.querySelector<HTMLSelectElement>('[data-pf-when]');
    const when = (sel?.value || sel?.dataset.when || '').trim();
    return { id: r.dataset.id!, ...(label ? { label } : {}), f, ...(when ? { when } : {}) };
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
    const vars = pa.vars.filter((v) => v.name.trim());
    const chips = vars.map((v) => {
      const std = v.toggle ? ((Number(values[v.id]) || 0) >= 0.5 ? 'ja = 1' : 'nein = 0')
        : `${(Number(values[v.id]) || 0).toLocaleString('de-DE')}${v.angle ? ' °' : v.unit ? ` ${v.unit}` : ''}`;
      return `<button type="button" class="pf-chip" data-pf-var="${esc(v.name.trim())}" title="„${esc(v.name.trim())}“ in die Formel einsetzen"><b>${esc(v.name.trim())}</b><i>Standard ${esc(std)}</i></button>`;
    }).join('')
      // 0.253: Linienwerte aus den Verkaufs-Infos (in der Vorschau Testwerte)
      + LINE_VARS.map((l) => `<button type="button" class="pf-chip line" data-pf-var="${esc(l.name)}" title="„${esc(l.name)}“ aus den Verkaufs-Infos der Anlage in die Formel einsetzen"><b>${esc(l.name)}</b><i>Linie · Test ${l.test.toLocaleString('de-DE')} ${l.unit}</i></button>`).join('');
    const box = root.querySelector<HTMLElement>('[data-pf-chips]')!;
    if (box.innerHTML !== chips) box.innerHTML = chips;
    root.querySelector<HTMLElement>('[data-pf-varbox]')!.hidden = false;
    root.querySelector('[data-pf-vars]')!.textContent = vars.length
      ? 'Ergebnis in € mit den Standardwerten; im Konfigurator mit den Maßen der Position. Rechenzeichen: + − * / und Klammern; runden(…) rundet ab ,5 auf, abrunden(…) / aufrunden(…) auf ganze Zahlen; max(a; b) = größerer, min(a; b) = kleinerer Wert. Min Holz, Max Holz und Geschwindigkeit kommen aus den Verkaufs-Infos der Anlage.'
      : 'Die PA hat noch keine eigenen Variablen (Reiter „Bauart“). Min Holz, Max Holz und Geschwindigkeit aus den Verkaufs-Infos gehen immer.';
    // 0.242: Auswahl „nur mit GO …“ je Zeile, Liste der GO aus dem Editor (Reiter „Bauart“)
    const gos = pa.vars.filter((v) => v.toggle && v.name.trim());
    let sum = 0;
    for (const r of list.querySelectorAll<HTMLElement>('[data-pf-row]')) {
      const sel = r.querySelector<HTMLSelectElement>('[data-pf-when]')!;
      const want = sel.value || sel.dataset.when || '';
      const opts = `<option value="">zählt immer</option>${gos.map((g) => `<option value="${esc(g.id)}">nur mit GO ${esc(g.name.trim())}</option>`).join('')}`
        + (want && !gos.some((g) => g.id === want) ? `<option value="${esc(want)}">nur mit (GO fehlt)</option>` : '');
      if (sel.innerHTML !== opts) sel.innerHTML = opts;
      sel.value = want;
      sel.dataset.when = want;
      sel.hidden = !gos.length && !want;
      const f = r.querySelector<HTMLInputElement>('[data-pf-f]')!.value.trim();
      const out = r.querySelector<HTMLElement>('[data-pf-val]')!;
      const v = f ? paPriceFValue({ id: '', f, ...(want ? { when: want } : {}) }, pa, values) : NaN;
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

  // 0.164: zuletzt benutztes Formelfeld (dort setzt ein Variablen-Knopf den Namen ein)
  let last: HTMLInputElement | null = null;
  list.addEventListener('focusin', (e) => { const t = e.target as HTMLElement; if (t.matches('[data-pf-f]')) last = t as HTMLInputElement; });
  root.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('[data-pf-var]')) e.preventDefault(); }); // Fokus bleibt im Feld
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const chip = t.closest<HTMLElement>('[data-pf-var]');
    if (chip) {
      if (!last || !last.isConnected) {
        last = [...list.querySelectorAll<HTMLInputElement>('[data-pf-f]')].pop() ?? null;
        if (!last) { list.insertAdjacentHTML('beforeend', rowHtml({ id: paId('pf'), f: '' })); last = list.querySelector<HTMLInputElement>('[data-pf-f]'); }
      }
      const f = last!;
      const name = chip.dataset.pfVar!;
      const a = f.selectionStart ?? f.value.length, b = f.selectionEnd ?? f.value.length;
      const before = f.value.slice(0, a), after = f.value.slice(b);
      const ins = `${before && !/[\s(]$/.test(before) ? ' ' : ''}${name}${after && !/^[\s)]/.test(after) ? ' ' : ''}`;
      f.value = before + ins + after;
      f.focus();
      f.setSelectionRange(a + ins.length, a + ins.length);
      f.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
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
  list.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (!t.matches('[data-pf-when]')) return;
    (t as HTMLSelectElement).dataset.when = (t as HTMLSelectElement).value;
    refresh();
    list.dispatchEvent(new Event('input', { bubbles: true }));
  });
  fam?.addEventListener('change', refresh);
  refresh();
}
