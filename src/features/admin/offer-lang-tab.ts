import { errorText } from '@/core/errors';
import { readXlsx, writeXlsx } from '@/core/xlsx';
import type { Catalog } from '@/data/catalog-repo';
import { getLangDict, saveLangDict } from '@/data/offer-layout-repo';
import { LANGS, SYS, collectTexts, emptyDict, langName, sysDefault, type ForeignLang, type LangDict } from '@/domain/offer-i18n';
import type { GlobalVar, LayoutBlock, OfferTemplates } from '@/domain/offer-layout';
import { esc, toast } from '@/ui/dom';

/**
 * 0.413–0.412 Admin › Angebots-Layout › Sprachen (Basti 2026-12-07).
 * Eine Liste aller Texte, die im Angebot vorkommen können, mit der Übersetzung in der gewählten Sprache:
 * feste Wörter (mitgeliefert, änderbar), Katalogtexte, Text-Bausteine der Vorlagen, globale Variablen.
 * Oben je Sprache „Was fehlt noch?“, dazu Excel-Export/-Import für alle Sprachen auf einmal.
 * Leere Übersetzung = im Angebot bleibt der deutsche Text.
 */

export interface LangTabCtx {
  c: Catalog;
  templates: () => OfferTemplates;
  /** Vorlagen speichern (mit Verzögerung) */
  saveTemplates: () => void;
  globals: () => GlobalVar[];
  saveGlobals: () => Promise<void>;
}

type Kind = 'sys' | 'cat' | 'blk' | 'var';
interface Row { key: string; kind: Kind; group: string; de: string; where: string }

// Zustand bleibt beim Neuzeichnen erhalten
let dicts: Record<ForeignLang, LangDict> | null = null;
let lang: ForeignLang = 'en';
let onlyMissing = false;
/** 0.415: nur Texte, deren Deutsch sich geändert hat */
let onlyCheck = false;
let search = '';
let group = '';
let limit = 150;
/** selbst hinzugefügte Begriffe, solange sie noch keine Übersetzung haben */
const extra = new Set<string>();
const saveTimers: Partial<Record<ForeignLang, number>> = {};

const hasLetters = (s: string) => /[A-Za-zÄÖÜäöüß]{2,}/.test(s);
const norm = (s: string) => s.replace(/\r\n?/g, '\n');

export function drawLangTab(host: HTMLElement, ctx: LangTabCtx): void {
  if (!dicts) {
    host.innerHTML = '<p class="muted">Übersetzungen werden geladen …</p>';
    void Promise.all(LANGS.map((l) => getLangDict(l.code))).then((ds) => {
      dicts = Object.fromEntries(LANGS.map((l, i) => [l.code, ds[i]])) as Record<ForeignLang, LangDict>;
      if (host.isConnected) drawLangTab(host, ctx);
    }).catch((e) => { host.innerHTML = `<p class="err">Übersetzungen konnten nicht geladen werden: ${esc(errorText(e))}</p>`; });
    return;
  }
  const D = dicts;

  // ---------- alle Texte sammeln ----------
  const textBlocks = () => {
    const out: { b: LayoutBlock; where: string }[] = [];
    for (const t of ctx.templates().items) {
      const add = (bs: LayoutBlock[] | undefined, where: string) => { for (const b of bs ?? []) if (b.kind === 'text' && hasLetters(b.text ?? '')) out.push({ b, where: `${t.name} · ${where}` }); };
      add(t.first, 'Kopf/Fuß Erstseite');
      add(t.follow, 'Kopf/Fuß Folgeseiten');
      for (const p of t.pages) add(p.blocks, p.title);
      add(t.tile?.blocks, 'Positions-Kachel');
    }
    return out;
  };
  function buildRows(): Row[] {
    const rows: Row[] = [];
    const seen = new Set<string>();
    const push = (r: Row) => { if (!seen.has(r.key)) { seen.add(r.key); rows.push(r); } };
    for (const de of Object.keys(SYS)) push({ key: `sys|${de}`, kind: 'sys', group: 'Feste Wörter', de, where: '' });
    for (const { b, where } of textBlocks()) { const de = norm(b.text!).trim(); push({ key: `blk|${de}`, kind: 'blk', group: 'Text-Bausteine', de, where }); }
    for (const g of ctx.globals()) if (g.name.trim() && hasLetters(g.value)) push({ key: `var|${g.name}`, kind: 'var', group: 'Globale Variablen', de: norm(g.value).trim(), where: `{${g.name}}` });
    const tableCols = ctx.templates().items.flatMap((t) => (t.table?.cols ?? []).map((c) => ({ de: c.label, where: `${t.name} · Spalte Positionsübersicht` })));
    for (const e of collectTexts(ctx.c as never, tableCols)) push({ key: `cat|${e.de}`, kind: 'cat', group: e.group, de: e.de, where: e.where });
    // eigene Begriffe und Übersetzungen, die zu keinem aktuellen Text mehr gehören
    const more = new Set<string>([...extra, ...LANGS.flatMap((l) => Object.keys(D[l.code].cat))]);
    for (const de of more) if (!seen.has(`cat|${de}`)) push({ key: `cat|${de}`, kind: 'cat', group: 'Weitere Begriffe', de, where: 'z. B. Werte aus Infofeldern' });
    return rows;
  }

  // ---------- lesen / schreiben ----------
  const blocksOf = (de: string) => textBlocks().map((x) => x.b).filter((b) => norm(b.text ?? '').trim() === de);
  const varOf = (key: string) => ctx.globals().find((g) => `var|${g.name}` === key);
  function get(r: Row, l: ForeignLang): string {
    if (r.kind === 'sys') return D[l].sys[r.de] ?? sysDefault(r.de, l);
    if (r.kind === 'cat') return D[l].cat[r.de] ?? '';
    if (r.kind === 'blk') return blocksOf(r.de).find((b) => b.tr?.[l]?.trim())?.tr?.[l] ?? '';
    return varOf(r.key)?.tr?.[l] ?? '';
  }
  /** was ohne eigene Übersetzung im Angebot stünde (nur Text-Bausteine: Wörterbuch) */
  const fallback = (r: Row, l: ForeignLang) => (r.kind === 'blk' ? D[l].cat[r.de] ?? D[l].sys[r.de] ?? sysDefault(r.de, l) : '');
  const missing = (r: Row, l: ForeignLang) => !get(r, l).trim() && !fallback(r, l).trim();
  /** 0.415: bisheriger deutscher Text, wenn die Übersetzung geprüft werden soll */
  function checkOf(r: Row, l: ForeignLang): string | undefined {
    if (r.kind === 'cat') return D[l].check?.[r.de];
    if (r.kind === 'blk') return blocksOf(r.de).find((b) => b.trOld !== undefined && b.tr?.[l])?.trOld;
    if (r.kind === 'var') { const g = varOf(r.key); return g?.tr?.[l] ? g.trOld : undefined; }
    return undefined;
  }
  function clearCheck(r: Row, l: ForeignLang, quiet = false) {
    if (checkOf(r, l) === undefined) return;
    if (r.kind === 'cat') { delete D[l].check![r.de]; queueDict(l, quiet); }
    else if (r.kind === 'blk') { for (const b of blocksOf(r.de)) delete b.trOld; ctx.saveTemplates(); }
    else if (r.kind === 'var') { const g = varOf(r.key); if (g) delete g.trOld; varsChanged = true; if (!quiet) void flushVars(); }
  }
  let varsChanged = false;
  /** Übersetzung setzen; true = geändert */
  function set(r: Row, l: ForeignLang, v0: string, quiet = false): boolean {
    const v = norm(v0);
    if (v === get(r, l)) return false;
    const blank = !v.trim();
    if (r.kind === 'sys') { if (blank || v === sysDefault(r.de, l)) delete D[l].sys[r.de]; else D[l].sys[r.de] = v; queueDict(l, quiet); }
    else if (r.kind === 'cat') { if (blank) delete D[l].cat[r.de]; else D[l].cat[r.de] = v; queueDict(l, quiet); }
    else if (r.kind === 'blk') {
      for (const b of blocksOf(r.de)) {
        if (blank) { if (b.tr) { delete b.tr[l]; if (!Object.keys(b.tr).length) delete b.tr; } } else b.tr = { ...b.tr, [l]: v };
      }
      ctx.saveTemplates();
    } else {
      const g = varOf(r.key);
      if (!g) return false;
      if (blank) { if (g.tr) { delete g.tr[l]; if (!Object.keys(g.tr).length) delete g.tr; } } else g.tr = { ...g.tr, [l]: v };
      varsChanged = true;
      if (!quiet) void flushVars();
    }
    return true;
  }
  async function flushVars() {
    if (!varsChanged) return;
    varsChanged = false;
    try { await ctx.saveGlobals(); } catch (e) { toast(`Globale Variablen nicht gespeichert: ${errorText(e)}`, 'err'); }
  }
  let status: 'saved' | 'dirty' | 'saving' | 'error' = 'saved';
  function queueDict(l: ForeignLang, quiet: boolean) {
    status = 'dirty'; showStatus();
    clearTimeout(saveTimers[l]);
    saveTimers[l] = window.setTimeout(() => void flushDict(l), quiet ? 0 : 700);
  }
  async function flushDict(l: ForeignLang) {
    status = 'saving'; showStatus();
    try { await saveLangDict(l, D[l]); status = 'saved'; } catch (e) { status = 'error'; toast(`${langName(l)} nicht gespeichert: ${errorText(e)}`, 'err'); }
    showStatus();
  }

  // ---------- zeichnen ----------
  let rows = buildRows();
  const root = document.createElement('div');
  root.className = 'lt';
  host.innerHTML = '';
  host.append(root);
  let shown: Row[] = [];

  function showStatus() {
    const el = root.querySelector<HTMLElement>('[data-lt-status]');
    if (!el) return;
    el.textContent = status === 'saving' ? 'speichert …' : status === 'dirty' ? 'ungespeichert …' : status === 'error' ? 'nicht gespeichert!' : '✓ gespeichert';
    el.className = `small ${status === 'error' ? 'err' : 'muted'}`;
  }
  function langsHtml() {
    return LANGS.map((l) => {
      const miss = rows.filter((r) => missing(r, l.code)).length;
      const chk = rows.filter((r) => checkOf(r, l.code) !== undefined).length;
      const pct = rows.length ? Math.floor(((rows.length - miss) / rows.length) * 100) : 100;
      return `<button type="button" class="lt-lang${l.code === lang ? ' on' : ''}" data-lt-lang="${l.code}" aria-pressed="${l.code === lang}">
        <span class="lt-lname"><span aria-hidden="true">${l.flag}</span> ${esc(l.name)}</span>
        <span class="lt-bar"><i style="width:${pct}%"></i></span>
        <span class="small ${miss ? 'muted' : 'ok'}">${miss ? `${pct} % · ${miss} fehlen` : '✓ vollständig'}</span>${chk ? `<span class="small alang-chk" style="margin:0">⚠ ${chk} zu prüfen</span>` : ''}</button>`;
    }).join('');
  }
  function groupsHtml() {
    const groups = [...new Set(rows.map((r) => r.group))];
    const cnt = (g: string) => rows.filter((r) => (!g || r.group === g) && missing(r, lang)).length;
    return `<option value="">Alle Bereiche${cnt('') ? ` (${cnt('')} fehlen)` : ''}</option>${groups.map((g) => `<option value="${esc(g)}"${g === group ? ' selected' : ''}>${esc(g)}${cnt(g) ? ` (${cnt(g)} fehlen)` : ' ✓'}</option>`).join('')}`;
  }
  function draw() {
    rows = buildRows();
    if (group && !rows.some((r) => r.group === group)) group = '';
    const q = search.trim().toLowerCase();
    const filtered = rows.filter((r) => (!group || r.group === group) && (!onlyMissing || missing(r, lang)) && (!onlyCheck || checkOf(r, lang) !== undefined)
      && (!q || r.de.toLowerCase().includes(q) || r.where.toLowerCase().includes(q) || get(r, lang).toLowerCase().includes(q)));
    shown = filtered.slice(0, limit);
    const ln = langName(lang);
    root.innerHTML = `
      <h3 class="lt-h">Was fehlt noch?</h3>
      <div class="lt-langs" data-lt-langs>${langsHtml()}</div>
      <div class="toolbar lt-tools">
        <input type="search" data-lt-search placeholder="Suchen …" value="${esc(search)}" aria-label="Suchen" />
        <select data-lt-group aria-label="Bereich">${groupsHtml()}</select>
        <label class="ol-check small"><input type="checkbox" data-lt-missing${onlyMissing ? ' checked' : ''} /> nur fehlende</label>
        <label class="ol-check small"><input type="checkbox" data-lt-check${onlyCheck ? ' checked' : ''} /> nur „zu prüfen“</label>
        <span class="spacer"></span>
        <span class="small muted" data-lt-status></span>
        <button type="button" class="btn" data-lt="add" title="Begriff hinzufügen, der nicht in der Liste steht (z. B. ein Wert aus einem Infofeld)">+ Begriff</button>
        <button type="button" class="btn" data-lt="export" title="Alle Texte mit allen Sprachen als Excel-Datei">⬇ Excel exportieren</button>
        <label class="btn file-btn" title="Ausgefüllte Excel-Datei wieder einlesen">⬆ Excel importieren<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-lt-import hidden /></label>
      </div>
      <p class="muted small">Leer = im ${esc(ln)}en Angebot bleibt der deutsche Text (z. B. VZO, VM45). Soll ein Text bewusst gleich bleiben, „= DE“ antippen – dann zählt er nicht mehr als fehlend.
        Platzhalter wie {0} oder {Summe netto} bitte unverändert übernehmen. Feste Wörter sind mitgeliefert und lassen sich überschreiben (↺ = wieder Vorschlag).</p>
      <div class="lt-table" role="table">
        <div class="lt-row lt-head" role="row"><span>Bereich</span><span>Deutsch</span><span>${esc(ln)}</span><span></span></div>
        ${shown.map((r, i) => {
          const v = get(r, lang);
          const fb = fallback(r, lang);
          const def = r.kind === 'sys' ? sysDefault(r.de, lang) : '';
          const changed = r.kind === 'sys' && D[lang].sys[r.de] !== undefined;
          const old = checkOf(r, lang);
          return `<div class="lt-row${missing(r, lang) ? ' miss' : ''}${old !== undefined ? ' chk' : ''}" role="row" data-i="${i}">
            <span class="lt-where"><b>${esc(r.group)}</b>${r.where ? `<br /><span class="muted">${esc(r.where)}</span>` : ''}</span>
            <span class="lt-de">${esc(r.de)}${old !== undefined ? `<span class="lt-old small">⚠ Deutsch geändert – vorher: „${esc(old)}“ <button type="button" class="btn small" data-lt-ok title="Übersetzung passt zum neuen Text">✓ passt</button></span>` : ''}</span>
            <textarea data-lt-val rows="${Math.min(8, Math.max(1, Math.max(r.de.split('\n').length, v.split('\n').length)))}" aria-label="${esc(ln)}" placeholder="${esc(fb ? `aus festen Wörtern: ${fb}` : def ? def : 'leer = deutsch')}">${esc(v)}</textarea>
            <span class="lt-act"><button type="button" class="btn small ghost" data-lt-same title="Text bleibt wie auf Deutsch">= DE</button>${changed ? `<button type="button" class="icon-btn" data-lt-reset title="Vorschlag wiederherstellen: ${esc(def)}" aria-label="Vorschlag wiederherstellen">↺</button>` : ''}</span>
          </div>`;
        }).join('') || `<p class="muted lt-empty">${onlyMissing ? `Für ${esc(ln)} fehlt hier nichts mehr. 🎉` : 'Keine Texte gefunden.'}</p>`}
      </div>
      ${filtered.length > shown.length ? `<p class="lt-more"><button type="button" class="btn" data-lt="more">Weitere ${Math.min(300, filtered.length - shown.length)} von ${filtered.length - shown.length} zeigen</button></p>` : ''}`;
    showStatus();
  }
  const refreshCounts = () => {
    const el = root.querySelector('[data-lt-langs]'); if (el) el.innerHTML = langsHtml();
    const g = root.querySelector('[data-lt-group]'); if (g) g.innerHTML = groupsHtml();
  };

  // ---------- Excel ----------
  function exportXlsx() {
    const head = ['Schlüssel', 'Bereich', 'Wo', 'Deutsch', ...LANGS.map((l) => l.name)];
    const data = rows.map((r) => [r.key, r.group, r.where, r.de, ...LANGS.map((l) => get(r, l.code))]);
    const blob = writeXlsx([head, ...data], { sheetName: 'Übersetzungen', widths: [12, 18, 24, 50, ...LANGS.map(() => 50)], hidden: [0] });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Angebot-Uebersetzungen ${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    toast(`${rows.length} Texte exportiert – Spalten ${LANGS.map((l) => l.name).join(', ')} ausfüllen und wieder importieren.`);
  }
  async function importXlsx(file: File) {
    const table = await readXlsx(file);
    const head = (table[0] ?? []).map((h) => h.trim().toLowerCase());
    const iKey = head.indexOf('schlüssel');
    const iDe = head.indexOf('deutsch');
    const cols = LANGS.map((l) => ({ l: l.code, i: head.findIndex((h) => h === l.name.toLowerCase() || h === l.code) })).filter((x) => x.i >= 0);
    if (iDe < 0 || !cols.length) throw new Error(`In der ersten Zeile fehlen die Spalten „Deutsch“ und ${LANGS.map((l) => `„${l.name}“`).join('/')}. Bitte die exportierte Datei verwenden.`);
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const byDe = new Map<string, Row>();
    for (const r of rows) if (!byDe.has(r.de) || r.kind === 'cat') byDe.set(r.de, r);
    let n = 0, added = 0, unknown = 0;
    const touched = new Set<ForeignLang>();
    for (const line of table.slice(1)) {
      const de = norm(line[iDe] ?? '').trim();
      let r = (iKey >= 0 ? byKey.get(line[iKey] ?? '') : undefined) ?? byDe.get(de);
      const any = cols.some((c) => (line[c.i] ?? '').trim());
      if (!r) {
        if (!de || !any) { if (de) unknown++; continue; }
        r = { key: `cat|${de}`, kind: 'cat', group: 'Weitere Begriffe', de, where: '' };
        byDe.set(de, r); byKey.set(r.key, r); added++;
      }
      for (const c of cols) {
        if (set(r, c.l, line[c.i] ?? '', true)) { n++; if (r.kind === 'cat') clearCheck(r, c.l, true); if (r.kind === 'sys' || r.kind === 'cat') touched.add(c.l); }
      }
    }
    for (const l of touched) { clearTimeout(saveTimers[l]); await flushDict(l); }
    await flushVars();
    draw();
    toast(n ? `${n} Übersetzungen übernommen${added ? `, davon ${added} neue Begriffe` : ''}.` : 'Keine Änderungen gefunden – alles war schon so.');
  }

  // ---------- Ereignisse ----------
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const lb = t.closest<HTMLElement>('[data-lt-lang]');
    if (lb) { lang = lb.dataset.ltLang as ForeignLang; limit = 150; draw(); return; }
    const row = t.closest<HTMLElement>('[data-i]');
    const r = row ? shown[Number(row.dataset.i)] : undefined;
    if (r && t.closest('[data-lt-same]')) {
      const ta = row!.querySelector<HTMLTextAreaElement>('[data-lt-val]')!;
      ta.value = r.de; set(r, lang, r.de); row!.classList.remove('miss'); refreshCounts(); return;
    }
    if (r && t.closest('[data-lt-ok]')) { clearCheck(r, lang); row!.classList.remove('chk'); row!.querySelector('.lt-old')?.remove(); refreshCounts(); return; }
    if (r && t.closest('[data-lt-reset]')) { set(r, lang, ''); draw(); return; }
    const act = t.closest<HTMLElement>('[data-lt]')?.dataset.lt;
    if (act === 'more') { limit += 300; draw(); }
    else if (act === 'export') exportXlsx();
    else if (act === 'add') {
      const de = prompt('Deutscher Begriff, genau wie er im Angebot steht (z. B. ein Wert aus einem Infofeld):')?.trim();
      if (!de) return;
      extra.add(de); search = de; group = ''; onlyMissing = false; draw();
      root.querySelector<HTMLTextAreaElement>('[data-lt-val]')?.focus();
    }
  });
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-lt-search]')) {
      search = t.value; limit = 150;
      const pos = t.selectionStart;
      draw();
      const s = root.querySelector<HTMLInputElement>('[data-lt-search]')!; s.focus(); s.setSelectionRange(pos, pos);
      return;
    }
    if (t.matches('[data-lt-val]')) {
      const row = t.closest<HTMLElement>('[data-i]');
      const r = row ? shown[Number(row.dataset.i)] : undefined;
      if (!r) return;
      set(r, lang, t.value);
      if (r.kind === 'cat' && checkOf(r, lang) !== undefined) { clearCheck(r, lang); row!.classList.remove('chk'); row!.querySelector('.lt-old')?.remove(); }
      row!.classList.toggle('miss', missing(r, lang));
    }
  });
  root.addEventListener('change', async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-lt-val]')) { refreshCounts(); return; }
    if (t.matches('[data-lt-group]')) { group = t.value; limit = 150; draw(); return; }
    if (t.matches('[data-lt-missing]')) { onlyMissing = t.checked; limit = 150; draw(); return; }
    if (t.matches('[data-lt-check]')) { onlyCheck = t.checked; limit = 150; draw(); return; }
    if (t.matches('[data-lt-import]')) {
      const f = t.files?.[0]; t.value = '';
      if (!f) return;
      try { await importXlsx(f); } catch (err) { toast(`Import fehlgeschlagen: ${errorText(err)}`, 'err'); }
    }
  });
  draw();
}

/** für Tests/Neuladen: Wörterbücher beim nächsten Zeichnen neu holen */
export function resetLangTab(): void { dicts = null; }
export { emptyDict };
