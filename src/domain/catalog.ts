/**
 * Fachliches Modell des Katalogs. Reine Daten und Funktionen, kein Firebase.
 *
 * Sprechende Asset-ID: KATEGORIE-TYP-NUMMER, z. B. FT-RG-0001.
 * Maschinengruppen haben die feste Kategorie MG, z. B. MG-ZELLE-0001.
 */

import { paramPrice, paramValues, type ParametricDef, type ParamValues } from './parametric';

export const GROUP_CATEGORY = 'MG';

/** Kategorie, z. B. FT = Fördertechnik. Im Admin erweiterbar. */
export interface Category {
  code: string;        // 2–4 Großbuchstaben, Teil der Asset-ID
  name: string;
  sort: number;
}

/** Typ innerhalb einer Kategorie, z. B. FT/RG = Rollengang. */
export interface AssetType {
  id: string;          // `${category}-${code}`
  category: string;
  code: string;        // 2–6 Großbuchstaben/Ziffern, Teil der Asset-ID
  name: string;
}

/** Zusätzliches Infofeld (Gewicht, Schmierstellen …). Im Admin erweiterbar. */
export interface FieldDef {
  key: string;
  label: string;
  type: 'number' | 'text';
  unit?: string;
  sort: number;
}

/**
 * NGO = nicht grafische Option, z. B. Motorisierung.
 * Wird im Admin angelegt, Assets zugeordnet und im Konfigurator gewählt.
 */
export type Ngo =
  | { id: string; name: string; kind: 'choice'; choices: NgoChoice[] }
  | { id: string; name: string; kind: 'bool'; surcharge: number }
  | { id: string; name: string; kind: 'number'; unit?: string; unitPrice: number; min?: number; max?: number; default?: number };

export type NgoValue = string | boolean | number;

/** Ein Eintrag einer Auswahlliste. `id` bleibt stabil, auch wenn die Bezeichnung geändert wird. */
export interface NgoChoice { id?: string; label: string; surcharge: number }

/** Stabiler Schlüssel eines Eintrags (ältere Einträge ohne id nutzen die Bezeichnung). */
export const choiceKey = (c: NgoChoice): string => c.id ?? c.label;

export interface Component { assetId: string; qty: number }

/** Außenmaße in mm: Länge = y (Förderrichtung), Breite = x, Höhe = z. */
export interface Dims { laenge: number; breite: number; hoehe: number }

/** Benanntes Koordinatensystem aus der STEP-Datei (für spätere Andockpunkte). */
/**
 * Nullpunkt (Einfügepunkt) eines Assets.
 *  - ins:         Koordinatensystem „Basis“ aus der STEP-Datei (Lage und Ausrichtung; Kennung „ins“ nur intern)
 *  - unten-mitte: Mitte der Unterkante der Außenmaße
 *  - unten-ecke:  Ecke unten bei kleinstem X und Y
 *  - cad:         Ursprung aus Solid Edge
 * Danach Verschiebung (mm, in den Achsen des Assets) und Drehung um die Hochachse.
 */
export type OriginPreset = 'ins' | 'unten-mitte' | 'unten-ecke' | 'cad';
export interface OriginDef {
  preset: OriginPreset;
  offset: [number, number, number];
  rotZ: 0 | 90 | 180 | 270;
  /** Ausrichtung des Modells (Drehmatrix 3×3, zeilenweise), wird vor allem anderen angewendet; fehlt = unverändert */
  align?: number[];
}
export const ORIGIN_PRESETS: { id: OriginPreset; label: string }[] = [
  { id: 'ins', label: 'Koordinatensystem „Basis“ aus Solid Edge' },
  { id: 'unten-mitte', label: 'Unten Mitte' },
  { id: 'unten-ecke', label: 'Unten Ecke (kleinstes X und Y)' },
  { id: 'cad', label: 'Ursprung aus Solid Edge' },
];
/** Name des Nullpunkt-Koordinatensystems in Solid Edge (Groß-/Kleinschreibung egal). Achsen: Z oben, Y = Förderrichtung. */
export const BASIS_FRAME = 'Basis';
export const isBasisFrame = (name: string) => name.trim().toLowerCase() === BASIS_FRAME.toLowerCase();

export interface ModelFrame { name: string; origin: [number, number, number]; z: [number, number, number]; x: [number, number, number] }

/**
 * Verweis auf ein 3D-Modell in Firebase Storage.
 * Ablage: assets/<ASSET-ID>/<version>/modell.glb (+ original.step, vorschau.png)
 * Das GLB folgt der glTF-Norm (Meter, Y oben); die App rechnet in mm mit Z oben um.
 */
export interface ModelRef {
  version: string;
  glbPath: string;
  previewPath: string;
  stepPath?: string;
  fileName: string;
  sizeBytes: number;
  /** belegter Platz in der Datenbank (komprimiert, nur GLB) */
  storedBytes?: number;
  /** STEP-Original war zu groß zum Speichern (Originalgröße in Byte) */
  stepSkippedBytes?: number;
  /** Anzahl Dreiecke im gespeicherten Modell */
  triangles?: number;
  /** wurde zum Speichern vereinfacht: Anteil der übrigen Punkte (z. B. 0,25) */
  simplified?: number;
  uploadedAt: number;
  /** Maße, wie sie aus dem Modell gemessen wurden (mm) */
  measured: Dims;
  frames?: ModelFrame[];
}

export interface Asset {
  id: string;                         // FT-RG-0001
  category: string;
  type: string;
  name: string;
  /** Kurzzeichen für Anlage und Zeichnung, z. B. RT → RT1, RT2 (leer = Typ-Kürzel) */
  kurz?: string;
  description: string;
  price: number;                      // Eigenpreis in €
  fields: Record<string, string | number>;
  ngoIds: string[];
  /**
   * Je Auswahllisten-NGO die bei diesem Asset angebotenen Einträge (Schlüssel, siehe choiceKey).
   * Fehlt der Eintrag, sind alle Einträge der NGO erlaubt.
   */
  ngoChoices?: Record<string, string[]>;
  /** Außenmaße; ohne Modell wird das Asset als Quader in dieser Größe gezeigt */
  dims?: Dims;
  /** Nullpunkt; fehlt = automatisch (Koordinatensystem „Basis“, sonst unten Mitte) */
  origin?: OriginDef;
  /** Aktuelles 3D-Modell */
  model?: ModelRef;
  /** Frühere Modelle (neueste zuerst) */
  modelHistory?: ModelRef[];
  /** Parametrisches Asset: 3D-Modell wird aus diesen Werten berechnet (statt Modell/Quader) */
  parametric?: ParametricDef;
  /** Nur bei Maschinengruppen: enthaltene Assets oder Gruppen */
  components?: Component[];
  createdAt: number;
  updatedAt: number;
}

export const isGroup = (a: Pick<Asset, 'category'>) => a.category === GROUP_CATEGORY;

export const CODE_PATTERN = /^[A-Z0-9]{2,6}$/;

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function formatAssetId(category: string, type: string, number: number): string {
  return `${category}-${type}-${String(number).padStart(4, '0')}`;
}

/**
 * Grundpreis inkl. aller enthaltenen Komponenten (rekursiv).
 * Parametrische Assets: Grundpreis + Mengenpreise (mit `params` bzw. den Standardwerten).
 */
export function basePrice(asset: Asset, byId: Map<string, Asset>, seen = new Set<string>(), params?: ParamValues): number {
  if (seen.has(asset.id)) return 0; // Schutz gegen Kreise
  seen.add(asset.id);
  let sum = asset.price || 0;
  if (asset.parametric) sum += paramPrice(asset.parametric, paramValues(asset.parametric, params));
  for (const c of asset.components ?? []) {
    const child = byId.get(c.assetId);
    if (child) sum += c.qty * basePrice(child, byId, new Set(seen));
  }
  return sum;
}

/** Würde `candidateId` als Komponente von `groupId` einen Kreis erzeugen? */
export function createsCycle(groupId: string, candidateId: string, byId: Map<string, Asset>): boolean {
  if (groupId === candidateId) return true;
  const stack = [candidateId];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (id === groupId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const c of byId.get(id)?.components ?? []) stack.push(c.assetId);
  }
  return false;
}

/** Einträge einer Auswahlliste, die bei diesem Asset angeboten werden. */
export function allowedChoices(ngo: Extract<Ngo, { kind: 'choice' }>, asset?: Pick<Asset, 'ngoChoices'>): NgoChoice[] {
  const allowed = asset?.ngoChoices?.[ngo.id];
  if (!allowed) return ngo.choices;
  const set = new Set(allowed);
  const list = ngo.choices.filter((c) => set.has(choiceKey(c)));
  // Wurden alle erlaubten Einträge in der NGO gelöscht, lieber alle anbieten als keinen
  return list.length ? list : ngo.choices;
}

export function findChoice(ngo: Extract<Ngo, { kind: 'choice' }>, value: unknown): NgoChoice | undefined {
  return ngo.choices.find((c) => choiceKey(c) === value) ?? ngo.choices.find((c) => c.label === value);
}

export function defaultNgoValue(ngo: Ngo, asset?: Pick<Asset, 'ngoChoices'>): NgoValue {
  if (ngo.kind === 'choice') { const c = allowedChoices(ngo, asset)[0]; return c ? choiceKey(c) : ''; }
  if (ngo.kind === 'bool') return false;
  return ngo.default ?? ngo.min ?? 0;
}

/** Aufpreis einer gewählten Option. */
export function ngoSurcharge(ngo: Ngo, value: NgoValue | undefined, asset?: Pick<Asset, 'ngoChoices'>): number {
  const v = value ?? defaultNgoValue(ngo, asset);
  if (ngo.kind === 'choice') {
    const allowed = allowedChoices(ngo, asset);
    const c = findChoice(ngo, v);
    // Nicht (mehr) erlaubte Auswahl zählt wie die Standardauswahl
    return (c && allowed.includes(c) ? c : allowed[0])?.surcharge ?? 0;
  }
  if (ngo.kind === 'bool') return v === true ? ngo.surcharge : 0;
  return (Number(v) || 0) * ngo.unitPrice;
}

/** Preis einer Position im Konfigurator: Grundpreis + gewählte NGO-Aufpreise. */
export function itemPrice(asset: Asset, selections: Record<string, NgoValue>, byId: Map<string, Asset>, ngos: Map<string, Ngo>, params?: ParamValues): number {
  let sum = basePrice(asset, byId, new Set(), params);
  for (const id of asset.ngoIds) {
    const ngo = ngos.get(id);
    if (ngo) sum += ngoSurcharge(ngo, selections[id], asset);
  }
  return sum;
}

export function formatEuro(n: number): string {
  return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Startwerte, die beim ersten Öffnen des Admin-Bereichs angelegt werden. */
export const DEFAULT_CATEGORIES: Category[] = [
  { code: 'MA', name: 'Maschinen', sort: 10 },
  { code: 'FT', name: 'Fördertechnik', sort: 20 },
  { code: 'IN', name: 'Infrastruktur', sort: 30 },
  { code: 'GE', name: 'Gebäude / Fläche', sort: 40 },
  { code: 'MT', name: 'Messtechnik', sort: 50 },
  { code: 'ZU', name: 'Zubehör', sort: 60 },
  { code: GROUP_CATEGORY, name: 'Maschinengruppen', sort: 100 },
];

export const DEFAULT_FIELDS: FieldDef[] = [
  { key: 'gewicht', label: 'Gewicht', type: 'number', unit: 'kg', sort: 10 },
  { key: 'schmierstellen', label: 'Anzahl Schmierstellen', type: 'number', sort: 20 },
  { key: 'hydraulik', label: 'Anzahl Hydraulikanschlüsse', type: 'number', sort: 30 },
  { key: 'achsen', label: 'Anzahl Achsen', type: 'number', sort: 40 },
];

/** Anlage im Konfigurator */
export interface ProjectItem {
  uid: string;
  assetId: string;
  selections: Record<string, NgoValue>;
  /** Bei parametrischen Assets: im Konfigurator geänderte Werte */
  params?: ParamValues;
  /** Lage in der Anlage (fehlt = wird beim ersten Anzeigen hinter das letzte Element gesetzt) */
  place?: Placement;
}

/** Lage eines Elements in der Anlage: Nullpunkt des Assets in mm, Drehung um Z (gegen den Uhrzeigersinn, von oben) */
export interface Placement { x: number; y: number; z: number; rot: number }
export interface Project {
  id: string;
  name: string;
  items: ProjectItem[];
  createdAt: number;
  updatedAt: number;
}
