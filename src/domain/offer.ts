/**
 * Angebot: aus den Positionen einer Anlage die Zeilen fürs PDF berechnen.
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 *
 * Regeln (Basti, 2026-11-06):
 *  - Positionsnummern 010, 020, 030 … in der Reihenfolge der Positionsliste, von Hand überschreibbar (0.044, positions.ts)
 *  - Zubehör = gewählte NGO; aufgeführt wird nur die Bezeichnung (mehrzeilig), ohne Einzelpreis
 *  - Das Info-Feld eines NGO-Eintrags kommt NIE ins Angebot
 */
import { defaultNgoValue, itemNgoSet, itemPrice, machinePrice as machineOnly, selectedChoice, type Asset, type AssetType, type Category, type Ngo, type NgoSet, type NgoTemplate, type ProjectItem } from './catalog';
import { itemLabels } from './placement';
import { positionNumbers } from './positions';
import { areaGroups, rangeText, type Area } from './areas';
import { genDerive, genOf } from './generators';
import type { LineFieldDef, LineInfo } from './catalog';
import { layoutFields, type LineFieldView, type LineLayout } from './line-layout';
import { computeAutoValues, varText } from './line-vars';

export interface OfferAccessory {
  /** NGO-Art, z. B. „Motoren“ */
  art: string;
  /** Bezeichnung wie im Katalog, Zeilenumbrüche bleiben erhalten */
  text: string;
}

export interface OfferPosition {
  uid: string;
  /** 010, 020 … */
  pos: string;
  /** Kurzzeichen in der Anlage, z. B. ZD1 */
  label: string;
  asset: Asset;
  /** z. B. „Hauptmaschinen · Profilspaner · Werkzeugwechsel rechts“ */
  subtitle: string;
  accessories: OfferAccessory[];
  /** 0.102: parametrisches Bauteil – Maße in einer Zeile, z. B. „7 Rollen Ø 265 · Teilung 800 · L 5.100 × B 1.000 mm …“ */
  specs?: string;
  machinePrice: number;
  accessoryPrice: number;
  total: number;
}

export interface Offer {
  positions: OfferPosition[];
  /** Positionen, deren Maschine es im Katalog nicht mehr gibt */
  missing: number;
  total: number;
}

/** Positionsnummer: 1 → „010“, 2 → „020“, 12 → „120“, 100 → „1000“ */
export const posNumber = (index: number): string => String((index + 1) * 10).padStart(3, '0');

const WW_TEXT: Record<string, string> = { WWR: 'Werkzeugwechsel rechts', WWL: 'Werkzeugwechsel links' };

/** Gewähltes Zubehör einer Position (nur Bezeichnungen, keine Preise, keine interne Info). */
export function accessories(selections: Record<string, unknown>, set: NgoSet): OfferAccessory[] {
  const out: OfferAccessory[] = [];
  const { ngos, owner } = set;
  for (const id of owner.ngoIds) {
    const n = ngos.get(id);
    if (!n) continue;
    const v = selections[id] ?? defaultNgoValue(n, owner);
    if (n.kind === 'choice') {
      const c = selectedChoice(n, v, owner);
      const text = c?.label.replace(/\r\n?/g, '\n').trim();
      if (text) out.push({ art: n.name, text });
    } else if (n.kind === 'bool') {
      if (v === true) out.push({ art: n.name, text: n.name });
    } else {
      const num = Number(v) || 0;
      if (num) out.push({ art: n.name, text: `${num.toLocaleString('de-DE')}${n.unit ? ` ${n.unit}` : ''}` });
    }
  }
  return out;
}

export function buildOffer(items: ProjectItem[], c: { assets: Asset[]; ngos?: Ngo[]; ngoTemplates?: NgoTemplate[]; categories: Category[]; types: AssetType[] }): Offer {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const catName = new Map(c.categories.map((x) => [x.code, x.name]));
  const typeName = new Map(c.types.map((x) => [x.id, x.name]));
  const labels = itemLabels(items, byId);
  const nums = positionNumbers(items, (it) => byId.has(it.assetId));
  const positions: OfferPosition[] = [];
  let missing = 0;
  for (const it of items) {
    const a = byId.get(it.assetId);
    if (!a) { missing++; continue; }
    const machinePrice = machineOnly(a, byId, it);
    const set = itemNgoSet(it, a, c);
    const total = itemPrice(a, it.selections, byId, set, it);
    const g = genOf(a, it);
    const specs = g ? genDerive(g.cfg, g.values, { wwSeite: a.wwSeite })?.summary : undefined;
    positions.push({
      uid: it.uid,
      pos: nums.get(it.uid)?.pos ?? posNumber(positions.length),
      label: labels.get(it.uid) ?? '',
      asset: a,
      subtitle: [catName.get(a.category), typeName.get(`${a.category}-${a.type}`) ?? a.type, a.wwSeite && WW_TEXT[a.wwSeite]].filter(Boolean).join(' · '),
      accessories: accessories(it.selections, set),
      ...(specs ? { specs } : {}),
      machinePrice,
      accessoryPrice: total - machinePrice,
      total,
    });
  }
  return { positions, missing, total: positions.reduce((s, p) => s + p.total, 0) };
}

export interface OfferSection {
  /** „Bereich 1 · Zuführung“ bzw. „Bereich 2“ */
  title: string;
  /** z. B. „040–080, 100“ */
  range: string;
  color: string;
  positions: OfferPosition[];
  total: number;
}

/** Angebot nach Bereichen (0.046, nur wenn beim Angebot eingeschaltet): Überschrift + Zwischensumme je Bereich */
export function offerSections(offer: Offer, items: ProjectItem[], areas: Area[]): OfferSection[] {
  const byUid = new Map(offer.positions.map((p) => [p.uid, p]));
  const out: OfferSection[] = [];
  for (const g of areaGroups(items, areas)) {
    const positions = g.uids.map((u) => byUid.get(u)).filter((p): p is OfferPosition => !!p);
    if (!positions.length) continue;
    const runs = { ...g, runs: g.runs.map((r) => r.filter((u) => byUid.has(u))).filter((r) => r.length) };
    out.push({
      title: g.title, // 0.076: umbenannt = nur der Name (ohne „Bereich N“)
      range: rangeText(runs, (u) => byUid.get(u)?.pos),
      color: g.area.color,
      positions,
      total: positions.reduce((s, p) => s + p.total, 0),
    });
  }
  return out;
}

export interface OfferLineRow { label: string; value: string }
export interface OfferHead {
  /** Deckblatt-Überschrift: Kunde + Standort (fehlt beides: Name der Anlage) */
  title: string;
  /** Layoutnummer (leer = keine) */
  layout: string;
  /** Verkaufs-Infos mit Wert, in der Reihenfolge des Layouts (für die Zusammenfassung) */
  rows: OfferLineRow[];
}

/**
 * 0.129: Kopfdaten fürs Angebot aus den Verkaufs-Infos der Anlage.
 * Standort = eigenes Verkaufs-Feld, dessen Bezeichnung „Standort“ enthält (gibt es keins, nur der Kunde).
 */
export function offerHead(name: string, line: LineInfo | undefined, fields: LineFieldDef[], layout: LineLayout | null): OfferHead {
  const all = lineTexts(name, line, fields, layout);
  const standort = all.find((f) => /standort/i.test(f.label));
  const customer = varText(line?.customer);
  const title = [customer, standort?.value ?? ''].filter(Boolean).join(' · ') || name;
  const rows = all.filter((f) => f.key !== 'name' && f.key !== 'z').map((f) => ({ label: f.label, value: f.value })).filter((r) => r.value);
  return { title, layout: varText(line?.layout), rows };
}

/** 0.131: alle Verkaufs-Infos der Anlage als Text (Reihenfolge des Layouts, auch leere), z. B. für den Schriftkopf der Zeichnung */
export function lineTexts(name: string, line: LineInfo | undefined, fields: LineFieldDef[], layout: LineLayout | null): { key: string; label: string; value: string }[] {
  const views = layoutFields(layout, fields);
  const l = (line ?? {}) as Record<string, unknown>;
  const raw: Record<string, unknown> = { ...l, ...(line?.extra ?? {}), name };
  const auto = computeAutoValues(views, raw);
  const text = (f: LineFieldView): string => {
    if (f.key in auto) return auto[f.key];
    const v = raw[f.key];
    if (v === undefined || v === null || v === '') return '';
    if (f.key === 'ww') return WW_TEXT[String(v)] ?? String(v);
    if (typeof v === 'number') return `${v.toLocaleString('de-DE')}${f.unit ? ` ${f.unit}` : ''}`;
    return String(v).trim();
  };
  return views.map((f) => ({ key: f.key, label: f.label, value: text(f) }));
}
