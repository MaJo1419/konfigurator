/**
 * 0.301 (Basti): Hilfe oben im Menü – Funktionssuche, Tastenliste, kurze Anleitungen.
 * Öffnen überall mit Strg+K, ? oder F1 (bzw. Knopf ? in der Kopfzeile).
 * Klick auf einen Treffer: Funktion öffnen bzw. dorthin springen, Knopf leuchtet kurz farbig auf.
 * Die Inhalte stehen zentral in ./registry.ts.
 */
import { currentPath, navigate } from '@/core/router';
import { isAdmin } from '@/data/auth';
import { esc, toast } from '@/ui/dom';
import { FEATURES, PLACE_LABEL, PLACE_ORDER, featureById, type HelpFaq, type HelpFeature, type HelpPlace, type HelpShortcut } from './registry';
import { searchFaq, searchFeatures, searchShortcuts } from './search';

type Tab = 'fn' | 'keys' | 'faq';
type Runner = (id: string) => boolean;

let enabled = false;
let runner: Runner | null = null;
let dlg: HTMLDialogElement | null = null;

/** Knopf ? für eine Kopfzeile */
export function helpButtonHtml(cls = 'icon-btn'): string {
  return `<button type="button" class="${cls} help-btn" data-help-btn title="Hilfe: Funktion suchen, Tastenkürzel, Anleitungen (Strg+K oder ?)" aria-label="Hilfe">
    <svg class="ui-ic" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/><path d="M9.2 9.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4"/><circle cx="11" cy="14.6" r=".5" fill="currentColor"/></svg>
  </button>`;
}

/** Seite meldet, welche Funktionen sie selbst öffnen kann (z. B. Seitenleiste, Radialmenü). Rückgabe = abmelden. */
export function setHelpRunner(r: Runner): () => void {
  runner = r;
  return () => { if (runner === r) runner = null; };
}

/** nach der Anmeldung an, beim Abmelden aus */
export function setHelpEnabled(on: boolean): void {
  enabled = on;
  if (!on) closeHelp();
}

let installed = false;
export function installHelp(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('keydown', onGlobalKey, true);
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest?.('[data-help-btn]');
    if (b && enabled) { e.preventDefault(); openHelp(); }
  });
}

const typingIn = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

function onGlobalKey(e: KeyboardEvent) {
  if (!enabled) return;
  const mod = e.ctrlKey || e.metaKey;
  if (dlg?.open) { onDialogKey(e); return; }
  if (mod && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); openHelp(); return; }
  if (e.key === 'F1' && !mod) { e.preventDefault(); e.stopPropagation(); openHelp(); return; }
  if (e.key === '?' && !mod && !e.altKey && !typingIn(e.target)) { e.preventDefault(); e.stopPropagation(); openHelp(); }
}

/** Wo bin ich gerade? */
export function currentPlace(): HelpPlace {
  const p = currentPath();
  if (p === '/anlage') return document.querySelector('.drw') ? 'zeichnung' : 'anlage';
  if (p === '/konfigurator' || (p === '/' && !isAdmin())) return 'anlagen'; // 0.410: Nutzer landen gleich in der Anlagenliste
  if (p === '/admin') return 'admin';
  if (p === '/admin/asset') return 'asset';
  return 'start';
}

// ---------------------------------------------------------------------------------------------
let tab: Tab = 'fn';
let query = '';
let sel = 0;
/** aufgeklappte Anleitung in der Funktionsliste */
let openSteps: string | null = null;

export function openHelp(q = ''): void {
  if (!dlg) build();
  query = q; sel = 0; openSteps = null;
  const input = dlg!.querySelector<HTMLInputElement>('[data-help-q]')!;
  input.value = q;
  render();
  if (!dlg!.open) dlg!.showModal();
  input.focus();
  input.select();
}

export function closeHelp(): void {
  if (dlg?.open) dlg.close();
}

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'help-dlg';
  dlg.setAttribute('aria-label', 'Hilfe');
  dlg.innerHTML = `
    <div class="help-head">
      <svg class="help-lupe" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/></svg>
      <input type="search" data-help-q placeholder="Was suchst du? z. B. gläsern, Zaun, drucken …" aria-label="Funktion suchen" autocomplete="off" enterkeyhint="go" />
      <button type="button" class="icon-btn" data-help-close aria-label="Hilfe schließen" title="Schließen (Esc)">✕</button>
    </div>
    <nav class="help-tabs" role="tablist">
      <button type="button" role="tab" data-help-tab="fn">Funktionen <span data-n="fn"></span></button>
      <button type="button" role="tab" data-help-tab="keys">Tastenkürzel <span data-n="keys"></span></button>
      <button type="button" role="tab" data-help-tab="faq">Anleitungen <span data-n="faq"></span></button>
    </nav>
    <div class="help-body" data-help-body></div>
    <footer class="help-foot"><span><kbd>↑</kbd><kbd>↓</kbd> wählen</span><span><kbd>Enter</kbd> öffnen</span><span><kbd>Esc</kbd> schließen</span><span class="hide-sm"><kbd>Strg</kbd>+<kbd>K</kbd> oder <kbd>?</kbd> öffnet die Hilfe überall</span></footer>`;
  document.body.append(dlg);
  const input = dlg.querySelector<HTMLInputElement>('[data-help-q]')!;
  input.addEventListener('input', () => { query = input.value; sel = 0; openSteps = null; render(); });
  dlg.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === dlg) { closeHelp(); return; } // Klick neben das Fenster
    if (t.closest('[data-help-close]')) { closeHelp(); return; }
    const tb = t.closest<HTMLElement>('[data-help-tab]');
    if (tb) { tab = tb.dataset.helpTab as Tab; sel = 0; render(); input.focus(); return; }
    const st = t.closest<HTMLElement>('[data-help-steps]');
    if (st) { e.stopPropagation(); const id = st.dataset.helpSteps!; openSteps = openSteps === id ? null : id; render(); return; }
    const go = t.closest<HTMLElement>('[data-help-go]');
    if (go) { const f = featureById(go.dataset.helpGo!); if (f) goTo(f); }
  });
  // Esc am Fenster selbst (falls der Fokus nicht im Fenster liegt)
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeHelp(); });
}

/** Tasten, solange die Hilfe offen ist – nichts davon soll an die Anlage/Zeichnung darunter gehen */
function onDialogKey(e: KeyboardEvent) {
  e.stopPropagation();
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape' || (mod && e.key.toLowerCase() === 'k')) { e.preventDefault(); closeHelp(); return; }
  const rows = [...dlg!.querySelectorAll<HTMLElement>('[data-row]')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!rows.length) return;
    sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    markSel(rows);
    return;
  }
  if (e.key === 'Tab' && !e.shiftKey && (e.target as HTMLElement).matches('[data-help-q]') && !mod) {
    // Tab im Suchfeld: nächster Reiter
    e.preventDefault();
    tab = tab === 'fn' ? 'keys' : tab === 'keys' ? 'faq' : 'fn';
    sel = 0; render();
    return;
  }
  if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) {
    const r = rows[sel];
    if (!r) return;
    e.preventDefault();
    const id = r.dataset.row!;
    const f = featureById(id);
    if (f) goTo(f);
  }
}

function markSel(rows: HTMLElement[]) {
  rows.forEach((r, i) => r.classList.toggle('sel', i === sel));
  // nur die Liste scrollen (scrollIntoView würde auch das Fenster samt Reitern verschieben)
  const r = rows[sel], body = dlg?.querySelector<HTMLElement>('[data-help-body]');
  if (!r || !body) return;
  const top = r.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
  if (top < body.scrollTop) body.scrollTop = top - 30;
  else if (top + r.offsetHeight > body.scrollTop + body.clientHeight) body.scrollTop = top + r.offsetHeight - body.clientHeight + 6;
}

const kbd = (k: string) => k.split(/\+(?=.)/).map((p) => `<kbd>${esc(p)}</kbd>`).join('<i>+</i>');
const keysHtml = (keys: string[]) => keys.map(kbd).join('<span class="help-or">oder</span>');

/** von hier aus direkt erreichbar (ohne erst eine Anlage zu öffnen) */
function reachable(f: HelpFeature, here: HelpPlace): boolean {
  if (f.place === 'ueberall' || f.place === here) return true;
  if (f.place === 'zeichnung' && here === 'anlage') return true;
  if (f.place === 'anlage' && here === 'zeichnung') return true;
  return f.place === 'start' || f.place === 'anlagen' || f.place === 'admin';
}

function featureRow(f: HelpFeature, here: HelpPlace): string {
  const can = reachable(f, here) && (f.target || f.run || f.open);
  const open = openSteps === f.id;
  return `<div class="help-row" data-row="${esc(f.id)}">
    <button type="button" class="help-main" data-help-go="${esc(f.id)}">
      <span class="help-title">${esc(f.title)}</span>
      <span class="help-place${f.place === here || f.place === 'ueberall' ? ' here' : ''}">${esc(f.place === here ? 'hier' : PLACE_LABEL[f.place])}</span>
      <span class="help-text">${esc(f.text)}</span>
      ${f.keys?.length ? `<span class="help-keys">${keysHtml(f.keys)}</span>` : ''}
    </button>
    <button type="button" class="help-steps-btn" data-help-steps="${esc(f.id)}" aria-expanded="${open}" title="Anleitung in Schritten">${open ? 'Schritte ▴' : 'Schritte ▾'}</button>
    ${open ? stepsHtml(f.steps, can ? f.id : undefined, !can ? whereHint(f) : '') : ''}
  </div>`;
}

function stepsHtml(steps: string[], go?: string, hint = ''): string {
  return `<div class="help-steps">${hint ? `<p class="help-hint">${esc(hint)}</p>` : ''}<ol>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    ${go ? `<button type="button" class="btn small accent" data-help-go="${esc(go)}">Zur Funktion →</button>` : ''}</div>`;
}

function whereHint(f: HelpFeature): string {
  if (f.place === 'anlage') return 'Das gibt es in einer geöffneten Anlage. Öffne zuerst eine Anlage – dann springt die Hilfe direkt dorthin.';
  if (f.place === 'zeichnung') return 'Das gibt es in der Zeichnung. Öffne eine Anlage und dort oben „Zeichnung“.';
  if (f.place === 'asset') return 'Das gibt es beim Bearbeiten einer Maschine: Admin → Assets → Maschine antippen.';
  if (f.place === 'pa') return 'Das gibt es im PA-Editor: Admin → Assets → PA öffnen → Skizze.';
  return '';
}

function render() {
  if (!dlg) return;
  const here = currentPlace();
  const q = query.trim();
  const fns = q ? searchFeatures(q) : FEATURES;
  const keys = q ? searchShortcuts(q) : null;
  const faqs = q ? searchFaq(q) : null;
  const nKeys = keys?.length, nFaq = faqs?.length;
  // Tipp: nichts bei Funktionen, aber bei Tasten/Anleitungen → automatisch dorthin
  if (q && tab === 'fn' && !fns.length && (nKeys || nFaq)) tab = nKeys ? 'keys' : 'faq';
  dlg.querySelectorAll<HTMLElement>('[data-help-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.helpTab === tab)));
  const setN = (k: string, n?: number) => { dlg!.querySelector(`[data-n="${k}"]`)!.textContent = n === undefined ? '' : String(n); };
  setN('fn', q ? fns.length : undefined); setN('keys', nKeys); setN('faq', nFaq);
  const body = dlg.querySelector<HTMLElement>('[data-help-body]')!;
  const empty = (t: string) => `<p class="help-empty">${t}</p>`;

  if (tab === 'fn') {
    if (q) body.innerHTML = fns.length ? fns.map((f) => featureRow(f, here)).join('') : empty(`Nichts zu „${esc(q)}“ gefunden. Versuch ein anderes Wort, z. B. „Zaun“, „PDF“ oder „Maß“.`);
    else {
      const groups = [here, ...PLACE_ORDER.filter((p) => p !== here)];
      body.innerHTML = groups.map((p) => {
        const list = FEATURES.filter((f) => f.place === p);
        if (!list.length) return '';
        return `<h4 class="help-group">${p === here ? `Hier: ${esc(PLACE_LABEL[p])}` : esc(PLACE_LABEL[p])}</h4>${list.map((f) => featureRow(f, here)).join('')}`;
      }).join('');
    }
  } else if (tab === 'keys') {
    const list = keys ?? searchShortcuts('');
    body.innerHTML = list.length ? shortcutTable(list, here) : empty(`Kein Tastenkürzel zu „${esc(q)}“.`);
  } else {
    const list = faqs ?? searchFaq('');
    body.innerHTML = list.length ? list.map((f) => faqRow(f, here, !!q)).join('')
      + '<p class="help-empty small">Weitere Anleitungen folgen.</p>' : empty(`Keine Anleitung zu „${esc(q)}“.`);
  }
  const rows = [...body.querySelectorAll<HTMLElement>('[data-row]')];
  sel = Math.min(sel, Math.max(0, rows.length - 1));
  markSel(rows);
  if (!rows.length) body.scrollTop = 0;
}

function shortcutTable(list: HelpShortcut[], here: HelpPlace): string {
  const by = new Map<HelpPlace, HelpShortcut[]>();
  for (const s of list) by.set(s.place, [...(by.get(s.place) ?? []), s]);
  const order = [here, ...PLACE_ORDER.filter((p) => p !== here)].filter((p) => by.has(p));
  return order.map((p) => `<h4 class="help-group">${p === here ? `Hier: ${esc(PLACE_LABEL[p])}` : esc(PLACE_LABEL[p])}</h4>
    <div class="help-keytable">${by.get(p)!.map((s) => {
      const f = s.feature ? featureById(s.feature) : undefined;
      const inner = `<span class="help-kcell">${keysHtml(s.keys)}</span><span class="help-what">${esc(s.what)}</span>`;
      return f ? `<button type="button" class="help-krow" data-row="${esc(f.id)}" data-help-go="${esc(f.id)}" title="Zur Funktion: ${esc(f.title)}">${inner}<span class="help-arrow">→</span></button>`
        : `<div class="help-krow plain">${inner}</div>`;
    }).join('')}</div>`).join('');
}

function faqRow(f: HelpFaq, here: HelpPlace, open: boolean): string {
  const fe = f.feature ? featureById(f.feature) : undefined;
  const can = fe && reachable(fe, here) && (fe.target || fe.run || fe.open);
  return `<details class="help-faq"${open ? ' open' : ''}><summary>${esc(f.q)}</summary>
    ${stepsHtml(f.steps, can ? fe!.id : undefined, fe && !can ? whereHint(fe) : '')}</details>`;
}

// ---------------------------------------------------------------------------------------------
// Sprung zur Funktion

const visible = (el: Element | null): el is HTMLElement => !!el && (el as HTMLElement).getClientRects().length > 0 && !(el as HTMLElement).closest('[hidden]');
const find = (sel: string): HTMLElement | null => {
  const all = [...document.querySelectorAll<HTMLElement>(sel)];
  return all.find(visible) ?? all[0] ?? null;
};

/** wartet, bis ein Element sichtbar ist (z. B. nach Seitenwechsel oder Aufklappen) */
function waitFor(sel: string, ms = 4000): Promise<HTMLElement | null> {
  return new Promise((res) => {
    const t0 = performance.now();
    const tick = () => {
      const el = find(sel);
      if (visible(el)) { res(el); return; }
      if (performance.now() - t0 > ms) { res(null); return; }
      setTimeout(tick, 60);
    };
    tick();
  });
}

const isOn = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-expanded') === 'true' || el.getAttribute('aria-selected') === 'true';

/** Element in zugeklappten Abschnitten (details) sichtbar machen */
function unfold(el: HTMLElement) {
  for (let p = el.parentElement; p; p = p.parentElement) if (p instanceof HTMLDetailsElement && !p.open) p.open = true;
}

export async function goTo(f: HelpFeature): Promise<void> {
  const here = currentPlace();
  if (!reachable(f, here) || !(f.target || f.run || f.open)) {
    // nur Anleitung zeigen
    openSteps = f.id; render();
    const rows = [...dlg!.querySelectorAll<HTMLElement>('[data-row]')];
    const i = rows.findIndex((r) => r.dataset.row === f.id);
    if (i >= 0) { sel = i; markSel(rows); }
    return;
  }
  closeHelp();
  // Seite wechseln
  if (f.place === 'start' && here !== 'start') navigate('/');
  else if (f.place === 'anlagen' && here !== 'anlagen') navigate('/konfigurator');
  else if (f.place === 'admin') {
    // 0.410: Admin hat Bereiche/Seiten – direkt auf die Seite springen, deren Reiter das Ziel ist
    const m = /data-tab="(\w+)"/.exec([f.target, ...(f.open ?? [])].join(' '));
    const want = m ? `/admin?seite=${m[1]}` : '/admin';
    if (location.hash.replace(/^#/, '') !== want) { navigate(want); await new Promise((r) => setTimeout(r, 300)); }
  }
  else if (f.place === 'zeichnung' && here === 'anlage') document.querySelector<HTMLElement>('[data-action="drawing"]')?.click();
  else if (f.place === 'anlage' && here === 'zeichnung') document.querySelector<HTMLElement>('.drw [data-drw="close"]')?.click();

  if (f.run && runner) {
    // Seite öffnet die Funktion selbst (Seitenleiste, Radialmenü …); ohne Ziel fertig
    const ok = runner(f.run);
    if (ok && !f.target && !f.open) return;
  }
  for (const o of f.open ?? []) {
    const b = await waitFor(o, 2500);
    if (b && !isOn(b)) { unfold(b); b.click(); }
  }
  if (!f.target) return;
  // Ziel kann in einem zugeklappten Abschnitt liegen
  const raw = find(f.target);
  if (raw) unfold(raw);
  const el = await waitFor(f.target);
  if (!el) {
    if (f.place === 'admin' && !document.querySelector('[data-tab]')) toast('Erst mit dem Admin-Passwort anmelden – dann klappt der Sprung.');
    else toast(`„${f.title}“: ${f.steps[0]}`);
    return;
  }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  flash(el, f.target);
  if (f.press && !isOn(el)) setTimeout(() => {
    // Menüleisten werden manchmal neu gebaut → Knopf frisch suchen
    const b = el.isConnected ? el : find(f.target!);
    if (b && !isOn(b)) b.click();
  }, 350);
}

/** farbiger Ring um den Knopf, ca. 2,5 s – liegt über allem und folgt dem Knopf (Scrollen, Aufklappen) */
export function flash(first: HTMLElement, sel?: string): void {
  let el = first;
  document.querySelectorAll('.help-flash-ring').forEach((x) => x.remove());
  const ring = document.createElement('div');
  ring.className = 'help-flash-ring';
  ring.setAttribute('aria-hidden', 'true');
  // im obersten Fenster-Layer anzeigen, falls der Knopf in einem offenen Dialog liegt
  const top = el.closest('dialog[open]') ?? document.body;
  top.append(ring);
  const t0 = performance.now();
  const place = () => {
    if (!ring.isConnected) return;
    if (!el.isConnected && sel) { const n = find(sel); if (n) { el = n; el.classList.add('help-flash'); } }
    const r = el.getBoundingClientRect();
    const pad = 5;
    Object.assign(ring.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    if (performance.now() - t0 < 2600 && el.isConnected) requestAnimationFrame(place);
    else ring.remove();
  };
  place();
  el.classList.add('help-flash');
  setTimeout(() => { el.classList.remove('help-flash'); first.classList.remove('help-flash'); }, 2600);
}
