/**
 * Vorlagen aus dem Baukasten: Maschinentypen als Daten (Parameter, Formeln, Preisformel).
 * Werden im Admin-Reiter „Vorlagen“ gepflegt und in der Datenbank gespeichert.
 */
import { evalFormula, FormulaError, FUNCTION_NAMES, parseFormula, type FValue } from './formula';
import { cleanValue, type ParamSpec, type ParamValues } from './parametric';

export interface FormulaDef {
  /** Name, unter dem andere Formeln das Ergebnis verwenden (klein, ohne Leerzeichen) */
  key: string;
  expr: string;
  unit?: string;
}

export interface Vorlage {
  id: string;
  name: string;
  description: string;
  params: ParamSpec[];
  formulas: FormulaDef[];
  /** Preis zusätzlich zum Grundpreis des Assets, z. B. rollen * 450 */
  priceExpr: string;
  createdAt: number;
  updatedAt: number;
}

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
export function evaluateVorlage(v: Pick<Vorlage, 'params' | 'formulas' | 'priceExpr'>, overrides?: ParamValues): VorlageResult {
  const vars: Record<string, FValue> = {};
  const values = vorlageValues(v, overrides);
  for (const p of v.params) vars[p.key.toLowerCase()] = values[p.key];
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

/** Prüft Namen und Formeln. Liefert verständliche Fehler (leer = alles in Ordnung). */
export function checkVorlage(v: Pick<Vorlage, 'name' | 'params' | 'formulas' | 'priceExpr'>): string[] {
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
  for (const f of v.formulas) {
    checkKey(f.key, 'Formel');
    try { parseFormula(f.expr); } catch (e) { out.push(`Formel „${f.key}“: ${errText(e)}`); }
  }
  if (v.priceExpr.trim()) { try { parseFormula(v.priceExpr); } catch (e) { out.push(`Preisformel: ${errText(e)}`); } }
  if (!out.length) {
    const r = evaluateVorlage(v);
    for (const [k, msg] of Object.entries(r.errors)) out.push(`Formel „${k}“: ${msg}`);
    if (r.priceError) out.push(`Preisformel: ${r.priceError}`);
  }
  return out;
}

/** Beispiel zum Lernen: Rollentransporteur mit Parametern und Formeln (ohne Bauteile) */
export function exampleVorlage(): Pick<Vorlage, 'params' | 'formulas' | 'priceExpr' | 'description'> {
  return {
    description: 'Beispiel: Länge, Antriebe und Preis eines Rollentransporteurs',
    params: [
      { key: 'rollen', label: 'Anzahl Rollen', kind: 'int', default: 6, min: 1, max: 13 },
      { key: 'teilung', label: 'Rollenteilung', kind: 'mm', default: 800, min: 100, max: 5000 },
      { key: 'anfang', label: 'Überstand Anfang', kind: 'mm', default: 150, min: 0, max: 3000 },
      { key: 'ende', label: 'Überstand Ende', kind: 'mm', default: 150, min: 0, max: 3000 },
      { key: 'rollenlaenge', label: 'Rollenlänge', kind: 'mm', default: 1200, min: 100, max: 6000 },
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
  };
}
