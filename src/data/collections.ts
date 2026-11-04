/**
 * Namen aller Firestore-Collections an einer Stelle.
 * Neue Collections hier eintragen und in firestore.rules freigeben.
 */
export const COLLECTIONS = {
  system: 'system',
  /** Maschinenkatalog, schreiben nur Admin */
  catalog: 'catalog',
} as const;
