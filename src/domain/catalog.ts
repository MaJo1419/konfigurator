/**
 * Fachliches Modell des Katalogs. Reine Daten und Funktionen, kein Firebase.
 *
 * ID: NUMMER-KURZZEICHEN-NAME-WERKZEUGWECHSELSEITE, z. B. 00001-ZD-VM10-WWR (siehe kennung).
 * Gespeichert wird jedes Asset unter seiner Nummer (00001).
 * Maschinengruppen haben die feste Kategorie MG, z. B. MG-ZELLE-0001.
 */
import type { Area } from './areas';
import type { SimSettings } from './simulation/flow';
import type { ProcessDef } from './simulation/process';

import type { PortDef, PortDir, V3 } from './ports';
import type { Rule } from './rules';
import { genExtraPrice, genNames, genOf, lineNames, type AssetGen, type ItemGen } from './generators';
import { evalFormula, type PaNames } from './generators/pa';
import type { PaDef } from './generators/pa';

export const GROUP_CATEGORY = 'MG';

/** Kategorie, z. B. FT = Fördertechnik. Im Admin erweiterbar. */
export interface Category {
  code: string;        // 2–4 Großbuchstaben, Teil der Asset-ID
  name: string;
  sort: number;
  /** 0.474: Farbe der Kategorie in der Maschinen-Auswahl (#rrggbb), leer = Standard */
  color?: string;
}

/** Maschinenart innerhalb einer Kategorie, z. B. HM/PS = Profilspaner (im Code „Typ“). */
export interface AssetType {
  id: string;          // `${category}-${code}`
  category: string;
  code: string;        // 1–6 Großbuchstaben/Ziffern, Teil der Asset-ID
  name: string;
  /**
   * 0.087: NGO-Vorlage dieser Maschinenart (z. B. alle VZO). Jede Maschine der Art bekommt daraus
   * ihre Einträge (Asset.ngoIds/ngoChoices/ngoDefaults); fehlt = noch keine Vorlage.
   */
  ngos?: Ngo[];
}

/**
 * 0.090: NGO-Vorlage mit eigenem Namen, z. B. „VZO“ (Basti: nicht an die Maschinenart gebunden).
 * Passende Maschinen = Maschinenname enthält den Vorlagennamen; zugeordnet wird per Matrix
 * (Asset.ngoTemplate).
 */
export interface NgoTemplate {
  id: string;
  name: string;
  ngos: Ngo[];
}

/** Maschinen, deren Name den Vorlagennamen enthält (Groß-/Kleinschreibung egal) */
export const nameMatches = (tplName: string, machineName: string): boolean =>
  !!tplName.trim() && machineName.toLowerCase().includes(tplName.trim().toLowerCase());

/** Vorlage, die am besten zum Maschinennamen passt (längster passender Vorlagenname) */
export function bestTemplate(machineName: string, templates: NgoTemplate[]): NgoTemplate | undefined {
  return templates.filter((t) => nameMatches(t.name, machineName)).sort((x, y) => y.name.trim().length - x.name.trim().length)[0];
}

/** 0.129: Werte der Infofelder (Schlüssel = FieldDef.key) */
export type InfoValues = Record<string, string | number>;

/** Zusätzliches Infofeld (Gewicht, Schmierstellen …). Im Admin erweiterbar. */
export interface FieldDef {
  key: string;
  label: string;
  type: 'number' | 'text';
  unit?: string;
  sort: number;
  /**
   * 0.130: Wert gilt je Stück; Stückzahl = dieses andere Zahl-Infofeld (Schlüssel), z. B. Motorleistung je „Anzahl Motoren“.
   * In der technischen Liste: Anzahl × je Stück = gesamt.
   */
  per?: string;
}

/**
 * NGO = nicht grafische Option, z. B. „Motoren“ mit ihren Einträgen.
 * Seit 0.087 gehört jede NGO zur NGO-Vorlage einer Maschinenart (AssetType.ngos), vorher gab es
 * eine globale Liste (Collection ngos, nur noch als Sicherung). Beim Asset wird festgelegt, welche
 * Einträge dort angeboten werden und welcher Standard ist; im Konfigurator wird daraus gewählt.
 */
export type Ngo =
  | { id: string; name: string; kind: 'choice'; choices: NgoChoice[]; /** 0.435 (Basti): mehrere Bausteine dieser Überschrift gleichzeitig wählbar (Haken statt Auswahl) */ multi?: boolean; /** 0.437 (Basti): bei „mehrere wählbar“ muss mindestens einer gewählt sein */ required?: boolean; /** 0.440 (Basti): nur in der Kopie einer Position – Überschrift ist vorkonfiguriert und gesperrt (Standard gilt fest) */ locked?: boolean }
  | { id: string; name: string; kind: 'bool'; /** 0.250: Kurzzeichen der Option, z. B. „Me“ → Me1, Me2 … in der Anlage */ kurz?: string; surcharge: number; /** 0.205: Preisformel (Vorrang vor surcharge, wenn sie bei der Maschine aufgeht) */ surchargeF?: string; /** 0.129: Infowerte bei „Ja“ (Schlüssel = FieldDef.key), kommen in die technischen Listen */ fields?: InfoValues }
  | { id: string; name: string; kind: 'number'; /** 0.250: Kurzzeichen (zählt, sobald die Zahl > 0 ist) */ kurz?: string; unit?: string; unitPrice: number; min?: number; max?: number; default?: number };

/** 0.435: string[] = gewählte Bausteine einer Überschrift mit „mehrere wählbar“ */
export type NgoValue = string | boolean | number | string[];

/**
 * Ein Eintrag einer Auswahlliste. `id` bleibt stabil, auch wenn die Bezeichnung geändert wird.
 * Gleiche Bezeichnung darf mehrfach vorkommen (z. B. gleicher Motor mit anderem Preis je Maschine).
 */
export interface NgoChoice {
  id?: string;
  /** Bezeichnung, kommt ins Angebot; darf Zeilenumbrüche enthalten */
  label: string;
  surcharge: number;
  /**
   * 0.205 Preisformel mit den Variablen der Maschine (z. B. „Anzahl Rollen * 300“); hat Vorrang vor surcharge,
   * solange sie bei der Maschine ausgerechnet werden kann, sonst gilt surcharge (meist 0).
   */
  surchargeF?: string;
  /** Nur zur Info im Admin (z. B. „für Maschine A, mit Anbauteilen“) – kommt NIE ins Angebot */
  info?: string;
  /** 0.443 (Basti): Text fürs Angebot – wenn gefüllt, steht er im Angebot statt der Bezeichnung */
  offerText?: string;
  /** 0.250 (Basti): Kurzzeichen dieses Bausteins, z. B. „Me“ für Höhenüberwachung → Me1, Me2 … in der Anlage */
  kurz?: string;
  /** 0.129: Infowerte dieses Eintrags (z. B. Motorleistung 5,5 kW), Schlüssel = FieldDef.key; kommen in die technischen Listen des Angebots */
  fields?: InfoValues;
  /** 0.087: Standard-Haken in der NGO-Vorlage der Maschinenart (gilt, wenn die Maschine keinen eigenen Standard hat) */
  isDefault?: boolean;
}

/** Erste Zeile einer mehrzeiligen Bezeichnung (für kurze Anzeigen) */
export const firstLine = (s: string): string => s.split(/\r?\n/).find((l) => l.trim())?.trim() ?? '';

/** Stabiler Schlüssel eines Eintrags (ältere Einträge ohne id nutzen die Bezeichnung). */
export const choiceKey = (c: NgoChoice): string => c.id ?? c.label;

export interface Component { assetId: string; qty: number }

/** Außenmaße in mm: Länge = y (Förderrichtung), Breite = x, Höhe = z. */
export interface Dims { laenge: number; breite: number; hoehe: number }

/** Benanntes Koordinatensystem aus der STEP-Datei (für spätere Andockpunkte). */
/**
 * Nullpunkt (Einfügepunkt) eines Assets.
 *  - ins:         Koordinatensystem „ksy-fliencky“ aus Solid Edge (GLB oder STEP, Lage und Ausrichtung; Kennung „ins“ nur intern).
 *                 0.390: Modelle von vorher (ohne ModelRef.zeroKs) nehmen weiter „Basis“.
 *  - unten-mitte: Mitte der Unterkante der Außenmaße
 *  - unten-ecke:  Ecke unten bei kleinstem X und Y
 *  - cad:         Ursprung aus Solid Edge
 * Danach Verschiebung (mm, in den Achsen des Assets) und Drehung um die Hochachse.
 */
export type OriginPreset = 'ins' | 'unten-mitte' | 'ya-mitte' | 'ye-mitte' | 'unten-ecke' | 'cad';
export interface OriginDef {
  preset: OriginPreset;
  offset: [number, number, number];
  rotZ: 0 | 90 | 180 | 270;
  /** Ausrichtung des Modells (Drehmatrix 3×3, zeilenweise), wird vor allem anderen angewendet; fehlt = unverändert */
  align?: number[];
}
export const ORIGIN_PRESETS: { id: OriginPreset; label: string }[] = [
  { id: 'ins', label: 'Koordinatensystem „ksy-flincky“ aus Solid Edge' },
  { id: 'unten-mitte', label: 'Unten Mitte' },
  { id: 'ya-mitte', label: 'Auslaufkante (YA) unten Mitte' },
  { id: 'ye-mitte', label: 'Einlaufkante (YE) unten Mitte' },
  { id: 'unten-ecke', label: 'Unten Ecke (kleinstes X und Y)' },
  { id: 'cad', label: 'Ursprung aus Solid Edge' },
];
/** Name des Nullpunkt-Koordinatensystems in Solid Edge (Groß-/Kleinschreibung egal). Achsen: Z oben, Y = Förderrichtung. */
export const BASIS_FRAME = 'Basis';
export const isBasisFrame = (name: string) => name.trim().toLowerCase() === BASIS_FRAME.toLowerCase();
/**
 * 0.390 (Basti): neues Nullpunkt-Koordinatensystem aus Solid Edge. Groß-/Kleinschreibung egal; Zusätze, die
 * Exporte anhängen (z. B. „ksy-fliencky_1“, „ksy-fliencky:1“), werden ignoriert.
 */
export const ZERO_FRAME = 'ksy-flincky';
/**
 * Fix 0.396 (Basti): Basti: richtiger Name „ksy-flincky“; ältere Schreibweisen „ksy-flienky“/„ksy-fliencky“ gelten weiter.
 * Nur der Name selbst (evtl. mit Zähler wie „:1“ oder „-2“), nicht z. B. ein Bauteil „ksy-flienky test“.
 */
export const isZeroFrame = (name: string) => /^ksy-flie?nc?ky(?:[-:.#]?\d+)?$/.test(name.trim().toLowerCase().replace(/[\s_]+/g, '-'));
/** Nullpunkt-Koordinatensystem eines Modells: ab 0.390 (zeroKs) „ksy-fliencky“, ältere Modelle „Basis“ */
export const zeroFrameOf = (frames?: ModelFrame[], zeroKs?: boolean) => frames?.find((f) => (zeroKs ? isZeroFrame(f.name) : isBasisFrame(f.name)));

export interface ModelFrame { name: string; origin: [number, number, number]; z: [number, number, number]; x: [number, number, number] }

/**
 * 0.113 Baustein der Bibliothek (Admin „Bausteine“): ein hochgeladenes 3D-Teil, z. B. ein Motor,
 * das in eigenen PA als Element eingesetzt wird. Ein neues Modell ersetzt das alte (alle PA nehmen das neue).
 */
export interface Part {
  /** z. B. BS-mh3k2a */
  id: string;
  name: string;
  /** frei, z. B. „Antriebe“ – zum Sortieren und Filtern */
  group?: string;
  model?: ModelRef;
  /** 0.114: selbst gebaut aus Elementen (Quader, Zylinder …) mit festen Maßen statt eines hochgeladenen Modells */
  build?: PartBuild;
  createdAt: number;
  updatedAt: number;
}
export interface PartBuild {
  /** Elemente wie in einer PA, ohne Variablen und Optionen */
  def: PaDef;
  /** Außenmaße (beim Speichern ausgerechnet) */
  measured: Dims;
  previewPath?: string;
}
/** 0.114: Außenmaße eines Bausteins (hochgeladen oder selbst gebaut) */
export const partDims = (p: Part): Dims | undefined => p.build?.measured ?? p.model?.measured;
export const partPreview = (p: Part): string | undefined => (p.build ? p.build.previewPath : p.model?.previewPath);
/** 0.114: Bausteine, die einen Baustein selbst enthalten (direkt) */
export const partsUsingPart = (parts: Part[], id: string): Part[] =>
  parts.filter((p) => p.id !== id && p.build?.def.elements.some((e) => e.shape === 'baustein' && e.part?.id === id));

/**
 * Verweis auf ein 3D-Modell (Chunks in der Datenbank bzw. im Blob-Lager, siehe data/model-storage.ts).
 * Ablage: assets/<ASSET-ID>/<version>/modell.glb (+ original.step, vorschau.png)
 * Das GLB folgt der glTF-Norm (Meter, Y oben); die App rechnet in mm mit Z oben um.
 */
/** 0.271: hochgeladenes PDF (Datei in modelFiles, wie die 3D-Modelle) */
export interface PdfRef {
  path: string;
  fileName: string;
  sizeBytes: number;
  storedBytes: number;
  uploadedAt: number;
}

/** 0.272: alle Planungs-PDFs eines Assets (auch das einzelne aus 0.271) */
/** 0.293 (Basti): Bild fürs Angebot (z. B. aus dem Prospekt), verkleinertes JPEG in der Dateiablage */
export interface PhotoRef { path: string; fileName: string; sizeBytes: number; uploadedAt: number }

/** 0.304 (Basti): Produktdatenblatt je Asset – PDF oder Bild (JPG/PNG/WebP), Datei in modelFiles */
export interface SheetRef { path: string; fileName: string; mime: string; sizeBytes: number; storedBytes: number; uploadedAt: number }
/**
 * 0.304 (Basti): Animations-Clip je Asset – entweder hochgeladenes Video (MP4/WebM, Datei in modelFiles)
 * oder ein Link (z. B. YouTube), der nichts vom Gratis-Speicher braucht.
 */
export interface ClipRef { title: string; uploadedAt: number; path?: string; mime?: string; sizeBytes?: number; storedBytes?: number; url?: string }
/** 0.304: hat das Asset Infos für die ⓘ-Bubble (Datenblatt oder Clip)? */
export const hasAssetInfo = (a: Pick<Asset, 'sheets' | 'clips'>): boolean => !!(a.sheets?.length || a.clips?.length);

export const assetPdfs = (a: Pick<Asset, 'planPdf' | 'planPdfs'>): PdfRef[] => a.planPdfs ?? (a.planPdf ? [a.planPdf] : []);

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
  /**
   * 0.390: hochgeladen ab 0.390 – Nullpunkt kommt aus „ksy-fliencky“ (fehlt = altes Modell, Nullpunkt aus „Basis“,
   * damit bestehende Assets unverändert bleiben).
   */
  zeroKs?: boolean;
}

/** Art eines Zaunteils (aus dem Namen erkannt, siehe domain/fence.ts) */
export type FenceRole = 'none' | 'std' | 'door' | 'slide' | 'hyd' | 'portal';
export interface AssetFence { kind: FenceRole; width?: number; hinge?: 'L' | 'R' }

export interface Asset {
  id: string;                         // laufende Nummer, z. B. 00001
  category: string;
  type: string;
  name: string;
  /** Kurzzeichen für Anlage, Zeichnung und ID, z. B. ZD → ZD1, ZD2 und HM-ZD-0001 (leer = Typ-Kürzel) */
  kurz?: string;
  /** Werkzeugwechselseite: rechts oder links (fehlt = keine) */
  wwSeite?: WwSeite;
  /**
   * 0.284 (Basti): Zaun-Art – was der Zaun daraus baut: 'std', 'hyd', 'portal', 'door|L', 'door|R', 'slide|L', 'slide|R';
   * 'none' = kein Zaunteil; fehlt = automatisch aus dem Namen. Die Breite kommt immer aus der Zahl im Namen.
   */
  zaunArt?: string;
  /** 0.314 (Basti): Laufweg-Art – Preisteil für Übergänge/Laufwege: 'steg', 'stufe', 'podest', 'gelaender', 'stuetze'; 'none' = keins; fehlt = aus dem Namen */
  laufArt?: string;
  description: string;
  price: number;                      // Eigenpreis in €
  fields: Record<string, string | number>;
  ngoIds: string[];
  /** 0.090: zugeordnete NGO-Vorlage (NgoTemplate.id); ngoIds/ngoChoices beziehen sich auf deren NGO */
  ngoTemplate?: string;
  /**
   * Je Auswahllisten-NGO die bei diesem Asset angebotenen Einträge (Schlüssel, siehe choiceKey).
   * Fehlt der Eintrag, sind alle Einträge der NGO erlaubt.
   */
  ngoChoices?: Record<string, string[]>;
  /** Je Auswahllisten-NGO der Standard-Eintrag bei diesem Asset (fehlt = der erste angebotene) */
  ngoDefaults?: Record<string, string>;
  /**
   * 0.440 (Basti): bei Überschriften „mehrere wählbar“ die Standards dieser Maschine (mehrere möglich, auch leer).
   * Fehlt der Eintrag, gelten die Std.-Haken der Vorlage (dazu ngoDefaults).
   */
  ngoDefaultSets?: Record<string, string[]>;
  /** 0.440 (Basti): gesperrte Überschriften (NGO-ids) – im Konfigurator vorkonfiguriert, Standard gilt fest */
  ngoLocked?: string[];
  /** Außenmaße; ohne Modell wird das Asset als Quader in dieser Größe gezeigt */
  dims?: Dims;
  /** Nullpunkt; fehlt = automatisch (Koordinatensystem „Basis“, sonst unten Mitte) */
  origin?: OriginDef;
  /** Aktuelles 3D-Modell */
  model?: ModelRef;
  /** Frühere Modelle (neueste zuerst) */
  modelHistory?: ModelRef[];
  /** 0.422: zuletzt benutzte Einstellungen des Hüllmodell-Werkzeugs (JSON, Firestore kennt keine verschachtelten Listen) */
  hull?: { settings: string; updatedAt: number };
  /** Nur bei Maschinengruppen: enthaltene Assets oder Gruppen */
  components?: Component[];
  /** Im Admin gesetzte Anschlusspunkte (dazu kommen automatische und die aus Solid Edge) */
  ports?: PortDef[];
  /** Info zu Punkten aus Solid Edge (DOCK…), je Name des Koordinatensystems (0.045) */
  portInfo?: Record<string, string>;
  /** true = keine automatischen Anschlusspunkte (Mitte jeder Seite) */
  noAutoPorts?: boolean;
  /** Einfügepunkt YE von Hand (mm, Asset-Koordinaten); fehlt = Mitte Einlaufseite unten */
  insert?: V3;
  /** Verschiebung des automatischen Einfügepunkts (mm), gilt nur ohne `insert` – passt bei jeder Baulänge */
  insertOffset?: V3;
  /**
   * 0.254 (Basti): Verschiebung der automatischen Punkte (Mitte jeder Seite) je Seite, mm in Asset-Koordinaten –
   * gesetzt per Ziehen im 3D des Admins; gilt ab der Seitenmitte und passt so bei jeder Baulänge.
   */
  autoOffsets?: Partial<Record<PortDir, V3>>;
  /** Regelwerk: was darf in welcher Richtung an diese Maschine (Umkehrung gilt automatisch) */
  rules?: Rule[];
  /** 0.102: parametrisches Bauteil – das 3D baut ein Generator (Familie, Grenzen, Preise); fehlt = 3D-Modell bzw. Quader */
  gen?: AssetGen;
  /** 0.144 Animation: Bearbeitung des Stamms in dieser Maschine (Hauptmaschinen), siehe domain/simulation/process.ts */
  process?: ProcessDef;
  /** @deprecated 0.341/0.342 „Stammlage quer/Höhe“ – seit 0.350 ohne Wirkung; steht nur noch hier, damit alte Werte beim Speichern gelöscht werden */
  logX?: number;
  /** @deprecated siehe logX */
  logZ?: number;
  /** 0.271 (Basti): PDF mit Planungs-Infos – wird im Fenster „Einstellungen“ unter der 3D-Vorschau gezeigt */
  planPdf?: PdfRef;
  /** 0.272 (Basti): mehrere PDFs mit Planungs-Infos (ersetzt planPdf; das alte Feld wird beim nächsten Ändern übernommen) */
  planPdfs?: PdfRef[];
  /** 0.293 (Basti): Bild fürs Angebot (Prospekt) – im Angebot statt des 3D-Bildes; fehlt = 3D-Bild */
  photo?: PhotoRef;
  /** 0.304 (Basti): Produktdatenblätter (PDF/Bild) – im Konfigurator über die ⓘ-Bubble über der Maschine abrufbar */
  sheets?: SheetRef[];
  /** 0.304 (Basti): Animations-Clips (Video oder Link) – ebenfalls über die ⓘ-Bubble */
  clips?: ClipRef[];
  /** Rundlauf (Basti 01.12.2026): Förderer – Förderart längs/quer und Tempo m/min (Vorschlag, je Anlage änderbar) */
  conveyor?: import('./loop').Conveyor;
  /** 0.236 (Basti): true = inaktiv – im Konfigurator nirgends mehr angeboten (Leiste, ⊕, Vorschläge, Tauschen); bereits verbaute bleiben */
  inactive?: boolean;
  /**
   * Maschinencode: Bausteine der Code-Regel dieses Assets. Seit 0.440 im Asset-Dokument gespeichert (Reiter „Maschinencode“);
   * fehlt sie, gilt eine alte gemeinsame Vorlage aus settings/codeTemplates (withCodeParts). [] = keine Regel (nur Kurzzeichen).
   * Wird mit der Anlage eingefroren (0.400), damit fertige Codes bleiben.
   */
  codeParts?: import('./machine-code').CodePart[];
  createdAt: number;
  updatedAt: number;
}

export type WwSeite = 'WWR' | 'WWL';
export const WW_SEITEN: { id: WwSeite; label: string }[] = [
  { id: 'WWR', label: 'WWR (rechts)' },
  { id: 'WWL', label: 'WWL (links)' },
];
export const asWwSeite = (v: unknown): WwSeite | undefined => (v === 'WWR' || v === 'WWL' ? v : undefined);

/** Anzeigename mit Werkzeugwechselseite, z. B. „VM10 · WWR“ */
export const displayName = (a: Pick<Asset, 'name' | 'wwSeite'>): string => (a.wwSeite ? `${a.name} · ${a.wwSeite}` : a.name);

/** Laufende Nummer: global über alle Maschinen und Gruppen, 5-stellig, ab 00001. Zugleich der Speicher-Schlüssel. */
export const formatAssetNr = (n: number): string => String(n).padStart(5, '0');

/**
 * Angezeigte ID: Nummer-Kurzzeichen-Maschinenname-Werkzeugwechselseite, leere Teile entfallen,
 * z. B. 00001-ZD-VM10-WWR. Eindeutig ist sie durch die Nummer.
 */
export function kennung(a: Pick<Asset, 'id' | 'kurz' | 'type' | 'name' | 'wwSeite'>): string {
  return [a.id, (a.kurz ?? '').trim() || a.type, a.name.trim(), a.wwSeite].filter(Boolean).join('-');
}

/** 0.236: aktiv = wird im Konfigurator angeboten (fehlt = aktiv) */
export const isActive = (a: Pick<Asset, 'inactive'>) => !a.inactive;
export const isGroup = (a: Pick<Asset, 'category'>) => a.category === GROUP_CATEGORY;

/** Kürzel: 1–6 Buchstaben oder Ziffern, Groß-/Kleinschreibung frei (z. B. „Ar“, „ZV“). Ab 0.104. */
export const CODE_PATTERN = /^[A-Za-z0-9]{1,6}$/;

/** Entfernt nur Leer- und Sonderzeichen, die Schreibweise bleibt wie eingegeben. */
export function normalizeCode(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '');
}

/** Gleiches Kürzel ohne Rücksicht auf Groß-/Kleinschreibung („Ar“ = „AR“), damit keine Verwechslungen entstehen. */
export const sameCode = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();


/** Grundpreis inkl. aller enthaltenen Komponenten (rekursiv). */
export function basePrice(asset: Asset, byId: Map<string, Asset>, seen = new Set<string>()): number {
  if (seen.has(asset.id)) return 0; // Schutz gegen Kreise
  seen.add(asset.id);
  let sum = asset.price || 0;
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

/** Was eine Maschine (oder eine platzierte Kopie) an NGO anbietet */
export type NgoOwner = Pick<Asset, 'ngoIds' | 'ngoChoices' | 'ngoDefaults' | 'ngoDefaultSets' | 'ngoLocked'>;

/** Einträge einer Auswahlliste, die bei diesem Asset angeboten werden. */
export function allowedChoices(ngo: Extract<Ngo, { kind: 'choice' }>, asset?: Pick<Asset, 'ngoChoices'>): NgoChoice[] {
  const allowed = asset?.ngoChoices?.[ngo.id];
  if (!allowed) return ngo.choices;
  const set = new Set(allowed);
  // Globale Liste: neue Einträge erscheinen nicht automatisch bei jeder Maschine
  return ngo.choices.filter((c) => set.has(choiceKey(c)));
}

export function findChoice(ngo: Extract<Ngo, { kind: 'choice' }>, value: unknown): NgoChoice | undefined {
  return ngo.choices.find((c) => choiceKey(c) === value) ?? ngo.choices.find((c) => c.label === value);
}

type NgoAsset = Pick<Asset, 'ngoChoices' | 'ngoDefaults' | 'ngoDefaultSets' | 'ngoLocked'>;

/** 0.440: Überschrift gesperrt (vorkonfiguriert)? – in der Kopie einer Position oder bei der Maschine */
export function ngoIsLocked(ngo: Ngo, asset?: Pick<Asset, 'ngoLocked'>): boolean {
  return ngo.kind === 'choice' && (!!ngo.locked || !!asset?.ngoLocked?.includes(ngo.id));
}


/** Standard-Eintrag bei diesem Asset: beim Asset gewählt, sonst der erste angebotene. */
export function defaultChoice(ngo: Extract<Ngo, { kind: 'choice' }>, asset?: NgoAsset): NgoChoice | undefined {
  const allowed = allowedChoices(ngo, asset);
  const own = asset?.ngoDefaults?.[ngo.id];
  return (own !== undefined ? allowed.find((c) => choiceKey(c) === own) : undefined)
    ?? allowed.find((c) => c.isDefault)
    ?? allowed[0];
}

export function defaultNgoValue(ngo: Ngo, asset?: NgoAsset): NgoValue {
  if (ngo.kind === 'choice' && ngo.multi) return defaultChoices(ngo, asset).map(choiceKey);
  if (ngo.kind === 'choice') { const c = defaultChoice(ngo, asset); return c ? choiceKey(c) : ''; }
  if (ngo.kind === 'bool') return false;
  return ngo.default ?? ngo.min ?? 0;
}

/**
 * 0.435: Standard bei „mehrere wählbar“: alle Bausteine mit Std.-Haken der Vorlage, dazu der Standard der Maschine.
 * Darf leer sein (nichts gewählt).
 */
export function defaultChoices(ngo: Extract<Ngo, { kind: 'choice' }>, asset?: NgoAsset): NgoChoice[] {
  // 0.440: eigene Standards der Maschine (mehrere) ersetzen die der Vorlage
  const set = asset?.ngoDefaultSets?.[ngo.id];
  if (set) return allowedChoices(ngo, asset).filter((c) => set.includes(choiceKey(c)));
  const own = asset?.ngoDefaults?.[ngo.id];
  return allowedChoices(ngo, asset).filter((c) => c.isDefault || (own !== undefined && choiceKey(c) === own));
}

/**
 * 0.435: alle gewählten Bausteine einer Überschrift (Reihenfolge wie in der Vorlage).
 * Einzelauswahl = höchstens einer (wie selectedChoice); „mehrere wählbar“ = die angehakten, ohne Wert der Standard.
 * Ein einzelner Wert (Überschrift war vorher Einzelauswahl) zählt als dieser eine Baustein.
 */
export function selectedChoices(ngo: Extract<Ngo, { kind: 'choice' }>, value: unknown, asset?: NgoAsset): NgoChoice[] {
  if (!ngo.multi) { const c = selectedChoice(ngo, Array.isArray(value) ? value[0] : value, asset); return c ? [c] : []; }
  // 0.440: gesperrt = immer die Standards (vorkonfiguriert)
  if (ngoIsLocked(ngo, asset)) return defaultChoices(ngo, asset);
  if (value === undefined || value === null || value === '') return defaultChoices(ngo, asset);
  const keys = Array.isArray(value) ? value : [value];
  const picked = new Set(keys.map((k) => findChoice(ngo, k)).filter(Boolean));
  return allowedChoices(ngo, asset).filter((c) => picked.has(c));
}

/** Gewählter Eintrag; nicht (mehr) angebotene Auswahl zählt wie der Standard. */
export function selectedChoice(ngo: Extract<Ngo, { kind: 'choice' }>, value: unknown, asset?: NgoAsset): NgoChoice | undefined {
  if (ngo.multi) return selectedChoices(ngo, value, asset)[0];
  if (ngoIsLocked(ngo, asset)) return defaultChoice(ngo, asset);
  const c = value === undefined ? undefined : findChoice(ngo, Array.isArray(value) ? value[0] : value);
  return c && allowedChoices(ngo, asset).includes(c) ? c : defaultChoice(ngo, asset);
}

/** Aufpreis einer gewählten Option. */
export function ngoSurcharge(ngo: Ngo, value: NgoValue | undefined, asset?: NgoAsset, names?: PaNames): number {
  const v = value ?? defaultNgoValue(ngo, asset);
  if (ngo.kind === 'choice') return selectedChoices(ngo, v, asset).reduce((s, c) => s + ngoPrice(c, names), 0);
  if (ngo.kind === 'bool') return v === true ? ngoPrice(ngo, names) : 0;
  return (Number(v) || 0) * ngo.unitPrice;
}

/**
 * 0.205 Preis eines NGO-Eintrags: Formel (mit den Werten der Maschine), sonst fester Preis.
 * Formel nicht ausrechenbar (Variable fehlt bei dieser Maschine, Tippfehler) = fester Preis.
 */
export function ngoPrice(x: { surcharge: number; surchargeF?: string }, names?: PaNames): number {
  if (x.surchargeF?.trim()) {
    const r = evalFormula(x.surchargeF, names ?? {});
    if (Number.isFinite(r)) return Math.round(r * 100) / 100 + 0;
  }
  return Number(x.surcharge) || 0;
}

/** 0.205 Preis-Feld im Admin: Zahl = fester Preis, sonst Formel (fester Preis dann 0) */
export function readNgoPrice(raw: string): { surcharge: number; surchargeF?: string } {
  const t = raw.trim();
  if (t === '') return { surcharge: 0 };
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? { surcharge: n } : { surcharge: 0, surchargeF: t };
}
/** 0.205 Wert fürs Preis-Feld im Admin (Formel oder Zahl) */
export const ngoPriceInput = (x?: { surcharge?: number; surchargeF?: string }): string =>
  x?.surchargeF?.trim() ? x.surchargeF : String(x?.surcharge ?? 0);
/** 0.205 Kurzanzeige: Formel oder Euro */
export const ngoPriceText = (x: { surcharge?: number; surchargeF?: string }): string =>
  x.surchargeF?.trim() ? `ƒ ${x.surchargeF}` : formatEuro(x.surcharge || 0);

/** 0.205 Werte nach Name einer Maschine/Position für NGO-Preisformeln (leer ohne parametrisches Bauteil) */
export function itemNames(asset: Asset, item?: Pick<ProjectItem, 'gen'>): PaNames {
  const g = genOf(asset, item);
  // 0.253: auch normale Maschinen (NA) kennen die Linienwerte (Min Holz, Max Holz, Geschwindigkeit)
  return g ? genNames(g.cfg, g.values) : lineNames();
}

/**
 * NGO, die eine Maschine bzw. eine Position anbietet: die Liste (nach id) und wer festlegt,
 * welche Einträge angeboten werden und was Standard ist (Maschine im Katalog oder Kopie in der Anlage).
 */
export interface NgoSet { ngos: Map<string, Ngo>; owner: NgoOwner }

/** Maschinenart eines Assets */
export const typeOf = (a: Pick<Asset, 'category' | 'type'>, types: AssetType[]): AssetType | undefined =>
  types.find((t) => t.id === `${a.category}-${a.type}`);

/** Katalogteile, aus denen die NGO einer Maschine kommen */
export interface NgoSource { types: AssetType[]; ngos?: Ngo[]; ngoTemplates?: NgoTemplate[] }

/**
 * NGO einer Maschine: aus ihrer NGO-Vorlage (0.090). Ältere Stände: Vorlage der Maschinenart (0.087–0.089),
 * davor die globale Liste.
 */
export function assetNgos(a: Pick<Asset, 'category' | 'type' | 'ngoTemplate'>, c: NgoSource): Ngo[] {
  if (a.ngoTemplate) return c.ngoTemplates?.find((t) => t.id === a.ngoTemplate)?.ngos ?? [];
  if (!c.types.some((t) => t.ngos)) return c.ngos ?? [];
  return typeOf(a, c.types)?.ngos ?? [];
}

/** 0.087: Zuweisung „ganze Vorlage“: alle NGO-Arten mit allen Einträgen, Standard = Standard-Haken der Vorlage */
export function templateAssignment(ngos: Ngo[]): Required<NgoOwner> {
  const ngoChoices: Record<string, string[]> = {};
  const ngoDefaults: Record<string, string> = {};
  for (const n of ngos) {
    if (n.kind !== 'choice') continue;
    ngoChoices[n.id] = n.choices.map(choiceKey);
    const d = n.choices.find((c) => c.isDefault);
    if (d) ngoDefaults[n.id] = choiceKey(d);
  }
  return { ngoIds: ngos.map((n) => n.id), ngoChoices, ngoDefaults, ngoDefaultSets: {}, ngoLocked: [] };
}

/** NGO eines Assets laut Katalog */
export const catalogNgoSet = (a: Asset, c: NgoSource): NgoSet => {
  const tpl = assetNgos(a, c);
  return { ngos: new Map(tpl.map((n) => [n.id, n])), owner: { ...a, ngoIds: ngoOrder(a.ngoIds, tpl) } };
};

/** 0.445 (Basti): NGO immer in der Reihenfolge der Vorlage (nicht in der Reihenfolge des Zuordnens); Unbekannte hinten */
export function ngoOrder(ids: string[], tpl: Pick<Ngo, 'id'>[]): string[] {
  const at = new Map(tpl.map((n, i) => [n.id, i]));
  return ids.map((id, i) => ({ id, i, k: at.get(id) ?? tpl.length + i })).sort((x, y) => x.k - y.k || x.i - y.i).map((x) => x.id);
}

/**
 * 0.087: Kopie der NGO einer Maschine für eine platzierte Position.
 * Nur die bei der Maschine angebotenen Einträge, mit Preisen und Texten von jetzt; je Position änderbar.
 */
export interface ItemNgo {
  ngos: Ngo[];
  /** Standard je Auswahl-NGO (Schlüssel des Eintrags) */
  defaults: Record<string, string>;
  /** Zeitpunkt der Kopie */
  at: number;
  /**
   * Maschinencode „-S“ (Sonderausführung): ursprüngliche Bezeichnung je von Hand umbenanntem Baustein
   * (Schlüssel „<NGO>|<Baustein>“, siehe ngoOrigKey) – fehlt = nichts umbenannt
   */
  orig?: Record<string, string>;
}

/** Schlüssel eines Bausteins in ItemNgo.orig */
export const ngoOrigKey = (ngoId: string, choice: string) => `${ngoId}|${choice}`;

export function snapshotNgos(a: Asset, c: NgoSource): ItemNgo {
  const set = catalogNgoSet(a, c);
  const ngos: Ngo[] = [];
  const defaults: Record<string, string> = {};
  for (const id of set.owner.ngoIds) {
    let n = set.ngos.get(id);
    if (!n) continue;
    if (n.kind === 'choice') {
      const choices = allowedChoices(n, a).map((ch) => ({ ...ch, id: choiceKey(ch) }));
      if (!choices.length) continue;
      // 0.440: gesperrt bei der Maschine → Kopie merkt sich die Sperre
      if (a.ngoLocked?.includes(id)) n = { ...n, locked: true };
      else if (n.locked) { const { locked: _l, ...rest } = n; n = rest; }
      if (n.multi) {
        // 0.435: mehrere wählbar – Standard steckt in den Haken der Kopie
        const std = new Set(defaultChoices(n, a).map(choiceKey));
        ngos.push({ ...n, choices: choices.map(({ isDefault: _d, ...rest }) => (std.has(rest.id) ? { ...rest, isDefault: true } : rest)) });
        continue;
      }
      const std = defaultChoice(n, a);
      if (std) defaults[id] = choiceKey(std);
      ngos.push({ ...n, choices: choices.map(({ isDefault: _d, ...rest }) => rest) });
    } else ngos.push({ ...n });
  }
  return JSON.parse(JSON.stringify({ ngos, defaults, at: Date.now() })) as ItemNgo;
}

/** NGO einer Position: eigene Kopie (0.087), sonst wie die Maschine im Katalog (ältere Positionen) */
export function itemNgoSet(it: Pick<ProjectItem, 'ngo'>, a: Asset, c: NgoSource): NgoSet {
  if (!it.ngo) return catalogNgoSet(a, c);
  // 0.445: auch ältere Kopien in der Reihenfolge der Vorlage – Überschriften und Bausteine
  const tpl = assetNgos(a, c);
  const live = new Map(tpl.map((n) => [n.id, n]));
  const sorted = (n: Ngo): Ngo => {
    const l = live.get(n.id);
    if (n.kind !== 'choice' || l?.kind !== 'choice') return n;
    const ids = ngoOrder(n.choices.map(choiceKey), l.choices.map((ch) => ({ id: choiceKey(ch) })));
    const byKey = new Map(n.choices.map((ch) => [choiceKey(ch), ch]));
    return { ...n, choices: ids.map((k) => byKey.get(k)!) };
  };
  return {
    ngos: new Map(it.ngo.ngos.map((n) => [n.id, sorted(n)])),
    owner: { ngoIds: ngoOrder(it.ngo.ngos.map((n) => n.id), tpl), ngoDefaults: it.ngo.defaults },
  };
}

/**
 * 0.102: Preis der Maschine selbst: Grundpreis, bei parametrischen Bauteilen dazu die Preisbausteine
 * (z. B. je Rolle, je Antrieb) mit den Maßen der Position (ohne Position: Standardmaße).
 */
export function machinePrice(asset: Asset, byId: Map<string, Asset>, item?: Pick<ProjectItem, 'gen'>): number {
  const g = genOf(asset, item);
  return basePrice(asset, byId) + (g ? genExtraPrice(g.cfg, g.values, { wwSeite: asset.wwSeite }) : 0);
}

/** Preis einer Position im Konfigurator: Maschinenpreis (siehe machinePrice) + gewählte NGO-Aufpreise. */
export function itemPrice(asset: Asset, selections: Record<string, NgoValue>, byId: Map<string, Asset>, set: NgoSet, item?: Pick<ProjectItem, 'gen'>): number {
  let sum = machinePrice(asset, byId, item);
  const names = itemNames(asset, item);
  for (const id of set.owner.ngoIds) {
    const ngo = set.ngos.get(id);
    if (ngo) sum += ngoSurcharge(ngo, selections[id], set.owner, names);
  }
  return sum;
}

export function formatEuro(n: number): string {
  return n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

/** Startwerte, die beim ersten Öffnen des Admin-Bereichs angelegt werden. */
export const DEFAULT_CATEGORIES: Category[] = [
  { code: 'HM', name: 'Hauptmaschinen', sort: 10 },
  { code: 'ZV', name: 'Zuführvorrichtung', sort: 20 },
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
  /** 0.087: Kopie der NGO beim Platzieren (Einträge, Preise, Standard), je Position änderbar; fehlt = wie im Katalog */
  ngo?: ItemNgo;
  /** Lage in der Anlage (fehlt = wird beim ersten Anzeigen hinter das letzte Element gesetzt) */
  place?: Placement;
  /**
   * Vorgänger in der Kette (0.041): uid des Elements, an dem dieses hängt; null = erstes Element.
   * Fehlt = das Element davor in der Positionsliste (ältere Anlagen).
   */
  parent?: string | null;
  /** Anschlusspunkt des Vorgängers, an dem es hängt (Name, z. B. „Vorne“); fehlt = der nächstgelegene */
  parentPort?: string;
  /** Positionsnummer von Hand (0.044), z. B. „100“; fehlt = automatisch 010, 020 … (siehe domain/positions.ts) */
  pos?: string;
  /** 0.120: Kurzzeichen von Hand, z. B. „Ar7“; fehlt = automatisch (Vorsilbe + laufende Nummer, siehe domain/placement.ts) */
  tag?: string;
  /**
   * 0.250: Kurzzeichen von Hand je Option (GO/NGO) dieser Position, Schlüssel siehe domain/option-tags.ts
   * („go:<Variable>“ bzw. „ngo:<NGO>“); fehlt = automatisch (Kurzzeichen der Option + laufende Nummer)
   */
  optTags?: Record<string, string>;
  /** Bereich (0.046): id aus `Project.areas`; fehlt = Bereich der Position davor (siehe domain/areas.ts) */
  area?: string;
  /**
   * 0.145 Animation: Bearbeitung des Stamms nur in dieser Anlage (Funktionen + Maße); fehlt = wie im Katalog (Asset.process).
   * `{ steps: [] }` = bewusst keine Bearbeitung.
   */
  process?: ProcessDef;
  /** Rundlauf (Basti 02.12.2026): Bearbeitung im 2., 3. … Durchgang des Fahrwegs (Schlüssel = Nummer des Durchgangs); fehlt = nichts */
  passProcess?: Record<string, ProcessDef>;
  /** Rundlauf (Basti 02.12.2026): Querförderer – Stelle, an der der Stamm quer abgezogen/eingeschoben wird, versetzt in Stammrichtung (mm); fehlt = Mitte */
  xferShift?: number;
  /** 0.367 (Basti): Rundlauf – Stammhöhe auf diesem Förderer versetzt (mm, + = höher), per blauer Fläche gezogen */
  zShift?: number;
  /**
   * Erstes Element (ohne Vorgänger) entsperrt (0.051): true = frei verschiebbar per Werte oder Ziehen;
   * fehlt = fixiert. Bei allen anderen Elementen ohne Bedeutung.
   */
  free?: boolean;
  /**
   * 0.098 (Basti): alle anderen Elemente sind standardmäßig lose; true = fixiert (nicht ziehen, Werte gesperrt,
   * nicht drehen). Wandert mit, wenn sein Vorgänger verschoben wird. Beim ersten Element ohne Bedeutung (dort gilt `free`).
   */
  fixed?: boolean;
  /** 0.071: in der Positionsliste ausgeschaltet – in 3D ausgeblendet, bleibt aber in der Anlage (und im Angebot) */
  off?: boolean;
  /** 0.273: im 3D gläsern (durchsichtig), z. B. Schutzzaun – damit man in der Animation hineinsieht; siehe domain/glass.ts */
  glass?: boolean;
  /** 0.102: parametrisches Bauteil – Kopie der Einstellungen beim Platzieren und die eingestellten Maße */
  gen?: ItemGen;
  /**
   * 0.251: mit einer Maschinengruppe eingefügt – alle Positionen desselben Einfügens haben dieselbe `run`;
   * damit lässt sich die ganze Gruppe tauschen oder löschen. Sonst ganz normale Einzelmaschine.
   */
  groupRun?: { run: string; group: string; name: string };
  /** 0.356 (Basti): 3D-Modell in X gespiegelt (Teile spiegeln ohne WW-Gegenstück im Katalog), siehe domain/twin.ts */
  flip?: boolean;
  /** 0.356 (Basti): gehört zu einer Spiegel-Variante (Ursprung oder Spiegelung), siehe domain/twin.ts */
  twin?: import('./twin').ItemTwin;
  /**
   * Rundlauf (Basti 01.12.2026): dieses Element ist das letzte des Rückwegs, der Stamm kommt bei Element `loopTo` (uid)
   * wieder in die Linie („Schleife schließen“). Nur eine Angabe – kein Vorgänger, die Kette bleibt ohne Kreis. Siehe domain/loop.ts
   */
  loopTo?: string;
  /** Rundlauf (Basti 02.12.2026): hier geht der Stamm raus (uid, Vorgänger dieses Elements) – von Hand, wenn kein Abzweig erkannt wird */
  loopFrom?: string;
  /** Rundlauf: Förderart/Tempo nur in dieser Anlage; fehlt = wie im Katalog (Asset.conveyor) */
  conveyor?: import('./loop').Conveyor;
}

/** 0.098: ist das Element fixiert? Erstes Element (ohne Vorgänger): fixiert, solange nicht entsperrt; alle anderen: nur wenn fixiert */
export function isItemFixed(it: Pick<ProjectItem, 'free' | 'fixed'>, first: boolean): boolean {
  return first ? !it.free : !!it.fixed;
}

/** Verkaufs-Infos einer Anlage (0.072) – alles frei, nichts Pflicht außer dem Namen der Anlage */
export interface LineInfo {
  /** Werkzeugwechselseite der Linie */
  ww?: 'WWR' | 'WWL';
  layout?: string;
  customer?: string;
  /** Geschwindigkeit in m/min */
  speed?: number;
  /** Linienart, frei als Text */
  kind?: string;
  /** 0.079: größtes / kleinstes Holz in mm */
  woodMax?: number;
  woodMin?: number;
  /** 0.079: größter Durchmesser in mm */
  diaMax?: number;
  /** Oberkante Sägeboden (Z in mm ab Nullpunkt der Anlage; bis 0.308 „Höhe erstes Element“) */
  z?: number;
  /** 0.309 (Basti): Höhe Sägeboden = Dicke der Bodenplatte (fehlt = 50 mm) */
  floorT?: number;
  /** 0.309: war kurz ein festes Feld „Höhe Stahlträger“ – seit 0.310 kommt der Wert aus Bastis eigenem Feld gleichen Namens */
  beamH?: number;
  /** 0.084: Werte der im Admin angelegten Verkaufs-Felder (TSM, TPM, TSE …), Schlüssel = LineFieldDef.key */
  extra?: Record<string, string | number>;
}

/**
 * 0.084 Verkaufs-Info Designer: Art eines Felds.
 * 0.099: 'auto' = wird automatisch aus anderen Feldern zusammengesetzt (Vorlage mit {Variablen}), nicht zum Ausfüllen.
 */
export type LineFieldType = 'text' | 'number' | 'select' | 'auto';
/** 0.084: zusätzliches Feld der Verkaufs-Infos, im Admin gepflegt (Reiter „Verkaufs-Felder“) */
export interface LineFieldDef {
  key: string;
  label: string;
  type: LineFieldType;
  /** nur bei Zahl, z. B. „mm“ */
  unit?: string;
  /** nur bei Dropdown: Auswahlwerte in dieser Reihenfolge */
  options?: string[];
  /** 0.099 nur bei 'auto': Vorlage, z. B. „{Layoutnummer}-V{Version}“ */
  template?: string;
  sort: number;
}
/** 0.084: feste Felder der Verkaufs-Infos (immer da, Reihenfolge wie im Dialog) */
export const FIXED_LINE_FIELDS: { key: string; label: string; short: string; type: LineFieldType; unit?: string }[] = [
  { key: 'name', label: 'Name der Anlage', short: 'Name', type: 'text' },
  { key: 'ww', label: 'Werkzeugwechselseite', short: 'WW-Seite', type: 'select' },
  { key: 'layout', label: 'Layoutnummer', short: 'Layoutnr.', type: 'text' },
  { key: 'customer', label: 'Kunde', short: 'Kunde', type: 'text' },
  { key: 'speed', label: 'Geschwindigkeit', short: 'Geschw.', type: 'number', unit: 'm/min' },
  { key: 'kind', label: 'Linienart', short: 'Linienart', type: 'text' },
  { key: 'woodMax', label: 'Max Holz', short: 'Max Holz', type: 'number', unit: 'mm' },
  { key: 'woodMin', label: 'Min Holz', short: 'Min Holz', type: 'number', unit: 'mm' },
  { key: 'diaMax', label: 'Max Durchmesser', short: 'Max Ø', type: 'number', unit: 'mm' },
  { key: 'z', label: 'Oberkante Sägeboden', short: 'OK Sägeboden', type: 'number', unit: 'mm' },
  { key: 'floorT', label: 'Höhe Sägeboden', short: 'Höhe Sägeboden', type: 'number', unit: 'mm' },
];
/** 0.309 (Basti): frühere Bezeichnungen des Felds 'z' – im Layout gespeichert, gelten nicht mehr (heißt jetzt „Oberkante Sägeboden“) */
export const OLD_Z_LABELS = ['Höhe erstes Element', 'Höhe Sägeboden'];
/** 0.309: Standardwerte der neuen Höhenfelder */
export const FLOOR_T_DEFAULT = 50;
export const BEAM_H_DEFAULT = 240;

/**
 * 0.282 (Basti): Oberkante Sägeboden der Anlage (Z ab Nullpunkt) – darauf steht der Sicherheitszaun.
 * Das feste Feld 'z' (bis 0.308 „Höhe erstes Element“, 0.309 umbenannt in „Oberkante Sägeboden“).
 */
export function sawFloorZ(line: LineInfo | undefined): number {
  return typeof line?.z === 'number' && Number.isFinite(line.z) ? line.z : 0;
}
const posNum = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
/** 0.309 (Basti): Höhe Sägeboden = Dicke der Bodenplatte (Standard 50 mm) */
export const sawFloorT = (line: LineInfo | undefined): number => posNum(line?.floorT, FLOOR_T_DEFAULT);
/** 0.310 (Basti): Name des eigenen Verkaufs-Felds (Dropdown) mit der Höhe Stahlträger */
export const BEAM_FIELD_LABEL = 'Höhe Stahlträger';
const numOf = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  const m = String(v ?? '').replace(/\s/g, '').replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : undefined;
};
/**
 * 0.310 (Basti): Höhe Stahlträger aus dem eigenen Verkaufs-Feld „Höhe Stahlträger“ (Dropdown, z. B. „240“);
 * nicht gewählt = 240 mm.
 */
export function beamHeight(line: LineInfo | undefined, fields: LineFieldDef[] = []): number {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const f = fields.find((x) => norm(x.label) === norm(BEAM_FIELD_LABEL));
  const v = f ? numOf(line?.extra?.[f.key]) : undefined;
  return v !== undefined && v >= 0 ? v : BEAM_H_DEFAULT;
}
/**
 * 0.309 (Basti): Nullpunkt (Z) des ersten Elements = Unterkante Stahlträger
 * = Oberkante Sägeboden − Höhe Stahlträger − Höhe Sägeboden (z. B. 4000 − 240 − 50 = 3710).
 * Ohne Oberkante Sägeboden (leer/0) steht es wie bisher auf 0. `fields` = eigene Verkaufs-Felder (für „Höhe Stahlträger“).
 */
export function machineBaseZ(line: LineInfo | undefined, fields: LineFieldDef[] = []): number {
  const z = sawFloorZ(line);
  return z ? z - beamHeight(line, fields) - sawFloorT(line) : 0;
}

/** 0.084: einmalig angelegt (Basti): TSM, TPM, TSE als Dropdown, Werte pflegt der Admin */
export const DEFAULT_LINE_FIELDS: LineFieldDef[] = [
  { key: 'tsm', label: 'TSM', type: 'select', options: [], sort: 10 },
  { key: 'tpm', label: 'TPM', type: 'select', options: [], sort: 20 },
  { key: 'tse', label: 'TSE', type: 'select', options: [], sort: 30 },
];

/** Lage eines Elements in der Anlage: Nullpunkt des Assets in mm, Drehung um Z (gegen den Uhrzeigersinn, von oben) */
export interface Placement { x: number; y: number; z: number; rot: number }
export interface Project {
  id: string;
  name: string;
  items: ProjectItem[];
  /**
   * 0.400 (Basti): Katalog-Stand je Asset-Id beim Platzieren eingefroren – die Linie ändert sich nicht von selbst,
   * ein neuerer Katalog-Stand wird nur aktiv übernommen. Siehe domain/frozen.ts
   */
  frozen?: Record<string, Asset>;
  /**
   * 0.465 (Basti): auch die Bausteine (Bibliothek, z. B. Motor-Modell), die in den PA dieser Anlage stecken, sind
   * eingefroren – ein neues Baustein-Modell im Admin ändert verbaute Anlagen nicht. Siehe domain/frozen.ts
   */
  frozenParts?: Record<string, Part>;
  /** 0.467 (Basti): Katalog-Änderungen, die schon angesehen und bewusst NICHT übernommen wurden: Asset-Id → Änderung → Kennung des Katalog-Stands */
  reviewed?: Record<string, Record<string, string>>;
  /** Bereiche (0.046), z. B. „Zuführung“; fehlt/leer = keine Einteilung */
  areas?: Area[];
  /** eigene Bereichsfarben dieser Anlage (0.076), z. B. ['#ff00aa'] – kommen zur Farbauswahl dazu */
  areaColors?: string[];
  /** Verkaufs-Infos (0.072); fehlt = noch nicht ausgefüllt */
  line?: LineInfo;
  /** 0.144 Animation: Stamm, Vorschub, Lücke, Förderhöhe (fehlt = Standard aus den Verkaufs-Infos), siehe domain/simulation/flow.ts */
  sim?: Partial<SimSettings>;
  /** 0.219 Hintergründe (DWG/DXF) als Referenz im 3D/Grundriss, siehe domain/backdrop.ts */
  backdrops?: import('./backdrop').Backdrop[];
  /** Punktwolken (3D-Scans) als Referenz im 3D, siehe domain/cloud.ts */
  clouds?: import('./cloud').PointCloud[];
  /** 0.280 Sicherheitszaun: gezeichnete Zaunverläufe (Felder werden daraus berechnet), siehe domain/fence.ts */
  fences?: import('./fence').Fence[];
  /** 0.286 (Basti): alle Zäune im Angebot als eine Position ganz am Schluss, ohne Positionsnummer */
  fenceAsOne?: boolean; // 0.289: fehlt = an (Standard)
  /** 0.431 (Basti): Montage/Elektrik/Fracht im Angebot, siehe domain/offer-extras.ts */
  offerExtras?: import('./offer-extras').OfferExtras;
  /** 0.293 (Basti): Bild fürs Angebot für die Zaun-Position (Prospekt); fehlt = 3D-Bild aller Zäune */
  fencePhoto?: PhotoRef;
  /** 0.309 (Basti): eine Halle – seit 0.311 nur noch gelesen (alte Anlagen), siehe `halls` */
  hall?: Omit<import('./hall').Hall, 'id'> & { id?: string };
  /** 0.311 (Basti): Hallen (Stützenraster + Sägeboden, kein Dach), siehe domain/hall.ts; fehlt = `hall` oder keine */
  halls?: import('./hall').Hall[];
  /** 0.314 (Basti): Übergänge und Laufwege (Steg, Treppen, Podeste, Geländer), siehe domain/walkway.ts */
  walkways?: import('./walkway').Walkway[];
  /** 0.494 (Basti): Notizen/Fotos aus der VR, siehe domain/vr-notes.ts */
  vrNotes?: import('./vr-notes').VrNote[];
  /** 0.501 (Basti): gespeicherte Maße aus der VR, siehe domain/vr-measures.ts */
  vrMeasures?: import('./vr-measures').VrMeasureRec[];
  /** 0.491 (Basti): VR-Rundgang – Stationen, siehe domain/vr-tour.ts */
  vrTour?: import('./vr-tour').VrStation[];
  /** 0.330 (Basti): Fundament & Stahlunterbau (Scheibenpaare, Stahlträger, Stützen, Querlage), siehe domain/substructure.ts */
  subs?: import('./substructure').Substructure[];
  /** 0.378 (Basti): fremde 3D-Daten (IFC/STEP, z. B. Kundenhalle aus Tekla, Bestandsanlage aus Solid Edge), siehe domain/import3d.ts */
  imports3d?: import('./import3d').Import3d[];
  /** 0.388 (Basti): Kollisionsprüfung Anlage ↔ 3D-Importe (fehlt = an) */
  imports3dCheck?: boolean;
  /** 0.338 (Basti): Spiegelungen der ganzen Linie (über X/Y, verschiebbar, mit Namen), siehe domain/mirror.ts */
  mirrors?: import('./mirror').Mirror[];
  /** 0.356 (Basti): Spiegel-Varianten einzelner Maschinen (Ursprung / Spiegelung / beide), siehe domain/twin.ts */
  twins?: import('./twin').TwinSet[];
  /** 0.251: diese „Anlage“ ist der 3D-Raum einer Maschinengruppe (nicht in der Anlagen-Übersicht) */
  groupDraft?: import('./machine-groups').GroupDraft;
  /** 0.306: aus einer Vorlage übernommen – Linienwerte der Vorlage; beim ersten Öffnen erst damit aufbauen, dann neu rechnen (Nachfolger rücken nach) */
  reline?: import('./plant-match').RelineFrom;
  /** 0.400 (Basti): neue Version / neue Anlage aus Vorlage – beim ersten Öffnen die aktuellen Katalogpreise ziehen (domain/frozen.ts refreshPrices) */
  reprice?: boolean;
  createdAt: number;
  updatedAt: number;
}
