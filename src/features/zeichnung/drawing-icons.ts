/**
 * 0.138 Icons der Menüleiste im Zeichnungs-Editor (eigene, schlichte Linien-Icons, 24×24, Farbe = Schriftfarbe).
 */
const svg = (inner: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

/** Kasten (Maschine) mit Blickpfeil aus einer Richtung */
const viewIcon = (arrow: string, face = '') => svg(`<rect x="7" y="7" width="10" height="10" rx="1"/>${face}${arrow}`);

export const ICONS: Record<string, string> = {
  pdf: svg('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 16h6M9 10h3"/>'),
  print: svg('<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/><path d="M17.5 12h.01"/>'),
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
  // 0.233 Prozesssymbol: Stamm mit Seitenbrettern im Querschnitt
  psym: svg('<path d="M9 5h6l3 3v8l-3 3H9l-3-3V8z"/><path d="M3.5 7v10M20.5 7v10"/>'),
  title: svg('<rect x="3" y="4" width="18" height="16" rx="1"/><rect x="10" y="12" width="11" height="8" fill="currentColor" stroke="none" opacity=".2"/><path d="M10 12h11M10 12v8M10 16h11M15 16v4"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  unlink: svg('<path d="M15.7 14l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M8.3 10l-3 3a4 4 0 0 0 5.7 5.7l1-1"/><path d="M4 4l16 16"/>'),
  /** 0.298 Rahmenauswahl */
  boxsel: svg('<rect x="3" y="3" width="15" height="13" rx="1" stroke-dasharray="3 2.5"/><path d="M13 12l7 3-3 1.2L15.8 19z"/>'),
  all: svg('<rect x="3" y="3" width="18" height="18" rx="1" stroke-dasharray="3 2.5"/><rect x="7" y="7" width="5" height="4"/><rect x="13" y="12" width="4" height="5"/>'),
  back: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  sheet: svg('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M13 14h8M13 14v6M7 9h4M7 12h3"/>'),
  /** 0.226 in eigenes Fenster lösen / wieder andocken */
  undock: svg('<rect x="3" y="6" width="13" height="13" rx="1.5"/><path d="M13 3h8v8M21 3l-9 9"/>'),
  dock: svg('<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 15h18"/><path d="M12 6v6M9 9l3 3 3-3"/>'),
  chevron: svg('<path d="M6 15l6-6 6 6"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  'eye-off': svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  glass: svg('<path d="M12 3l8 5v8l-8 5-8-5V8z" stroke-dasharray="3 2"/><path d="M12 3v18M4 8l8 5 8-5" opacity=".55"/>'),
  pen: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  palette: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.2-4-7.6-9-7.6z"/><circle cx="7.5" cy="11.5" r="1.2"/><circle cx="10.5" cy="7.5" r="1.2"/><circle cx="15.5" cy="8" r="1.2"/>'),
  crop: svg('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>'),
  cut: svg('<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M12 2v20" stroke-dasharray="3 2 1 2"/><path d="M12 5h8v14h-8z" fill="currentColor" stroke="none" opacity=".18"/>'),
  columns: svg('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16M15 4v16"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  // 0.227 Bemaßung
  dim: svg('<path d="M4 8v8M20 8v8"/><path d="M4 12h16"/><path d="M4 12l3-2v4zM20 12l-3-2v4z" fill="currentColor"/><path d="M10 7h4" stroke-width="1.3"/>'),
  'dim-a': svg('<path d="M3 16l4 4M17 2l4 4"/><path d="M5 18L19 4"/><path d="M5 18l1-3.5 2.5 2.5zM19 4l-1 3.5-2.5-2.5z" fill="currentColor"/>'),
  // 0.245 Einheit der Maße (Maßband mit „mm“)
  'dim-unit': svg('<path d="M3 15h18v5H3z"/><path d="M6 15v2.5M9 15v1.5M12 15v2.5M15 15v1.5M18 15v2.5"/><path d="M5 11V5.5M5 7.5c0-1 .8-2 2-2s2 1 2 2V11M9 7.5c0-1 .8-2 2-2s2 1 2 2V11M15 11V5.5M15 7.5c0-1 .8-2 2-2s2 1 2 2V11M19 7.5c0-1 .8-2 2-2" stroke-width="1.4"/>'),
  'dim-all': svg('<rect x="7" y="9" width="10" height="11" rx="1"/><path d="M7 5.5h10M20.5 9v11"/><path d="M7 4v3M17 4v3M19 9h3M19 20h3"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>'),
  // 0.263 eigene Formen zeichnen und ändern
  'sh-line': svg('<path d="M5 19L19 5"/><circle cx="5" cy="19" r="1.6" fill="currentColor"/><circle cx="19" cy="5" r="1.6" fill="currentColor"/>'),
  'sh-poly': svg('<path d="M4 18l5-9 6 5 5-9"/><circle cx="4" cy="18" r="1.4" fill="currentColor"/><circle cx="9" cy="9" r="1.4" fill="currentColor"/><circle cx="15" cy="14" r="1.4" fill="currentColor"/><circle cx="20" cy="5" r="1.4" fill="currentColor"/>'),
  'sh-rect': svg('<rect x="4" y="6" width="16" height="12" rx="0.5"/>'),
  'sh-circle': svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  'sh-arc': svg('<path d="M4 18a9 9 0 0 1 16 0"/><circle cx="4" cy="18" r="1.4" fill="currentColor"/><circle cx="20" cy="18" r="1.4" fill="currentColor"/><circle cx="12" cy="9.6" r="1.4" fill="currentColor"/>'),
  'sh-move': svg('<path d="M12 3v18M3 12h18"/><path d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  'sh-copy': svg('<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'),
  'sh-rotate': svg('<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M17.5 2.5v4h-4"/><rect x="9" y="9" width="6" height="6"/>'),
  'sh-scale': svg('<rect x="3" y="11" width="10" height="10"/><path d="M9 3h12v12" stroke-dasharray="2 2"/><path d="M11 13l8-8M14 5h5v5"/>'),
  'sh-mirror': svg('<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 6L3 18h6zM15 6l6 12h-6z"/>'),
  'sh-offset': svg('<path d="M4 16c4-8 12-8 16 0"/><path d="M4 21c4-8 12-8 16 0" stroke-dasharray="2.5 2"/>'),
  'sh-trim': svg('<path d="M3 12h7M17 12h4" /><path d="M10 12h7" stroke-dasharray="1.5 2" opacity=".5"/><path d="M14 3v18"/><circle cx="7" cy="6" r="2"/><circle cx="7" cy="18" r="2"/><path d="M8.5 7.5L12 11M8.5 16.5L12 13"/>'),
  lib: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><circle cx="17.5" cy="6.5" r="3.5"/><path d="M6.5 14l3.5 6.5H3z"/><path d="M14 17.5h7M17.5 14v7"/>'),
  /** 0.451 Kurzzeichen (Etikett) */
  tags: svg('<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>'),
  /** 0.450 (Basti) Kurzzeichen/Prozesssymbole ausrichten */
  'al-top': svg('<path d="M4 4h16"/><rect x="5" y="7" width="5" height="12" rx="1"/><rect x="14" y="7" width="5" height="7" rx="1"/>'),
  'al-bottom': svg('<path d="M4 20h16"/><rect x="5" y="5" width="5" height="12" rx="1"/><rect x="14" y="10" width="5" height="7" rx="1"/>'),
  'al-left': svg('<path d="M4 4v16"/><rect x="7" y="5" width="12" height="5" rx="1"/><rect x="7" y="14" width="7" height="5" rx="1"/>'),
  'al-right': svg('<path d="M20 4v16"/><rect x="5" y="5" width="12" height="5" rx="1"/><rect x="10" y="14" width="7" height="5" rx="1"/>'),
  'al-dist': svg('<rect x="3" y="8" width="4" height="8" rx="1"/><rect x="10" y="8" width="4" height="8" rx="1"/><rect x="17" y="8" width="4" height="8" rx="1"/><path d="M2 20h20"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
};
