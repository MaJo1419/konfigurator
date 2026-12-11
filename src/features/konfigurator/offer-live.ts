/**
 * 0.409 (Basti): Angebot als Karte – in der Seitenleiste und in der Funktionszentrale (zweiter Bildschirm).
 * Links Vorlage und Haken, rechts die Seiten des Angebots als Vorschau. Die Vorschau zieht sich von selbst
 * nach, sobald sich die Anlage ändert (kurz nach der letzten Änderung), und lässt sich jederzeit herunterladen.
 * Gestaltet wird weiter nur im Admin (Angebots-Layout); hier wird nur gewählt und angesehen.
 */
import { UI_ICONS } from '@/ui/icons';
import { esc, holdWhileEditing, toast } from '@/ui/dom';
import { errorText } from '@/core/errors';
import type { OfferTemplate, OfferTemplates } from '@/domain/offer-layout';
import { LANGS, isForeign, langName, type ForeignLang, type Lang } from '@/domain/offer-i18n';
import { dockHeadButtons, type SideDock } from './side-dock';
import type { ExtraRates, OfferExtras } from '@/domain/offer-extras';
import { extrasHtml, readExtras } from './offer-extras-ui';

export type OfferPartKey = 'cover' | 'summary' | 'table' | 'picture' | 'details' | 'capa';
export interface OfferLiveOpts { withAreas: boolean; pics: Set<string>; parts: Record<OfferPartKey, boolean>; lists: Set<string>; letter: boolean }

export interface OfferLiveCtx {
  dock: SideDock;
  parts: { key: OfferPartKey; label: string; def: boolean }[];
  /** Anlage hat Positionen */
  ready(): boolean;
  templates(): Promise<OfferTemplates | null>;
  /** technische Listen, die es in dieser Anlage gibt */
  lists(): Promise<{ key: string; label: string; info: string }[]>;
  hasAreas(): boolean;
  /** 0.430 (Basti): Zaun-Schalter „eine Position am Schluss“ auch hier (gleicher Wert wie im Zaun-Fenster) */
  hasFences(): boolean;
  fenceAsOne(): boolean;
  setFenceAsOne(v: boolean): void;
  /** 0.431 (Basti): Montage/Elektrik/Fracht – gilt für die Anlage */
  extras(): OfferExtras | undefined;
  setExtras(e: OfferExtras): void;
  rates(): Promise<ExtraRates>;
  readOnly(): boolean;
  /** alle Positionen (für „Vorschaubilder“) */
  uids(): Promise<string[]>;
  build(o: OfferLiveOpts, tpl: OfferTemplate | null, lang: Lang): Promise<{ bytes: Uint8Array; name: string; missing: string[] } | null>;
  save(bytes: Uint8Array, name: string): void;
}

export interface OfferLive {
  /** Anlage geändert – Vorschau gleich nachziehen (nur wenn die Karte offen ist) */
  changed(): void;
  /** Karte wurde geöffnet */
  opened(): void;
  dispose(): void;
}

interface Choice { tpl?: string; lang?: ForeignLang; letter: boolean; areas: boolean; pics: boolean; auto: boolean; parts: Partial<Record<OfferPartKey, boolean>>; lists: Record<string, boolean> }
const KEY = 'konfigurator.angebot-live';
const load = (): Choice => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Choice> | null;
    if (v && typeof v === 'object') return { letter: v.letter !== false, areas: !!v.areas, pics: !!v.pics, auto: v.auto !== false, parts: v.parts ?? {}, lists: v.lists ?? {}, ...(v.tpl ? { tpl: v.tpl } : {}), ...(isForeign(v.lang) ? { lang: v.lang } : {}) };
  } catch { /* egal */ }
  return { letter: true, areas: false, pics: false, auto: true, parts: {}, lists: {} };
};

/** alle Seiten eines PDFs als Bilder */
async function pageImages(bytes: Uint8Array, width: number): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const out: string[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i);
      const vp0 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: width / vp0.width });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      await pg.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
      out.push(c.toDataURL('image/jpeg', 0.86));
    }
  } finally { void task.destroy(); }
  return out;
}

export function createOfferLive(host: HTMLElement, ctx: OfferLiveCtx): OfferLive {
  const el = document.createElement('section');
  el.className = 'plant-pos offer-live-side';
  el.style.setProperty('--pw', '820px');
  el.innerHTML = `
    <div class="pos-panel offer-live">
      <div class="pos-head">
        <strong>Angebot</strong><span class="muted small ol-live-state" data-ol-state></span><span class="spacer"></span>
        <button type="button" class="icon-btn" data-olv="refresh" title="Vorschau jetzt aktualisieren" aria-label="Aktualisieren">↻</button>
        <button type="button" class="btn accent small" data-olv="download" title="Angebot als PDF herunterladen">PDF herunterladen</button>
        ${dockHeadButtons()}
      </div>
      <div class="olv-body">
        <aside class="olv-set" data-olv-set></aside>
        <div class="olv-main">
          <div class="olv-langs" data-olv-langs hidden></div>
          <div class="olv-view" data-olv-view><p class="muted olv-empty">Vorschau wird erstellt …</p></div>
        </div>
      </div>
    </div>`;
  host.append(el);
  ctx.dock.add({ id: 'offer', label: 'Angebot', icon: UI_ICONS.offer, el, popWidth: 1100 });
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const setEl = q('[data-olv-set]'), viewEl = q('[data-olv-view]'), stateEl = q('[data-ol-state]'), langsEl = q('[data-olv-langs]');

  let ch = load();
  let templates: OfferTemplates | null = null;
  let tpl: OfferTemplate | null = null;
  let lists: { key: string; label: string; info: string }[] = [];
  let rates: ExtraRates | null = null;
  let last: { bytes: Uint8Array; name: string } | null = null;
  /** 0.413: angezeigte Sprache der Vorschau */
  let view: Lang = 'de';
  let dirty = true, busy = false, again = false, loaded = false;
  let timer = 0;
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(ch)); } catch { /* egal */ } };
  const state = (t: string) => { stateEl.textContent = t ? ` · ${t}` : ''; };
  const partOn = (k: OfferPartKey) => ch.parts[k] ?? ctx.parts.find((p) => p.key === k)?.def ?? false;

  async function loadSettings() {
    const { findTemplate, templateParts } = await import('@/domain/offer-layout');
    templates = await ctx.templates().catch(() => null);
    tpl = findTemplate(templates, ch.tpl ?? null);
    // ohne eigene Wahl: Haken nach der Vorlage
    if (tpl && !Object.keys(ch.parts).length) ch.parts = { ...templateParts(tpl) };
    lists = await ctx.lists().catch(() => []);
    rates = await ctx.rates().catch(() => null);
    loaded = true;
    drawSettings();
  }

  function drawSettings() {
    // 0.452 (Basti): nicht neu aufbauen, solange eine Auswahl/ein Feld darin benutzt wird (Liste klappte sofort zu)
    if (!holdWhileEditing(setEl, drawSettings)) return;
    const hasLetter = !!templates?.items.some((t) => t.letterFirst || t.letterFollow);
    const box = (attr: string, on: boolean, label: string, hint = '') =>
      `<label class="olv-row"><input type="checkbox" ${attr}${on ? ' checked' : ''} /><span>${esc(label)}${hint ? `<br /><span class="muted small">${esc(hint)}</span>` : ''}</span></label>`;
    setEl.innerHTML = `
      ${templates && tpl ? `<label class="olv-tpl"><span class="muted small">Vorlage</span>
        <select data-olv-tpl>${templates.items.map((t) => `<option value="${esc(t.id)}"${t.id === tpl!.id ? ' selected' : ''}>${esc(t.name)}${t.id === templates!.def ? ' ★' : ''}</option>`).join('')}</select></label>
        ${hasLetter ? box('data-olv-flag="letter"', ch.letter, 'Mit Briefpapier') : ''}`
        : '<p class="muted small">Ohne Vorlage: bisheriges Angebot. Vorlagen legt der Admin unter Angebots-Layout an.</p>'}
      <div class="olv-sec">Sprache</div>
      <label class="olv-tpl"><span class="muted small">Zweite Sprache (Deutsch kommt immer)</span>
        <select data-olv-lang><option value="">keine – nur Deutsch</option>${LANGS.map((l) => `<option value="${l.code}"${ch.lang === l.code ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <div class="olv-sec">Abschnitte</div>
      ${ctx.parts.map((p) => box(`data-olv-part="${p.key}"`, partOn(p.key), p.label)).join('')}
      ${partOn('details') ? box('data-olv-flag="pics"', ch.pics, 'Vorschaubilder', 'Bild bei jeder Position') : ''}
      ${ctx.hasAreas() ? box('data-olv-flag="areas"', ch.areas, 'Nach Bereichen gliedern') : ''}
      ${ctx.hasFences() ? box('data-olv-fence', ctx.fenceAsOne(), 'Zaun als eine Position am Schluss', 'alle Zäune zusammen, ohne Pos.-Nr.') : ''}
      <div class="olv-sec">Montage, Elektrik &amp; Fracht</div>
      ${extrasHtml(ctx.extras(), rates, 'oex-live', ctx.readOnly())}
      ${lists.length ? `<div class="olv-sec">Technische Listen</div>${lists.map((l) => box(`data-olv-list="${esc(l.key)}"`, ch.lists[l.key] !== false, l.label, l.info)).join('')}` : ''}
      <div class="olv-sec">Vorschau</div>
      ${box('data-olv-flag="auto"', ch.auto, 'Automatisch aktualisieren', 'nach jeder Änderung an der Anlage')}`;
  }

  const opts = async (): Promise<OfferLiveOpts> => {
    const parts = Object.fromEntries(ctx.parts.map((p) => [p.key, partOn(p.key)])) as Record<OfferPartKey, boolean>;
    return {
      parts, letter: ch.letter, withAreas: ch.areas && ctx.hasAreas(),
      pics: new Set(parts.details && ch.pics ? await ctx.uids() : []),
      lists: new Set(lists.filter((l) => ch.lists[l.key] !== false).map((l) => l.key)),
    };
  };

  async function refresh() {
    if (busy) { again = true; return; }
    if (!ctx.ready()) { viewEl.innerHTML = '<p class="muted olv-empty">Die Anlage ist noch leer – sobald Maschinen drin sind, erscheint hier das Angebot.</p>'; state(''); last = null; return; }
    busy = true; again = false; dirty = false;
    state('wird aktualisiert …');
    el.classList.add('busy');
    try {
      if (!loaded) await loadSettings();
      if (view !== 'de' && view !== ch.lang) view = 'de';
      drawLangs();
      const r = await ctx.build(await opts(), tpl, view);
      if (!r) return;
      last = r;
      missingNote = view !== 'de' && r.missing.length ? ` · ${r.missing.length} ${r.missing.length === 1 ? 'Text' : 'Texte'} noch deutsch` : '';
      const w = Math.min(1400, Math.max(500, Math.round(viewEl.clientWidth * (window.devicePixelRatio || 1))));
      const imgs = await pageImages(r.bytes, w);
      const top = viewEl.scrollTop;
      viewEl.innerHTML = imgs.map((src, i) => `<figure class="olv-page"><img src="${src}" alt="Seite ${i + 1}" /><figcaption class="muted small">Seite ${i + 1} von ${imgs.length}</figcaption></figure>`).join('');
      viewEl.scrollTop = top;
      state(`${view !== 'de' ? `${langName(view)} · ` : ''}aktuell · ${imgs.length} ${imgs.length === 1 ? 'Seite' : 'Seiten'} · ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}${missingNote}`);
    } catch (e) {
      state('Fehler');
      viewEl.innerHTML = `<p class="err olv-empty">Vorschau fehlgeschlagen: ${esc(errorText(e))}</p>`;
    } finally {
      busy = false;
      el.classList.remove('busy');
      if (again || (dirty && ch.auto && ctx.dock.isOpen('offer'))) schedule(300);
    }
  }
  let missingNote = '';
  /** 0.413: Umschalter Deutsch / zweite Sprache über der Vorschau */
  function drawLangs() {
    langsEl.hidden = !ch.lang;
    if (!ch.lang) return;
    langsEl.innerHTML = (['de', ch.lang] as Lang[]).map((l) => `<button type="button" class="olv-lang${l === view ? ' on' : ''}" data-olv-view-lang="${l}" aria-pressed="${l === view}">${esc(langName(l))}</button>`).join('');
  }
  function schedule(ms = 1500) {
    clearTimeout(timer);
    timer = window.setTimeout(() => { void refresh(); }, ms);
  }
  /** Einstellung geändert → gleich neu */
  const settingChanged = () => { persist(); drawSettings(); dirty = true; schedule(250); };

  el.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.matches('[data-olv-tpl]')) {
      const next = templates?.items.find((x) => x.id === t.value);
      if (!next) return;
      tpl = next; ch.tpl = next.id;
      void import('@/domain/offer-layout').then(({ templateParts }) => { ch.parts = { ...templateParts(next) }; settingChanged(); });
      return;
    }
    if (t.matches('[data-olv-lang]')) {
      const v = t.value;
      if (isForeign(v)) ch.lang = v; else delete ch.lang;
      view = ch.lang ?? 'de';
      settingChanged();
      return;
    }
    if (t.matches('[data-olv-fence]')) { ctx.setFenceAsOne(t.checked); settingChanged(); return; }
    if (t.matches('[data-oex]')) { ctx.setExtras(readExtras(setEl, ctx.extras())); settingChanged(); return; }
    if (t.dataset.olvPart) { ch.parts = { ...ch.parts, [t.dataset.olvPart]: t.checked }; settingChanged(); return; }
    if (t.dataset.olvList) { ch.lists = { ...ch.lists, [t.dataset.olvList]: t.checked }; settingChanged(); return; }
    if (t.dataset.olvFlag) {
      const k = t.dataset.olvFlag as 'letter' | 'areas' | 'pics' | 'auto';
      ch = { ...ch, [k]: t.checked };
      if (k === 'auto') { persist(); if (t.checked && dirty) schedule(200); return; }
      settingChanged();
    }
  });
  el.addEventListener('click', (e) => {
    const vl = (e.target as HTMLElement).closest<HTMLElement>('[data-olv-view-lang]');
    if (vl) { const l = vl.dataset.olvViewLang as Lang; if (l !== view) { view = l; dirty = true; drawLangs(); clearTimeout(timer); void refresh(); } return; }
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-olv]');
    if (!b) return;
    if (b.dataset.olv === 'refresh') { loaded = false; dirty = true; void refresh(); }
    if (b.dataset.olv === 'download') void download(b as HTMLButtonElement);
  });

  async function download(btn: HTMLButtonElement) {
    if (!ctx.ready()) { toast('Die Anlage ist noch leer.'); return; }
    btn.disabled = true;
    try {
      // 0.413: Deutsch immer, dazu die zweite Sprache – jeweils frisch erzeugt
      clearTimeout(timer);
      const o = await opts();
      const de = await ctx.build(o, tpl, 'de');
      if (!de) return;
      ctx.save(de.bytes, de.name);
      if (ch.lang) {
        const two = await ctx.build(o, tpl, ch.lang);
        if (two) {
          await new Promise((res) => setTimeout(res, 400));
          ctx.save(two.bytes, two.name);
          if (two.missing.length) toast(`${langName(ch.lang)}: ${two.missing.length} ${two.missing.length === 1 ? 'Text fehlt' : 'Texte fehlen'} – dort steht Deutsch.`);
        }
      }
      toast(ch.lang ? `Angebote heruntergeladen (Deutsch + ${langName(ch.lang)}).` : 'Angebot heruntergeladen.', 'ok');
    } catch (e) { toast(`Angebot fehlgeschlagen: ${errorText(e)}`, 'err'); } finally { btn.disabled = false; }
  }

  return {
    changed() {
      dirty = true;
      if (loaded) drawSettings(); // z. B. Zaun dazu/weg oder im Zaun-Fenster umgeschaltet
      if (!ctx.dock.isOpen('offer')) return;
      if (ch.auto) { state('Änderung – aktualisiert gleich …'); schedule(); } else state('veraltet – ↻ drücken');
    },
    opened() { if (dirty || !last) schedule(50); },
    dispose() { clearTimeout(timer); ctx.dock.remove('offer'); el.remove(); },
  };
}
