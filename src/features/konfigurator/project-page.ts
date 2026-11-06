import { routeParam, navigate } from '@/core/router';
import { newId, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { saveProject, watchProject } from '@/data/projects-repo';
import { allowedChoices, defaultNgoValue, findChoice, formatEuro, isGroup, itemPrice, type Asset, type Ngo, type Placement, type Project, type ProjectItem } from '@/domain/catalog';
import { GRID_STEPS, itemLabels, normRot } from '@/domain/placement';
import { esc, onAction, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
import { openNgoPopup } from './ngo-popup';
import { getTemplate, paramValues } from '@/domain/parametric';
import { paramFieldsHtml, readParamFields, showParamRules } from './param-fields';
import type { RingAction, Stage, StageItem } from '@/render3d/stage';

const GRID_KEY = 'konfigurator.raster';

/**
 * Eine Anlage bearbeiten (0.027 „Bühne“):
 * links Katalog, Mitte 3D-Bühne zum Platzieren, rechts Eigenschaften des gewählten Elements und alle Positionen.
 */
export function renderProjectPage(root: HTMLElement): () => void {
  const id = routeParam('id');
  const main = renderLayout(root, { title: 'Anlage', back: true });
  if (!id) { navigate('/konfigurator'); return () => {}; }

  let catalog: Catalog | null = null;
  let project: Project | null = null;
  let query = '';
  let selected: string | null = null;
  let stage: Stage | null = null;
  let grid = 100;
  try { grid = Number(localStorage.getItem(GRID_KEY)) || 100; } catch { /* egal */ }
  if (!GRID_STEPS.includes(grid as never)) grid = 100;

  main.classList.add('full');
  main.innerHTML = `
    <div class="toolbar stage-toolbar">
      <a class="btn ghost" href="#/konfigurator">← Alle Anlagen</a>
      <h1 class="grow" data-name>…</h1>
      <div class="seg" role="group" aria-label="Raster beim Ziehen">
        <span class="seg-label">Raster</span>
        ${GRID_STEPS.map((s) => `<button type="button" class="seg-btn" data-grid="${s}" aria-pressed="${s === grid}">${s.toLocaleString('de-DE')}</button>`).join('')}
        <span class="seg-label">mm</span>
      </div>
      <span class="total-pill">Summe <strong data-sum>–</strong></span>
    </div>
    <div class="stage-layout">
      <section class="card pane">
        <h2>Katalog</h2>
        <input type="search" placeholder="Suchen nach ID oder Name" aria-label="Katalog durchsuchen" data-search />
        <div data-catalog class="pane-scroll"><p class="muted">Wird geladen …</p></div>
      </section>
      <section class="stage-wrap">
        <div class="stage-host" data-stage><span class="muted small">3D-Bühne wird geladen …</span></div>
        <p class="stage-help muted small">Element anklicken und ziehen: bewegt sich entlang der Achse, in die du ziehst. Farbige Pfeile: genau X, Y oder Z.
          Pfeiltasten verschieben um ein Raster (mit Umschalt: Höhe), R dreht, Entf löscht.</p>
      </section>
      <section class="card pane side-pane">
        <div data-props></div>
        <h2>Positionen</h2>
        <div data-items class="pane-scroll"></div>
      </section>
    </div>`;

  const catEl = main.querySelector<HTMLElement>('[data-catalog]')!;
  const itemsEl = main.querySelector<HTMLElement>('[data-items]')!;
  const propsEl = main.querySelector<HTMLElement>('[data-props]')!;
  main.querySelector<HTMLInputElement>('[data-search]')!.addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value.trim().toLowerCase();
    drawCatalog();
  });
  main.querySelectorAll<HTMLButtonElement>('[data-grid]').forEach((b) => b.addEventListener('click', () => {
    grid = Number(b.dataset.grid);
    try { localStorage.setItem(GRID_KEY, String(grid)); } catch { /* egal */ }
    main.querySelectorAll<HTMLButtonElement>('[data-grid]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    stage?.setGrid(grid);
  }));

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
          <span class="grow"><strong class="one-line">${esc(a.name)}</strong><span class="muted small one-line">${esc(a.id)} · ${formatEuro(itemPrice(a, {}, byId, ngos))}</span></span>
          <span class="add-icon" aria-hidden="true">+</span>
        </button>`).join('')}`;
    }).join('');
    catEl.innerHTML = html || `<p class="muted">${catalog.assets.length ? 'Nichts gefunden.' : 'Der Katalog ist noch leer. Assets legst du im Admin-Bereich an.'}</p>`;
  }

  function drawProject() {
    if (!project || !catalog) return;
    const { byId, ngos } = maps();
    const labels = itemLabels(project.items, byId);
    main.querySelector('[data-name]')!.textContent = project.name;
    let sum = 0;
    itemsEl.innerHTML = project.items.map((it) => {
      const a = byId.get(it.assetId);
      if (!a) return `<div class="list-row"><span class="grow err">${esc(it.assetId)} gibt es nicht mehr im Katalog</span>
        <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Entfernen">✕</button></div>`;
      const price = itemPrice(a, it.selections, byId, ngos, it.params);
      sum += price;
      const opts = a.ngoIds.map((nid) => ngos.get(nid)).filter((n): n is Ngo => !!n)
        .map((n) => `${n.name}: ${fmtValue(n, it.selections[n.id] ?? defaultNgoValue(n, a), a)}`).join(' · ');
      const pinfo = a.parametric ? getTemplate(a.parametric.template)?.summary(paramValues(a.parametric, it.params)) ?? '' : '';
      const comps = isGroup(a) ? (a.components ?? []).map((c) => `${c.qty}× ${c.assetId}`).join(', ') : '';
      const info = [comps && `enthält ${comps}`, pinfo, opts].filter(Boolean).join(' · ');
      return `
        <div class="pos-row${it.uid === selected ? ' on' : ''}">
          <button type="button" class="pos-main" data-action="select" data-uid="${esc(it.uid)}">
            <span class="kurz">${esc(labels.get(it.uid))}</span>
            <span class="grow"><strong class="one-line" title="${esc(a.id)}">${esc(a.name)}</strong>
              ${info ? `<span class="pos-info muted small" title="${esc(info)}">${esc(info)}</span>` : ''}</span>
            <strong class="price">${formatEuro(price)}</strong>
          </button>
          <button type="button" class="icon-btn" data-action="remove" data-uid="${esc(it.uid)}" aria-label="Position entfernen">✕</button>
        </div>`;
    }).join('') || '<p class="muted">Noch keine Positionen. Tippe links auf ein Asset, um es hinzuzufügen.</p>';
    main.querySelector('[data-sum]')!.textContent = formatEuro(sum);
    drawProps();
    syncStage();
  }

  /** Eigenschaften des gewählten Elements: Lage, Drehung, Maße (parametrisch), Optionen */
  let propsFor = '';
  let paramsOpen = false;
  function drawProps() {
    const it = project?.items.find((x) => x.uid === selected);
    const { byId, ngos } = maps();
    const a = it && byId.get(it.assetId);
    if (!it || !a || !project) {
      propsFor = '';
      propsEl.innerHTML = '<p class="muted small props-empty">Element in der 3D-Ansicht oder in der Liste anklicken, um Lage und Maße zu ändern.</p>';
      return;
    }
    const label = itemLabels(project.items, byId).get(it.uid) ?? '';
    const p = it.place;
    const key = `${it.uid}|${JSON.stringify(p)}|${JSON.stringify(it.params)}|${JSON.stringify(it.selections)}|${label}|${a.updatedAt}`;
    // Formular nicht neu zeichnen, solange darin getippt wird und sich nichts geändert hat
    if (key === propsFor) return;
    if (propsEl.contains(document.activeElement) && propsFor.startsWith(`${it.uid}|`) && document.activeElement?.matches('input:not([type=checkbox]), select')) {
      propsFor = key;
      return;
    }
    propsFor = key;
    const num = (k: keyof Placement, txt: string) => `<label class="xyz ${k}">${txt}
      <input name="p-${k}" type="number" inputmode="decimal" step="any" value="${p ? Math.round(p[k] * 10) / 10 : ''}" ${p ? '' : 'disabled'} /></label>`;
    const pdef = a.parametric;
    const price = itemPrice(a, it.selections, byId, ngos, it.params);
    propsEl.innerHTML = `
      <form class="props" novalidate>
        <div class="props-head"><span class="kurz big">${esc(label)}</span>
          <span class="grow"><strong>${esc(a.name)}</strong><br /><span class="muted small">${esc(a.id)}</span></span>
          <strong>${formatEuro(price)}</strong></div>
        <fieldset><legend>Lage in mm (Nullpunkt des Elements)</legend>
          <div class="xyz-row">${num('x', 'X')}${num('y', 'Y')}${num('z', 'Z')}</div>
          <label>Drehung um Z
            <select name="p-rot" ${p ? '' : 'disabled'}>${[0, 90, 180, 270].map((r) => `<option value="${r}" ${normRot(p?.rot ?? 0) === r ? 'selected' : ''}>${r}°</option>`).join('')}</select>
          </label>
        </fieldset>
        ${pdef ? `<details class="props-params" ${paramsOpen ? 'open' : ''}><summary>Maße und Ausführung
          <span class="muted small">${esc(getTemplate(pdef.template)?.summary(paramValues(pdef, it.params)) ?? '')}</span></summary>
          ${paramFieldsHtml(pdef, paramValues(pdef, it.params))}</details>` : ''}
        <div class="props-actions">
          ${a.ngoIds.length ? '<button type="button" class="btn" data-action="options">⚙ Optionen</button>' : ''}
          <button type="button" class="btn" data-action="rotate">⟲ 90°</button>
          <button type="button" class="btn" data-action="duplicate">⧉ Duplizieren</button>
          <button type="button" class="btn danger" data-action="delete">Löschen</button>
        </div>
      </form>`;
    const form = propsEl.querySelector<HTMLFormElement>('form')!;
    form.querySelector('details')?.addEventListener('toggle', (e) => { paramsOpen = (e.target as HTMLDetailsElement).open; });
    if (pdef) showParamRules(form, pdef, readParamFields(form, pdef));
    const commitPlace = () => {
      const cur = project?.items.find((x) => x.uid === it.uid);
      if (!cur?.place) return;
      const val = (k: string, old: number) => {
        const n = Number(String((form.elements.namedItem(k) as HTMLInputElement).value).replace(',', '.'));
        return Number.isFinite(n) ? n : old;
      };
      const place: Placement = {
        x: val('p-x', cur.place.x), y: val('p-y', cur.place.y), z: val('p-z', cur.place.z),
        rot: normRot(Number((form.elements.namedItem('p-rot') as HTMLSelectElement).value)),
      };
      updateItem(it.uid, { place });
    };
    let timer = 0;
    const commitParams = () => {
      if (!pdef) return;
      const params = readParamFields(form, pdef);
      if (showParamRules(form, pdef, params)) return; // Fehler laut Regel: nicht übernehmen
      clearTimeout(timer);
      timer = window.setTimeout(() => updateItem(it.uid, { params }), 250);
    };
    form.addEventListener('change', (e) => {
      const n = (e.target as HTMLElement).getAttribute('name') ?? '';
      if (n.startsWith('p-')) commitPlace(); else commitParams();
    });
    form.addEventListener('input', (e) => {
      const n = (e.target as HTMLElement).getAttribute('name') ?? '';
      if (n.startsWith('pv-') && pdef) showParamRules(form, pdef, readParamFields(form, pdef));
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); commitPlace(); });
    form.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur(); } });
  }

  // ---------- 3D-Bühne ----------
  function syncStage() {
    if (!stage || !project || !catalog) return;
    const { byId } = maps();
    const labels = itemLabels(project.items, byId);
    const items: StageItem[] = [];
    for (const it of project.items) {
      const a = byId.get(it.assetId);
      if (!a) continue;
      items.push({
        uid: it.uid,
        label: labels.get(it.uid) ?? '',
        key: `${a.id}|${a.updatedAt}|${a.parametric ? JSON.stringify(paramValues(a.parametric, it.params)) : ''}`,
        place: it.place,
        build: async () => (await import('@/render3d/asset-object')).buildAssetObject(a, it.params),
      });
    }
    stage.sync(items);
  }

  function select(uid: string | null) {
    if (selected === uid) return;
    selected = uid;
    stage?.select(uid);
    drawProject();
  }

  const stageHost = main.querySelector<HTMLElement>('[data-stage]')!;
  let disposed = false;
  void import('@/render3d/stage').then(({ createStage }) => {
    if (disposed) return;
    stageHost.innerHTML = '';
    stage = createStage(stageHost, {
      onSelect: (uid) => { selected = uid; drawProject(); },
      onMove: (uid, place) => updateItem(uid, { place }),
      onAutoPlace: (uid, place) => updateItem(uid, { place }, true),
      onAction: (uid, action) => ringAction(uid, action),
    });
    stage.setGrid(grid);
    if (selected) stage.select(selected);
    syncStage();
  });

  // ---------- Ändern und Speichern ----------
  let saveTimer = 0;
  let pending: Project | null = null;
  const persist = (p: Project, quiet = false) => {
    project = p;
    drawProject();
    pending = p;
    // Mehrere Änderungen kurz hintereinander (z. B. automatisches Setzen) zusammen speichern
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      const q = pending;
      pending = null;
      if (!q) return;
      try { await saveProject(q); } catch (e) { if (!quiet) toast(`Speichern fehlgeschlagen: ${(e as Error).message}`, 'err'); }
    }, quiet ? 400 : 60);
  };
  function updateItem(uid: string, patch: Partial<ProjectItem>, quiet = false) {
    if (!project) return;
    persist({ ...project, items: project.items.map((x) => (x.uid === uid ? { ...x, ...patch } : x)) }, quiet);
  }

  function ringAction(uid: string, action: RingAction) {
    if (!project) return;
    const it = project.items.find((x) => x.uid === uid);
    if (!it) return;
    if (action === 'rotate') {
      if (it.place) updateItem(uid, { place: { ...it.place, rot: normRot(it.place.rot + 90) } });
    } else if (action === 'duplicate') {
      const copy: ProjectItem = { ...structuredClone(it), uid: newId('pos'), place: undefined };
      const i = project.items.indexOf(it);
      selected = copy.uid;
      persist({ ...project, items: [...project.items.slice(0, i + 1), copy, ...project.items.slice(i + 1)] });
      stage?.select(copy.uid);
    } else if (action === 'delete') {
      if (selected === uid) selected = null;
      persist({ ...project, items: project.items.filter((x) => x.uid !== uid) });
    } else if (action === 'options') openOptions(uid);
  }

  onAction(main, {
    add: (el) => {
      if (!project) return;
      const asset = maps().byId.get(el.dataset.id!);
      if (!asset) return;
      const item: ProjectItem = { uid: newId('pos'), assetId: asset.id, selections: {} };
      selected = item.uid;
      persist({ ...project, items: [...project.items, item] });
      stage?.select(item.uid);
      toast(`${asset.id} hinzugefügt`);
    },
    remove: (el) => ringAction(el.dataset.uid!, 'delete'),
    select: (el) => select(el.dataset.uid!),
    options: () => selected && openOptions(selected),
    rotate: () => selected && ringAction(selected, 'rotate'),
    duplicate: () => selected && ringAction(selected, 'duplicate'),
    delete: () => selected && ringAction(selected, 'delete'),
  });

  function openOptions(uid: string) {
    if (!project) return;
    const it = project.items.find((x) => x.uid === uid);
    const { byId, ngos } = maps();
    const asset: Asset | undefined = it && byId.get(it.assetId);
    if (!it || !asset) return;
    openNgoPopup({
      asset, selections: it.selections, params: it.params, byId, ngos,
      onSave: async (selections, params) => updateItem(uid, { selections, ...(params ? { params } : {}) }),
    });
  }

  const stopCatalog = watchCatalog((c) => { catalog = c; drawCatalog(); drawProject(); });
  const stopProject = watchProject(id, (p) => {
    if (!p) { main.querySelector('[data-name]')!.textContent = 'Anlage nicht gefunden'; return; }
    if (pending) return; // eigene Änderung ist noch nicht gespeichert
    project = p;
    if (selected && !p.items.some((x) => x.uid === selected)) selected = null;
    drawProject();
  });
  return () => {
    disposed = true;
    if (pending) void saveProject(pending);
    clearTimeout(saveTimer);
    stopCatalog(); stopProject();
    stage?.dispose();
  };
}

function fmtValue(n: Ngo, v: unknown, a: Asset): string {
  if (n.kind === 'bool') return v ? 'ja' : 'nein';
  if (n.kind === 'number') return `${v}${n.unit ? ` ${n.unit}` : ''}`;
  const allowed = allowedChoices(n, a);
  const c = findChoice(n, v);
  return (c && allowed.includes(c) ? c : allowed[0])?.label ?? '';
}
