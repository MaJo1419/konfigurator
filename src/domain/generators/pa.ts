/**
 * 0.105 PA-Editor (Basti 2026-11-12): eine parametrische Baugruppe wird komplett im Admin angelegt –
 * eigene Variablen und Elemente (Quader, Zylinder), jedes Maß als Zahl oder Variable (± × Zahl),
 * Wiederholen entlang einer Achse, ein-/ausblenden. Nichts kommt aus Solid Edge.
 * Koordinaten: Nullpunkt der PA = Ursprung (mm), Y = Förderrichtung, Z = oben. Position = Mittelpunkt des Elements.
 * Reine Daten und Rechenregeln, keine Grafik.
 */
import type { V3 } from '../ports';
import type { GenDerived, GenFamily, GenParamDef, GenValues } from './types';

/** Zahl oder Variable mit Rechenschritt, z. B. { ref: 'teilung', op: '*', n: 2 } = Teilung × 2 */
export interface PaExpr { ref?: string; op?: '+' | '-' | '*'; n: number }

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
}

export type PaAxis = 'x' | 'y' | 'z';
export type PaShape = 'quader' | 'zylinder';

export interface PaElement {
  id: string;
  name: string;
  shape: PaShape;
  /** false = ausgeblendet (👁) */
  visible: boolean;
  /** Quader: Breite X, Länge Y, Höhe Z; Zylinder: x = Durchmesser, y = Länge (entlang `axis`) */
  size: { x: PaExpr; y: PaExpr; z: PaExpr };
  /** Zylinder: Achse */
  axis?: PaAxis;
  /** Mittelpunkt */
  pos: { x: PaExpr; y: PaExpr; z: PaExpr };
  /** Drehung in Grad um X, Y, Z (um den Mittelpunkt) */
  rot?: [number, number, number];
  color: string;
  /** Wiederholen: Anzahl Stück insgesamt (1 = nur das Original), Abstand von Mitte zu Mitte, Achse */
  repeat?: { count: PaExpr; pitch: PaExpr; axis: PaAxis };
}

export interface PaDef { vars: PaVar[]; elements: PaElement[] }

export const PA_FAMILY_ID = 'pa';
export const MAX_REPEAT = 200;

export const num = (n: number): PaExpr => ({ n });

/** Wert eines Ausdrucks; unbekannte Variable zählt als 0 */
export function evalExpr(e: PaExpr | undefined, values: GenValues): number {
  if (!e) return 0;
  const n = Number.isFinite(e.n) ? e.n : 0;
  if (!e.ref) return n;
  const v = Number(values[e.ref]);
  const base = Number.isFinite(v) ? v : 0;
  if (e.op === '*') return base * n;
  if (e.op === '-') return base - n;
  return base + n;
}

/** Ausdruck als Text, z. B. „Teilung × 2“ */
export function exprText(e: PaExpr, vars: PaVar[]): string {
  const fmt = (x: number) => x.toLocaleString('de-DE');
  if (!e.ref) return fmt(e.n);
  const name = vars.find((v) => v.id === e.ref)?.name ?? '?';
  if (e.op === '*') return e.n === 1 ? name : `${name} × ${fmt(e.n)}`;
  if (!e.n) return name;
  return `${name} ${e.op === '-' ? '−' : '+'} ${fmt(e.n)}`;
}

export interface PaInstance {
  el: PaElement;
  /** Nummer der Wiederholung (0 = Original) */
  k: number;
  center: V3;
  /** Quader: [X, Y, Z]; Zylinder: [Durchmesser, Länge, –] */
  size: [number, number, number];
}

/** Alle sichtbaren Stücke mit ausgerechneten Maßen (Grundlage für 3D und Außenmaße) */
export function paInstances(def: PaDef, values: GenValues, withHidden = false): PaInstance[] {
  const out: PaInstance[] = [];
  for (const el of def.elements ?? []) {
    if (!el.visible && !withHidden) continue;
    const size: [number, number, number] = [evalExpr(el.size.x, values), evalExpr(el.size.y, values), evalExpr(el.size.z, values)].map((v) => Math.max(0, v)) as [number, number, number];
    const c: V3 = [evalExpr(el.pos.x, values), evalExpr(el.pos.y, values), evalExpr(el.pos.z, values)];
    const count = el.repeat ? Math.max(0, Math.min(MAX_REPEAT, Math.round(evalExpr(el.repeat.count, values)))) : 1;
    const pitch = el.repeat ? evalExpr(el.repeat.pitch, values) : 0;
    const ai = el.repeat ? 'xyz'.indexOf(el.repeat.axis) : 0;
    for (let k = 0; k < count; k++) {
      const center = [...c] as V3;
      center[ai] += k * pitch;
      out.push({ el, k, center, size });
    }
  }
  return out;
}

/** Halbe Ausdehnung eines Stücks in X/Y/Z (Drehung: umschließender Kasten) */
function halfExtent(i: PaInstance): V3 {
  const { el, size } = i;
  let h: V3;
  if (el.shape === 'zylinder') {
    const r = size[0] / 2, l = size[1] / 2;
    const ax = el.axis ?? 'z';
    h = ax === 'x' ? [l, r, r] : ax === 'y' ? [r, l, r] : [r, r, l];
  } else h = [size[0] / 2, size[1] / 2, size[2] / 2];
  const rot = el.rot ?? [0, 0, 0];
  if (!rot.some((d) => d % 360)) return h;
  // gedreht: Kasten aus der Drehmatrix (|R| · h)
  const [a, b, c] = rot.map((d) => (d * Math.PI) / 180);
  const R = rotMatrix(a, b, c);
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

/** Umschließender Kasten aller sichtbaren Stücke; leer = null */
export function paBounds(def: PaDef, values: GenValues): { min: V3; max: V3 } | null {
  const list = paInstances(def, values);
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

/** Familie „PA“ einer Maschine: Variablen = Parameter, keine Preisbausteine (kommen in Schritt 5) */
export function paFamily(def: PaDef | undefined): GenFamily {
  const d: PaDef = def ?? { vars: [], elements: [] };
  const params: GenParamDef[] = d.vars.map((v) => ({
    key: v.id, label: v.name || 'Variable', kind: 'number', unit: v.unit || undefined,
    default: v.default, min: Math.min(v.min, v.max), max: Math.max(v.min, v.max), step: v.step > 0 ? v.step : 1, editable: v.editable !== false,
  }));
  return {
    id: PA_FAMILY_ID,
    code: 'PA',
    name: 'Eigene PA (Elemente)',
    params,
    prices: [],
    derive(values: GenValues): GenDerived {
      const b = paBounds(d, values);
      const box = b ?? { min: [-500, -500, 0] as V3, max: [500, 500, 1000] as V3 };
      const warnings: string[] = [];
      if (!b) warnings.push('Noch keine sichtbaren Elemente.');
      for (const el of d.elements) {
        const n = el.repeat ? Math.round(evalExpr(el.repeat.count, values)) : 1;
        if (n > MAX_REPEAT) warnings.push(`${el.name}: höchstens ${MAX_REPEAT} Wiederholungen.`);
      }
      const vars = d.vars.map((v) => `${v.name} ${fmt(Number(values[v.id]))}${v.unit ? ` ${v.unit}` : ''}`);
      return {
        dims: { laenge: box.max[1] - box.min[1], breite: box.max[0] - box.min[0], hoehe: box.max[2] - box.min[2] },
        counts: {},
        summary: [...vars, `L ${fmt(box.max[1] - box.min[1])} × B ${fmt(box.max[0] - box.min[0])} × H ${fmt(box.max[2] - box.min[2])} mm`].join(' · '),
        portBox: box,
        warnings,
      };
    },
  };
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
export function newVar(name = 'Variable'): PaVar {
  return { id: paId('v'), name, default: 0, min: 0, max: 10000, step: 1, editable: true };
}
