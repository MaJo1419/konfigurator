/**
 * 0.378 (Basti): fremde 3D-Daten in der Anlage – IFC (Tekla, Revit …) und STEP (Solid Edge …).
 *
 * Die Datei wird einmal beim Einfügen im Browser in ein verkleinertes GLB umgewandelt (je Bauteil ein Knoten,
 * Name/Typ in den „extras“) und wie die Hintergründe komprimiert in Stücken in Firestore abgelegt.
 * In der Anlage stehen nur Name, Lage, Anzeige und die ausgeblendeten Teile.
 *
 * Koordinaten: mm, Z oben, Y = Förderrichtung. Das Modell ist auf seinen Bezugspunkt `base` bezogen
 * (Mitte unten, in Original-Koordinaten der Datei) – so bleiben auch weit entfernte Landeskoordinaten genau.
 * Lage in der Anlage: Bezugspunkt liegt auf (x, y, z), gedreht um `rot` Grad um Z (um den Bezugspunkt).
 */

export type Import3dKind = 'ifc' | 'step' | 'glb';

/** Ein Teil der Datei (Bauteil), Reihenfolge = Knoten-Nummer im GLB */
export interface Import3dPart {
  /** Name aus der Datei (IFC: Name/Kennung, STEP: Produktname) */
  name: string;
  /** IFC-Typ, z. B. „IFCBEAM“; STEP/GLB leer */
  type: string;
}

export interface Import3d {
  id: string;
  /** Name in der Positionsliste (anfangs Dateiname ohne Endung) */
  name: string;
  /** ursprünglicher Dateiname */
  file: string;
  kind: Import3dKind;
  /** GLB in der Ablage (backdropFiles) */
  fileId: string;
  /** gespeicherte Größe (komprimiert, Bytes) */
  bytes: number;
  /** Bezugspunkt in Original-Koordinaten der Datei (mm, Z oben) */
  base: [number, number, number];
  /** Ausdehnung relativ zum Bezugspunkt (mm, ungedreht) */
  min: [number, number, number];
  max: [number, number, number];
  /** Lage des Bezugspunkts in der Anlage (mm) und Drehung um Z (Grad) */
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Anzahl Bauteile und Dreiecke (nur Anzeige) */
  parts: number;
  triangles: number;
  /** Anteil der Dreiecke nach dem Vereinfachen (1 = unverändert) */
  ratio: number;
  /** im 3D ausgeblendet */
  hide3d?: boolean;
  /** nicht in der Zeichnung */
  hideDrawing?: boolean;
  /** gläsern (durchsichtig) */
  glass?: boolean;
  /** ausgeblendete Teile (Knoten-Nummern) */
  off?: number[];
  createdAt: number;
}

/** höchstens so viele Importe je Anlage (Firestore-Speicher ist begrenzt) */
export const MAX_IMPORTS = 20;
/** Dateiendungen, die importiert werden können */
export const IMPORT_ACCEPT = '.ifc,.step,.stp,.glb,.zip';

/** Weiter weg als 1 km liegt die Datei in Landeskoordinaten o. ä. → in den Nullpunkt der Anlage legen */
export const FAR_MM = 1_000_000;

export function importKindOf(name: string): Import3dKind | 'zip' | null {
  const n = name.toLowerCase();
  if (n.endsWith('.ifc')) return 'ifc';
  if (n.endsWith('.step') || n.endsWith('.stp')) return 'step';
  if (n.endsWith('.glb')) return 'glb';
  if (n.endsWith('.zip')) return 'zip';
  return null;
}

/** Lage beim Einfügen: Original-Koordinaten (so passen mehrere Dateien aus einem Projekt zusammen), weit weg = Nullpunkt */
export function initialPlace(base: [number, number, number]): { x: number; y: number; z: number } {
  const far = Math.hypot(base[0], base[1], base[2]) > FAR_MM;
  return far ? { x: 0, y: 0, z: 0 } : { x: r01(base[0]), y: r01(base[1]), z: r01(base[2]) };
}
const r01 = (v: number) => Math.round(v * 10) / 10;

/** Anzeigename (leer → „Import n“) */
export function importName(list: Import3d[], id: string): string {
  const i = list.findIndex((x) => x.id === id);
  const it = list[i];
  return it?.name?.trim() || `Import ${i + 1}`;
}

/** Dateiname ohne Endung */
export const baseName = (file: string) => file.replace(/\.[^.]+$/, '');

/**
 * Weltpunkt (mm) → so verschieben, dass er auf dem Nullpunkt „Basis“ liegt: Lage minus Punkt.
 * (Drehung bleibt, die Verschiebung wirkt nach der Drehung.)
 */
export function offsetToBasis(it: Pick<Import3d, 'x' | 'y' | 'z'>, world: { x: number; y: number; z: number }, withZ = false): Partial<Import3d> {
  return { x: r01(it.x - world.x), y: r01(it.y - world.y), ...(withZ ? { z: r01(it.z - world.z) } : {}) };
}

/** deutsche Bezeichnung eines IFC-Typs (für die Teileliste) */
const IFC_TYPE_DE: Record<string, string> = {
  IFCBEAM: 'Träger', IFCCOLUMN: 'Stützen', IFCMEMBER: 'Stäbe', IFCPLATE: 'Bleche', IFCSLAB: 'Platten / Decken',
  IFCWALL: 'Wände', IFCWALLSTANDARDCASE: 'Wände', IFCCURTAINWALL: 'Fassaden', IFCROOF: 'Dach', IFCCOVERING: 'Bekleidung',
  IFCDOOR: 'Türen', IFCWINDOW: 'Fenster', IFCSTAIR: 'Treppen', IFCSTAIRFLIGHT: 'Treppenläufe', IFCRAILING: 'Geländer',
  IFCRAMP: 'Rampen', IFCRAMPFLIGHT: 'Rampen', IFCFOOTING: 'Fundamente', IFCPILE: 'Pfähle', IFCBUILDINGELEMENTPROXY: 'Bauteile',
  IFCMECHANICALFASTENER: 'Verbindungsmittel', IFCFASTENER: 'Verbindungsmittel', IFCDISCRETEACCESSORY: 'Zubehör',
  IFCREINFORCINGBAR: 'Bewehrung', IFCREINFORCINGMESH: 'Bewehrung', IFCFURNISHINGELEMENT: 'Einrichtung',
  IFCFLOWSEGMENT: 'Leitungen', IFCPIPESEGMENT: 'Rohre', IFCDUCTSEGMENT: 'Kanäle', IFCFLOWFITTING: 'Formteile',
  IFCFLOWTERMINAL: 'Endgeräte', IFCDISTRIBUTIONELEMENT: 'Technik', IFCELEMENTASSEMBLY: 'Baugruppen', IFCSPACE: 'Räume',
};
export function partTypeName(type: string): string {
  if (!type) return 'Bauteile';
  const t = type.toUpperCase();
  return IFC_TYPE_DE[t] ?? t.replace(/^IFC/, '').toLowerCase().replace(/^./, (c) => c.toUpperCase());
}

/** Teile nach Typ zusammengefasst (Reihenfolge: häufigste zuerst) */
export function partGroups(parts: Import3dPart[]): { key: string; name: string; idx: number[] }[] {
  const by = new Map<string, number[]>();
  parts.forEach((p, i) => { const k = partTypeName(p.type); (by.get(k) ?? by.set(k, []).get(k)!).push(i); });
  return [...by.entries()].map(([name, idx]) => ({ key: name, name, idx })).sort((a, b) => b.idx.length - a.idx.length || a.name.localeCompare(b.name, 'de'));
}

/** Teile an-/ausschalten (sortiert, ohne Doppelte) */
export function toggleParts(off: number[] | undefined, idx: number[], hide: boolean): number[] {
  const s = new Set(off ?? []);
  for (const i of idx) if (hide) s.add(i); else s.delete(i);
  return [...s].sort((a, b) => a - b);
}
