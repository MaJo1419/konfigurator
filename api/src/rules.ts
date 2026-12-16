/**
 * Zugriffsregeln – der Ersatz für firestore.rules. Rollen:
 *   reader = nur lesen, editor = Anlagen bearbeiten (heutiges „Zugang“), admin = zusätzlich Katalog ändern.
 * Feinere Rollen (später) kommen hier dazu, an keiner anderen Stelle.
 */
export type Role = 'reader' | 'editor' | 'admin';

const CATALOG = ['categories', 'assetTypes', 'fieldDefs', 'ngos', 'ngoTemplates', 'assets', 'counters', 'templates', 'lineFields', 'settings', 'parts', 'machineGroups', 'drawSymbols'];
const WORK = ['projects', 'locks', 'drawings', 'backdropFiles', 'system', 'projectBackups', 'userRecent'];

const rank: Record<Role, number> = { reader: 1, editor: 2, admin: 3 };
const atLeast = (r: Role, min: Role) => rank[r] >= rank[min];

/** erster Teil des Pfads = eigentliche Collection (modelFiles/ABC/chunks → modelFiles) */
export const rootOf = (col: string) => col.split('/')[0] ?? '';

export function canRead(role: Role, col: string): boolean {
  const root = rootOf(col);
  return CATALOG.includes(root) || WORK.includes(root) || root === 'modelFiles';
}

export function canWrite(role: Role, col: string): boolean {
  const root = rootOf(col);
  if (CATALOG.includes(root) || root === 'modelFiles') return atLeast(role, 'admin');
  if (root === 'system') return atLeast(role, 'editor');
  if (WORK.includes(root)) return atLeast(role, 'editor');
  return false;
}
