/**
 * 0.251 Maschinengruppen (neu, Basti 2026-11-23): eine Gruppe ist nur ein Schnell-Einfüger.
 * Angelegt wird sie in einem eigenen 3D-Raum (eine Anlage mit `groupDraft`), dort werden Maschinen
 * aneinandergereiht und NGO/GO eingestellt. „Als Maschinengruppe abspeichern“ legt die Positionen als
 * Vorlage im Katalog ab (Collection machineGroups).
 * In einer Anlage: Einfügepunkt der ersten Maschine = Einfügepunkt der Gruppe; nach dem Einfügen sind es
 * ganz normale Einzelmaschinen (Kurzzeichen, Preise und Einstellungen kommen von jedem Asset).
 * Reine Daten und Rechenregeln, kein Firebase.
 */
import type { Placement, ProjectItem } from './catalog';
import { carry, chainParents } from './chain';

export interface MachineGroup {
  id: string;
  name: string;
  /** Infotext (frei) */
  info?: string;
  /** optional: kleinste / größte Holzlänge in mm (leer = egal) */
  minLen?: number;
  maxLen?: number;
  /** Maschinen der Gruppe in Reihenfolge; die erste ist die „Einfügemaschine“ */
  items: ProjectItem[];
  /** 3D-Raum (Anlage) zum Weiterbearbeiten */
  draftId?: string;
  /** true = im Konfigurator nicht angeboten */
  inactive?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** Was eine Gruppen-Anlage (3D-Raum) über ihre Gruppe weiß */
export interface GroupDraft {
  /** fehlt = noch nie abgespeichert */
  groupId?: string;
}

/** Angezeigte Kennung der Gruppe in Leiste und Suche (Pseudo-Asset) */
export const GROUP_ASSET_PREFIX = 'grp:';
export const groupAssetId = (g: Pick<MachineGroup, 'id'>) => GROUP_ASSET_PREFIX + g.id;
export const groupIdOf = (assetId: string): string | null => (assetId.startsWith(GROUP_ASSET_PREFIX) ? assetId.slice(GROUP_ASSET_PREFIX.length) : null);

/**
 * Positionen einer Gruppen-Anlage für die Vorlage: Kette fest eingetragen, anlagenbezogene Angaben
 * (Positionsnummer, Kurzzeichen von Hand, Bereich, Sperren, Ausblenden) fallen weg.
 * Fehler, wenn eine Maschine noch keine Lage hat.
 */
export function groupItemsFromProject(items: ProjectItem[]): ProjectItem[] {
  const parents = chainParents(items);
  return items.map((it) => {
    const { pos: _p, tag: _t, optTags: _o, area: _a, free: _f, fixed: _x, off: _off, ...rest } = it;
    return { ...rest, parent: parents.get(it.uid) ?? null };
  });
}

/** fehlt einer Maschine noch die Lage (3D noch nicht fertig geladen)? */
export const missingPlace = (items: ProjectItem[]): boolean => items.some((it) => !it.place);

/**
 * Gruppe in eine Anlage einfügen: `lead` = Lage der ersten Maschine in der Anlage (ihr Einfügepunkt sitzt am
 * gewählten Anschlusspunkt), alle anderen werden starr mitgenommen. Neue uids, die Kette bleibt erhalten,
 * die erste hängt an `link` (sonst an `fallbackParent`).
 */
export function placeGroupItems(
  g: Pick<MachineGroup, 'items'>,
  lead: Placement,
  newUid: () => string,
  link?: { parent: string; parentPort: string } | null,
  fallbackParent: string | null = null,
  extra: Partial<ProjectItem> = {},
): ProjectItem[] {
  const src = g.items;
  if (!src.length) return [];
  const from = src[0].place ?? { x: 0, y: 0, z: 0, rot: 0 };
  const ids = new Map(src.map((it) => [it.uid, newUid()]));
  const parents = chainParents(src);
  return src.map((it, i) => {
    const place = i === 0 ? { ...lead } : it.place ? carry(from, lead, it.place) : undefined;
    const old = parents.get(it.uid) ?? null;
    const copy: ProjectItem = { ...structuredClone(it), ...extra, uid: ids.get(it.uid)! };
    if (place) copy.place = place; else delete copy.place;
    if (i === 0) {
      copy.parent = link?.parent ?? fallbackParent;
      if (link) copy.parentPort = link.parentPort; else delete copy.parentPort;
    } else {
      copy.parent = (old && ids.get(old)) ?? ids.get(src[i - 1].uid)!;
    }
    return copy;
  });
}

/** Zahl aus einem Eingabefeld (mm), leer/ungültig = undefined */
export function readLen(raw: string): number | undefined {
  const v = Number(raw.replace(',', '.').trim());
  return raw.trim() && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined;
}

/** „Holz 2.000–6.000 mm“, „ab 2.000 mm“ … (leer, wenn nichts angegeben) */
export function lenText(g: Pick<MachineGroup, 'minLen' | 'maxLen'>): string {
  const f = (n: number) => n.toLocaleString('de-DE');
  if (g.minLen && g.maxLen) return `Holzlänge ${f(g.minLen)}–${f(g.maxLen)} mm`;
  if (g.minLen) return `Holzlänge ab ${f(g.minLen)} mm`;
  if (g.maxLen) return `Holzlänge bis ${f(g.maxLen)} mm`;
  return '';
}
