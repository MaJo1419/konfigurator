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
  assets: 'assets',
  counters: 'counters',
  /** Anlagen aus dem Konfigurator */
  projects: 'projects',
} as const;
