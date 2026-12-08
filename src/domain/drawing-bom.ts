/**
 * 0.135 Stückliste auf der Zeichnung (Basti, 2026-11-13): Tabelle aus den Positionen der Anlage,
 * Spalten frei wählbar (auch die Infofelder wie Motorleistung), dazu eine freie Spalte zum selbst Ausfüllen.
 * Gleiche Maschinen lassen sich zu einer Zeile mit Menge zusammenfassen.
 * Reine Rechenregeln (Spalten, Breiten, Zeilen) – gezeichnet wird in drawing-sheet.ts.
 */

/** Eine Position der Anlage, wie sie die Stückliste braucht */
export interface BomRow {
  uid: string;
  /** 010, 020 … */
  pos: string;
  /** Kurzzeichen, z. B. RT1 */
  tag: string;
  /** Maschinenname */
  name: string;
  /** Kategorie · Maschinenart */
  type: string;
  /** Maße (parametrische Bauteile) */
  specs: string;
  /** Maschinencode (leer, wenn das Asset keine Code-Vorlage hat) */
  code?: string;
  /** gewähltes Zubehör, kommagetrennt */
  acc: string;
  /** Bereich (Name) */
  area: string;
  /** Gesamtpreis der Position (€) */
  price: number;
  /** Infofelder: Schlüssel → fertiger Text (mit Einheit) */
  fields: Record<string, string>;
  /** gleicher Schlüssel = gleiche Maschine (zum Zusammenfassen) */
  same: string;
  /** 0.286: Menge dieser Zeile (fehlt = 1), z. B. Anzahl Zaun-Türen */
  qty?: number;
}

/** Infofeld, das als Spalte gewählt werden kann (nur solche mit Wert in der Anlage) */
export interface BomField { key: string; label: string }

/** Gespeicherte Einstellung der Stückliste (Teil der Zeichnung) */
export interface BomCfg {
  on: boolean;
  /** rechte untere Ecke auf dem Blatt (mm); null = automatisch über dem Schriftkopf */
  x: number | null;
  y: number | null;
  /** gewählte Spalten (Schlüssel aus BOM_COLS bzw. „f:<Infofeld>“) */
  cols: string[];
  /** freie Spalte: Text je Zeile (Schlüssel = uid der ersten Position der Zeile) */
  notes: Record<string, string>;
  /** Überschrift der freien Spalte */
  noteTitle: string;
  /** gleiche Maschinen zu einer Zeile mit Menge zusammenfassen */
  merge: boolean;
  /** Schrifthöhe mm */
  size: number;
  /** 0.136 von Hand gezogene Spaltenbreiten (mm) je Spalte; fehlt = automatisch */
  widths: Record<string, number>;
  /** 0.136 ausgeschlossene Maschinen (uid) – stehen nicht in der Stückliste */
  exclude: string[];
}

export const BOM_COLS: { key: string; label: string; hint?: string }[] = [
  { key: 'pos', label: 'Pos.' },
  { key: 'qty', label: 'Menge' },
  { key: 'tag', label: 'Kurzzeichen' },
  { key: 'name', label: 'Benennung', hint: 'Maschinenname aus dem Katalog' },
  { key: 'type', label: 'Art', hint: 'Kategorie · Maschinenart' },
  { key: 'specs', label: 'Maße', hint: 'Maße der parametrischen Bauteile' },
  { key: 'code', label: 'Maschinencode', hint: 'Code je Ausführung für Fertigung/SAP' },
  { key: 'acc', label: 'Zubehör', hint: 'gewähltes Zubehör / Optionen' },
  { key: 'area', label: 'Bereich' },
  { key: 'price', label: 'Preis' },
  { key: 'note', label: 'Info', hint: 'freie Spalte zum selbst Ausfüllen' },
];
export const BOM_SIZES = [2, 2.5, 3.5];

export function newBomCfg(): BomCfg {
  return { on: true, x: null, y: null, cols: ['pos', 'qty', 'tag', 'name', 'note'], notes: {}, noteTitle: 'Info', merge: false, size: 2.5, widths: {}, exclude: [] };
}

/** gespeicherten Stand lesen (fehlende Werte ergänzen) */
export function normalizeBom(raw: unknown): BomCfg | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<BomCfg>;
  const d = newBomCfg();
  return {
    on: r.on !== false,
    x: typeof r.x === 'number' ? r.x : null,
    y: typeof r.y === 'number' ? r.y : null,
    cols: Array.isArray(r.cols) ? r.cols.filter((c) => typeof c === 'string') : d.cols,
    notes: r.notes && typeof r.notes === 'object' ? { ...r.notes } : {},
    noteTitle: typeof r.noteTitle === 'string' ? r.noteTitle : d.noteTitle,
    merge: !!r.merge,
    size: BOM_SIZES.includes(r.size as number) ? (r.size as number) : d.size,
    widths: r.widths && typeof r.widths === 'object' ? { ...r.widths } : {},
    exclude: Array.isArray(r.exclude) ? r.exclude.filter((x) => typeof x === 'string') : [],
  };
}

/** alle wählbaren Spalten in fester Reihenfolge: Grundspalten, Infofelder vor Preis und Info */
export function bomColumns(fields: BomField[]): { key: string; label: string; hint?: string }[] {
  const at = BOM_COLS.findIndex((c) => c.key === 'price');
  return [...BOM_COLS.slice(0, at), ...fields.map((f) => ({ key: `f:${f.key}`, label: f.label })), ...BOM_COLS.slice(at)];
}

export interface BomLine {
  /** uid der ersten Position (Schlüssel für die freie Spalte) */
  key: string;
  uids: string[];
  cells: Record<string, string>;
}

const euro = (v: number) => `${Math.round(v).toLocaleString('de-DE')} €`;

/** Positionsnummern kurz: 010, 020, 030, 050 → „010–030, 050“ (nur bei Zehnerschritten) */
export function posRange(list: string[]): string {
  const nums = list.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n))) return list.join(', ');
  const out: string[] = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && nums[j + 1] === nums[j] + 10) j++;
    out.push(j - i >= 2 ? `${list[i]}–${list[j]}` : list.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return out.join(', ');
}

/** Zeilen der Stückliste (bei „zusammenfassen“ eine Zeile je gleicher Maschine, Menge = Anzahl) */
export function bomLines(all: BomRow[], cfg: Pick<BomCfg, 'merge' | 'notes'> & { exclude?: string[] }): BomLine[] {
  const out = new Set(cfg.exclude ?? []);
  const rows = all.filter((r) => !out.has(r.uid));
  const groups: BomRow[][] = [];
  if (cfg.merge) {
    const by = new Map<string, BomRow[]>();
    for (const r of rows) {
      let g = by.get(r.same);
      if (!g) { by.set(r.same, (g = [])); groups.push(g); }
      g.push(r);
    }
  } else groups.push(...rows.map((r) => [r]));
  return groups.map((g) => {
    const r = g[0];
    const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].join(', ');
    const cells: Record<string, string> = {
      pos: g.length > 1 ? posRange(g.map((x) => x.pos)) : r.pos,
      qty: String(g.reduce((s, x) => s + (x.qty ?? 1), 0)),
      tag: g.map((x) => x.tag).filter(Boolean).join(', '),
      name: r.name, type: r.type, specs: r.specs, code: g.length > 1 ? uniq(g.map((x) => x.code ?? '')) : r.code ?? '', acc: r.acc,
      area: uniq(g.map((x) => x.area)),
      price: euro(g.reduce((s, x) => s + x.price, 0)),
      note: cfg.notes[r.uid] ?? '',
    };
    for (const k of Object.keys(r.fields)) cells[`f:${k}`] = g.length > 1 ? uniq(g.map((x) => x.fields[k] ?? '')) : r.fields[k];
    return { key: r.uid, uids: g.map((x) => x.uid), cells };
  });
}

export interface BomTable {
  cols: { key: string; label: string; w: number; right: boolean }[];
  lines: { key: string; cells: string[] }[];
  /** Schrifthöhe, Zeilenhöhe, Kopfhöhe, Gesamtmaße (mm) */
  size: number; rowH: number; headH: number; w: number; h: number;
}

/** grobe Textbreite (Helvetica/Roboto ≈ 0,6 em je Zeichen, eher großzügig) */
export const textW = (t: string, size: number) => t.length * size * 0.6;
/** Text auf Breite kürzen („…“) */
export function clip(t: string, size: number, w: number): string {
  if (textW(t, size) <= w) return t;
  const n = Math.max(1, Math.floor(w / (size * 0.6)) - 1);
  return `${t.slice(0, n).trimEnd()}…`;
}

const MAX_W: Record<string, number> = { pos: 40, qty: 14, tag: 40, name: 75, type: 60, specs: 80, acc: 70, area: 45, price: 30, note: 70 };
/** 0.136 schmalste Spalte beim Ziehen (mm) */
export const BOM_MIN_W = 5;
const RIGHT = new Set(['qty', 'price']);

/** Tabelle mit Spaltenbreiten aus dem Inhalt; freie Spalte mindestens 35 mm (Platz zum Ausfüllen) */
export function bomTable(rows: BomRow[], fields: BomField[], cfg: BomCfg): BomTable {
  const all = bomColumns(fields);
  const chosen = all.filter((c) => cfg.cols.includes(c.key));
  const lines = bomLines(rows, cfg);
  const size = cfg.size, pad = size * 0.6;
  const cols = chosen.map((c) => {
    const label = c.key === 'note' ? (cfg.noteTitle.trim() || 'Info') : c.label;
    const need = Math.max(textW(label, size), ...lines.map((l) => textW(l.cells[c.key] ?? '', size))) + 2 * pad;
    const min = c.key === 'note' ? 35 : 8;
    const max = MAX_W[c.key] ?? 50;
    const own = cfg.widths?.[c.key];
    const w = own ? Math.max(BOM_MIN_W, own) : Math.ceil(Math.min(max, Math.max(min, need)));
    // Infofeld mit Zahlen (z. B. „5,5 kW“) rechtsbündig
    const numeric = c.key.startsWith('f:') && lines.every((l) => !l.cells[c.key] || /^-?\d/.test(l.cells[c.key]));
    return { key: c.key, label: clip(label, size, w - 2 * pad), w, right: RIGHT.has(c.key) || numeric };
  });
  const rowH = Math.round(size * 2.2 * 10) / 10, headH = rowH + 1;
  return {
    cols,
    lines: lines.map((l) => ({ key: l.key, cells: cols.map((c) => clip(l.cells[c.key] ?? '', size, c.w - 2 * pad)) })),
    size, rowH, headH,
    w: cols.reduce((s, c) => s + c.w, 0),
    h: headH + lines.length * rowH,
  };
}
