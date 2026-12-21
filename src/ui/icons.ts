/**
 * 0.240 (Basti): einheitliche Linien-Icons für die Knopfleiste oben im 3D (statt Emojis),
 * gleicher Stil und gleiche Größe wie die Icons im Zeichnungsmodul. Farbe = Schriftfarbe.
 */
const svg = (inner: string) =>
  `<svg class="ui-ic" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const UI_ICONS = {
  back: svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r=".6" fill="currentColor"/>'),
  offer: svg('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 16h6M9 10h3"/>'),
  drawing: svg('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M13 14h8M13 14v6M7 9h4M7 12h3"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  redo: svg('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
  /** 0.417 kleiner Pfeil nach unten (Verlauf aufklappen) */
  chevronDown: svg('<path d="M6 9l6 6 6-6"/>'),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  /** 0.298 Rahmenauswahl: gestrichelter Rahmen mit Zeiger */
  boxsel: svg('<rect x="3" y="3" width="15" height="13" rx="1" stroke-dasharray="3 2.5"/><path d="M13 12l7 3-3 1.2L15.8 19z"/>'),
  measure: svg('<path d="M3 16l13-13 5 5-13 13z"/><path d="M7 12l2 2M10 9l2 2M13 6l2 2"/>'),
  backdrop: svg('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5"/><path d="M3 17l9 5 9-5" opacity=".55"/>'),
  fit: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>'),
  /** 0.401 Funktionszentrale: zwei Bildschirme */
  hub: svg('<rect x="2" y="5" width="9" height="7" rx="1"/><rect x="13" y="5" width="9" height="7" rx="1"/><path d="M6.5 12v3M17.5 12v3M4 17h5M15 17h5"/>'),
  window: svg('<rect x="3" y="6" width="13" height="13" rx="1.5"/><path d="M13 3h8v8M21 3l-9 9"/>'),
  /** 0.280 Sicherheitszaun: Pfosten mit Gitter */
  // 0.314 Laufwege: Steg mit Geländer und Treppe
  walk: svg('<path d="M2 11h12"/><path d="M2 6h12M4 6v5M9 6v5M14 6v5" opacity=".6"/><path d="M14 11l2 2h2l2 2h2"/><path d="M3 11v10M13 11v10"/>'),
  /** 0.330 Fundament & Stahlunterbau: zwei Wandscheiben mit Öffnung, Träger obendrauf */
  sub: svg('<path d="M2 6h20"/><path d="M3 21V9h7v12M14 21V9h7v12"/><path d="M5.5 21v-7h2v7M16.5 21v-7h2v7" opacity=".55"/><path d="M1 21h22"/>'),
  // 0.338 Linie spiegeln: Spiegelachse gestrichelt, Linie links, gespiegelte Kopie rechts
  mirror: svg('<path d="M12 2v20" stroke-dasharray="2.5 2"/><path d="M9 5L3 8v11l6-3z"/><path d="M15 5l6 3v11l-6-3z" opacity=".55"/>'),
  /** 0.378 3D-Import (IFC/STEP): Würfel mit Pfeil hinein */
  import3d: svg('<path d="M14 4l7 3.5v8L14 19l-7-3.5" opacity=".55"/><path d="M14 4L7 7.5 14 11l7-3.5"/><path d="M14 11v8"/><path d="M2 12h7M6 9l3 3-3 3"/>'),
  /** Punktwolke (3D-Scan): Punkte in Form einer Halle */
  cloud: svg('<path d="M3 20h18" opacity=".55"/><g fill="currentColor" stroke="none"><circle cx="4" cy="17" r="1.1"/><circle cx="4" cy="12.5" r="1.1"/><circle cx="4" cy="8" r="1.1"/><circle cx="8" cy="5" r="1.1"/><circle cx="12" cy="3.5" r="1.1"/><circle cx="16" cy="5" r="1.1"/><circle cx="20" cy="8" r="1.1"/><circle cx="20" cy="12.5" r="1.1"/><circle cx="20" cy="17" r="1.1"/><circle cx="9" cy="16" r="1.1"/><circle cx="14" cy="13" r="1.1"/><circle cx="12" cy="17.5" r="1.1"/></g>'),
  hall: svg('<path d="M3 21V5M21 21V5M8 21V5M16 21V5" opacity=".55"/><rect x="2" y="4" width="3" height="17"/><rect x="19" y="4" width="3" height="17"/><path d="M2 13h20"/><path d="M1 21h22"/>'),
  fence: svg('<path d="M4 3v18M12 3v18M20 3v18"/><path d="M4 7h16M4 17h16"/><path d="M4 12h16" opacity=".5"/><path d="M8 7v10M16 7v10" opacity=".5"/><path d="M2.5 21h3M10.5 21h3M18.5 21h3"/>'),
  film: svg('<rect x="3" y="9" width="18" height="11" rx="1.5"/><path d="M3 9l1.6-4.6 16 1.6L21 9"/><path d="M8 4.9L7 9M13 5.4L12 9M18 5.9L17 9"/>'),
  /** 0.296 Seitenleiste/Radialmenü: Positionsliste, Kapa/Animation (Stamm mit Pfeil), Schließen */
  list: svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.1"/><circle cx="4.5" cy="12" r="1.1"/><circle cx="4.5" cy="18" r="1.1"/>'),
  capa: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/><path d="M16 9l3-3 3 3" opacity=".6"/>'),
  /** 0.305 3D-Export (STEP/IFC): Würfel mit Pfeil nach unten */
  cadExport: svg('<path d="M12 2l8 4.5v9L12 20l-8-4.5v-9z"/><path d="M4 6.5l8 4.5 8-4.5M12 11v9"/>'),
  /** 0.483 VR-Begehung: VR-Brille */
  vr: svg('<path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h15A1.5 1.5 0 0 1 21 8.5v6a1.5 1.5 0 0 1-1.5 1.5h-4l-2-2.5h-3l-2 2.5h-4A1.5 1.5 0 0 1 3 14.5z"/><circle cx="8" cy="11.5" r="1.6"/><circle cx="16" cy="11.5" r="1.6"/>'),
  /** 0.497 Mixed Reality: Brille mit Würfel davor */
  mr: svg('<path d="M3 10.5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5h-4l-2-2h-3l-2 2h-4A1.5 1.5 0 0 1 3 15.5z"/><path d="M12 2l3.5 2v3.5L12 9.5 8.5 7.5V4z"/>'),
  /** 0.494 VR-Notizen: Notizzettel mit Stecknadel */
  vrNote: svg('<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8 9h8M8 13h5"/>'),
  /** 0.324: Vollbild an/aus */
  fullscreen: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  fullscreenExit: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  /** 0.383 Radialmenü anpassen */
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/><circle cx="12" cy="12" r="6.5"/>'),
  /** 0.383 Ansicht Grundriss/3D umschalten (Seitenleiste, Radialmenü) */
  plan: svg('<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 12h8v9M11 3v5M15 12h6"/>'),
  /** 0.383 Hilfe (Lupe mit ?) */
  help: svg('<circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/><path d="M9.2 9.2a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4"/><circle cx="11" cy="14.6" r=".5" fill="currentColor"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
} as const;
