import { errorText } from '@/core/errors';
import { authErrorText, isAdmin, loginAdmin } from '@/data/auth';
import { migrateNgosOnce, migrateTypeTemplatesOnce, seedDefaultsIfEmpty, seedLineFieldsOnce, watchCatalog, type Catalog } from '@/data/catalog-repo';
import { esc, toast } from '@/ui/dom';
import { renderLayout } from '@/ui/layout';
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
import { renderOfferLayoutTab, stopOfferLayoutTab } from './offer-layout-tab';

type TabId = 'assets' | 'typeGaps' | 'groups' | 'parts' | 'symbols' | 'ngo' | 'fields' | 'lineFields' | 'categories' | 'colors' | 'offerLayout';
const TABS: { id: TabId; label: string }[] = [
  { id: 'assets', label: 'Assets' },
  { id: 'typeGaps', label: 'Regeln: Typ-Abstände' },
  { id: 'groups', label: 'Maschinengruppen' },
  { id: 'parts', label: 'Bausteine' },
  { id: 'symbols', label: 'Zeichnungssymbole' },
  { id: 'ngo', label: 'NGO-Vorlagen' },
  { id: 'fields', label: 'Infofelder' },
  { id: 'lineFields', label: 'Verkaufs-Infos (Layout)' },
  { id: 'offerLayout', label: 'Angebots-Layout' },
  { id: 'categories', label: 'Kategorien & Maschinenarten' },
  { id: 'colors', label: 'Farben' },
];
const TAB_KEY = 'konfigurator.adminTab';

/** Admin-Bereich: erst Admin-Passwort, dann Katalogpflege. */
export function renderAdminPage(root: HTMLElement): void | (() => void) {
  const main = renderLayout(root, { title: 'Admin', back: true });
  if (!isAdmin()) return renderAdminLogin(main);
  // 0.198 (Basti): Katalog nutzt 80 % der Seitenbreite
  main.classList.add('admin-wide');

  let tab: TabId = 'assets';
  try { tab = (localStorage.getItem(TAB_KEY) as TabId) || 'assets'; } catch { /* egal */ }
  if (!TABS.some((t) => t.id === tab)) tab = 'assets';
  let catalog: Catalog | null = null;
  let migrating = false;

  main.innerHTML = `
    <h1>Katalog</h1>
    <nav class="tabs" role="tablist">
      ${TABS.map((t) => `<button type="button" role="tab" class="tab" data-tab="${t.id}">${esc(t.label)}</button>`).join('')}
    </nav>
    <section class="tab-panel"><p class="muted">Katalog wird geladen …</p></section>`;
  const panel = main.querySelector<HTMLElement>('.tab-panel')!;

  const draw = () => {
    main.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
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
    if (tab === 'colors') renderColorsTab(host); // 0.335 Standardfarben mit Namen
    else stopColorsTab();
    if (tab === 'offerLayout') renderOfferLayoutTab(host, c); // 0.404 Angebots-Layout-Designer
    else stopOfferLayoutTab();
  };
  main.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      tab = b.dataset.tab as TabId;
      try { localStorage.setItem(TAB_KEY, tab); } catch { /* egal */ }
      draw();
    }),
  );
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
