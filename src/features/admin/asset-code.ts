import { errorText } from '@/core/errors';
import { newId, saveAssetCode, type Catalog } from '@/data/catalog-repo';
import { getProjects } from '@/data/projects-repo';
import { displayName, isGroup, nameMatches, type Asset } from '@/domain/catalog';
import {
  assetInput, assetSlots, buildCode, checkTemplate, choiceCodeKey, cleanCodeText, CODE_MAX, covers, nameKey, normCodeParts,
  type CodePart, type CodeSlot,
} from '@/domain/machine-code';
import { codeList, codeListCsv } from '@/domain/machine-code-list';
import { kurzPrefix } from '@/domain/placement';
import { openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';
import { dragHandleHtml, makeSortable } from '@/ui/sortable';

/**
 * Maschinencode – Reiter auf der Asset-Seite (0.440, Basti 2026-12-10): die Code-Regel gehört dem Asset selbst
 * (Asset.codeParts) und wird mit „Speichern“ des Assets gesichert. Kopieren/Einfügen der Code-Logik zwischen Assets
 * (Zwischenablage im Browser), „Übertragen…“ schreibt eine Kopie der Regel in die angehakten Assets (mit Vorschlägen).
 * Bausteine wie bisher: Kurzzeichen, Name, Asset-Nr., WW-Seite, Variable, GO, NGO (mit Haken je Baustein), Text, Trenner.
 */

const KIND_LABEL: Record<CodePart['kind'], string> = { free: '', kurz: 'Kurzzeichen', name: 'Name', nr: 'Asset-Nr.', sep: 'Trenner', text: 'Text', ww: 'WW-Seite', var: 'Variable', go: 'GO', ngo: 'NGO' };
const CLIP_KEY = 'konfigurator.code-clip';
const machines = (c: Catalog) => c.assets.filter((a) => !isGroup(a));
const srcOf = (c: Catalog) => ({ types: c.types, ngos: c.ngos, ngoTemplates: c.ngoTemplates });
/** Kopie mit neuen ids (Merker/Kurzzeichen alter Vorlagen behalten ihre festen ids) */
const cloneParts = (parts: CodePart[]): CodePart[] =>
  normCodeParts(parts).map((p) => ({ ...p, id: p.kind === 'free' || p.id === 'kurz' ? p.id : newId('cp') }) as CodePart);

function readClip(): { from: string; parts: CodePart[] } | null {
  try {
    const x = JSON.parse(localStorage.getItem(CLIP_KEY) ?? 'null') as { from?: string; parts?: CodePart[] } | null;
    return x && Array.isArray(x.parts) ? { from: x.from ?? '', parts: x.parts } : null;
  } catch { return null; }
}

export interface AssetCodeEditor {
  /** Regel für „Speichern“: undefined = nie angelegt (alte Vorlage gilt weiter), [] = keine Regel (Code = Kurzzeichen) */
  current(): CodePart[] | undefined;
}

export function bindAssetCode(box: HTMLElement, c: Catalog, asset: Asset, onDirty: () => void): AssetCodeEditor {
  const src = srcOf(c);
  let parts: CodePart[] | undefined = asset.codeParts?.length ? cloneParts(asset.codeParts) : asset.codeParts ? [] : undefined;
  let touched = false;
  const hasRule = () => !!parts && parts.some((p) => p.kind !== 'free');
  const slots: CodeSlot[] = assetSlots(asset, src).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const changed = () => { touched = true; onDirty(); draw(); };

  const namesFor = (kind: CodePart['kind']) => {
    const ok = (s: CodeSlot) => (kind === 'var' ? s.kind === 'var' || s.kind === 'ngo-number' : kind === 'go' ? s.kind === 'go' || s.kind === 'ngo-bool' : s.kind.startsWith('ngo'));
    return [...new Set(slots.filter(ok).map((s) => s.name))];
  };

  const partHtml = (p: CodePart, i: number) => {
    if (p.kind === 'free') return '';
    const head = `${dragHandleHtml()}<span class="mc-kind mc-${p.kind}">${KIND_LABEL[p.kind]}</span>`;
    const del = '<button type="button" class="icon-btn" data-mc-act="del-part" title="Baustein entfernen" aria-label="Baustein entfernen">🗑</button>';
    let body = '';
    if (p.kind === 'sep') body = `<label class="mc-f">Zeichen <input data-mc="text" value="${esc(p.text)}" maxlength="3" size="3" /></label>`;
    else if (p.kind === 'text') body = `<label class="mc-f grow">Text <input data-mc="text" value="${esc(p.text)}" maxlength="20" /></label>`;
    else if (p.kind === 'ww') body = `<span class="muted small">WW-Seite (hier: ${esc(asset.wwSeite || 'keine')})</span>`;
    else if (p.kind === 'kurz') body = `<span class="muted small">Kurzzeichen (hier: ${esc(kurzPrefix(asset))})</span>`;
    else if (p.kind === 'name') body = `<span class="muted small">Name ohne Leer- und Sonderzeichen (hier: ${esc(cleanCodeText(asset.name) || '–')})</span>`;
    else if (p.kind === 'nr') body = `<span class="muted small">Asset-Nr. (hier: ${esc(asset.id)})</span>`;
    else {
      const names = namesFor(p.kind);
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
          // Haken = steht an dieser Stelle im Code (Gruppe mehrmals einfügen und Haken verteilen)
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

  /** gleiche Grundausführung wie ein anderes Asset? (dann stünde in SAP ein Code für zwei Maschinen) */
  const dupOf = (code: string) => machines(c).filter((a) => a.id !== asset.id
    && buildCode(a.codeParts ? { parts: a.codeParts } : undefined, assetInput(a, src)).toLowerCase() === code.toLowerCase());

  const draw = () => {
    const clip = readClip();
    const tools = `<div class="mc-own card">
        <button type="button" class="btn" data-mc-act="copy"${hasRule() ? '' : ' disabled'} title="Code-Logik in die Zwischenablage – in einem anderen Asset mit „Einfügen“ übernehmen">⧉ Kopieren</button>
        <button type="button" class="btn" data-mc-act="paste"${clip ? '' : ' disabled'} title="${clip ? `Kopierte Code-Logik von ${esc(clip.from)} einfügen (ersetzt die Regel hier)` : 'Erst in einem Asset „Kopieren“ klicken'}">📋 Einfügen${clip ? ` <span class="muted small">(${esc(clip.from)})</span>` : ''}</button>
        <button type="button" class="btn accent" data-mc-act="assign"${hasRule() ? '' : ' disabled'} title="Diese Regel als Kopie in andere Assets schreiben">Übertragen…</button>
        <span class="grow"></span>
        <button type="button" class="btn" data-mc-act="list" title="Alle Maschinencodes aus allen Anlagen – mit Export für SAP">☰ Alle Codes</button>
        ${hasRule() ? '<button type="button" class="btn danger" data-mc-act="clear" title="Regel entfernen – Code ist dann nur das Kurzzeichen">Regel entfernen</button>' : ''}
      </div>`;
    if (!hasRule()) {
      box.innerHTML = `<p class="muted small">Maschinencode für Angebot, Fertigung und SAP (höchstens ${CODE_MAX} Zeichen). Gespeichert wird er mit „Speichern“ oben.</p>
        ${tools}
        <div class="mc-empty card"><p><span class="warn-text">Noch keine Code-Regel</span> – der Code ist nur das Kurzzeichen <code>${esc(buildCode(undefined, assetInput(asset, src)))}</code>.</p>
          <button type="button" class="btn accent" data-mc-act="new">＋ Code-Regel anlegen</button></div>`;
      return;
    }
    const tpl = { parts: parts! };
    const code = buildCode(tpl, assetInput(asset, src));
    const chk = checkTemplate(tpl, asset, src);
    const dups = dupOf(code);
    const notes = [
      chk.missing.length ? `fehlt: ${chk.missing.join(', ')}` : '',
      chk.wrongKind.length ? `falsche Art: ${chk.wrongKind.join(', ')}` : '',
      chk.noCode.length ? `ohne Kürzel: ${chk.noCode.join(', ')}` : '',
      chk.uncovered.length ? `nicht im Code: ${chk.uncovered.join(', ')}` : '',
      chk.twice.length ? `doppelt im Code: ${chk.twice.join(', ')}` : '',
      dups.length ? `gleicher Code wie ${dups.map((a) => `${a.id} ${displayName(a)}`).join(', ')}` : '',
    ].filter(Boolean);
    box.innerHTML = `<p class="muted small">Maschinencode für Angebot, Fertigung und SAP (höchstens ${CODE_MAX} Zeichen). Bausteine in eigener Reihenfolge – gespeichert wird mit „Speichern“ oben.</p>
      ${tools}
      <p class="mc-sample">Code (Grundausführung): <code>${esc(code)}</code> · längster Code <span class="${chk.maxLen > CODE_MAX ? 'err' : ''}">${chk.maxLen} Zeichen</span></p>
      ${notes.length ? `<p class="small">${notes.map((n) => `<span class="warn-text">${esc(n)}</span>`).join('<br>')}</p>` : ''}
      <ol class="mc-parts">${parts!.map((p, i) => partHtml(p, i)).join('')}</ol>
      <div class="mc-add">
        <span class="muted small">Hinzufügen:</span>
        ${(['kurz', 'name', 'nr', 'sep', 'ww', 'var', 'go', 'ngo', 'text'] as const).map((k) => `<button type="button" class="btn" data-mc-act="add" data-kind="${k}">＋ ${KIND_LABEL[k]}</button>`).join('')}
      </div>
      <p class="muted small">Variablen schreiben ihren Wert (Komma wird „K“, z. B. 5,5 → 5K5). GO und NGO „Ja/Nein“ schreiben ihr Kürzel nur, wenn eingeschaltet.
        NGO-Auswahl schreibt das Kürzel des gewählten Bausteins – leer gelassen gilt das Kurzzeichen des Bausteins (grau). Trenner stehen nur zwischen Teilen, die etwas schreiben.
        Erlaubt sind nur Buchstaben, Ziffern, „-“, „_“ und „.“. Ist an einer Position der Text einer NGO von Hand geändert, bekommt der Code „-S“.</p>`;
    const ol = box.querySelector<HTMLElement>('.mc-parts');
    if (ol) makeSortable(ol, { item: '.mc-part', onChange: (items) => { parts = [...parts!.filter((p) => p.kind === 'free'), ...items.map((el) => parts![Number(el.dataset.i)])]; changed(); } });
  };

  const partAt = (el: HTMLElement) => {
    const i = Number(el.closest<HTMLElement>('[data-i]')?.dataset.i);
    return parts && parts[i] ? { i, p: parts[i] } : null;
  };

  box.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    const hit = partAt(el);
    if (!hit) return;
    const { p } = hit;
    const k = el.dataset.mc;
    if (k === 'text' && (p.kind === 'sep' || p.kind === 'text')) p.text = el.value;
    else if (k === 'prefix' && p.kind === 'var') p.prefix = el.value;
    else if (k === 'suffix' && p.kind === 'var') p.suffix = el.value;
    else if (k === 'code' && (p.kind === 'go' || p.kind === 'ngo')) p.code = el.value;
    else if (k === 'choice' && p.kind === 'ngo') {
      const codes = { ...(p.codes ?? {}) };
      if (el.value === '') delete codes[el.dataset.key!]; else codes[el.dataset.key!] = el.value;
      p.codes = codes;
    } else return;
    touched = true;
    onDirty();
  });
  // neu zeichnen erst beim Verlassen des Feldes – sonst ginge der Fokus verloren
  box.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const hit = partAt(el);
    if (!hit) return;
    const { p } = hit;
    if (el.dataset.mc === 'name' && 'name' in p) p.name = el.value;
    else if (el.dataset.mc === 'only' && p.kind === 'ngo') {
      const slot = slots.find((s) => s.kind === 'ngo-choice' && nameKey(s.name) === nameKey(p.name));
      if (!slot || slot.kind !== 'ngo-choice') return;
      const all = slot.choices.map((ch) => choiceCodeKey(ch.label));
      const now = new Set(all.filter((x) => covers(p, x)));
      if (el.checked) now.add(el.dataset.key!); else now.delete(el.dataset.key!);
      if (now.size === all.length) delete p.only; else p.only = all.filter((x) => now.has(x));
    }
    changed();
  });
  box.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mc-act]');
    if (!b) return;
    const act = b.dataset.mcAct;
    if (act === 'new') { parts = normCodeParts([]); changed(); }
    else if (act === 'clear') { if (confirm('Code-Regel entfernen? Der Code ist dann nur das Kurzzeichen (erst nach „Speichern“).')) { parts = []; changed(); } }
    else if (act === 'copy' && parts) {
      try { localStorage.setItem(CLIP_KEY, JSON.stringify({ from: `${asset.id} ${displayName(asset)}`, parts })); } catch { /* egal */ }
      toast('Code-Logik kopiert – im anderen Asset Reiter „Maschinencode“ → „📋 Einfügen“');
      draw();
    } else if (act === 'paste') {
      const clip = readClip();
      if (!clip) return;
      if (hasRule() && !confirm(`Code-Logik von ${clip.from} einfügen? Die Regel hier wird ersetzt.`)) return;
      parts = cloneParts(clip.parts);
      changed();
      toast('Eingefügt – mit „Speichern“ übernehmen');
    } else if (act === 'add' && parts) {
      const kind = b.dataset.kind as CodePart['kind'];
      const id = newId('cp');
      const p: CodePart = kind === 'sep' ? { id, kind, text: '-' } : kind === 'text' ? { id, kind, text: '' }
        : kind === 'ww' || kind === 'kurz' || kind === 'name' || kind === 'nr' || kind === 'free' ? { id, kind } : { id, kind, name: '' };
      const last = parts[parts.length - 1];
      if (kind !== 'sep' && last && last.kind !== 'sep' && last.kind !== 'free') parts.push({ id: newId('cp'), kind: 'sep', text: '-' });
      parts.push(p);
      changed();
      box.querySelector<HTMLElement>('.mc-part:last-child select, .mc-part:last-child input')?.focus();
    } else if (act === 'del-part') {
      const hit = partAt(b);
      if (hit) { parts!.splice(hit.i, 1); changed(); }
    } else if (act === 'assign' && parts) transferDialog(c, asset, parts);
    else if (act === 'list') void codeListDialog(c);
  });
  draw();
  return { current: () => (touched ? parts && JSON.parse(JSON.stringify(parts)) as CodePart[] : asset.codeParts) };
}

/** „Übertragen…“: Kopie der Regel in die angehakten Assets schreiben (ersetzt deren Regel) – Vorschläge oben */
function transferDialog(c: Catalog, base: Asset, parts: CodePart[]): void {
  const suggest = (a: Asset) => a.id !== base.id && (kurzPrefix(a) === kurzPrefix(base) || nameMatches(base.name.split(/\s+/)[0] ?? '', a.name) || (!!base.type && a.type === base.type));
  const all = machines(c).filter((a) => a.id !== base.id);
  const sorted = [...all.filter(suggest), ...all.filter((a) => !suggest(a))];
  const nSug = sorted.filter(suggest).length;
  const rows = sorted.map((a) => `<label class="mc-pick${suggest(a) ? ' sug' : ''}" data-q="${esc(`${a.id} ${kurzPrefix(a)} ${displayName(a)}`.toLowerCase())}">
      <input type="checkbox" name="a" value="${esc(a.id)}" />
      <span class="mc-pick-nr">${esc(a.id)}</span><span class="mc-pick-k">${esc(kurzPrefix(a))}</span><span class="grow">${esc(displayName(a))}</span>
      ${suggest(a) ? '<span class="badge mc-sug">Vorschlag</span>' : ''}
      ${a.codeParts?.some((p) => p.kind !== 'free') ? '<span class="muted small">hat schon eine Regel</span>' : ''}
    </label>`).join('');
  const dlg = openDialog({
    title: `Code-Regel von ${base.id} übertragen`,
    wide: true,
    submitLabel: 'Übertragen',
    body: `<p class="muted small">Angehakte Assets bekommen eine <strong>Kopie</strong> dieser Code-Regel (ihre bisherige Regel wird ersetzt) – sofort gespeichert.
        Fehlt dort ein Baustein (z. B. eine Variable), wird er ausgelassen und im Asset als Hinweis gezeigt.</p>
      ${nSug ? `<p class="small">Oben stehen <strong>${nSug} Vorschläge</strong> (gleiches Kurzzeichen, ähnlicher Name oder gleiche Art). <button type="button" class="btn small" data-mc-sug>Alle Vorschläge anhaken</button></p>` : ''}
      <div class="mc-row"><input type="search" class="grow" data-mc-q placeholder="Suchen, z. B. VZO" aria-label="Assets suchen" />
        <button type="button" class="btn" data-mc-all>Alle sichtbaren anhaken</button><button type="button" class="btn" data-mc-none>Alle sichtbaren abhaken</button></div>
      <div class="mc-picks">${rows}</div>`,
    onSubmit: async (form) => {
      const ids = [...form.querySelectorAll<HTMLInputElement>('input[name="a"]:checked')].map((x) => x.value);
      if (!ids.length) return;
      await Promise.all(ids.map((id) => saveAssetCode(id, cloneParts(parts))));
      toast(`Code-Regel auf ${ids.length} Asset${ids.length === 1 ? '' : 's'} übertragen`);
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
  q.focus();
}

/** ☰ Alle Codes: Codes aus allen Anlagen (gruppiert) mit CSV für Excel/SAP */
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
      </table></div>` : '<p class="muted">Noch keine Codes – erst in einem Asset eine Code-Regel anlegen.</p>'}
    </div>`;
    dlg.querySelector('[data-mc-csv]')?.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([codeListCsv(rows)], { type: 'text/csv;charset=utf-8' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `Maschinencodes-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  } catch (e) { host.textContent = `Anlagen konnten nicht gelesen werden: ${errorText(e)}`; host.className = 'err'; }
}
