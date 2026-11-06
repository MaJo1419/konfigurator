/**
 * Parametrische Assets: Das 3D-Modell wird aus Werten berechnet (z. B. Rollenzahl, Teilung).
 * Hier nur Daten und Rechenregeln, keine Grafik (die steht in src/render3d/parametric).
 *
 * Koordinaten wie bei allen Assets: mm, Y = Förderrichtung, Z = oben, X = quer.
 * Links/rechts ist immer in Förderrichtung gesehen (links = −X, rechts = +X).
 */

export type ParamValue = number | string | boolean;
export type ParamValues = Record<string, ParamValue>;

/** Ein einstellbarer Wert einer Vorlage */
export interface ParamSpec {
  key: string;
  label: string;
  /** int = ganze Zahl, mm = Länge, choice = Auswahl, bool = ein/aus */
  kind: 'int' | 'mm' | 'choice' | 'bool';
  default: ParamValue;
  /** feste Grenzen der Vorlage (der Admin kann nur enger einstellen) */
  min?: number;
  max?: number;
  choices?: { value: string; label: string }[];
  hint?: string;
  /** Zwischenüberschrift vor diesem Wert */
  group?: string;
}

/**
 * Andockpunkt eines Assets (in Asset-Koordinaten, mm).
 * andock = hier schließt ein anderes Asset in Förderrichtung an (z. B. Einlauf/Auslauf),
 * anbau = hier wird ein Zubehör angebaut. dir = Richtung, in die das andere Asset zeigt (Länge 1).
 */
export interface DockPoint {
  name: string;
  kind: 'andock' | 'anbau';
  /** frei wählbarer Typ, z. B. „Förderer“; nur gleiche Typen passen zusammen (später bei der Platzierung) */
  typ: string;
  pos: [number, number, number];
  dir: [number, number, number];
}

/** Ergebnis der Wenn-dann-Regeln einer Vorlage */
export interface RuleOutcome {
  messages: { level: 'warnung' | 'fehler'; text: string }[];
  /** Schlüssel der Werte, die im Konfigurator ausgeblendet werden */
  hidden: string[];
  /** Schlüssel der Werte, die im Konfigurator gesperrt sind */
  locked: string[];
}

/** Mengenpreis einer Vorlage, z. B. „je Rolle“ */
export interface PriceSpec { key: string; label: string }

/** Fest programmierte Vorlagen; Vorlagen aus dem Baukasten haben eine eigene ID aus der Datenbank */
export type TemplateId = 'rollentransporteur';

export interface ParamTemplate {
  id: string;
  name: string;
  params: ParamSpec[];
  prices: PriceSpec[];
  /** Mengen für die Mengenpreise (Schlüssel wie in `prices`) */
  quantities(v: ParamValues): Record<string, number>;
  /** Weitere Grenzen, die von anderen Werten abhängen (z. B. Höhe ≥ Rollen-Ø) */
  fix?(v: ParamValues): void;
  /** Kurzbeschreibung für Listen */
  summary(v: ParamValues): string;
  /** Berechnete Werte zur Anzeige */
  derived(v: ParamValues): { label: string; value: string }[];
  /** Zusatzpreis aus einer Preisformel (Vorlagen aus dem Baukasten); prices = Preise des Assets */
  price?(v: ParamValues, prices: Record<string, number>): number;
  /** Beschreibung des Nullpunkts */
  originText?: string;
  /** Andockpunkte mit diesen Werten */
  docks?(v: ParamValues): DockPoint[];
  /** Wenn-dann-Regeln mit diesen Werten (vor dem Anwenden): Meldungen, ausgeblendete und gesperrte Werte */
  rules?(v: ParamValues): RuleOutcome;
  /** true = aus dem Baukasten (Datenbank) */
  fromDb?: boolean;
}

/** So ist ein parametrisches Asset in der Datenbank gespeichert */
export interface ParametricDef {
  /** fest programmierte Vorlage (z. B. rollentransporteur) oder ID einer Vorlage aus dem Baukasten */
  template: string;
  /** Standardwerte dieses Assets */
  values: ParamValues;
  /** erlaubter Bereich je Zahlenwert (im Konfigurator) */
  ranges: Record<string, { min: number; max: number }>;
  /** Werte, die im Konfigurator geändert werden dürfen */
  free: string[];
  /** Mengenpreise in € (Schlüssel wie in ParamTemplate.prices) */
  prices: Record<string, number>;
}

const fmt = (n: number) => Math.round(n).toLocaleString('de-DE');

// ---------------------------------------------------------------------------
// Rollentransporteur
// ---------------------------------------------------------------------------

/** Index der angetriebenen Rollen (0 = erste Rolle am Anfang, n−1 = letzte Rolle am Nullpunkt) */
export function rtDriveRolls(n: number, antrieb: string): number[] {
  if (n < 1) return [];
  if (antrieb !== 'zahn') return [n - 1];
  const out: number[] = [];
  for (let i = n - 1; i >= 0; i -= 3) out.push(i); // letzte Rolle, dann viertletzte usw.
  return out;
}

/** Länge = (n − 1) × Teilung + Überstand Anfang + Überstand Ende */
export const rtLength = (v: ParamValues) =>
  (Number(v.rollen) - 1) * Number(v.teilung) + Number(v.anfang) + Number(v.ende);

/** Eingeschaltete Ausstattung als Text */
const rtExtras = (v: ParamValues): string[] => [
  v.hue === true && 'Höhenüberwachung',
  v.bleche === true && Number(v.blecheAnz) > 0 && `${v.blecheAnz} Anlaufbleche`,
  v.anlEinheit === true && 'Anlaufeinheit',
  v.kettenanlauf === true && 'Kettenanlauf',
  v.tisch === true && `Anlauftisch ${fmt(Number(v.tischLaenge))} mm`,
  v.rv === true && 'Ausrichtrollen',
  v.leitplanken === true && 'Leitplanken',
  v.leitkeile === true && 'Leitkeile',
].filter((x): x is string => !!x);

const rollentransporteur: ParamTemplate = {
  id: 'rollentransporteur',
  name: 'Rollentransporteur',
  params: [
    { key: 'rollen', label: 'Anzahl Rollen', kind: 'int', default: 6, min: 1, max: 13, group: 'Rollen' },
    { key: 'teilung', label: 'Rollenteilung', kind: 'mm', default: 800, min: 100, max: 5000, hint: 'Abstand Rollenmitte zu Rollenmitte' },
    { key: 'durchmesser', label: 'Rollendurchmesser', kind: 'mm', default: 265, min: 30, max: 1000 },
    { key: 'breite', label: 'Rollenlänge (Breite)', kind: 'mm', default: 1200, min: 100, max: 6000 },
    { key: 'hoehe', label: 'Höhe Oberkante Rolle', kind: 'mm', default: 1000, min: 150, max: 5000 },
    { key: 'anfang', label: 'Überstand Anfang', kind: 'mm', default: 150, min: 0, max: 3000, hint: 'ab Mitte erste Rolle', group: 'Länge' },
    { key: 'ende', label: 'Überstand Ende', kind: 'mm', default: 150, min: 0, max: 3000, hint: 'ab Mitte letzte Rolle' },
    {
      key: 'antrieb', label: 'Antriebsart', kind: 'choice', default: 'kette', group: 'Antrieb', hint: 'Kette: 1 Antrieb. Zahnriemen: 1 Antrieb je 3 Rollen',
      choices: [{ value: 'kette', label: 'Kette' }, { value: 'zahn', label: 'Zahnriemen' }],
    },
    {
      key: 'ww', label: 'Werkzeugwechsel', kind: 'choice', default: 'links', hint: 'Der Antrieb sitzt auf der anderen Seite',
      choices: [{ value: 'links', label: 'WWL (links)' }, { value: 'rechts', label: 'WWR (rechts)' }],
    },
    { key: 'einfL', label: 'Einfassung links', kind: 'bool', default: true, group: 'Einfassung' },
    { key: 'einfLLaenge', label: 'Länge Einfassung links', kind: 'mm', default: 0, min: 0, max: 60000, hint: '0 = ganze Länge, gemessen ab Anfang' },
    { key: 'einfR', label: 'Einfassung rechts', kind: 'bool', default: true },
    { key: 'einfRLaenge', label: 'Länge Einfassung rechts', kind: 'mm', default: 0, min: 0, max: 60000, hint: '0 = ganze Länge, gemessen ab Anfang' },
    { key: 'hue', label: 'Höhenüberwachung', kind: 'bool', default: false, group: 'Ausstattung Anfang' },
    { key: 'huePos', label: 'Position Höhenüberwachung', kind: 'mm', default: 400, min: 0, max: 60000, hint: 'ab Anfang' },
    { key: 'bleche', label: 'Anlaufbleche', kind: 'bool', default: false },
    { key: 'blecheAnz', label: 'Anzahl Anlaufbleche', kind: 'int', default: 3, min: 1, max: 12, hint: 'je eines zwischen den Rollen ab Anfang' },
    { key: 'anlEinheit', label: 'Anlaufeinheit', kind: 'bool', default: false },
    { key: 'kettenanlauf', label: 'Kettenanlauf', kind: 'bool', default: false },
    { key: 'tisch', label: 'Anlauftisch', kind: 'bool', default: false },
    { key: 'tischLaenge', label: 'Länge Anlauftisch', kind: 'mm', default: 1000, min: 100, max: 10000, hint: 'vor dem Anfang' },
    { key: 'rv', label: 'Ausrichtrollen', kind: 'bool', default: false, group: 'Ausstattung Ende', hint: '2 leicht konische Rollen, richten Rundholz mittig aus' },
    { key: 'rvPos', label: 'Position Ausrichtrollen', kind: 'mm', default: 0, min: 0, max: 60000, hint: 'ab Anfang; 0 = zwischen den letzten beiden Rollen' },
    { key: 'leitplanken', label: 'Leitplanken', kind: 'bool', default: false, hint: 'Trichter zum Ende hin' },
    { key: 'leitkeile', label: 'Leitkeile', kind: 'bool', default: false, hint: 'am Ende, links und rechts der Öffnung' },
    { key: 'trichterLaenge', label: 'Länge Trichter', kind: 'mm', default: 0, min: 0, max: 20000, hint: 'bis zum Ende; 0 = 2 Rollenteilungen' },
    { key: 'trichterOeffnung', label: 'Öffnung am Ende', kind: 'mm', default: 600, min: 50, max: 6000, hint: 'lichte Weite zwischen den Leitplanken' },
  ],
  prices: [
    { key: 'rolle', label: 'Preis je Rolle' }, { key: 'antrieb', label: 'Preis je Antrieb' },
    { key: 'hue', label: 'Preis Höhenüberwachung' }, { key: 'bleche', label: 'Preis je Anlaufblech' },
    { key: 'anlEinheit', label: 'Preis Anlaufeinheit' }, { key: 'kettenanlauf', label: 'Preis Kettenanlauf' },
    { key: 'tisch', label: 'Preis Anlauftisch' },
    { key: 'rv', label: 'Preis Ausrichtrollen (Paar)' }, { key: 'leitplanken', label: 'Preis Leitplanken (Paar)' },
    { key: 'leitkeile', label: 'Preis Leitkeile (Paar)' },
  ],
  quantities: (v) => ({
    rolle: Number(v.rollen),
    antrieb: rtDriveRolls(Number(v.rollen), String(v.antrieb)).length,
    hue: v.hue === true ? 1 : 0,
    bleche: v.bleche === true ? Number(v.blecheAnz) : 0,
    anlEinheit: v.anlEinheit === true ? 1 : 0,
    kettenanlauf: v.kettenanlauf === true ? 1 : 0,
    tisch: v.tisch === true ? 1 : 0,
    rv: v.rv === true ? 1 : 0,
    leitplanken: v.leitplanken === true ? 1 : 0,
    leitkeile: v.leitkeile === true ? 1 : 0,
  }),
  fix(v) {
    // Rolle muss über dem Boden Platz haben (Gestell darunter)
    const min = Number(v.durchmesser) + 150;
    if (Number(v.hoehe) < min) v.hoehe = min;
    // höchstens ein Anlaufblech je Rollenzwischenraum; Höhenüberwachung auf dem Transporteur
    v.blecheAnz = Math.max(0, Math.min(Number(v.blecheAnz), Number(v.rollen) - 1));
    v.huePos = Math.min(Number(v.huePos), rtLength(v));
    v.rvPos = Math.min(Number(v.rvPos), rtLength(v));
    // Trichter höchstens so lang wie der Transporteur, Öffnung höchstens die Rollenlänge
    v.trichterLaenge = Math.min(Number(v.trichterLaenge), rtLength(v));
    v.trichterOeffnung = Math.min(Number(v.trichterOeffnung), Number(v.breite));
  },
  summary(v) {
    const ant = v.antrieb === 'zahn' ? 'Zahnriemen' : 'Kette';
    const extra = rtExtras(v);
    return `${v.rollen} Rollen · Teilung ${fmt(Number(v.teilung))} · Ø ${fmt(Number(v.durchmesser))} · L ${fmt(rtLength(v))} × B ${fmt(Number(v.breite))} · H ${fmt(Number(v.hoehe))} mm · ${ant} · WW ${v.ww === 'rechts' ? 'rechts' : 'links'}${extra.length ? ` · ${extra.join(', ')}` : ''}`;
  },
  docks(v) {
    const front = -(Number(v.rollen) - 1) * Number(v.teilung) - Number(v.anfang) - (v.tisch === true ? Number(v.tischLaenge) : 0);
    const h = Number(v.hoehe);
    return [
      { name: 'Einlauf', kind: 'andock', typ: 'Förderer', pos: [0, front, h], dir: [0, -1, 0] },
      { name: 'Auslauf', kind: 'andock', typ: 'Förderer', pos: [0, Number(v.ende), h], dir: [0, 1, 0] },
    ];
  },
  derived(v) {
    const n = rtDriveRolls(Number(v.rollen), String(v.antrieb)).length;
    const extra = rtExtras(v);
    return [
      { label: 'Länge', value: `${fmt(rtLength(v))} mm` },
      ...(extra.length ? [{ label: 'Ausstattung', value: extra.join(', ') }] : []),
      { label: 'Antriebe', value: String(n) },
      { label: 'Antrieb sitzt', value: v.ww === 'rechts' ? 'links' : 'rechts' },
    ];
  },
};

export const TEMPLATES: Record<TemplateId, ParamTemplate> = { rollentransporteur };

/** Vorlagen aus dem Baukasten (werden beim Laden des Katalogs eingetragen) */
let dbTemplates = new Map<string, ParamTemplate>();
export function registerTemplates(list: ParamTemplate[]): void {
  dbTemplates = new Map(list.map((t) => [t.id, t]));
}

/**
 * Alle Vorlagen: fest programmierte und aus dem Baukasten.
 * Eine Vorlage aus dem Baukasten mit derselben ID ersetzt die fest programmierte
 * (so wurde der Rollentransporteur in den Baukasten übernommen, ohne Assets zu ändern).
 */
export const templateList = (): ParamTemplate[] => [
  ...Object.values(TEMPLATES).filter((t) => !dbTemplates.has(t.id)),
  ...dbTemplates.values(),
];

export const getTemplate = (id: string): ParamTemplate | undefined => dbTemplates.get(id) ?? TEMPLATES[id as TemplateId];

/** true = fest programmierte Vorlage mit dieser ID (auch wenn sie gerade durch den Baukasten ersetzt ist) */
export const isBuiltinTemplate = (id: string): boolean => id in TEMPLATES;

/** Neues parametrisches Asset: Standardwerte der Vorlage, alles im Konfigurator änderbar */
export function defaultParametric(id: string): ParametricDef {
  const t = getTemplate(id)!;
  const values: ParamValues = {};
  const ranges: ParametricDef['ranges'] = {};
  for (const p of t.params) {
    values[p.key] = p.default;
    if (p.min !== undefined && p.max !== undefined) ranges[p.key] = { min: p.min, max: p.max };
  }
  return { template: id, values, ranges, free: t.params.map((p) => p.key), prices: Object.fromEntries(t.prices.map((p) => [p.key, 0])) };
}

/** Wert in den Typ des Parameters bringen und auf Grenzen beschneiden */
export function cleanValue(p: ParamSpec, raw: unknown, range?: { min: number; max: number }): ParamValue {
  if (p.kind === 'bool') return raw === true || raw === 'true' || raw === 'on';
  if (p.kind === 'choice') {
    const s = String(raw ?? '');
    return p.choices?.some((c) => c.value === s) ? s : p.default;
  }
  let n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || String(raw ?? '').trim() === '') n = Number(p.default);
  if (p.kind === 'int') n = Math.round(n);
  const lo = Math.max(p.min ?? -Infinity, range?.min ?? -Infinity);
  const hi = Math.min(p.max ?? Infinity, range?.max ?? Infinity);
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Gültige Werte eines Assets: Standardwerte des Assets, darüber die im Konfigurator gewählten
 * (nur freigegebene Werte, innerhalb der erlaubten Bereiche).
 */
export function paramValues(def: ParametricDef, overrides?: ParamValues): ParamValues {
  const out = rawValues(def, overrides);
  getTemplate(def.template)?.fix?.(out);
  return out;
}

/** Werte vor den Regeln (fix) der Vorlage */
function rawValues(def: ParametricDef, overrides?: ParamValues): ParamValues {
  const t = getTemplate(def.template);
  if (!t) return {};
  const out: ParamValues = {};
  const free = new Set(def.free);
  for (const p of t.params) {
    const base = cleanValue(p, def.values[p.key] ?? p.default);
    const o = overrides?.[p.key];
    out[p.key] = o !== undefined && free.has(p.key) ? cleanValue(p, o, def.ranges[p.key]) : base;
  }
  return out;
}

/** Meldungen und ausgeblendete/gesperrte Werte aus den Wenn-dann-Regeln (leer = keine Regeln) */
export function paramRules(def: ParametricDef, overrides?: ParamValues): RuleOutcome {
  return getTemplate(def.template)?.rules?.(rawValues(def, overrides)) ?? { messages: [], hidden: [], locked: [] };
}

/** Andockpunkte eines Assets mit den gültigen Werten (leer = keine) */
export function paramDocks(def: ParametricDef, overrides?: ParamValues): DockPoint[] {
  return getTemplate(def.template)?.docks?.(paramValues(def, overrides)) ?? [];
}

/** Aufpreis aus den Mengenpreisen (z. B. 6 Rollen × Preis je Rolle) */
export function paramPrice(def: ParametricDef, values: ParamValues): number {
  const t = getTemplate(def.template);
  if (!t) return 0;
  const q = t.quantities(values);
  return t.prices.reduce((s, p) => s + (q[p.key] ?? 0) * (def.prices[p.key] || 0), 0) + (t.price?.(values, def.prices ?? {}) ?? 0);
}
