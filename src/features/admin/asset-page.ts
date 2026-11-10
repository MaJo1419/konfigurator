import { isAdmin } from '@/data/auth';
import { saveAsset, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { navigate, routeParam } from '@/core/router';
import { asWwSeite, isGroup, kennung, type Asset } from '@/domain/catalog';
import { esc, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { renderAdminLogin } from './admin-page';
import { assetFormParts, bindAssetForm, openAssetWindow, readAssetForm, removeAsset } from './assets-tab';
import { bindPorts, portsTabHtml } from './ports-section';
import { bindRules, rulesTabHtml } from './rules-section';
import { bindFamilyCopy, familyCopyHtml } from './family-copy';
import { attachModelSection, modelFileHtml, modelViewerHtml, originFieldsetHtml } from './model-section';

type TabId = 'allgemein' | 'masse' | 'ports' | 'regeln' | 'datei' | 'ngo';
const TAB_KEY = 'konfigurator.assetTab';

/**
 * Eigene Seite für ein Asset: links groß die 3D-Ansicht, rechts Reiter.
 * Lässt sich auch in einem eigenen Browserfenster öffnen (…&fenster=1), z. B. auf dem zweiten Bildschirm.
 */
export function renderAssetPage(root: HTMLElement): void | (() => void) {
  const main = renderLayout(root, { title: 'Admin', back: true });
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
      if (!a) { main.innerHTML = `<p class="err">Asset „${esc(id)}“ nicht gefunden.</p><p><a class="btn" href="#/admin">Zur Asset-Liste</a></p>`; return; }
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
    { id: 'allgemein', label: 'Allgemein', html: `${parts.ident}${parts.general}${parts.comps}${parts.infos}${parts.used}` },
    { id: 'masse', label: group ? 'Maße' : 'Maße & Nullpunkt', html: `${parts.dims}${group ? '' : originFieldsetHtml(asset) + familyCopyHtml('origin', asset, c)}` },
    ...(group ? [] : [
      { id: 'ports' as TabId, label: 'Anschlusspunkte', html: portsTabHtml(asset, familyCopyHtml('insert', asset, c)) },
      { id: 'regeln' as TabId, label: 'Regeln', html: rulesTabHtml(asset, c) },
      { id: 'datei' as TabId, label: '3D-Datei', html: modelFileHtml() },
    ]),
    { id: 'ngo', label: 'Optionen (NGO)', html: parts.ngo },
  ];
  let tab: TabId = 'allgemein';
  try { tab = (localStorage.getItem(TAB_KEY) as TabId) || 'allgemein'; } catch { /* egal */ }
  if (!tabs.some((t) => t.id === tab)) tab = 'allgemein';

  main.innerHTML = `
    <form class="asset-page${group ? ' no-view' : ''}" novalidate>
      <header class="ap-head">
        ${ownWindow ? '' : '<a class="btn ghost" href="#/admin" data-close-link>← Assets</a>'}
        <strong class="ap-title" data-title>${esc(kennung(asset))}</strong>
        <span class="badge warn" data-dirty hidden>Nicht gespeichert</span>
        <span class="spacer"></span>
        ${ownWindow ? '' : `<button type="button" class="btn ghost hide-sm" data-new-window title="In eigenem Fenster öffnen (z. B. für den zweiten Bildschirm)">↗ Neues Fenster</button>`}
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
  let ports: ReturnType<typeof bindPorts> | null = null;
  const model = group ? null : attachModelSection(form, asset, {
    onFit: () => ports?.refresh(),
    onAddPort: (p) => { showTab('ports'); ports?.add(p); },
    onSetInsert: (p) => { showTab('ports'); ports?.setInsert(p); },
  });
  if (model) {
    let calc: typeof import('@/render3d/ports') | null = null;
    ports = bindPorts(form, () => model.viewer(), (hand, auto, insert, insertOffset, portInfo) => {
      const v = model.viewer();
      if (!calc || !v) return [];
      return calc.assetPorts({ ...model.latest(), noAutoPorts: !auto, portInfo }, v.assetBox(), v.toAsset(), hand, insert ?? null, insertOffset ?? null);
    }, c.assets.filter((x) => x.id !== asset.id));
    bindRules(form, c, asset, () => ports?.current() ?? []);
    bindFamilyCopy(form, c, asset);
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
    if (t.closest('.viewer') || t.matches('[data-file], [data-keep-step]')) return; // Messen/Hochladen ändern das Formular nicht
    if (['name', 'kurz'].includes(t.getAttribute('name') ?? '')) updateTitle();
    setDirty(true);
  });
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLElement;
    if (t.getAttribute('name') === 'wwSeite') updateTitle();
    if (t.closest('.viewer') || t.matches('[data-file], [data-keep-step]')) return;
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
      await saveAsset({ ...base, ...data });
      setDirty(false);
      toast('Gespeichert');
    } catch (e) {
      msg.textContent = e instanceof Error ? e.message : String(e);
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
    else navigate('/admin');
  };
  form.querySelector('[data-close]')!.addEventListener('click', leave);
  form.querySelector('[data-close-link]')?.addEventListener('click', (e) => { e.preventDefault(); leave(); });
  form.querySelector('[data-new-window]')?.addEventListener('click', () => {
    if (dirty && !confirm('Es gibt ungespeicherte Änderungen. Diese gehen hier verloren, wenn du das Asset in einem neuen Fenster öffnest. Fortfahren?')) return;
    setDirty(false);
    openAssetWindow(asset.id);
    navigate('/admin');
  });
  form.querySelector<HTMLButtonElement>('[data-delete]')!.addEventListener('click', async (e) => {
    if (!confirm(`${kennung(asset)} wirklich löschen?`)) return;
    const b = e.currentTarget as HTMLButtonElement;
    b.disabled = true;
    msg.textContent = '';
    try {
      await removeAsset(model?.latest() ?? asset, parts.usedIn);
      setDirty(false);
      toast('Gelöscht');
      if (ownWindow) window.close(); else navigate('/admin');
    } catch (err) {
      msg.textContent = err instanceof Error ? err.message : String(err);
      b.disabled = false;
    }
  });

  return () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('beforeunload', onUnload);
    model?.dispose();
  };
}
