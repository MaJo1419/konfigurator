/**
 * 0.272 (Basti): Elemente im 3D „gläsern“ (durchsichtig) schalten – z. B. den ganzen Schutzzaun,
 * damit man in der Animation die Bearbeitung in der Maschine sieht. Gespeichert je Position (ProjectItem.glass).
 *
 * Sammelschalter gibt es je Kategorie (z. B. „Sicherheit“) und je Maschinenart (z. B. „Schutzzaun“).
 */
import type { AssetType, Category, ProjectItem } from './catalog';

/** Was zu einer Position gebraucht wird: Kategorie und Maschinenart des Assets */
export interface GlassAsset { category: string; type: string }

/** Eine Art von Elementen in der Anlage (Kategorie oder Maschinenart) mit Zählern */
export interface GlassKind {
  /** `cat:<Kategorie>` oder `type:<Kategorie>-<Art>` */
  key: string;
  name: string;
  /** so viele Positionen dieser Art stehen in der Anlage */
  count: number;
  /** davon gläsern */
  glass: number;
}

/** Kategorie mit ihren Maschinenarten (nur was in der Anlage vorkommt) */
export interface GlassGroup extends GlassKind { types: GlassKind[] }

export const catKey = (category: string) => `cat:${category}`;
export const typeKey = (category: string, type: string) => `type:${category}-${type}`;

/** Gehört die Position zur Art `key`? */
export function inKind(a: GlassAsset | undefined, key: string): boolean {
  if (!a) return false;
  return key === catKey(a.category) || key === typeKey(a.category, a.type);
}

/** Alle Arten in der Anlage, sortiert wie im Katalog (Kategorie, dann Name der Art) */
export function glassGroups(
  items: Pick<ProjectItem, 'assetId' | 'glass'>[],
  assetOf: (id: string) => GlassAsset | undefined,
  cats: Pick<Category, 'code' | 'name' | 'sort'>[],
  types: Pick<AssetType, 'id' | 'name'>[],
): GlassGroup[] {
  const catBy = new Map(cats.map((c) => [c.code, c]));
  const typeBy = new Map(types.map((t) => [t.id, t]));
  const groups = new Map<string, GlassGroup>();
  for (const it of items) {
    const a = assetOf(it.assetId);
    if (!a) continue;
    let g = groups.get(a.category);
    if (!g) {
      g = { key: catKey(a.category), name: catBy.get(a.category)?.name || a.category, count: 0, glass: 0, types: [] };
      groups.set(a.category, g);
    }
    const tk = typeKey(a.category, a.type);
    let t = g.types.find((x) => x.key === tk);
    if (!t) {
      t = { key: tk, name: typeBy.get(`${a.category}-${a.type}`)?.name || a.type, count: 0, glass: 0 };
      g.types.push(t);
    }
    g.count++; t.count++;
    if (it.glass) { g.glass++; t.glass++; }
  }
  const sortOf = (c: string) => catBy.get(c)?.sort ?? 9999;
  return [...groups.entries()]
    .sort(([a, ga], [b, gb]) => sortOf(a) - sortOf(b) || ga.name.localeCompare(gb.name, 'de'))
    .map(([, g]) => ({ ...g, types: g.types.sort((x, y) => x.name.localeCompare(y.name, 'de')) }));
}

/** Positionen gläsern schalten (on) bzw. wieder normal; `pick` wählt, welche (null = alle) */
export function setGlass<T extends Pick<ProjectItem, 'glass'>>(items: T[], pick: ((it: T) => boolean) | null, on: boolean): T[] {
  return items.map((it) => {
    if (pick && !pick(it)) return it;
    if (!!it.glass === on) return it;
    const next = { ...it };
    if (on) next.glass = true; else delete next.glass;
    return next;
  });
}
