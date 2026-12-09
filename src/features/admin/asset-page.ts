import { errorText } from '@/core/errors';
import { isAdmin } from '@/data/auth';
import { saveAsset, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { renderCodeTab } from './code-tab';
import { assetInput, buildCode, checkTemplate, CODE_MAX, templateOfAsset } from '@/domain/machine-code';
import { navigate, routeParam } from '@/core/router';
import { asWwSeite, isGroup, kennung, type Asset } from '@/domain/catalog';
import { esc, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { renderAdminLogin } from './admin-page';
import { assetFormParts, bindAssetForm, copyAssetDialog, openAssetWindow, readAssetForm, removeAsset } from './assets-tab';
import { bindPorts, portsTabHtml } from './ports-section';
import { bindRules, rulesTabHtml } from './rules-section';
import { bindFamilyCopy, familyCopyHtml } from './family-copy';
import { bindGen, genTabHtml, paSelected, readGen } from './gen-section';
import { bindPriceFormulas, priceFormulasHtml } from './price-formulas';
import { genDerive, genValues, PA_FAMILY_ID } from '@/domain/generators';
import { paPortDefs } from '@/domain/generators/pa';
import { bindProcess, processTabHtml, readProcess, showProcessTab } from './process-section';
import { bindPlanPdf, planPdfHtml } from './plan-pdf-section';
import { bindPhoto, photoHtml } from './photo-section';
import { bindInfo, infoHtml } from './info-section';
import { assetLangHtml, bindAssetLang } from './asset-lang-section';
import { resetLangTab } from './offer-lang-tab';
import { moveTranslations } from '@/data/offer-layout-repo';
import { textMove } from '@/domain/offer-i18n';
import { attachModelSection, modelFileHtml, modelViewerHtml, originFieldsetHtml } from './model-section';

type TabId = 'allgemein' | 'bauart' | 'masse' | 'ports' | 'regeln' | 'bearbeitung' | 'datei' | 'ngo' | 'code';
const TAB_KEY = 'konfigurator.assetTab';

/**
 * Eigene Seite für ein Asset: links groß die 3D-Ansicht, rechts Reiter.
 * Lässt sich auch in einem eigenen Browserfenster öffnen (…&fenster=1), z. B. auf dem zweiten Bildschirm.
 */
export function renderAssetPage(root: HTMLElement): void | (() => void) {
  const main = renderLayout(root, { back: '#/admin?seite=assets', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Admin', href: '#/admin' }, { label: 'Assets', href: '#/admin?seite=assets' }, { label: 'Asset' }] });
  if (!isAdmin()) return renderAdminLogin(main);
  const id = routeParam('id') ?? '';
  const ownWindow = routeParam('fenster') === '1';
  main.classList.add('full');
  main.innerHTML = '<p class="muted">Asset wird geladen …</p>';

  let cleanup = () => {};
  let started = false;
  const stopWatch = watchCatalog(
    (c) => {
      if (started) return; // Änderungen anderswo überschreiben keine laufende Bearbeitung
      const a = c.assets.find((x) => x.id === id);
      if (!a) { main.innerHTML = `<p class="err">Asset „${esc(id)}“ nicht gefunden.</p><p><a class="btn" href="#/admin?seite=assets">Zur Asset-Liste</a></p>`; return; }
      started = true;
      cleanup = renderEditor(main, c, a, ownWindow);
    },
    (e) => { main.innerHTML = `<p class="err">Katalog konnte nicht geladen werden: ${esc(e.message)}</p>`; },
  );
  return () => { stopWatch(); cleanup(); };
}

function renderEditor(main: HTMLElement, c: Catalog, asset: Asset, ownWindow: boolean): () => void {
  const group = isGroup(asset);
  const parts = assetFormParts(c, asset, group);
  const tabs: { id: TabId; label: string; html: string }[] = [
    { id: 'allgemein', label: 'Allgemein', html: `${parts.ident}${group ? '' : codeBoxHtml(asset, c)}${parts.general}${group ? '' : priceFormulasHtml(asset)}${parts.comps}${parts.infos}${photoHtml()}${planPdfHtml()}${group ? '' : infoHtml()}${group ? '' : assetLangHtml()}${parts.used}` },
    { id: 'masse', label: group ? 'Maße' : 'Maße & Nullpunkt', html: `${parts.dims}${group ? '' : originFieldsetHtml(asset) + familyCopyHtml('origin', asset, c)}` },
    ...(group ? [] : [
      { id: 'bauart' as TabId, label: 'Bauart', html: genTabHtml(asset) },
      { id: 'ports' as TabId, label: 'Anschlusspunkte', html: portsTabHtml(asset, familyCopyHtml('insert', asset, c), familyCopyHtml('ports', asset, c)) },
      { id: 'regeln' as TabId, label: 'Regeln', html: rulesTabHtml(asset, c) },
      // 0.144 Animation: Bearbeitung des Stamms (Hauptmaschinen)
      ...(showProcessTab(asset) ? [{ id: 'bearbeitung' as TabId, label: 'Bearbeitung', html: processTabHtml(asset) }] : []),
      { id: 'datei' as TabId, label: '3D-Datei', html: modelFileHtml() },
    ]),
    { id: 'ngo', label: 'NGO (nicht grafisch)', html: parts.ngo },
    // 0.439 (Basti 2026-12-09): Code-Regel direkt im Asset anlegen und auf andere übertragen
    ...(group ? [] : [{ id: 'code' as TabId, label: 'Maschinencode', html: '<div class="ap-mc" data-mc-box></div>' }]),
  ];
  let tab: TabId = 'allgemein';
  try { tab = (localStorage.getItem(TAB_KEY) as TabId) || 'allgemein'; } catch { /* egal */ }
  if (!tabs.some((t) => t.id === tab)) tab = 'allgemein';

  main.innerHTML = `
    <form class="asset-page${group ? ' no-view' : ''}" novalidate>
      <header class="ap-head">
        ${ownWindow ? '' : '<a class="btn ghost" href="#/admin?seite=assets" data-close-link>← Assets</a>'}
        <strong class="ap-title" data-title>${esc(kennung(asset))}</strong>
        <span class="badge warn" data-dirty hidden>Nicht gespeichert</span>
        <span class="spacer"></span>
        ${ownWindow ? '' : `<button type="button" class="btn ghost hide-sm" data-new-window title="In eigenem Fenster öffnen (z. B. für den zweiten Bildschirm)">↗ Neues Fenster</button>`}
        <button type="button" class="btn" data-copy title="Kopie anlegen – mit allen Einstellungen, das 3D-Modell lässt sich danach tauschen">⧉ Kopieren</button>
        <button type="button" class="btn danger" data-delete>Löschen</button>
        <button type="button" class="btn" data-close>Schließen</button>
        <button type="submit" class="btn primary-inline" data-save>Speichern</button>
      </header>
      <p class="msg err" role="alert"></p>
      <div class="ap-grid">
        ${group ? '' : `<section class="ap-view">${modelViewerHtml()}</section>`}
        <section class="ap-side">
          <nav class="tabs" role="tablist">
            ${tabs.map((t) => `<button type="button" role="tab" class="tab" data-tab="${t.id}">${esc(t.label)}</button>`).join('')}
          </nav>
          ${tabs.map((t) => `<div class="ap-panel" data-panel="${t.id}">${t.html}</div>`).join('')}
        </section>
      </div>
    </form>`;

  const form = main.querySelector<HTMLFormElement>('form')!;
  const msg = form.querySelector<HTMLElement>('.msg')!;
  const dirtyBadge = form.querySelector<HTMLElement>('[data-dirty]')!;
  const title = form.querySelector<HTMLElement>('[data-title]')!;
  const saveBtn = form.querySelector<HTMLButtonElement>('[data-save]')!;

  // Reiter
  const showTab = (t: TabId) => {
    tab = t;
    try { localStorage.setItem(TAB_KEY, t); } catch { /* egal */ }
    form.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    form.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== t; });
  };
  form.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab as TabId)));
  showTab(tab);

  bindAssetForm(form, form, c, asset, parts);
  const mcBox = form.querySelector<HTMLElement>('[data-mc-box]');
  if (mcBox) renderCodeTab(mcBox, c, { assetId: asset.id }); // eigener Speichern-Knopf (gemeinsame Code-Regeln)
  bindProcess(form);
  // 0.271: Planungs-PDF (wirkt sofort, „Speichern“ übernimmt den aktuellen Stand)
  const pdf = bindPlanPdf(form, asset);
  const photo = bindPhoto(form, asset); // 0.293
  const info = bindInfo(form, asset); // 0.304 Datenblatt + Clip
  const alang = group ? null : bindAssetLang(form, asset, c); // 0.414 Übersetzungen fürs Angebot
  // 0.415: zuletzt gespeicherte deutsche Texte – bei Änderung Übersetzungen mitnehmen
  const goNames = (g: unknown) => ((g as { pa?: { vars?: { name?: string; toggle?: boolean }[] } } | undefined)?.pa?.vars ?? []).map((v) => (v.toggle ? v.name ?? '' : ''));
  let savedTexts = { name: asset.name, description: asset.description, gos: goNames(asset.gen) };
  let ports: ReturnType<typeof bindPorts> | null = null;
  // 0.102: parametrisches Bauteil – 3D und Bezugskasten der Punkte aus dem Generator (Einstellung im Formular)
  const genNow = () => {
    const cfg = group ? null : readGen(form);
    return cfg ? { cfg, values: genValues(cfg), ctx: { wwSeite: asWwSeite(new FormData(form).get('wwSeite')) } } : null;
  };
  let calc: typeof import('@/render3d/ports') | null = null;
  // 0.108: Punkt aus der gedrehten Ansicht zurück in den ungedrehten Bezug der PA
  const unturn = (p: [number, number, number]): [number, number, number] => {
    const g = genNow();
    const d = g ? genDerive(g.cfg, g.values, g.ctx) : null;
    const v = model?.viewer();
    const m = calc && d?.turn && v ? calc.genTurnMatrix(d.turn, v.toAsset()) : null;
    if (!m) return p;
    const e = m.clone().invert().elements;
    const r = (x: number) => Math.round(x * 10) / 10 + 0;
    return [0, 1, 2].map((i) => r(e[i] * p[0] + e[4 + i] * p[1] + e[8 + i] * p[2] + e[12 + i])) as [number, number, number];
  };
  const model = group ? null : attachModelSection(form, asset, {
    generated: async () => {
      const g = genNow();
      if (!g) return null;
      const gens = await import('@/render3d/generators');
      await gens.preloadGenerated(g.cfg);
      return gens.buildGenerated(g.cfg, g.values, g.ctx, { selected: paSelected(form), editor: true });
    },
    // 0.105: Klick auf ein Element der eigenen PA wählt es im Editor
    onPick: (hit, at) => {
      // 0.204: Skizze auf Fläche – getroffene Fläche zuerst melden
      if (at) form.dispatchEvent(new CustomEvent('pa-face', { detail: at }));
      let o: import('three').Object3D | null = hit;
      while (o && !o.userData.paEl) o = o.parent;
      form.dispatchEvent(new CustomEvent('pa-pick', { detail: o?.userData.paEl ?? null }));
    },
    // 0.106: gewähltes Element mit den Pfeilen verschoben
    onGizmo: (delta) => form.dispatchEvent(new CustomEvent('pa-move', { detail: delta })),
    onFit: () => ports?.refresh(),
    // 0.108: bei gedrehter PA zeigt die Ansicht die gedrehten Punkte – gespeichert wird im ungedrehten Bezug
    onAddPort: (p) => { showTab('ports'); ports?.add(unturn(p)); },
    onSetInsert: (p) => { showTab('ports'); ports?.setInsert(unturn(p)); },
    // 0.254 (Basti): Punkt im 3D gezogen (YE, automatische, grüne) – Lage übernehmen
    onPortDrag: (i, to, from) => { showTab('ports'); ports?.move(i, unturn(to), unturn(from)); },
  });
  if (model) {
    ports = bindPorts(form, () => model.viewer(), (hand, auto, insert, insertOffset, portInfo, autoOffsets) => {
      const v = model.viewer();
      if (!calc || !v) return [];
      const g = genNow();
      const d = g ? genDerive(g.cfg, g.values, g.ctx) : null;
      // 0.109: Handpunkte mit Formeln (eigene PA) mit den Standardwerten
      if (g?.cfg.family === PA_FAMILY_ID) hand = paPortDefs(hand, g.cfg.pa, g.values) ?? hand;
      // Generator: Punkte am eigentlichen Förderer (ohne seitlichen Antrieb), Koordinatensysteme aus einem Modell gelten nicht
      return calc.turnPorts(calc.assetPorts({ ...model.latest(), noAutoPorts: !auto, portInfo, ...(d ? { model: undefined } : {}) },
        d ? calc.boxToAsset(d.portBox.min, d.portBox.max, v.toAsset()) : v.assetBox(), d ? null : v.toAsset(), hand, insert ?? null, insertOffset ?? null,
        g?.cfg.family === PA_FAMILY_ID ? calc.pointToAsset([0, 0, 0], v.toAsset()) : null, autoOffsets ?? null),
      calc.genTurnMatrix(d?.turn, v.toAsset()));
    }, c.assets.filter((x) => x.id !== asset.id));
    bindRules(form, c, asset, () => ports?.current() ?? []);
    bindFamilyCopy(form, c, asset);
    bindGen(form, asset, (keepView) => { void model.reshow(keepView); }, () => c.parts);
    bindPriceFormulas(form);
    void import('@/render3d/ports').then((m) => { calc = m; ports?.refresh(); });
  }

  // Ungespeicherte Änderungen
  const updateTitle = () => {
    const d = new FormData(form);
    title.textContent = kennung({
      id: asset.id, kurz: String(d.get('kurz') ?? ''), type: asset.type, name: String(d.get('name') ?? ''),
      wwSeite: asWwSeite(d.get('wwSeite')),
    }) || asset.id;
  };
  let dirty = false;
  const setDirty = (on: boolean) => { dirty = on; dirtyBadge.hidden = !on; };
  form.addEventListener('input', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('.viewer, [data-alang-box], [data-mc-box]') || t.matches('[data-file], [data-keep-step], [data-pdf-file]')) return; // Messen/Hochladen ändern das Formular nicht
    if (['name', 'kurz'].includes(t.getAttribute('name') ?? '')) updateTitle();
    setDirty(true);
  });
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (t.getAttribute('name') === 'wwSeite') updateTitle();
    if (t.closest('.viewer, [data-alang-box], [data-mc-box]') || t.matches('[data-file], [data-keep-step], [data-pdf-file]')) return;
    setDirty(true);
  });
  // „Nullpunkt verschieben“ aus dem Messen ändert die Verschiebungsfelder
  form.addEventListener('origin-changed', () => setDirty(true));

  async function save() {
    if (saveBtn.disabled) return;
    msg.textContent = '';
    saveBtn.disabled = true;
    saveBtn.textContent = 'Speichert …';
    try {
      const data = readAssetForm(c, asset, group, form);
      const base = model?.latest() ?? asset; // enthält ein evtl. hochgeladenes Modell
      const gen = group ? undefined : readGen(form) ?? undefined;
      const process = group ? undefined : readProcess(form, base.process);
      // 0.350: Stammlage-Felder gibt es nicht mehr – alte Werte beim Speichern entfernen
      const logX = undefined;
      const logZ = undefined;
      await saveAsset({ ...base, ...data, gen, process, logX, logZ, planPdf: undefined, planPdfs: pdf.current().length ? pdf.current() : undefined, photo: photo.current(), ...info.current() });
      setDirty(false);
      toast('Gespeichert');
      if (!group) {
        const gos = goNames(gen);
        const moves = [...textMove(savedTexts.name, data.name), ...textMove(savedTexts.description, data.description),
          ...(gos.length === savedTexts.gos.length ? gos.flatMap((g, i) => textMove(savedTexts.gos[i], g)) : [])];
        savedTexts = { name: data.name ?? savedTexts.name, description: data.description ?? savedTexts.description, gos };
        if (moves.length) void moveTranslations(moves).then((n) => { if (n) { resetLangTab(); alang?.reload(); toast('Übersetzungen zum geänderten Text übernommen – bitte prüfen (⚠)'); } }).catch(() => {});
      }
    } catch (e) {
      msg.textContent = errorText(e);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Speichern';
    }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); void save(); });
  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); }
  };
  document.addEventListener('keydown', onKey);
  const onUnload = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onUnload);

  const leave = () => {
    if (dirty && !confirm('Es gibt ungespeicherte Änderungen. Trotzdem schließen?')) return;
    setDirty(false);
    if (ownWindow) window.close();
    else navigate('/admin?seite=assets');
  };
  form.querySelector('[data-close]')!.addEventListener('click', leave);
  form.querySelector('[data-close-link]')?.addEventListener('click', (e) => { e.preventDefault(); leave(); });
  form.querySelector('[data-new-window]')?.addEventListener('click', () => {
    if (dirty && !confirm('Es gibt ungespeicherte Änderungen. Diese gehen hier verloren, wenn du das Asset in einem neuen Fenster öffnest. Fortfahren?')) return;
    setDirty(false);
    openAssetWindow(asset.id);
    navigate('/admin?seite=assets');
  });
  // 0.239 (Basti): Asset kopieren – kopiert den gespeicherten Stand
  form.querySelector('[data-copy]')?.addEventListener('click', () => {
    if (dirty && !confirm('Es gibt ungespeicherte Änderungen. Kopiert wird der zuletzt gespeicherte Stand, die Änderungen hier gehen verloren. Fortfahren?')) return;
    copyAssetDialog({ ...(model?.latest() ?? asset), planPdf: undefined, planPdfs: pdf.current().length ? pdf.current() : undefined, photo: photo.current(), ...info.current() }, () => setDirty(false));
  },
  );
  form.querySelector<HTMLButtonElement>('[data-delete]')!.addEventListener('click', async (e) => {
    if (!confirm(`${kennung(asset)} wirklich löschen?`)) return;
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    msg.textContent = '';
    try {
      await removeAsset({ ...(model?.latest() ?? asset), planPdf: undefined, planPdfs: pdf.current().length ? pdf.current() : undefined, photo: photo.current(), ...info.current() }, parts.usedIn);
      setDirty(false);
      toast('Gelöscht');
      if (ownWindow) window.close(); else navigate('/admin?seite=assets');
    } catch (err) {
      msg.textContent = errorText(err);
      b.disabled = false;
    }
  });

  return () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    model?.dispose();
  };
}

/** Maschinencode (Basti 2026-12-08): welche Code-Vorlage gilt, Beispielcode und längster Code */
function codeBoxHtml(a: Asset, c: Catalog): string {
  const t = templateOfAsset(a.id, c.codeTemplates);
  const src = { types: c.types, ngos: c.ngos, ngoTemplates: c.ngoTemplates };
  const link = 'Reiter „Maschinencode“ (oben)';
  if (!t) {
    return `<fieldset class="ap-code"><legend>Maschinencode</legend>
      <p class="small"><span class="warn-text">Keine Code-Vorlage zugeordnet</span> – der Code ist nur das Kurzzeichen <code>${esc(buildCode(undefined, assetInput(a, src)))}</code>.</p>
      <p class="muted small">Anlegen oder übernehmen: ${link}.</p></fieldset>`;
  }
  const chk = checkTemplate(t, a, src);
  const notes = [chk.missing.length ? `fehlt: ${chk.missing.join(', ')}` : '', chk.noCode.length ? `ohne Kürzel: ${chk.noCode.join(', ')}` : ''].filter(Boolean);
  return `<fieldset class="ap-code"><legend>Maschinencode</legend>
    <p class="small">Code-Vorlage <strong>${esc(t.name)}</strong> · Beispiel (Grundausführung) <code class="ap-code-ex">${esc(buildCode(t, assetInput(a, src)))}</code>
      · längster Code <span class="${chk.maxLen > CODE_MAX ? 'err' : ''}">${chk.maxLen} Zeichen</span></p>
    ${notes.length ? `<p class="small warn-text">${esc(notes.join(' · '))}</p>` : ''}
    <p class="muted small">Ändern: ${link}.</p></fieldset>`;
}
