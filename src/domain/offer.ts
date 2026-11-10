/**
 * Angebot: aus den Positionen einer Anlage die Zeilen fürs PDF berechnen.
 * Reine Rechenregeln, keine Grafik und kein Firebase.
 *
 * Regeln (Basti, 2026-11-06):
 *  - Positionsnummern 010, 020, 030 … in der Reihenfolge der Positionsliste, von Hand überschreibbar (0.044, positions.ts)
 *  - Zubehör = gewählte NGO; aufgeführt wird nur die Bezeichnung (mehrzeilig), ohne Einzelpreis
 *  - Das Info-Feld eines NGO-Eintrags kommt NIE ins Angebot
 */
import { basePrice, defaultNgoValue, itemPrice, selectedChoice, type Asset, type AssetType, type Category, type Ngo, type ProjectItem } from './catalog';
import { itemLabels } from './placement';
import { positionNumbers } from './positions';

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
export function accessories(asset: Asset, selections: Record<string, unknown>, ngos: Map<string, Ngo>): OfferAccessory[] {
  const out: OfferAccessory[] = [];
  for (const id of asset.ngoIds) {
    const n = ngos.get(id);
    if (!n) continue;
    const v = selections[id] ?? defaultNgoValue(n, asset);
    if (n.kind === 'choice') {
      const c = selectedChoice(n, v, asset);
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

export function buildOffer(items: ProjectItem[], c: { assets: Asset[]; ngos: Ngo[]; categories: Category[]; types: AssetType[] }): Offer {
  const byId = new Map(c.assets.map((a) => [a.id, a]));
  const ngos = new Map(c.ngos.map((n) => [n.id, n]));
  const catName = new Map(c.categories.map((x) => [x.code, x.name]));
  const typeName = new Map(c.types.map((x) => [x.id, x.name]));
  const labels = itemLabels(items, byId);
  const nums = positionNumbers(items, (it) => byId.has(it.assetId));
  const positions: OfferPosition[] = [];
  let missing = 0;
  for (const it of items) {
    const a = byId.get(it.assetId);
    if (!a) { missing++; continue; }
    const machinePrice = basePrice(a, byId);
    const total = itemPrice(a, it.selections, byId, ngos);
    positions.push({
      uid: it.uid,
      pos: nums.get(it.uid)?.pos ?? posNumber(positions.length),
      label: labels.get(it.uid) ?? '',
      asset: a,
      subtitle: [catName.get(a.category), typeName.get(`${a.category}-${a.type}`) ?? a.type, a.wwSeite && WW_TEXT[a.wwSeite]].filter(Boolean).join(' · '),
      accessories: accessories(a, it.selections, ngos),
      machinePrice,
      accessoryPrice: total - machinePrice,
      total,
    });
  }
  return { positions, missing, total: positions.reduce((s, p) => s + p.total, 0) };
}
