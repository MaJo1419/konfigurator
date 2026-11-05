import { routeParam, navigate } from '@/core/router';
import { newId, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { saveProject, watchProject } from '@/data/projects-repo';
import { allowedChoices, defaultNgoValue, findChoice, formatEuro, isGroup, itemPrice, type Asset, type Ngo, type Project } from '@/domain/catalog';
import { esc, onAction, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { openNgoPopup } from './ngo-popup';
import { getTemplate, paramValues } from '@/domain/parametric';

/** Eine Anlage bearbeiten: Assets aus dem Katalog hinzufügen, Optionen wählen, Preis sehen. */
export function renderProjectPage(root: HTMLElement): () => void {
  const id = routeParam('id');
  const main = renderLayout(root, { title: 'Anlage', back: true });
  if (!id) { navigate('/konfigurator'); return () => {}; }

  let catalog: Catalog | null = null;
  let project: Project | null = null;
  let query = '';

  main.classList.add('wide');
  main.innerHTML = `
    <div class="toolbar">
      <a class="btn ghost" href="#/konfigurator">← Alle Anlagen</a>
      <h1 class="grow" data-name>…</h1>
      <span class="total-pill">Summe <strong data-sum>–</strong></span>
    </div>
    <div class="editor">
      <section class="card pane">
        <h2>Katalog</h2>
        <input type="search" placeholder="Suchen nach ID oder Name" aria-label="Katalog durchsuchen" data-search />
        <div data-catalog class="pane-scroll"><p class="muted">Wird geladen …</p></div>
      </section>
      <section class="card pane">
        <h2>Positionen</h2>
        <div data-items class="pane-scroll"></div>
      </section>
    </div>`;

  const catEl = main.querySelector<HTMLElement>('[data-catalog]')!;
  const itemsEl = main.querySelector<HTMLElement>('[data-items]')!;
  main.querySelector<HTMLInputElement>('[data-search]')!.addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value.trim().toLowerCase();
    drawCatalog();
  });

  const maps = () => ({
    byId: new Map((catalog?.assets ?? []).map((a) => [a.id, a])),
    ngos: new Map((catalog?.ngos ?? []).map((n) => [n.id, n] as [string, Ngo])),
  });

  function drawCatalog() {
    if (!catalog) return;
    const { byId, ngos } = maps();
    const html = catalog.categories.map((cat) => {
      const assets = catalog!.assets.filter((a) => a.category === cat.code
        && (!query || a.id.toLowerCase().includes(query) || a.name.toLowerCase().includes(query)));
      if (!assets.length) return '';
      return `<h3 class="cat-head">${esc(cat.name)}</h3>${assets.map((a) => `
        <button type="button" class="list-row" data-action="add" data-id="${esc(a.id)}" aria-label="${esc(a.name)} hinzufügen">
          <span class="code">${esc(a.id)}</span>
          <span class="grow">${esc(a.name)}<br /><span class="muted small">${formatEuro(itemPrice(a, {}, byId, ngos))}</span></span>
          <span class="add-icon" aria-hidden="true">+</span>
        </button>`).join('')}`;
    }).join('');
    catEl.innerHTML = html || `<p class="muted">${catalog.assets.length ? 'Nichts gefunden.' : 'Der Katalog ist noch leer. Assets legst du im Admin-Bereich an.'}</p>`;
  }

  function drawProject() {
    if (!project || !catalog) return;
    const { byId, ngos } = maps();
    main.querySelector('[data-name]')!.textContent = project.name;
    let sum = 0;
    itemsEl.innerHTML = project.items.map((it, i) => {
      const a = byId.get(it.assetId);
      if (!a) return `<div class="list-row"><span class="grow err">${esc(it.assetId)} gibt es nicht mehr im Katalog</span>
        <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Entfernen">✕</button></div>`;
      const price = itemPrice(a, it.selections, byId, ngos, it.params);
      const pinfo = a.parametric ? getTemplate(a.parametric.template)?.summary(paramValues(a.parametric, it.params)) ?? '' : '';
      sum += price;
      const opts = a.ngoIds.map((nid) => ngos.get(nid)).filter((n): n is Ngo => !!n)
        .map((n) => `${n.name}: ${fmtValue(n, it.selections[n.id] ?? defaultNgoValue(n, a), a)}`).join(' · ');
      const comps = isGroup(a) ? (a.components ?? []).map((c) => `${c.qty}× ${c.assetId}`).join(', ') : '';
      return `
        <div class="list-row item">
          <span class="pos">${i + 1}</span>
          <button type="button" class="grow linklike" data-action="options" data-uid="${esc(it.uid)}">
            <span class="code">${esc(a.id)}</span> <strong>${esc(a.name)}</strong><br />
            ${comps ? `<span class="muted small">enthält ${esc(comps)}</span><br />` : ''}
            ${pinfo ? `<span class="muted small">${esc(pinfo)}</span><br />` : ''}
            <span class="muted small">${opts ? esc(opts) : a.ngoIds.length || pinfo ? '' : 'keine Optionen'}</span>
            ${a.parametric ? '<span class="small accent-text">Maße und Optionen ›</span>' : a.ngoIds.length ? '<span class="small accent-text">Optionen wählen ›</span>' : a.model || a.dims ? '<span class="small accent-text">3D-Ansicht ›</span>' : ''}
          </button>
          <strong class="price">${formatEuro(price)}</strong>
          <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Position entfernen">✕</button>
        </div>`;
    }).join('') || '<p class="muted">Noch keine Positionen. Tippe links auf ein Asset, um es hinzuzufügen.</p>';
    main.querySelector('[data-sum]')!.textContent = formatEuro(sum);
  }

  const persist = async (p: Project) => {
    project = p;
    drawProject();
    try { await saveProject(p); } catch (e) { toast(`Speichern fehlgeschlagen: ${(e as Error).message}`, 'err'); }
  };

  onAction(main, {
    add: (el) => {
      if (!project) return;
      const asset = maps().byId.get(el.dataset.id!);
      if (!asset) return;
      const item = { uid: newId('pos'), assetId: asset.id, selections: {} };
      void persist({ ...project, items: [...project.items, item] });
      toast(`${asset.id} hinzugefügt`);
      if (asset.ngoIds.length || asset.parametric) openOptions(item.uid);
    },
    remove: (el) => {
      if (!project) return;
      void persist({ ...project, items: project.items.filter((x) => x.uid !== el.dataset.uid) });
    },
    options: (el) => openOptions(el.dataset.uid!),
  });

  function openOptions(uid: string) {
    if (!project) return;
    const it = project.items.find((x) => x.uid === uid);
    const { byId, ngos } = maps();
    const asset: Asset | undefined = it && byId.get(it.assetId);
    if (!it || !asset) return;
    openNgoPopup({
      asset, selections: it.selections, params: it.params, byId, ngos,
      onSave: async (selections, params) => {
        if (!project) return;
        await persist({ ...project, items: project.items.map((x) => (x.uid === uid ? { ...x, selections, ...(params ? { params } : {}) } : x)) });
      },
    });
  }

  const stopCatalog = watchCatalog((c) => { catalog = c; drawCatalog(); drawProject(); });
  const stopProject = watchProject(id, (p) => {
    if (!p) { main.querySelector('[data-name]')!.textContent = 'Anlage nicht gefunden'; return; }
    project = p;
    drawProject();
  });
  return () => { stopCatalog(); stopProject(); };
}

function fmtValue(n: Ngo, v: unknown, a: Asset): string {
  if (n.kind === 'bool') return v ? 'ja' : 'nein';
  if (n.kind === 'number') return `${v}${n.unit ? ` ${n.unit}` : ''}`;
  const allowed = allowedChoices(n, a);
  const c = findChoice(n, v);
  return (c && allowed.includes(c) ? c : allowed[0])?.label ?? '';
}
