/**
 * 0.138 Icons der Menüleiste im Zeichnungs-Editor (eigene, schlichte Linien-Icons, 24×24, Farbe = Schriftfarbe).
 */
const svg = (inner: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

/** Kasten (Maschine) mit Blickpfeil aus einer Richtung */
const viewIcon = (arrow: string, face = '') => svg(`<rect x="7" y="7" width="10" height="10" rx="1"/>${face}${arrow}`);

export const ICONS: Record<string, string> = {
  pdf: svg('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 16h6M9 10h3"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>'),
  scale: svg('<path d="M3 16l13-13 5 5-13 13z"/><path d="M7 12l2 2M10 9l2 2M13 6l2 2"/>'),
  magic: svg('<path d="M4 20l11-11"/><path d="M14 4l1.2 2.3L17.5 7.5l-2.3 1.2L14 11l-1.2-2.3L10.5 7.5l2.3-1.2z"/><path d="M19 12v3M17.5 13.5h3"/>'),
  'v-top': viewIcon('<path d="M12 1.5v4M10 3.8l2 2 2-2"/>', '<rect x="9.5" y="9.5" width="5" height="5" fill="currentColor" stroke="none" opacity=".25"/>'),
  'v-right': viewIcon('<path d="M22.5 12h-4M20.2 10l-2 2 2 2"/>', '<rect x="14" y="7" width="3" height="10" fill="currentColor" stroke="none" opacity=".25"/>'),
  'v-left': viewIcon('<path d="M1.5 12h4M3.8 10l2 2-2 2"/>', '<rect x="7" y="7" width="3" height="10" fill="currentColor" stroke="none" opacity=".25"/>'),
  'v-front': viewIcon('<path d="M12 22.5v-4M10 20.2l2-2 2 2"/>', '<rect x="7" y="14" width="10" height="3" fill="currentColor" stroke="none" opacity=".25"/>'),
  'v-back': viewIcon('<path d="M12 1.5v4M10 3.8l2 2 2-2" opacity=".35"/><circle cx="12" cy="12" r="2"/><path d="M10.6 10.6l2.8 2.8M13.4 10.6l-2.8 2.8"/>'),
  recalc: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  text: svg('<path d="M5 6V4h14v2"/><path d="M12 4v16M9 20h6"/>'),
  bom: svg('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 9h18M3 13h18M8 5v14"/>'),
  title: svg('<rect x="3" y="4" width="18" height="16" rx="1"/><rect x="10" y="12" width="11" height="8" fill="currentColor" stroke="none" opacity=".2"/><path d="M10 12h11M10 12v8M10 16h11M15 16v4"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  unlink: svg('<path d="M15.7 14l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M8.3 10l-3 3a4 4 0 0 0 5.7 5.7l1-1"/><path d="M4 4l16 16"/>'),
  all: svg('<rect x="3" y="3" width="18" height="18" rx="1" stroke-dasharray="3 2.5"/><rect x="7" y="7" width="5" height="4"/><rect x="13" y="12" width="4" height="5"/>'),
  back: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  sheet: svg('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M13 14h8M13 14v6M7 9h4M7 12h3"/>'),
  chevron: svg('<path d="M6 15l6-6 6 6"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'),
};
