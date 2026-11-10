import { routeParam, navigate } from '@/core/router';
import { newId, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { fileUrl } from '@/data/model-storage';
import { saveProject, watchProject } from '@/data/projects-repo';
import { defaultNgoValue, displayName, firstLine, kennung, formatEuro, selectedChoice, isGroup, itemPrice, type Asset, type Ngo, type Project, type ProjectItem } from '@/domain/catalog';
import { GRID_STEPS, itemLabels, normRot } from '@/domain/placement';
import { normalizePos, positionNumbers } from '@/domain/positions';
import { carry, chainParents, followers, withParents } from '@/domain/chain';
import { isDockFrame, type Port } from '@/domain/ports';
import { relationAt } from '@/domain/rules';
import { esc, onAction, toast } from '@/ui/dom';
import { bindThemeButton, themeButtonHtml } from '@/ui/theme';
import { openNgoPopup } from './ngo-popup';
import type { NewSource, PlantScene, PortRef, SceneDisplay, SceneItem, SceneLink, SceneMove, ScenePanels, ToolAction } from '@/render3d/plant-scene';

const GRID_KEY = 'konfigurator.raster';
const POS_KEY = 'konfigurator.positionen-offen';
const ONLY_KEY = 'konfigurator.nur-erlaubte';
/** Anzeige-Einstellungen (0.044): gelten für jede Anlage, gemerkt in diesem Browser */
const DISPLAY_KEY = 'konfigurator.anzeige';
const PANELS_KEY = 'konfigurator.aufgeklappt';
const DISPLAY_DEFAULT: SceneDisplay = { ports: { auto: true, cad: true, hand: true, ins: true }, labels: true };
const PORT_KINDS: { k: keyof SceneDisplay['ports']; color: string; text: string }[] = [
  { k: 'auto', color: '#64748b', text: 'grau · automatisch (Flächenmitten)' },
  { k: 'cad', color: '#8b5cf6', text: 'lila · aus Solid Edge (DOCK_…)' },
  { k: 'hand', color: '#16a34a', text: 'grün · von Hand gesetzt' },
];
function loadJson<T extends object>(key: string, def: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (v && typeof v === 'object') {
      const out = { ...structuredClone(def), ...v };
      // Punkt-Arten einzeln ergänzen (neue Arten sind sichtbar)
      if ('ports' in def) out.ports = { ...(def.ports as object), ...(v.ports ?? {}) };
      return out;
    }
  } catch { /* egal */ }
  return structuredClone(def);
}
const saveJson = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* egal */ } };

/** Farben wie in der 3D-Ansicht: Maschinen rot, Fördertechnik gelb, sonst grau */
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const CAT_COLORS: Record<string, string> = { HM: '#ef4444', ZV: '#22c55e', MA: '#ef4444', FT: '#eab308' };

/** Was die Kartenleiste gerade zeigt */
type Strip =
  | { kind: 'add'; cat: string | null }
  | { kind: 'plus'; target: PortRef; title: string; /** Schalter „nur passende“ für diese Leiste von Hand gesetzt */ only?: boolean }
  | { kind: 'swap'; uid: string; label: string };

/**
 * Eine Anlage bearbeiten (0.030 „Neue Platzierung“): Vollbild-3D, Kopfleiste oben, Dock unten.
 * ⊕ an freien Anschlusspunkten öffnet die Kartenleiste mit passenden Maschinen;
 * Karten antippen (setzt an) oder in die Anlage ziehen (rastet am nächsten Punkt ein).
 */
export function renderProjectPage(root: HTMLElement): () => void {
  const id = routeParam('id');
  if (!id) { navigate('/konfigurator'); return () => {}; }

  let catalog: Catalog | null = null;
  let project: Project | null = null;
  let selected: string | null = null;
  let scene: PlantScene | null = null;
  let strip: Strip | null = null;
  let query = '';
  let grid = 100;
  try { grid = Number(localStorage.getItem(GRID_KEY)) || 100; } catch { /* egal */ }
  if (!GRID_STEPS.includes(grid as never)) grid = 100;
  let onlyAllowed = false;
  try { onlyAllowed = localStorage.getItem(ONLY_KEY) === '1'; } catch { /* egal */ }
  let display = loadJson(DISPLAY_KEY, DISPLAY_DEFAULT);
  const panels = loadJson<ScenePanels>(PANELS_KEY, { tools: false, dims: false });
  let posOpen = true;
  try { posOpen = localStorage.getItem(POS_KEY) !== '0'; } catch { /* egal */ }

  root.innerHTML = `
    <div class="plant">
      <div class="plant-host" data-host><span class="plant-loading muted">3D wird geladen …</span></div>
      <header class="plant-top">
        <a class="pill-btn round" href="#/konfigurator" aria-label="Zurück zu allen Anlagen" title="Alle Anlagen">←</a>
        <div class="pill plant-title"><strong data-name>…</strong><span class="muted hide-sm">Summe</span><strong data-sum>–</strong></div>
        <span class="spacer"></span>
        <div class="pill-group">
          <button type="button" class="pill-btn round" data-action="undo" title="Rückgängig (Strg+Z)" aria-label="Rückgängig" disabled>↶</button>
          <button type="button" class="pill-btn round" data-action="redo" title="Wiederholen (Strg+Y)" aria-label="Wiederholen" disabled>↷</button>
        </div>
        <div class="pill seg2" role="group" aria-label="Ansicht">
          <button type="button" data-view="3d" aria-pressed="true">3D</button>
          <button type="button" data-view="plan" aria-pressed="false">Grundriss</button>
        </div>
        <label class="pill raster" title="Raster beim freien Ziehen"><span class="muted hide-sm">Raster</span>
          <select data-grid aria-label="Raster beim Ziehen">${GRID_STEPS.map((s) => `<option value="${s}" ${s === grid ? 'selected' : ''}>${s.toLocaleString('de-DE')} mm</option>`).join('')}</select>
        </label>
        <div class="view-menu" data-view-menu>
          <button type="button" class="pill-btn round" data-action="view-menu" aria-expanded="false" aria-haspopup="true" title="Anzeige: Punkte und Kurzzeichen ein-/ausblenden" aria-label="Anzeige-Einstellungen">👁</button>
          <div class="view-pop" data-view-pop hidden role="dialog" aria-label="Anzeige">
            <h4>Anschlusspunkte</h4>
            ${PORT_KINDS.map((p) => `<label><input type="checkbox" data-show="${p.k}" ${display.ports[p.k] ? 'checked' : ''} /><span class="dot" style="background:${p.color}"></span>${p.text}</label>`).join('')}
            <h4>Einfügepunkte</h4>
            <label><input type="checkbox" data-show="ins" ${display.ports.ins ? 'checked' : ''} /><span class="dot" style="background:#f97316"></span>orange · Einfügepunkt YE</label>
            <h4>Beschriftung</h4>
            <label><input type="checkbox" data-show="labels" ${display.labels ? 'checked' : ''} />Kurzzeichen an den Maschinen</label>
            <p class="note">Gilt für die ganze Anlage und wird in diesem Browser gemerkt. Ausgeblendete Punkte bekommen kein ⊕, beim Ziehen rastet die Maschine trotzdem dort ein.</p>
          </div>
        </div>
        <button type="button" class="pill-btn" data-action="offer" title="Angebot als PDF herunterladen" aria-label="Angebot als PDF herunterladen">📄<span class="hide-sm"> Angebot (PDF)</span></button>
        <button type="button" class="pill-btn round" data-action="fit" title="Alles zeigen" aria-label="Alles zeigen">⤢</button>
        <button type="button" class="pill-btn round hide-sm" data-action="window" title="In neuem Fenster öffnen (zweiter Bildschirm)" aria-label="In neuem Fenster öffnen">⧉</button>
        <span class="pill-btn round theme">${themeButtonHtml()}</span>
      </header>

      <div class="plant-empty" data-empty hidden>
        <p><strong>Die Anlage ist noch leer.</strong><br />Tippe unten auf <b>＋ Hinzufügen</b> und wähle die erste Maschine – oder ziehe sie direkt hierher.</p>
      </div>

      <section class="plant-strip" data-strip hidden aria-label="Maschinen">
        <div class="strip-head">
          <strong data-strip-title></strong>
          <span class="muted small hide-sm" data-strip-hint></span>
          <span class="spacer"></span>
          <label class="only-allowed" data-only hidden title="Nur Maschinen zeigen, die laut Regelwerk oder Punkt-Namen hier passen">
            <input type="checkbox" data-only-input ${onlyAllowed ? 'checked' : ''} /> <span>nur passende</span></label>
          <input type="search" placeholder="Suchen" aria-label="Maschinen durchsuchen" data-search />
          <button type="button" class="icon-btn" data-action="close-strip" aria-label="Schließen">✕</button>
        </div>
        <div class="strip-cards" data-cards></div>
        <div class="port-menu" data-port-menu role="menu" hidden></div>
      </section>

      <nav class="plant-dock" data-dock aria-label="Hinzufügen"></nav>

      <section class="plant-pos${posOpen ? ' open' : ''}" data-pos>
        <button type="button" class="pos-head" data-action="toggle-pos"><strong>Positionen (<span data-count>0</span>)</strong><span aria-hidden="true" class="caret">▴</span></button>
        <div class="pos-list" data-items></div>
      </section>
      <span class="plant-ver">Version ${__APP_VERSION__}</span>
    </div>`;
  bindThemeButton(root);
  const plant = root.querySelector<HTMLElement>('.plant')!;
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const host = $('[data-host]'), stripEl = $('[data-strip]'), cardsEl = $('[data-cards]'), dockEl = $('[data-dock]');
  const itemsEl = $('[data-items]'), emptyEl = $('[data-empty]');

  // ---------- Anzeige-Einstellungen ----------
  const viewPop = $('[data-view-pop]'), viewBtn = $('[data-action=view-menu]');
  const showMenu = (open: boolean) => { viewPop.hidden = !open; viewBtn.setAttribute('aria-expanded', String(open)); };
  viewPop.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const k = el.dataset.show;
    if (!k) return;
    display = k === 'labels' ? { ...display, labels: el.checked } : { ...display, ports: { ...display.ports, [k]: el.checked } };
    saveJson(DISPLAY_KEY, display);
    scene?.setDisplay(display);
  });
  const onDocDown = (e: PointerEvent) => {
    if (!viewPop.hidden && !(e.target as HTMLElement).closest('[data-view-menu]')) showMenu(false);
  };
  document.addEventListener('pointerdown', onDocDown, true);

  $<HTMLSelectElement>('[data-grid]').addEventListener('change', (e) => {
    grid = Number((e.target as HTMLSelectElement).value);
    try { localStorage.setItem(GRID_KEY, String(grid)); } catch { /* egal */ }
    scene?.setGrid(grid);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => b.addEventListener('click', () => {
    root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    scene?.setView(b.dataset.view as '3d' | 'plan');
  }));
  $<HTMLInputElement>('[data-only-input]').addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    // gilt für diese Leiste; ohne Namens-Treffer wird es auch als Grundeinstellung gemerkt
    if (strip?.kind === 'plus') strip.only = on;
    onlyAllowed = on;
    try { localStorage.setItem(ONLY_KEY, onlyAllowed ? '1' : '0'); } catch { /* egal */ }
    drawCards();
  });
  // Positionsnummer von Hand: Enter oder Verlassen übernimmt, Esc verwirft, leer = wieder automatisch
  itemsEl.addEventListener('keydown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement>('[data-pos-nr]');
    if (!el) return;
    if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
    else if (e.key === 'Escape') { e.stopPropagation(); el.dataset.cancel = '1'; el.blur(); }
  });
  itemsEl.addEventListener('focusin', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement>('[data-pos-nr]');
    if (el) el.select();
  });
  itemsEl.addEventListener('focusout', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLInputElement>('[data-pos-nr]');
    if (!el || !project) return;
    const uid = el.dataset.posNr!;
    const it = project.items.find((x) => x.uid === uid);
    if (!it) return;
    if (el.dataset.cancel) { delete el.dataset.cancel; drawProject(); return; }
    const auto = positionNumbers(project.items.map((x) => (x.uid === uid ? { ...x, pos: undefined } : x)), (x) => maps().byId.has(x.assetId)).get(uid)?.pos;
    let v = normalizePos(el.value);
    if (v === auto) v = ''; // die automatische Nummer eingetippt = bleibt automatisch
    if (v === (it.pos ?? '')) { drawProject(); return; }
    updateItem(uid, { pos: v || undefined });
  });
  $<HTMLInputElement>('[data-search]').addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value.trim().toLowerCase();
    drawCards();
  });

  const maps = () => ({
    byId: new Map((catalog?.assets ?? []).map((a) => [a.id, a])),
    ngos: new Map((catalog?.ngos ?? []).map((n) => [n.id, n] as [string, Ngo])),
  });

  // ---------- Dock unten ----------
  function drawDock() {
    if (!catalog) return;
    const cats = catalog.categories.filter((c) => catalog!.assets.some((a) => a.category === c.code));
    const on = (cat: string | null) => strip?.kind === 'add' && strip.cat === cat;
    dockEl.innerHTML = `
      <button type="button" class="dock-btn main${on(null) ? ' on' : ''}" data-action="dock" data-cat=""><span class="dock-icon">＋</span><em>Hinzufügen</em></button>
      ${cats.map((c) => `<button type="button" class="dock-btn${on(c.code) ? ' on' : ''}" data-action="dock" data-cat="${esc(c.code)}">
        <span class="dock-icon" style="--c:${CAT_COLORS[c.code] ?? '#94a3b8'}">${esc(c.code)}</span><em>${esc(c.name)}</em></button>`).join('')}`;
  }

  // ---------- Punkt-Auswahl bei mehreren passenden Punkten (0.045) ----------
  /** gewählter Punkt je Maschine (bis zum Ansetzen oder Zurücksetzen) */
  const portChoice = new Map<string, PortRef>();
  const sameRef = (a: PortRef, b: PortRef) => a.uid === b.uid && a.port === b.port;
  /** gleich gute freie Punkte, an die die Maschine per Name passt */
  function goCandidates(assetId: string): PortRef[] {
    if (!scene) return [];
    return scene.candidateTargets(assetId, selected).filter((t) => { const p = scene!.portOf(t); return !!p && !!relate(t.uid, p, assetId)?.byName; });
  }
  const chosenOf = (assetId: string, c: PortRef[]): PortRef => {
    const ch = portChoice.get(assetId);
    return (ch && c.find((t) => sameRef(t, ch))) || c[0];
  };
  function goTag(assetId: string, g: { title: string; count: number } | undefined): string {
    if (!g) return '';
    if (g.count < 2) return `<span class="pcard-tag" title="Antippen setzt hier an">→ ${esc(g.title)}</span>`;
    const picked = portChoice.has(assetId);
    return `<span class="pcard-tag pick${picked ? ' picked' : ''}" data-pick-port="${esc(assetId)}" role="button" tabindex="0"
      title="${g.count} passende Punkte – antippen zum Auswählen. Jetzt: ${esc(g.title)}"><span class="pick-txt">→ ${esc(g.title)}</span><b class="pick-ico" aria-hidden="true">▾${g.count}</b></span>`;
  }
  const menuEl = $('[data-port-menu]');
  let menuFor: string | null = null;
  function closePortMenu() {
    if (!menuFor) return;
    const id = menuFor;
    menuFor = null;
    menuEl.hidden = true;
    const ch = portChoice.get(id);
    scene?.setHint(ch ? [ch] : null);
  }
  function openPortMenu(assetId: string, anchor: HTMLElement) {
    if (!scene) return;
    const c = goCandidates(assetId);
    if (c.length < 2) return;
    const a = maps().byId.get(assetId);
    const cur = chosenOf(assetId, c);
    menuFor = assetId;
    menuEl.innerHTML = `<div class="port-menu-head">${esc(a ? displayName(a) : '')} ansetzen an …</div>
      ${c.map((t, i) => {
        const p = scene!.portOf(t)!;
        const on = sameRef(t, cur);
        const owner = scene!.portTitle(t).split(' · ')[0];
        return `<button type="button" class="port-menu-item${on ? ' on' : ''}" data-port-pick="${i}" role="menuitemradio" aria-checked="${on}">
          <span class="num ${p.source}">${i + 1}</span>
          <span class="txt"><strong>${esc(p.name)}</strong>${p.info ? `<span class="info">${esc(p.info)}</span>` : '<span class="info muted">keine Info</span>'}<span class="muted small">an ${esc(owner)}</span></span>
          ${on ? '<span class="check" aria-hidden="true">✓</span>' : ''}</button>`;
      }).join('')}
      ${portChoice.has(assetId) ? '<button type="button" class="port-menu-item reset" data-port-reset>↺ Auswahl zurücksetzen</button>' : ''}`;
    menuEl.hidden = false;
    // unter dem Symbol aufklappen
    const sr = stripEl.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
    const w = 260;
    menuEl.style.left = `${Math.max(8, Math.min(ar.right - sr.left - w, sr.width - w - 8))}px`;
    menuEl.style.top = `${ar.bottom - sr.top + 4}px`;
    scene.setHint(c);
    const pick = (i: number | null) => {
      if (i === null) portChoice.delete(assetId); else portChoice.set(assetId, c[i]);
      closePortMenu();
      drawCards();
    };
    menuEl.onclick = (e) => {
      const t = e.target as HTMLElement;
      const b = t.closest<HTMLElement>('[data-port-pick]');
      if (b) pick(Number(b.dataset.portPick));
      else if (t.closest('[data-port-reset]')) pick(null);
    };
    // Maus über einem Eintrag: diesen Punkt im Bild hervorheben
    menuEl.onpointerover = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-port-pick]');
      scene?.setActivePlus(b ? c[Number(b.dataset.portPick)] : null);
    };
    menuEl.onpointerleave = () => scene?.setActivePlus(null);
  }
  document.addEventListener('pointerdown', (e) => {
    if (!menuFor) return;
    const t = e.target as HTMLElement;
    if (menuEl.contains(t) || t.closest('[data-pick-port]')) return;
    closePortMenu();
  }, true);

  // ---------- Kartenleiste ----------
  function openStrip(s: Strip | null) {
    strip = s;
    closePortMenu();
    scene?.setHint(null);
    query = '';
    $<HTMLInputElement>('[data-search]').value = '';
    scene?.setActivePlus(s?.kind === 'plus' ? s.target : null);
    drawDock();
    drawCards();
  }

  /** Kann das Asset überhaupt irgendwo andocken? (automatische, eigene oder Solid-Edge-Punkte) */
  const hasPorts = (a: Asset) => !a.noAutoPorts || !!a.ports?.length || !!a.model?.frames?.some((f) => isDockFrame(f.name));

  const previews = new Map<string, Promise<string>>();
  function previewOf(a: Asset): Promise<string> | null {
    const p = a.model?.previewPath;
    if (!p) return null;
    if (!previews.has(p)) previews.set(p, fileUrl(p).catch(() => ''));
    return previews.get(p)!;
  }

  /** Regelwerk: Maschine des Elements `uid` */
  const assetOfItem = (uid: string) => {
    const it = project?.items.find((x) => x.uid === uid);
    return it ? maps().byId.get(it.assetId) : undefined;
  };
  const relate = (uid: string, port: Port, assetId: string) => {
    const a = assetOfItem(uid), b = maps().byId.get(assetId);
    return a && b ? relationAt(a, port, b) : null;
  };

  function drawCards() {
    stripEl.hidden = !strip;
    if (!strip || !catalog) return;
    const { byId, ngos } = maps();
    let list = catalog.assets.slice();
    if (strip.kind === 'add' && strip.cat) list = list.filter((a) => a.category === (strip as { cat: string }).cat);
    if (strip.kind === 'plus') list = list.filter(hasPorts);
    if (query) list = list.filter((a) => [kennung(a), a.id].some((x) => x.toLowerCase().includes(query)));
    // Regelwerk: beim ⊕ die erlaubten hervorheben (oder nur diese zeigen)
    const rel = new Map<string, ReturnType<typeof relate>>();
    const plusPort = strip.kind === 'plus' ? scene?.portOf(strip.target) ?? null : null;
    if (strip.kind === 'plus' && plusPort) for (const a of list) rel.set(a.id, relate(strip.target.uid, plusPort, a.id));
    const allowedCount = [...rel.values()].filter(Boolean).length;
    const nameCount = [...rel.values()].filter((r) => r?.byName).length;
    // Punkt mit passendem Namen (z. B. „VZO“): sofort nur die passenden zeigen – Schalter hebt das auf
    const only = strip.kind === 'plus' ? strip.only ?? (nameCount > 0 || onlyAllowed) : false;
    const onlyEl = $('[data-only]');
    onlyEl.hidden = strip.kind !== 'plus';
    onlyEl.querySelector('span')!.textContent = `nur passende (${allowedCount})`;
    $<HTMLInputElement>('[data-only-input]').checked = only;
    if (only) list = list.filter((a) => rel.get(a.id));
    const catOrder = new Map(catalog.categories.map((c, i) => [c.code, i]));
    list.sort((a, b) => Number(!rel.get(a.id)) - Number(!rel.get(b.id)) || Number(!rel.get(a.id)?.byName) - Number(!rel.get(b.id)?.byName) || (catOrder.get(a.category) ?? 99) - (catOrder.get(b.category) ?? 99) || collator.compare(a.name, b.name) || (a.wwSeite ?? '').localeCompare(b.wwSeite ?? '') || a.id.localeCompare(b.id));
    const dim = strip.kind === 'plus' && allowedCount > 0;
    // Hinzufügen: Maschinen, die per Name an einen freien Punkt der Anlage passen, zeigen wohin (antippen setzt dort an)
    // mehrere gleich gute Punkte (z. B. zwei „VZO“): ▾ öffnet die Auswahl (0.045)
    const goes = new Map<string, { title: string; count: number }>();
    if (strip.kind === 'add' && scene && project?.items.length) for (const a of list) {
      const c = goCandidates(a.id);
      if (c.length) goes.set(a.id, { title: scene.portTitle(chosenOf(a.id, c)), count: c.length });
    }
    if (goes.size) list.sort((a, b) => Number(!goes.has(a.id)) - Number(!goes.has(b.id)));
    const key = [...rel.values()].find((r) => r?.byName && !r.reverse)?.byName;
    const title = strip.kind === 'plus' ? `Passt an ${strip.title}${key && only ? ` · nur „${key}“` : ''}`
      : strip.kind === 'swap' ? `${strip.label} tauschen gegen …`
      : strip.cat ? catalog.categories.find((c) => c.code === (strip as { cat: string }).cat)?.name ?? strip.cat : 'Hinzufügen';
    const hint = strip.kind === 'plus' ? 'Antippen setzt dort an · oder in die Anlage ziehen'
      : strip.kind === 'swap' ? 'Antippen tauscht, die Lage bleibt'
      : 'Antippen hängt hinten an · Ziehen setzt an einen Anschlusspunkt';
    $('[data-strip-title]').textContent = title;
    $('[data-strip-hint]').textContent = hint;
    cardsEl.innerHTML = list.map((a) => {
      const r = rel.get(a.id);
      const cls = r || goes.has(a.id) ? ' ok' : dim ? ' dim' : '';
      const info = r?.byName ? `passt per Name „${r.byName}“${r.reverse ? ' · rückwärts' : ''}`
        : r ? `Abstand ${r.gap.toLocaleString('de-DE')} mm${r.reverse ? ' · rückwärts' : ''}` : (a.description || kennung(a)) + (isGroup(a) ? ' · Gruppe' : '');
      return `
      <button type="button" class="pcard${cls}" data-card="${esc(a.id)}" title="${esc(kennung(a))}">
        ${r ? `<span class="pcard-tag">${r.byName ? esc(r.byName) : 'erlaubt'}</span>` : goTag(a.id, goes.get(a.id))}
        <span class="pcard-thumb" style="--c:${CAT_COLORS[a.category] ?? '#94a3b8'}"><i></i></span>
        <strong class="one-line">${esc(displayName(a))}</strong>
        <span class="muted small one-line">${esc(info)}</span>
        <span class="small price">${formatEuro(itemPrice(a, {}, byId, ngos))}</span>
      </button>`;
    }).join('') || `<p class="muted strip-empty">${!catalog.assets.length ? 'Der Katalog ist noch leer. Assets legst du im Admin-Bereich an.'
      : strip.kind === 'plus' && only && !query ? 'Hier passt laut Regelwerk und Punkt-Namen nichts. Schalter „nur passende“ ausschalten, um alle zu sehen.' : 'Nichts gefunden.'}</p>`;
    cardsEl.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => {
      const a = byId.get(el.dataset.card!);
      const p = a && previewOf(a);
      if (p) void p.then((url) => { if (url) el.querySelector('.pcard-thumb')!.innerHTML = `<img src="${esc(url)}" alt="" draggable="false" />`; });
    });
  }

  const sourceOf = (a: Asset): NewSource => ({
    id: a.id,
    key: `${a.id}|${a.updatedAt}`,
    label: a.kurz?.trim() || a.type || a.id,
    asset: a,
    build: async () => (await import('@/render3d/asset-object')).buildAssetObject(a),
  });

  // Karten: antippen = ansetzen, ziehen = in die Anlage ziehen
  let press: { id: string; x: number; y: number; pointer: number; type: string; dragged: boolean } | null = null;
  cardsEl.addEventListener('pointerdown', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card]');
    if (!el || e.button !== 0 || (e.target as HTMLElement).closest('[data-pick-port]')) return;
    press = { id: el.dataset.card!, x: e.clientX, y: e.clientY, pointer: e.pointerId, type: e.pointerType, dragged: false };
  });
  cardsEl.addEventListener('pointermove', (e) => {
    if (!press || press.dragged || e.pointerId !== press.pointer || strip?.kind === 'swap') return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (Math.hypot(dx, dy) < 10) return;
    // mit dem Finger: waagerecht blättert die Leiste, nach oben ziehen holt die Maschine heraus
    if (press.type !== 'mouse' && Math.abs(dx) > Math.abs(dy)) { press = null; return; }
    const a = maps().byId.get(press.id);
    if (!a || !scene) return;
    press.dragged = true;
    plant.classList.add('dragging');
    try { (e.target as HTMLElement).releasePointerCapture?.(e.pointerId); } catch { /* egal */ }
    scene.dragNew(sourceOf(a), e);
    const done = () => { plant.classList.remove('dragging'); document.removeEventListener('pointerup', done); document.removeEventListener('pointercancel', done); };
    document.addEventListener('pointerup', done);
    document.addEventListener('pointercancel', done);
  });
  cardsEl.addEventListener('click', (e) => {
    const pk = (e.target as HTMLElement).closest<HTMLElement>('[data-pick-port]');
    if (pk) {
      e.preventDefault();
      press = null;
      if (menuFor === pk.dataset.pickPort) closePortMenu(); else { closePortMenu(); openPortMenu(pk.dataset.pickPort!, pk); }
      return;
    }
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-card]');
    const wasDrag = press?.dragged;
    press = null;
    if (!el || wasDrag) return;
    const a = maps().byId.get(el.dataset.card!);
    if (a) void pickCard(a);
  });

  async function pickCard(a: Asset) {
    if (!project || !strip) return;
    if (strip.kind === 'swap') {
      const uid = strip.uid;
      openStrip(null);
      updateItem(uid, { assetId: a.id, selections: {} });
      toast(`Getauscht gegen ${displayName(a)}`);
      return;
    }
    let place: ProjectItem['place'];
    let link: SceneLink | undefined;
    const wasPlus = strip.kind === 'plus';
    const at = async (t: PortRef) => {
      place = (await scene!.attachPlace(t, sourceOf(a))) ?? undefined;
      const p = scene!.portOf(t);
      if (place && p) link = { parent: t.uid, parentPort: p.name };
    };
    if (strip.kind === 'plus' && scene) await at(strip.target);
    else if (scene) {
      // Regelwerk: bevorzugter freier Anschlusspunkt (zuerst am gewählten Element)
      // auch automatisch per Name: Maschine „VZO …“ kommt an den freien Punkt „VZO“
      const c = goCandidates(a.id);
      const t = c.length ? chosenOf(a.id, c) : scene.preferredTarget(a.id, selected);
      portChoice.delete(a.id);
      closePortMenu();
      scene.setHint(null);
      if (t) {
        await at(t);
        if (place) toast(`Angesetzt an ${scene.portTitle(t)}`);
      }
    }
    addItem(a, place, link);
    if (wasPlus) openStrip(null);
  }

  /** Neue Position; Vorgänger = das Element, an dem sie eingerastet ist, sonst die letzte Position */
  function addItem(a: Asset, place?: ProjectItem['place'], link?: SceneLink) {
    if (!project) return;
    const last = project.items[project.items.length - 1]?.uid ?? null;
    const item: ProjectItem = { uid: newId('pos'), assetId: a.id, selections: {}, ...(place ? { place } : {}),
      parent: link?.parent ?? last, ...(link ? { parentPort: link.parentPort } : {}) };
    selected = item.uid;
    persist({ ...project, items: [...project.items, item] });
    scene?.select(item.uid);
  }

  // ---------- Positionen ----------
  function drawProject() {
    if (!project || !catalog) return;
    const { byId, ngos } = maps();
    const labels = itemLabels(project.items, byId);
    const nums = positionNumbers(project.items, (it) => byId.has(it.assetId));
    $('[data-name]').textContent = project.name;
    let sum = 0;
    itemsEl.innerHTML = project.items.map((it) => {
      const a = byId.get(it.assetId);
      if (!a) return `<div class="pos-row"><span class="grow err small">${esc(it.assetId)} gibt es nicht mehr im Katalog</span>
        <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Entfernen">✕</button></div>`;
      const price = itemPrice(a, it.selections, byId, ngos);
      sum += price;
      const opts = a.ngoIds.map((nid) => ngos.get(nid)).filter((n): n is Ngo => !!n)
        .map((n) => `${n.name}: ${fmtValue(n, it.selections[n.id] ?? defaultNgoValue(n, a), a)}`).join(' · ');
      const nr = nums.get(it.uid)!;
      const nrTitle = nr.dup ? 'Diese Positionsnummer gibt es mehrfach. ' : '';
      return `
        <div class="pos-row${it.uid === selected ? ' on' : ''}">
          <input class="pos-nr${nr.manual ? ' manual' : ''}${nr.dup ? ' dup' : ''}" data-pos-nr="${esc(it.uid)}" value="${esc(nr.pos)}" inputmode="numeric" maxlength="10"
            aria-label="Positionsnummer" title="${nrTitle}${nr.manual ? 'Von Hand vergeben – leeren und Enter: wieder automatisch' : 'Positionsnummer (automatisch) – zum Ändern hineinklicken'}" />
          <button type="button" class="pos-main" data-action="select" data-uid="${esc(it.uid)}" title="${esc([a.id, opts].filter(Boolean).join(' · '))}">
            <span class="kurz">${esc(labels.get(it.uid))}</span>
            <span class="grow one-line">${esc(displayName(a))}</span>
            <strong class="price">${formatEuro(price)}</strong>
          </button>
          <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Position entfernen">✕</button>
        </div>`;
    }).join('') || '<p class="muted small">Noch keine Positionen.</p>';
    $('[data-count]').textContent = String(project.items.length);
    $('[data-sum]').textContent = formatEuro(sum);
    emptyEl.hidden = project.items.length > 0 || !!strip;
    syncScene();
  }

  function syncScene() {
    if (!scene || !project || !catalog) return;
    const { byId } = maps();
    const labels = itemLabels(project.items, byId);
    const parents = chainParents(project.items);
    const items: SceneItem[] = [];
    for (const it of project.items) {
      const a = byId.get(it.assetId);
      if (!a) continue;
      items.push({
        uid: it.uid,
        assetId: a.id,
        label: labels.get(it.uid) ?? '',
        key: `${a.id}|${a.updatedAt}`,
        asset: a,
        place: it.place,
        parent: parents.get(it.uid) ?? null,
        parentPort: it.parentPort,
        build: async () => (await import('@/render3d/asset-object')).buildAssetObject(a),
      });
    }
    scene.sync(items);
  }

  // ---------- 3D ----------
  let disposed = false;
  void import('@/render3d/plant-scene').then(({ createPlantScene }) => {
    if (disposed) return;
    host.innerHTML = '';
    scene = createPlantScene(host, {
      onSelect: (uid) => { selected = uid; if (strip && strip.kind !== 'add') openStrip(null); drawProject(); },
      onMove: (moves, link) => applyMoves(moves, link),
      onAutoPlace: (uid, place, link) => updateItem(uid, { place, ...(link ? { parentPort: link.parentPort } : {}) }, { quiet: true, history: false }),
      onPlus: (target, title) => { openStrip({ kind: 'plus', target, title }); drawProject(); },
      onTool: (uid, action) => tool(uid, action),
      onDrop: (src, place, link) => { const a = maps().byId.get(src.id); if (a) addItem(a, place, link); },
      relate,
      display,
      panels,
      onPanels: (p) => saveJson(PANELS_KEY, p),
    });
    scene.setGrid(grid);
    if (selected) scene.select(selected);
    syncScene();
  });

  // ---------- Ändern, Rückgängig, Speichern ----------
  const undoStack: ProjectItem[][] = [];
  const redoStack: ProjectItem[][] = [];
  const drawUndo = () => {
    $<HTMLButtonElement>('[data-action=undo]').disabled = !undoStack.length;
    $<HTMLButtonElement>('[data-action=redo]').disabled = !redoStack.length;
  };
  let saveTimer = 0;
  let pending: Project | null = null;
  const persist = (p: Project, o: { quiet?: boolean; history?: boolean } = {}) => {
    if (project && o.history !== false) {
      undoStack.push(project.items);
      if (undoStack.length > 100) undoStack.shift();
      redoStack.length = 0;
    }
    drawUndo();
    // Kette fest speichern: jede Position kennt ihren Vorgänger (ältere Anlagen bekommen ihn hier)
    p = { ...p, items: withParents(p.items) };
    project = p;
    if (selected && !p.items.some((x) => x.uid === selected)) selected = null;
    drawProject();
    pending = p;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      const q = pending;
      pending = null;
      if (!q) return;
      try { await saveProject(q); } catch (e) { if (!o.quiet) toast(`Speichern fehlgeschlagen: ${(e as Error).message}`, 'err'); }
    }, o.quiet ? 400 : 60);
  };
  function updateItem(uid: string, patch: Partial<ProjectItem>, o?: { quiet?: boolean; history?: boolean }) {
    if (!project) return;
    persist({ ...project, items: project.items.map((x) => (x.uid === uid ? { ...x, ...patch } : x)) }, o);
  }
  /** Mehrere Positionen auf einmal verschieben (ein Schritt für Rückgängig); mit `link` hängt die erste an einen neuen Vorgänger */
  function applyMoves(moves: SceneMove[], link?: SceneLink) {
    if (!project || !moves.length) return;
    const by = new Map(moves.map((m) => [m.uid, m.place]));
    const head = moves[0].uid;
    persist({ ...project, items: project.items.map((x) => {
      const place = by.get(x.uid);
      if (!place) return x;
      return x.uid === head && link ? { ...x, place, parent: link.parent, parentPort: link.parentPort } : { ...x, place };
    }) });
  }
  function undo(redo = false) {
    if (!project) return;
    const from = redo ? redoStack : undoStack, to = redo ? undoStack : redoStack;
    const items = from.pop();
    if (!items) return;
    to.push(project.items);
    persist({ ...project, items }, { history: false });
    scene?.select(selected);
  }

  function tool(uid: string, action: ToolAction) {
    if (!project) return;
    const it = project.items.find((x) => x.uid === uid);
    if (!it) return;
    if (action === 'rotate') {
      // die Nachfolger schwenken mit (um den Nullpunkt des gedrehten Elements)
      if (!it.place) return;
      const to = { ...it.place, rot: normRot(it.place.rot + 90) };
      const parents = chainParents(project.items);
      const moves: SceneMove[] = [{ uid, place: to }];
      for (const u of followers(uid, parents)) {
        const f = project.items.find((x) => x.uid === u);
        if (f?.place) moves.push({ uid: u, place: carry(it.place, to, f.place) });
      }
      applyMoves(moves);
    } else if (action === 'duplicate') {
      // Kopie hängt direkt hinter dem Original (an dessen freiem Punkt)
      const copy: ProjectItem = { ...structuredClone(it), uid: newId('pos'), place: undefined, parent: uid, parentPort: undefined };
      const i = project.items.indexOf(it);
      selected = copy.uid;
      persist({ ...project, items: [...project.items.slice(0, i + 1), copy, ...project.items.slice(i + 1)] });
      scene?.select(copy.uid);
    } else if (action === 'delete') {
      if (selected === uid) selected = null;
      if (strip && strip.kind !== 'add') openStrip(null);
      // Nachfolger bleiben stehen (es entsteht eine Lücke) und hängen sich an den Vorgänger des gelöschten Elements;
      // ihr Maß gilt dann bis zu dessen Anschlusspunkt (Basti 0.042)
      const parents = chainParents(project.items);
      const up = parents.get(uid) ?? null;
      const by = new Map<string, Partial<ProjectItem>>();
      for (const c of project.items.filter((x) => parents.get(x.uid) === uid)) by.set(c.uid, { parent: up, parentPort: it.parentPort });
      persist({ ...project, items: project.items.filter((x) => x.uid !== uid).map((x) => (by.has(x.uid) ? { ...x, ...by.get(x.uid) } : x)) });
      scene?.select(selected);
    } else if (action === 'options') openOptions(uid);
    else if (action === 'swap') {
      const labels = itemLabels(project.items, maps().byId);
      openStrip({ kind: 'swap', uid, label: labels.get(uid) ?? '' });
    }
  }

  onAction(root, {
    dock: (el) => {
      const cat = el.dataset.cat || null;
      openStrip(strip?.kind === 'add' && strip.cat === cat ? null : { kind: 'add', cat });
      drawProject();
    },
    'close-strip': () => { openStrip(null); drawProject(); },
    remove: (el) => tool(el.dataset.uid!, 'delete'),
    select: (el) => { selected = el.dataset.uid!; scene?.select(selected); drawProject(); },
    'view-menu': () => showMenu(viewPop.hidden),
    'toggle-pos': () => {
      posOpen = !posOpen;
      $('[data-pos]').classList.toggle('open', posOpen);
      try { localStorage.setItem(POS_KEY, posOpen ? '1' : '0'); } catch { /* egal */ }
    },
    undo: () => undo(),
    redo: () => undo(true),
    fit: () => scene?.fitAll(),
    window: () => window.open(location.href, '_blank', 'popup,width=1400,height=900'),
    offer: (el) => void makeOffer(el as HTMLButtonElement),
  });

  /** Angebot als PDF: Positionen 010, 020 …, Gesamtbild der Linie, Vorschaubilder der Maschinen */
  async function makeOffer(btn: HTMLButtonElement) {
    if (!project || !catalog) return;
    if (!project.items.length) { toast('Die Anlage ist noch leer.'); return; }
    btn.disabled = true;
    toast('Angebot wird erstellt …');
    try {
      const { buildOffer } = await import('@/domain/offer');
      const offer = buildOffer(project.items, catalog);
      const tags = new Map(offer.positions.map((p) => [p.uid, p.pos]));
      const overview = scene?.overview(1600, 900, tags) ?? null;
      const images = new Map<string, string>();
      await Promise.all(offer.positions.map(async (p) => {
        const url = await previewOf(p.asset);
        const data = url ? await imageData(url) : null;
        if (data) images.set(p.uid, data);
      }));
      const { downloadOfferPdf } = await import('./offer-pdf');
      const name = `Angebot ${project.name}`.replace(/[\\/:*?"<>|]+/g, '-').trim();
      await downloadOfferPdf({ plantName: project.name, offer, overview, images }, `${name}.pdf`);
      toast('Angebot heruntergeladen.', 'ok');
    } catch (e) {
      toast(`Angebot fehlgeschlagen: ${(e as Error).message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, select, textarea, dialog')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(true); }
    else if (e.key === 'Escape' && !viewPop.hidden) showMenu(false);
    else if (e.key === 'Escape' && strip) { openStrip(null); drawProject(); }
  };
  document.addEventListener('keydown', onKey);

  function openOptions(uid: string) {
    if (!project) return;
    const it = project.items.find((x) => x.uid === uid);
    const { byId, ngos } = maps();
    const asset: Asset | undefined = it && byId.get(it.assetId);
    if (!it || !asset) return;
    if (!asset.ngoIds.length) { toast('Für diese Maschine gibt es keine Optionen.'); return; }
    openNgoPopup({
      asset, selections: it.selections, byId, ngos,
      onSave: async (selections) => updateItem(uid, { selections }),
    });
  }

  const stopCatalog = watchCatalog((c) => { catalog = c; drawDock(); drawCards(); drawProject(); });
  const stopProject = watchProject(id, (p) => {
    if (!p) { $('[data-name]').textContent = 'Anlage nicht gefunden'; return; }
    if (pending) return; // eigene Änderung ist noch nicht gespeichert
    project = p;
    if (selected && !p.items.some((x) => x.uid === selected)) selected = null;
    drawProject();
  });
  return () => {
    disposed = true;
    if (pending) void saveProject(pending);
    clearTimeout(saveTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerdown', onDocDown, true);
    stopCatalog(); stopProject();
    scene?.dispose();
  };
}

function fmtValue(n: Ngo, v: unknown, a: Asset): string {
  if (n.kind === 'bool') return v ? 'ja' : 'nein';
  if (n.kind === 'number') return `${v}${n.unit ? ` ${n.unit}` : ''}`;
  return firstLine(selectedChoice(n, v, a)?.label ?? '');
}

/** Bild laden und als JPEG-Daten-URL mit weißem Hintergrund liefern (für das PDF) */
function imageData(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const max = 600;
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d')!;
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
