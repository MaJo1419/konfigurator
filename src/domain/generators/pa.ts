/**
 * Eigene parametrische Bauteile (PA) – komplett im Admin angelegt, nichts kommt aus Solid Edge (Basti 2026-11-12).
 * 0.105 Variablen und Elemente (Quader, Zylinder), Maß = Zahl oder Variable (× + − Zahl), Wiederholen in einer Achse.
 * 0.106 Formeln mit mehreren Variablen, Kanten runden/fasen, Wiederholen in zwei Achsen.
 * 0.106 Ausschnitte: ein Körper, der aus anderen Elementen herausgeschnitten wird.
 * 0.106 Ketten: umlaufende Kette zwischen zwei Rädern.
 * 0.106 Optionen: Schalter-Variablen (ja/nein) blenden Elemente ein/aus; Preis je Stück eines Elements.
 * 0.115 Extrusion: eine gezeichnete Skizze (Umriss) wird in die Tiefe gezogen; auch als Ausschnitt.
 * 0.108 Drehung der ganzen PA um den Nullpunkt (X, dann Y, dann Z; Winkel aus Zahl/Variable/Formel),
 *       Drehung der Elemente auch als Variable/Formel.
 * Koordinaten: Nullpunkt der PA = Ursprung (mm), Y = Förderrichtung, Z = oben. Position = Mittelpunkt des Elements.
 * Reine Daten und Rechenregeln, keine Grafik.
 */
import type { V3 } from '../ports';
import { filletOf, polyArea, profileOf, sketchGeoOf, skId, type SkDim, type SkGeo, type SkProfile, type V2 } from '../sketch/geo';
import { solveSketch } from '../sketch/solve';
export { filletOf, polyArea };
import type { GenDerived, GenFamily, GenParamDef, GenPriceDef, GenValues } from './types';

/**
 * Zahl, Variable mit Rechenschritt (z. B. { ref: 'teilung', op: '*', n: 2 } = Teilung × 2)
 * oder Formel (0.106, `f`, hat Vorrang), z. B. „Anzahl Rollen * Teilung + 50“.
 */
export interface PaExpr { ref?: string; op?: '+' | '-' | '*' | '/'; n: number; f?: string }

export interface PaVar {
  /** stabile Kennung, bleibt beim Umbenennen gleich */
  id: string;
  name: string;
  unit?: string;
  default: number;
  min: number;
  max: number;
  step: number;
  /** im Konfigurator einstellbar (Standard ja) */
  editable?: boolean;
  /** 0.106: Schalter (Option ja/nein): Wert 1 = ja, 0 = nein */
  toggle?: boolean;
  /**
   * 0.108: Winkel in Grad, im Konfigurator auch als Höhenunterschied in mm einzugeben:
   * Höhe = sin(Winkel) × Bezugslänge (z. B. Länge eines Steigbands = Abstand der Umlenkungen)
   */
  angle?: { len: PaExpr };
  /** 0.163 GO (Schalter): Aufpreis in €, wenn die GO eingeschaltet ist */
  price?: number;
  /** 0.250 GO: Kurzzeichen, z. B. „Me“ → Me1, Me2 … in der Anlage, solange die GO eingeschaltet ist */
  kurz?: string;
}

export type PaAxis = 'x' | 'y' | 'z';
export type PaShape = 'quader' | 'zylinder' | 'ausschnitt' | 'kette' | 'baustein' | 'extrusion';
export type PaForm = 'quader' | 'zylinder' | 'extrusion';
/** Form eines Stücks (0.106: „schlaufe“ = Kette/Riemen, 0.113: „baustein“ = 3D-Teil aus der Bibliothek) */
export type PaPieceForm = PaForm | 'schlaufe' | 'baustein';

/**
 * 0.115 Skizzenebene: xy = Draufsicht (gezogen in Z), xz = Vorderansicht (Blick in Förderrichtung, gezogen in Y),
 * yz = Seitenansicht (gezogen in X). In der Skizze ist u die Achse nach rechts, v die Achse nach oben.
 */
export type PaPlane = 'xy' | 'xz' | 'yz';
/**
 * 0.115 Richtung beim Ziehen: plus = in Richtung der Achse, minus = dagegen, sym = halb/halb,
 * 0.118 both = beidseitig mit zwei Tiefen (size.z in Richtung der Achse, size.y dagegen)
 */
export type PaDir = 'plus' | 'minus' | 'sym' | 'both';

/**
 * 0.115 Skizze einer Extrusion: geschlossener Umriss (Punkte in mm, Bezug = Position des Elements),
 * r = Rundung je Ecke (mm, 0 = spitz). Löcher: eigenes Element „Ausschnitt“ mit Form Skizze.
 */
export interface PaSketch {
  plane: PaPlane; dir: PaDir;
  /** 0.118 Skizzierer: Punkte und Elemente (Linie, Bogen, Kreis, Hilfslinien) */
  geo?: SkGeo;
  /** 0.115 (alt): Punktliste mit Rundung je Ecke – wird beim Öffnen in `geo` umgewandelt */
  pts?: [number, number][]; r?: number[];
}

export interface PaRepeat { count: PaExpr; pitch: PaExpr; axis: PaAxis }

export interface PaElement {
  id: string;
  name: string;
  shape: PaShape;
  /** false = ausgeblendet (👁) */
  visible: boolean;
  /**
   * Quader/Ausschnitt-Quader: Breite X, Länge Y, Höhe Z; Zylinder: x = Durchmesser, y = Länge (entlang `axis`).
   * Kette: x = Breite, y = Achsabstand der Räder (entlang `axis`), z = Dicke des Bands.
   */
  size: { x: PaExpr; y: PaExpr; z: PaExpr };
  /** Zylinder: Achse; Kette: Laufrichtung (x oder y) */
  axis?: PaAxis;
  /** Mittelpunkt */
  pos: { x: PaExpr; y: PaExpr; z: PaExpr };
  /** Drehung in Grad um X, Y, Z (um den Mittelpunkt); nicht bei Ketten. Ab 0.108 gilt `rotE`, wenn vorhanden */
  rot?: [number, number, number];
  /** 0.108: Drehung um den Mittelpunkt als Zahl/Variable/Formel (Grad, Euler XYZ) */
  rotE?: PaTurn;
  color: string;
  /** Wiederholen: Anzahl Stück insgesamt (1 = nur das Original), Abstand von Mitte zu Mitte, Achse */
  repeat?: PaRepeat;
  /** 0.106: zweite Richtung (Raster) */
  repeat2?: PaRepeat;
  /** 0.106 Quader: die 4 Kanten entlang `axis` runden oder fasen (r = Radius bzw. Fasenbreite) */
  edge?: { kind: 'keine' | 'rund' | 'fase'; r: PaExpr; axis: PaAxis };
  /** 0.106 Ausschnitt: Form des herausgeschnittenen Körpers */
  cutForm?: PaForm;
  /** 0.106 Ausschnitt: aus diesen Elementen schneiden (leer = aus allen Körpern) */
  cuts?: string[];
  /** 0.106 Kette (als Schlaufe): Raddurchmesser, Räder zeichnen */
  chain?: { wheel: PaExpr; wheels: boolean };
  /** 0.106: nur sichtbar, wenn diese Schalter-Variable „ja“ ist (whenNot: wenn „nein“) */
  when?: string;
  whenNot?: boolean;
  /** 0.106: Preis je Stück in € (Kette: je Kette) */
  price?: number;
  /**
   * 0.113 Baustein aus der Bibliothek: Kennung und Außenmaße X/Y/Z (mm, aus dem Modell, für Außenmaße und Platzhalter).
   * Position = Mittelpunkt des Modells, Größe fest.
   */
  part?: { id: string; dims: [number, number, number] };
  /** 0.115 Extrusion (und Ausschnitt mit Form „extrusion“): Skizze; die Tiefe steht in size.z */
  sketch?: PaSketch;
}

/** Drei Winkel in Grad (um X, Y, Z) */
export interface PaTurn { x: PaExpr; y: PaExpr; z: PaExpr }

/** turn (0.108): Drehung der ganzen PA um den Nullpunkt – erst um X, dann um Y, dann um Z (feste Achsen) */
export interface PaDef { vars: PaVar[]; elements: PaElement[]; turn?: PaTurn; priceF?: PaPriceF[]; presets?: PaPreset[] }

/**
 * 0.255 Vorkonfiguration je Standort (Basti 2026-11-23, z. B. „Pos. 1 nach ZD1“): füllt Variablen und GO der PA
 * aus Formeln (mit Min Holz, Max Holz, Geschwindigkeit und den übrigen Variablen). Gilt, solange sie an der
 * Position gewählt ist; ändert sich ein Linienwert, rechnet sie neu. Von Hand geänderte Werte (ItemGen.manual) bleiben.
 */
export interface PaPreset {
  id: string;
  name: string;
  /** automatisch vorschlagen, wenn der Vorgänger dieses Kurzzeichen hat (z. B. „ZD“, mehrere mit Komma) */
  after?: string;
  /** Variable (id) ← Formel; GO: 1 = ein, 0 = aus */
  set: { v: string; f: string }[];
}

/** 0.255: „Abstand Vorgänger“ = Abstand in Förderrichtung vom Nullpunkt des Vorgängers bis zum Anfang (Nullpunkt) dieser PA */
export const PREV_DIST = { name: 'Abstand Vorgänger', test: 600 };
export const prevDistNames = (mm: number | undefined): PaNames => ({ 'abstand vorgänger': Number.isFinite(mm) ? mm! : 0 });

/** 0.255: Werte mit Vorkonfiguration (0.256: begrenzt auf Min/Max der Variable; `raw` sammelt, was die Formel eigentlich ergab) (Reihenfolge egal: Formeln dürfen auf andere vorkonfigurierte Variablen verweisen) */
export function presetValues(def: PaDef | undefined, values: GenValues, presetId: string | undefined, manual: string[] = [], extra: PaNames = {}, raw?: Record<string, number>): GenValues {
  const pre = def?.presets?.find((p) => p.id === presetId);
  if (!def || !pre) return values;
  const out: GenValues = { ...values };
  const rows = pre.set.filter((r) => r.f.trim() && !manual.includes(r.v) && def.vars.some((v) => v.id === r.v));
  for (let pass = 0; pass < 3; pass++) {
    const names = { ...extra, ...paNames(def, out) };
    for (const r of rows) {
      const x = evalFormula(r.f, names);
      if (!Number.isFinite(x)) continue;
      // 0.256: nie über Min/Max der Variable hinaus (sonst z. B. 8.000 Rollen statt 8); GO nur 0 oder 1
      const v = def.vars.find((y) => y.id === r.v)!;
      const lo = v.toggle ? 0 : Math.min(v.min, v.max), hi = v.toggle ? 1 : Math.max(v.min, v.max);
      const val = Math.round(x * 1000) / 1000;
      if (raw) { if (val < lo || val > hi) raw[r.v] = val; else delete raw[r.v]; }
      out[r.v] = Math.min(hi, Math.max(lo, val));
    }
  }
  return out;
}

/**
 * 0.255: passende Vorkonfiguration für den Vorgänger.
 * 0.256 (Basti): „ZD“ = hinter jedem ZD, „ZD1“ = nur hinter genau ZD1 (Kurzzeichen mit Nummer in der Anlage).
 * `prefix` = Vorsilbe des Vorgängers (z. B. „ZD“), `label` = sein Kurzzeichen in der Anlage (z. B. „ZD2“).
 */
export function presetAfter(def: PaDef | undefined, prefix: string | undefined, label?: string): PaPreset | undefined {
  const pre = (prefix ?? '').trim().toLowerCase();
  const lab = (label ?? '').trim().toLowerCase();
  if (!pre && !lab) return undefined;
  const fits = (want: string) => (/\d/.test(want) ? want === lab : want === pre || (!!lab && want === lab.replace(/\d+[a-z]?$/, '')));
  // genaue Nummer geht vor
  const list = def?.presets ?? [];
  const wants = (p: PaPreset) => (p.after ?? '').split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  return list.find((p) => wants(p).some((w) => /\d/.test(w) && fits(w))) ?? list.find((p) => wants(p).some((w) => !/\d/.test(w) && fits(w)));
}

/**
 * 0.116 Preisformel (Admin, Reiter „Allgemein“): Betrag in € aus den Variablen der PA,
 * z. B. „(Länge - 2000) / 1000 * 700“. Gesamtpreis = Grundpreis + Elemente + alle Preisformeln.
 */
export interface PaPriceF {
  id: string; label?: string; f: string;
  /** 0.242: zählt nur, wenn diese GO (Schalter-Variable) eingeschaltet ist, z. B. „Anzahl Anlaufbleche * 80“ nur mit GO Anlaufblech */
  when?: string;
}

/** 3×3-Matrix, Zeilen zuerst */
export type Mat3 = number[][];

export const PA_FAMILY_ID = 'pa';
export const MAX_REPEAT = 200;

export const num = (n: number): PaExpr => ({ n });

/** Werte nach Name (für Formeln) */
export type PaNames = Record<string, number>;

/**
 * 0.253 Linienwerte in Formeln (Basti 2026-11-23: Ar-Länge aus der Holzlänge).
 * Min Holz, Max Holz und Geschwindigkeit aus den Verkaufs-Infos der offenen Anlage sind in jeder Formel nutzbar
 * (Lage/Maße der Elemente, Preisformeln, NGO-Preis). Eine gleichnamige Variable der PA hat Vorrang.
 * Ohne offene Anlage (Admin) gelten Testwerte, damit die Vorschau etwas zeigt.
 */
export interface LineVarSource { woodMin?: number; woodMax?: number; speed?: number }
export const LINE_VARS: { key: keyof LineVarSource; name: string; alias: string[]; unit: string; test: number }[] = [
  { key: 'woodMin', name: 'Min Holz', alias: ['min holzlänge', 'minholz'], unit: 'mm', test: 3000 },
  { key: 'woodMax', name: 'Max Holz', alias: ['max holzlänge', 'maxholz'], unit: 'mm', test: 6000 },
  { key: 'speed', name: 'Geschwindigkeit', alias: ['geschw'], unit: 'm/min', test: 100 },
];
let lineNow: LineVarSource | null = null;
/** Linienwerte der offenen Anlage setzen (null = keine Anlage offen → Testwerte) */
export function setLineVars(line: LineVarSource | null | undefined): void {
  lineNow = line ? { woodMin: line.woodMin, woodMax: line.woodMax, speed: line.speed } : null;
}
/** Wert eines Linienwerts: aus der Anlage (fehlt = 0) oder Testwert ohne Anlage */
export function lineVarValue(v: (typeof LINE_VARS)[number]): number {
  if (!lineNow) return v.test;
  const n = Number(lineNow[v.key]);
  return Number.isFinite(n) ? n : 0;
}
/** Alle Linienwerte nach Name (klein geschrieben, mit Kurznamen) */
export function lineNames(): PaNames {
  const out: PaNames = {};
  for (const v of LINE_VARS) for (const n of [v.name.toLowerCase(), ...v.alias]) out[n] = lineVarValue(v);
  return out;
}
/** ändert sich, sobald sich ein Linienwert ändert (3D neu aufbauen) */
export const lineVarsKey = (): string => LINE_VARS.map(lineVarValue).join('/');

export function paNames(def: PaDef, values: GenValues): PaNames {
  const out: PaNames = lineNames();
  for (const v of def.vars) out[v.name.trim().toLowerCase()] = Number(values[v.id]) || 0;
  return out;
}

/** Wert eines Ausdrucks; unbekannte Variable zählt als 0, ungültige Formel als NaN */
export function evalExpr(e: PaExpr | undefined, values: GenValues, names?: PaNames): number {
  if (!e) return 0;
  if (e.f !== undefined && e.f.trim() !== '') return evalFormula(e.f, names ?? {});
  const n = Number.isFinite(e.n) ? e.n : 0;
  if (!e.ref) return n;
  const v = Number(values[e.ref]);
  const base = Number.isFinite(v) ? v : 0;
  if (e.op === '*') return base * n;
  if (e.op === '/') return n ? base / n : 0;
  if (e.op === '-') return base - n;
  return base + n;
}

/**
 * 0.106 Formel ausrechnen: Zahlen (Komma oder Punkt), Variablennamen (auch mit Leerzeichen, Groß/klein egal),
 * + − × ÷ * / und Klammern. Fehler → NaN.
 */
export function evalFormula(text: string, names: PaNames): number {
  const keys = Object.keys(names).filter(Boolean).sort((a, b) => b.length - a.length);
  const src = text.toLowerCase().replace(/×/g, '*').replace(/[÷:]/g, '/').replace(/−/g, '-');
  let i = 0;
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const fail = (): never => { throw new Error('Formel'); };
  const atom = (): number => {
    ws();
    const c = src[i];
    if (c === '(') { i++; const v = sum(); ws(); if (src[i] !== ')') fail(); i++; return v; }
    if (c === '-') { i++; return -atom(); }
    // 0.108: Winkelfunktionen in Grad und Wurzel, z. B. sin(Neigung) * Länge
    // 0.205: Runden (abrunden 3,4 → 3; aufrunden 3,4 → 4; runden 3,5 → 4)
    // 0.253: größter / kleinster Wert, z. B. max(Min Holz - 500; 2000) = mindestens 2000
    const mm = /^(max|min)\s*\(/.exec(src.slice(i));
    if (mm) {
      i += mm[0].length;
      const xs = [sum()];
      for (;;) { ws(); if (src[i] === ';') { i++; xs.push(sum()); } else break; }
      ws(); if (src[i] !== ')') fail(); i++;
      return mm[1] === 'max' ? Math.max(...xs) : Math.min(...xs);
    }
    const fn = /^(abrunden|aufrunden|runden|floor|ceil|round|asin|acos|atan|sin|cos|tan|wurzel|sqrt)\s*\(/.exec(src.slice(i));
    if (fn) {
      i += fn[0].length;
      const x = sum(); ws(); if (src[i] !== ')') fail(); i++;
      const rad = (x * Math.PI) / 180, deg = (y: number) => (y * 180) / Math.PI;
      switch (fn[1]) {
        case 'sin': return Math.sin(rad);
        case 'cos': return Math.cos(rad);
        case 'tan': return Math.tan(rad);
        case 'asin': return deg(Math.asin(x));
        case 'acos': return deg(Math.acos(x));
        case 'atan': return deg(Math.atan(x));
        case 'abrunden': case 'floor': return Math.floor(x + 1e-9);
        case 'aufrunden': case 'ceil': return Math.ceil(x - 1e-9);
        case 'runden': case 'round': return Math.round(x);
        default: return Math.sqrt(x);
      }
    }
    if (c === '+') { i++; return atom(); }
    const m = /^\d+(?:[.,]\d+)?/.exec(src.slice(i));
    if (m) { i += m[0].length; return Number(m[0].replace(',', '.')); }
    for (const k of keys) {
      if (src.startsWith(k, i)) {
        const after = src[i + k.length];
        if (after === undefined || !/[a-zäöüß0-9_]/.test(after)) { i += k.length; return names[k]; }
      }
    }
    return fail();
  };
  const prod = (): number => {
    let v = atom();
    for (;;) {
      ws();
      if (src[i] === '*') { i++; v *= atom(); } else if (src[i] === '/') { i++; const d = atom(); v = d === 0 ? NaN : v / d; } else return v;
    }
  };
  const sum = (): number => {
    let v = prod();
    for (;;) {
      ws();
      if (src[i] === '+') { i++; v += prod(); } else if (src[i] === '-') { i++; v -= prod(); } else return v;
    }
  };
  try {
    const v = sum();
    ws();
    return i === src.length ? v : NaN;
  } catch { return NaN; }
}

/** Ausdruck als Text, z. B. „Teilung × 2“ */
export function exprText(e: PaExpr, vars: PaVar[]): string {
  const fmt = (x: number) => x.toLocaleString('de-DE');
  if (e.f !== undefined && e.f.trim() !== '') return e.f;
  if (!e.ref) return fmt(e.n);
  const name = vars.find((v) => v.id === e.ref)?.name ?? '?';
  if (e.op === '*') return e.n === 1 ? name : `${name} × ${fmt(e.n)}`;
  if (e.op === '/') return `${name} ÷ ${fmt(e.n)}`;
  if (!e.n) return name;
  return `${name} ${e.op === '-' ? '−' : '+'} ${fmt(e.n)}`;
}

/** Ein einzelnes Stück (nach Wiederholen, Kette in Glieder zerlegt) – Grundlage für 3D und Außenmaße */
export interface PaInstance {
  el: PaElement;
  /** Nummer der Wiederholung (0 = Original) */
  k: number;
  form: PaPieceForm;
  /** Zylinder: Achse; Schlaufe: Laufrichtung */
  axis: PaAxis;
  center: V3;
  /** Quader: [X, Y, Z]; Zylinder: [Durchmesser, Länge, –] */
  size: [number, number, number];
  /** Drehung in Grad (Euler XYZ) um den eigenen Mittelpunkt */
  rot: [number, number, number];
  /** 0.108: danach Drehung der ganzen PA um den Nullpunkt (center ist schon gedreht) */
  turn?: Mat3;
  /** Ausschnitt (wird herausgeschnitten, nicht gezeigt) */
  cut?: boolean;
  /** Kanten runden/fasen (Quader) */
  edge?: { kind: 'rund' | 'fase'; r: number; axis: PaAxis };
  /** Teil einer Kette: Band oder Rad */
  part?: 'kette' | 'rad';
  /** Schlaufe: Achsabstand, Radius (Mitte Band), Breite, Dicke */
  band?: { L: number; R: number; b: number; h: number };
  /** 0.113: Baustein aus der Bibliothek */
  partId?: string;
  /** 0.115 Extrusion: Skizze, schon so verschoben, dass der Mittelpunkt des Körpers 0 ist; w0/w1 = Tiefe von/bis */
  ext?: { sketch: PaSketch; du: number; dv: number; w0: number; w1: number };
}

/** 0.115 Achsen einer Skizzenebene: u nach rechts, v nach oben, n = u × v (rechtshändig) mit Vorzeichen */
export const PLANE_AXES: Record<PaPlane, { u: PaAxis; v: PaAxis; n: PaAxis; nSign: 1 | -1 }> = {
  xy: { u: 'x', v: 'y', n: 'z', nSign: 1 },
  xz: { u: 'x', v: 'z', n: 'y', nSign: -1 },
  yz: { u: 'y', v: 'z', n: 'x', nSign: 1 },
};

/** 0.115 Umriss mit Rundungen als Punktliste (Bögen in Stücke zerlegt), für Fläche, Prüfung und Vorschau */
export function sketchOutline(pts: [number, number][], r?: number[], seg = 8): [number, number][] {
  const n = pts.length;
  if (n < 3 || !r?.some((x) => x > 0)) return pts.map((p) => [p[0], p[1]]);
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const rad = Math.max(0, Number(r[i]) || 0);
    const f = filletOf(a, p, b, rad);
    if (!f) { out.push([p[0], p[1]]); continue; }
    for (let k = 0; k <= seg; k++) {
      const t = f.a0 + ((f.a1 - f.a0) * k) / seg;
      out.push([f.c[0] + f.r * Math.cos(t), f.c[1] + f.r * Math.sin(t)]);
    }
  }
  return out;
}

/** 0.115 Kreuzen sich Kanten des Umrisses? (dann lässt er sich nicht sauber ziehen) */
export function polySelfCrossing(pts: [number, number][]): boolean {
  const n = pts.length;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      const c = pts[j], d = pts[(j + 1) % n];
      const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    }
  }
  return false;
}

const profileCache = new WeakMap<object, SkProfile>();
/** 0.118 Geschlossene Bereiche einer Skizze (zwischengespeichert, solange sich die Skizze nicht ändert) */
export function sketchProfile(s: PaSketch): SkProfile {
  const key = (s.geo ?? s.pts ?? s) as object;
  let p = profileCache.get(key);
  if (!p) { p = profileOf(sketchGeoOf(s)); profileCache.set(key, p); }
  return p;
}

const resolvedCache = new WeakMap<object, Map<string, PaSketch>>();
/**
 * 0.218 Skizze mit Maßen aus Variablen/Formeln: Maße mit den aktuellen Werten einsetzen und die Skizze neu lösen
 * (zwischengespeichert je Wertesatz). Ohne solche Maße bleibt die Skizze, wie sie ist.
 */
export function sketchFor(s: PaSketch, names: PaNames): PaSketch {
  const g = s.geo;
  if (!g?.dims?.some((d) => d.x?.trim())) return s;
  const vals = g.dims.map((d) => {
    if (!d.x?.trim()) return d.v;
    const v = evalFormula(d.x, names);
    return Number.isFinite(v) && (d.k === 'ang' || v > 0) ? v : d.v;
  });
  if (vals.every((v, i) => Math.abs(v - g.dims![i].v) < 1e-9)) return s;
  const key = vals.map((v) => Math.round(v * 1000) / 1000).join('|');
  let m = resolvedCache.get(g);
  if (!m) { m = new Map(); resolvedCache.set(g, m); }
  let out = m.get(key);
  if (!out) {
    const ng = JSON.parse(JSON.stringify(g)) as SkGeo;
    ng.dims!.forEach((d, i) => { d.v = vals[i]; });
    solveSketch(ng);
    out = { ...s, geo: ng };
    if (m.size > 50) m.clear();
    m.set(key, out);
  }
  return out;
}
/** 0.218: Formeln der Skizzen-Maße (zum Umbenennen von Variablen) */
export function sketchDimsOf(el: PaElement): SkDim[] { return el.sketch?.geo?.dims ?? []; }

/** Ist eine Skizze brauchbar (mind. ein geschlossener Bereich, nichts kreuzt sich)? */
export function sketchOk(s: PaSketch | undefined): s is PaSketch {
  if (!s) return false;
  const p = sketchProfile(s);
  return p.regions.length > 0 && !p.crossing;
}

/**
 * 0.115 Lage einer Extrusion: Mittelpunkt des umschließenden Kastens relativ zur Position (Welt-Achsen),
 * Größe X/Y/Z und Tiefe von/bis entlang n (lokal). depth2 = Tiefe in Gegenrichtung (nur „beidseitig“).
 */
export function extrusionBox(s: PaSketch, depth: number, depth2 = 0): { off: V3; size: [number, number, number]; du: number; dv: number; w0: number; w1: number } {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const r of sketchProfile(s).regions) for (const [u, v] of r.outer) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  if (!Number.isFinite(u0)) { u0 = u1 = v0 = v1 = 0; }
  const ax = PLANE_AXES[s.plane] ?? PLANE_AXES.xy;
  const d = Math.max(0, depth), d2 = Math.max(0, depth2);
  // Tiefe in Welt-Richtung (plus = in Richtung der Achse n), danach in lokales w umgerechnet
  const [g0, g1] = s.dir === 'sym' ? [-d / 2, d / 2] : s.dir === 'minus' ? [-d, 0] : s.dir === 'both' ? [-d2, d] : [0, d];
  const [w0, w1] = ax.nSign === 1 ? [g0, g1] : [-g1, -g0];
  const du = (u0 + u1) / 2, dv = (v0 + v1) / 2, dw = (g0 + g1) / 2;
  const off: V3 = [0, 0, 0], size: [number, number, number] = [0, 0, 0];
  const iu = 'xyz'.indexOf(ax.u), iv = 'xyz'.indexOf(ax.v), iN = 'xyz'.indexOf(ax.n);
  off[iu] = du; off[iv] = dv; off[iN] = dw;
  size[iu] = u1 - u0; size[iv] = v1 - v0; size[iN] = g1 - g0;
  return { off, size, du, dv, w0: w0 - ax.nSign * dw, w1: w1 - ax.nSign * dw };
}

/** Ist ein Element bei diesen Werten zu sehen (👁 und Option)? */
export function paShown(el: PaElement, values: GenValues): boolean {
  if (!el.visible) return false;
  if (!el.when) return true;
  const on = (Number(values[el.when]) || 0) >= 0.5;
  return el.whenNot ? !on : on;
}

const repeatOffsets = (el: PaElement, values: GenValues, names: PaNames): { k: number; d: V3 }[] => {
  const one = (r?: PaRepeat) => {
    if (!r) return [{ i: 0, d: [0, 0, 0] as V3 }];
    const count = Math.max(0, Math.min(MAX_REPEAT, Math.round(evalExpr(r.count, values, names) || 0)));
    const pitch = evalExpr(r.pitch, values, names) || 0;
    const a = 'xyz'.indexOf(r.axis);
    return Array.from({ length: count }, (_, i) => { const d: V3 = [0, 0, 0]; d[a] = i * pitch; return { i, d }; });
  };
  const out: { k: number; d: V3 }[] = [];
  const b = one(el.repeat2);
  for (const p of one(el.repeat)) for (const q of b) out.push({ k: out.length, d: [p.d[0] + q.d[0], p.d[1] + q.d[1], p.d[2] + q.d[2]] });
  return out;
};

/** Wie viele Stücke ein Element bei diesen Werten hat (für Preise und Liste) */
export function paCount(el: PaElement, values: GenValues, names?: PaNames): number {
  const nm = names ?? {};
  const c1 = el.repeat ? Math.max(0, Math.min(MAX_REPEAT, Math.round(evalExpr(el.repeat.count, values, nm) || 0))) : 1;
  const c2 = el.repeat2 ? Math.max(0, Math.min(MAX_REPEAT, Math.round(evalExpr(el.repeat2.count, values, nm) || 0))) : 1;
  return c1 * c2;
}

/** 0.108: Drehmatrix der ganzen PA (null = keine Drehung) */
export function paTurnMatrix(def: PaDef, values: GenValues, names?: PaNames): Mat3 | null {
  if (!def.turn) return null;
  const nm = names ?? paNames(def, values);
  const deg = [def.turn.x, def.turn.y, def.turn.z].map((e) => { const v = evalExpr(e, values, nm); return Number.isFinite(v) ? v : 0; });
  if (!deg.some((d) => Math.abs(d % 360) > 1e-9)) return null;
  const [a, b, c] = deg.map((d) => (d * Math.PI) / 180);
  const rx: Mat3 = [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const ry: Mat3 = [[Math.cos(b), 0, Math.sin(b)], [0, 1, 0], [-Math.sin(b), 0, Math.cos(b)]];
  const rz: Mat3 = [[Math.cos(c), -Math.sin(c), 0], [Math.sin(c), Math.cos(c), 0], [0, 0, 1]];
  return mul3(rz, mul3(ry, rx));
}

export function mul3(a: Mat3, b: Mat3): Mat3 {
  return [0, 1, 2].map((r) => [0, 1, 2].map((c) => a[r][0] * b[0][c] + a[r][1] * b[1][c] + a[r][2] * b[2][c]));
}
const apply3 = (m: Mat3, v: V3): V3 => [0, 1, 2].map((r) => m[r][0] * v[0] + m[r][1] * v[1] + m[r][2] * v[2]) as V3;

/** Winkel eines Elements in Grad (0.108: aus rotE, sonst die festen Zahlen) */
function elementRot(el: PaElement, ev: (e: PaExpr | undefined) => number): [number, number, number] {
  if (el.rotE) return [ev(el.rotE.x), ev(el.rotE.y), ev(el.rotE.z)];
  return (el.rot ?? [0, 0, 0]).map((d) => Number(d) || 0) as [number, number, number];
}

/**
 * Alle Stücke mit ausgerechneten Maßen. withHidden = auch ausgeblendete (Editor).
 * noTurn = ohne Drehung der ganzen PA (Bezugskasten für die Anschlusspunkte, die werden danach mitgedreht).
 */
export function paInstances(def: PaDef, values: GenValues, withHidden = false, noTurn = false): PaInstance[] {
  const out: PaInstance[] = [];
  const names = paNames(def, values);
  const ev = (e: PaExpr | undefined) => { const v = evalExpr(e, values, names); return Number.isFinite(v) ? v : 0; };
  for (const el of def.elements ?? []) {
    if (!withHidden && !paShown(el, values)) continue;
    const size = (el.shape === 'baustein' ? (el.part?.dims ?? [100, 100, 100]).map((v) => Math.max(1, Number(v) || 0))
      : [ev(el.size.x), ev(el.size.y), ev(el.size.z)].map((v) => Math.max(0, v))) as [number, number, number];
    const c: V3 = [ev(el.pos.x), ev(el.pos.y), ev(el.pos.z)];
    const rot = elementRot(el, ev);
    const edge = el.edge && el.edge.kind !== 'keine' && (el.shape === 'quader' || (el.shape === 'ausschnitt' && (el.cutForm ?? 'quader') === 'quader'))
      ? { kind: el.edge.kind, r: Math.max(0, ev(el.edge.r)), axis: el.edge.axis } : undefined;
    for (const { k, d } of repeatOffsets(el, values, names)) {
      const center: V3 = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
      if (el.shape === 'kette') { out.push(...chainParts(el, k, center, size, ev(el.chain?.wheel))); continue; }
      if (el.shape === 'baustein') { out.push({ el, k, form: 'baustein', axis: 'z', center, size, rot, partId: el.part?.id }); continue; }
      const form: PaForm = el.shape === 'ausschnitt' ? el.cutForm ?? 'quader' : el.shape;
      // 0.115 Extrusion: Mittelpunkt des Körpers = Position + Mitte der Skizze; ohne brauchbare Skizze nichts
      if (form === 'extrusion') {
        if (!sketchOk(el.sketch)) continue;
        const sk = sketchFor(el.sketch, names);
        if (sk !== el.sketch && !sketchOk(sk)) continue;
        const b = extrusionBox(sk, size[2], sk.dir === 'both' ? size[1] : 0);
        if (!(b.size[0] > 0 && b.size[1] > 0 && b.size[2] > 0)) continue;
        // Versatz dreht sich mit dem Element um dessen Position
        const R = rotMatrix(...(rot.map((x) => (x * Math.PI) / 180) as [number, number, number]));
        const o = apply3(R, b.off);
        out.push({
          el, k, form, axis: 'z', center: [center[0] + o[0], center[1] + o[1], center[2] + o[2]], size: b.size, rot,
          ext: { sketch: sk, du: b.du, dv: b.dv, w0: b.w0, w1: b.w1 }, ...(el.shape === 'ausschnitt' ? { cut: true } : {}),
        });
        continue;
      }
      out.push({ el, k, form, axis: el.axis ?? 'z', center, size, rot, ...(el.shape === 'ausschnitt' ? { cut: true } : {}), ...(edge && edge.r > 0 ? { edge } : {}) });
    }
  }
  const T = noTurn ? null : paTurnMatrix(def, values, names);
  if (T) for (const i of out) { i.center = apply3(T, i.center); i.turn = T; }
  return out;
}

/**
 * 0.106 Kette (Basti: keine Glieder, vereinfacht als Schlaufe wie ein Riemen):
 * umlaufendes Band in der senkrechten Ebene der Laufrichtung, oben und unten gerade (Achsabstand),
 * an den Enden halbrund um die Räder. Dazu auf Wunsch die zwei Räder.
 */
function chainParts(el: PaElement, k: number, c: V3, size: [number, number, number], wheelIn: number): PaInstance[] {
  const along: PaAxis = el.axis === 'x' ? 'x' : 'y'; // Laufrichtung
  const across: PaAxis = along === 'x' ? 'y' : 'x';
  const L = size[1], b = Math.max(1, size[0]), h = Math.max(1, size[2]);
  const R = Math.max(h, wheelIn / 2);
  const out: PaInstance[] = [];
  // Größe in X/Y/Z wie ein Quader (für Außenmaße): Länge = Achsabstand + 2 × (Radius + halbe Banddicke)
  const len = L + 2 * R + h, hi = 2 * R + h;
  out.push({ el, k, form: 'schlaufe', axis: along, center: [...c], size: along === 'x' ? [len, b, hi] : [b, len, hi], rot: [0, 0, 0], part: 'kette', band: { L, R, b, h } });
  if (el.chain?.wheels !== false) {
    for (const sgn of [-1, 1]) {
      const center: V3 = [...c];
      center['xyz'.indexOf(along)] += (sgn * L) / 2;
      out.push({ el, k, form: 'zylinder', axis: across, center, size: [Math.max(1, 2 * R - h), b * 0.6, 0], rot: [0, 0, 0], part: 'rad' });
    }
  }
  return out;
}

/** Halbe Ausdehnung eines Stücks in X/Y/Z (Drehung: umschließender Kasten) */
function halfExtent(i: PaInstance): V3 {
  const { size } = i;
  let h: V3;
  if (i.form === 'zylinder') {
    const r = size[0] / 2, l = size[1] / 2;
    h = i.axis === 'x' ? [l, r, r] : i.axis === 'y' ? [r, l, r] : [r, r, l];
  } else h = [size[0] / 2, size[1] / 2, size[2] / 2];
  const rot = i.rot;
  const local = rot.some((d) => d % 360);
  if (!local && !i.turn) return h;
  const [a, b, c] = rot.map((d) => (d * Math.PI) / 180);
  const R0 = rotMatrix(a, b, c);
  const R = i.turn ? mul3(i.turn, R0) : R0;
  return [0, 1, 2].map((r) => Math.abs(R[r][0]) * h[0] + Math.abs(R[r][1]) * h[1] + Math.abs(R[r][2]) * h[2]) as V3;
}

/** Drehmatrix wie three.js Euler 'XYZ' */
function rotMatrix(a: number, b: number, c: number): number[][] {
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return [
    [cb * cc, -cb * sc, sb],
    [ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb],
    [sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb],
  ];
}

/** Umschließender Kasten aller sichtbaren Stücke (ohne Ausschnitte); leer = null. noTurn = ohne Drehung der ganzen PA */
export function paBounds(def: PaDef, values: GenValues, noTurn = false): { min: V3; max: V3 } | null {
  const list = paInstances(def, values, false, noTurn).filter((i) => !i.cut);
  if (!list.length) return null;
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const i of list) {
    const h = halfExtent(i);
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], i.center[a] - h[a]);
      max[a] = Math.max(max[a], i.center[a] + h[a]);
    }
  }
  const r = (v: number) => Math.round(v * 10) / 10 + 0;
  return { min: min.map(r) as V3, max: max.map(r) as V3 };
}

const fmt = (x: number) => (Math.round(x * 10) / 10).toLocaleString('de-DE');

/** Preisschlüssel eines Elements */
export const paPriceKey = (el: PaElement) => `el-${el.id}`;
/** 0.116 Preisschlüssel einer Preisformel (Anzahl = Ergebnis der Formel, Preis je Stück = 1 €) */
export const paPriceFKey = (p: PaPriceF) => `pf-${p.id}`;
/** 0.163 Preisbaustein einer GO (Schalter mit Aufpreis): Anzahl = Aufpreis, wenn eingeschaltet (wie eine Preisformel, 1 € je Stück) */
export const paGoKey = (v: PaVar) => `go-${v.id}`;
const pricedGos = (d: PaDef | undefined) => (d?.vars ?? []).filter((v) => v.toggle && (Number(v.price) || 0) > 0);
const priceFs = (def: PaDef | undefined): PaPriceF[] => (def?.priceF ?? []).filter((p) => p.f?.trim());

/** 0.116 Ergebnis einer Preisformel in € (auf Cent); ungültig = NaN */
export function paPriceFValue(p: PaPriceF, def: PaDef, values: GenValues): number {
  if (p.when && def.vars.some((v) => v.id === p.when && v.toggle) && (Number(values[p.when]) || 0) < 0.5) return 0;
  const v = evalFormula(p.f, paNames(def, values));
  return Number.isFinite(v) ? Math.round(v * 100) / 100 + 0 : NaN;
}

/** Familie „PA“ einer Maschine: Variablen = Parameter, Preise = Elemente mit Preis je Stück */
export function paFamily(def: PaDef | undefined): GenFamily {
  const d: PaDef = def ?? { vars: [], elements: [] };
  const params: GenParamDef[] = d.vars.map((v) => (v.toggle
    ? { key: v.id, label: v.name || 'Option', kind: 'number', default: v.default >= 0.5 ? 1 : 0, min: 0, max: 1, step: 1, editable: v.editable !== false, toggle: true }
    : {
      key: v.id, label: v.name || 'Variable', kind: 'number', unit: v.angle ? '°' : v.unit || undefined,
      default: v.default, min: Math.min(v.min, v.max), max: Math.max(v.min, v.max), step: v.step > 0 ? v.step : 1, editable: v.editable !== false,
      ...(v.angle ? { angleLen: (values: GenValues) => paAngleLen(d, v, values) } : {}),
    }));
  const priced = d.elements.filter((e) => (Number(e.price) || 0) > 0);
  const formulas = priceFs(d);
  const prices: GenPriceDef[] = [
    ...priced.map((e) => ({ key: paPriceKey(e), label: `je ${e.name || 'Element'}` })),
    ...formulas.map((p) => ({ key: paPriceFKey(p), label: p.label?.trim() || 'Preisformel', formula: true })),
    ...pricedGos(d).map((v) => ({ key: paGoKey(v), label: `GO ${v.name || 'GO'}`, formula: true })),
  ];
  return {
    id: PA_FAMILY_ID,
    code: 'PA',
    name: 'Eigene PA (Elemente)',
    params,
    prices,
    derive(values: GenValues): GenDerived {
      const b = paBounds(d, values);
      const box = b ?? { min: [-500, -500, 0] as V3, max: [500, 500, 1000] as V3 };
      // 0.108: Punkte am ungedrehten Kasten, danach mit der Drehung der ganzen PA mitgedreht
      const T = paTurnMatrix(d, values);
      const pb = T ? paBounds(d, values, true) ?? box : box;
      const warnings: string[] = [];
      const names = paNames(d, values);
      if (!b) warnings.push('Noch keine sichtbaren Elemente.');
      for (const el of d.elements) {
        for (const r of [el.repeat, el.repeat2]) {
          if (!r) continue;
          const n = Math.round(evalExpr(r.count, values, names));
          if (n > MAX_REPEAT) warnings.push(`${el.name}: höchstens ${MAX_REPEAT} Wiederholungen.`);
        }
        if (allExprs(el).some((e) => e?.f && !Number.isFinite(evalExpr(e, values, names)))) warnings.push(`${el.name}: eine Formel ist ungültig (zählt als 0).`);
      }
      if (d.turn && [d.turn.x, d.turn.y, d.turn.z].some((e) => e.f && !Number.isFinite(evalExpr(e, values, names)))) warnings.push('Drehung der ganzen PA: eine Formel ist ungültig (zählt als 0).');
      const counts: Record<string, number> = {};
      for (const e of priced) counts[paPriceKey(e)] = paShown(e, values) ? paCount(e, values, names) : 0;
      for (const p of formulas) {
        const v = paPriceFValue(p, d, values);
        if (!Number.isFinite(v)) warnings.push(`Preisformel ${p.label?.trim() || p.f}: ungültig (zählt als 0 €).`);
        counts[paPriceFKey(p)] = Number.isFinite(v) ? v : 0;
      }
      for (const v of pricedGos(d)) counts[paGoKey(v)] = (Number(values[v.id]) || 0) >= 0.5 ? Number(v.price) : 0;
      const vars = d.vars.map((v) => (v.toggle
        ? `${v.name}: ${(Number(values[v.id]) || 0) >= 0.5 ? 'ja' : 'nein'}`
        : `${v.name} ${fmt(Number(values[v.id]))}${v.unit ? ` ${v.unit}` : ''}`));
      return {
        dims: { laenge: box.max[1] - box.min[1], breite: box.max[0] - box.min[0], hoehe: box.max[2] - box.min[2] },
        counts,
        summary: [...vars, `L ${fmt(box.max[1] - box.min[1])} × B ${fmt(box.max[0] - box.min[0])} × H ${fmt(box.max[2] - box.min[2])} mm`].join(' · '),
        portBox: pb,
        ...(T ? { turn: T.flat() } : {}),
        warnings: [...new Set(warnings)],
      };
    },
  };
}

/** 0.108: Bezugslänge eines Winkels (mm) bei diesen Werten; ungültig = 0 */
export function paAngleLen(def: PaDef, v: PaVar, values: GenValues): number {
  if (!v.angle) return 0;
  const x = evalExpr(v.angle.len, values, paNames(def, values));
  return Number.isFinite(x) ? Math.max(0, x) : 0;
}

/** 0.108: Winkel (Grad) → Höhenunterschied (mm) und zurück; Höhe über der Länge wird auf ±Länge begrenzt */
export const angleToHeight = (deg: number, len: number): number => Math.sin((deg * Math.PI) / 180) * len;
export function heightToAngle(mm: number, len: number): number {
  if (!(len > 0)) return 0;
  return (Math.asin(Math.max(-1, Math.min(1, mm / len))) * 180) / Math.PI;
}

/** 0.108: alle Ausdrücke außerhalb der Elemente (Drehung der ganzen PA, Bezugslängen der Winkel) */
export function defExprs(def: PaDef): PaExpr[] {
  return [...(def.turn ? [def.turn.x, def.turn.y, def.turn.z] : []), ...def.vars.flatMap((v) => (v.angle ? [v.angle.len] : []))];
}

/**
 * 0.109: Handpunkte mit Formeln (PortDef.f) mit den Werten einer Position ausrechnen.
 * Ungültige Formel = die feste Zahl bleibt. Ergebnis auf 0,1 mm.
 */
export function paPortDefs<T extends { pos: V3; f?: [string, string, string] }>(defs: T[] | undefined, def: PaDef | undefined, values: GenValues): T[] | undefined {
  if (!defs?.some((p) => p.f?.some(Boolean))) return defs;
  const names = def ? paNames(def, values) : {};
  return defs.map((p) => {
    if (!p.f?.some(Boolean)) return p;
    const pos = p.pos.map((n, k) => {
      const t = p.f![k];
      if (!t) return n;
      const v = evalFormula(t, names);
      return Number.isFinite(v) ? Math.round(v * 10) / 10 + 0 : n;
    }) as V3;
    return { ...p, pos };
  });
}

/** Preise je Stück aus den Elementen (gespeichert in AssetGen.prices, damit Preisrechnung und Angebot sie finden) */
export function paPrices(def: PaDef | undefined): Record<string, number> {
  return Object.fromEntries([
    ...(def?.elements ?? []).filter((e) => (Number(e.price) || 0) > 0).map((e) => [paPriceKey(e), Number(e.price)]),
    ...priceFs(def).map((p) => [paPriceFKey(p), 1]),
    ...pricedGos(def).map((v) => [paGoKey(v), 1]),
  ]);
}

let seq = 0;
/** neue Kennung, z. B. „v-lq3x9a-1“ */
export const paId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

export function newQuader(name = 'Quader'): PaElement {
  return { id: paId('e'), name, shape: 'quader', visible: true, size: { x: num(500), y: num(500), z: num(500) }, pos: { x: num(0), y: num(250), z: num(250) }, rot: [0, 0, 0], color: '#eab308' };
}
export function newZylinder(name = 'Zylinder'): PaElement {
  return { id: paId('e'), name, shape: 'zylinder', axis: 'x', visible: true, size: { x: num(265), y: num(1000), z: num(0) }, pos: { x: num(0), y: num(150), z: num(668) }, rot: [0, 0, 0], color: '#cbd5e1' };
}
export function newAusschnitt(name = 'Ausschnitt'): PaElement {
  return { id: paId('e'), name, shape: 'ausschnitt', cutForm: 'quader', cuts: [], visible: true, size: { x: num(200), y: num(200), z: num(200) }, pos: { x: num(0), y: num(250), z: num(250) }, rot: [0, 0, 0], color: '#ef4444' };
}
export function newKette(name = 'Kette'): PaElement {
  return {
    id: paId('e'), name, shape: 'kette', axis: 'y', visible: true, color: '#475569',
    size: { x: num(30), y: num(2000), z: num(20) }, pos: { x: num(0), y: num(1000), z: num(500) }, rot: [0, 0, 0],
    chain: { wheel: num(200), wheels: true },
  };
}
export function newVar(name = 'Variable'): PaVar {
  return { id: paId('v'), name, default: 0, min: 0, max: 10000, step: 1, editable: true };
}
export function newToggle(name = 'GO'): PaVar {
  return { id: paId('v'), name, default: 0, min: 0, max: 1, step: 1, editable: true, toggle: true };
}

/** Alle Ausdrücke eines Elements (z. B. zum Ersetzen einer gelöschten Variablen) */
/** 0.108: neue Winkel-Variable (° oder Höhe in mm), Bezugslänge = erste normale Variable */
export function newAngle(name: string, def: PaDef): PaVar {
  const len = def.vars.find((v) => !v.toggle && !v.angle);
  return { id: paId('v'), name, unit: '°', default: 0, min: -90, max: 90, step: 0.001, editable: true, angle: { len: len ? { ref: len.id, op: '*', n: 1 } : { n: 1000 } } };
}

/** 0.113: Baustein aus der Bibliothek als Element (Mitte auf Höhe der halben Modellhöhe) */
/** 0.115: Extrusion mit einer Start-Skizze (Rechteck 400 × 200 in der Draufsicht, 100 hoch) */
export function newExtrusion(name = 'Extrusion', cut = false): PaElement {
  return {
    id: paId('e'), name, shape: cut ? 'ausschnitt' : 'extrusion', ...(cut ? { cutForm: 'extrusion' as const, cuts: [] } : {}), visible: true,
    size: { x: num(0), y: num(0), z: num(100) }, pos: { x: num(0), y: num(0), z: num(0) }, rot: [0, 0, 0], color: cut ? '#ef4444' : '#0ea5e9',
    sketch: { plane: 'xy', dir: 'plus', geo: rectGeo(400, 200) },
  };
}

/** 0.118 Rechteck B × H um den Nullpunkt als Skizze */
export function rectGeo(w: number, h: number): SkGeo {
  const c: V2[] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const pts = c.map(([x, y]) => ({ id: skId('p'), x, y }));
  return { pts, ents: pts.map((p, i) => ({ id: skId('e'), t: 'line' as const, a: p.id, b: pts[(i + 1) % 4].id })) };
}

export function newBaustein(name: string, part: { id: string; dims: [number, number, number] }): PaElement {
  return {
    id: paId('e'), name, shape: 'baustein', visible: true, size: { x: num(0), y: num(0), z: num(0) },
    pos: { x: num(0), y: num(0), z: num(Math.round(part.dims[2] / 2)) }, rot: [0, 0, 0], color: '#94a3b8', part: { id: part.id, dims: [...part.dims] },
  };
}

export function allExprs(el: PaElement): PaExpr[] {
  return [el.size.x, el.size.y, el.size.z, el.pos.x, el.pos.y, el.pos.z,
    ...(el.repeat ? [el.repeat.count, el.repeat.pitch] : []), ...(el.repeat2 ? [el.repeat2.count, el.repeat2.pitch] : []),
    ...(el.edge ? [el.edge.r] : []), ...(el.chain ? [el.chain.wheel] : []), ...(el.rotE ? [el.rotE.x, el.rotE.y, el.rotE.z] : [])];
}
