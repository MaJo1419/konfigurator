import { FIXED_LINE_FIELDS, OLD_Z_LABELS, type LineFieldDef, type LineFieldType } from './catalog';

/**
 * 0.085 Verkaufs-Info Layout-Designer: Aufbau des Verkaufs-Infos-Dialogs.
 * Reihenfolge der Felder (feste und eigene), Trennlinien und Bereichsüberschriften.
 * Gespeichert als ein Dokument (settings/lineLayout). Fehlt es, gilt der Standard wie bis 0.084.
 */
export type LineLayoutKind = 'field' | 'divider' | 'heading';
export interface LineLayoutItem {
  id: string;
  kind: LineLayoutKind;
  /** nur bei Feld: Schlüssel des festen Felds (name, ww, layout …) oder des eigenen Felds (LineFieldDef.key) */
  ref?: string;
  /** Feld: eigene Bezeichnung für ein festes Feld (leer = Standard); Überschrift: der Text */
  label?: string;
  /** ganze Breite statt halber Spalte */
  wide?: boolean;
  /** 0.099: nur bei festen Textfeldern – automatisch aus {Variablen} zusammensetzen (leer = von Hand) */
  template?: string;
  /** 0.306: Kriterium für den Anlagen-Vorschlag (fehlt = Standard, siehe domain/plant-match.ts) */
  match?: import('./plant-match').MatchRule;
}
export interface LineLayout {
  items: LineLayoutItem[];
  updatedAt?: number;
  /** 0.309: Layout kennt schon „Höhe Sägeboden“/„Höhe Stahlträger“ (danach nicht mehr von selbst einfügen, falls entfernt) */
  heights?: boolean;
}

/** Feld, wie es im Dialog erscheint */
export interface LineFieldView {
  key: string;
  label: string;
  /** Standard-Bezeichnung (vor dem Umbenennen) */
  base: string;
  /** Kurzname für die Spalte der Anlagenübersicht */
  short: string;
  type: LineFieldType;
  unit?: string;
  options?: string[];
  fixed: boolean;
  /** 0.099: Vorlage mit {Variablen} – das Feld wird automatisch gefüllt und ist im Dialog schreibgeschützt */
  template?: string;
}
export type LineLayoutEntry =
  | { item: LineLayoutItem; kind: 'field'; field: LineFieldView }
  | { item: LineLayoutItem; kind: 'divider' }
  | { item: LineLayoutItem; kind: 'heading'; text: string };

/** Felder, die standardmäßig über die ganze Breite gehen */
const WIDE_DEFAULT = new Set(['name', 'ww', 'z']);
/** 0.309: neue feste Höhenfelder – fehlen sie in einem gespeicherten Layout, stehen sie gleich nach „Oberkante Sägeboden“ */
const AFTER_Z = ['floorT', 'beamH'];
/** Das Namensfeld kann nicht entfernt werden – jede Anlage braucht einen Namen */
export const REQUIRED_LINE_FIELD = 'name';

export const isFixedLineField = (key: string) => FIXED_LINE_FIELDS.some((f) => f.key === key);

let seq = 0;
export function newLayoutId(kind: LineLayoutKind): string {
  seq = (seq + 1) % 1000;
  return `${kind[0]}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

/** Standard-Aufbau: feste Felder wie bis 0.084, eigene Felder vor „Oberkante Sägeboden“ */
export function defaultLineLayout(fields: LineFieldDef[]): LineLayout {
  const f = (ref: string): LineLayoutItem => ({ id: `f-${ref}`, kind: 'field', ref, ...(WIDE_DEFAULT.has(ref) ? { wide: true } : {}) });
  const fixed = FIXED_LINE_FIELDS.map((x) => x.key);
  return {
    items: [
      ...fixed.filter((k) => k !== 'z' && !AFTER_Z.includes(k)).map(f),
      ...fields.map((x) => f(x.key)),
      f('z'),
      ...AFTER_Z.map(f),
    ],
  };
}

function view(ref: string, item: LineLayoutItem, fields: LineFieldDef[]): LineFieldView | null {
  const fx = FIXED_LINE_FIELDS.find((x) => x.key === ref);
  if (fx) {
    // 0.309 (Basti): Feld 'z' heißt überall „Oberkante Sägeboden“ – alte Umbenennungen im Layout gelten nicht mehr
    const own = ref === 'z' && OLD_Z_LABELS.includes(item.label?.trim() ?? '') ? '' : item.label?.trim();
    const label = own || fx.label;
    const template = fx.type === 'text' && item.template?.trim() ? item.template.trim() : undefined;
    return { key: ref, label, base: fx.label, short: own || fx.short, type: fx.type, unit: fx.unit, fixed: true, ...(template ? { template } : {}) };
  }
  const own = fields.find((x) => x.key === ref);
  if (!own) return null;
  const template = own.type === 'auto' ? own.template?.trim() ?? '' : undefined;
  return { key: ref, label: own.label, base: own.label, short: own.label, type: own.type, unit: own.unit, options: own.options, fixed: false,
    ...(template !== undefined ? { template } : {}) };
}

/**
 * Layout auflösen: Verweise auf gelöschte Felder fallen weg, doppelte Felder zählen nur einmal,
 * das Namensfeld ist immer dabei (fehlt es, steht es oben).
 */
export function resolveLineLayout(layout: LineLayout | null | undefined, fields: LineFieldDef[]): LineLayoutEntry[] {
  let items = layout?.items ?? defaultLineLayout(fields).items;
  // 0.309: Höhe Sägeboden / Höhe Stahlträger in alten Layouts gleich hinter „Oberkante Sägeboden“ (sonst ans Ende)
  const miss = layout?.heights ? [] : AFTER_Z.filter((k) => !items.some((x) => x.kind === 'field' && x.ref === k));
  if (miss.length) {
    const add = miss.map((k): LineLayoutItem => ({ id: `f-${k}`, kind: 'field', ref: k }));
    const at = items.findIndex((x) => x.kind === 'field' && x.ref === 'z');
    items = at < 0 ? [...items, ...add] : [...items.slice(0, at + 1), ...add, ...items.slice(at + 1)];
  }
  const seen = new Set<string>();
  const out: LineLayoutEntry[] = [];
  for (const item of items) {
    if (item.kind === 'divider') out.push({ item, kind: 'divider' });
    else if (item.kind === 'heading') out.push({ item, kind: 'heading', text: item.label?.trim() || 'Überschrift' });
    else if (item.ref && !seen.has(item.ref)) {
      const field = view(item.ref, item, fields);
      if (field) { seen.add(item.ref); out.push({ item, kind: 'field', field }); }
    }
  }
  if (!seen.has(REQUIRED_LINE_FIELD)) {
    const item: LineLayoutItem = { id: 'f-name', kind: 'field', ref: REQUIRED_LINE_FIELD, wide: true };
    out.unshift({ item, kind: 'field', field: view(REQUIRED_LINE_FIELD, item, fields)! });
  }
  return out;
}

/** nur die Felder in Layout-Reihenfolge (Spalten der Anlagenübersicht) */
export function layoutFields(layout: LineLayout | null | undefined, fields: LineFieldDef[]): LineFieldView[] {
  return resolveLineLayout(layout, fields).flatMap((e) => (e.kind === 'field' ? [e.field] : []));
}

/** Felder, die (noch) nicht im Layout stehen – im Designer zum Hinzufügen */
export function unusedLineFields(layout: LineLayout | null | undefined, fields: LineFieldDef[]): LineFieldView[] {
  const used = new Set(layoutFields(layout, fields).map((f) => f.key));
  const all = [...FIXED_LINE_FIELDS.map((f) => f.key), ...fields.map((f) => f.key)];
  return all.filter((k) => !used.has(k)).map((k) => view(k, { id: '', kind: 'field', ref: k }, fields)!).filter(Boolean);
}

/** Layout fürs Speichern säubern: tote Verweise raus, keine leeren Felder */
export function cleanLineLayout(entries: LineLayoutItem[], fields: LineFieldDef[]): LineLayout {
  const items = resolveLineLayout({ items: entries, heights: true }, fields).map((e) => {
    const it: LineLayoutItem = { id: e.item.id, kind: e.item.kind };
    if (e.item.ref) it.ref = e.item.ref;
    if (e.item.label?.trim()) it.label = e.item.label.trim();
    if (e.item.wide) it.wide = true;
    if (e.item.template?.trim()) it.template = e.item.template.trim();
    if (e.item.match) {
      const m = e.item.match;
      it.match = { on: !!m.on, ...(m.mode ? { mode: m.mode } : {}), ...(Number.isFinite(m.tol) ? { tol: m.tol } : {}),
        ...(m.weight && m.weight !== 1 ? { weight: m.weight } : {}), ...(m.hint?.trim() ? { hint: m.hint.trim() } : {}) };
    }
    return it;
  });
  return { items, updatedAt: Date.now(), heights: true };
}
