/**
 * Formel-Rechner in Excel-Schreibweise mit deutschen Funktionsnamen.
 *
 *   (rollen - 1) * teilung + anfang + ende
 *   WENN(antrieb = "zahn"; AUFRUNDEN(rollen / 3); 1)
 *
 * - Argumente werden wie im deutschen Excel mit Semikolon getrennt, Dezimalzeichen Komma oder Punkt.
 * - Namen (Parameter, andere Formeln) und Funktionen: Groß-/Kleinschreibung egal.
 * - Kein eval: Die Formel wird selbst zerlegt und berechnet, sie kann nichts anderes ausführen.
 */

export type FValue = number | string | boolean;

export class FormulaError extends Error {
  constructor(message: string, public pos?: number) { super(message); }
}

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'var'; name: string; pos: number }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'call'; name: string; args: Node[]; pos: number };

type Tok = { k: 'num' | 'str' | 'id' | 'op' | 'end'; v: string; pos: number };

const ID_START = /[A-Za-zÄÖÜäöüß_]/;
const ID_PART = /[A-Za-z0-9ÄÖÜäöüß_]/;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^[0-9]*(?:[.,][0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(src.slice(i))!;
      out.push({ k: 'num', v: m[0].replace(',', '.'), pos: i });
      i += m[0].length;
      continue;
    }
    if (c === '"') {
      let s = '';
      let j = i + 1;
      for (;;) {
        if (j >= src.length) throw new FormulaError('Text ohne schließendes Anführungszeichen', i);
        if (src[j] === '"') {
          if (src[j + 1] === '"') { s += '"'; j += 2; continue; } // "" = Anführungszeichen im Text
          break;
        }
        s += src[j++];
      }
      out.push({ k: 'str', v: s, pos: i });
      i = j + 1;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < src.length && ID_PART.test(src[j])) j++;
      out.push({ k: 'id', v: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<>' || two === '<=' || two === '>=') { out.push({ k: 'op', v: two, pos: i }); i += 2; continue; }
    if ('+-*/^&=<>();'.includes(c)) { out.push({ k: 'op', v: c, pos: i }); i++; continue; }
    if (c === ',') throw new FormulaError('Argumente bitte mit Semikolon ; trennen (wie im deutschen Excel)', i);
    throw new FormulaError(`Unerwartetes Zeichen „${c}“`, i);
  }
  out.push({ k: 'end', v: '', pos: src.length });
  return out;
}

/** Formel zerlegen. Wirft FormulaError bei Schreibfehlern. */
export function parseFormula(src: string): Node {
  const toks = tokenize(src.trim().replace(/^=/, ''));
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek().k === 'op' && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError(`„${v}“ erwartet${peek().k === 'end' ? ' (Formel endet zu früh)' : ''}`, peek().pos);
    p++;
  };
  // Rangfolge wie in Excel: Vergleich < & < + - < * / < ^ < Vorzeichen
  const levels: string[][] = [['=', '<>', '<', '>', '<=', '>='], ['&'], ['+', '-'], ['*', '/'], ['^']];
  const binary = (lvl: number): Node => {
    if (lvl >= levels.length) return unary();
    let a = binary(lvl + 1);
    while (peek().k === 'op' && levels[lvl].includes(peek().v)) {
      const op = toks[p++].v;
      const b = op === '^' ? binary(lvl) : binary(lvl + 1); // ^ rechtsassoziativ
      a = { t: 'bin', op, a, b };
    }
    return a;
  };
  const unary = (): Node => {
    if (isOp('-') || isOp('+')) { const op = toks[p++].v; return { t: 'un', op, a: unary() }; }
    return primary();
  };
  const primary = (): Node => {
    const tk = peek();
    if (tk.k === 'num') { p++; return { t: 'num', v: Number(tk.v) }; }
    if (tk.k === 'str') { p++; return { t: 'str', v: tk.v }; }
    if (tk.k === 'id') {
      p++;
      const up = tk.v.toUpperCase();
      if (isOp('(')) {
        p++;
        const args: Node[] = [];
        if (!isOp(')')) {
          for (;;) { args.push(binary(0)); if (isOp(';')) { p++; continue; } break; }
        }
        expect(')');
        return { t: 'call', name: up, args, pos: tk.pos };
      }
      if (up === 'WAHR') return { t: 'bool', v: true };
      if (up === 'FALSCH') return { t: 'bool', v: false };
      return { t: 'var', name: tk.v.toLowerCase(), pos: tk.pos };
    }
    if (isOp('(')) { p++; const e = binary(0); expect(')'); return e; }
    if (tk.k === 'end') throw new FormulaError('Formel ist leer oder endet zu früh', tk.pos);
    throw new FormulaError(`Unerwartet: „${tk.v}“`, tk.pos);
  };
  const node = binary(0);
  if (peek().k !== 'end') throw new FormulaError(`Unerwartet: „${peek().v}“`, peek().pos);
  return node;
}

/** Namen, die eine Formel verwendet (klein geschrieben) */
export function formulaNames(node: Node, out = new Set<string>()): Set<string> {
  if (node.t === 'var') out.add(node.name);
  else if (node.t === 'un') formulaNames(node.a, out);
  else if (node.t === 'bin') { formulaNames(node.a, out); formulaNames(node.b, out); }
  else if (node.t === 'call') node.args.forEach((a) => formulaNames(a, out));
  return out;
}

const toNum = (v: FValue): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v.replace(',', '.'));
  if (v.trim() === '' || !Number.isFinite(n)) throw new FormulaError(`„${v}“ ist keine Zahl`);
  return n;
};
const toBool = (v: FValue): boolean => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : v.toUpperCase() === 'WAHR');
const toStr = (v: FValue): string => (typeof v === 'boolean' ? (v ? 'WAHR' : 'FALSCH') : typeof v === 'number' ? String(v).replace('.', ',') : v);
const roundTo = (x: number, n: number, fn: (v: number) => number) => {
  const f = 10 ** Math.trunc(n);
  return fn(Math.abs(x) * f) / f * Math.sign(x) + 0;
};

type Fn = { min: number; max: number; f: (a: FValue[]) => FValue };
const num1 = (f: (x: number) => number): Fn => ({ min: 1, max: 1, f: (a) => f(toNum(a[0])) });
const FUNCS: Record<string, Fn> = {
  WENN: { min: 2, max: 3, f: () => 0 }, // wird faul berechnet, siehe evalNode
  UND: { min: 1, max: 99, f: (a) => a.every(toBool) },
  ODER: { min: 1, max: 99, f: (a) => a.some(toBool) },
  NICHT: { min: 1, max: 1, f: (a) => !toBool(a[0]) },
  MIN: { min: 1, max: 99, f: (a) => Math.min(...a.map(toNum)) },
  MAX: { min: 1, max: 99, f: (a) => Math.max(...a.map(toNum)) },
  SUMME: { min: 1, max: 99, f: (a) => a.map(toNum).reduce((s, x) => s + x, 0) },
  ABS: num1(Math.abs),
  RUNDEN: { min: 1, max: 2, f: (a) => roundTo(toNum(a[0]), a[1] === undefined ? 0 : toNum(a[1]), Math.round) },
  AUFRUNDEN: { min: 1, max: 2, f: (a) => roundTo(toNum(a[0]), a[1] === undefined ? 0 : toNum(a[1]), (v) => Math.ceil(v - 1e-9)) },
  ABRUNDEN: { min: 1, max: 2, f: (a) => roundTo(toNum(a[0]), a[1] === undefined ? 0 : toNum(a[1]), (v) => Math.floor(v + 1e-9)) },
  GANZZAHL: num1(Math.floor),
  REST: {
    min: 2, max: 2,
    f: (a) => {
      const x = toNum(a[0]); const d = toNum(a[1]);
      if (d === 0) throw new FormulaError('REST: Teilen durch 0');
      return x - d * Math.floor(x / d); // wie Excel: Vorzeichen des Teilers
    },
  },
  WURZEL: num1((x) => { if (x < 0) throw new FormulaError('WURZEL aus negativer Zahl'); return Math.sqrt(x); }),
  POTENZ: { min: 2, max: 2, f: (a) => toNum(a[0]) ** toNum(a[1]) },
  PI: { min: 0, max: 0, f: () => Math.PI },
  SIN: num1(Math.sin), COS: num1(Math.cos), TAN: num1(Math.tan),
  ARCSIN: num1(Math.asin), ARCCOS: num1(Math.acos), ARCTAN: num1(Math.atan),
  BOGENMASS: num1((x) => (x * Math.PI) / 180),
  GRAD: num1((x) => (x * 180) / Math.PI),
  /** TEXTVERKETTEN(Trennzeichen; leere_ignorieren; Text1; …) wie in Excel */
  TEXTVERKETTEN: {
    min: 3, max: 99,
    f: (a) => a.slice(2).map(toStr).filter((s) => !toBool(a[1]) || s !== '').join(toStr(a[0])),
  },
};
export const FUNCTION_NAMES = Object.keys(FUNCS);

/** Formel berechnen. `lookup` liefert den Wert eines Namens (klein geschrieben) oder wirft. */
export function evalFormula(node: Node, lookup: (name: string) => FValue): FValue {
  const ev = (n: Node): FValue => {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'var': return lookup(n.name);
      case 'un': { const v = toNum(ev(n.a)); return n.op === '-' ? -v : v; }
      case 'bin': {
        const a = ev(n.a); const b = ev(n.b);
        switch (n.op) {
          case '+': return toNum(a) + toNum(b);
          case '-': return toNum(a) - toNum(b);
          case '*': return toNum(a) * toNum(b);
          case '/': { const d = toNum(b); if (d === 0) throw new FormulaError('Teilen durch 0'); return toNum(a) / d; }
          case '^': return toNum(a) ** toNum(b);
          case '&': return toStr(a) + toStr(b);
          default: {
            const c = compare(a, b);
            return n.op === '=' ? c === 0 : n.op === '<>' ? c !== 0 : n.op === '<' ? c < 0 : n.op === '>' ? c > 0 : n.op === '<=' ? c <= 0 : c >= 0;
          }
        }
      }
      case 'call': {
        const fn = FUNCS[n.name];
        if (!fn) throw new FormulaError(`Unbekannte Funktion „${n.name}“`, n.pos);
        if (n.args.length < fn.min || n.args.length > fn.max) {
          throw new FormulaError(`${n.name} braucht ${fn.min === fn.max ? fn.min : `${fn.min} bis ${fn.max}`} Angaben`, n.pos);
        }
        if (n.name === 'WENN') return toBool(ev(n.args[0])) ? ev(n.args[1]) : n.args[2] ? ev(n.args[2]) : false;
        return fn.f(n.args.map(ev));
      }
    }
  };
  const v = ev(node);
  if (typeof v === 'number' && !Number.isFinite(v)) throw new FormulaError('Ergebnis ist keine gültige Zahl');
  return v;
}

function compare(a: FValue, b: FValue): number {
  if (typeof a === 'string' || typeof b === 'string') {
    return toStr(a).localeCompare(toStr(b), 'de', { sensitivity: 'base' });
  }
  const x = toNum(a); const y = toNum(b);
  return Math.abs(x - y) < 1e-9 ? 0 : x < y ? -1 : 1;
}

/** Ergebnis für die Anzeige (deutsche Zahlen) */
export function formatValue(v: FValue): string {
  if (typeof v === 'boolean') return v ? 'WAHR' : 'FALSCH';
  if (typeof v === 'number') return v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
  return `„${v}“`;
}

export { toNum as formulaToNumber, toBool as formulaToBool };
