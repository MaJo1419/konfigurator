/**
 * Vorlagen aus dem Baukasten: Maschinentypen als Daten (Parameter, Formeln, Preisformel).
 * Werden im Admin-Reiter „Vorlagen“ gepflegt und in der Datenbank gespeichert.
 */
import { evalFormula, FormulaError, FUNCTION_NAMES, parseFormula, type FValue } from './formula';
import { cleanValue, registerTemplates, type DockPoint, type ParamSpec, type ParamTemplate, type ParamValues, type PriceSpec, type RuleOutcome } from './parametric';
import { formatValue } from './formula';

export interface FormulaDef {
  /** Name, unter dem andere Formeln das Ergebnis verwenden (klein, ohne Leerzeichen) */
  key: string;
  expr: string;
  unit?: string;
  /** true = Zwischenergebnis, wird beim Asset nicht angezeigt */
  hidden?: boolean;
}

/**
 * Bauteil einer Vorlage. Alle Maße und Lagen sind Formeln (mm, Achsen wie beim Asset:
 * X quer, Y Förderrichtung, Z oben, Ursprung = Nullpunkt). Lage = Mitte des Bauteils.
 * In den Formeln steht zusätzlich `nr` zur Verfügung: 1, 2, 3 … bei Wiederholung.
 */
export interface PartDef {
  name: string;
  /**
   * keil = Dreieck in der Draufsicht (rechter Winkel bei +X/+Y), so hoch wie sz;
   * glb = hochgeladene 3D-Datei der Vorlage (Lage = Nullpunkt der Datei)
   */
  shape: PartShape;
  /** Quader und Keil: Breite (X), Länge (Y), Höhe (Z) */
  sx: string; sy: string; sz: string;
  /** Zylinder: Durchmesser, Länge und Achsrichtung; d2 = Durchmesser am anderen Ende (leer = gleich, sonst Kegel) */
  d: string; l: string; axis: 'x' | 'y' | 'z';
  d2?: string;
  /** GLB: Schlüssel der Datei (Vorlage.files) */
  file?: string;
  /** GLB: Dehnzone – Achse, Bereich in der Datei (mm ab ihrem Nullpunkt) und gewünschte Gesamtlänge (Formeln) */
  stretchAxis?: 'x' | 'y' | 'z';
  stretchFrom?: string;
  stretchTo?: string;
  stretchLen?: string;
  /** Lage der Mitte */
  x: string; y: string; z: string;
  /** Drehung um die Hochachse in Grad */
  rot: string;
  /** Wiederholung: Anzahl und Abstand je Stück */
  count: string;
  dx: string; dy: string; dz: string;
  /** nur wenn (leer = immer) */
  when: string;
  color: string;
}

export type PartShape = 'quader' | 'zylinder' | 'keil' | 'glb';

/** Richtung eines Andockpunkts: Achse und Vorzeichen (y+ = in Förderrichtung) */
export type DockDir = 'y+' | 'y-' | 'x+' | 'x-' | 'z+' | 'z-';
export const DOCK_DIRS: { id: DockDir; label: string; v: [number, number, number] }[] = [
  { id: 'y+', label: '+Y (in Förderrichtung, z. B. Auslauf)', v: [0, 1, 0] },
  { id: 'y-', label: '−Y (gegen Förderrichtung, z. B. Einlauf)', v: [0, -1, 0] },
  { id: 'x+', label: '+X (rechts)', v: [1, 0, 0] },
  { id: 'x-', label: '−X (links)', v: [-1, 0, 0] },
  { id: 'z+', label: '+Z (oben)', v: [0, 0, 1] },
  { id: 'z-', label: '−Z (unten)', v: [0, 0, -1] },
];

/** Andockpunkt einer Vorlage; Lage, Anzahl und Bedingung sind Formeln (wie bei Bauteilen, mit nr) */
export interface DockDef {
  name: string;
  kind: 'andock' | 'anbau';
  typ: string;
  dir: DockDir;
  x: string; y: string; z: string;
  /** zusätzliche Drehung der Richtung um Z in Grad (leer = 0) */
  rot: string;
  count: string;
  dx: string; dy: string; dz: string;
  when: string;
}

/**
 * Wenn-dann-Regel: Wenn die Bedingung (Formel, leer = immer) zutrifft, dann …
 * meldung = Hinweis (warnung) oder Fehler (fehler = im Konfigurator nicht übernehmbar),
 * setzen = Wert `target` auf das Ergebnis der Formel `value` setzen,
 * ausblenden / sperren = Wert `target` im Konfigurator ausblenden bzw. nicht änderbar machen.
 */
export interface RuleDef {
  when: string;
  action: 'meldung' | 'setzen' | 'ausblenden' | 'sperren';
  level: 'warnung' | 'fehler';
  text: string;
  target: string;
  value: string;
}

export const newRule = (): RuleDef => ({ when: '', action: 'meldung', level: 'warnung', text: '', target: '', value: '' });

export const newDock = (name = ''): DockDef => ({
  name, kind: 'andock', typ: 'Förderer', dir: 'y+', x: '0', y: '0', z: '0', rot: '', count: '1', dx: '', dy: '', dz: '', when: '',
});

/** Kleine 3D-Datei (GLB) einer Vorlage, gespeichert wie die Modelle der Assets */
export interface TemplateFile {
  /** Name, unter dem Bauteile die Datei wählen */
  key: string;
  /** ursprünglicher Dateiname */
  name: string;
  /** ID in der Dateiablage (modelFiles) */
  fileId: string;
  /** Größe in Byte (unkomprimiert) */
  size: number;
}

export const newPart = (name = ''): PartDef => ({
  name, shape: 'quader', sx: '100', sy: '100', sz: '100', d: '100', d2: '', l: '500', axis: 'x',
  x: '0', y: '0', z: '50', rot: '', count: '1', dx: '', dy: '', dz: '', when: '', color: '#9aa7b4',
});

export interface Vorlage {
  id: string;
  name: string;
  description: string;
  params: ParamSpec[];
  formulas: FormulaDef[];
  /** Bauteile für das 3D-Modell (fehlt bei älteren Vorlagen) */
  parts?: PartDef[];
  /** hochgeladene GLB-Dateien für Bauteile */
  files?: TemplateFile[];
  /** Andockpunkte (fehlt bei älteren Vorlagen) */
  docks?: DockDef[];
  /** Wenn-dann-Regeln, von oben nach unten angewendet (fehlt bei älteren Vorlagen) */
  rules?: RuleDef[];
  /** Preis zusätzlich zum Grundpreis des Assets, z. B. rollen * 450 */
  priceExpr: string;
  /** Preise, die je Asset eingetragen werden; in Formeln als preis_<name> */
  prices?: PriceSpec[];
  /** Kurzbeschreibung für Listen als Formel (leer = alle Werte) */
  summaryExpr?: string;
  /** Beschreibung des Nullpunkts */
  originText?: string;
  createdAt: number;
  updatedAt: number;
}

/** Name eines Asset-Preises in Formeln */
export const priceVar = (key: string) => `preis_${key.toLowerCase()}`;

/** Erlaubte Namen: Buchstabe am Anfang, dann Buchstaben, Ziffern, _ */
export const KEY_PATTERN = /^[a-zäöüß_][a-z0-9äöüß_]*$/;

/** Ergebnis der Berechnung einer Vorlage */
export interface VorlageResult {
  /** alle Werte: Parameter und Formel-Ergebnisse (Schlüssel klein) */
  vars: Record<string, FValue>;
  /** Fehler je Formel (Schlüssel wie in formulas) */
  errors: Record<string, string>;
  price: number | null;
  priceError?: string;
}

/** Werte der Parameter: Standardwerte, darüber die übergebenen (in Grenzen) */
export function vorlageValues(v: Pick<Vorlage, 'params'>, overrides?: ParamValues): ParamValues {
  const out: ParamValues = {};
  for (const p of v.params) out[p.key] = cleanValue(p, overrides?.[p.key] ?? p.default);
  return out;
}

const errText = (e: unknown) => (e instanceof FormulaError || e instanceof Error ? e.message : String(e));

/** Alle Formeln und den Preis mit diesen Werten berechnen (Reihenfolge egal, Zirkelbezüge werden gemeldet). */
export function evaluateVorlage(
  v: Pick<Vorlage, 'params' | 'formulas' | 'priceExpr' | 'prices'>, overrides?: ParamValues, assetPrices?: Record<string, number>,
): VorlageResult {
  const vars: Record<string, FValue> = {};
  const values = vorlageValues(v, overrides);
  for (const p of v.params) vars[p.key.toLowerCase()] = values[p.key];
  for (const p of v.prices ?? []) vars[priceVar(p.key)] = Number(assetPrices?.[p.key]) || 0;
  const byKey = new Map(v.formulas.map((f) => [f.key.toLowerCase(), f]));
  const errors: Record<string, string> = {};
  const state = new Map<string, 'busy' | 'done' | 'err'>();

  const get = (name: string): FValue => {
    if (name in vars && !byKey.has(name)) return vars[name];
    const f = byKey.get(name);
    if (!f) throw new FormulaError(`„${name}“ gibt es nicht`);
    const st = state.get(name);
    if (st === 'done') return vars[name];
    if (st === 'busy') throw new FormulaError(`Zirkelbezug über „${name}“`);
    if (st === 'err') throw new FormulaError(`„${name}“ hat einen Fehler`);
    state.set(name, 'busy');
    try {
      const val = evalFormula(parseFormula(f.expr), get);
      vars[name] = val;
      state.set(name, 'done');
      return val;
    } catch (e) {
      state.set(name, 'err');
      errors[f.key] = errText(e);
      throw new FormulaError(`„${name}“ hat einen Fehler`);
    }
  };
  for (const f of v.formulas) { try { get(f.key.toLowerCase()); } catch { /* steht in errors */ } }

  let price: number | null = null;
  let priceError: string | undefined;
  if (v.priceExpr.trim()) {
    try {
      const p = evalFormula(parseFormula(v.priceExpr), get);
      if (typeof p !== 'number') throw new FormulaError('Der Preis muss eine Zahl sein');
      price = p;
    } catch (e) { priceError = errText(e); }
  } else price = 0;
  return { vars, errors, price, priceError };
}

/** Ein berechnetes Bauteil (ein Stück) */
export interface PartInstance {
  part: number;
  name: string;
  shape: PartShape;
  /** Quader/Keil: [x, y, z]; Zylinder: [Durchmesser, Länge, Durchmesser am anderen Ende]; GLB: [0, 0, 0] */
  size: [number, number, number];
  axis: 'x' | 'y' | 'z';
  pos: [number, number, number];
  rot: number;
  color: string;
  /** GLB: ID in der Dateiablage */
  file?: string;
  /** GLB: Dehnzone */
  stretch?: GlbStretch;
}

/** Dehnzone einer GLB-Datei: Bereich [from, to] entlang der Achse wird so gedehnt, dass die Datei len lang ist */
export interface GlbStretch { axis: 'x' | 'y' | 'z'; from: number; to: number; len: number }

export const MAX_PART_COUNT = 500;
const MAX_INSTANCES = 5000;

/** Bauteile berechnen. Fehler je Bauteil (Index) in `errors`. */
export function evaluateParts(v: Pick<Vorlage, 'params' | 'formulas' | 'priceExpr' | 'parts' | 'prices' | 'files'>, overrides?: ParamValues, base?: VorlageResult):
  { instances: PartInstance[]; errors: Record<number, string> } {
  const r = base ?? evaluateVorlage(v, overrides);
  const instances: PartInstance[] = [];
  const errors: Record<number, string> = {};
  (v.parts ?? []).forEach((p, pi) => {
    try {
      const look = (nr: number) => (name: string): FValue => {
        if (name === 'nr') return nr;
        if (name in r.vars) return r.vars[name];
        throw new FormulaError(r.errors[name] !== undefined || v.formulas.some((f) => f.key.toLowerCase() === name) ? `Formel „${name}“ hat einen Fehler` : `„${name}“ gibt es nicht`);
      };
      const n = (expr: string, nr: number, fallback: number, what: string): number => {
        if (!expr.trim()) return fallback;
        const val = evalFormula(parseFormula(expr), look(nr));
        if (typeof val !== 'number') {
          if (typeof val === 'boolean') return val ? 1 : 0;
          throw new FormulaError(`${what}: Ergebnis ist keine Zahl`);
        }
        return val;
      };
      if (p.when.trim()) {
        const w = evalFormula(parseFormula(p.when), look(1));
        if (!(w === true || (typeof w === 'number' && w !== 0))) return;
      }
      const count = Math.round(n(p.count, 1, 1, 'Anzahl'));
      if (count <= 0) return;
      if (count > MAX_PART_COUNT) throw new FormulaError(`Anzahl ${count} ist zu groß (höchstens ${MAX_PART_COUNT})`);
      const file = p.shape === 'glb' ? v.files?.find((f) => f.key === p.file) : undefined;
      if (p.shape === 'glb' && !file) throw new FormulaError(p.file ? `Datei „${p.file}“ gibt es nicht mehr` : 'Bitte eine 3D-Datei wählen');
      for (let nr = 1; nr <= count && instances.length < MAX_INSTANCES; nr++) {
        const k = nr - 1;
        const pos: [number, number, number] = [n(p.x, nr, 0, 'X') + k * n(p.dx, nr, 0, 'Abstand X'), n(p.y, nr, 0, 'Y') + k * n(p.dy, nr, 0, 'Abstand Y'), n(p.z, nr, 0, 'Z') + k * n(p.dz, nr, 0, 'Abstand Z')];
        if (file) {
          let stretch: GlbStretch | undefined;
          if (p.stretchAxis) {
            stretch = { axis: p.stretchAxis, from: n(p.stretchFrom ?? '', nr, 0, 'Dehnzone von'), to: n(p.stretchTo ?? '', nr, 0, 'Dehnzone bis'), len: n(p.stretchLen ?? '', nr, 0, 'Länge gesamt') };
            if (stretch.to <= stretch.from) throw new FormulaError('Dehnzone: „bis“ muss größer als „von“ sein');
            if (stretch.len <= 0) continue; // Länge 0 = Stück weglassen
          }
          instances.push({ part: pi, name: p.name, shape: 'glb', size: [0, 0, 0], axis: p.axis, pos, rot: n(p.rot, nr, 0, 'Drehung'), color: p.color || '#9aa7b4', file: file.fileId, ...(stretch ? { stretch } : {}) });
          continue;
        }
        const size: [number, number, number] = p.shape === 'zylinder'
          ? [n(p.d, nr, 0, 'Durchmesser'), n(p.l, nr, 0, 'Länge'), 0]
          : [n(p.sx, nr, 0, 'Breite'), n(p.sy, nr, 0, 'Länge'), n(p.sz, nr, 0, 'Höhe')];
        if (size.slice(0, p.shape === 'zylinder' ? 2 : 3).some((s) => s <= 0)) continue; // Maß 0 = Bauteil weglassen
        if (p.shape === 'zylinder') size[2] = Math.max(0, n(p.d2 ?? '', nr, size[0], 'Durchmesser 2'));
        instances.push({
          part: pi, name: p.name, shape: p.shape, size, axis: p.axis, pos,
          rot: n(p.rot, nr, 0, 'Drehung'), color: p.color || '#9aa7b4',
        });
      }
    } catch (e) { errors[pi] = errText(e); }
  });
  return { instances, errors };
}

/** Ergebnis der Regeln: Werte nach dem Anwenden, dazu Meldungen, Zustand je Regel und Fehler */
export interface RuleState extends RuleOutcome {
  values: ParamValues;
  /** je Regel: true = trifft zu */
  hits: boolean[];
  errors: Record<number, string>;
}

/** Wenn-dann-Regeln der Reihe nach anwenden (jede Regel sieht die Werte nach den vorigen Regeln) */
export function applyRules(v: Pick<Vorlage, 'params' | 'formulas' | 'priceExpr' | 'prices' | 'rules'>, values: ParamValues): RuleState {
  const vals = { ...values };
  const st: RuleState = { values: vals, messages: [], hidden: [], locked: [], hits: [], errors: {} };
  const byKey = new Map(v.params.map((p) => [p.key.toLowerCase(), p]));
  (v.rules ?? []).forEach((rule, i) => {
    st.hits[i] = false;
    try {
      let r: VorlageResult | null = null;
      const look = (name: string): FValue => {
        r ??= evaluateVorlage(v, vals);
        if (name in r.vars) return r.vars[name];
        throw new FormulaError(r.errors[name] !== undefined || v.formulas.some((f) => f.key.toLowerCase() === name) ? `Formel „${name}“ hat einen Fehler` : `„${name}“ gibt es nicht`);
      };
      const hit = !rule.when.trim() || toBool(evalFormula(parseFormula(rule.when), look));
      const p = rule.action === 'meldung' ? undefined : byKey.get(rule.target.toLowerCase());
      if (rule.action !== 'meldung' && !p) throw new FormulaError(rule.target ? `Wert „${rule.target}“ gibt es nicht` : 'Bitte einen Wert wählen');
      if (!hit) return;
      st.hits[i] = true;
      if (rule.action === 'meldung') st.messages.push({ level: rule.level, text: rule.text || 'Regel trifft zu' });
      else if (rule.action === 'ausblenden') st.hidden.push(p!.key);
      else if (rule.action === 'sperren') st.locked.push(p!.key);
      else {
        const res = evalFormula(parseFormula(rule.value), look);
        vals[p!.key] = cleanValue(p!, p!.kind === 'bool' ? toBool(res) : res);
      }
    } catch (e) { st.errors[i] = errText(e); }
  });
  return st;
}

const toBool = (x: FValue): boolean => (typeof x === 'boolean' ? x : typeof x === 'number' ? x !== 0 : x.toUpperCase() === 'WAHR');

/** Andockpunkte berechnen. Fehler je Andockpunkt (Index) in `errors`. */
export function evaluateDocks(v: Pick<Vorlage, 'params' | 'formulas' | 'priceExpr' | 'prices' | 'docks'>, overrides?: ParamValues, base?: VorlageResult):
  { docks: DockPoint[]; errors: Record<number, string> } {
  const r = base ?? evaluateVorlage(v, overrides);
  const docks: DockPoint[] = [];
  const errors: Record<number, string> = {};
  (v.docks ?? []).forEach((d, di) => {
    try {
      const look = (nr: number) => (name: string): FValue => {
        if (name === 'nr') return nr;
        if (name in r.vars) return r.vars[name];
        throw new FormulaError(`„${name}“ gibt es nicht oder hat einen Fehler`);
      };
      const n = (expr: string, nr: number, what: string): number => {
        if (!expr.trim()) return 0;
        const val = evalFormula(parseFormula(expr), look(nr));
        if (typeof val === 'boolean') return val ? 1 : 0;
        if (typeof val !== 'number') throw new FormulaError(`${what}: Ergebnis ist keine Zahl`);
        return val;
      };
      if (d.when.trim()) {
        const w = evalFormula(parseFormula(d.when), look(1));
        if (!(w === true || (typeof w === 'number' && w !== 0))) return;
      }
      const count = Math.round(d.count.trim() ? n(d.count, 1, 'Anzahl') : 1);
      if (count > 100) throw new FormulaError(`Anzahl ${count} ist zu groß (höchstens 100)`);
      const base = DOCK_DIRS.find((x) => x.id === d.dir)?.v ?? [0, 1, 0];
      for (let nr = 1; nr <= count; nr++) {
        const k = nr - 1;
        const a = (n(d.rot, nr, 'Drehung') * Math.PI) / 180;
        const dir: [number, number, number] = [
          Math.round((base[0] * Math.cos(a) - base[1] * Math.sin(a)) * 1e9) / 1e9,
          Math.round((base[0] * Math.sin(a) + base[1] * Math.cos(a)) * 1e9) / 1e9,
          base[2],
        ];
        docks.push({
          name: count > 1 ? `${d.name} ${nr}` : d.name, kind: d.kind, typ: d.typ,
          pos: [n(d.x, nr, 'X') + k * n(d.dx, nr, 'Abstand X'), n(d.y, nr, 'Y') + k * n(d.dy, nr, 'Abstand Y'), n(d.z, nr, 'Z') + k * n(d.dz, nr, 'Abstand Z')],
          dir,
        });
      }
    } catch (e) { errors[di] = errText(e); }
  });
  return { docks, errors };
}

/** Vorlage aus dem Baukasten so aufbereiten, dass Assets sie wie eine fest programmierte nutzen können */
export function vorlageToTemplate(v: Vorlage): ParamTemplate {
  const label = (p: ParamSpec, val: ParamValues[string]) => {
    if (p.kind === 'bool') return val === true ? p.label : '';
    if (p.kind === 'choice') return `${p.label} ${p.choices?.find((c) => c.value === val)?.label ?? val}`;
    return `${p.label} ${Number(val).toLocaleString('de-DE')}${p.kind === 'mm' ? ' mm' : ''}`;
  };
  return {
    id: v.id,
    name: v.name,
    fromDb: true,
    params: v.params,
    prices: v.prices ?? [],
    quantities: () => ({}),
    price: (vals, pr) => evaluateVorlage(v, vals, pr).price ?? 0,
    docks: (vals) => evaluateDocks(v, vals).docks,
    ...(v.rules?.length ? {
      fix: (vals: ParamValues) => { Object.assign(vals, applyRules(v, vals).values); },
      rules: (vals: ParamValues) => {
        const st = applyRules(v, vals);
        return { messages: st.messages, hidden: st.hidden, locked: st.locked };
      },
    } : {}),
    summary: (vals) => {
      if (v.summaryExpr?.trim()) {
        try {
          const r = evaluateVorlage(v, vals);
          const s = evalFormula(parseFormula(v.summaryExpr), (name) => {
            if (name in r.vars) return r.vars[name];
            throw new FormulaError(`„${name}“ gibt es nicht`);
          });
          return typeof s === 'string' ? s : formatValue(s);
        } catch { /* dann alle Werte */ }
      }
      return v.params.map((p) => label(p, vals[p.key])).filter(Boolean).join(' · ');
    },
    derived: (vals) => {
      const r = evaluateVorlage(v, vals);
      return v.formulas.filter((f) => !f.hidden).map((f) => ({
        label: f.key,
        value: r.errors[f.key] ? 'Fehler' : `${formatValue(r.vars[f.key.toLowerCase()])}${f.unit ? ` ${f.unit}` : ''}`,
      }));
    },
    originText: v.originText?.trim() || 'Nullpunkt der Vorlage: X = 0, Y = 0, Z = 0 in den Formeln der Bauteile.',
  };
}

/** Geladene Vorlagen aus dem Baukasten (für die 3D-Berechnung von Assets) */
let vorlagen = new Map<string, Vorlage>();
export const getVorlage = (id: string) => vorlagen.get(id);
/** IDs der GLB-Dateien, die eine Vorlage braucht (zum Vorladen vor dem 3D-Aufbau) */
export const vorlageFileIds = (id: string): string[] => (vorlagen.get(id)?.files ?? []).map((f) => f.fileId);
/** Beim Laden des Katalogs aufrufen: macht die Vorlagen für Assets nutzbar */
export function registerVorlagen(list: Vorlage[]): void {
  vorlagen = new Map(list.map((v) => [v.id, v]));
  registerTemplates(list.map(vorlageToTemplate));
}

/** Prüft Namen und Formeln. Liefert verständliche Fehler (leer = alles in Ordnung). */
export function checkVorlage(v: Pick<Vorlage, 'name' | 'params' | 'formulas' | 'priceExpr' | 'parts' | 'prices' | 'summaryExpr' | 'docks' | 'rules'>): string[] {
  const out: string[] = [];
  if (!v.name.trim()) out.push('Bitte einen Namen für die Vorlage eingeben.');
  const seen = new Set<string>();
  const funcs = new Set(FUNCTION_NAMES.map((f) => f.toLowerCase()).concat(['wahr', 'falsch']));
  const checkKey = (key: string, what: string) => {
    const k = key.toLowerCase();
    if (!key) { out.push(`${what}: Bitte einen Namen eingeben.`); return; }
    if (!KEY_PATTERN.test(k)) out.push(`${what} „${key}“: Nur Kleinbuchstaben, Ziffern und _ erlaubt, am Anfang ein Buchstabe.`);
    if (funcs.has(k)) out.push(`${what} „${key}“: Der Name ist schon eine Funktion.`);
    if (seen.has(k)) out.push(`Der Name „${key}“ kommt doppelt vor.`);
    seen.add(k);
  };
  for (const p of v.params) {
    checkKey(p.key, 'Parameter');
    if (p.kind === 'choice' && !p.choices?.length) out.push(`Parameter „${p.key}“: Bitte mindestens einen Auswahl-Eintrag angeben.`);
    if ((p.kind === 'int' || p.kind === 'mm') && p.min !== undefined && p.max !== undefined) {
      if (p.min > p.max) out.push(`Parameter „${p.key}“: „von“ ist größer als „bis“.`);
      else if (Number(p.default) < p.min || Number(p.default) > p.max) out.push(`Parameter „${p.key}“: Der Standardwert liegt nicht zwischen von und bis.`);
    }
  }
  for (const p of v.prices ?? []) {
    if (!p.key) { out.push('Preis je Asset: Bitte einen Namen eingeben.'); continue; }
    if (!KEY_PATTERN.test(p.key.toLowerCase())) out.push(`Preis je Asset „${p.key}“: Nur Kleinbuchstaben, Ziffern und _ erlaubt, am Anfang ein Buchstabe.`);
    if (seen.has(priceVar(p.key))) out.push(`Der Name „${priceVar(p.key)}“ kommt doppelt vor.`);
    seen.add(priceVar(p.key));
  }
  for (const f of v.formulas) {
    checkKey(f.key, 'Formel');
    try { parseFormula(f.expr); } catch (e) { out.push(`Formel „${f.key}“: ${errText(e)}`); }
  }
  if (v.priceExpr.trim()) { try { parseFormula(v.priceExpr); } catch (e) { out.push(`Preisformel: ${errText(e)}`); } }
  if (v.summaryExpr?.trim()) { try { parseFormula(v.summaryExpr); } catch (e) { out.push(`Kurzbeschreibung: ${errText(e)}`); } }
  (v.parts ?? []).forEach((p, i) => {
    const name = p.name || `Bauteil ${i + 1}`;
    for (const [k, expr] of Object.entries(p)) {
      if (['name', 'shape', 'axis', 'color', 'file', 'stretchAxis'].includes(k) || !String(expr).trim()) continue;
      try { parseFormula(String(expr)); } catch (e) { out.push(`${name}: ${errText(e)}`); break; }
    }
  });
  (v.rules ?? []).forEach((rule, i) => {
    const what = `Regel ${i + 1}`;
    for (const expr of [rule.when, rule.action === 'setzen' ? rule.value : '']) {
      if (!expr.trim()) continue;
      try { parseFormula(expr); } catch (e) { out.push(`${what}: ${errText(e)}`); }
    }
    if (rule.action === 'meldung' && !rule.text.trim()) out.push(`${what}: Bitte einen Text für die Meldung eingeben.`);
    if (rule.action === 'setzen' && !rule.value.trim()) out.push(`${what}: Bitte eine Formel für den neuen Wert eingeben.`);
    if (rule.action !== 'meldung' && !v.params.some((p) => p.key.toLowerCase() === rule.target.toLowerCase())) out.push(`${what}: Bitte einen Wert wählen.`);
  });
  (v.docks ?? []).forEach((d, i) => {
    if (!d.name.trim()) out.push(`Andockpunkt ${i + 1}: Bitte einen Namen eingeben.`);
    for (const k of ['x', 'y', 'z', 'rot', 'count', 'dx', 'dy', 'dz', 'when'] as const) {
      if (!d[k].trim()) continue;
      try { parseFormula(d[k]); } catch (e) { out.push(`Andockpunkt ${d.name || i + 1}: ${errText(e)}`); break; }
    }
  });
  if (!out.length) {
    const r = evaluateVorlage(v);
    for (const [k, msg] of Object.entries(r.errors)) out.push(`Formel „${k}“: ${msg}`);
    if (r.priceError) out.push(`Preisformel: ${r.priceError}`);
    for (const [i, msg] of Object.entries(evaluateParts(v, undefined, r).errors)) out.push(`${v.parts![Number(i)].name || `Bauteil ${Number(i) + 1}`}: ${msg}`);
    for (const [i, msg] of Object.entries(evaluateDocks(v, undefined, r).errors)) out.push(`Andockpunkt ${v.docks![Number(i)].name || Number(i) + 1}: ${msg}`);
    for (const [i, msg] of Object.entries(applyRules(v, vorlageValues(v)).errors)) out.push(`Regel ${Number(i) + 1}: ${msg}`);
  }
  return out;
}

/** Beispiel zum Lernen: Rollentransporteur mit Parametern und Formeln (ohne Bauteile) */
export function exampleVorlage(): Pick<Vorlage, 'params' | 'formulas' | 'priceExpr' | 'description' | 'parts'> {
  return {
    description: 'Beispiel: Länge, Antriebe und Preis eines Rollentransporteurs',
    params: [
      { key: 'rollen', label: 'Anzahl Rollen', kind: 'int', default: 6, min: 1, max: 13 },
      { key: 'teilung', label: 'Rollenteilung', kind: 'mm', default: 800, min: 100, max: 5000 },
      { key: 'anfang', label: 'Überstand Anfang', kind: 'mm', default: 150, min: 0, max: 3000 },
      { key: 'ende', label: 'Überstand Ende', kind: 'mm', default: 150, min: 0, max: 3000 },
      { key: 'rollenlaenge', label: 'Rollenlänge', kind: 'mm', default: 1200, min: 100, max: 6000 },
      { key: 'durchmesser', label: 'Rollendurchmesser', kind: 'mm', default: 265, min: 50, max: 1000 },
      { key: 'hoehe_ok', label: 'Höhe Oberkante Rolle', kind: 'mm', default: 1000, min: 300, max: 5000 },
      {
        key: 'antrieb', label: 'Antriebsart', kind: 'choice', default: 'kette',
        choices: [{ value: 'kette', label: 'Kette' }, { value: 'zahn', label: 'Zahnriemen' }],
      },
    ],
    formulas: [
      { key: 'laenge', expr: '(rollen - 1) * teilung + anfang + ende', unit: 'mm' },
      { key: 'breite', expr: 'rollenlaenge + 54', unit: 'mm' },
      { key: 'hoehe', expr: 'hoehe_ok', unit: 'mm' },
      { key: 'antriebe', expr: 'WENN(antrieb = "zahn"; AUFRUNDEN(rollen / 3); 1)' },
    ],
    priceExpr: 'rollen * 450 + antriebe * 1800',
    parts: [
      {
        ...newPart('Rolle'), shape: 'zylinder', d: 'durchmesser', l: 'rollenlaenge', axis: 'x', color: '#a9bfd6',
        x: '0', y: '-(rollen - nr) * teilung', z: 'hoehe_ok - durchmesser / 2', count: 'rollen',
      },
      {
        ...newPart('Seitenwange'), sx: '12', sy: 'laenge', sz: '220', color: '#cfd3d8',
        x: 'WENN(nr = 1; -1; 1) * (rollenlaenge / 2 + 21)', y: 'ende - laenge / 2', z: 'hoehe_ok - durchmesser / 2 - 50', count: '2',
      },
      {
        ...newPart('Stütze'), sx: '80', sy: '80', sz: 'hoehe_ok - durchmesser / 2 - 160', color: '#8d949e',
        x: 'WENN(REST(nr; 2) = 1; -1; 1) * (rollenlaenge / 2 + 21)', y: 'WENN(nr <= 2; ende - 150; ende - laenge + 150)',
        z: '(hoehe_ok - durchmesser / 2 - 160) / 2', count: '4',
      },
      {
        ...newPart('Getriebemotor'), sx: '150', sy: '250', sz: '250', color: '#4b5563',
        x: 'rollenlaenge / 2 + 130', y: '0', z: 'hoehe_ok - durchmesser / 2', count: 'antriebe', dy: '-3 * teilung',
      },
    ],
  };
}
