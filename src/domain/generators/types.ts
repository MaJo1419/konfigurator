/**
 * 0.102 Parametrische Bauteile (PA), Ansatz E: je Maschinenfamilie ein fest programmierter Generator.
 * Erweiterbar: eine neue Familie = eine Datei hier (Parameter, Preise, Rechenregeln)
 * + eine Datei in src/render3d/generators (3D) + je ein Eintrag in den beiden Registern.
 * Reine Daten und Rechenregeln, keine Grafik und kein Firebase.
 */
import type { Dims } from '../catalog';
import type { V3 } from '../ports';

export type GenValue = number | string;
export type GenValues = Record<string, GenValue>;

/** Ein einstellbarer Wert einer Familie (Standard, Grenzen und Raster legt der Admin je Maschine fest) */
export type GenParamDef =
  | { key: string; label: string; kind: 'number'; unit?: string; default: number; min: number; max: number; step: number; hint?: string; /** 0.105 PA: false = nicht im Konfigurator einstellbar */ editable?: boolean; /** 0.106 PA: Schalter ja/nein (1/0) */ toggle?: boolean; /** 0.108 PA: Winkel – Bezugslänge in mm für die Eingabe als Höhenunterschied */ angleLen?: (values: GenValues) => number }
  | { key: string; label: string; kind: 'choice'; default: string; options: { id: string; label: string }[]; hint?: string };

/**
 * 0.103 Aufbau-Baustein einer Familie, z. B. „Rollenform: zylindrisch / doppelkonisch“.
 * Wird je Maschine im Admin festgelegt (Varianten wie „Ar“ und „Ar Aqh“ = eigene Maschinen) und ist im Konfigurator fest.
 * Im Ergebnis von genValues steht die gewählte Variante unter `key` (Schlüssel dürfen nicht mit Parametern kollidieren).
 */
export interface GenPartDef { key: string; label: string; default: string; options: { id: string; label: string }[] }

/** Preisbaustein einer Familie, z. B. „je Rolle“ (Grundpreis = Preis der Maschine im Katalog) */
export interface GenPriceDef {
  key: string; label: string;
  /** 0.116 Preisformel: Anzahl = Betrag in € (Preis je Stück 1 €), Anzeige nur als Betrag */
  formula?: boolean;
}

/** Was der Generator aus den Werten berechnet */
export interface GenDerived {
  /** Außenmaße des Förderers (ohne Antrieb seitlich), mm */
  dims: Dims;
  /** Anzahl je Preisbaustein, z. B. { rolle: 7, antrieb: 1 } */
  counts: Record<string, number>;
  /** Kurzbeschreibung fürs Angebot und die Positionsliste */
  summary: string;
  /**
   * Bezugskasten für Einfügepunkt und automatische Anschlusspunkte (Generator-Koordinaten):
   * der eigentliche Förderer, ohne seitlich überstehenden Antrieb – sonst säßen die Punkte schief.
   */
  portBox: { min: V3; max: V3 };
  /**
   * 0.108: Drehung des ganzen Bauteils um den Nullpunkt (3×3, Zeilen zuerst). Die Punkte werden am ungedrehten
   * portBox gebildet und danach damit gedreht; fehlt = keine Drehung.
   */
  turn?: number[];
  /** Hinweise, wenn Werte nicht zusammenpassen (z. B. Rollen berühren sich) */
  warnings: string[];
}

/** Umgebung einer Maschine, die die Rechenregeln brauchen */
export interface GenContext { wwSeite?: 'WWR' | 'WWL' }

export interface GenFamily {
  /** Schlüssel, wird gespeichert – nie ändern */
  id: string;
  /** Kurzname, z. B. „Ar“ */
  code: string;
  name: string;
  params: GenParamDef[];
  /** 0.103: Aufbau-Bausteine (fehlt = keine Auswahl) */
  parts?: GenPartDef[];
  prices: GenPriceDef[];
  derive(values: GenValues, ctx: GenContext): GenDerived;
}

/** Einstellung eines Werts bei einer Maschine im Katalog (fehlt = wie in der Familie) */
export interface GenParamCfg { default?: GenValue; min?: number; max?: number; step?: number; /** im Konfigurator einstellbar (Standard ja) */ editable?: boolean }

/** Asset.gen: diese Maschine wird vom Generator gebaut */
export interface AssetGen {
  family: string;
  params: Record<string, GenParamCfg>;
  /** 0.103: gewählter Aufbau je Baustein (fehlt = Standard der Familie) */
  parts?: Record<string, string>;
  /** Preise je Preisbaustein in € */
  prices: Record<string, number>;
  /** 0.105: nur bei family 'pa' – eigene Variablen und Elemente */
  pa?: import('./pa').PaDef;
}

/** ProjectItem.gen: Kopie beim Platzieren (Katalogänderungen ändern fertige Anlagen nicht) + eingestellte Werte */
export interface ItemGen {
  cfg: AssetGen;
  values: GenValues;
  /** Zeitpunkt der Kopie */
  at: number;
  /** 0.255: gewählte Vorkonfiguration (PaPreset.id) – füllt Variablen/GO aus Formeln */
  preset?: string;
  /** 0.255: von Hand überschriebene Variablen (rechnen nicht mehr mit der Vorkonfiguration) */
  manual?: string[];
  /** 0.255: Abstand in Förderrichtung vom Nullpunkt des Vorgängers bis zum Nullpunkt dieser Position (mm), für „Abstand Vorgänger“ */
  prevDist?: number;
}
