import { errorText } from '@/core/errors';
import { saveTypeGaps, type Catalog } from '@/data/catalog-repo';
import { isGroup } from '@/domain/catalog';
import { cleanTypeGaps, duplicateRows, typeNames, typeOffers, type TypeGap } from '@/domain/type-gaps';
import { esc, toast } from '@/ui/dom';

type Row = { from: string; to: string; gap: string };
/** ungespeicherte Zeilen überleben das Neuzeichnen, wenn sich der Katalog ändert */
let draft: { rows: Row[]; saved: string } | null = null;

const fmt = (n: number) => String(n).replace('.', ',');
const rowsOf = (list: TypeGap[]): Row[] => list.map((g) => ({ from: g.from, to: g.to, gap: fmt(g.gap) }));
const asGaps = (rows: Row[]) => rows.map((r) => ({ from: r.from.trim(), to: r.to.trim(), gap: r.gap }));

/**
 * 0.392 (Basti): Admin → Reiter „Regeln: Typ-Abstände“ – eine Tabelle für alle Maschinen.
 * Je Zeile: Typ vorne, Typ dahinter (Namensanfang, per Liste wählen oder eintippen), Abstand Y in mm
 * (von „Vorne“ der vorderen bis YE der hinteren). Nur vorwärts anlegen, rückwärts gilt automatisch.
 */
export function renderTypeGapsTab(panel: HTMLElement, c: Catalog): void {
  const types = typeNames(c.assets.filter((a) => !isGroup(a)));
  const savedNow = JSON.stringify(cleanTypeGaps(c.typeGaps ?? []));
  if (!draft || draft.saved === JSON.stringify(cleanTypeGaps(asGaps(draft.rows)))) draft = { rows: rowsOf(c.typeGaps ?? []), saved: savedNow };
  else draft.saved = savedNow; // ungespeichert: eigene Zeilen behalten
  const d = draft;
  const dirty = () => JSON.stringify(cleanTypeGaps(asGaps(d.rows))) !== d.saved;

  const draw = () => {
    const dup = new Set(duplicateRows(d.rows));
    const unknown = (t: string) => !!t.trim() && !types.includes(t.trim());
    panel.innerHTML = `
      <div class="toolbar">
        <p class="muted grow"><strong>Typ-Abstände</strong> – getrennt von den Regeln je Maschine. Eine Zeile gilt für <em>alle</em> Maschinen dieser Typen
          (Typ = Namensanfang, z. B. alle „VZO …“ zu allen „DV …“). Das Maß gilt in Förderrichtung (Y) von
          <strong>Vorne</strong> der vorderen Maschine bis zum <span class="port-key ins">Einfügepunkt YE</span> der neuen.
          Nur vorwärts anlegen – rückwärts (DV aktiv → VZO davor) rechnet das Programm selbst. Angeboten wird im Konfigurator nur, wo die Stelle frei ist.</p>
        <button type="button" class="btn" data-tg-act="add">＋ Paar</button>
        <button type="button" class="btn accent" data-tg-act="save"${dirty() ? '' : ' disabled'}>Speichern</button>
      </div>
      <datalist id="tg-types">${types.map((t) => `<option value="${esc(t)}"></option>`).join('')}</datalist>
      <div class="tg-table" role="table" aria-label="Typ-Abstände">
        <div class="tg-row tg-head" role="row"><span role="columnheader">Typ vorne</span><span></span><span role="columnheader">Typ dahinter</span><span role="columnheader">Abstand Y (mm)</span><span></span></div>
        ${d.rows.map((r, i) => `<div class="tg-row card${dup.has(i) ? ' tg-dup' : ''}" role="row" data-i="${i}">
          <input type="text" list="tg-types" data-tg="from" value="${esc(r.from)}" placeholder="Typ wählen …" aria-label="Typ vorne" autocomplete="off" />
          <span class="tg-arrow" aria-hidden="true">→</span>
          <input type="text" list="tg-types" data-tg="to" value="${esc(r.to)}" placeholder="Typ wählen …" aria-label="Typ dahinter" autocomplete="off" />
          <input type="text" inputmode="decimal" data-tg="gap" value="${esc(r.gap)}" placeholder="0" aria-label="Abstand in mm" />
          <button type="button" class="icon-btn" data-tg-act="del" title="Paar entfernen" aria-label="Paar entfernen">🗑</button>
          ${dup.has(i) ? '<span class="tg-note err small">Dieses Paar gibt es schon – pro Paar nur ein Maß (diese Zeile wird nicht gespeichert).</span>' : ''}
          ${unknown(r.from) || unknown(r.to) ? '<span class="tg-note small warn-text">Diesen Typ gibt es im Katalog (noch) nicht.</span>' : ''}
        </div>`).join('')}
      </div>
      ${d.rows.length ? '' : '<p class="muted">Noch keine Typ-Abstände. Mit „＋ Paar“ anlegen.</p>'}`;
  };
  const sync = () => { const b = panel.querySelector<HTMLButtonElement>('[data-tg-act="save"]'); if (b) b.disabled = !dirty(); };

  panel.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const i = Number(t.closest<HTMLElement>('[data-i]')?.dataset.i);
    const k = t.dataset.tg as keyof Row | undefined;
    if (!d.rows[i] || !k) return;
    d.rows[i] = { ...d.rows[i], [k]: t.value };
    sync();
  });
  // Hinweise (doppelt / unbekannt) erst beim Verlassen des Feldes neu zeichnen – sonst ginge der Fokus verloren
  panel.addEventListener('change', (e) => { if ((e.target as HTMLElement).matches('[data-tg]')) draw(); });
  panel.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tg-act]');
    if (!b) return;
    const act = b.dataset.tgAct;
    if (act === 'add') {
      d.rows = [...d.rows, { from: '', to: '', gap: '' }];
      draw();
      panel.querySelector<HTMLInputElement>('.tg-row:last-child [data-tg="from"]')?.focus();
    } else if (act === 'del') {
      const i = Number(b.closest<HTMLElement>('[data-i]')?.dataset.i);
      d.rows = d.rows.filter((_, k) => k !== i);
      draw();
    } else if (act === 'save') {
      const clean = cleanTypeGaps(asGaps(d.rows));
      const dropped = d.rows.filter((r) => r.from.trim() || r.to.trim() || r.gap.trim()).length - clean.length;
      b.disabled = true;
      try {
        await saveTypeGaps(clean);
        d.saved = JSON.stringify(clean);
        d.rows = rowsOf(clean);
        draw();
        toast(dropped > 0 ? `Typ-Abstände gespeichert (${dropped} unvollständige oder doppelte Zeile${dropped === 1 ? '' : 'n'} weggelassen)` : 'Typ-Abstände gespeichert');
      } catch (err) { toast(`Nicht gespeichert: ${errorText(err)}`, 'err'); sync(); }
    }
  });
  draw();
}

/** 0.392: grauer Kasten im Regeln-Reiter einer Maschine – welche Typ-Abstände für ihren Typ gelten (nur Anzeige) */
export function typeGapsBoxHtml(type: string, c: Catalog): string {
  const { behind, before } = typeOffers(type, c.typeGaps);
  const line = (g: TypeGap) => `<li><strong>${esc(g.from)}</strong> → <strong>${esc(g.to)}</strong> · ${esc(fmt(g.gap))} mm</li>`;
  return `<section class="tg-box" aria-label="Typ-Abstände">
    <h3>Typ-Abstände – gelten für alle „${esc(type || '?')}“</h3>
    ${behind.length || before.length ? `
      ${behind.length ? `<p class="small">Dahinter (vorwärts):</p><ul class="small">${behind.map(line).join('')}</ul>` : ''}
      ${before.length ? `<p class="small">Davor (rückwärts, automatisch):</p><ul class="small">${before.map(line).join('')}</ul>` : ''}`
      : '<p class="small muted">Für diesen Typ gibt es noch keine Typ-Abstände.</p>'}
    <p class="small muted">Bearbeiten: Admin → Reiter „Regeln: Typ-Abstände“. Maß = Vorne der vorderen bis YE der hinteren Maschine.</p>
  </section>`;
}
