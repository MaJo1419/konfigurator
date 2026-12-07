import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { getLangDict, saveLangDict } from '@/data/offer-layout-repo';
import { allowedChoices, assetNgos, type Asset } from '@/domain/catalog';
import { LANGS, sysDefault, type ForeignLang, type LangDict } from '@/domain/offer-i18n';
import { esc, toast } from '@/ui/dom';
import { resetLangTab } from './offer-lang-tab';

/**
 * 0.414 (Basti): Übersetzungen fürs Angebot direkt im Asset (Reiter „Allgemein“).
 * Name, Info und die Optionen dieses Assets je Sprache – dieselben Einträge wie unter
 * Admin › Angebots-Layout › Sprachen (Wörterbuch je Sprache, Schlüssel = deutscher Text). Wirkt sofort.
 */

let lang: ForeignLang = 'en';

export function assetLangHtml(): string {
  return `<fieldset data-alang-box>
    <legend>🌐 Übersetzungen fürs Angebot</legend>
    <p class="muted small">Leer = im Angebot bleibt der deutsche Text (z. B. VZO). „= DE“ = bewusst gleich lassen. Wird sofort gespeichert und gilt für alle Assets mit demselben deutschen Text.
      Alle Texte auf einmal: Admin › Einstellungen › Angebots-Layout › 🌐 Sprachen (auch Excel).</p>
    <div data-alang-body><p class="muted small">Übersetzungen werden geladen …</p></div>
  </fieldset>`;
}

interface Row { label: string; de: string }

export function bindAssetLang(form: HTMLElement, asset: Asset, c: Catalog): { reload(): void } {
  const box = form.querySelector<HTMLElement>('[data-alang-box]');
  const host = box?.querySelector<HTMLElement>('[data-alang-body]');
  if (!box || !host) return { reload() {} };
  const dicts: Partial<Record<ForeignLang, LangDict>> = {};
  const timers: Partial<Record<ForeignLang, number>> = {};
  const val = (name: string, fb: string) => (form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)?.value ?? fb).replace(/\r\n?/g, '\n').trim();

  function rows(): Row[] {
    const out: Row[] = [];
    const seen = new Set<string>();
    const add = (label: string, de: string | undefined) => {
      const k = (de ?? '').trim();
      if (!k || !/[A-Za-zÄÖÜäöüß]{2,}/.test(k) || seen.has(k)) return;
      seen.add(k); out.push({ label, de: k });
    };
    add('Name', val('name', asset.name));
    add('Info', val('description', asset.description));
    const ids = new Set(asset.ngoIds ?? []);
    for (const n of assetNgos(asset, c)) {
      if (ids.size && !ids.has(n.id)) continue;
      add('Option', n.name);
      if (n.kind === 'choice') for (const ch of allowedChoices(n, asset)) add(`Auswahl ${n.name}`, ch.label);
    }
    const vars = (asset.gen as { pa?: { vars?: { name?: string; toggle?: boolean }[] } } | undefined)?.pa?.vars ?? [];
    for (const v of vars) if (v.toggle) add('Option (grafisch)', v.name);
    return out;
  }
  const get = (d: LangDict, de: string) => d.cat[de] ?? d.sys[de] ?? sysDefault(de, lang);

  async function draw() {
    let d = dicts[lang];
    if (!d) {
      try { d = dicts[lang] = await getLangDict(lang); } catch (e) { host!.innerHTML = `<p class="err small">Übersetzungen konnten nicht geladen werden: ${esc(errorText(e))}</p>`; return; }
    }
    const list = rows();
    const miss = list.filter((r) => !get(d!, r.de).trim()).length;
    const chk = list.filter((r) => d!.check?.[r.de] !== undefined).length;
    host!.innerHTML = `
      <div class="ol-seg alang-langs" role="group" aria-label="Sprache">${LANGS.map((l) => `<button type="button" class="btn small${l.code === lang ? ' accent' : ''}" data-alang="${l.code}" title="${esc(l.name)}">${l.code.toUpperCase()}</button>`).join('')}
        <span data-alang-count class="small ${miss ? 'muted' : 'ok'}">${miss ? `${miss} von ${list.length} fehlen` : '✓ vollständig'}</span>${chk ? `<span class="small alang-chk">⚠ ${chk} zu prüfen</span>` : ''}</div>
      <div class="alang-list">
        ${list.map((r, i) => {
          const v = get(d!, r.de);
          const old = d!.check?.[r.de];
          return `<div class="alang-row${v.trim() ? '' : ' miss'}${old !== undefined ? ' chk' : ''}" data-i="${i}">
            <span class="alang-de"><span class="muted small">${esc(r.label)}</span><br />${esc(r.de).replace(/\n/g, '<br />')}
              ${old !== undefined ? `<span class="alang-old small">⚠ Deutsch geändert – vorher: „${esc(old)}“ <button type="button" class="btn small" data-alang-ok title="Übersetzung passt zum neuen Text">✓ passt</button></span>` : ''}</span>
            <textarea data-alang-val rows="${Math.min(6, Math.max(1, r.de.split('\n').length))}" placeholder="leer = deutsch" aria-label="${esc(r.label)} ${esc(LANGS.find((l) => l.code === lang)!.name)}">${esc(v)}</textarea>
            <button type="button" class="btn small ghost" data-alang-same title="Text bleibt wie auf Deutsch">= DE</button>
          </div>`;
        }).join('') || '<p class="muted small">Keine Texte – erst Name oder Info eintragen.</p>'}
      </div>`;
    shown = list;
  }
  let shown: Row[] = [];

  function clearCheck(d: LangDict, de: string) {
    if (d.check?.[de] === undefined) return;
    delete d.check[de];
    const row = host!.querySelector(`.alang-row[data-i="${shown.findIndex((r) => r.de === de)}"]`);
    row?.classList.remove('chk'); row?.querySelector('.alang-old')?.remove();
    count();
  }
  function save(l: ForeignLang) {
    const d = dicts[l];
    if (!d) return;
    clearTimeout(timers[l]);
    timers[l] = window.setTimeout(() => {
      saveLangDict(l, d).then(() => resetLangTab()).catch((e) => toast(`Übersetzung nicht gespeichert: ${errorText(e)}`, 'err'));
    }, 600);
  }
  function set(de: string, v0: string) {
    const d = dicts[lang];
    if (!d) return;
    const v = v0.replace(/\r\n?/g, '\n');
    if (v.trim()) d.cat[de] = v; else delete d.cat[de];
    clearCheck(d, de);
    save(lang);
  }

  host.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const lb = t.closest<HTMLElement>('[data-alang]');
    if (lb) { lang = lb.dataset.alang as ForeignLang; void draw(); return; }
    const row = t.closest<HTMLElement>('[data-i]');
    const r = row ? shown[Number(row.dataset.i)] : undefined;
    if (r && t.closest('[data-alang-ok]')) { const d = dicts[lang]; if (d) { clearCheck(d, r.de); save(lang); } return; }
    if (r && t.closest('[data-alang-same]')) {
      row!.querySelector<HTMLTextAreaElement>('[data-alang-val]')!.value = r.de;
      set(r.de, r.de); row!.classList.remove('miss'); count();
    }
  });
  host.addEventListener('input', (e) => {
    const t = e.target as HTMLTextAreaElement;
    if (!t.matches('[data-alang-val]')) return;
    const row = t.closest<HTMLElement>('[data-i]');
    const r = row ? shown[Number(row.dataset.i)] : undefined;
    if (!r) return;
    set(r.de, t.value);
    row!.classList.toggle('miss', !t.value.trim());
    count();
  });
  function count() {
    const el = host!.querySelector<HTMLElement>('[data-alang-count]');
    if (!el) return;
    const miss = host!.querySelectorAll('.alang-row.miss').length;
    el.textContent = miss ? `${miss} von ${shown.length} fehlen` : '✓ vollständig';
    el.className = `small ${miss ? 'muted' : 'ok'}`;
    const chk = host!.querySelectorAll('.alang-row.chk').length;
    const ce = host!.querySelector<HTMLElement>('.alang-chk');
    if (ce) { if (chk) ce.textContent = `⚠ ${chk} zu prüfen`; else ce.remove(); }
  }
  // Name/Info geändert → Liste neu (Schlüssel = deutscher Text)
  form.addEventListener('change', (e) => {
    const n = (e.target as HTMLInputElement).name;
    if (n === 'name' || n === 'description') void draw();
  });
  void draw();
  return { reload() { for (const l of LANGS) delete dicts[l.code]; void draw(); } };
}
