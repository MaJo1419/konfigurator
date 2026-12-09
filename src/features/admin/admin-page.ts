import { errorText } from '@/core/errors';
import { authErrorText, isAdmin, loginAdmin } from '@/data/auth';
import { migrateNgosOnce, migrateTypeTemplatesOnce, seedDefaultsIfEmpty, seedLineFieldsOnce, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { esc, toast } from '@/ui/dom';
import { renderLayout, type Crumb } from '@/ui/layout';
import { routeParam } from '@/core/router';
import { ADMIN_AREAS, ADMIN_PAGES, areaOfPage, type AdminPageId } from './admin-sections';
import { renderAssetsTab } from './assets-tab';
import { renderMachineGroupsTab } from './machine-groups-tab';
import { closeSheetFilter } from '@/ui/sheet-filter';
import { renderCategoriesTab } from './categories-tab';
import { renderFieldsTab } from './fields-tab';
import { renderLineFieldsTab } from './line-fields-tab';
import { renderNgoTab } from './ngo-tab';
import { renderPartsTab } from './parts-tab';
import { renderDrawSymbolsTab } from './draw-symbols-tab';
import { renderColorsTab, stopColorsTab } from './colors-tab';
import { renderTypeGapsTab } from './type-gaps-tab';
import { renderCodeTab } from './code-tab';
import { renderOfferLayoutTab, stopOfferLayoutTab } from './offer-layout-tab';
import { renderOfferCalcTab } from './offer-calc-tab';

/** 0.413: Admin in Bereiche und Seiten gegliedert (Kacheln) – siehe admin-sections.ts */
const ADMIN_CRUMB: Crumb = { label: 'Admin', href: '#/admin' };

function tileHtml(href: string, tone: string, icon: string, label: string, text: string, extra = ''): string {
  return `<a class="tile" data-tone="${tone}" href="${href}"${extra}>
      <span class="tile-icon" aria-hidden="true">${icon}</span>
      <strong>${esc(label)}</strong>
      <span class="muted">${esc(text)}</span>
    </a>`;
}

/** Admin-Bereich: erst Admin-Passwort, dann Startkacheln → Bereich → Seite. */
export function renderAdminPage(root: HTMLElement): void | (() => void) {
  const pageId = routeParam('seite') as AdminPageId | null;
  const page = ADMIN_PAGES.find((p) => p.id === pageId);
  const area = page ? areaOfPage(page.id) : ADMIN_AREAS.find((x) => x.id === routeParam('bereich'));

  if (!page) {
    // Kachel-Übersichten: Admin (zwei Bereiche) oder ein Bereich (gegliederte Seiten)
    const main = renderLayout(root, area
      ? { back: '#/admin', crumbs: [{ label: 'Start', href: '#/' }, ADMIN_CRUMB, { label: area.label }] }
      : { back: '#/', crumbs: [{ label: 'Start', href: '#/' }, { label: 'Admin' }] });
    if (!isAdmin()) return renderAdminLogin(main);
    main.classList.add('admin-home');
    main.innerHTML = area
      ? `<h1>${esc(area.label)}</h1><p class="muted lead">${esc(area.text)}</p>
        ${area.groups.map((g) => `
          <section class="tile-group">
            <h2>${esc(g.label)}</h2>
            <div class="tiles small">${g.pages.map((p) => tileHtml(`#/admin?seite=${p.id}`, p.tone, p.icon, p.label, p.text, ` data-tab="${p.id}"`)).join('')}</div>
          </section>`).join('')}`
      : `<h1>Admin</h1><p class="muted lead">Was möchtest du pflegen?</p>
        <div class="tiles big">${ADMIN_AREAS.map((x) => tileHtml(`#/admin?bereich=${x.id}`, x.tone, x.icon, x.label, x.text, ` data-area="${x.id}"`)
          .replace('</a>', `<span class="tile-list">${x.groups.flatMap((g) => g.pages).map((p) => esc(p.label)).join(' · ')}</span></a>`)).join('')}</div>`;
    return;
  }

  const tab: AdminPageId = page.id;
  const main = renderLayout(root, {
    back: `#/admin?bereich=${area!.id}`,
    crumbs: [{ label: 'Start', href: '#/' }, ADMIN_CRUMB, { label: area!.label, href: `#/admin?bereich=${area!.id}` }, { label: page.label }],
  });
  if (!isAdmin()) return renderAdminLogin(main);
  // 0.198 (Basti): Katalog nutzt 80 % der Seitenbreite
  main.classList.add('admin-wide');
  let catalog: Catalog | null = null;
  let migrating = false;

  // 0.413: oben die Nachbarseiten des Bereichs als Reiter – schnell wechseln ohne zurück zu den Kacheln
  const siblings = area!.groups.flatMap((g) => g.pages);
  main.innerHTML = `
    <h1>${esc(page.label)}</h1>
    <nav class="tabs" role="tablist" aria-label="${esc(area!.label)}">
      ${siblings.map((t) => `<a role="tab" class="tab" data-tab="${t.id}" href="#/admin?seite=${t.id}" aria-selected="${t.id === tab}">${esc(t.label)}</a>`).join('')}
    </nav>
    <section class="tab-panel"><p class="muted">Katalog wird geladen …</p></section>`;
  const panel = main.querySelector<HTMLElement>('.tab-panel')!;

  const draw = () => {
    if (!catalog) return;
    const c = catalog;
    // Jedes Neuzeichnen bekommt ein frisches Element, damit sich Klick-Handler nicht stapeln.
    closeSheetFilter();
    const host = document.createElement('div');
    panel.replaceChildren(host);
    if (tab === 'assets') renderAssetsTab(host, c, false);
    if (tab === 'typeGaps') renderTypeGapsTab(host, c); // 0.392 Typ-Abstände (Vorne → YE)
    if (tab === 'groups') renderMachineGroupsTab(host, c); // 0.251: neue Maschinengruppen (3D)
    if (tab === 'parts') renderPartsTab(host, c);
    if (tab === 'symbols') renderDrawSymbolsTab(host, c); // 0.265 Symbol-Bibliothek der Zeichnung
    if (tab === 'ngo') renderNgoTab(host, c);
    if (tab === 'fields') renderFieldsTab(host, c);
    if (tab === 'lineFields') renderLineFieldsTab(host, c);
    if (tab === 'categories') renderCategoriesTab(host, c);
    if (tab === 'codes') renderCodeTab(host, c); // Maschinencode-Vorlagen (Basti 2026-12-08)
    if (tab === 'colors') renderColorsTab(host); // 0.335 Standardfarben mit Namen
    else stopColorsTab();
    if (tab === 'offerCalc') renderOfferCalcTab(host); // 0.431 Montage, Elektrik & Fracht
    if (tab === 'offerLayout') renderOfferLayoutTab(host, c); // 0.404 Angebots-Layout-Designer
    else stopOfferLayoutTab();
  };
  draw();

  void seedDefaultsIfEmpty().catch(() => { /* Fehler zeigt watchCatalog */ });
  void seedLineFieldsOnce().catch(() => { /* egal, dann beim nächsten Mal */ });
  const stop = watchCatalog(
    (c) => {
      catalog = c;
      // 0.087: einmalig NGO von der globalen Liste auf Vorlagen je Maschinenart umstellen
      if (!migrating) {
        migrating = true;
        // 0.090: danach die Vorlagen je Maschinenart in Vorlagen mit eigenem Namen umwandeln (nächster Katalogstand)
        void migrateNgosOnce(c).then(async (done) => {
          if (done) return; // Erst-Umstellung lief gerade; die zweite Stufe beim nächsten Öffnen
          if (await migrateTypeTemplatesOnce(c)) toast('NGO-Vorlagen haben jetzt eigene Namen (z. B. VZO)');
        })
          .catch((e) => toast(`NGO-Umstellung fehlgeschlagen: ${errorText(e)}`, 'err'));
      }
      draw();
    },
    (e) => { panel.innerHTML = `<p class="err">Katalog konnte nicht geladen werden: ${esc(e.message)}</p>`; },
  );
  return () => { closeSheetFilter(); stopColorsTab(); stopOfferLayoutTab(); stop(); };
}

export function renderAdminLogin(main: HTMLElement): void {
  main.innerHTML = `
    <form class="card login-card" novalidate>
      <h1>Admin-Bereich</h1>
      <p class="muted">Bitte Admin-Passwort eingeben.</p>
      <label>Admin-Passwort
        <input name="password" type="password" autocomplete="current-password" required autofocus />
      </label>
      <p class="msg" role="alert"></p>
      <button type="submit" class="primary">Weiter</button>
    </form>`;
  const form = main.querySelector('form')!;
  const input = form.elements.namedItem('password') as HTMLInputElement;
  const msg = main.querySelector<HTMLParagraphElement>('.msg')!;
  const submit = main.querySelector<HTMLButtonElement>('button[type=submit]')!;

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!input.value) { msg.textContent = 'Bitte Passwort eingeben.'; msg.className = 'msg err'; return; }
    submit.disabled = true;
    submit.textContent = 'Prüfe …';
    try {
      await loginAdmin(input.value);
      // Die Anmeldung wechselt auf das Admin-Konto, main.ts rendert die Seite neu.
    } catch (e) {
      msg.textContent = authErrorText(e);
      msg.className = 'msg err';
      input.select();
      submit.disabled = false;
      submit.textContent = 'Weiter';
    }
  });
}
