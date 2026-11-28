/**
 * 0.315 (Basti): Übergänge und Laufwege im Angebot – je Laufweg eine Position (Kurzzeichen LS1 …) nach den Maschinen,
 * Teile als Zeilen darunter (Steg je m, Stufen, Zwischenpodeste, Geländer je m, Stützen) mit Preis aus dem Katalog.
 * Laufwege mit Haken „Im Angebot“ aus kommen nicht hinein (nur zeichnerisch) – in der Zeichnung stehen sie trotzdem.
 */
import { formatEuro, type Asset } from './catalog';
import { posNumber, type Offer, type OfferPosition } from './offer';
import { walkBom, walkLayout, walkPrice, walkSummary, walkTags, type Box2, type WalkAssets, type Walkway } from './walkway';

const walkAsset = (name: string, wa: WalkAssets): Asset => {
  const base = wa.steg;
  return {
    ...(base ?? {}), id: '', kurz: 'LS', name, category: base?.category ?? '', type: base?.type ?? '', description: '', price: 0, fields: {}, ngoIds: [],
    createdAt: base?.createdAt ?? 0, updatedAt: base?.updatedAt ?? 0,
  } as Asset;
};

/** Übergang = gerader Steg mit Treppen an beiden Enden */
export const isBridge = (w: Walkway) => w.pts.length === 2 && w.stairs.some((s) => s.side === 'S') && w.stairs.some((s) => s.side === 'E');
/** 0.321: Name eines Laufwegs (eigener oder „Übergang“/„Laufsteg“) bzw. einer Treppe */
export const walkName = (w: Walkway) => w.name?.trim() || (isBridge(w) ? 'Übergang' : 'Laufsteg');
export const stairName = (w: Walkway, sid: string) => { const i = w.stairs.findIndex((s) => s.id === sid); return w.stairs[i]?.name?.trim() || `Treppe ${i + 1}`; };

const INFO = 'Gitterrost 30 mm auf Randträgern, Stützen 100 × 100 · Geländer Rohr Ø 42 mit Knie- und Fußleiste nach DIN EN ISO 14122';

export function walkOfferPositions(list: Walkway[], wa: WalkAssets, origin: { x: number; y: number }, floorTop: number, start: number, machines: Box2[] = []): OfferPosition[] {
  const tags = walkTags(list);
  return list.map((w, i) => {
    const l = walkLayout(w, origin, floorTop, machines);
    const bom = walkBom(l, wa);
    const total = walkPrice(bom);
    const stairs = l.stairs.map((s) => `${stairName(w, s.id)}: ${s.risers} Stufen à ${Math.round(s.rise)} mm${s.landings ? `, ${s.landings} Zwischenpodest${s.landings > 1 ? 'e' : ''}` : ''}${s.branches ? `, teilt sich (${s.branches} ${s.branches > 1 ? 'weitere Abgänge' : 'weiterer Abgang'})` : ''}`).join(' · ');
    return {
      uid: `walk:${w.id}`,
      pos: posNumber(start + i),
      label: tags.get(w.id) ?? '',
      asset: walkAsset(walkName(w), wa),
      subtitle: 'Bühnen · Übergänge und Laufwege',
      info: `${walkSummary(w, l)}\n${stairs ? `${stairs}\n` : ''}${INFO}`,
      accessories: bom.map((b) => ({ art: 'Laufweg', text: `${b.unit === 'm' ? b.count.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : b.count} ${b.unit} ${b.name} à ${formatEuro(b.each)}${b.note ? ` (${b.note})` : ''}`, price: Math.round(b.count * b.each * 100) / 100 })),
      machinePrice: 0,
      accessoryPrice: total,
      total,
    };
  });
}

/** Angebot um die Laufwege ergänzen; `all` = auch die ohne Haken „Im Angebot“ (für die Zeichnung) */
export function withWalkways(offer: Offer, list: Walkway[], wa: WalkAssets, origin: { x: number; y: number }, floorTop: number, all = false): Offer {
  const shown = list.filter((w) => w.pts.length >= 2 && (all || !w.noOffer));
  if (!shown.length) return offer;
  // Kurzzeichen über alle Laufwege zählen (auch die nur zeichnerischen)
  const tags = walkTags(list);
  const pos = walkOfferPositions(shown, wa, origin, floorTop, offer.positions.length).map((p) => ({ ...p, label: tags.get(p.uid.slice(5)) ?? p.label }));
  return { ...offer, positions: [...offer.positions, ...pos], total: offer.total + pos.reduce((s, p) => s + p.total, 0) };
}
