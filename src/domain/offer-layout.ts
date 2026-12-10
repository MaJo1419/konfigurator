/**
 * 0.404 Angebots-Layout-Designer (Basti, 2026-12-07): Der Admin gestaltet jede Seite des Angebots selbst.
 *
 * Ein Layout besteht aus
 *  - Seiten in fester Reihenfolge: Deckblatt und Textseiten (frei gestaltet, eine Seite) sowie Inhaltsseiten
 *    (Zusammenfassung, Positionen …), deren Inhalt der Konfigurator erzeugt und die über mehrere Blätter laufen;
 *  - Bausteinen je Seite (Text mit {Variablen}, Logo, Bild, Linie, Fläche, Zeichnung, Gesamtansicht), frei auf A4 in mm;
 *  - zwei Rahmen (Kopf/Fuß): „Erstseite“ und „Folgeseiten“, mit Briefpapier (PDF) darunter – beides abschaltbar;
 *  - Rändern für die fließenden Inhalte.
 * Variablen: Verkaufs-Infos der Anlage, globale Variablen aus dem Admin und feste Werte (Datum, Seite …).
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 */

export const A4 = { w: 210, h: 297 } as const;
/** mm → pt (PDF) */
export const MM = 72 / 25.4;

export type BlockKind = 'text' | 'logo' | 'image' | 'line' | 'rect' | 'drawing' | 'overview'
  /** 0.406 nur in der Positions-Kachel: Bild der Maschine, Liste der gewählten Optionen */
  | 'pic' | 'options';
export type Align = 'left' | 'center' | 'right';

export interface LayoutBlock {
  id: string;
  kind: BlockKind;
  /** Lage und Größe in mm, von links oben */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Text mit {Variablen} (nur kind text) */
  text?: string;
  /** Schriftgröße in pt */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  align?: Align;
  /** Text-/Linienfarbe */
  color?: string;
  /** Füllfarbe (Fläche, auch hinter Text) */
  fill?: string;
  /** Linienstärke in pt */
  lw?: number;
  /** Bild (kind image): Datei-Id im Speicher */
  file?: string;
  /** 0.406 Optionsliste: Preis je Option zeigen */
  prices?: boolean;
  /** 0.413: Text je Sprache (fehlt/leer = Wörterbuch bzw. deutsch) */
  tr?: Partial<Record<'en' | 'fr' | 'es' | 'sv', string>>;
  /** 0.415: deutscher Text geändert, Übersetzungen noch prüfen – bisheriger deutscher Text */
  trOld?: string;
}

/**
 * Seitenarten. cover/text = genau eine frei gestaltete Seite; die übrigen erzeugt der Konfigurator
 * (Haken im Angebotsfenster bleiben wie bisher) und laufen über so viele Blätter wie nötig.
 */
export type PageKind = 'cover' | 'text' | 'summary' | 'table' | 'picture' | 'details' | 'capa' | 'lists';
/** Welcher Rahmen + welches Briefpapier auf der ersten Seite dieses Abschnitts liegt (weitere Blätter: Folgeseite) */
export type PaperKind = 'first' | 'follow' | 'none';

export interface LayoutPage {
  id: string;
  kind: PageKind;
  /** Name in der Seitenliste (Textseiten: frei, z. B. „Zahlungsbedingungen“) */
  title: string;
  paper: PaperKind;
  /** Bausteine; bei Inhaltsseiten nur auf dem ersten Blatt des Abschnitts */
  blocks: LayoutBlock[];
  /** Inhaltsseiten: Inhalt beginnt auf dem ersten Blatt erst hier (mm von oben); fehlt = oberer Rand */
  top?: number;
  /** Seite vorübergehend nicht ausgeben */
  off?: boolean;
  /** 0.408: erzeugten Inhalt weglassen – Seite besteht nur aus eigenen Bausteinen (mit Variablen wie {Summe netto}) */
  own?: boolean;
}

export interface FileRef { path: string; fileName: string; sizeBytes: number }

export interface Margins { top: number; right: number; bottom: number; left: number }

export interface OfferLayout {
  pages: LayoutPage[];
  /** Kopf/Fuß der Erstseite und der Folgeseiten */
  first: LayoutBlock[];
  follow: LayoutBlock[];
  /** Ränder für fließende Inhalte (mm) */
  margins: Margins;
  /** Briefpapier als PDF; Seite 1 = Erstseite, Seite 2 (falls da) = Folgeseite, außer es gibt ein eigenes Folgeseiten-PDF */
  letterFirst?: FileRef;
  letterFollow?: FileRef;
  /** Logo (PNG/JPG), für alle Logo-Bausteine */
  logo?: FileRef;
  /** Akzentfarbe der erzeugten Inhalte (Überschriften, Pos.-Kennung) */
  accent: string;
  /** 0.406: selbst gestaltete Positions-Kachel (Positionen im Detail); fehlt = bisheriger Kasten */
  tile?: TileDesign;
  /** 0.406: selbst gestaltete Positionsübersicht; fehlt = bisherige Tabelle */
  table?: TableDesign;
  updatedAt?: number;
}

/** 0.406 Positions-Kachel: Bausteine relativ zur Kachel (mm), wird je Maschine wiederholt */
export interface TileDesign {
  /** Höhe in mm (wächst, wenn Optionen/Text mehr Platz brauchen) */
  h: number;
  /** Abstand zur nächsten Kachel (mm) */
  gap: number;
  blocks: LayoutBlock[];
  /** 0.408: Überschrift „Positionen im Detail“ weglassen */
  noTitle?: boolean;
  /** 0.408: Summenzeile am Ende weglassen */
  noSum?: boolean;
}
/** 0.406 Spalte der Positionsübersicht */
export interface TableCol {
  key: string;
  label: string;
  /** Breite in mm; 0 = Rest */
  w: number;
  align?: Align;
}
export interface TableDesign {
  cols: TableCol[];
  /** Schriftgröße pt */
  size: number;
  /** Kopfzeile Hintergrund/Schrift */
  headFill: string;
  headColor: string;
  /** jede zweite Zeile hinterlegt */
  zebra: boolean;
  /** Summenzeile unten */
  sum: boolean;
  /** Höhe des Bildes in der Spalte „Bild“ (mm) */
  picH: number;
}

/** 0.404 globale Variablen (Admin): Name → Wert, z. B. „Firma“ → „Muster GmbH“ */
export interface GlobalVar {
  name: string;
  value: string;
  /** 0.413: Wert je Sprache (leer = deutscher Wert) */
  tr?: Partial<Record<'en' | 'fr' | 'es' | 'sv', string>>;
  /** 0.415: deutscher Text geändert, Übersetzungen noch prüfen – bisheriger deutscher Text */
  trOld?: string;
}
const TR_LANGS = ['en', 'fr', 'es', 'sv'] as const;
const cleanTr = (v: unknown): GlobalVar['tr'] | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const out: NonNullable<GlobalVar['tr']> = {};
  for (const l of TR_LANGS) { const x = (v as Record<string, unknown>)[l]; if (typeof x === 'string' && x.trim()) out[l] = x; }
  return Object.keys(out).length ? out : undefined;
};

export const PAGE_KINDS: { kind: PageKind; label: string; content: boolean; hint: string }[] = [
  { kind: 'cover', label: 'Deckblatt', content: false, hint: 'eine Seite, frei gestaltet (Haken „Deckblatt“)' },
  { kind: 'text', label: 'Textseite', content: false, hint: 'eine Seite, frei gestaltet – Anschreiben, Zahlungsbedingungen, AGB …' },
  { kind: 'summary', label: 'Zusammenfassung', content: true, hint: 'Verkaufs-Infos und Preise' },
  { kind: 'table', label: 'Positionsübersicht', content: true, hint: 'Tabelle aller Positionen' },
  { kind: 'picture', label: 'Gesamtansicht', content: true, hint: 'Bild der Anlage mit Positionsnummern' },
  { kind: 'details', label: 'Positionen im Detail', content: true, hint: 'je Maschine ein Kasten' },
  { kind: 'capa', label: 'Kapazität', content: true, hint: 'Kapazität der Linie' },
  { kind: 'lists', label: 'Technische Listen', content: true, hint: 'je Infofeld eine Seite' },
];
export const isContent = (k: PageKind) => PAGE_KINDS.find((p) => p.kind === k)?.content ?? false;
export const kindLabel = (k: PageKind) => PAGE_KINDS.find((p) => p.kind === k)?.label ?? k;

export const BLOCK_KINDS: { kind: BlockKind; label: string; icon: string }[] = [
  { kind: 'text', label: 'Text', icon: 'T' },
  { kind: 'logo', label: 'Logo', icon: '◈' },
  { kind: 'image', label: 'Bild', icon: '▣' },
  { kind: 'line', label: 'Linie', icon: '―' },
  { kind: 'rect', label: 'Fläche', icon: '■' },
  { kind: 'drawing', label: 'Zeichnung der Anlage', icon: '📐' },
  { kind: 'overview', label: 'Gesamtansicht (3D)', icon: '🧊' },
];

/** feste Variablen (immer da) */
export const SYSTEM_VARS: { name: string; hint: string }[] = [
  { name: 'Datum', hint: 'heute, z. B. 07.12.2026' },
  { name: 'Anlage', hint: 'Name der Anlage' },
  { name: 'Standort', hint: 'Verkaufs-Feld mit „Standort“ im Namen' },
  { name: 'Summe netto', hint: 'Gesamtpreis (mit Montage/Elektrik)' },
  { name: 'Summe Mechanik', hint: 'alle Positionen ohne Montage/Elektrik' },
  { name: 'Montage', hint: 'Montage pauschal (0,00 € wenn nicht gewählt)' },
  { name: 'Elektrik', hint: 'Elektrik pauschal (0,00 € wenn nicht gewählt)' },
  { name: 'Summe Maschinen', hint: 'alle Maschinenpreise zusammen' },
  { name: 'Summe Optionen', hint: 'alle Optionen zusammen' },
  { name: 'Bereiche', hint: 'Anzahl Bereiche' },
  { name: 'Positionen', hint: 'Anzahl Positionen' },
  { name: 'Seite', hint: 'Seitennummer' },
  { name: 'Seiten', hint: 'Anzahl Seiten' },
  { name: 'Version', hint: 'Version des Konfigurators' },
];

let seq = 0;
export function newBlockId(prefix = 'b'): string {
  seq = (seq + 1) % 1e6;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

const txt = (id: string, x: number, y: number, w: number, h: number, text: string, o: Partial<LayoutBlock> = {}): LayoutBlock =>
  ({ id, kind: 'text', x, y, w, h, text, size: 9.5, ...o });

/** Standard-Layout: sieht aus wie das bisherige Angebot (0.129) – Startpunkt für den Admin */
export function defaultOfferLayout(): OfferLayout {
  const ACC = '#2563eb';
  const MUTED = '#57606a';
  const follow: LayoutBlock[] = [
    { id: 'f-bar', kind: 'rect', x: 0, y: 0, w: 210, h: 1.4, fill: ACC },
    txt('f-h1', 17, 8.5, 110, 5, '{Kunde}', { size: 7.5, bold: true, color: MUTED }),
    txt('f-h2', 120, 8.5, 73, 5, 'Layout {Layoutnummer}', { size: 7.5, color: MUTED, align: 'right' }),
    txt('f-f1', 17, 284, 70, 5, 'Angebot · {Anlage}', { size: 7.5, color: MUTED }),
    txt('f-f2', 70, 284, 70, 5, '{Datum} · Konfigurator {Version}', { size: 7.5, color: MUTED, align: 'center' }),
    txt('f-f3', 140, 284, 53, 5, 'Seite {Seite} von {Seiten}', { size: 7.5, color: MUTED, align: 'right' }),
  ];
  const first: LayoutBlock[] = [
    { id: 'e-bar', kind: 'rect', x: 0, y: 0, w: 210, h: 3.5, fill: ACC },
    { id: 'e-bar2', kind: 'rect', x: 0, y: 293.5, w: 210, h: 3.5, fill: '#eef2f7' },
    txt('e-f1', 17, 280, 60, 4, 'Datum', { size: 8, color: MUTED }),
    txt('e-f2', 17, 284, 60, 5, '{Datum}', { bold: true }),
    txt('e-f3', 120, 280, 73, 4, 'Erstellt mit', { size: 8, color: MUTED, align: 'right' }),
    txt('e-f4', 120, 284, 73, 5, 'Konfigurator {Version}', { align: 'right' }),
  ];
  const cover: LayoutPage = {
    id: 'p-cover', kind: 'cover', title: 'Deckblatt', paper: 'first',
    blocks: [
      { id: 'c-logo', kind: 'logo', x: 143, y: 12, w: 50, h: 18, align: 'right' },
      txt('c-k', 17, 30, 120, 6, 'ANGEBOT', { size: 10, bold: true, color: ACC }),
      txt('c-t', 17, 38, 176, 14, '{Kunde} · {Standort}', { size: 28, bold: true }),
      txt('c-l', 17, 54, 176, 8, 'Layout {Layoutnummer}', { size: 15 }),
      { id: 'c-draw', kind: 'drawing', x: 17, y: 75, w: 176, h: 195, align: 'center' },
    ],
  };
  const content = (kind: PageKind): LayoutPage => ({ id: `p-${kind}`, kind, title: kindLabel(kind), paper: 'follow', blocks: [] });
  return {
    pages: [cover, content('summary'), content('table'), content('picture'), content('details'), content('capa'), content('lists')],
    first, follow,
    margins: { top: 20.5, right: 17, bottom: 20, left: 17 },
    accent: ACC,
  };
}

const num = (v: unknown, d: number, min = -1e4, max = 1e4) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const color = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : undefined);
/** 0.406: Bausteine der Positions-Kachel */
export const TILE_BLOCK_KINDS: { kind: BlockKind; label: string; icon: string }[] = [
  { kind: 'text', label: 'Text', icon: 'T' },
  { kind: 'pic', label: 'Bild der Maschine', icon: '🖼' },
  { kind: 'options', label: 'Optionen', icon: '☰' },
  { kind: 'line', label: 'Linie', icon: '―' },
  { kind: 'rect', label: 'Fläche', icon: '■' },
  { kind: 'logo', label: 'Logo', icon: '◈' },
  { kind: 'image', label: 'Bild', icon: '▣' },
];
export const blockLabel = (k: BlockKind) => [...BLOCK_KINDS, ...TILE_BLOCK_KINDS].find((b) => b.kind === k) ?? { kind: k, label: k, icon: '?' };
const KINDS = new Set<BlockKind>([...BLOCK_KINDS, ...TILE_BLOCK_KINDS].map((b) => b.kind));
const PKINDS = new Set(PAGE_KINDS.map((p) => p.kind));

/** Baustein säubern (aus der Datenbank oder vor dem Speichern); ungültig = null */
export function cleanBlock(b: unknown): LayoutBlock | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  if (!KINDS.has(o.kind as BlockKind) || typeof o.id !== 'string') return null;
  const out: LayoutBlock = {
    id: o.id, kind: o.kind as BlockKind,
    x: num(o.x, 0, -50, 260), y: num(o.y, 0, -50, 350), w: num(o.w, 20, 0.2, 400), h: num(o.h, 10, 0.2, 400),
  };
  if (out.kind === 'text') out.text = str(o.text) ?? '';
  if (typeof o.size === 'number') out.size = num(o.size, 9.5, 4, 120);
  if (o.bold === true) out.bold = true;
  if (o.italic === true) out.italic = true;
  if (o.align === 'center' || o.align === 'right' || o.align === 'left') out.align = o.align;
  const c = color(o.color); if (c) out.color = c;
  const f = color(o.fill); if (f) out.fill = f;
  if (typeof o.lw === 'number') out.lw = num(o.lw, 1, 0.1, 20);
  const file = str(o.file); if (file) out.file = file;
  if (o.prices === true) out.prices = true;
  const tr = cleanTr(o.tr); if (tr && out.kind === 'text') { out.tr = tr; if (typeof o.trOld === 'string' && o.trOld !== out.text) out.trOld = o.trOld; }
  return out;
}
const blocks = (v: unknown) => (Array.isArray(v) ? v.map(cleanBlock).filter((b): b is LayoutBlock => !!b) : []);
const fileRef = (v: unknown): FileRef | undefined => {
  const o = v as Record<string, unknown> | null;
  return o && typeof o.path === 'string' ? { path: o.path, fileName: str(o.fileName) ?? 'Datei', sizeBytes: num(o.sizeBytes, 0, 0, 1e9) } : undefined;
};

/** Layout aus der Datenbank (oder vor dem Speichern) säubern; null/Müll = null (dann gilt das bisherige Angebot) */
export function cleanOfferLayout(v: unknown): OfferLayout | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.pages)) return null;
  const pages: LayoutPage[] = [];
  for (const p of o.pages as Record<string, unknown>[]) {
    if (!p || !PKINDS.has(p.kind as PageKind) || typeof p.id !== 'string') continue;
    const kind = p.kind as PageKind;
    // erzeugte Inhalte gibt es je nur einmal
    if (isContent(kind) || kind === 'cover') if (pages.some((q) => q.kind === kind)) continue;
    const page: LayoutPage = {
      id: p.id, kind, title: str(p.title)?.trim() || kindLabel(kind),
      paper: p.paper === 'first' || p.paper === 'none' ? p.paper : 'follow',
      blocks: blocks(p.blocks),
    };
    if (typeof p.top === 'number' && isContent(kind)) page.top = num(p.top, 20, 0, 280);
    if (p.off === true) page.off = true;
    if (p.own === true && isContent(kind)) page.own = true;
    pages.push(page);
  }
  const m = (o.margins ?? {}) as Record<string, unknown>;
  const out: OfferLayout = {
    pages,
    first: blocks(o.first),
    follow: blocks(o.follow),
    margins: { top: num(m.top, 20, 0, 120), right: num(m.right, 17, 0, 80), bottom: num(m.bottom, 20, 0, 120), left: num(m.left, 17, 0, 80) },
    accent: color(o.accent) ?? '#2563eb',
  };
  const lf = fileRef(o.letterFirst); if (lf) out.letterFirst = lf;
  const lo = fileRef(o.letterFollow); if (lo) out.letterFollow = lo;
  const lg = fileRef(o.logo); if (lg) out.logo = lg;
  const tile = cleanTile(o.tile); if (tile) out.tile = tile;
  const table = cleanTable(o.table); if (table) out.table = table;
  if (typeof o.updatedAt === 'number') out.updatedAt = o.updatedAt;
  return out;
}

export function cleanGlobalVars(v: unknown): GlobalVar[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: GlobalVar[] = [];
  for (const x of v as Record<string, unknown>[]) {
    const name = str(x?.name)?.replace(/[{}]/g, '').trim() ?? '';
    if (!name || seen.has(norm(name))) continue;
    seen.add(norm(name));
    const tr = cleanTr(x?.tr);
    const value = str(x?.value) ?? '';
    out.push({ name, value, ...(tr ? { tr } : {}), ...(tr && typeof x?.trOld === 'string' && x.trOld !== value ? { trOld: x.trOld } : {}) });
  }
  return out;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Variablen-Tabelle: Name (klein, ohne doppelte Leerzeichen) → Wert */
export type VarMap = Map<string, string>;

/**
 * Alle Variablen zusammenstellen. Reihenfolge der Vorfahrt: feste Werte, Verkaufs-Infos, globale Variablen.
 * `line` = Verkaufs-Infos als { key, label, value } (siehe offer.ts lineTexts); auch Kurzname/Schlüssel gelten.
 */
export function buildVars(o: {
  system: Record<string, string>;
  line: { key: string; label: string; short?: string; value: string }[];
  globals: GlobalVar[];
}): VarMap {
  const m: VarMap = new Map();
  const put = (k: string | undefined, v: string) => { if (k && !m.has(norm(k))) m.set(norm(k), v); };
  for (const [k, v] of Object.entries(o.system)) put(k, v);
  for (const f of o.line) put(f.label, f.value);
  for (const f of o.line) { put(f.short, f.value); put(f.key, f.value); }
  for (const g of o.globals) put(g.name, g.value);
  return m;
}

/**
 * {Variablen} im Text ersetzen. Unbekannte bleiben stehen. Fällt eine Variable leer aus, verschwinden
 * Trennzeichen davor/dahinter („{Kunde} · {Standort}“ ohne Standort = „Kunde“).
 */
export function fillVars(text: string, vars: VarMap): string {
  const parts = text.split('\n').map((line) => {
    const had = /\{[^{}]+\}/.test(line);
    let out = line.replace(/\{([^{}]+)\}/g, (all, name: string) => (vars.has(norm(name)) ? `\u0000${vars.get(norm(name))}\u0000` : all));
    if (had) {
      // leere Werte samt angrenzendem Trenner „ · “, „, “, „ – “, „ / “ entfernen
      out = out.replace(/\s*[·,–/|-]\s*\u0000\u0000/g, '').replace(/\u0000\u0000\s*[·,–/|-]\s*/g, '').replace(/\u0000/g, '');
    }
    return { out: out.replace(/\u0000/g, ''), had };
  });
  // Zeilen, die nur aus leeren Variablen bestanden, ganz weglassen
  return parts.filter((p) => !(p.had && !p.out.trim())).map((p) => p.out).join('\n');
}

/** Variablen in einem Text, die es nicht gibt (für Hinweise im Designer) */
export function unknownLayoutVars(text: string, vars: VarMap): string[] {
  // 0.408: {Summe <Bereich>} und {<Liste> gesamt} entstehen erst im Angebot
  return [...text.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]).filter((n) => !vars.has(norm(n)) && !/^summe\s|\sgesamt$/i.test(n.trim()));
}

/** Bild in einen Kasten einpassen (Seitenverhältnis bleibt), ausgerichtet nach `align`, oben bündig */
export function fitBox(box: { x: number; y: number; w: number; h: number }, img: { w: number; h: number }, align: Align = 'left'): { x: number; y: number; w: number; h: number } {
  if (!(img.w > 0 && img.h > 0)) return { ...box };
  const k = Math.min(box.w / img.w, box.h / img.h);
  const w = img.w * k, h = img.h * k;
  const x = align === 'center' ? box.x + (box.w - w) / 2 : align === 'right' ? box.x + box.w - w : box.x;
  const y = box.y + (align === 'center' ? (box.h - h) / 2 : 0);
  return { x, y, w, h };
}

/** Seiten, die tatsächlich ausgegeben werden (Haken im Angebotsfenster + an/aus im Designer) */
export function activePages(layout: OfferLayout, want: Partial<Record<PageKind, boolean>>): LayoutPage[] {
  return layout.pages.filter((p) => !p.off && (p.kind === 'text' || want[p.kind] !== false));
}

/** Welche Bilder das Layout braucht (Zeichnung/Gesamtansicht werden nur dann erzeugt) */
export function layoutNeeds(layout: OfferLayout, pages: LayoutPage[] = layout.pages): { drawing: boolean; overview: boolean; logo: boolean; files: string[] } {
  const all = [...pages.flatMap((p) => p.blocks), ...layout.first, ...layout.follow, ...(layout.tile?.blocks ?? [])];
  return {
    drawing: all.some((b) => b.kind === 'drawing'),
    overview: all.some((b) => b.kind === 'overview'),
    logo: all.some((b) => b.kind === 'logo'),
    files: [...new Set(all.flatMap((b) => (b.kind === 'image' && b.file ? [b.file] : [])))],
  };
}

/** Rasterfang in mm */
export const snap = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : Math.round(v * 10) / 10);

/**
 * 0.405 (Basti): mehrere Angebots-Vorlagen (z. B. „Kurzangebot“, „Ausführlich“), im Angebotsfenster wählbar.
 * Jede Vorlage ist ein vollständiges Layout mit eigenem Namen; eine ist der Standard.
 */
export interface OfferTemplate extends OfferLayout { id: string; name: string }
export interface OfferTemplates { items: OfferTemplate[]; def: string }

export function cleanOfferTemplates(v: unknown): OfferTemplates | null {
  const o = v as { items?: unknown; def?: unknown } | null;
  if (!o || !Array.isArray(o.items)) return null;
  const items: OfferTemplate[] = [];
  for (const x of o.items as Record<string, unknown>[]) {
    const l = cleanOfferLayout(x);
    if (!l || typeof x.id !== 'string' || items.some((t) => t.id === x.id)) continue;
    items.push({ ...l, id: x.id, name: (typeof x.name === 'string' && x.name.trim()) || 'Vorlage' });
  }
  if (!items.length) return null;
  const def = typeof o.def === 'string' && items.some((t) => t.id === o.def) ? o.def : items[0].id;
  return { items, def };
}

/** bis 0.404 gab es ein einziges Layout (settings/offerLayout) – wird zur Vorlage „Standard“ */
export function templatesFromLayout(l: OfferLayout): OfferTemplates {
  return { items: [{ ...l, id: 'standard', name: 'Standard' }], def: 'standard' };
}

export const findTemplate = (t: OfferTemplates | null, id: string | null | undefined): OfferTemplate | null =>
  t ? t.items.find((x) => x.id === id) ?? t.items.find((x) => x.id === t.def) ?? t.items[0] ?? null : null;

/** Haken im Angebotsfenster nach der Vorlage: Seitenart vorhanden und nicht ausgeschaltet */
export function templateParts(l: OfferLayout): Record<'cover' | 'summary' | 'table' | 'picture' | 'details' | 'capa', boolean> {
  const on = (k: PageKind) => l.pages.some((p) => p.kind === k && !p.off);
  return { cover: on('cover'), summary: on('summary'), table: on('table'), picture: on('picture'), details: on('details'), capa: on('capa') };
}

/** alle Datei-Ids, die eine Vorlage nutzt (Briefpapier, Logo, Bilder) – vor dem Löschen einer Datei prüfen */
export function templateFiles(l: OfferLayout): Set<string> {
  const s = new Set<string>();
  for (const f of [l.letterFirst, l.letterFollow, l.logo]) if (f) s.add(f.path);
  for (const b of [...l.pages.flatMap((p) => p.blocks), ...l.first, ...l.follow]) if (b.file) s.add(b.file);
  return s;
}

// ---------- 0.406 Positions-Kachel und Positionsübersicht ----------

/** Kachel-Variablen (je Position) – zusätzlich zu allen Angebots-Variablen */
export const TILE_VARS: { name: string; hint: string }[] = [
  { name: 'Pos', hint: 'Positionsnummer, z. B. 010' },
  { name: 'Kurzzeichen', hint: 'Kurzzeichen in der Anlage, z. B. ZD1' },
  { name: 'Name', hint: 'Name der Maschine' },
  { name: 'Kennung', hint: 'Nummer-Kurz-Name-WW' },
  { name: 'Maschinencode', hint: 'Code je Ausführung (Fertigung/SAP), z. B. VZO-4000-M55' },
  { name: 'Info', hint: 'Infotext der Maschine (Katalog)' },
  { name: 'Maße', hint: 'Maße eines Bauteils' },
  { name: 'Maschinenpreis', hint: 'Preis ohne Optionen' },
  { name: 'Optionenpreis', hint: 'Summe der Optionen' },
  { name: 'Gesamtpreis', hint: 'Maschine + Optionen' },
  { name: 'Anzahl Optionen', hint: 'gewählte Optionen' },
];

/** Spalten der Positionsübersicht (dazu je Infofeld „field:<key>“) */
export const TABLE_COLS: { key: string; label: string; w: number; align?: Align }[] = [
  { key: 'pic', label: 'Bild', w: 18 },
  { key: 'pos', label: 'Pos.', w: 11 },
  { key: 'label', label: 'Kurzz.', w: 14 },
  { key: 'name', label: 'Name', w: 0 },
  { key: 'kennung', label: 'Maschine', w: 0 },
  { key: 'code', label: 'Maschinencode', w: 0 },
  { key: 'info', label: 'Beschreibung', w: 0 },
  { key: 'options', label: 'Optionen', w: 0 },
  { key: 'machine', label: 'Maschine €', w: 24, align: 'right' },
  { key: 'optprice', label: 'Optionen €', w: 22, align: 'right' },
  { key: 'total', label: 'Gesamt €', w: 24, align: 'right' },
];

export function defaultTile(width = 176): TileDesign {
  const t = (id: string, x: number, y: number, w: number, h: number, text: string, o: Partial<LayoutBlock> = {}): LayoutBlock => ({ id, kind: 'text', x, y, w, h, text, size: 9.5, ...o });
  return {
    h: 62, gap: 5,
    blocks: [
      { id: 't-frame', kind: 'rect', x: 0, y: 0, w: width, h: 62, color: '#d0d7de', lw: 0.6 },
      { id: 't-head', kind: 'rect', x: 0, y: 0, w: width, h: 8, fill: '#eef2f7' },
      t('t-pos', 2, 1.6, 22, 5, 'Pos. {Pos}', { bold: true, color: '#2563eb' }),
      t('t-name', 24, 1.6, width - 26, 5, '{Kurzzeichen}  {Kennung}', { bold: true }),
      { id: 't-pic', kind: 'pic', x: 2, y: 10, w: 45, h: 45, align: 'center' },
      t('t-info', 50, 10, width - 52, 12, '{Info}', { size: 9 }),
      // 0.443 (Basti): nur Gesamtpreis, kein Maschinen-/Optionenpreis
      { id: 't-opt', kind: 'options', x: 50, y: 23, w: width - 52, h: 25, size: 9, prices: true },
      { id: 't-l', kind: 'line', x: 50, y: 50, w: width - 52, h: 1, color: '#1f2328', lw: 0.8 },
      t('t-p3', 50, 51.5, 70, 5, 'Gesamtpreis Pos. {Pos}', { bold: true, size: 10 }), t('t-p3v', width - 52, 51.5, 50, 5, '{Gesamtpreis}', { bold: true, size: 10, align: 'right' }),
    ],
  };
}

export function defaultTable(): TableDesign {
  const pick = (k: string) => { const c = TABLE_COLS.find((x) => x.key === k)!; return { key: c.key, label: c.label, w: c.w, ...(c.align ? { align: c.align } : {}) }; };
  return { cols: ['pos', 'label', 'kennung', 'machine', 'optprice', 'total'].map(pick), size: 8.5, headFill: '#eef2f7', headColor: '#57606a', zebra: false, sum: true, picH: 12 };
}

/**
 * 0.446 (Basti): nur Gesamtpreis – die Zeilen „Maschinenpreis“ und „Optionen“ der alten Standard-Kachel fallen weg
 * (nur, wenn sie noch unverändert sind); das Optionsfeld bekommt deren Platz.
 */
const OLD_PRICE_ROWS: Record<string, string> = { 't-p1': 'Maschinenpreis', 't-p1v': '{Maschinenpreis}', 't-p2': 'Optionen', 't-p2v': '{Optionenpreis}' };
function dropOldPriceRows(list: LayoutBlock[]): LayoutBlock[] {
  const old = list.filter((b) => b.kind === 'text' && OLD_PRICE_ROWS[b.id] !== undefined && b.text === OLD_PRICE_ROWS[b.id]);
  if (!old.length) return list;
  const gone = new Set(old.map((b) => b.id));
  return list.filter((b) => !gone.has(b.id)).map((b) => (b.id === 't-opt' && b.kind === 'options' && b.h === 14 && old.length === 4 ? { ...b, h: 25 } : b));
}

function cleanTile(v: unknown): TileDesign | undefined {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.blocks)) return undefined;
  const t: TileDesign = { h: num(o.h, 60, 5, 280), gap: num(o.gap, 5, 0, 50), blocks: dropOldPriceRows(blocks(o.blocks)) };
  if (o.noTitle === true) t.noTitle = true;
  if (o.noSum === true) t.noSum = true;
  return t;
}
function cleanTable(v: unknown): TableDesign | undefined {
  const o = v as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.cols)) return undefined;
  const cols: TableCol[] = [];
  for (const c of o.cols as Record<string, unknown>[]) {
    if (!c || typeof c.key !== 'string' || cols.some((x) => x.key === c.key)) continue;
    const col: TableCol = { key: c.key, label: str(c.label) ?? '', w: num(c.w, 0, 0, 200) };
    if (c.align === 'center' || c.align === 'right' || c.align === 'left') col.align = c.align;
    cols.push(col);
  }
  if (!cols.length) return undefined;
  return {
    cols, size: num(o.size, 8.5, 5, 20), headFill: color(o.headFill) ?? '#eef2f7', headColor: color(o.headColor) ?? '#57606a',
    zebra: o.zebra === true, sum: o.sum !== false, picH: num(o.picH, 12, 4, 60),
  };
}

/**
 * Kachel an den Inhalt anpassen: Blöcke, die mehr Platz brauchen (geschätzt über `need`), wachsen;
 * alles darunter rutscht entsprechend nach unten, die Kachel wird höher.
 */
export function growTile(tile: TileDesign, need: (b: LayoutBlock) => number | null): { h: number; blocks: LayoutBlock[] } {
  const bs = tile.blocks.map((b) => ({ ...b }));
  const grows: { bottom: number; extra: number }[] = [];
  for (const b of bs) {
    const n = need(b);
    if (n !== null && n > b.h + 0.01) grows.push({ bottom: b.y + b.h, extra: n - b.h });
  }
  if (!grows.length) return { h: tile.h, blocks: bs };
  const shift = (y: number) => grows.filter((g) => g.bottom <= y + 0.01).reduce((s, g) => s + g.extra, 0);
  tile.blocks.forEach((o, i) => {
    const top = shift(o.y);
    bs[i].y = o.y + top;
    // ein wachsender Block bekommt seine nötige Höhe; Rahmen/Flächen, die über ihn reichen, wachsen mit
    bs[i].h = o.h + shift(o.y + o.h) - top;
  });
  const total = grows.reduce((s, g) => s + g.extra, 0);
  return { h: tile.h + total, blocks: bs };
}

/** grobe Höhe eines Texts in mm (Schätzung, lieber etwas zu hoch) */
export function textHeight(text: string, widthMm: number, sizePt: number, lineHeight = 1.18): number {
  // Roboto ≈ 0,55 em je Zeichen; Wortumbruch kostet etwas Platz am Zeilenende
  const charMm = sizePt * 0.55 * 25.4 / 72;
  const perLine = Math.max(1, Math.floor(widthMm / charMm * 0.92));
  let lines = text.split('\n').reduce((s, l) => s + Math.max(1, Math.ceil(l.length / perLine)), 0);
  if (lines > 1) lines += 0.5;
  return lines * sizePt * lineHeight * 25.4 / 72 + 0.6;
}
