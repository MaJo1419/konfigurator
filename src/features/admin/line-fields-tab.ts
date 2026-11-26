import { errorText } from '@/core/errors';
import type { Catalog } from '@/data/catalog-repo';
import { deleteLineField, saveLineField, saveLineLayout } from '@/data/catalog-repo';
import { FIXED_LINE_FIELDS, type LineFieldDef, type LineFieldType } from '@/domain/catalog';
import {
  REQUIRED_LINE_FIELD, cleanLineLayout, defaultLineLayout, layoutFields, newLayoutId, resolveLineLayout, unusedLineFields,
  type LineFieldView, type LineLayoutEntry, type LineLayoutItem, type LineLayoutKind,
} from '@/domain/line-layout';
import { unknownVars } from '@/domain/line-vars';
import { ruleOf, type MatchMode, type MatchRule } from '@/domain/plant-match';
import { lineFieldInput } from '@/features/konfigurator/line-info';
import { fail, openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';

const TYPE_TEXT: Record<LineFieldType, string> = { text: 'Freitext', number: 'Zahl', select: 'Dropdown', auto: 'Automatisch aus Variablen' };

/** Baustein aus der Leiste links */
type Pal = { kind: 'heading' | 'divider' | 'new' } | { kind: 'field'; ref: string };

/**
 * 0.085 Verkaufs-Info Layout-Designer (Admin): So sieht der Dialog „ℹ Verkaufs-Infos“ aus.
 * Felder (feste und eigene), Bereichsüberschriften und Trennlinien per Ziehen anordnen,
 * umbenennen, halbe/ganze Breite, ausblenden. Jede Änderung wird sofort gespeichert.
 */
export function renderLineFieldsTab(panel: HTMLElement, c: Catalog): void {
  const fields = c.lineFields;
  let items: LineLayoutItem[] = resolveLineLayout(c.lineLayout, fields).map((e) => ({ ...e.item }));

  panel.innerHTML = `
    <div class="toolbar">
      <p class="muted grow">So sieht <b>ℹ Verkaufs-Infos</b> bei jeder Anlage aus. Bausteine links ins Layout ziehen (oder antippen = unten anfügen).
        Im Layout am Griff <b>⠿</b> ziehen zum Verschieben. Die Felder sind auch die Spalten der Anlagenübersicht. Alles wird sofort gespeichert.</p>
      <button type="button" class="btn" data-ld="reset" title="Aufbau wie bis Version 0.084">Standard</button>
      <button type="button" class="btn" data-ld="clear" title="Alles aus dem Layout nehmen und neu aufbauen (nur der Name bleibt)">Leeren</button>
    </div>
    <div class="ld">
      <aside class="ld-pal" aria-label="Bausteine">
        <h3>Bausteine</h3>
        <div class="ld-chips" data-chips-base></div>
        <h3>Nicht im Layout</h3>
        <div class="ld-chips" data-chips-unused></div>
      </aside>
      <section class="ld-canvas-wrap">
        <div class="ld-canvas-head"><strong>Verkaufs-Infos</strong><span class="muted small">Vorschau · so erscheint es im Dialog</span></div>
        <div class="ld-canvas" data-canvas></div>
      </section>
    </div>`;
  const canvas = panel.querySelector<HTMLElement>('[data-canvas]')!;
  const baseChips = panel.querySelector<HTMLElement>('[data-chips-base]')!;
  const unusedChips = panel.querySelector<HTMLElement>('[data-chips-unused]')!;

  const chip = (p: Pal, icon: string, text: string, sub = '') =>
    `<button type="button" class="ld-chip${p.kind === 'new' ? ' accent' : ''}" data-pal="${p.kind}"${p.kind === 'field' ? ` data-ref="${esc(p.ref)}"` : ''}>
      <span class="ld-ic" aria-hidden="true">${icon}</span><span class="grow">${text}</span>${sub ? `<span class="muted small">${sub}</span>` : ''}</button>`;
  const typeText = (f: LineFieldView) => (f.template !== undefined ? `⚙ ${esc(f.template || 'Vorlage leer')}` : f.fixed && f.key === 'ww' ? 'WWR / WWL' : f.type === 'select' ? 'Dropdown' : TYPE_TEXT[f.type]) + (f.unit ? ` · ${esc(f.unit)}` : '');

  function draw() {
    const entries = resolveLineLayout({ items }, fields);
    baseChips.innerHTML = chip({ kind: 'heading' }, 'H', 'Bereichsüberschrift') + chip({ kind: 'divider' }, '―', 'Trennlinie') + chip({ kind: 'new' }, '+', 'Neues Feld');
    const unused = unusedLineFields({ items }, fields);
    unusedChips.innerHTML = unused.map((f) => chip({ kind: 'field', ref: f.key }, f.fixed ? '▭' : '◇', esc(f.label), f.fixed ? 'fest' : 'eigen')).join('')
      || '<p class="muted small">Alle Felder sind im Layout.</p>';
    canvas.innerHTML = entries.map(cardHtml).join('') || '<p class="muted">Leer.</p>';
  }
  function cardHtml(e: LineLayoutEntry): string {
    const it = e.item;
    const wide = it.wide || e.kind !== 'field';
    let tag = '', prev = '';
    if (e.kind === 'divider') { tag = 'Trennlinie'; prev = '<hr class="line-sep" />'; }
    else if (e.kind === 'heading') { tag = 'Überschrift'; prev = `<h3 class="line-head">${esc(e.text)}</h3>`; }
    else {
      tag = `<span title="${e.field.fixed ? `festes Feld „${esc(e.field.base)}“` : 'eigenes Feld'}">${typeText(e.field)}${e.field.fixed ? '' : ' · eigen'}</span>`;
      prev = lineFieldInput(e.field, undefined, [], `prev_${it.id}`);
    }
    const canRemove = !(e.kind === 'field' && e.field.key === REQUIRED_LINE_FIELD);
    return `<div class="ld-item${wide ? ' wide' : ''} k-${e.kind}" data-id="${esc(it.id)}">
      <div class="ld-bar">
        <span class="ld-grip" data-grip role="button" tabindex="0" title="Ziehen zum Verschieben (oder Pfeiltasten)" aria-label="Verschieben">⠿</span>
        <span class="ld-tag">${tag}</span>
        <span class="spacer"></span>
        ${e.kind === 'field' ? `<button type="button" class="icon-btn" data-act="wide" title="${it.wide ? 'Halbe Breite' : 'Ganze Breite'}" aria-label="${it.wide ? 'Halbe Breite' : 'Ganze Breite'}">${it.wide ? '⇥⇤' : '⇤⇥'}</button>` : ''}
        ${e.kind === 'field' && e.field.key !== REQUIRED_LINE_FIELD && e.field.template === undefined ? matchBtn(it, e.field) : ''}
        ${e.kind !== 'divider' ? '<button type="button" class="icon-btn" data-act="edit" title="Bearbeiten" aria-label="Bearbeiten">✎</button>' : ''}
        ${canRemove ? '<button type="button" class="icon-btn" data-act="remove" title="Aus dem Layout nehmen" aria-label="Aus dem Layout nehmen">✕</button>' : ''}
      </div>
      <div class="ld-prev" inert>${prev}</div>
    </div>`;
  }

  /** 0.306: Knopf 🎯 = Kriterium für den Anlagen-Vorschlag (farbig = zählt) */
  function matchBtn(it: LineLayoutItem, f: LineFieldView): string {
    const r = ruleOf(it, f);
    const t = r.on ? `Zählt für den Anlagen-Vorschlag (${modeText(r, f)}) – ändern` : 'Zählt nicht für den Anlagen-Vorschlag – ändern';
    return `<button type="button" class="icon-btn ld-match${r.on ? ' on' : ''}" data-act="match" title="${esc(t)}" aria-label="${esc(t)}">🎯</button>`;
  }
  const modeText = (r: MatchRule, f: LineFieldView) => (f.type !== 'number' || !r.mode || r.mode === 'eq' ? 'genau gleich'
    : r.mode === 'atleast' ? 'Vorlage mindestens so viel' : `± ${r.tol ?? 0}${f.unit ? ` ${f.unit}` : ''}`) + (r.weight && r.weight > 1 ? `, ${r.weight} Punkte` : '');

  function matchDialog(it: LineLayoutItem, f: LineFieldView) {
    const r = ruleOf(it, f);
    const num = f.type === 'number';
    const mode = num ? r.mode ?? 'eq' : 'eq';
    const opt = (v: string, t: string) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${t}</option>`;
    const dlg = openDialog({
      title: `Anlagen-Vorschlag: „${f.label}“`,
      body: `<p class="muted small">Beim Anlegen einer neuen Anlage werden die Bestandsanlagen mit ihren Werten verglichen. Treffer = grün, Abweichung = rot.</p>
        <label class="check"><input type="checkbox" name="on" ${r.on ? 'checked' : ''} /> zählt für den Vorschlag</label>
        ${num ? `<label>Vergleich <select name="mode">${opt('eq', 'genau gleich')}${opt('tol', 'gleich ± Toleranz')}${opt('atleast', 'Vorlage kann mindestens so viel (Vorlage ≥ neu)')}</select></label>
        <label data-tol>Toleranz ± <span class="unit-in"><input name="tol" inputmode="decimal" value="${r.tol ?? ''}" autocomplete="off" />${f.unit ? `<em>${esc(f.unit)}</em>` : ''}</span></label>`
        : '<p class="muted small">Vergleich: genau gleich (Groß/Klein egal). Leer oder „noch offen“ bei der neuen Anlage zählt nicht.</p>'}
        <label>Gewicht <select name="weight">${[1, 2, 3].map((w) => `<option value="${w}" ${(r.weight ?? 1) === w ? 'selected' : ''}>${w} Punkt${w > 1 ? 'e' : ''}</option>`).join('')}</select></label>
        <label>Hinweis bei Abweichung <input name="hint" value="${esc(r.hint ?? '')}" placeholder="${esc(`${f.label} weicht ab (Vorlage: {vorlage}, neu: {neu})`)}" autocomplete="off" /></label>
        <p class="muted small">Leer = Standardtext. <b>{vorlage}</b> und <b>{neu}</b> werden durch die Werte ersetzt, z. B. „KH muss nachgerüstet werden“.</p>`,
      onSubmit: async (form) => {
        const d = new FormData(form);
        const m = (num ? String(d.get('mode') ?? 'eq') : 'eq') as MatchMode;
        const tolRaw = String(d.get('tol') ?? '').trim().replace(',', '.');
        const tol = tolRaw ? Number(tolRaw) : undefined;
        if (m === 'tol' && (tol === undefined || !Number.isFinite(tol) || tol < 0)) fail('Bitte eine Toleranz als Zahl eingeben (0 oder mehr).');
        const match: MatchRule = { on: !!d.get('on'), mode: m, ...(m === 'tol' ? { tol } : {}), weight: Number(d.get('weight')) || 1,
          ...(String(d.get('hint') ?? '').trim() ? { hint: String(d.get('hint')).trim() } : {}) };
        await commit(items.map((x) => (x.id === it.id ? { ...x, match } : x)), 'Anlagen-Vorschlag gespeichert');
      },
    });
    const sel = dlg.querySelector<HTMLSelectElement>('select[name=mode]');
    const tolEl = dlg.querySelector<HTMLElement>('[data-tol]');
    const sync = () => { if (tolEl) tolEl.hidden = sel?.value !== 'tol'; };
    sel?.addEventListener('change', sync);
    sync();
  }

  async function commit(next: LineLayoutItem[], msg = 'Layout gespeichert') {
    items = next;
    draw();
    try { await saveLineLayout(cleanLineLayout(next, fields)); toast(msg); }
    catch (e) { toast(`Layout nicht gespeichert: ${errorText(e)}`, 'err'); }
  }
  const field = (ref: string): LineLayoutItem => ({ id: newLayoutId('field'), kind: 'field', ref });
  const block = (kind: LineLayoutKind, label?: string): LineLayoutItem => ({ id: newLayoutId(kind), kind, ...(label ? { label } : {}) });

  /** Baustein an Stelle `at` einfügen (undefined = unten) */
  function addPal(p: Pal, at = items.length) {
    const ins = (it: LineLayoutItem) => { const n = [...items]; n.splice(at, 0, it); return n; };
    if (p.kind === 'divider') void commit(ins(block('divider')));
    else if (p.kind === 'field') void commit(ins(field(p.ref)));
    else if (p.kind === 'heading') headingDialog(null, (text) => commit(ins(block('heading', text))));
    else lineFieldDialog(c, null, (def) => commit(ins(field(def.key))), varFields());
  }

  function headingDialog(it: LineLayoutItem | null, onSave: (text: string) => Promise<void> | void) {
    const dlg = openDialog({
      title: it ? 'Bereichsüberschrift' : 'Neue Bereichsüberschrift',
      body: `<label>Text <input name="text" value="${esc(it?.label ?? '')}" required autocomplete="off" /></label>
        <p class="muted small">Steht über die ganze Breite, z. B. „Kunde & Auftrag“ oder „Holzmaße“.</p>`,
      danger: it ? { label: 'Entfernen', onClick: () => commit(items.filter((x) => x.id !== it.id), 'Überschrift entfernt') } : undefined,
      onSubmit: async (form) => {
        const text = String(new FormData(form).get('text') ?? '').trim();
        if (!text) fail('Bitte einen Text eingeben.');
        await onSave(text);
      },
    });
    dlg.querySelector<HTMLInputElement>('input[name=text]')?.focus();
  }

  /** alle Felder, die als {Variable} verwendet werden können (im Layout zuerst) */
  const varFields = () => [...layoutFields({ items }, fields), ...unusedLineFields({ items }, fields)];

  function fixedDialog(it: LineLayoutItem, f: LineFieldView) {
    // 0.099: feste Textfelder (Name, Layoutnummer, Kunde, Linienart) können sich aus Variablen zusammensetzen
    const canTpl = f.type === 'text';
    const dlg = openDialog({
      title: `Festes Feld „${f.base}“`,
      body: `<label>Bezeichnung im Dialog <input name="label" value="${esc(it.label ?? '')}" placeholder="${esc(f.base)}" autocomplete="off" /></label>
        <p class="muted small">Leer lassen = „${esc(f.base)}“. Die Bedeutung bleibt gleich, nur der angezeigte Name ändert sich – auch als Spaltenkopf in der Anlagenübersicht.</p>
        ${canTpl ? templateField(it.template ?? '', varFields().filter((x) => x.key !== f.key), 'Leer lassen = von Hand ausfüllen. Mit Vorlage wird das Feld automatisch gefüllt und ist im Dialog gesperrt.') : ''}
        <label class="check"><input type="checkbox" name="wide" ${it.wide ? 'checked' : ''} /> über die ganze Breite</label>
        ${f.key === REQUIRED_LINE_FIELD ? '<p class="muted small">Der Name kann nicht entfernt werden – jede Anlage braucht einen.</p>' : '<p class="muted small">Ausblenden: Schon eingetragene Werte bleiben in den Anlagen gespeichert.</p>'}`,
      danger: f.key === REQUIRED_LINE_FIELD ? undefined : { label: 'Aus dem Layout nehmen', onClick: () => commit(items.filter((x) => x.id !== it.id), 'Feld ausgeblendet') },
      onSubmit: async (form) => {
        const d = new FormData(form);
        const label = String(d.get('label') ?? '').trim();
        const template = canTpl ? String(d.get('template') ?? '').trim() : '';
        await commit(items.map((x) => (x.id === it.id ? { ...x, label: label || undefined, wide: d.get('wide') ? true : undefined, template: template || undefined } : x)));
      },
    });
    if (canTpl) bindTemplate(dlg, varFields().filter((x) => x.key !== f.key));
    dlg.querySelector<HTMLInputElement>('input[name=label]')?.focus();
  }

  // ---------- Knöpfe ----------
  let dragged = false;
  panel.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement;
    const palEl = t.closest<HTMLElement>('[data-pal]');
    if (palEl) {
      if (!dragged) addPal(palEl.dataset.pal === 'field' ? { kind: 'field', ref: palEl.dataset.ref! } : { kind: palEl.dataset.pal as 'heading' | 'divider' | 'new' });
      return;
    }
    const ld = t.closest<HTMLElement>('[data-ld]')?.dataset.ld;
    if (ld === 'reset') {
      if (confirm('Layout auf den Standard zurücksetzen? Überschriften und Trennlinien gehen dabei verloren.')) void commit(defaultLineLayout(fields).items, 'Standard-Layout gespeichert');
      return;
    }
    if (ld === 'clear') {
      if (confirm('Alles aus dem Layout nehmen? Nur der Name bleibt. Die Felder stehen danach links unter „Nicht im Layout“.')) {
        void commit(items.filter((x) => x.kind === 'field' && x.ref === REQUIRED_LINE_FIELD), 'Layout geleert');
      }
      return;
    }
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    const card = t.closest<HTMLElement>('.ld-item');
    if (!act || !card) return;
    const it = items.find((x) => x.id === card.dataset.id);
    if (!it) return;
    if (act === 'remove') void commit(items.filter((x) => x.id !== it.id), it.kind === 'field' ? 'Feld ausgeblendet' : 'Entfernt');
    if (act === 'match' && it.kind === 'field') {
      const e = resolveLineLayout({ items }, fields).find((x) => x.item.id === it.id);
      if (e?.kind === 'field') matchDialog(it, e.field);
    }
    if (act === 'wide') void commit(items.map((x) => (x.id === it.id ? { ...x, wide: x.wide ? undefined : true } : x)));
    if (act === 'edit') {
      if (it.kind === 'heading') headingDialog(it, (text) => commit(items.map((x) => (x.id === it.id ? { ...x, label: text } : x))));
      else if (it.kind === 'field' && it.ref) {
        const own = fields.find((x) => x.key === it.ref);
        if (own) lineFieldDialog(c, own, undefined, varFields());
        else {
          const e = resolveLineLayout({ items }, fields).find((x) => x.item.id === it.id);
          if (e?.kind === 'field') fixedDialog(it, e.field);
        }
      }
    }
  });

  // Tastatur: Pfeiltasten am Griff verschieben
  canvas.addEventListener('keydown', (ev) => {
    const g = (ev.target as HTMLElement).closest('[data-grip]');
    const card = g?.closest<HTMLElement>('.ld-item');
    if (!card || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
    ev.preventDefault();
    const i = items.findIndex((x) => x.id === card.dataset.id);
    const j = ev.key === 'ArrowUp' || ev.key === 'ArrowLeft' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= items.length) return;
    const n = [...items];
    [n[i], n[j]] = [n[j], n[i]];
    void commit(n, 'Reihenfolge gespeichert').then(() => canvas.querySelector<HTMLElement>(`.ld-item[data-id="${CSS.escape(card.dataset.id!)}"] [data-grip]`)?.focus());
  });

  // ---------- Ziehen (Maus und Touch) ----------
  panel.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const t = ev.target as HTMLElement;
    const palEl = t.closest<HTMLElement>('[data-pal]');
    const card = palEl ? null : t.closest<HTMLElement>('.ld-item');
    if (!palEl && !card) return;
    if (card && t.closest('[data-act]')) return;
    // Touch: im Layout nur am Griff ziehen, damit die Seite scrollbar bleibt
    if (card && ev.pointerType !== 'mouse' && !t.closest('[data-grip]')) return;
    const src = (palEl ?? card)!;
    const pal: Pal | null = palEl
      ? (palEl.dataset.pal === 'field' ? { kind: 'field', ref: palEl.dataset.ref! } : { kind: palEl.dataset.pal as 'heading' | 'divider' | 'new' })
      : null;
    const pid = ev.pointerId, sx = ev.clientX, sy = ev.clientY;
    let ghost: HTMLElement | null = null, ph: HTMLElement | null = null;
    let raf = 0, lx = sx, ly = sy;
    const phWide = card ? card.classList.contains('wide') : pal!.kind !== 'field' && pal!.kind !== 'new';

    const start = () => {
      const r = src.getBoundingClientRect();
      ghost = src.cloneNode(true) as HTMLElement;
      ghost.classList.add('ld-ghost');
      ghost.style.width = `${Math.min(r.width, 420)}px`;
      document.body.append(ghost);
      ph = document.createElement('div');
      ph.className = `ld-ph${phWide ? ' wide' : ''}`;
      if (card) { ph.style.height = `${r.height}px`; card.after(ph); card.classList.add('ld-hidden'); }
      document.body.classList.add('ld-dragging');
      const loop = () => {
        const edge = 56;
        const dy = ly < edge ? -14 : ly > innerHeight - edge ? 14 : 0;
        if (dy) { window.scrollBy(0, dy); place(); }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    };
    const place = () => {
      if (!ph || !ghost) return;
      ghost.style.transform = `translate(${lx + 12}px, ${ly + 8}px)`;
      const cr = canvas.getBoundingClientRect();
      const inside = lx >= cr.left - 24 && lx <= cr.right + 24 && ly >= cr.top - 24 && ly <= cr.bottom + 40;
      if (!inside) { if (pal) ph.remove(); return; }
      const others = [...canvas.querySelectorAll<HTMLElement>('.ld-item:not(.ld-hidden)')];
      if (!others.length) { canvas.querySelector('p')?.remove(); if (ph.parentElement !== canvas) canvas.append(ph); return; }
      let best: HTMLElement | null = null, bd = Infinity;
      for (const o of others) {
        const r = o.getBoundingClientRect();
        const dx = lx < r.left ? r.left - lx : lx > r.right ? lx - r.right : 0;
        const dy = ly < r.top ? r.top - ly : ly > r.bottom ? ly - r.bottom : 0;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = o; }
      }
      const r = best!.getBoundingClientRect();
      const before = best!.classList.contains('wide') || phWide
        ? ly < r.top + r.height / 2
        : (ly < r.top + r.height * 0.15 ? true : ly > r.bottom - r.height * 0.15 ? false : lx < r.left + r.width / 2);
      if (before) { if (ph.nextElementSibling !== best) best!.before(ph); }
      else if (ph.previousElementSibling !== best) best!.after(ph);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      lx = e.clientX; ly = e.clientY;
      if (!ghost && Math.hypot(lx - sx, ly - sy) < 6) return;
      e.preventDefault();
      if (!ghost) start();
      place();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      cancelAnimationFrame(raf);
      document.body.classList.remove('ld-dragging');
      if (!ghost) return; // nur angetippt – das erledigt der Klick
      dragged = true;
      setTimeout(() => { dragged = false; }, 0);
      (ghost as HTMLElement).remove();
      const p = ph as HTMLElement | null;
      const dropped = !!p && p.parentElement === canvas && e.type === 'pointerup';
      // Zielstelle = Anzahl der sichtbaren Bausteine vor dem Platzhalter
      let at = 0;
      if (dropped) for (const el of canvas.children) { if (el === p) break; if (el.classList.contains('ld-item') && !el.classList.contains('ld-hidden')) at++; }
      p?.remove();
      card?.classList.remove('ld-hidden');
      if (!dropped) return;
      if (pal) { addPal(pal, at); return; }
      const id = card!.dataset.id;
      const from = items.findIndex((x) => x.id === id);
      if (from < 0) return;
      const n = items.filter((x) => x.id !== id);
      n.splice(at, 0, items[from]);
      if (n.some((x, i) => x !== items[i])) void commit(n, 'Reihenfolge gespeichert');
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });

  draw();
}

function slug(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Eingabe einer Vorlage mit {Variablen} + Knöpfe zum Einfügen (0.099) */
function templateField(value: string, vars: LineFieldView[], hint: string): string {
  return `<div class="tpl-box" data-tpl-box>
    <label>Vorlage (Variablen in geschwungenen Klammern) <input name="template" value="${esc(value)}" autocomplete="off" spellcheck="false" placeholder="{Layoutnummer}-V{Version}" /></label>
    <div class="tpl-vars" aria-label="Variable einfügen"><span class="muted small">Einfügen:</span>${vars.map((v) => `<button type="button" class="tpl-var" data-var="${esc(v.label)}">{${esc(v.label)}}</button>`).join('')}</div>
    <p class="muted small" data-tpl-msg>${esc(hint)}</p>
  </div>`;
}
function bindTemplate(dlg: HTMLElement, vars: LineFieldView[]): void {
  const inp = dlg.querySelector<HTMLInputElement>('input[name=template]');
  const msg = dlg.querySelector<HTMLElement>('[data-tpl-msg]');
  if (!inp || !msg) return;
  const hint = msg.textContent ?? '';
  const check = () => {
    const bad = unknownVars(inp.value, vars);
    msg.textContent = bad.length ? `Unbekannt: ${bad.map((b) => `{${b}}`).join(', ')} – so heißt kein Feld.` : hint;
    msg.classList.toggle('err', bad.length > 0);
  };
  dlg.querySelectorAll<HTMLElement>('[data-var]').forEach((b) => b.addEventListener('click', () => {
    const t = `{${b.dataset.var}}`;
    const a = inp.selectionStart ?? inp.value.length, z = inp.selectionEnd ?? a;
    inp.value = inp.value.slice(0, a) + t + inp.value.slice(z);
    inp.focus();
    inp.setSelectionRange(a + t.length, a + t.length);
    check();
  }));
  inp.addEventListener('input', check);
  check();
}

function lineFieldDialog(c: Catalog, f: LineFieldDef | null, onSaved?: (f: LineFieldDef) => Promise<void> | void, vars: LineFieldView[] = []): void {
  const type = f?.type ?? 'select';
  const opt = (v: LineFieldType) => `<option value="${v}" ${type === v ? 'selected' : ''}>${TYPE_TEXT[v]}</option>`;
  const dlg = openDialog({
    title: f ? `Verkaufs-Feld „${f.label}“` : 'Neues Feld (Verkaufs-Infos)',
    body: `
      <label>Bezeichnung <input name="label" value="${esc(f?.label ?? '')}" required autocomplete="off" /></label>
      <label>Was wird eingetragen?
        <select name="type">${opt('select')}${opt('text')}${opt('number')}${opt('auto')}</select>
      </label>
      <div data-for="auto">${templateField(f?.template ?? '', vars.filter((x) => x.key !== f?.key), 'Das Feld setzt sich automatisch zusammen, z. B. Layoutnummer + Version. Im Dialog muss man es nicht ausfüllen.')}</div>
      <label data-for="number">Einheit (optional) <input name="unit" value="${esc(f?.unit ?? '')}" autocomplete="off" /></label>
      <label data-for="select">Auswahlwerte – ein Wert pro Zeile
        <textarea name="options" rows="8">${esc((f?.options ?? []).join('\n'))}</textarea>
      </label>
      <p class="muted small" data-for="select">Die Reihenfolge hier ist die Reihenfolge im Dropdown. Wird ein Wert entfernt, behalten Anlagen, die ihn schon haben, ihn trotzdem.</p>
      ${f ? '<p class="muted small">Löschen: das Feld verschwindet ganz (aus dem Layout und der Übersicht). Nur ausblenden geht mit ✕ im Layout. Schon eingetragene Werte bleiben in den Anlagen gespeichert und sind wieder da, wenn ein Feld mit gleicher Bezeichnung neu angelegt wird.</p>' : ''}`,
    danger: f ? { label: 'Löschen', onClick: () => deleteLineField(f.key) } : undefined,
    onSubmit: async (form) => {
      const d = new FormData(form);
      const label = String(d.get('label') ?? '').trim();
      if (!label) fail('Bitte eine Bezeichnung eingeben.');
      const t = String(d.get('type')) as LineFieldType;
      const key = f?.key ?? slug(label);
      if (!key) fail('Bezeichnung ungültig.');
      if (!f && c.lineFields.some((x) => x.key === key)) fail('Ein Verkaufs-Feld mit dieser Bezeichnung gibt es schon.');
      if (!f && FIXED_LINE_FIELDS.some((x) => slug(x.label) === key || slug(x.short) === key)) fail('Dieses Feld gibt es schon als festes Feld.');
      const next: LineFieldDef = { key, label, type: t, sort: f?.sort ?? ((c.lineFields.at(-1)?.sort ?? 0) + 10) };
      if (t === 'number') {
        const unit = String(d.get('unit') ?? '').trim();
        if (unit) next.unit = unit;
      }
      if (t === 'auto') {
        const template = String(d.get('template') ?? '').trim();
        if (!template) fail('Bitte eine Vorlage eingeben, z. B. mit {Layoutnummer}.');
        next.template = template;
      }
      if (t === 'select') {
        const seen = new Set<string>();
        next.options = String(d.get('options') ?? '').split('\n').map((s) => s.trim())
          .filter((s) => s && !seen.has(s) && seen.add(s));
      }
      await saveLineField(next);
      await onSaved?.(next);
      toast('Verkaufs-Feld gespeichert');
    },
  });
  const sel = dlg.querySelector<HTMLSelectElement>('select[name=type]')!;
  const sync = () => dlg.querySelectorAll<HTMLElement>('[data-for]').forEach((el) => { el.hidden = el.dataset.for !== sel.value; });
  sel.addEventListener('change', sync);
  sync();
  bindTemplate(dlg, vars.filter((x) => x.key !== f?.key));
  dlg.querySelector<HTMLInputElement>('input[name=label]')?.focus();
}
