/**
 * 0.413 (Basti): Admin aufgeräumt – zwei Bereiche (Assets, Einstellungen),
 * darin die Seiten als Kacheln, schön gegliedert. Hier steht nur die Gliederung;
 * welche Seite was zeichnet, regelt admin-page.ts.
 */
export type AdminPageId = 'assets' | 'typeGaps' | 'groups' | 'parts' | 'symbols' | 'ngo' | 'fields' | 'lineFields' | 'categories' | 'colors' | 'offerLayout' | 'offerCalc' | 'codes' | 'backup';
export type AdminAreaId = 'katalog' | 'einstellungen';

export interface AdminPage { id: AdminPageId; label: string; text: string; tone: string; icon: string }
export interface AdminGroup { label: string; pages: AdminPage[] }
export interface AdminArea { id: AdminAreaId; label: string; text: string; tone: string; icon: string; groups: AdminGroup[] }

const ic = (inner: string) =>
  `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

const I = {
  machine: ic('<rect x="2" y="13" width="6" height="7"/><rect x="9" y="8" width="7" height="12"/><rect x="17" y="15" width="5" height="5"/>'),
  table: ic('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M3 14h18M9 4v16"/>'),
  group: ic('<rect x="2" y="9" width="8" height="8" rx="1"/><rect x="14" y="9" width="8" height="8" rx="1"/><path d="M10 13h4"/><path d="M4 5h16" opacity=".55"/>'),
  part: ic('<path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z"/><path d="M4 6.5l8 4.5 8-4.5M12 11v9"/>'),
  option: ic('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M7 9l1.5 1.5L11 8M7 15l1.5 1.5L11 14M14 9h4M14 15h4"/>'),
  field: ic('<path d="M4 7h16M4 12h10M4 17h7"/><path d="M17 15v6M14 18h6"/>'),
  tag: ic('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.4"/>'),
  gap: ic('<rect x="2" y="8" width="6" height="8"/><rect x="16" y="8" width="6" height="8"/><path d="M9 12h6M9 10v4M15 10v4"/>'),
  sales: ic('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'),
  offer: ic('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 16h6M9 10h3"/>'),
  symbol: ic('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M13 14h8M13 14v6"/><circle cx="8" cy="10" r="2.5"/>'),
  colors: ic('<circle cx="12" cy="12" r="9"/><circle cx="8" cy="9.5" r="1.3"/><circle cx="12" cy="7.5" r="1.3"/><circle cx="16" cy="9.5" r="1.3"/><path d="M12 21a3 3 0 0 1 0-6h2"/>'),
  barcode: ic('<path d="M4 5v14M7 5v14M11 5v14M14 5v14M18 5v14M20 5v14"/><path d="M9 5v14M16 5v14" opacity=".45"/>'),
  wrench: ic('<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L3 18l3 3 6.2-6.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>'),
  backup: ic('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
};

export const ADMIN_AREAS: AdminArea[] = [
  {
    id: 'katalog', label: 'Assets', tone: 'blue', icon: I.machine,
    text: 'Alles rund um die Maschinen: Katalog, Gruppen, Bausteine, Optionen und Regeln.',
    groups: [
      { label: 'Maschinen', pages: [
        { id: 'assets', label: 'Assets', text: 'Alle Maschinen als Tabelle – anlegen, ändern, CSV-Import', tone: 'blue', icon: I.table },
        { id: 'groups', label: 'Maschinengruppen', text: 'Mehrere Maschinen als Gruppe im 3D bauen', tone: 'indigo', icon: I.group },
        { id: 'parts', label: 'Bausteine', text: 'Bauteile für den PA-Editor', tone: 'cyan', icon: I.part },
      ] },
      { label: 'Optionen & Daten', pages: [
        { id: 'ngo', label: 'NGO-Vorlagen', text: 'Optionen ohne Grafik, mit Preis oder Preisformel', tone: 'violet', icon: I.option },
        { id: 'fields', label: 'Infofelder', text: 'Eigene Felder je Asset (Gewicht, Leistung …)', tone: 'teal', icon: I.field },
        { id: 'categories', label: 'Kategorien & Maschinenarten', text: 'Ordnung im Katalog', tone: 'sky', icon: I.tag },
      ] },
      { label: 'Regeln', pages: [
        { id: 'typeGaps', label: 'Typ-Abstände', text: 'Welche Maschine mit welchem Maß hinter welcher stehen darf', tone: 'orange', icon: I.gap },
      ] },
    ],
  },
  {
    id: 'einstellungen', label: 'Einstellungen', tone: 'orange', icon: I.gear,
    text: 'Verkauf, Angebot, Zeichnung und Farben – wie alles aussieht und was abgefragt wird.',
    groups: [
      { label: 'Verkauf & Angebot', pages: [
        { id: 'lineFields', label: 'Verkaufs-Infos', text: 'Welche Felder eine Anlage hat und in der Anlagenliste stehen', tone: 'teal', icon: I.sales },
        { id: 'offerLayout', label: 'Angebots-Layout', text: 'Vorlagen, Briefpapier, Logo und Seiten des Angebots', tone: 'violet', icon: I.offer },
        { id: 'offerCalc', label: 'Montage, Elektrik & Fracht', text: 'Prozentsätze für Montage und Elektrik im Angebot', tone: 'orange', icon: I.wrench },
      ] },
      { label: 'Zeichnung & Darstellung', pages: [
        { id: 'symbols', label: 'Zeichnungssymbole', text: 'Symbol-Bibliothek der Zeichnung', tone: 'indigo', icon: I.symbol },
        { id: 'colors', label: 'Farben', text: 'Standardfarben mit Namen für alle Anlagen', tone: 'orange', icon: I.colors },
      ] },
      { label: 'Daten', pages: [
        { id: 'backup', label: 'Sicherung', text: 'Alles als Datei herunterladen oder wieder einspielen', tone: 'teal', icon: I.backup },
      ] },
    ],
  },
];

export const ADMIN_PAGES: AdminPage[] = ADMIN_AREAS.flatMap((a) => a.groups.flatMap((g) => g.pages));

export function areaOfPage(id: AdminPageId): AdminArea {
  return ADMIN_AREAS.find((a) => a.groups.some((g) => g.pages.some((p) => p.id === id)))!;
}
