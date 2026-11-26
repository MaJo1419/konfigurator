/**
 * 0.284 (Basti): Knopf „Zaun-Standardteile“ im Katalog – legt die fehlenden Teile des Sicherheitszauns an
 * (Zaunelement, Türen 1000/1200 links/rechts, Hydraulik, Schiebetür links/rechts, Portal), mit Zaun-Art
 * und eigenem Kurzzeichen (STü, SSt, SHy, SPo), Preis 0. Was es schon gibt (gleiche Zaun-Art oder gleicher Name), wird übersprungen.
 */
import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { createAsset, getAssetsFresh } from '@/data/catalog-repo';
import { GROUP_CATEGORY } from '@/domain/catalog';
import { fenceRoleText, FENCE_STANDARD_PARTS, missingFenceParts, zaunArtOf } from '@/domain/fence';
import { laufArtText, missingWalkParts, WALK_STANDARD_PARTS } from '@/domain/walkway';
import { fail, openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';

export function fencePartsDialog(c: Catalog): void {
  const cats = c.categories.filter((x) => x.code !== GROUP_CATEGORY);
  const typeOpts = (cat: string) => c.types.filter((t) => t.category === cat).map((t) => `<option value="${esc(t.code)}">${esc(t.code)} – ${esc(t.name)}</option>`).join('');
  const miss = missingFenceParts(c.assets);
  // Kategorie vorwählen, die nach Zaun klingt (z. B. „SZ – Sicherheitszaun“)
  const pre = cats.find((x) => /zaun|sicherheit/i.test(x.name) || /^sz$/i.test(x.code)) ?? cats[0];
  const missNames = new Set(miss.map((m) => m.name));
  const dlg = openDialog({
    title: 'Zaun-Standardteile anlegen',
    submitLabel: miss.length ? `${miss.length} Teil${miss.length === 1 ? '' : 'e'} anlegen` : 'Schließen',
    body: `
      <p class="muted small">Legt die Teile des Sicherheitszauns an, die im Katalog noch fehlen – mit passender <b>Zaun-Art</b> und eigenem Kurzzeichen (STü, SSt, SHy, SPo – im Katalog änderbar, leer = kein Kurzzeichen). Im Zaun werden sie durchnummeriert: SHy1, SHy2 …
        Den <b>Eigenpreis</b> trägst du danach in der Tabelle ein. Ein 3D-Modell brauchen die Teile nicht.</p>
      <ul class="fence-parts">${FENCE_STANDARD_PARTS.map((p) => `<li class="${missNames.has(p.name) ? 'neu' : 'da'}">${missNames.has(p.name) ? '＋' : '✓'} ${esc(p.name)} <span class="muted small">· ${esc(fenceRoleText(p.fence))}${missNames.has(p.name) ? '' : ' · schon da'}</span></li>`).join('')}</ul>
      ${miss.length ? `<div class="grid2">
        <label>Kategorie <select name="category">${cats.map((x) => `<option value="${esc(x.code)}"${x === pre ? ' selected' : ''}>${esc(x.code)} – ${esc(x.name)}</option>`).join('')}</select></label>
        <label>Maschinenart <select name="type">${typeOpts(pre?.code ?? '')}</select></label>
      </div>` : '<p class="msg ok">Alle Standardteile sind schon im Katalog.</p>'}`,
    onSubmit: async (form) => {
      if (!miss.length) return;
      const d = new FormData(form);
      const category = String(d.get('category') ?? ''), type = String(d.get('type') ?? '');
      if (!category || !type) fail('Bitte Kategorie und Maschinenart wählen.');
      const todo = missingFenceParts(await getAssetsFresh());
      let done = 0;
      try {
        for (const p of todo) {
          await createAsset({ category, type, name: p.name, kurz: p.kurz ?? 'SZ', zaunArt: zaunArtOf(p.fence), description: '', price: 0, fields: {}, ngoIds: [] });
          done++;
        }
      } catch (ex) {
        fail(`Nach ${done} von ${todo.length} abgebrochen: ${errorText(ex)}. Einfach noch einmal tippen – schon angelegte werden übersprungen.`);
      }
      toast(`${done} Zaun-Teil${done === 1 ? '' : 'e'} angelegt – jetzt noch die Eigenpreise eintragen.`, 'ok');
    },
  });
  const catSel = dlg.querySelector<HTMLSelectElement>('select[name=category]');
  catSel?.addEventListener('change', () => { dlg.querySelector<HTMLSelectElement>('select[name=type]')!.innerHTML = typeOpts(catSel.value); });
}

/**
 * 0.314 (Basti): Knopf „Laufweg-Standardteile“ – legt die fehlenden Preisteile für Übergänge und Laufwege an
 * (Laufsteg je m, Treppenstufe, Zwischenpodest, Geländer je m, Stütze) mit Laufweg-Art, Preis 0.
 */
export function walkPartsDialog(c: Catalog): void {
  const cats = c.categories.filter((x) => x.code !== GROUP_CATEGORY);
  const typeOpts = (cat: string) => c.types.filter((t) => t.category === cat).map((t) => `<option value="${esc(t.code)}">${esc(t.code)} – ${esc(t.name)}</option>`).join('');
  const miss = missingWalkParts(c.assets);
  const pre = cats.find((x) => /lauf|bühne|buehne|stahlbau|treppe/i.test(x.name)) ?? cats.find((x) => /zaun|sicherheit/i.test(x.name)) ?? cats[0];
  const missArt = new Set(miss.map((m) => m.art));
  const dlg = openDialog({
    title: 'Laufweg-Standardteile anlegen',
    submitLabel: miss.length ? `${miss.length} Teil${miss.length === 1 ? '' : 'e'} anlegen` : 'Schließen',
    body: `
      <p class="muted small">Legt die Preisteile für <b>Übergänge und Laufwege</b> an, die im Katalog noch fehlen – mit passender <b>Laufweg-Art</b>.
        Den <b>Eigenpreis</b> (je m bzw. je Stück) trägst du danach in der Tabelle ein. Ein 3D-Modell brauchen die Teile nicht.</p>
      <ul class="fence-parts">${WALK_STANDARD_PARTS.map((p) => `<li class="${missArt.has(p.art) ? 'neu' : 'da'}">${missArt.has(p.art) ? '＋' : '✓'} ${esc(p.name)} <span class="muted small">· ${esc(laufArtText(p.art))}${missArt.has(p.art) ? '' : ' · schon da'}</span></li>`).join('')}</ul>
      ${miss.length ? `<div class="grid2">
        <label>Kategorie <select name="category">${cats.map((x) => `<option value="${esc(x.code)}"${x === pre ? ' selected' : ''}>${esc(x.code)} – ${esc(x.name)}</option>`).join('')}</select></label>
        <label>Maschinenart <select name="type">${typeOpts(pre?.code ?? '')}</select></label>
      </div>` : '<p class="msg ok">Alle Teile sind schon im Katalog.</p>'}`,
    onSubmit: async (form) => {
      if (!miss.length) return;
      const d = new FormData(form);
      const category = String(d.get('category') ?? ''), type = String(d.get('type') ?? '');
      if (!category || !type) fail('Bitte Kategorie und Maschinenart wählen.');
      const todo = missingWalkParts(await getAssetsFresh());
      let done = 0;
      try {
        for (const p of todo) {
          await createAsset({ category, type, name: p.name, kurz: p.kurz, laufArt: p.art, description: '', price: 0, fields: {}, ngoIds: [] });
          done++;
        }
      } catch (ex) {
        fail(`Nach ${done} von ${todo.length} abgebrochen: ${errorText(ex)}. Einfach noch einmal tippen – schon angelegte werden übersprungen.`);
      }
      toast(`${done} Laufweg-Teil${done === 1 ? '' : 'e'} angelegt – jetzt noch die Eigenpreise eintragen.`, 'ok');
    },
  });
  const catSel = dlg.querySelector<HTMLSelectElement>('select[name=category]');
  catSel?.addEventListener('change', () => { dlg.querySelector<HTMLSelectElement>('select[name=type]')!.innerHTML = typeOpts(catSel.value); });
}
