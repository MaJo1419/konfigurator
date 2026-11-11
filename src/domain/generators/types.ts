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
  | { key: string; label: string; kind: 'number'; unit?: string; default: number; min: number; max: number; step: number; hint?: string }
  | { key: string; label: string; kind: 'choice'; default: string; options: { id: string; label: string }[]; hint?: string };

/** Preisbaustein einer Familie, z. B. „je Rolle“ (Grundpreis = Preis der Maschine im Katalog) */
export interface GenPriceDef { key: string; label: string }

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
  prices: GenPriceDef[];
  derive(values: GenValues, ctx: GenContext): GenDerived;
}

/** Einstellung eines Werts bei einer Maschine im Katalog (fehlt = wie in der Familie) */
export interface GenParamCfg { default?: GenValue; min?: number; max?: number; step?: number; /** im Konfigurator einstellbar (Standard ja) */ editable?: boolean }

/** Asset.gen: diese Maschine wird vom Generator gebaut */
export interface AssetGen {
  family: string;
  params: Record<string, GenParamCfg>;
  /** Preise je Preisbaustein in € */
  prices: Record<string, number>;
}

/** ProjectItem.gen: Kopie beim Platzieren (Katalogänderungen ändern fertige Anlagen nicht) + eingestellte Werte */
export interface ItemGen {
  cfg: AssetGen;
  values: GenValues;
  /** Zeitpunkt der Kopie */
  at: number;
}
