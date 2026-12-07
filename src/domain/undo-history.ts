/**
 * 0.417 (Basti): Rückgängig/Wiederholen mit Verlauf.
 * Ein Schritt merkt sich den Stand der Anlage *vor* der Änderung (alle Teile, die man in der Anlage bearbeitet)
 * und einen kurzen Text, was geändert wurde („Ar eingefügt“, „3 Maschinen verschoben“ …).
 * Nicht dabei: Animation-Einstellungen, Hintergründe, Punktwolken (werden laufend still gespeichert).
 */
import type { Project, ProjectItem } from './catalog';

/** Felder der Anlage, die ein Rückgängig-Schritt zurückholt */
export const UNDO_KEYS = [
  'items', 'areas', 'areaColors', 'frozen', 'line', 'name',
  'fences', 'fenceAsOne', 'fencePhoto', 'hall', 'halls', 'walkways', 'subs',
  'mirrors', 'twins', 'imports3d', 'imports3dCheck',
] as const satisfies readonly (keyof Project)[];
export type UndoKey = (typeof UNDO_KEYS)[number];
export type UndoData = Pick<Project, UndoKey>;

export interface UndoStep {
  /** Stand, zu dem dieser Schritt zurückführt */
  data: UndoData;
  /** was geändert wurde */
  label: string;
  /** Zeitpunkt der Änderung (ms) */
  at: number;
}

export function undoData(p: Project): UndoData {
  const o = {} as Record<UndoKey, unknown>;
  for (const k of UNDO_KEYS) o[k] = p[k];
  return o as UndoData;
}

/** Stand zurückspielen: fehlende Felder werden wieder entfernt */
export function applyUndoData(p: Project, d: UndoData): Project {
  return { ...p, ...d };
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const GROUPS: { keys: UndoKey[]; text: string }[] = [
  { keys: ['areas', 'areaColors'], text: 'Bereiche geändert' },
  { keys: ['fences', 'fenceAsOne', 'fencePhoto'], text: 'Schutzzaun geändert' },
  { keys: ['hall', 'halls'], text: 'Halle geändert' },
  { keys: ['walkways'], text: 'Laufwege geändert' },
  { keys: ['subs'], text: 'Unterbau geändert' },
  { keys: ['mirrors'], text: 'Spiegelung geändert' },
  { keys: ['twins'], text: 'Spiegel-Varianten geändert' },
  { keys: ['imports3d', 'imports3dCheck'], text: '3D-Importe geändert' },
  { keys: ['line', 'name'], text: 'Verkaufs-Infos geändert' },
];

function itemsText(a: ProjectItem[], b: ProjectItem[], nameOf: (it: ProjectItem) => string): string[] {
  if (a === b) return [];
  const before = new Map(a.map((x) => [x.uid, x]));
  const after = new Map(b.map((x) => [x.uid, x]));
  const added = b.filter((x) => !before.has(x.uid));
  const removed = a.filter((x) => !after.has(x.uid));
  const moved: ProjectItem[] = [], changed: ProjectItem[] = [];
  for (const x of b) {
    const y = before.get(x.uid);
    if (!y || y === x) continue;
    const { place: p1, ...r1 } = y, { place: p2, ...r2 } = x;
    if (!same(r1, r2)) changed.push(x);
    else if (!same(p1, p2)) moved.push(x);
  }
  const one = (list: ProjectItem[], verb: string) =>
    list.length === 1 ? `${nameOf(list[0])} ${verb}` : `${list.length} Maschinen ${verb}`;
  const out: string[] = [];
  if (added.length) out.push(one(added, 'eingefügt'));
  if (removed.length) out.push(one(removed, 'gelöscht'));
  if (moved.length) out.push(one(moved, 'verschoben'));
  if (changed.length) out.push(one(changed, 'geändert'));
  if (!out.length && !same(a.map((x) => x.uid), b.map((x) => x.uid))) out.push('Reihenfolge geändert');
  return out;
}

/** kurzer Text, was sich zwischen zwei Ständen geändert hat */
export function describeChange(before: UndoData, after: UndoData, nameOf: (it: ProjectItem) => string): string {
  const parts = itemsText(before.items ?? [], after.items ?? [], nameOf);
  for (const g of GROUPS) if (g.keys.some((k) => before[k] !== after[k] && !same(before[k], after[k]))) parts.push(g.text);
  if (!parts.length && before.frozen !== after.frozen && !same(before.frozen, after.frozen)) parts.push('Katalog-Stand übernommen');
  if (!parts.length) return 'Änderung';
  return parts.length > 2 ? `${parts.slice(0, 2).join(' · ')} …` : parts.join(' · ');
}

/** sind zwei Stände gleich (dann braucht es keinen Schritt)? */
export function sameData(a: UndoData, b: UndoData): boolean {
  return UNDO_KEYS.every((k) => a[k] === b[k] || same(a[k], b[k]));
}
