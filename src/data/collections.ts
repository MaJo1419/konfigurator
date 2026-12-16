/**
 * Namen aller Firestore-Collections an einer Stelle.
 * Neue Collections hier eintragen und in firestore.rules freigeben.
 */
export const COLLECTIONS = {
  system: 'system',
  /** Katalog – schreiben nur Admin */
  categories: 'categories',
  assetTypes: 'assetTypes',
  fieldDefs: 'fieldDefs',
  ngos: 'ngos',
  /** 0.090: NGO-Vorlagen mit eigenem Namen (z. B. VZO) */
  ngoTemplates: 'ngoTemplates',
  /** 0.084: Felder der Verkaufs-Infos (Verkaufs-Info Designer) */
  lineFields: 'lineFields',
  /** 0.085: Einstellungen, z. B. Layout der Verkaufs-Infos (Dokument lineLayout) */
  settings: 'settings',
  assets: 'assets',
  counters: 'counters',
  /** Vorlagen des entfernten Baukastens (0.021–0.027), nur noch zum Aufräumen */
  legacyTemplates: 'templates',
  /** 3D-Modelle als komprimierte Datei-Stücke (Unter-Collection chunks) */
  modelFiles: 'modelFiles',
  /** 0.113: Baustein-Bibliothek (3D-Teile für eigene PA) – schreiben nur Admin */
  parts: 'parts',
  /** 0.251: Maschinengruppen (Schnell-Einfüger aus einem 3D-Raum) – schreiben nur Admin */
  machineGroups: 'machineGroups',
  /** 0.265: Symbol-Bibliothek der Zeichnung – schreiben nur Admin */
  drawSymbols: 'drawSymbols',
  /** Anlagen aus dem Konfigurator */
  projects: 'projects',
  /** 0.128: Soft Lock – wer eine Anlage gerade bearbeitet (Dokument-ID = Anlagen-ID) */
  locks: 'locks',
  /** 0.131: Zeichnung je Anlage (Dokument-ID = Anlagen-ID): Blatt, Maßstab, Lage der Ansicht, Schriftkopf */
  drawings: 'drawings',
  /** 0.219: Hintergründe (DWG/DXF als Linienliste), komprimiert in Stücken wie modelFiles – schreiben Zugang + Admin */
  backdropFiles: 'backdropFiles',
  /** 0.466 (Basti): Rücksicherungen je Anlage – die letzten 3 Stände beim Schließen (Dokument-ID = <Anlagen-ID>~<0..2>) */
  projectBackups: 'projectBackups',
  /** 0.466 (Basti): zuletzt geöffnete Anlagen je Nutzer (Dokument-ID = Anmeldename) */
  userRecent: 'userRecent',
} as const;
