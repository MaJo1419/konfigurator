import { errorText } from '@/core/errors';
import { newId, saveCodeTemplates, type Catalog } from '@/data/catalog-repo';
import { displayName, isGroup, nameMatches, type Asset } from '@/domain/catalog';
import {
  assetInput, assetSlots, buildCode, checkTemplate, choiceCodeKey, cleanCodeTemplates, cleanCodeText, CODE_MAX, covers, normCodeParts, duplicateCodes, nameKey, templateOfAsset,
  type CodePart, type CodeSlot, type CodeTemplate,
} from '@/domain/machine-code';
import { kurzPrefix } from '@/domain/placement';
import { codeList, codeListCsv } from '@/domain/machine-code-list';
import { getProjects } from '@/data/projects-repo';
import { openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

/**
 * Maschinencode (Basti 2026-12-08): Admin → Assets → „Maschinencode“.
 * Code-Vorlagen mit Bausteinen (seit 0.438 alles frei: Kurzzeichen, Name, Nr., WW, Variablen, GO, NGO, Trenner, Text in eigener
 * Reihenfolge), Vorschau und längster Code je Maschine (rot über 40 Zeichen), Zuordnung zu vielen Assets auf einmal
 * („Regel übertragen…“), Warnung bei doppelten Codes. Gespeichert wird alles zusammen (settings/codeTemplates).
 */

/** ungespeicherte Änderungen überleben das Neuzeichnen, wenn sich der Katalog ändert */
let draft: { list: CodeTemplate[]; saved: string; open: string | null } | null = null;

const KIND_LABEL: Record<CodePart['kind'], string> = { free: '', kurz: 'Kurzzeichen', name: 'Name', nr: 'Asset-Nr.', sep: 'Trenner', text: 'Text', ww: 'WW-Seite', var: 'Variable', go: 'GO', ngo: 'NGO' };
const machines = (c: Catalog) => c.assets.filter((a) => !isGroup(a));
const src = (c: Catalog) => ({ types: c.types, ngos: c.ngos, ngoTemplates: c.ngoTemplates });

/**
 * opts.assetId (0.439, Basti 2026-12-09): Editor direkt auf der Asset-Seite – zeigt nur die Regel dieses Assets,
 * ohne Regel: neu anlegen oder von einer anderen übernehmen; „Nur für dieses Asset“ spaltet eine eigene Regel ab.
 * Darunter bleibt alles eine gemeinsame Vorlage (settings/codeTemplates), so gibt es auch mehrere Regeln je Art.
 */
export function renderCodeTab(panel: HTMLElement, c: Catalog, opts: { assetId?: string } = {}): void {
  const savedNow = JSON.stringify(cleanCodeTemplates(c.codeTemplates ?? []));
  const own = opts.assetId;
  let d: NonNullable<typeof draft>;
  if (own) d = { list: cleanCodeTemplates(c.codeTemplates ?? []), saved: savedNow, open: null };
  else {
    if (!draft || draft.saved === JSON.stringify(cleanCodeTemplates(draft.list))) {
      draft = { list: cleanCodeTemplates(c.codeTemplates ?? []), saved: savedNow, open: draft?.open ?? null };
    } else draft.saved = savedNow;
    d = draft;
  }
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const me = own ? byId.get(own) : undefined;
  const syncOpen = () => {
    if (own) d.open = templateOfAsset(own, d.list)?.id ?? null;
    else if (!d.list.some((t) => t.id === d.open)) d.open = d.list[0]?.id ?? null;
  };
  syncOpen();
  const dirty = () => JSON.stringify(cleanCodeTemplates(d.list)) !== d.saved;
  const cur = () => d.list.find((t) => t.id === d.open);

  /** Namen, die die zugeordneten Maschinen anbieten (ohne Zuordnung: alle Maschinen) */
  /**
   * Basti 2026-12-08: zur Auswahl nur GO/NGO/Variablen der passenden Maschinen – die zugeordneten Assets,
   * solange noch keine zugeordnet sind die, deren Name den Vorlagennamen enthält (z. B. alle „VZO …“)
   */
  const sourceOf = (t: CodeTemplate): { list: Asset[]; how: 'members' | 'name' | 'none' } => {
    const members = t.assets.map((id) => byId.get(id)).filter((a): a is Asset => !!a);
    if (members.length) return { list: members, how: 'members' };
    const named = machines(c).filter((a) => nameMatches(t.name, a.name));
    return named.length ? { list: named, how: 'name' } : { list: [], how: 'none' };
  };
  const slotsOf = (t: CodeTemplate): CodeSlot[] => {
    const all = sourceOf(t).list.flatMap((a) => assetSlots(a, src(c)));
    const seen = new Map<string, CodeSlot>();
    for (const s of all) {
      const k = `${s.kind}|${nameKey(s.name)}`;
      const had = seen.get(k);
      if (!had) seen.set(k, s.kind === 'ngo-choice' ? { ...s, choices: [...s.choices] } : s);
      else if (had.kind === 'ngo-choice' && s.kind === 'ngo-choice') {
        for (const ch of s.choices) if (!had.choices.some((x) => choiceCodeKey(x.label) === choiceCodeKey(ch.label))) had.choices.push(ch);
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  };

  const namesFor = (slots: CodeSlot[], kind: CodePart['kind']) => {
    const ok = (s: CodeSlot) => (kind === 'var' ? s.kind === 'var' || s.kind === 'ngo-number' : kind === 'go' ? s.kind === 'go' || s.kind === 'ngo-bool' : s.kind.startsWith('ngo'));
    return [...new Set(slots.filter(ok).map((s) => s.name))];
  };

  const partHtml = (p: CodePart, i: number, slots: CodeSlot[], first: Asset | undefined) => {
    const head = `${dragHandleHtml()}<span class="mc-kind mc-${p.kind}">${KIND_LABEL[p.kind]}</span>`;
    const del = '<button type="button" class="icon-btn" data-mc-act="del-part" title="Baustein entfernen" aria-label="Baustein entfernen">🗑</button>';
    let body = '';
    if (p.kind === 'sep') body = `<label class="mc-f">Zeichen <input data-mc="text" value="${esc(p.text)}" maxlength="3" size="3" /></label>`;
    else if (p.kind === 'text') body = `<label class="mc-f grow">Text <input data-mc="text" value="${esc(p.text)}" maxlength="20" /></label>`;
    else if (p.kind === 'ww') body = '<span class="muted small">schreibt WWR oder WWL (Assets ohne Werkzeugwechselseite: nichts)</span>';
    else if (p.kind === 'kurz') body = `<span class="muted small">Kurzzeichen des Assets (z. B. ${esc(first ? kurzPrefix(first) : 'VZO')})</span>`;
    else if (p.kind === 'name') body = `<span class="muted small">Name des Assets ohne Leer- und Sonderzeichen (z. B. ${esc(first ? cleanCodeText(first.name) || '–' : 'Zerspaner')})</span>`;
    else if (p.kind === 'nr') body = `<span class="muted small">Asset-Nr. (z. B. ${esc(first?.id ?? '00012')})</span>`;
    else if (p.kind === 'free') return '';
    else {
      const names = namesFor(slots, p.kind);
      const known = names.some((n) => nameKey(n) === nameKey(p.name));
      const sel = `<label class="mc-f grow">Name <select data-mc="name">
          ${known || !p.name ? '' : `<option value="${esc(p.name)}" selected>${esc(p.name)} (fehlt)</option>`}
          <option value=""${p.name ? '' : ' selected'}>– wählen –</option>
          ${names.map((n) => `<option value="${esc(n)}"${nameKey(n) === nameKey(p.name) ? ' selected' : ''}>${esc(n)}</option>`).join('')}
        </select></label>`;
      if (p.kind === 'var') {
        body = `${sel}<label class="mc-f">davor <input data-mc="prefix" value="${esc(p.prefix ?? '')}" maxlength="6" size="5" placeholder="z. B. R" /></label>
          <label class="mc-f">dahinter <input data-mc="suffix" value="${esc(p.suffix ?? '')}" maxlength="6" size="5" /></label>`;
      } else {
        const slot = slots.find((s) => nameKey(s.name) === nameKey(p.name));
        if (slot?.kind === 'ngo-choice' && p.kind === 'ngo') {
          // 0.438 (Basti): Haken = dieser NGO-Baustein schreibt den Baustein der Gruppe; so können Teile einer
          // Mehrfachauswahl an verschiedenen Stellen im Code stehen (Gruppe mehrmals einfügen, Haken verteilen)
          body = `${sel}<div class="mc-choices">${slot.choices.map((ch) => {
            const k = choiceCodeKey(ch.label);
            const on = covers(p, ch.label);
            return `<div class="mc-choice${on ? '' : ' off'}"><label class="mc-choice-h"><input type="checkbox" data-mc="only" data-key="${esc(k)}"${on ? ' checked' : ''} title="Haken = steht an dieser Stelle im Code" /> ${esc(ch.label)}</label>
              <input data-mc="choice" data-key="${esc(k)}" value="${esc(p.codes?.[k] ?? '')}" placeholder="${esc(ch.kurz || '–')}" title="leer = Kurzzeichen des Bausteins" maxlength="10" size="8"${on ? '' : ' disabled'} /></div>`;
          }).join('')}</div>${slot.multi ? '<p class="muted small mc-hint">Mehrere wählbar: gewählte Bausteine stehen hintereinander. Für eine andere Stelle im Code diese NGO noch einmal einfügen und die Haken verteilen.</p>' : ''}`;
        } else {
          const kurz = slot && 'kurz' in slot ? slot.kurz : '';
          body = `${sel}<label class="mc-f">Kürzel <input data-mc="code" value="${esc(p.code ?? '')}" placeholder="${esc(kurz || 'Kürzel')}" maxlength="10" size="8" /></label>`;
        }
      }
    }
    return `<li class="mc-part card" data-i="${i}">${head}<div class="mc-body">${body}</div>${del}</li>`;
  };

  const memberRows = (t: CodeTemplate, dups: Map<string, string[]>) => {
    const dupIds = new Set([...dups.values()].flat());
    return t.assets.map((id) => byId.get(id)).filter((a): a is Asset => !!a).map((a) => {
      const chk = checkTemplate(t, a, src(c));
      const code = buildCode(t, assetInput(a, src(c)));
      const notes = [
        chk.missing.length ? `fehlt: ${chk.missing.join(', ')}` : '',
        chk.wrongKind.length ? `falsche Art: ${chk.wrongKind.join(', ')}` : '',
        chk.noCode.length ? `ohne Kürzel: ${chk.noCode.join(', ')}` : '',
        chk.uncovered.length ? `nicht im Code: ${chk.uncovered.join(', ')}` : '',
        chk.twice.length ? `doppelt im Code: ${chk.twice.join(', ')}` : '',
        dupIds.has(a.id) ? 'gleicher Code wie ein anderes Asset' : '',
      ].filter(Boolean);
      return `<tr class="${chk.maxLen > CODE_MAX || dupIds.has(a.id) ? 'mc-bad' : ''}">
        <td>${esc(a.id)}</td><td>${esc(kurzPrefix(a))}</td><td>${esc(displayName(a))}</td>
        <td><code>${esc(code)}</code></td>
        <td class="${chk.maxLen > CODE_MAX ? 'err' : ''}">${chk.maxLen}</td>
        <td class="small">${notes.map((n) => `<span class="warn-text">${esc(n)}</span>`).join('<br>')}</td>
        <td><button type="button" class="icon-btn" data-mc-act="unassign" data-id="${esc(a.id)}" title="Aus der Vorlage nehmen" aria-label="Aus der Vorlage nehmen">✕</button></td>
      </tr>`;
    }).join('');
  };

  const editHtml = (t: CodeTemplate, dups: Map<string, string[]>) => { const slots = slotsOf(t); const first = own && me ? me : t.assets.map((id) => byId.get(id)).find((a): a is Asset => !!a); return `<section class="mc-edit">
          <div class="mc-row">
            <label class="mc-f grow">Name der Vorlage <input data-mc-tpl="name" value="${esc(t.name)}" maxlength="40" /></label>
            <button type="button" class="btn danger" data-mc-act="del-tpl">Vorlage löschen</button>
          </div>
          <h3>Bausteine</h3>
          ${(() => {
            const sc = sourceOf(t);
            const n = sc.list.length;
            return `<p class="muted small mc-source">${sc.how === 'members' ? `Zur Auswahl stehen nur Variablen, GO und NGO der ${n} zugeordneten Asset${n === 1 ? '' : 's'}.`
              : sc.how === 'name' ? `Noch keine Assets zugeordnet – zur Auswahl stehen Variablen, GO und NGO der ${n} Asset${n === 1 ? '' : 's'}, deren Name „${esc(t.name.trim())}“ enthält.`
                : `<span class="warn-text">Kein Asset passt zu „${esc(t.name.trim())}“ – bitte unten mit „Regel übertragen…“ Assets zuordnen, dann erscheinen ihre Variablen, GO und NGO.</span>`}</p>`;
          })()}
          <ol class="mc-parts">
            ${t.parts.map((p, i) => partHtml(p, i, slots, first)).join('')}
          </ol>
          <div class="mc-add">
            <span class="muted small">Hinzufügen:</span>
            <button type="button" class="btn" data-mc-act="add" data-kind="kurz">＋ Kurzzeichen</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="name">＋ Name</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="nr">＋ Asset-Nr.</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="sep">＋ Trenner</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="ww">＋ WW-Seite</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="var">＋ Variable</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="go">＋ GO</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="ngo">＋ NGO</button>
            <button type="button" class="btn" data-mc-act="add" data-kind="text">＋ Text</button>
          </div>
          <p class="mc-sample">Beispiel (Grundausführung${first ? ` von ${esc(displayName(first))}` : ''}): <code>${esc(first ? buildCode(t, assetInput(first, src(c))) : '–')}</code></p>
          <p class="muted small">Variablen schreiben ihren Wert (Komma wird „K“, z. B. 5,5 → 5K5). GO und NGO „Ja/Nein“ schreiben ihr Kürzel nur, wenn eingeschaltet.
            NGO-Auswahl schreibt das Kürzel des gewählten Bausteins – leer gelassen gilt das Kurzzeichen des Bausteins (grau). Erlaubt sind nur Buchstaben, Ziffern, „-“, „_“ und „.“.
            Ist an einer Position der Text einer NGO von Hand geändert, bekommt der Code „-S“ (Sonderausführung).</p>
          <div class="mc-row"><h3 class="grow">Zugeordnete Assets (${t.assets.length})</h3>
            <button type="button" class="btn accent" data-mc-act="assign">Regel übertragen…</button></div>
          ${t.assets.length ? `<div class="table-wrap"><table class="mc-members">
            <thead><tr><th>Nr.</th><th>Kurzz.</th><th>Maschine</th><th>Code (Grundausführung)</th><th title="längster möglicher Code inkl. -S">max. Länge</th><th>Hinweise</th><th></th></tr></thead>
            <tbody>${memberRows(t, dups)}</tbody></table></div>` : '<p class="muted">Noch keine Assets zugeordnet. Mit „Regel übertragen…“ auswählen.</p>'}
        </section>`; };
  /** Regeln zum Übernehmen: passende zuerst (gleiches Kurzzeichen, Name enthält den Regelnamen) */
  const suggestedTemplates = () => {
    const score = (x: CodeTemplate) => (me && (nameMatches(x.name, me.name) || x.assets.some((id) => byId.get(id) && kurzPrefix(byId.get(id)) === kurzPrefix(me))) ? 0 : 1);
    return [...d.list].sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name, 'de'));
  };
  const draw = () => {
    syncOpen();
    const t = cur();
    const dups = duplicateCodes(machines(c), d.list, src(c));
    const others = d.list.filter((x) => x !== t);
    const head = own ? `
      <div class="toolbar">
        <p class="muted grow"><strong>Maschinencode</strong> dieses Assets – Bausteine in eigener Reihenfolge (höchstens ${CODE_MAX} Zeichen).
          Mit „Übertragen…“ gilt dieselbe Regel für weitere Assets; geändert wird sie dann für alle zusammen. Übersicht aller Regeln: Admin → Maschinencode.</p>
        <button type="button" class="btn accent" data-mc-act="save"${dirty() ? '' : ' disabled'}>Code-Regel speichern</button>
      </div>
      ${t ? `<div class="mc-own card"><span class="grow">Regel <strong>${esc(t.name)}</strong> · gilt für ${t.assets.length === 1 ? 'nur dieses Asset' : `${t.assets.length} Assets`}</span>
          ${t.assets.length > 1 ? '<button type="button" class="btn" data-mc-act="split" title="Kopie der Regel nur für dieses Asset – die anderen behalten die bisherige">Nur für dieses Asset</button>' : ''}
          <button type="button" class="btn accent" data-mc-act="assign">Übertragen…</button></div>`
        : `<div class="mc-own card"><span class="grow warn-text">Noch keine Code-Regel – der Code ist nur das Kurzzeichen.</span>
          <button type="button" class="btn accent" data-mc-act="new">＋ Eigene Regel anlegen</button>
          ${others.length ? `<label class="mc-f">oder übernehmen von <select data-mc-take><option value="">– Regel wählen –</option>${suggestedTemplates().map((x) => `<option value="${esc(x.id)}">${esc(x.name)} (${x.assets.length} Asset${x.assets.length === 1 ? '' : 's'})</option>`).join('')}</select></label>` : ''}</div>`}` : '';
    panel.innerHTML = own ? `${head}${t ? `<div class="mc-wrap one">${editHtml(t, dups)}</div>` : ''}` : `
      <div class="toolbar">
        <p class="muted grow"><strong>Maschinencode</strong> – fester Code je Ausführung für Angebot, Fertigung und SAP (höchstens ${CODE_MAX} Zeichen).
          Er besteht aus den Bausteinen der Vorlage in dieser Reihenfolge – Kurzzeichen, Name, Asset-Nr., WW-Seite, Variablen, GO, NGO, Text und Trenner frei anordnen.
          Eine Vorlage gilt für alle zugeordneten Assets (z. B. alle VZO) – einmal ändern, alle folgen. Trenner stehen nur zwischen Teilen, die etwas schreiben.</p>
        <button type="button" class="btn" data-mc-act="list" title="Alle Maschinencodes aus allen Anlagen – mit Export für SAP">☰ Alle Codes</button>
        <button type="button" class="btn" data-mc-act="new">＋ Vorlage</button>
        <button type="button" class="btn accent" data-mc-act="save"${dirty() ? '' : ' disabled'}>Speichern</button>
      </div>
      ${dups.size ? `<div class="mc-dups card"><strong class="err">Doppelte Codes</strong> – diese Assets ergeben in der Grundausführung denselben Code. In SAP stünde ein Code für zwei Maschinen:
        <ul class="small">${[...dups.values()].map((ids) => `<li><code>${esc(buildCode(templateOfAsset(ids[0], d.list), assetInput(byId.get(ids[0])!, src(c))))}</code> – ${ids.map((id) => esc(`${id} ${displayName(byId.get(id)!)}`)).join(' · ')}</li>`).join('')}</ul></div>` : ''}
      <div class="mc-wrap">
        <nav class="mc-list" aria-label="Code-Vorlagen">
          ${d.list.map((x) => `<button type="button" class="mc-tpl${x.id === d.open ? ' on' : ''}" data-mc-act="open" data-id="${esc(x.id)}">
            <strong>${esc(x.name || 'ohne Namen')}</strong><span class="muted small">${x.assets.length} Asset${x.assets.length === 1 ? '' : 's'}</span></button>`).join('')}
          ${d.list.length ? '' : '<p class="muted small">Noch keine Vorlage. Mit „＋ Vorlage“ anlegen.</p>'}
        </nav>
        ${t ? editHtml(t, dups) : ''}
      </div>`;
    const ol = panel.querySelector<HTMLElement>('.mc-parts');
    if (ol && t) {
      makeSortable(ol, {
        item: '.mc-part',
        onChange: (items) => { t.parts = [...t.parts.filter((p) => p.kind === 'free'), ...items.map((el) => t.parts[Number(el.dataset.i)])]; draw(); },
      });
    }
  };
  const sync = () => { const b = panel.querySelector<HTMLButtonElement>('[data-mc-act="save"]'); if (b) b.disabled = !dirty(); };

  const partOf = (el: HTMLElement) => {
    const t = cur();
    const i = Number(el.closest<HTMLElement>('[data-i]')?.dataset.i);
    return t && t.parts[i] ? { t, i, p: t.parts[i] } : null;
  };

  panel.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    const t = cur();
    if (!t) return;
    if (el.dataset.mcTpl === 'name') { t.name = el.value; sync(); return; }
    const hit = partOf(el);
    if (!hit) return;
    const { p } = hit;
    const k = el.dataset.mc;
    if (k === 'text' && (p.kind === 'sep' || p.kind === 'text')) p.text = el.value;
    else if (k === 'prefix' && p.kind === 'var') p.prefix = el.value;
    else if (k === 'suffix' && p.kind === 'var') p.suffix = el.value;
    else if (k === 'code' && (p.kind === 'go' || p.kind === 'ngo')) p.code = el.value;
    else if (k === 'only' && p.kind === 'ngo') {
      const slot = slotsOf(t).find((s) => s.kind === 'ngo-choice' && nameKey(s.name) === nameKey(p.name));
      if (!slot || slot.kind !== 'ngo-choice') return;
      const all = slot.choices.map((ch) => choiceCodeKey(ch.label));
      const now = new Set(all.filter((x) => covers(p, x)));
      if (el.checked) now.add(el.dataset.key!); else now.delete(el.dataset.key!);
      if (now.size === all.length) delete p.only; else p.only = all.filter((x) => now.has(x));
      draw();
      return;
    } else if (k === 'choice' && p.kind === 'ngo') {
      const codes = { ...(p.codes ?? {}) };
      if (el.value === '') delete codes[el.dataset.key!]; else codes[el.dataset.key!] = el.value;
      p.codes = codes;
    } else return;
    sync();
  });
  // Vorschau/Hinweise erst beim Verlassen des Feldes neu zeichnen – sonst ginge der Fokus verloren
  panel.addEventListener('change', (e) => {
    const el = e.target as HTMLElement;
    if (el instanceof HTMLSelectElement && el.dataset.mc === 'name') {
      const hit = partOf(el);
      if (hit && 'name' in hit.p) hit.p.name = el.value;
    }
    if (el instanceof HTMLSelectElement && el.dataset.mcTake !== undefined && own && el.value) {
      // Regel eines anderen Assets übernehmen: dieses Asset kommt in deren Zuordnung
      for (const x of d.list) x.assets = x.assets.filter((id) => id !== own);
      const x = d.list.find((y) => y.id === el.value);
      if (x) x.assets = [...x.assets, own];
      draw();
      return;
    }
    if (el.matches('[data-mc], [data-mc-tpl]')) draw();
  });
  panel.addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mc-act]');
    if (!b) return;
    const act = b.dataset.mcAct;
    const t = cur();
    if (act === 'open') { d.open = b.dataset.id ?? null; draw(); }
    else if (act === 'new') {
      const nt: CodeTemplate = { id: newId('code'), name: me ? displayName(me) : 'Neue Vorlage', assets: own ? [own] : [], parts: normCodeParts([]) };
      if (own) for (const x of d.list) x.assets = x.assets.filter((id) => id !== own);
      d.list = [...d.list, nt];
      d.open = nt.id;
      draw();
      panel.querySelector<HTMLInputElement>('[data-mc-tpl="name"]')?.select();
    } else if (act === 'split' && t && own) {
      // eigene Regel nur für dieses Asset: Kopie der Bausteine, die anderen behalten die bisherige
      t.assets = t.assets.filter((id) => id !== own);
      const nt: CodeTemplate = { id: newId('code'), name: me ? `${t.name} – ${displayName(me)}` : `${t.name} (Kopie)`, assets: [own],
        parts: t.parts.map((p) => ({ ...p, id: p.kind === 'free' || p.id === 'kurz' ? p.id : newId('cp') })) };
      d.list = [...d.list, nt];
      draw();
      toast('Eigene Regel angelegt – nach „Code-Regel speichern“ gilt sie nur für dieses Asset');
    } else if (act === 'del-tpl' && t) {
      if (!confirm(`Vorlage „${t.name}“ löschen? Die zugeordneten Assets haben danach nur noch das Kurzzeichen als Code (erst nach „Speichern“).`)) return;
      d.list = d.list.filter((x) => x !== t);
      d.open = d.list[0]?.id ?? null;
      draw();
    } else if (act === 'add' && t) {
      const kind = b.dataset.kind as CodePart['kind'];
      const id = newId('cp');
      const p: CodePart = kind === 'sep' ? { id, kind, text: '-' } : kind === 'text' ? { id, kind, text: '' }
        : kind === 'ww' || kind === 'kurz' || kind === 'name' || kind === 'nr' || kind === 'free' ? { id, kind } : { id, kind, name: '' };
      // Trenner automatisch davor, wenn der letzte Baustein schreibt
      const last = t.parts[t.parts.length - 1];
      if (kind !== 'sep' && last && last.kind !== 'sep' && last.kind !== 'free') t.parts.push({ id: newId('cp'), kind: 'sep', text: '-' });
      t.parts.push(p);
      draw();
      panel.querySelector<HTMLElement>('.mc-part:last-child select, .mc-part:last-child input')?.focus();
    } else if (act === 'del-part') {
      const hit = partOf(b);
      if (hit) { hit.t.parts.splice(hit.i, 1); draw(); }
    } else if (act === 'unassign' && t) {
      t.assets = t.assets.filter((id) => id !== b.dataset.id);
      draw();
    } else if (act === 'assign' && t) assignDialog(c, t, d.list, () => draw(), me);
    else if (act === 'list') void codeListDialog(c);
    else if (act === 'save') {
      const clean = cleanCodeTemplates(d.list);
      const unnamed = clean.find((x) => !x.name.trim());
      if (unnamed) { toast('Bitte jeder Vorlage einen Namen geben.', 'err'); return; }
      b.disabled = true;
      try {
        await saveCodeTemplates(clean);
        d.saved = JSON.stringify(clean);
        d.list = cleanCodeTemplates(clean);
        draw();
        toast('Maschinencode-Vorlagen gespeichert');
      } catch (err) { toast(`Nicht gespeichert: ${errorText(err)}`, 'err'); sync(); }
    }
  });
  draw();
}

/** „Regel übertragen…“: Assets per Suche und Haken der Vorlage zuordnen (ein Asset gehört nur zu einer Vorlage) */
function assignDialog(c: Catalog, t: CodeTemplate, list: CodeTemplate[], done: () => void, base?: Asset): void {
  const other = (id: string) => list.find((x) => x !== t && x.assets.includes(id));
  // 0.439 Vorschläge: gleiches Kurzzeichen wie das Asset (bzw. die zugeordneten) oder Name enthält den Regelnamen
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const kurzSet = new Set([base, ...t.assets.map((id) => byId.get(id))].filter((a): a is Asset => !!a).map((a) => kurzPrefix(a)));
  const suggest = (a: Asset) => !t.assets.includes(a.id) && (kurzSet.has(kurzPrefix(a)) || nameMatches(t.name, a.name));
  const all = machines(c);
  const sorted = [...all.filter(suggest), ...all.filter((a) => !suggest(a))];
  const nSug = sorted.filter(suggest).length;
  const rows = sorted.map((a) => {
    const o = other(a.id);
    return `<label class="mc-pick${suggest(a) ? ' sug' : ''}" data-q="${esc(`${a.id} ${kurzPrefix(a)} ${displayName(a)}`.toLowerCase())}">
      <input type="checkbox" name="a" value="${esc(a.id)}"${t.assets.includes(a.id) ? ' checked' : ''} />
      <span class="mc-pick-nr">${esc(a.id)}</span><span class="mc-pick-k">${esc(kurzPrefix(a))}</span><span class="grow">${esc(displayName(a))}</span>
      ${suggest(a) ? '<span class="badge mc-sug">Vorschlag</span>' : ''}
      ${o ? `<span class="muted small">jetzt in „${esc(o.name)}“</span>` : ''}
    </label>`;
  }).join('');
  const dlg = openDialog({
    title: `Regel „${t.name}“ übertragen`,
    wide: true,
    submitLabel: 'Übernehmen',
    body: `<p class="muted small">Assets anhaken, die diese Code-Vorlage nutzen sollen. Ein Asset aus einer anderen Vorlage wird dorthin übernommen.
        Fehlt bei einem Asset ein Baustein (z. B. eine Variable), wird er dort ausgelassen und in der Liste rot markiert.</p>
      ${nSug ? `<p class="small">Oben stehen <strong>${nSug} Vorschläge</strong> (gleiches Kurzzeichen oder Name passt). <button type="button" class="btn small" data-mc-sug>Alle Vorschläge anhaken</button></p>` : ''}
      <div class="mc-row"><input type="search" class="grow" data-mc-q value="${t.assets.length || nSug ? '' : esc(t.name.trim())}" placeholder="Suchen, z. B. VZO" aria-label="Assets suchen" />
        <button type="button" class="btn" data-mc-all>Alle sichtbaren anhaken</button><button type="button" class="btn" data-mc-none>Alle sichtbaren abhaken</button></div>
      <div class="mc-picks">${rows}</div>`,
    onSubmit: (form) => {
      const ids = new Set([...form.querySelectorAll<HTMLInputElement>('input[name="a"]:checked')].map((x) => x.value));
      for (const x of list) if (x !== t) x.assets = x.assets.filter((id) => !ids.has(id));
      t.assets = machines(c).map((a) => a.id).filter((id) => ids.has(id));
      done();
    },
  });
  const q = dlg.querySelector<HTMLInputElement>('[data-mc-q]')!;
  const visible = () => [...dlg.querySelectorAll<HTMLElement>('.mc-pick')].filter((el) => !el.hidden);
  q.addEventListener('input', () => {
    const s = q.value.trim().toLowerCase();
    dlg.querySelectorAll<HTMLElement>('.mc-pick').forEach((el) => { el.hidden = !!s && !el.dataset.q!.includes(s); });
  });
  dlg.querySelector('[data-mc-sug]')?.addEventListener('click', () => dlg.querySelectorAll<HTMLInputElement>('.mc-pick.sug input').forEach((x) => { x.checked = true; }));
  dlg.querySelector('[data-mc-all]')!.addEventListener('click', () => visible().forEach((el) => { el.querySelector<HTMLInputElement>('input')!.checked = true; }));
  dlg.querySelector('[data-mc-none]')!.addEventListener('click', () => visible().forEach((el) => { el.querySelector<HTMLInputElement>('input')!.checked = false; }));
  q.dispatchEvent(new Event('input'));
  q.focus();
}

/** Liste aller Codes aus allen Anlagen (wie im Konfigurator, eingefrorener Stand) mit CSV-Export für SAP */
async function codeListDialog(c: Catalog): Promise<void> {
  const dlg = openDialog({ title: 'Alle Maschinencodes', wide: true, body: '<p class="muted" data-mc-list>Anlagen werden gelesen …</p>' });
  const host = dlg.querySelector<HTMLElement>('[data-mc-list]')!;
  try {
    const rows = codeList(await getProjects(), c);
    host.outerHTML = `<div data-mc-list>
      <div class="mc-row"><p class="muted small grow">${rows.length} Code${rows.length === 1 ? '' : 's'} aus allen Anlagen. Je Code die Ausführung im Klartext, wie oft er verbaut ist und in welchen Anlagen.
        Anlagen von vor dem Maschinencode zeigen ihre Codes erst nach „Katalog-Update übernehmen“.</p>
        <button type="button" class="btn accent" data-mc-csv${rows.length ? '' : ' disabled'}>⬇ CSV für Excel/SAP</button></div>
      ${rows.length ? `<div class="table-wrap mc-list-wrap"><table class="mc-members">
        <thead><tr><th>Maschinencode</th><th>Nr.</th><th>Maschine</th><th>Ausführung</th><th>Anzahl</th><th>Anlagen</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td><code>${esc(r.code)}</code></td><td>${esc(r.assetId)}</td><td>${esc(r.machine)}</td><td class="small">${esc(r.spec)}</td><td>${r.count}</td><td class="small">${esc(r.projects.join(', '))}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="muted">Noch keine Codes – erst eine Code-Vorlage anlegen und Assets zuordnen.</p>'}
    </div>`;
    dlg.querySelector('[data-mc-csv]')?.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([codeListCsv(rows)], { type: 'text/csv;charset=utf-8' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `Maschinencodes-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  } catch (e) { host.textContent = `Anlagen konnten nicht gelesen werden: ${errorText(e)}`; host.className = 'err'; }
}
