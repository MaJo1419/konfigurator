/**
 * 0.265 (Basti): Admin → Zeichnungssymbole. Symbol-Bibliothek für die Zeichnung: SVG-Dateien hochladen,
 * Name, Gruppe und Standardbreite pflegen, löschen. In der Zeichnung zieht man sie per Drag and Drop aufs Blatt.
 */
import { errorText } from '@/core/errors';
import { deleteDrawSymbol, saveDrawSymbol, type Catalog } from '@/data/catalog-repo';
import { BUILTIN_SYMBOLS, symbolInner, symHeight, type DrawSymbol } from '@/domain/draw-symbols';
import { cleanSvgFile } from '@/features/zeichnung/symbol-svg';
import { openDialog } from '@/ui/dialog';
import { esc, onAction, toast } from '@/ui/dom';

const preview = (s: Pick<DrawSymbol, 'svg' | 'vb' | 'w'>, px = 72) => {
  const box = Math.max(s.w, symHeight(s)) * 1.1;
  return `<svg class="ds-pv" viewBox="${-box / 2} ${-box / 2} ${box} ${box}" width="${px}" height="${px}" aria-hidden="true">${symbolInner(s)}</svg>`;
};

export function renderDrawSymbolsTab(panel: HTMLElement, c: Catalog): void {
  const own = c.drawSymbols;
  const card = (s: DrawSymbol) => `<div class="ds-card${s.builtin ? ' builtin' : ''}">
      <div class="ds-pvbox">${preview(s)}</div>
      ${s.builtin ? `<b>${esc(s.name)}</b><span class="muted small">${esc(s.group ?? '')} · ${s.w} mm · eingebaut</span>`
      : `<label class="ds-f"><span>Name</span><input type="text" data-ds="${esc(s.id)}" data-k="name" value="${esc(s.name)}" maxlength="60" /></label>
        <label class="ds-f"><span>Gruppe</span><input type="text" data-ds="${esc(s.id)}" data-k="group" value="${esc(s.group ?? '')}" maxlength="40" list="ds-groups" /></label>
        <label class="ds-f"><span>Breite auf dem Blatt (mm)</span><input type="text" inputmode="decimal" data-ds="${esc(s.id)}" data-k="w" value="${esc(String(s.w).replace('.', ','))}" /></label>
        <button type="button" class="btn small danger" data-action="ds-delete" data-id="${esc(s.id)}">🗑 Löschen</button>`}
    </div>`;
  const groups = [...new Set([...BUILTIN_SYMBOLS, ...own].map((x) => x.group).filter(Boolean))] as string[];
  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">Symbole für die Zeichnung. Dort öffnet <b>Einfügen → Bibliothek</b> diese Liste, und man zieht ein Symbol per Drag and Drop aufs Blatt.
        Neue Symbole: <b>SVG-Datei hochladen</b> (z. B. aus AutoCAD, Inkscape oder Illustrator exportiert) – oder in der Zeichnung Formen zeichnen, markieren und „Als Symbol in die Bibliothek“ drücken.</p>
      <label class="btn accent ds-upload">+ SVG hochladen<input type="file" accept=".svg,image/svg+xml" multiple data-ds-file hidden /></label>
    </div>
    <datalist id="ds-groups">${groups.map((g) => `<option value="${esc(g)}"></option>`).join('')}</datalist>
    <h3>Eigene Symbole (${own.length})</h3>
    ${own.length ? `<div class="ds-grid">${own.map(card).join('')}</div>` : '<p class="muted">Noch keine eigenen Symbole.</p>'}
    <h3>Eingebaute Symbole</h3>
    <div class="ds-grid">${BUILTIN_SYMBOLS.map(card).join('')}</div>`;

  panel.addEventListener('change', async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-ds-file]')) {
      const files = [...(t.files ?? [])];
      t.value = '';
      let ok = 0;
      for (const f of files) {
        try {
          const { svg, vb } = cleanSvgFile(await f.text());
          // Standardbreite: so groß wie in der Datei (mm, wenn angegeben), sonst 20 mm, höchstens 150 mm
          const root = new DOMParser().parseFromString(await f.text(), 'image/svg+xml').documentElement;
          const wAttr = root.getAttribute('width') ?? '';
          const mm = /mm\s*$/.test(wAttr) ? parseFloat(wAttr) : /cm\s*$/.test(wAttr) ? parseFloat(wAttr) * 10 : NaN;
          const w = Number.isFinite(mm) && mm > 0 ? Math.min(150, Math.round(mm * 10) / 10) : 20;
          const name = f.name.replace(/\.svg$/i, '').replace(/[_-]+/g, ' ').trim() || 'Symbol';
          await saveDrawSymbol({ id: `s${Date.now().toString(36)}${ok}`, name, svg, vb, w });
          ok++;
        } catch (err) { toast(`${f.name}: ${errorText(err)}`, 'err'); }
      }
      if (ok) toast(`${ok} Symbol${ok === 1 ? '' : 'e'} hochgeladen`);
      return;
    }
    const id = t.dataset.ds, k = t.dataset.k;
    const s = own.find((x) => x.id === id);
    if (!s || !k) return;
    const next: DrawSymbol = { ...s };
    if (k === 'name') { if (!t.value.trim()) { t.value = s.name; return; } next.name = t.value.trim(); }
    if (k === 'group') { if (t.value.trim()) next.group = t.value.trim(); else delete next.group; }
    if (k === 'w') { const n = Number(t.value.replace(',', '.')); if (!(n > 0.5)) { t.value = String(s.w).replace('.', ','); return; } next.w = Math.min(500, Math.round(n * 10) / 10); }
    try { await saveDrawSymbol(next); toast(`„${next.name}“ gespeichert`); } catch (err) { toast(`Speichern fehlgeschlagen: ${errorText(err)}`, 'err'); }
  });

  onAction(panel, {
    'ds-delete': (el) => {
      const s = own.find((x) => x.id === el.dataset.id);
      if (!s) return;
      openDialog({
        title: 'Symbol löschen',
        body: `<p>„${esc(s.name)}“ aus der Bibliothek löschen? In Zeichnungen, in die es schon eingefügt wurde, bleibt es stehen.</p>`,
        submitLabel: 'Löschen',
        onSubmit: async () => { await deleteDrawSymbol(s.id); toast(`„${s.name}“ gelöscht`); },
      });
    },
  });
}
